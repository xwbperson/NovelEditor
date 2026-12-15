import type BetterSqlite3 from 'better-sqlite3';
import type { GetChapterContextInput, UpdateChapterLinksInput, UpdateChapterNoteInput } from '../../shared/types/api';
import type { ChapterContext } from '../../shared/types/domain';
import { assertNonEmptyString } from '../../shared/validators/inputs';
import { withProjectDatabase } from '../db/connection';
import { DomainError } from './errors';
import { ProjectService } from './ProjectService';
import { mapCharacter, mapOutlineNode, mapTimelineEvent } from './rowMappers';
import { StoryRelationService } from './StoryRelationService';

export class ChapterContextService {
  constructor(private readonly projectService: ProjectService) {}

  get(input: GetChapterContextInput): ChapterContext {
    const { projectId, chapterId } = this.normalizeChapterInput(input);
    const projectPath = this.projectService.getProjectPathOrThrow(projectId);

    return withProjectDatabase(projectPath, (db) => this.getContext(db, projectId, chapterId));
  }

  updateNote(input: UpdateChapterNoteInput): { content: string } {
    const { projectId, chapterId } = this.normalizeChapterInput(input);
    const content = typeof input.content === 'string' ? input.content : '';
    const projectPath = this.projectService.getProjectPathOrThrow(projectId);
    const now = new Date().toISOString();

    return withProjectDatabase(projectPath, (db) => {
      const updateNote = db.transaction(() => {
        this.ensureChapterExists(db, projectId, chapterId);
        db.prepare(
          `INSERT INTO chapter_notes (chapter_id, project_id, content, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?)
           ON CONFLICT(chapter_id)
           DO UPDATE SET content = excluded.content, updated_at = excluded.updated_at`
        ).run(chapterId, projectId, content, now, now);
        this.projectService.touchProject(db, projectId, now);
      });

      updateNote();
      return { content };
    });
  }

  updateLinks(input: UpdateChapterLinksInput): ChapterContext {
    const { projectId, chapterId } = this.normalizeChapterInput(input);
    const characterIds = this.normalizeIdList(input.characterIds);
    const outlineNodeIds = this.normalizeIdList(input.outlineNodeIds);
    const timelineEventIds = this.normalizeIdList(input.timelineEventIds);
    const projectPath = this.projectService.getProjectPathOrThrow(projectId);
    const now = new Date().toISOString();

    return withProjectDatabase(projectPath, (db) => {
      const updateLinks = db.transaction(() => {
        const storyRelations = new StoryRelationService(db);
        storyRelations.ensureChapter(projectId, chapterId);

        if (characterIds) {
          storyRelations.replaceChapterEntities(projectId, chapterId, 'character', characterIds, now);
        }

        if (outlineNodeIds) {
          storyRelations.replaceChapterEntities(projectId, chapterId, 'outline', outlineNodeIds, now);
        }

        if (timelineEventIds) {
          storyRelations.replaceChapterEntities(projectId, chapterId, 'timeline', timelineEventIds, now);
        }

        this.projectService.touchProject(db, projectId, now);
      });

      updateLinks();
      return this.getContext(db, projectId, chapterId);
    });
  }

  private getContext(db: BetterSqlite3.Database, projectId: string, chapterId: string): ChapterContext {
    this.ensureChapterExists(db, projectId, chapterId);

    const noteRow = db
      .prepare('SELECT content FROM chapter_notes WHERE project_id = ? AND chapter_id = ?')
      .get(projectId, chapterId) as { content: string } | undefined;

    const characters = db
      .prepare(
        `SELECT c.*
         FROM characters c
         INNER JOIN chapter_characters cc ON cc.character_id = c.id
         WHERE c.project_id = ? AND cc.chapter_id = ?
         ORDER BY c.sort_order ASC, c.created_at ASC`
      )
      .all(projectId, chapterId)
      .map((row) => mapCharacter(row as Parameters<typeof mapCharacter>[0]));

    const outlineNodes = db
      .prepare(
        `SELECT o.*
         FROM outline_nodes o
         INNER JOIN chapter_outline_nodes con ON con.outline_node_id = o.id
         WHERE o.project_id = ? AND con.chapter_id = ?
         ORDER BY o.parent_id ASC, o.sort_order ASC, o.created_at ASC`
      )
      .all(projectId, chapterId)
      .map((row) => mapOutlineNode(row as Parameters<typeof mapOutlineNode>[0]));

    const timelineEvents = db
      .prepare(
        `SELECT t.*
         FROM timeline_events t
         INNER JOIN chapter_timeline_events cte ON cte.event_id = t.id
         WHERE t.project_id = ? AND cte.chapter_id = ?
         ORDER BY t.story_time_sort ASC, t.created_at ASC`
      )
      .all(projectId, chapterId)
      .map((row) => mapTimelineEvent(row as Parameters<typeof mapTimelineEvent>[0]));

    return {
      chapterId,
      note: noteRow?.content ?? '',
      characters,
      outlineNodes,
      timelineEvents
    };
  }

  private normalizeChapterInput(input: GetChapterContextInput): { projectId: string; chapterId: string } {
    return {
      projectId: assertNonEmptyString(input.projectId, 'Project id'),
      chapterId: assertNonEmptyString(input.chapterId, 'Chapter id')
    };
  }

  private normalizeIdList(ids: string[] | undefined): string[] | undefined {
    if (!ids) {
      return undefined;
    }

    return Array.from(
      new Set(ids.filter((id): id is string => typeof id === 'string').map((id) => id.trim()).filter(Boolean))
    );
  }

  private ensureChapterExists(db: BetterSqlite3.Database, projectId: string, chapterId: string): void {
    const row = db.prepare('SELECT id FROM chapters WHERE project_id = ? AND id = ?').get(projectId, chapterId);
    if (!row) {
      throw new DomainError('CHAPTER_NOT_FOUND', 'Chapter not found');
    }
  }

}
