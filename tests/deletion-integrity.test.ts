import { restoreDeleted } from '../src/main/services/bookRecycle';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { migrateProjectDb } from '../src/main/db/migrate';
import { ChapterService } from '../src/main/services/ChapterService';
import { CharacterService } from '../src/main/services/CharacterService';
import { ForeshadowingService } from '../src/main/services/ForeshadowingService';
import { OutlineService } from '../src/main/services/OutlineService';
import { TimelineService } from '../src/main/services/TimelineService';
import { VolumeService } from '../src/main/services/VolumeService';

describe.runIf(Boolean(process.versions.electron))('deletion integrity', () => {
  let projectPath = '';
  const projectId = 'project-1';
  const projectService = {
    getProjectPathOrThrow: () => projectPath,
    touchProject: vi.fn(),
    open: vi.fn(() => ({}))
  };

  beforeEach(() => {
    projectPath = fs.mkdtempSync(path.join(os.tmpdir(), 'deletion-integrity-'));
    const database = new Database(path.join(projectPath, 'project.db'));
    try {
      migrateProjectDb(database);
      seedProjectGraph(database, projectId);
    } finally {
      database.close();
    }
  });

  afterEach(() => {
    fs.rmSync(projectPath, { recursive: true, force: true });
    vi.clearAllMocks();
  });

  it('restores cascades and cleared references, leaving a conflicting recovery record intact', () => {
    const before = withDatabase(projectPath, db => relationSnapshot(db, 'chapter-2'));
    new ChapterService(projectService as never).delete({ projectId, chapterId: 'chapter-2' });
    withDatabase(projectPath, db => {
      const id = db.prepare('SELECT id FROM recycle_entries').pluck().get() as string;
      db.exec("UPDATE characters SET exit_chapter_id='chapter-1' WHERE id='character-1'");
      const recover = db.transaction(() => restoreDeleted(db, projectId, id));
      expect(() => recover()).toThrow(/新引用/);
      expect(count(db, 'chapters')).toBe(2);
      expect(count(db, 'recycle_entries')).toBe(1);
      db.exec("UPDATE characters SET exit_chapter_id=NULL WHERE id='character-1'");
      recover();
      expect(count(db, 'recycle_entries')).toBe(0);
      expect(relationSnapshot(db, 'chapter-2')).toEqual(before);
      expect(db.prepare("SELECT chapter_id FROM character_milestones WHERE id='milestone-1'").pluck().get()).toBe('chapter-2');
      expect(db.prepare("SELECT exit_chapter_id FROM characters WHERE id='character-1'").pluck().get()).toBe('chapter-2');
      expectNoForeignKeyViolations(db);
    });
  });

  it('recovers a volume with all of its chapters, then restores a deleted character and outline tree', () => {
    const before = withDatabase(projectPath, db => relationSnapshot(db, 'chapter-3'));
    new VolumeService(projectService as never).delete({ projectId, volumeId: 'volume-2', strategy: 'deleteChapters' });
    new CharacterService(projectService as never).delete({ projectId, characterId: 'character-1' });
    new OutlineService(projectService as never).delete({ projectId, nodeId: 'outline-parent' });
    withDatabase(projectPath, db => {
      const records = db.prepare('SELECT id FROM recycle_entries ORDER BY rowid DESC').pluck().all() as string[];
      expect(records).toHaveLength(3);
      for (const id of records) db.transaction(() => restoreDeleted(db, projectId, id))();
      expect(count(db, 'characters')).toBe(3);
      expect(count(db, 'outline_nodes')).toBe(3);
      expect(count(db, 'volumes')).toBe(2);
      expect(relationSnapshot(db, 'chapter-3')).toEqual(before);
      expectNoForeignKeyViolations(db);
    });
  });

  it('deletes a chapter without deleting linked story entities and refreshes surviving references', () => {
    new ChapterService(projectService as never).delete({ projectId, chapterId: 'chapter-2' });

    const clues = new ForeshadowingService(projectService as never).list(projectId);
    expect(clues.find((clue) => clue.id === 'clue-1')).toMatchObject({
      status: 'planted',
      targetChapterId: null,
      occurrences: [expect.objectContaining({ chapterId: 'chapter-1', role: 'plant' })]
    });
    expect(clues.find((clue) => clue.id === 'clue-2')).toMatchObject({
      status: 'recovered',
      targetChapterId: 'chapter-3'
    });

    withDatabase(projectPath, (database) => {
      expect(count(database, 'chapters', "id = 'chapter-2'")).toBe(0);
      expect(count(database, 'characters')).toBe(3);
      expect(count(database, 'outline_nodes')).toBe(3);
      expect(count(database, 'timeline_events')).toBe(4);
      expect(count(database, 'foreshadowings')).toBe(2);
      expect(count(database, 'chapter_notes', "chapter_id = 'chapter-2'")).toBe(0);
      expect(count(database, 'chapter_characters', "chapter_id = 'chapter-2'")).toBe(0);
      expect(count(database, 'chapter_outline_nodes', "chapter_id = 'chapter-2'")).toBe(0);
      expect(count(database, 'chapter_timeline_events', "chapter_id = 'chapter-2'")).toBe(0);
      expect(
        database
          .prepare(
            `SELECT first_appearance_chapter_id, exit_chapter_id
             FROM characters
             WHERE id = 'character-1'`
          )
          .get()
      ).toEqual({
        first_appearance_chapter_id: null,
        exit_chapter_id: null
      });
      expect(database.prepare("SELECT chapter_id FROM character_milestones WHERE id = 'milestone-1'").get()).toEqual({
        chapter_id: null
      });
      expectNoForeignKeyViolations(database);
    });
  });

  it('deletes a character and only removes relations owned by or pointing to that character', () => {
    new CharacterService(projectService as never).delete({ projectId, characterId: 'character-1' });

    withDatabase(projectPath, (database) => {
      expect(count(database, 'characters', "id = 'character-1'")).toBe(0);
      expect(count(database, 'characters')).toBe(2);
      expect(count(database, 'chapters')).toBe(3);
      expect(count(database, 'foreshadowings')).toBe(2);
      expect(count(database, 'character_attributes', "character_id = 'character-1'")).toBe(0);
      expect(count(database, 'character_milestones', "character_id = 'character-1'")).toBe(0);
      expect(count(database, 'chapter_characters', "character_id = 'character-1'")).toBe(0);
      expect(count(database, 'character_foreshadowings', "character_id = 'character-1'")).toBe(0);
      expect(count(database, 'timeline_event_characters', "character_id = 'character-1'")).toBe(0);
      expect(
        count(
          database,
          'character_relationships',
          "source_character_id = 'character-1' OR target_character_id = 'character-1'"
        )
      ).toBe(0);
      expect(
        count(
          database,
          'character_relationships',
          "source_character_id = 'character-2' AND target_character_id = 'character-3'"
        )
      ).toBe(1);
      expect(count(database, 'character_foreshadowings', "character_id = 'character-2'")).toBe(2);
      expect(count(database, 'timeline_event_characters', "character_id = 'character-2'")).toBe(1);
      expectNoForeignKeyViolations(database);
    });
  });

  it('deletes a foreshadowing without deleting linked chapters or characters', () => {
    new ForeshadowingService(projectService as never).delete({
      projectId,
      foreshadowingId: 'clue-1'
    });

    withDatabase(projectPath, (database) => {
      expect(count(database, 'foreshadowings', "id = 'clue-1'")).toBe(0);
      expect(count(database, 'foreshadowings', "id = 'clue-2'")).toBe(1);
      expect(count(database, 'foreshadowing_occurrences', "foreshadowing_id = 'clue-1'")).toBe(0);
      expect(count(database, 'character_foreshadowings', "foreshadowing_id = 'clue-1'")).toBe(0);
      expect(count(database, 'chapters')).toBe(3);
      expect(count(database, 'characters')).toBe(3);
      expectNoForeignKeyViolations(database);
    });
  });

  it('deletes an outline subtree without deleting linked chapters or unrelated roots', () => {
    new OutlineService(projectService as never).delete({ projectId, nodeId: 'outline-parent' });

    withDatabase(projectPath, (database) => {
      expect(count(database, 'outline_nodes', "id IN ('outline-parent', 'outline-child')")).toBe(0);
      expect(count(database, 'outline_nodes', "id = 'outline-unrelated'")).toBe(1);
      expect(count(database, 'chapter_outline_nodes', "outline_node_id IN ('outline-parent', 'outline-child')")).toBe(0);
      expect(count(database, 'chapter_outline_nodes', "outline_node_id = 'outline-unrelated'")).toBe(1);
      expect(count(database, 'chapters')).toBe(3);
      expectNoForeignKeyViolations(database);
    });
  });

  it('deletes a timeline event while preserving other events and clearing visual references', () => {
    new TimelineService(projectService as never).delete({ projectId, eventId: 'timeline-main' });

    withDatabase(projectPath, (database) => {
      expect(count(database, 'timeline_events', "id = 'timeline-main'")).toBe(0);
      expect(count(database, 'timeline_events')).toBe(3);
      expect(count(database, 'chapter_timeline_events', "event_id = 'timeline-main'")).toBe(0);
      expect(count(database, 'timeline_event_characters', "event_id = 'timeline-main'")).toBe(0);
      expect(
        database
          .prepare("SELECT anchor_event_id, return_event_id FROM timeline_events WHERE id = 'timeline-branch'")
          .get()
      ).toEqual({
        anchor_event_id: null,
        return_event_id: 'timeline-main-2'
      });
      expect(
        database
          .prepare("SELECT anchor_event_id, return_event_id FROM timeline_events WHERE id = 'timeline-return'")
          .get()
      ).toEqual({
        anchor_event_id: 'timeline-main-2',
        return_event_id: null
      });
      expect(count(database, 'chapters')).toBe(3);
      expectNoForeignKeyViolations(database);
    });
  });

  it('deletes a volume and its chapters without leaving stale references in surviving modules', () => {
    new VolumeService(projectService as never).delete({
      projectId,
      volumeId: 'volume-2',
      strategy: 'deleteChapters'
    });

    const clue = new ForeshadowingService(projectService as never)
      .list(projectId)
      .find((item) => item.id === 'clue-2');
    expect(clue).toMatchObject({
      status: 'planted',
      targetChapterId: null,
      occurrences: [expect.objectContaining({ chapterId: 'chapter-1', role: 'plant' })]
    });

    withDatabase(projectPath, (database) => {
      expect(count(database, 'volumes', "id = 'volume-2'")).toBe(0);
      expect(count(database, 'chapters', "id = 'chapter-3'")).toBe(0);
      expect(count(database, 'characters')).toBe(3);
      expect(count(database, 'outline_nodes')).toBe(3);
      expect(count(database, 'timeline_events')).toBe(4);
      expect(count(database, 'foreshadowings')).toBe(2);
      expect(
        database
          .prepare(
            `SELECT first_appearance_chapter_id, exit_chapter_id
             FROM characters
             WHERE id = 'character-2'`
          )
          .get()
      ).toEqual({
        first_appearance_chapter_id: null,
        exit_chapter_id: null
      });
      expect(database.prepare("SELECT chapter_id FROM character_milestones WHERE id = 'milestone-2'").get()).toEqual({
        chapter_id: null
      });
      expectNoForeignKeyViolations(database);
    });
  });

  it('moves chapters out of a deleted volume without changing any story relations', () => {
    const before = withDatabase(projectPath, (database) => relationSnapshot(database, 'chapter-3'));

    new VolumeService(projectService as never).delete({
      projectId,
      volumeId: 'volume-2',
      strategy: 'moveChaptersToPreviousVolume'
    });

    withDatabase(projectPath, (database) => {
      expect(count(database, 'volumes', "id = 'volume-2'")).toBe(0);
      expect(database.prepare("SELECT volume_id, sort_order FROM chapters WHERE id = 'chapter-3'").get()).toEqual({
        volume_id: 'volume-1',
        sort_order: 2
      });
      expect(relationSnapshot(database, 'chapter-3')).toEqual(before);
      expect(
        database
          .prepare(
            `SELECT first_appearance_chapter_id, exit_chapter_id
             FROM characters
             WHERE id = 'character-2'`
          )
          .get()
      ).toEqual({
        first_appearance_chapter_id: 'chapter-3',
        exit_chapter_id: 'chapter-3'
      });
      expect(database.prepare("SELECT chapter_id FROM character_milestones WHERE id = 'milestone-2'").get()).toEqual({
        chapter_id: 'chapter-3'
      });
      expect(database.prepare("SELECT status, target_chapter_id FROM foreshadowings WHERE id = 'clue-2'").get()).toEqual({
        status: 'recovered',
        target_chapter_id: 'chapter-3'
      });
      expectNoForeignKeyViolations(database);
    });
  });
});

