import { splitChapter } from '../../shared/utils/splitChapter';
import { recycle } from './bookRecycle';
import { checkedContent, checkpoint } from './chapterHistory';
import { randomUUID } from 'node:crypto';
import type BetterSqlite3 from 'better-sqlite3';
import { assertNonEmptyString, optionalString } from '../../shared/validators/inputs';
import { EMPTY_TIPTAP_DOC } from '../../shared/utils/tiptap';
import type {
  ChapterIdInput,
  CreateChapterInput,
  DeleteChapterInput,
  ListChaptersByVolumeInput,
  SplitChapterInput,
  UpdateChapterContentInput,
  UpdateChapterMetaInput
} from '../../shared/types/api';
import type { ChapterDetail, ChapterSaveResult, ChapterSummary, WritingDailyStats } from '../../shared/types/domain';
import { withProjectDatabase } from '../db/connection';
import { DomainError } from './errors';
import {
  collectForeshadowingIdsForChapters,
  refreshForeshadowingStatuses
} from './foreshadowingIntegrity';
import { sanitizeChapterName } from './numbering';
import { ProjectService } from './ProjectService';
import { CHAPTER_SUMMARY_COLUMNS, mapChapter, mapChapterDetail } from './rowMappers';
import { recordActivity, getWritingDailyStats, recordWritingDailyStats } from './WritingStatsService';

export class ChapterService {
  constructor(private readonly projectService: ProjectService) {}

  recent(projectId: string): ChapterSummary[] {
    const projectPath = this.projectService.getProjectPathOrThrow(assertNonEmptyString(projectId, 'Project id'));
    return withProjectDatabase(projectPath, db => db.prepare(
      `SELECT ${CHAPTER_SUMMARY_COLUMNS} FROM chapters
       WHERE project_id = ? ORDER BY updated_at DESC, sort_order ASC LIMIT 4`
    ).all(projectId).map(row => mapChapter(row as Parameters<typeof mapChapter>[0])));
  }

  listByVolume(input: ListChaptersByVolumeInput): ChapterSummary[] {
    const projectId = assertNonEmptyString(input.projectId, 'Project id');
    const volumeId = assertNonEmptyString(input.volumeId, 'Volume id');
    const projectPath = this.projectService.getProjectPathOrThrow(projectId);

    return withProjectDatabase(projectPath, (db) =>
      db
        .prepare(`SELECT ${CHAPTER_SUMMARY_COLUMNS} FROM chapters WHERE project_id = ? AND volume_id = ? ORDER BY sort_order ASC, created_at ASC`)
        .all(projectId, volumeId)
        .map((row) => mapChapter(row as Parameters<typeof mapChapter>[0]))
    );
  }

  create(input: CreateChapterInput): ChapterSummary {
    const projectId = assertNonEmptyString(input.projectId, 'Project id');
    const volumeId = assertNonEmptyString(input.volumeId, 'Volume id');
    const inputTitle = optionalString(input.title);
    const afterChapterId = optionalString(input.afterChapterId);
    const projectPath = this.projectService.getProjectPathOrThrow(projectId);
    const now = new Date().toISOString();
    const chapterId = randomUUID();

    return withProjectDatabase(projectPath, (db) => {
      const createChapter = db.transaction(() => {
        const volume = db.prepare('SELECT id FROM volumes WHERE id = ? AND project_id = ?').get(volumeId, projectId);
        if (!volume) {
          throw new DomainError('VOLUME_NOT_FOUND', 'Volume not found');
        }

        let sortOrder: number;
        if (afterChapterId) {
          const anchor = db
            .prepare('SELECT volume_id, sort_order FROM chapters WHERE project_id = ? AND id = ?')
            .get(projectId, afterChapterId) as { volume_id: string; sort_order: number } | undefined;

          if (!anchor || anchor.volume_id !== volumeId) {
            throw new DomainError('CHAPTER_NOT_FOUND', 'Anchor chapter not found');
          }

          sortOrder = anchor.sort_order + 1;
          db.prepare(
            `UPDATE chapters
             SET sort_order = sort_order + 1
             WHERE project_id = ? AND volume_id = ? AND sort_order >= ?`
          ).run(projectId, volumeId, sortOrder);
        } else {
          sortOrder =
            Number(
              (
                db
                  .prepare(
                    'SELECT COALESCE(MAX(sort_order), -1) + 1 AS next_order FROM chapters WHERE project_id = ? AND volume_id = ?'
                  )
                  .get(projectId, volumeId) as { next_order: number }
              ).next_order
            ) || 0;
        }
        const title = sanitizeChapterName(inputTitle);

        db.prepare(
          `INSERT INTO chapters (
             id, project_id, volume_id, title, content_json, content_text,
             word_count, sort_order, created_at, updated_at, last_saved_at
           ) VALUES (?, ?, ?, ?, ?, '', 0, ?, ?, ?, ?)`
        ).run(chapterId, projectId, volumeId, title, JSON.stringify(EMPTY_TIPTAP_DOC), sortOrder, now, now, now);
        this.projectService.touchProject(db, projectId, now);
      });

      createChapter();

      const row = db.prepare(`SELECT ${CHAPTER_SUMMARY_COLUMNS} FROM chapters WHERE id = ?`).get(chapterId);
      return mapChapter(row as Parameters<typeof mapChapter>[0]);
    });
  }

