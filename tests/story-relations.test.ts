import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { migrateProjectDb } from '../src/main/db/migrate';
import { ForeshadowingService } from '../src/main/services/ForeshadowingService';
import { StoryRelationService } from '../src/main/services/StoryRelationService';

describe.runIf(Boolean(process.versions.electron))('story relation consistency', () => {
  let projectPath = '';
  let databasePath = '';
  const projectId = 'project-1';

  beforeEach(() => {
    projectPath = fs.mkdtempSync(path.join(os.tmpdir(), 'story-relations-'));
    databasePath = path.join(projectPath, 'project.db');
    const database = new Database(databasePath);
    try {
      migrateProjectDb(database);
      seedProject(database, projectId);
    } finally {
      database.close();
    }
  });

  afterEach(() => {
    fs.rmSync(projectPath, { recursive: true, force: true });
  });

  it('backfills legacy chapter links once and clears the deprecated columns', () => {
    withDatabase(databasePath, (database) => {
      database.prepare("UPDATE outline_nodes SET linked_chapter_id = 'chapter-1' WHERE id = 'outline-1'").run();
      database.prepare("UPDATE timeline_events SET linked_chapter_id = 'chapter-2' WHERE id = 'timeline-1'").run();
      database.prepare('DELETE FROM schema_migrations WHERE version = 14').run();
      database.exec('DROP TRIGGER IF EXISTS trg_chapters_clear_character_refs');
    });

    withDatabase(databasePath, (database) => {
      migrateProjectDb(database);
      expect(
        database.prepare('SELECT chapter_id FROM chapter_outline_nodes WHERE outline_node_id = ?').all('outline-1')
      ).toEqual([{ chapter_id: 'chapter-1' }]);
      expect(
        database.prepare('SELECT chapter_id FROM chapter_timeline_events WHERE event_id = ?').all('timeline-1')
      ).toEqual([{ chapter_id: 'chapter-2' }]);
      expect(database.prepare('SELECT linked_chapter_id FROM outline_nodes WHERE id = ?').get('outline-1')).toEqual({
        linked_chapter_id: null
      });
      expect(database.prepare('SELECT linked_chapter_id FROM timeline_events WHERE id = ?').get('timeline-1')).toEqual({
        linked_chapter_id: null
      });
    });
  });

  it('uses relation tables as the only source from both chapter and entity directions', () => {
    withDatabase(databasePath, (database) => {
      const relations = new StoryRelationService(database);
      relations.replaceEntityChapters(projectId, 'outline', 'outline-1', ['chapter-1', 'chapter-2'], now());
      expect(relations.listLinkedChapterIds('outline', ['outline-1']).get('outline-1')).toEqual([
        'chapter-1',
        'chapter-2'
      ]);

      relations.replaceChapterEntities(projectId, 'chapter-1', 'outline', [], now());
      expect(relations.listLinkedChapterIds('outline', ['outline-1']).get('outline-1')).toEqual(['chapter-2']);
      expect(database.prepare('SELECT linked_chapter_id FROM outline_nodes WHERE id = ?').get('outline-1')).toEqual({
        linked_chapter_id: null
      });
    });
  });

  it('clears character entry and exit references when a chapter is deleted', () => {
    withDatabase(databasePath, (database) => {
      database
        .prepare(
          `UPDATE characters
           SET first_appearance_chapter_id = 'chapter-1', exit_chapter_id = 'chapter-1'
           WHERE id = 'character-1'`
        )
        .run();
      database.prepare("DELETE FROM chapters WHERE id = 'chapter-1'").run();

      expect(
        database
          .prepare('SELECT first_appearance_chapter_id, exit_chapter_id FROM characters WHERE id = ?')
          .get('character-1')
      ).toEqual({
        first_appearance_chapter_id: null,
        exit_chapter_id: null
      });
    });
  });

  it('updates one foreshadowing occurrence without replacing unrelated chapters', () => {
    const service = new ForeshadowingService({
      getProjectPathOrThrow: () => projectPath,
      touchProject: vi.fn()
    } as never);
    const clue = service.create({ projectId, title: '旧印记' });

    const first = service.upsertOccurrence({
      projectId,
      foreshadowingId: clue.id,
      chapterId: 'chapter-1',
      role: 'plant',
      note: '首次出现'
    });
    const second = service.upsertOccurrence({
      projectId,
      foreshadowingId: clue.id,
      chapterId: 'chapter-2',
      role: 'hint',
      note: '再次暗示'
    });
    const updated = service.upsertOccurrence({
      projectId,
      foreshadowingId: clue.id,
      occurrenceId: first.occurrences[0]?.id,
      chapterId: 'chapter-1',
      role: 'develop',
      note: '推进线索'
    });

    expect(second.occurrences).toHaveLength(2);
    expect(updated.occurrences).toEqual([
      expect.objectContaining({ chapterId: 'chapter-1', role: 'develop', note: '推进线索' }),
      expect.objectContaining({ chapterId: 'chapter-2', role: 'hint', note: '再次暗示' })
    ]);

    const remaining = service.deleteOccurrence({
      projectId,
      foreshadowingId: clue.id,
      occurrenceId: updated.occurrences[0]!.id
    });
    expect(remaining.occurrences).toEqual([
      expect.objectContaining({ chapterId: 'chapter-2', role: 'hint' })
    ]);
  });
});

