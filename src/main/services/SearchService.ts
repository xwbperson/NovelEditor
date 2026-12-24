import fs from 'node:fs';
import { getProjectDbPath } from '../app/paths';
import type { SearchInput } from '../../shared/types/api';
import { SEARCH_PAGE_SIZE, type SearchResult, type SearchResultType } from '../../shared/types/domain';
import { assertNonEmptyString } from '../../shared/validators/inputs';
import { projectRevision, withProjectDatabase } from '../db/connection';
import { ProjectService } from './ProjectService';

const SEARCH_TYPES = new Set<SearchResultType>([
  'task',
  'idea',
  'line',
  'chapter',
  'note',
  'profile',
  'worldview',
  'outline',
  'character',
  'timeline',
  'foreshadowing'
]);

type Summary = { chapter: SearchResult; start: number; hits: number };
type Snapshot = {
  key: string;
  stamp: string;
  expires: number;
  chapters: Summary[];
  others: SearchResult[];
  chapterTotal: number;
  bodyHits: number;
};

// A live WAL outside the foreground session cannot be validated from file timestamps.
function stamp(directory: string) {
  const revision = projectRevision(directory);
  if (revision) return revision;
  const file = getProjectDbPath(directory);
  if (fs.existsSync(file + '-wal')) return;
  const stat = fs.statSync(file, { bigint: true });
  return [stat.ino, stat.size, stat.mtimeNs, stat.ctimeNs].join(':');
}

export class SearchService {
  private snapshot?: Snapshot;
  private expiry?: ReturnType<typeof setTimeout>;
  clearCache() {
    clearTimeout(this.expiry);
    this.snapshot = undefined;
  }
  constructor(private readonly projectService: ProjectService) {}

  page(input: SearchInput & { page: number }) {
    if (!Number.isSafeInteger(input.page) || input.page < 1) throw new Error('页码无效');
    const start = (input.page - 1) * SEARCH_PAGE_SIZE;
    const end = start + SEARCH_PAGE_SIZE;
    const items: SearchResult[] = [];
    const query = typeof input.query === 'string' ? input.query.trim() : '';
    if (!query) return { items, total: 0, bodyHits: 0 };
    const directory = this.projectService.getProjectPathOrThrow(
      assertNonEmptyString(input.projectId, 'Project id')
    );
    const key = JSON.stringify([directory, input.projectId, input.scope, query]);
    const pattern = new RegExp(query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'giu');
    const scan = (chapter: SearchResult, content: string, base: number, countAll: boolean) => {
      let occurrence = 0,
        paragraph = 1,
        previous = 0;
      for (const match of content.matchAll(pattern)) {
        const at = match.index!;
        if (base + occurrence >= start && base + occurrence < end) {
          for (let j = previous; j < at; j++) if (content[j] === '\n') paragraph++;
          previous = at;
          items.push({
            ...chapter,
            id: chapter.id + ':' + occurrence,
            occurrence,
            subtitle: '正文 · 第 ' + paragraph + ' 段 · 本章第 ' + (occurrence + 1) + ' 处',
            snippet: excerpt(content, at, match[0].length)
          });
        }
        occurrence++;
        if (!countAll && base + occurrence >= end) break;
      }
      if (!occurrence && base >= start && base < end)
        items.push({ ...chapter, subtitle: '章节标题', snippet: chapter.title });
      return occurrence;
    };

    const before = stamp(directory);
    let cached = this.snapshot;
    if (cached && cached.key === key && cached.expires > Date.now() && cached.stamp === before) {
      // Only fetch the text of chapters intersecting this page. Never retain the manuscript.
      const selected = cached.chapters.filter((c) => c.start < end && c.start + Math.max(1, c.hits) > start);
      if (selected.length)
        withProjectDatabase(directory, (db) => {
          const text = db.prepare('SELECT content_text FROM chapters WHERE id=? AND project_id=?').pluck();
          for (const { chapter, start: base, hits } of selected) {
            const content = hits ? (text.get(chapter.chapterId, input.projectId) as string) : '';
            scan(chapter, content, base, false);
          }
        });
    } else {
      this.clearCache();
      const chapters: Summary[] = [];
      let chapterTotal = 0,
        bodyHits = 0,
        budget = 2_000_000 - key.length;
      const others = this.collect(
        input,
        (chapter, content) => {
          const hits = scan(chapter, content, chapterTotal, true);
          budget -= 200 + chapter.title.length + chapter.id.length;
          if (budget > 0) chapters.push({ chapter, start: chapterTotal, hits });
          chapterTotal += Math.max(1, hits);
          bodyHits += hits;
        },
        directory
      );
      for (const row of others) budget -= 200 + row.title.length + row.snippet.length + row.subtitle.length;
      const version = stamp(directory);
      cached = {
        key,
        stamp: version ?? '',
        expires: Date.now() + 60000,
        chapters,
        others,
        chapterTotal,
        bodyHits
      };
      if (version && (!before?.startsWith('session:') || before === version) && budget > 0) {
        this.snapshot = cached;
        this.expiry = setTimeout(() => this.clearCache(), 60000);
        this.expiry.unref();
      }
    }
    const offset = Math.max(0, start - cached.chapterTotal);
    items.push(...cached.others.slice(offset, offset + SEARCH_PAGE_SIZE - items.length));
    return { items, total: cached.chapterTotal + cached.others.length, bodyHits: cached.bodyHits };
  }

