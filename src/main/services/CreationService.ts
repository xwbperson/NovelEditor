import { ensureIdeaDetails } from '../db/studioMigration';
import { readJson, writeJson } from '../app/jsonFile';
import { readAppSettings } from '../app/paths';
import type { InboxReview } from '../../shared/types/studio';
import path from 'node:path';
import Database from 'better-sqlite3';
import { randomUUID } from 'node:crypto';
import {
  ideaStates,
  type Idea,
  type IdeaInput,
  type IdeaScope,
  type CopyIdea,
  type SaveIdea,
  type Goals,
  type WritingProgress
} from '../../shared/types/creation';
import { assertNonEmptyString } from '../../shared/validators/inputs';
import { ensureDataRoot } from '../app/paths';
import { withProjectDatabase } from '../db/connection';
import { ensureIdeas } from '../db/creationMigration';
import type { ProjectService } from './ProjectService';
import { localDateKey } from './WritingStatsService';

type DB = Database.Database;
type Row = {
  details: string;
  id: string;
  title: string;
  content: string;
  tags_json: string;
  state: Idea['state'];
  starred: number;
  trashed: number;
  source_json: string | null;
  revision: number;
  created_at: string;
  updated_at: string;
};

function ideaDetails(raw: string) {
  const { category, related } = JSON.parse(raw);
  return { ...(category != null ? { category } : {}), ...(related != null ? { related } : {}) };
}
function mapIdea(row: Row): Idea {
  return {
    ...ideaDetails(row.details),
    id: row.id,
    title: row.title,
    content: row.content,
    tags: JSON.parse(row.tags_json),
    state: row.state,
    starred: !!row.starred,
    trashed: !!row.trashed,
    source: row.source_json ? JSON.parse(row.source_json) : undefined,
    revision: row.revision,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}

function validate(idea: IdeaInput) {
  if (
    !/^[a-zA-Z0-9_-]{1,80}$/.test(assertNonEmptyString(idea.id, '灵感编号')) ||
    !Number.isSafeInteger(idea.revision) ||
    idea.revision < 0 ||
    !Object.hasOwn(ideaStates, idea.state) ||
    typeof idea.starred !== 'boolean' ||
    typeof idea.trashed !== 'boolean'
  )
    throw new Error('灵感信息无效');
  if (typeof idea.content !== 'string' || !idea.content.trim()) throw new Error('请先写下灵感');
  if (idea.content.length > 50000 || typeof idea.title !== 'string' || idea.title.length > 120) {
    throw new Error('标题最多 120 个字符，灵感正文最多 50000 个字符');
  }
  if (
    (idea.category !== undefined && (typeof idea.category !== 'string' || idea.category.length > 60)) ||
    (idea.related !== undefined &&
      (!Array.isArray(idea.related) || idea.related.some((id) => typeof id !== 'string' || id === idea.id)))
  )
    throw new Error('灵感关联或分类无效');
  if (
    !Array.isArray(idea.tags) ||
    idea.tags.length > 20 ||
    idea.tags.some((tag) => typeof tag !== 'string' || !tag.trim() || tag.length > 30)
  ) {
    throw new Error('最多 20 个标签，每个标签不超过 30 个字符');
  }
}

function readIdea(db: DB, id: string) {
  const row = db.prepare('SELECT * FROM ideas WHERE id = ?').get(id) as Row | undefined;
  if (!row) throw new Error('找不到这条灵感，请刷新后重试');
  return mapIdea(row);
}

function writeIdea(db: DB, idea: IdeaInput, projectId: string | null, inboxId?: string) {
  validate(idea);
  const now = new Date().toISOString();
  const fields = [
    idea.title.trim(),
    idea.content,
    JSON.stringify([...new Set(idea.tags.map((tag) => tag.trim()))]),
    idea.state,
    Number(idea.starred),
    Number(idea.trashed)
  ];
  if (idea.revision === 0) {
    const source = idea.source;
    if (
      source &&
      (!projectId ||
        typeof source.chapterTitle !== 'string' ||
        source.chapterTitle.length > 500 ||
        typeof source.quote !== 'string' ||
        source.quote.length > 300 ||
        !Number.isSafeInteger(source.position) ||
        source.position < 0 ||
        !Number.isSafeInteger(source.offset) ||
        source.offset < 0 ||
        source.offset > source.quote.length ||
        !db.prepare('SELECT 1 FROM chapters WHERE project_id=? AND id=?').get(projectId, source.chapterId))
    ) {
      throw new Error('来源章节或位置无效，请检查原文');
    }
    db.prepare(
      `INSERT INTO ideas (id,title,content,tags_json,state,starred,trashed,source_json,inbox_id,revision,created_at,updated_at)
      VALUES (?,?,?,?,?,?,?,?,?,1,?,?)`
    ).run(idea.id, ...fields, source ? JSON.stringify(source) : null, inboxId ?? null, now, now);
  } else {
    // An edit may never silently replace a newer version or change its original source.
    const result = db
      .prepare(
        `UPDATE ideas SET title=?,content=?,tags_json=?,state=?,starred=?,trashed=?,
      revision=revision+1,updated_at=? WHERE id=? AND revision=?`
      )
      .run(...fields, now, idea.id, idea.revision);
    if (!result.changes) throw new Error('灵感已在其他位置修改，请保留输入并重新打开');
  }
  db.prepare('UPDATE ideas SET details=? WHERE id=?').run(
    JSON.stringify({ category: idea.category, related: idea.related }),
    idea.id
  );
  if (projectId) db.prepare('UPDATE projects SET updated_at=? WHERE id=?').run(now, projectId);
  return readIdea(db, idea.id);
}

export class CreationService {
  constructor(private readonly projects: ProjectService) {}

  private store<T>(projectId: string | null, run: (db: DB) => T): T {
    if (projectId !== null) {
      const directory = this.projects.getProjectPathOrThrow(assertNonEmptyString(projectId, '作品编号'));
      return withProjectDatabase(directory, (db) => {
        if (!db.prepare('SELECT 1 FROM projects WHERE id=?').get(projectId)) throw new Error('作品与索引不匹配');
        return run(db);
      });
    }
    const db = new Database(path.join(ensureDataRoot(), 'ideas.db'));
    try {
      ensureIdeas(db);
      ensureIdeaDetails(db);
      return run(db);
    } finally {
      db.close();
    }
  }

  list({ projectId }: IdeaScope) {
    return this.store(projectId, (db) =>
      (db.prepare('SELECT * FROM ideas ORDER BY starred DESC, updated_at DESC, rowid DESC').all() as Row[]).map(
        mapIdea
      )
    );
  }

  save({ projectId, idea }: SaveIdea) {
    return this.store(projectId, (db) => db.transaction(() => writeIdea(db, idea, projectId))());
  }

  copy({ id, revision, projectId }: CopyIdea) {
    assertNonEmptyString(projectId, '作品编号');
    const source = this.store(null, (db) => readIdea(db, id));
    if (source.revision !== revision || source.trashed) throw new Error('收件箱内容已变化，请刷新后重试');
    return this.store(projectId, (db) =>
      db.transaction(() => {
        const previous = db.prepare('SELECT trashed FROM ideas WHERE inbox_id=?').get(id) as
          | { trashed: number }
          | undefined;
        if (previous)
          throw new Error(previous.trashed ? '副本在本书的灵感回收站中，可直接恢复' : '这条灵感已复制到该作品');
        return writeIdea(
          db,
          { ...source, related: [], id: randomUUID(), revision: 0, state: 'inbox' },
          projectId,
          id
        );
      })()
    );
  }

  organize(input: { projectId: string | null; items: IdeaInput[] }) {
    return this.store(input.projectId, (db) =>
      db.transaction(() => input.items.map((idea) => writeIdea(db, idea, input.projectId)))()
    );
  }

  private review?: InboxReview & { root: string };
  backup() {
    const file = path.join(readAppSettings().backupExportRoot, '灵感收件箱-' + Date.now() + '.json');
    writeJson(file, { format: 'novel-ideas/1', items: this.list({ projectId: null }) });
    return file;
  }
  preview(file: string): InboxReview {
    const data = readJson(file) as { format: string; items: Idea[] };
    if (data?.format !== 'novel-ideas/1' || !Array.isArray(data.items)) throw new Error('请选择灵感收件箱备份');
    const ids = new Set<string>();
    const current = new Map(this.list({ projectId: null }).map((i) => [i.id, i]));
    const entries = data.items.map((item) => {
      validate(item);
      if (
        ids.has(item.id) ||
        item.source ||
        typeof item.createdAt !== 'string' ||
        typeof item.updatedAt !== 'string' ||
        !Number.isFinite(Date.parse(item.createdAt)) ||
        !Number.isFinite(Date.parse(item.updatedAt))
      )
        throw new Error('备份有重复或无效记录');
      ids.add(item.id);
      return { item, local: current.get(item.id) };
    });
    const result = { token: randomUUID(), entries };
    this.review = { ...result, root: ensureDataRoot() };
    return result;
  }
  restore({ token, ids }: { token: string; ids: string[] }) {
    const preview = this.review;
    if (!preview || preview.root !== ensureDataRoot() || token !== preview.token)
      throw new Error('请重新预览收件箱');
    const chosen = new Set(ids);
    const entries = preview.entries.filter((r) => chosen.has(r.item.id));
    if (!entries.length || chosen.size !== entries.length) throw new Error('请选择有效条目');
    const count = this.store(null, (db) =>
      db.transaction(() => {
        for (const { item, local } of entries) {
          const rev = db.prepare('SELECT revision FROM ideas WHERE id=?').pluck().get(item.id);
          if (rev !== local?.revision) throw new Error('收件箱已变化，请重新预览');
          writeIdea(db, { ...item, revision: local?.revision ?? 0 }, null);
          db.prepare('UPDATE ideas SET created_at=?,updated_at=? WHERE id=?').run(
            item.createdAt,
            item.updatedAt,
            item.id
          );
        }
        return entries.length;
      })()
    );
    this.review = undefined;
    return count;
  }

  progress(projectId: string) {
    assertNonEmptyString(projectId, '作品编号');
    return this.store(projectId, (db) => readProgress(db, projectId));
  }

  goals({ projectId, daily, total }: Goals & { projectId: string }) {
    assertNonEmptyString(projectId, '作品编号');
    if (![daily, total].every((value) => Number.isSafeInteger(value) && value >= 0 && value <= 999999999)) {
      throw new Error('目标需为 0 至 999999999 的整数，0 表示不设目标');
    }
    return this.store(projectId, (db) =>
      db.transaction(() => {
        db.prepare(
          `INSERT INTO writing_goals (project_id,daily,total) VALUES (?,?,?)
        ON CONFLICT(project_id) DO UPDATE SET daily=excluded.daily,total=excluded.total`
        ).run(projectId, daily, total);
        return readProgress(db, projectId);
      })()
    );
  }
}

export function readProgress(db: DB, projectId: string, today = new Date()): WritingProgress {
  const goals = db.prepare('SELECT daily,total FROM writing_goals WHERE project_id=?').get(projectId) as
    | Goals
    | undefined;
  const words = db
    .prepare('SELECT coalesce(sum(word_count),0) FROM chapters WHERE project_id=?')
    .pluck()
    .get(projectId) as number;
  const rows = db
    .prepare(
      `SELECT date_key AS date,word_delta AS delta,save_count AS saves FROM writing_daily_stats
    WHERE project_id=? AND date_key<=? ORDER BY date_key DESC`
    )
    .all(projectId, localDateKey(today)) as WritingProgress['days'];
  const byDate = new Map(rows.map((row) => [row.date, row]));
  const dateAt = (n: number) =>
    localDateKey(new Date(today.getFullYear(), today.getMonth(), today.getDate() - n, 12));
  const days = Array.from({ length: 30 }, (_, i) => {
    const date = dateAt(29 - i);
    return byDate.get(date) ?? { date, delta: 0, saves: 0 };
  });
  const start = days[29]!.saves ? 0 : 1;
  let streak = 0;
  while (byDate.get(dateAt(start + streak))?.saves) streak++;
  return { goals: goals ?? { daily: 0, total: 0 }, words, days, streak };
}