  split(input: SplitChapterInput): { first: ChapterSummary; second: ChapterDetail } {
    const projectId = assertNonEmptyString(input.projectId, 'Project id');
    const chapterId = assertNonEmptyString(input.chapterId, 'Chapter id');
    const projectPath = this.projectService.getProjectPathOrThrow(projectId);
    const title = sanitizeChapterName(optionalString(input.title));
    return withProjectDatabase(projectPath, db => db.transaction(() => {
      const row = db.prepare(`SELECT content_json, volume_id, sort_order, updated_at FROM chapters
        WHERE project_id = ? AND id = ?`).get(projectId, chapterId) as
        { content_json: string; volume_id: string; sort_order: number; updated_at: string } | undefined;
      if (!row || row.updated_at !== input.updatedAt ||
          JSON.stringify(JSON.parse(row.content_json)) !== JSON.stringify(input.expectedContent)) {
        throw new DomainError('CHAPTER_STALE', '正文已变化，请重新打开章节后再拆分');
      }
      const parts = splitChapter(JSON.parse(row.content_json), input.point);
      const first = checkedContent(parts.first);
      const second = checkedContent(parts.second);
      const id = randomUUID();
      const now = new Date().toISOString();
      checkpoint(db, chapterId, '拆章前', first.json);
      db.prepare(`UPDATE chapters SET content_json = ?, content_text = ?, word_count = ?,
        updated_at = ?, last_saved_at = ? WHERE id = ?`).run(first.json, first.text, first.words, now, now, chapterId);
      db.prepare(`UPDATE chapters SET sort_order = sort_order + 1
        WHERE project_id = ? AND volume_id = ? AND sort_order > ?`).run(projectId, row.volume_id, row.sort_order);
      db.prepare(`INSERT INTO chapters (id, project_id, volume_id, title, content_json, content_text,
        word_count, sort_order, created_at, updated_at, last_saved_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
        .run(id, projectId, row.volume_id, title, second.json, second.text, second.words, row.sort_order + 1, now, now, now);
      if (input.copyLinks === true) {
        for (const [table, column] of [['chapter_characters', 'character_id'],
          ['chapter_outline_nodes', 'outline_node_id'], ['chapter_timeline_events', 'event_id']]) {
          db.prepare(`INSERT INTO ${table} (chapter_id, ${column}, created_at)
            SELECT ?, ${column}, ? FROM ${table} WHERE chapter_id = ?`).run(id, now, chapterId);
        }
      }
      this.projectService.touchProject(db, projectId, now);
      const head = db.prepare(`SELECT ${CHAPTER_SUMMARY_COLUMNS} FROM chapters WHERE id = ?`).get(chapterId);
      const tail = db.prepare('SELECT * FROM chapters WHERE id = ?').get(id);
      return {
        first: mapChapter(head as Parameters<typeof mapChapter>[0]),
        second: mapChapterDetail(tail as Parameters<typeof mapChapterDetail>[0])
      };
    })());
  }

  get(input: ChapterIdInput): ChapterDetail {
    const projectId = assertNonEmptyString(input.projectId, 'Project id');
    const chapterId = assertNonEmptyString(input.chapterId, 'Chapter id');
    const projectPath = this.projectService.getProjectPathOrThrow(projectId);

    return withProjectDatabase(projectPath, (db) => {
      const row = db.prepare('SELECT * FROM chapters WHERE project_id = ? AND id = ?').get(projectId, chapterId);
      if (!row) {
        throw new DomainError('CHAPTER_NOT_FOUND', 'Chapter not found');
      }

      return mapChapterDetail(row as Parameters<typeof mapChapterDetail>[0]);
    });
  }

  updateContent(input: UpdateChapterContentInput): ChapterSaveResult {
    const projectId = assertNonEmptyString(input.projectId, 'Project id');
    const chapterId = assertNonEmptyString(input.chapterId, 'Chapter id');
    const { json, text: contentText, words: wordCount } = checkedContent(input.contentJson);
    const projectPath = this.projectService.getProjectPathOrThrow(projectId);
    const now = new Date().toISOString();

    return withProjectDatabase(projectPath, (db) => {
      let todayStats: WritingDailyStats | undefined;
      const save = db.transaction(() => {
        const existingChapter = db
          .prepare('SELECT word_count, content_json FROM chapters WHERE project_id = ? AND id = ?')
          .get(projectId, chapterId) as { word_count: number; content_json: string } | undefined;

        if (!existingChapter) {
          throw new DomainError('CHAPTER_NOT_FOUND', 'Chapter not found');
        }

        checkpoint(db, chapterId, '正文修改前', json, existingChapter);
        const result = db
          .prepare(
            `UPDATE chapters
             SET content_json = ?, content_text = ?, word_count = ?, updated_at = ?, last_saved_at = ?
             WHERE project_id = ? AND id = ?`
          )
          .run(json, contentText, wordCount, now, now, projectId, chapterId);

        if (result.changes === 0) {
          throw new DomainError('CHAPTER_NOT_FOUND', 'Chapter not found');
        }

        if (input.draftId) {
          db.prepare('DELETE FROM chapter_drafts WHERE id = ? AND chapter_id = ? AND content_json = ?')
            .run(input.draftId, chapterId, json);
        }
        const wordDelta = wordCount - Number(existingChapter.word_count ?? 0);
        if(input.activity)recordActivity(db,now,input.activity);
        todayStats = recordWritingDailyStats(db, projectId, wordDelta, now);
        this.projectService.touchProject(db, projectId, now);
      });

      save();

      const row = db.prepare(`SELECT ${CHAPTER_SUMMARY_COLUMNS} FROM chapters WHERE project_id = ? AND id = ?`).get(projectId, chapterId);
      const totalWordCount = this.totalWordCount(db, projectId);

      return {
        chapter: mapChapter(row as Parameters<typeof mapChapter>[0]),
        totalWordCount,
        todayStats: todayStats ?? getWritingDailyStats(db, projectId)
      };
    });
  }

  updateMeta(input: UpdateChapterMetaInput): ChapterSummary {
    const projectId = assertNonEmptyString(input.projectId, 'Project id');
    const chapterId = assertNonEmptyString(input.chapterId, 'Chapter id');
    const title = sanitizeChapterName(optionalString(input.title));
    const projectPath = this.projectService.getProjectPathOrThrow(projectId);
    const now = new Date().toISOString();

    return withProjectDatabase(projectPath, (db) => {
      const update = db.transaction(() => {
        const result = db
          .prepare('UPDATE chapters SET title = ?, updated_at = ? WHERE project_id = ? AND id = ?')
          .run(title, now, projectId, chapterId);

        if (result.changes === 0) {
          throw new DomainError('CHAPTER_NOT_FOUND', 'Chapter not found');
        }

        this.projectService.touchProject(db, projectId, now);
      });

      update();

      const row = db.prepare(`SELECT ${CHAPTER_SUMMARY_COLUMNS} FROM chapters WHERE project_id = ? AND id = ?`).get(projectId, chapterId);
      return mapChapter(row as Parameters<typeof mapChapter>[0]);
    });
  }

  delete(input: DeleteChapterInput): { chapterId: string } {
    const projectId = assertNonEmptyString(input.projectId, 'Project id');
    const chapterId = assertNonEmptyString(input.chapterId, 'Chapter id');
    const projectPath = this.projectService.getProjectPathOrThrow(projectId);

    return recycle(projectPath, 'chapters', chapterId, (db) => {
      const deleteChapter = db.transaction(() => {
        const chapter = db
          .prepare('SELECT volume_id, sort_order FROM chapters WHERE project_id = ? AND id = ?')
          .get(projectId, chapterId) as { volume_id: string; sort_order: number } | undefined;
        if (!chapter) {
          throw new DomainError('CHAPTER_NOT_FOUND', 'Chapter not found');
        }

        const affectedForeshadowingIds = collectForeshadowingIdsForChapters(db, projectId, [chapterId]);
        const now = new Date().toISOString();
        const result = db.prepare('DELETE FROM chapters WHERE project_id = ? AND id = ?').run(projectId, chapterId);
        if (result.changes === 0) {
          throw new DomainError('CHAPTER_NOT_FOUND', 'Chapter not found');
        }
        db.prepare(
          `UPDATE chapters
           SET sort_order = sort_order - 1
           WHERE project_id = ? AND volume_id = ? AND sort_order > ?`
        ).run(projectId, chapter.volume_id, chapter.sort_order);
        refreshForeshadowingStatuses(db, projectId, affectedForeshadowingIds, now);
        this.projectService.touchProject(db, projectId, now);
      });

      deleteChapter();
      return { chapterId };
    });
  }

  private totalWordCount(db: BetterSqlite3.Database, projectId: string): number {
    const row = db.prepare('SELECT COALESCE(SUM(word_count), 0) AS total FROM chapters WHERE project_id = ?').get(projectId) as {
      total: number;
    };
    return Number(row.total ?? 0);
  }
}