  query(input: SearchInput): SearchResult[] {
    return this.collect(input);
  }

  private collect(
    input: SearchInput,
    collectChapter?: (result: SearchResult, content: string) => void,
    directory?: string
  ): SearchResult[] {
    const projectId = assertNonEmptyString(input.projectId, 'Project id');
    const query = typeof input.query === 'string' ? input.query.trim() : '';
    const scope = SEARCH_TYPES.has(input.scope as SearchResultType) ? (input.scope as SearchResultType) : 'all';

    if (!query) {
      return [];
    }

    const projectPath = directory ?? this.projectService.getProjectPathOrThrow(projectId);
    const like = `%${query.replace(/[!%_]/g, (c) => '!' + c)}%`;

    return withProjectDatabase(projectPath, (db) => {
      const results: SearchResult[] = [];

      if (scope === 'all' || scope === 'task') {
        const rows = db.prepare('SELECT payload FROM writing_tasks').pluck().iterate() as IterableIterator<string>;
        for (const raw of rows) {
          const task = JSON.parse(raw) as import('../../shared/types/studio').Task;
          const hit = [task.title, task.notes, task.state].find((value) =>
            value.toLocaleLowerCase().includes(query.toLocaleLowerCase())
          );
          if (hit)
            results.push({
              id: 'task:' + task.id,
              type: 'task',
              projectId,
              title: task.title,
              subtitle: '任务 / ' + task.state,
              targetId: task.id,
              updatedAt: task.updatedAt,
              snippet: makeSnippet(hit, query, '任务记录')
            });
        }
      }
      if (scope === 'all' || scope === 'idea' || scope === 'line') {
        for (const kind of ['idea', 'line'] as const) {
          if (scope !== 'all' && scope !== kind) continue;
          const fields =
            kind === 'idea'
              ? { title: '标题', content: '内容', tags_json: '标签', quote: '原文' }
              : {
                  title: '名称',
                  category: '类型',
                  goal: '目标',
                  opening: '起点',
                  development: '发展',
                  turn: '转折',
                  climax: '高潮',
                  ending: '结局',
                  beats: '章节推进'
                };
          const sql =
            kind === 'idea'
              ? "SELECT id,title,content,tags_json,updated_at,json_extract(source_json,'$.quote') AS quote FROM ideas WHERE trashed=0 ORDER BY updated_at DESC"
              : `SELECT *, (SELECT group_concat(plan||char(10)||actual,char(10)) FROM plot_beats
              WHERE line_id=plot_lines.id) AS beats FROM plot_lines WHERE project_id=? ORDER BY updated_at DESC`;
          const rows = db.prepare(sql).iterate(...(kind === 'idea' ? [] : [projectId])) as IterableIterator<
            Record<string, string>
          >;
          for (const row of rows) {
            const hit = Object.entries(fields).find(([key]) =>
              row[key]?.toLocaleLowerCase().includes(query.toLocaleLowerCase())
            );
            if (!hit) continue;
            results.push({
              id: kind + ':' + row.id,
              projectId,
              type: kind,
              targetId: row.id!,
              title: row.title || row.content!.slice(0, 60),
              updatedAt: row.updated_at!,
              subtitle: (kind === 'idea' ? '灵感' : '剧情线') + ' / ' + hit[1],
              snippet: makeSnippet(row[hit[0]]!, query, hit[1])
            });
          }
        }
      }

      if (scope === 'all' || scope === 'chapter') {
        const rows = db
          .prepare(
            `SELECT id, project_id, title, content_text, updated_at
             FROM chapters
             WHERE project_id = ? AND (title LIKE ? ESCAPE '!' OR ${query.length >= 3 && !/[!%_]/.test(query) ? 'rowid IN (SELECT rowid FROM manuscript_index WHERE content_text LIKE ?)' : "content_text LIKE ? ESCAPE '!'"})
             ORDER BY updated_at DESC,id
             `
          )
          .iterate(projectId, like, like) as IterableIterator<{
          id: string;
          project_id: string;
          title: string;
          content_text: string;
          updated_at: string;
        }>;

        for (const row of rows) {
          const result: SearchResult = {
            id: `chapter:${row.id}`,
            projectId: row.project_id,
            type: 'chapter',
            title: row.title || '未命名章节',
            subtitle: '正文',
            snippet: collectChapter ? '' : makeSnippet(`${row.title}\n${row.content_text}`, query, '正文命中'),
            targetId: row.id,
            chapterId: row.id,
            updatedAt: row.updated_at
          };
          if (collectChapter) collectChapter(result, row.content_text);
          else results.push(result);
        }
      }

      if (scope === 'all' || scope === 'note') {
        const rows = db
          .prepare(
            `SELECT n.chapter_id, n.project_id, n.content, n.updated_at, c.title AS chapter_title
             FROM chapter_notes n
             INNER JOIN chapters c ON c.id = n.chapter_id AND c.project_id = n.project_id
             WHERE n.project_id = ? AND n.content LIKE ? ESCAPE '!'
             ORDER BY n.updated_at DESC
             `
          )
          .iterate(projectId, like) as IterableIterator<{
          chapter_id: string;
          project_id: string;
          content: string;
          updated_at: string;
          chapter_title: string;
        }>;

        for (const row of rows) {
          results.push({
            id: `note:${row.chapter_id}`,
            projectId: row.project_id,
            type: 'note',
            title: row.chapter_title || '未命名章节',
            subtitle: '章节备注',
            snippet: makeSnippet(row.content, query, '备注命中'),
            targetId: row.chapter_id,
            chapterId: row.chapter_id,
            updatedAt: row.updated_at
          });
        }
      }

      if (scope === 'all' || scope === 'profile') {
        const row = db
          .prepare(
            `SELECT id, name, author, description, novel_type, tags_json,
                    synopsis, writing_status, updated_at
             FROM projects
             WHERE id = ?`
          )
          .get(projectId) as
          | {
              id: string;
              name: string;
              author: string;
              description: string;
              novel_type: string;
              tags_json: string;
              synopsis: string;
              writing_status: string;
              updated_at: string;
            }
          | undefined;

        if (row) {
          const searchableText = [
            row.name,
            row.author,
            row.novel_type,
            parseJsonSearchText(row.tags_json),
            row.synopsis,
            row.description,
            row.writing_status,
            writingStatusLabel(row.writing_status)
          ].join('\n');
          if (includesQuery(searchableText, query)) {
            results.push({
              id: `profile:${row.id}`,
              projectId: row.id,
              type: 'profile',
              title: row.name,
              subtitle: row.novel_type ? `作品资料 / ${row.novel_type}` : '作品资料',
              snippet: makeSnippet(searchableText, query, '作品资料命中'),
              targetId: row.id,
              updatedAt: row.updated_at
            });
          }
        }
      }

      if (scope === 'all' || scope === 'worldview') {
        const rows = db
          .prepare(
            `SELECT e.id, e.project_id, e.title, e.summary, e.content, e.tags_json,
                    e.author_note, e.updated_at, c.name AS category_name
             FROM worldview_entries e
             INNER JOIN worldview_categories c
               ON c.id = e.category_id AND c.project_id = e.project_id
             WHERE e.project_id = ?
               AND (
                 e.title LIKE ? ESCAPE '!' OR e.summary LIKE ? ESCAPE '!' OR e.content LIKE ? ESCAPE '!'
                 OR e.tags_json LIKE ? ESCAPE '!' OR e.author_note LIKE ? ESCAPE '!' OR c.name LIKE ? ESCAPE '!'
               )
             ORDER BY e.updated_at DESC
             `
          )
          .iterate(projectId, like, like, like, like, like, like) as IterableIterator<{
          id: string;
          project_id: string;
          title: string;
          summary: string;
          content: string;
          tags_json: string;
          author_note: string;
          updated_at: string;
          category_name: string;
        }>;

        for (const row of rows) {
          const searchableText = [
            row.category_name,
            row.title,
            row.summary,
            row.content,
            parseJsonSearchText(row.tags_json),
            row.author_note
          ].join('\n');
          results.push({
            id: `worldview:${row.id}`,
            projectId: row.project_id,
            type: 'worldview',
            title: row.title,
            subtitle: `世界观 / ${row.category_name}`,
            snippet: makeSnippet(searchableText, query, '世界观设定命中'),
            targetId: row.id,
            updatedAt: row.updated_at
          });
        }
      }

      if (scope === 'all' || scope === 'outline') {
        const rows = db
          .prepare(
            `SELECT id, project_id, title, content, updated_at
             FROM outline_nodes
             WHERE project_id = ? AND (title LIKE ? ESCAPE '!' OR content LIKE ? ESCAPE '!')
             ORDER BY updated_at DESC
             `
          )
          .iterate(projectId, like, like) as IterableIterator<{
          id: string;
          project_id: string;
          title: string;
          content: string;
          updated_at: string;
        }>;

        for (const row of rows) {
          results.push({
            id: `outline:${row.id}`,
            projectId: row.project_id,
            type: 'outline',
            title: row.title,
            subtitle: '大纲',
            snippet: makeSnippet(`${row.title}\n${row.content}`, query, '大纲命中'),
            targetId: row.id,
            updatedAt: row.updated_at
          });
        }
      }

      if (scope === 'all' || scope === 'character') {
        const rows = db
          .prepare(
            `SELECT *
             FROM (
               SELECT
                 c.id,
                 c.project_id,
                 c.name,
                 c.alias,
                 c.role_type,
                 c.updated_at,
                 trim(
                   c.name || char(10) || c.alias || char(10) || c.gender || char(10) ||
                   c.race || char(10) || c.faction || char(10) || c.age || char(10) ||
                   c.identity || char(10) || c.role_type || char(10) || c.current_stage || char(10) ||
                   CASE c.role_type
                     WHEN 'protagonist' THEN '主角'
                     WHEN 'supporting' THEN '配角'
                     WHEN 'antagonist' THEN '反派'
                     WHEN 'mentor' THEN '导师'
                     WHEN 'ally' THEN '盟友'
                     WHEN 'npc' THEN '次要角色'
                     ELSE '其他'
                   END || char(10) ||
                   c.region || char(10) || c.tags_json || char(10) || c.personality || char(10) ||
                   c.appearance || char(10) || c.description || char(10) || c.motivation || char(10) ||
                   c.strengths || char(10) || c.weaknesses || char(10) || c.fear || char(10) ||
                   c.obsession || char(10) || c.values_text || char(10) || c.secret || char(10) ||
                   c.growth_direction || char(10) || c.arc_initial || char(10) || c.arc_middle || char(10) ||
                   c.arc_final || char(10) || c.author_note || char(10) || c.writing_note || char(10) ||
                   c.template_type || char(10) || c.template_data_json || char(10) || c.status || char(10) ||
                   CASE c.status
                     WHEN 'active' THEN '活跃'
                     WHEN 'hidden' THEN '隐藏'
                     WHEN 'missing' THEN '失踪'
                     WHEN 'sealed' THEN '封印'
                     WHEN 'dead' THEN '死亡'
                     WHEN 'left' THEN '退场'
                     ELSE '未知'
                   END || char(10) ||
                   COALESCE((
                     SELECT group_concat(a.name || ' ' || a.value, char(10))
                     FROM character_attributes a
                     WHERE a.project_id = c.project_id AND a.character_id = c.id
                   ), '') || char(10) ||
                   COALESCE((
                     SELECT group_concat(
                       m.title || ' ' || m.description || ' ' || m.status_snapshot,
                       char(10)
                     )
                     FROM character_milestones m
                     WHERE m.project_id = c.project_id AND m.character_id = c.id
                   ), '') || char(10) ||
                   COALESCE((
                     SELECT group_concat(
                       r.relation_type || ' ' || r.description || ' ' || target.name,
                       char(10)
                     )
                     FROM character_relationships r
                     INNER JOIN characters target ON target.id = r.target_character_id
                     WHERE r.project_id = c.project_id AND r.source_character_id = c.id
                   ), '') || char(10) ||
                   COALESCE((
                     SELECT group_concat(
                       r.relation_type || ' ' || r.description || ' ' || source.name,
                       char(10)
                     )
                     FROM character_relationships r
                     INNER JOIN characters source ON source.id = r.source_character_id
                     WHERE r.project_id = c.project_id AND r.target_character_id = c.id
                   ), '') || char(10) ||
                   COALESCE((
                     SELECT group_concat(f.title, char(10))
                     FROM character_foreshadowings cf
                     INNER JOIN foreshadowings f ON f.id = cf.foreshadowing_id
                     WHERE cf.character_id = c.id AND f.project_id = c.project_id
                   ), '')
                 ) AS searchable_text
               FROM characters c
               WHERE c.project_id = ?
             )
             WHERE searchable_text LIKE ? ESCAPE '!'
             ORDER BY updated_at DESC
             `
          )
          .iterate(projectId, like) as IterableIterator<{
          id: string;
          project_id: string;
          name: string;
          alias: string;
          role_type: string;
          searchable_text: string;
          updated_at: string;
        }>;

        for (const row of rows) {
          results.push({
            id: `character:${row.id}`,
            projectId: row.project_id,
            type: 'character',
            title: row.name,
            subtitle: [row.alias, characterRoleLabel(row.role_type)].filter(Boolean).join(' / ') || '角色',
            snippet: makeSnippet(normalizeJsonSearchText(row.searchable_text), query, '角色资料命中'),
            targetId: row.id,
            updatedAt: row.updated_at
          });
        }
      }

      if (scope === 'all' || scope === 'timeline') {
        const rows = db
          .prepare(
            `SELECT id, project_id, title, story_time_label, lane_name, description, updated_at,
               (SELECT cause||char(10)||place||char(10)||process||char(10)||outcome||char(10)||impact||char(10)||stage
                FROM event_details WHERE id=timeline_events.id) AS extra
             FROM timeline_events
             WHERE project_id = ?
               AND (title LIKE ? ESCAPE '!' OR story_time_label LIKE ? ESCAPE '!' OR lane_name LIKE ? ESCAPE '!' OR description LIKE ? ESCAPE '!' OR extra LIKE ? ESCAPE '!')
             ORDER BY updated_at DESC
             `
          )
          .iterate(projectId, like, like, like, like, like) as IterableIterator<{
          extra: string;
          id: string;
          project_id: string;
          title: string;
          story_time_label: string;
          lane_name: string;
          description: string;
          updated_at: string;
        }>;

        for (const row of rows) {
          results.push({
            id: `timeline:${row.id}`,
            projectId: row.project_id,
            type: 'timeline',
            title: row.title,
            subtitle: [row.lane_name || '时间线', row.story_time_label].filter(Boolean).join(' / '),
            snippet: makeSnippet(
              `${row.title}\n${row.lane_name}\n${row.story_time_label}\n${row.description}\n${row.extra ?? ''}`,
              query,
              '时间线命中'
            ),
            targetId: row.id,
            updatedAt: row.updated_at
          });
        }
      }

      if (scope === 'all' || scope === 'foreshadowing') {
        const rows = db
          .prepare(
            `SELECT *
             FROM (
               SELECT
                 f.id,
                 f.project_id,
                 f.title,
                 f.status,
                 f.updated_at,
                 trim(
                   f.title || char(10) || f.summary || char(10) || f.description || char(10) ||
                   f.type || char(10) || f.importance || char(10) || f.status || char(10) ||
                   CASE f.status
                     WHEN 'idea' THEN '想法'
                     WHEN 'pending' THEN '待埋设'
                     WHEN 'planted' THEN '已埋设'
                     WHEN 'developing' THEN '推进中'
                     WHEN 'pending_recovery' THEN '待回收'
                     WHEN 'recovered' THEN '已回收'
                     ELSE '已废弃'
                   END || char(10) ||
                   f.visibility || char(10) || f.surface || char(10) || f.truth || char(10) ||
                   f.misdirection || char(10) || f.author_note || char(10) ||
                   COALESCE(target.title, '') || char(10) ||
                   COALESCE((
                     SELECT group_concat(
                       occurrence.role || ' ' || occurrence.note || ' ' || chapter.title,
                       char(10)
                     )
                     FROM foreshadowing_occurrences occurrence
                     INNER JOIN chapters chapter ON chapter.id = occurrence.chapter_id
                     WHERE occurrence.project_id = f.project_id
                       AND occurrence.foreshadowing_id = f.id
                   ), '') || char(10) ||
                   COALESCE((
                     SELECT group_concat(character.name, char(10))
                     FROM character_foreshadowings link
                     INNER JOIN characters character ON character.id = link.character_id
                     WHERE link.foreshadowing_id = f.id AND character.project_id = f.project_id
                   ), '')
                 ) AS searchable_text
               FROM foreshadowings f
               LEFT JOIN chapters target ON target.id = f.target_chapter_id
               WHERE f.project_id = ?
             )
             WHERE searchable_text LIKE ? ESCAPE '!'
             ORDER BY updated_at DESC
             `
          )
          .iterate(projectId, like) as IterableIterator<{
          id: string;
          project_id: string;
          title: string;
          status: string;
          searchable_text: string;
          updated_at: string;
        }>;

        for (const row of rows) {
          results.push({
            id: `foreshadowing:${row.id}`,
            projectId: row.project_id,
            type: 'foreshadowing',
            title: row.title,
            subtitle: `伏笔 / ${foreshadowingStatusLabel(row.status)}`,
            snippet: makeSnippet(row.searchable_text, query, '伏笔资料命中'),
            targetId: row.id,
            updatedAt: row.updated_at
          });
        }
      }

      return results.sort(
        (left, right) => right.updatedAt.localeCompare(left.updatedAt) || left.id.localeCompare(right.id)
      );
    });
  }
}