function seedProjectGraph(database: Database.Database, projectId: string): void {
  const timestamp = new Date().toISOString();
  database
    .prepare(
      `INSERT INTO projects (id, name, author, description, created_at, updated_at)
       VALUES (?, 'Deletion test', '', '', ?, ?)`
    )
    .run(projectId, timestamp, timestamp);
  database
    .prepare(
      `INSERT INTO volumes (id, project_id, title, description, sort_order, created_at, updated_at)
       VALUES
         ('volume-1', ?, '', '', 0, ?, ?),
         ('volume-2', ?, '', '', 1, ?, ?)`
    )
    .run(projectId, timestamp, timestamp, projectId, timestamp, timestamp);

  const insertChapter = database.prepare(
    `INSERT INTO chapters (
       id, project_id, volume_id, title, content_json, content_text,
       word_count, sort_order, created_at, updated_at, last_saved_at
     ) VALUES (?, ?, ?, '', '{}', '', 0, ?, ?, ?, ?)`
  );
  insertChapter.run('chapter-1', projectId, 'volume-1', 0, timestamp, timestamp, timestamp);
  insertChapter.run('chapter-2', projectId, 'volume-1', 1, timestamp, timestamp, timestamp);
  insertChapter.run('chapter-3', projectId, 'volume-2', 0, timestamp, timestamp, timestamp);

  database
    .prepare(
      `INSERT INTO characters (
         id, project_id, name, first_appearance_chapter_id, exit_chapter_id,
         sort_order, created_at, updated_at
       ) VALUES
         ('character-1', ?, 'Character 1', 'chapter-2', 'chapter-2', 0, ?, ?),
         ('character-2', ?, 'Character 2', 'chapter-3', 'chapter-3', 1, ?, ?),
         ('character-3', ?, 'Character 3', NULL, NULL, 2, ?, ?)`
    )
    .run(
      projectId,
      timestamp,
      timestamp,
      projectId,
      timestamp,
      timestamp,
      projectId,
      timestamp,
      timestamp
    );
  database
    .prepare(
      `INSERT INTO character_attributes (
         id, project_id, character_id, name, value, value_type,
         sort_order, created_at, updated_at
       ) VALUES ('attribute-1', ?, 'character-1', 'Trait', 'Value', 'text', 0, ?, ?)`
    )
    .run(projectId, timestamp, timestamp);
  database
    .prepare(
      `INSERT INTO character_milestones (
         id, project_id, character_id, chapter_id, title, description,
         status_snapshot, sort_order, created_at, updated_at
       ) VALUES
         ('milestone-1', ?, 'character-1', 'chapter-2', 'Milestone 1', '', '', 0, ?, ?),
         ('milestone-2', ?, 'character-2', 'chapter-3', 'Milestone 2', '', '', 0, ?, ?)`
    )
    .run(projectId, timestamp, timestamp, projectId, timestamp, timestamp);
  database
    .prepare(
      `INSERT INTO character_relationships (
         id, project_id, source_character_id, target_character_id,
         relation_type, description, sort_order, created_at, updated_at
       ) VALUES
         ('relation-1', ?, 'character-1', 'character-2', 'ally', '', 0, ?, ?),
         ('relation-2', ?, 'character-2', 'character-1', 'rival', '', 0, ?, ?),
         ('relation-3', ?, 'character-2', 'character-3', 'mentor', '', 1, ?, ?)`
    )
    .run(
      projectId,
      timestamp,
      timestamp,
      projectId,
      timestamp,
      timestamp,
      projectId,
      timestamp,
      timestamp
    );

  database
    .prepare(
      `INSERT INTO outline_nodes (
         id, project_id, parent_id, title, sort_order, created_at, updated_at
       ) VALUES
         ('outline-parent', ?, NULL, 'Parent', 0, ?, ?),
         ('outline-child', ?, 'outline-parent', 'Child', 0, ?, ?),
         ('outline-unrelated', ?, NULL, 'Unrelated', 1, ?, ?)`
    )
    .run(
      projectId,
      timestamp,
      timestamp,
      projectId,
      timestamp,
      timestamp,
      projectId,
      timestamp,
      timestamp
    );

  database
    .prepare(
      `INSERT INTO timeline_events (
         id, project_id, title, story_time_sort, lane_id, lane_side, lane_order,
         lane_name, anchor_event_id, return_event_id, created_at, updated_at
       ) VALUES
         ('timeline-main', ?, 'Main', 0, 'main', 'main', 0, 'Main', NULL, NULL, ?, ?),
         ('timeline-main-2', ?, 'Main 2', 1, 'main', 'main', 0, 'Main', NULL, NULL, ?, ?),
         ('timeline-branch', ?, 'Branch', 0, 'left-1', 'left', 1, 'Left', 'timeline-main', 'timeline-main-2', ?, ?),
         ('timeline-return', ?, 'Return', 0, 'right-1', 'right', 1, 'Right', 'timeline-main-2', 'timeline-main', ?, ?)`
    )
    .run(
      projectId,
      timestamp,
      timestamp,
      projectId,
      timestamp,
      timestamp,
      projectId,
      timestamp,
      timestamp,
      projectId,
      timestamp,
      timestamp
    );

  database
    .prepare(
      `INSERT INTO foreshadowings (
         id, project_id, title, status, target_chapter_id, created_at, updated_at
       ) VALUES
         ('clue-1', ?, 'Clue 1', 'recovered', 'chapter-2', ?, ?),
         ('clue-2', ?, 'Clue 2', 'recovered', 'chapter-3', ?, ?)`
    )
    .run(projectId, timestamp, timestamp, projectId, timestamp, timestamp);
  database
    .prepare(
      `INSERT INTO foreshadowing_occurrences (
         id, project_id, foreshadowing_id, chapter_id, role, note,
         sort_order, created_at, updated_at
       ) VALUES
         ('occurrence-1', ?, 'clue-1', 'chapter-1', 'plant', '', 0, ?, ?),
         ('occurrence-2', ?, 'clue-1', 'chapter-2', 'recover', '', 1, ?, ?),
         ('occurrence-3', ?, 'clue-2', 'chapter-1', 'plant', '', 0, ?, ?),
         ('occurrence-4', ?, 'clue-2', 'chapter-3', 'recover', '', 1, ?, ?)`
    )
    .run(
      projectId,
      timestamp,
      timestamp,
      projectId,
      timestamp,
      timestamp,
      projectId,
      timestamp,
      timestamp,
      projectId,
      timestamp,
      timestamp
    );

  database
    .prepare(
      `INSERT INTO chapter_notes (chapter_id, project_id, content, created_at, updated_at)
       VALUES ('chapter-2', ?, 'Note', ?, ?)`
    )
    .run(projectId, timestamp, timestamp);
  database.exec(`
    INSERT INTO chapter_characters (chapter_id, character_id, created_at) VALUES
      ('chapter-1', 'character-1', '${timestamp}'),
      ('chapter-2', 'character-1', '${timestamp}'),
      ('chapter-3', 'character-2', '${timestamp}');

    INSERT INTO chapter_outline_nodes (chapter_id, outline_node_id, created_at) VALUES
      ('chapter-1', 'outline-parent', '${timestamp}'),
      ('chapter-2', 'outline-child', '${timestamp}'),
      ('chapter-3', 'outline-unrelated', '${timestamp}');

    INSERT INTO chapter_timeline_events (chapter_id, event_id, created_at) VALUES
      ('chapter-1', 'timeline-main', '${timestamp}'),
      ('chapter-2', 'timeline-main', '${timestamp}'),
      ('chapter-3', 'timeline-branch', '${timestamp}');

    INSERT INTO character_foreshadowings (character_id, foreshadowing_id, created_at) VALUES
      ('character-1', 'clue-1', '${timestamp}'),
      ('character-2', 'clue-1', '${timestamp}'),
      ('character-2', 'clue-2', '${timestamp}');

    INSERT INTO timeline_event_characters (event_id, character_id, created_at) VALUES
      ('timeline-main', 'character-1', '${timestamp}'),
      ('timeline-main', 'character-2', '${timestamp}');
  `);
}

function withDatabase<T>(projectPath: string, action: (database: Database.Database) => T): T {
  const database = new Database(path.join(projectPath, 'project.db'));
  database.pragma('foreign_keys = ON');
  try {
    return action(database);
  } finally {
    database.close();
  }
}

function count(database: Database.Database, table: string, where = '1 = 1'): number {
  return Number((database.prepare(`SELECT COUNT(*) AS count FROM ${table} WHERE ${where}`).get() as { count: number }).count);
}

function relationSnapshot(database: Database.Database, chapterId: string): Record<string, number> {
  return {
    notes: count(database, 'chapter_notes', `chapter_id = '${chapterId}'`),
    characters: count(database, 'chapter_characters', `chapter_id = '${chapterId}'`),
    outlines: count(database, 'chapter_outline_nodes', `chapter_id = '${chapterId}'`),
    timeline: count(database, 'chapter_timeline_events', `chapter_id = '${chapterId}'`),
    foreshadowingOccurrences: count(database, 'foreshadowing_occurrences', `chapter_id = '${chapterId}'`)
  };
}

function expectNoForeignKeyViolations(database: Database.Database): void {
  expect(database.pragma('foreign_key_check')).toEqual([]);
}