function seedProject(database: Database.Database, projectId: string): void {
  const timestamp = now();
  database
    .prepare(
      `INSERT INTO projects (id, name, author, description, created_at, updated_at)
       VALUES (?, '关联测试', '', '', ?, ?)`
    )
    .run(projectId, timestamp, timestamp);
  database
    .prepare(
      `INSERT INTO volumes (id, project_id, title, description, sort_order, created_at, updated_at)
       VALUES ('volume-1', ?, '', '', 0, ?, ?)`
    )
    .run(projectId, timestamp, timestamp);
  const insertChapter = database.prepare(
    `INSERT INTO chapters (
       id, project_id, volume_id, title, content_json, content_text,
       word_count, sort_order, created_at, updated_at, last_saved_at
     ) VALUES (?, ?, 'volume-1', '', '{}', '', 0, ?, ?, ?, ?)`
  );
  insertChapter.run('chapter-1', projectId, 0, timestamp, timestamp, timestamp);
  insertChapter.run('chapter-2', projectId, 1, timestamp, timestamp, timestamp);
  database
    .prepare(
      `INSERT INTO outline_nodes (
         id, project_id, parent_id, title, content, status, sort_order,
         linked_chapter_id, created_at, updated_at
       ) VALUES ('outline-1', ?, NULL, '节点', '', 'idea', 0, NULL, ?, ?)`
    )
    .run(projectId, timestamp, timestamp);
  database
    .prepare(
      `INSERT INTO timeline_events (
         id, project_id, title, story_time_label, story_time_sort, description,
         linked_chapter_id, lane_id, lane_side, lane_order, lane_name,
         anchor_event_id, return_event_id, created_at, updated_at
       ) VALUES ('timeline-1', ?, '事件', '', 0, '', NULL, 'main', 'main', 0, '主线', NULL, NULL, ?, ?)`
    )
    .run(projectId, timestamp, timestamp);
  database
    .prepare(
      `INSERT INTO characters (
         id, project_id, name, sort_order, created_at, updated_at
       ) VALUES ('character-1', ?, '角色', 0, ?, ?)`
    )
    .run(projectId, timestamp, timestamp);
}

function withDatabase(databasePath: string, action: (database: Database.Database) => void): void {
  const database = new Database(databasePath);
  database.pragma('foreign_keys = ON');
  try {
    action(database);
  } finally {
    database.close();
  }
}

function now(): string {
  return new Date().toISOString();
}