function makeSnippet(source: string, query: string, fallback: string): string {
  const text = source.replace(/\s+/g, ' ').trim();
  if (!text) {
    return fallback;
  }

  const index = text.toLocaleLowerCase().indexOf(query.toLocaleLowerCase());
  if (index < 0) {
    return text.slice(0, 96);
  }

  return excerpt(text, index, query.length);
}

function excerpt(text: string, index: number, length: number) {
  const start = Math.max(0, index - 32);
  const end = Math.min(text.length, index + length + 64);
  const prefix = start > 0 ? '...' : '';
  const suffix = end < text.length ? '...' : '';
  return `${prefix}${text.slice(start, end)}${suffix}`;
}

function includesQuery(source: string, query: string): boolean {
  return source.toLocaleLowerCase().includes(query.toLocaleLowerCase());
}

function parseJsonSearchText(value: string): string {
  try {
    const parsed = JSON.parse(value) as unknown;
    if (Array.isArray(parsed)) {
      return parsed.filter((item): item is string => typeof item === 'string').join(' ');
    }
    if (parsed && typeof parsed === 'object') {
      return Object.entries(parsed as Record<string, unknown>)
        .flatMap(([key, item]) => [key, typeof item === 'string' ? item : ''])
        .join(' ');
    }
  } catch {
    return value;
  }
  return value;
}

function normalizeJsonSearchText(value: string): string {
  return value
    .split(/\r?\n/)
    .map((part) => parseJsonSearchText(part))
    .join('\n');
}

function characterRoleLabel(value: string): string {
  const labels: Record<string, string> = {
    protagonist: '主角',
    supporting: '配角',
    antagonist: '反派',
    mentor: '导师',
    ally: '盟友',
    npc: '次要角色',
    other: '其他'
  };
  return labels[value] ?? '';
}

function writingStatusLabel(value: string): string {
  const labels: Record<string, string> = {
    planning: '构思中',
    serializing: '连载中',
    paused: '暂停',
    completed: '已完结',
    abandoned: '已放弃'
  };
  return labels[value] ?? value;
}

function foreshadowingStatusLabel(value: string): string {
  const labels: Record<string, string> = {
    idea: '想法',
    pending: '待埋设',
    planted: '已埋设',
    developing: '推进中',
    pending_recovery: '待回收',
    recovered: '已回收',
    abandoned: '已废弃'
  };
  return labels[value] ?? value;
}
