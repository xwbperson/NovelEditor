import {REVISION_VERSION,migrateRevisions} from './revisionMigration';
import { applyStudioMigration, STUDIO_VERSION } from './studioMigration';
import { applyPlotMigration, PLOT_VERSION } from './plotMigration';
import { applyCreationMigration, CREATION_VERSION } from './creationMigration';
import { applySafetyMigration, SAFETY_VERSION } from './safetyMigration';
import type BetterSqlite3 from 'better-sqlite3';

const INIT_MIGRATION_VERSION = 1;
const ARABIC_NUMBERING_MIGRATION_VERSION = 2;
const STRIP_CHAPTER_PREFIX_MIGRATION_VERSION = 3;
const STRIP_VOLUME_PREFIX_MIGRATION_VERSION = 4;
const STORY_ORGANIZATION_MIGRATION_VERSION = 5;
const CHAPTER_CONTEXT_MIGRATION_VERSION = 6;
const BACKFILL_CONTEXT_LINKS_MIGRATION_VERSION = 7;
const WRITING_DAILY_STATS_MIGRATION_VERSION = 8;
const PROJECT_PROFILE_MIGRATION_VERSION = 9;
const TIMELINE_VISUAL_MIGRATION_VERSION = 10;
const TIMELINE_BRANCH_NAME_MIGRATION_VERSION = 11;
const FORESHADOWING_MIGRATION_VERSION = 12;
const CHARACTER_ARCHIVE_MIGRATION_VERSION = 13;
const STORY_RELATION_CONSISTENCY_MIGRATION_VERSION = 14;
const BOOK_PROFILE_MIGRATION_VERSION = 15;
const QUERY_INDEX_MIGRATION_VERSION = 16;
export const PROJECT_SCHEMA_VERSION = REVISION_VERSION;

export function migrateProjectDb(db: BetterSqlite3.Database): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      applied_at TEXT NOT NULL
    );
  `);

  // Check every recorded version in one read. A missing intermediate migration still runs.
  const versions = db.prepare('SELECT version FROM schema_migrations').pluck().all() as number[];
  if (versions.some(version => version > PROJECT_SCHEMA_VERSION)) {
    throw new Error('作品数据库版本高于当前程序，请使用新版小说工坊');
  }
  const applied = new Set(versions);
  const steps: [number, (db: BetterSqlite3.Database) => void][] = [
    [INIT_MIGRATION_VERSION, initializeTables],
    [ARABIC_NUMBERING_MIGRATION_VERSION, applyArabicNumberingMigration],
    [STRIP_CHAPTER_PREFIX_MIGRATION_VERSION, applyStripChapterPrefixMigration],
    [STRIP_VOLUME_PREFIX_MIGRATION_VERSION, applyStripVolumePrefixMigration],
    [STORY_ORGANIZATION_MIGRATION_VERSION, applyStoryOrganizationMigration],
    [CHAPTER_CONTEXT_MIGRATION_VERSION, applyChapterContextMigration],
    [BACKFILL_CONTEXT_LINKS_MIGRATION_VERSION, applyBackfillContextLinksMigration],
    [WRITING_DAILY_STATS_MIGRATION_VERSION, applyWritingDailyStatsMigration],
    [PROJECT_PROFILE_MIGRATION_VERSION, applyProjectProfileMigration],
    [TIMELINE_VISUAL_MIGRATION_VERSION, applyTimelineVisualMigration],
    [TIMELINE_BRANCH_NAME_MIGRATION_VERSION, applyTimelineBranchNameMigration],
    [FORESHADOWING_MIGRATION_VERSION, applyForeshadowingMigration],
    [CHARACTER_ARCHIVE_MIGRATION_VERSION, applyCharacterArchiveMigration],
    [STORY_RELATION_CONSISTENCY_MIGRATION_VERSION, applyStoryRelationConsistencyMigration],
    [BOOK_PROFILE_MIGRATION_VERSION, applyBookProfileMigration],
    [QUERY_INDEX_MIGRATION_VERSION, applyQueryIndexes],
    [SAFETY_VERSION, applySafetyMigration],
    [CREATION_VERSION, applyCreationMigration],
    [PLOT_VERSION, applyPlotMigration],
    [STUDIO_VERSION, applyStudioMigration],
    [REVISION_VERSION,migrateRevisions]
  ];
  for (const [version, migrate] of steps) {
    if (!applied.has(version)) migrate(db);
  }
}

function initializeTables(db: BetterSqlite3.Database): void {
  const runMigration = db.transaction(() => {
    db.exec(`
      CREATE TABLE IF NOT EXISTS projects (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        author TEXT NOT NULL DEFAULT '',
        description TEXT NOT NULL DEFAULT '',
        cover_image TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS volumes (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL,
        title TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        sort_order INTEGER NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_volumes_project_sort
      ON volumes(project_id, sort_order);

      CREATE TABLE IF NOT EXISTS chapters (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL,
        volume_id TEXT NOT NULL,
        title TEXT NOT NULL,
        content_json TEXT NOT NULL DEFAULT '{}',
        content_text TEXT NOT NULL DEFAULT '',
        content_html_cache TEXT,
        word_count INTEGER NOT NULL DEFAULT 0,
        sort_order INTEGER NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        last_saved_at TEXT,
        FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE,
        FOREIGN KEY (volume_id) REFERENCES volumes(id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_chapters_project_volume_sort
      ON chapters(project_id, volume_id, sort_order);

      CREATE INDEX IF NOT EXISTS idx_chapters_project_updated
      ON chapters(project_id, updated_at);
    `);

    db.prepare(
      'INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)'
    ).run(INIT_MIGRATION_VERSION, '001_init_core_tables', new Date().toISOString());
  });

  runMigration();
}

function applyBookProfileMigration(db: BetterSqlite3.Database): void {
  const runMigration = db.transaction(() => {
    const columns = db.prepare('PRAGMA table_info(projects)').all() as Array<{ name: string }>;
    const hasColumn = (name: string): boolean => columns.some((column) => column.name === name);

    if (!hasColumn('novel_type')) {
      db.exec("ALTER TABLE projects ADD COLUMN novel_type TEXT NOT NULL DEFAULT '';");
    }
    if (!hasColumn('tags_json')) {
      db.exec("ALTER TABLE projects ADD COLUMN tags_json TEXT NOT NULL DEFAULT '[]';");
    }
    if (!hasColumn('synopsis')) {
      db.exec("ALTER TABLE projects ADD COLUMN synopsis TEXT NOT NULL DEFAULT '';");
    }
    if (!hasColumn('writing_status')) {
      db.exec("ALTER TABLE projects ADD COLUMN writing_status TEXT NOT NULL DEFAULT 'planning';");
    }

    db.exec(`
      CREATE TABLE IF NOT EXISTS worldview_categories (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL,
        name TEXT NOT NULL,
        sort_order INTEGER NOT NULL DEFAULT 0,
        is_builtin INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
      );

      CREATE UNIQUE INDEX IF NOT EXISTS idx_worldview_categories_project_name
      ON worldview_categories(project_id, name);

      CREATE INDEX IF NOT EXISTS idx_worldview_categories_project_sort
      ON worldview_categories(project_id, sort_order);

      CREATE TABLE IF NOT EXISTS worldview_entries (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL,
        category_id TEXT NOT NULL,
        title TEXT NOT NULL,
        summary TEXT NOT NULL DEFAULT '',
        content TEXT NOT NULL DEFAULT '',
        tags_json TEXT NOT NULL DEFAULT '[]',
        author_note TEXT NOT NULL DEFAULT '',
        sort_order INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE,
        FOREIGN KEY (category_id) REFERENCES worldview_categories(id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_worldview_entries_category_sort
      ON worldview_entries(category_id, sort_order, created_at);

      CREATE INDEX IF NOT EXISTS idx_worldview_entries_project_updated
      ON worldview_entries(project_id, updated_at);
    `);

    db.prepare(
      'INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)'
    ).run(BOOK_PROFILE_MIGRATION_VERSION, '015_book_profile_and_worldview', new Date().toISOString());
  });

  runMigration();
}

function applyStoryRelationConsistencyMigration(db: BetterSqlite3.Database): void {
  const runMigration = db.transaction(() => {
    db.exec(`
      INSERT OR IGNORE INTO chapter_outline_nodes (chapter_id, outline_node_id, created_at)
      SELECT o.linked_chapter_id, o.id, o.updated_at
      FROM outline_nodes o
      INNER JOIN chapters c ON c.id = o.linked_chapter_id AND c.project_id = o.project_id
      WHERE o.linked_chapter_id IS NOT NULL;

      INSERT OR IGNORE INTO chapter_timeline_events (chapter_id, event_id, created_at)
      SELECT t.linked_chapter_id, t.id, t.updated_at
      FROM timeline_events t
      INNER JOIN chapters c ON c.id = t.linked_chapter_id AND c.project_id = t.project_id
      WHERE t.linked_chapter_id IS NOT NULL;

      UPDATE outline_nodes SET linked_chapter_id = NULL WHERE linked_chapter_id IS NOT NULL;
      UPDATE timeline_events SET linked_chapter_id = NULL WHERE linked_chapter_id IS NOT NULL;

      CREATE TRIGGER IF NOT EXISTS trg_chapters_clear_character_refs
      BEFORE DELETE ON chapters
      BEGIN
        UPDATE characters
        SET first_appearance_chapter_id = NULL
        WHERE first_appearance_chapter_id = OLD.id;

        UPDATE characters
        SET exit_chapter_id = NULL
        WHERE exit_chapter_id = OLD.id;
      END;
    `);

    db.prepare(
      'INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)'
    ).run(
      STORY_RELATION_CONSISTENCY_MIGRATION_VERSION,
      '014_story_relation_consistency',
      new Date().toISOString()
    );
  });

  runMigration();
}

function applyCharacterArchiveMigration(db: BetterSqlite3.Database): void {
  const runMigration = db.transaction(() => {
    const columns = db.prepare('PRAGMA table_info(characters)').all() as Array<{ name: string }>;
    const hasColumn = (name: string): boolean => columns.some((column) => column.name === name);
    const textColumns = [
      ['age', "''"],
      ['identity', "''"],
      ['role_type', "'supporting'"],
      ['current_stage', "''"],
      ['region', "''"],
      ['tags_json', "'[]'"],
      ['motivation', "''"],
      ['strengths', "''"],
      ['weaknesses', "''"],
      ['fear', "''"],
      ['obsession', "''"],
      ['values_text', "''"],
      ['secret', "''"],
      ['growth_direction', "''"],
      ['arc_initial', "''"],
      ['arc_middle', "''"],
      ['arc_final', "''"],
      ['author_note', "''"],
      ['writing_note', "''"],
      ['template_type', "'general'"],
      ['template_data_json', "'{}'"]
    ] as const;

    for (const [columnName, defaultValue] of textColumns) {
      if (!hasColumn(columnName)) {
        db.exec(`ALTER TABLE characters ADD COLUMN ${columnName} TEXT NOT NULL DEFAULT ${defaultValue};`);
      }
    }

    if (!hasColumn('first_appearance_chapter_id')) {
      db.exec('ALTER TABLE characters ADD COLUMN first_appearance_chapter_id TEXT;');
    }
    if (!hasColumn('exit_chapter_id')) {
      db.exec('ALTER TABLE characters ADD COLUMN exit_chapter_id TEXT;');
    }

    db.exec(`
      CREATE TABLE IF NOT EXISTS character_milestones (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL,
        character_id TEXT NOT NULL,
        chapter_id TEXT,
        title TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        status_snapshot TEXT NOT NULL DEFAULT '',
        sort_order INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE,
        FOREIGN KEY (character_id) REFERENCES characters(id) ON DELETE CASCADE,
        FOREIGN KEY (chapter_id) REFERENCES chapters(id) ON DELETE SET NULL
      );

      CREATE INDEX IF NOT EXISTS idx_character_milestones_character_sort
      ON character_milestones(character_id, sort_order);

      CREATE TABLE IF NOT EXISTS character_relationships (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL,
        source_character_id TEXT NOT NULL,
        target_character_id TEXT NOT NULL,
        relation_type TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        sort_order INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE,
        FOREIGN KEY (source_character_id) REFERENCES characters(id) ON DELETE CASCADE,
        FOREIGN KEY (target_character_id) REFERENCES characters(id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_character_relationships_source_sort
      ON character_relationships(source_character_id, sort_order);

      CREATE TABLE IF NOT EXISTS character_foreshadowings (
        character_id TEXT NOT NULL,
        foreshadowing_id TEXT NOT NULL,
        created_at TEXT NOT NULL,
        PRIMARY KEY (character_id, foreshadowing_id),
        FOREIGN KEY (character_id) REFERENCES characters(id) ON DELETE CASCADE,
        FOREIGN KEY (foreshadowing_id) REFERENCES foreshadowings(id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_character_foreshadowings_clue
      ON character_foreshadowings(foreshadowing_id);
    `);

    db.prepare(
      'INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)'
    ).run(CHARACTER_ARCHIVE_MIGRATION_VERSION, '013_character_archive_system', new Date().toISOString());
  });

  runMigration();
}

function applyForeshadowingMigration(db: BetterSqlite3.Database): void {
  const runMigration = db.transaction(() => {
    db.exec(`
      CREATE TABLE IF NOT EXISTS foreshadowings (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL,
        title TEXT NOT NULL,
        summary TEXT NOT NULL DEFAULT '',
        description TEXT NOT NULL DEFAULT '',
        type TEXT NOT NULL DEFAULT 'mystery',
        importance TEXT NOT NULL DEFAULT 'branch',
        status TEXT NOT NULL DEFAULT 'idea',
        visibility TEXT NOT NULL DEFAULT 'normal',
        surface TEXT NOT NULL DEFAULT '',
        truth TEXT NOT NULL DEFAULT '',
        misdirection TEXT NOT NULL DEFAULT '',
        author_note TEXT NOT NULL DEFAULT '',
        target_chapter_id TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE,
        FOREIGN KEY (target_chapter_id) REFERENCES chapters(id) ON DELETE SET NULL
      );

      CREATE INDEX IF NOT EXISTS idx_foreshadowings_project_status
      ON foreshadowings(project_id, status, updated_at);

      CREATE TABLE IF NOT EXISTS foreshadowing_occurrences (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL,
        foreshadowing_id TEXT NOT NULL,
        chapter_id TEXT NOT NULL,
        role TEXT NOT NULL DEFAULT 'develop',
        note TEXT NOT NULL DEFAULT '',
        sort_order INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE,
        FOREIGN KEY (foreshadowing_id) REFERENCES foreshadowings(id) ON DELETE CASCADE,
        FOREIGN KEY (chapter_id) REFERENCES chapters(id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_foreshadowing_occurrences_clue_sort
      ON foreshadowing_occurrences(foreshadowing_id, sort_order);

      CREATE INDEX IF NOT EXISTS idx_foreshadowing_occurrences_chapter
      ON foreshadowing_occurrences(chapter_id);
    `);

    db.prepare(
      'INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)'
    ).run(FORESHADOWING_MIGRATION_VERSION, '012_foreshadowing_management', new Date().toISOString());
  });

  runMigration();
}

function applyTimelineBranchNameMigration(db: BetterSqlite3.Database): void {
  const runMigration = db.transaction(() => {
    const columns = db.prepare('PRAGMA table_info(timeline_events)').all() as Array<{ name: string }>;
    const hasLaneNameColumn = columns.some((column) => column.name === 'lane_name');

    if (!hasLaneNameColumn) {
      db.exec("ALTER TABLE timeline_events ADD COLUMN lane_name TEXT NOT NULL DEFAULT '';");
    }

    db.prepare(
      'INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)'
    ).run(TIMELINE_BRANCH_NAME_MIGRATION_VERSION, '011_timeline_branch_names', new Date().toISOString());
  });

  runMigration();
}

function applyTimelineVisualMigration(db: BetterSqlite3.Database): void {
  const runMigration = db.transaction(() => {
    const columns = db.prepare('PRAGMA table_info(timeline_events)').all() as Array<{ name: string }>;
    const hasColumn = (name: string): boolean => columns.some((column) => column.name === name);

    if (!hasColumn('lane_id')) {
      db.exec("ALTER TABLE timeline_events ADD COLUMN lane_id TEXT NOT NULL DEFAULT 'main';");
    }

    if (!hasColumn('lane_side')) {
      db.exec("ALTER TABLE timeline_events ADD COLUMN lane_side TEXT NOT NULL DEFAULT 'main';");
    }

    if (!hasColumn('lane_order')) {
      db.exec('ALTER TABLE timeline_events ADD COLUMN lane_order INTEGER NOT NULL DEFAULT 0;');
    }

    if (!hasColumn('anchor_event_id')) {
      db.exec('ALTER TABLE timeline_events ADD COLUMN anchor_event_id TEXT;');
    }

    if (!hasColumn('return_event_id')) {
      db.exec('ALTER TABLE timeline_events ADD COLUMN return_event_id TEXT;');
    }

    db.exec(`
      CREATE INDEX IF NOT EXISTS idx_timeline_project_lane_sort
      ON timeline_events(project_id, lane_id, story_time_sort);
    `);

    db.prepare(
      'INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)'
    ).run(TIMELINE_VISUAL_MIGRATION_VERSION, '010_timeline_visual_fields', new Date().toISOString());
  });

  runMigration();
}

function applyProjectProfileMigration(db: BetterSqlite3.Database): void {
  const runMigration = db.transaction(() => {
    const columns = db.prepare('PRAGMA table_info(projects)').all() as Array<{ name: string }>;
    const hasAuthorColumn = columns.some((column) => column.name === 'author');
    const hasCoverColumn = columns.some((column) => column.name === 'cover_image');

    if (!hasAuthorColumn) {
      db.exec("ALTER TABLE projects ADD COLUMN author TEXT NOT NULL DEFAULT '';");
    }

    if (!hasCoverColumn) {
      db.exec('ALTER TABLE projects ADD COLUMN cover_image TEXT;');
    }

    db.prepare(
      'INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)'
    ).run(PROJECT_PROFILE_MIGRATION_VERSION, '009_project_profile_fields', new Date().toISOString());
  });

  runMigration();
}

function applyArabicNumberingMigration(db: BetterSqlite3.Database): void {
  const runMigration = db.transaction(() => {
    db.prepare("UPDATE volumes SET title = '第1卷' WHERE title = '第一卷'").run();
    db.prepare("UPDATE chapters SET title = '第1章' WHERE title = '第一章'").run();
    db.prepare(
      'INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)'
    ).run(ARABIC_NUMBERING_MIGRATION_VERSION, '002_use_arabic_numbering', new Date().toISOString());
  });

  runMigration();
}

function applyStoryOrganizationMigration(db: BetterSqlite3.Database): void {
  const runMigration = db.transaction(() => {
    db.exec(`
      CREATE TABLE IF NOT EXISTS outline_nodes (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL,
        parent_id TEXT,
        title TEXT NOT NULL,
        content TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL DEFAULT 'idea',
        sort_order INTEGER NOT NULL,
        linked_chapter_id TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE,
        FOREIGN KEY (parent_id) REFERENCES outline_nodes(id) ON DELETE CASCADE,
        FOREIGN KEY (linked_chapter_id) REFERENCES chapters(id) ON DELETE SET NULL
      );

      CREATE INDEX IF NOT EXISTS idx_outline_project_parent_sort
      ON outline_nodes(project_id, parent_id, sort_order);

      CREATE TABLE IF NOT EXISTS characters (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL,
        name TEXT NOT NULL,
        alias TEXT NOT NULL DEFAULT '',
        gender TEXT NOT NULL DEFAULT '',
        race TEXT NOT NULL DEFAULT '',
        faction TEXT NOT NULL DEFAULT '',
        personality TEXT NOT NULL DEFAULT '',
        appearance TEXT NOT NULL DEFAULT '',
        description TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL DEFAULT 'active',
        avatar_path TEXT,
        sort_order INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_characters_project_name
      ON characters(project_id, name);

      CREATE TABLE IF NOT EXISTS character_attributes (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL,
        character_id TEXT NOT NULL,
        name TEXT NOT NULL,
        value TEXT NOT NULL DEFAULT '',
        value_type TEXT NOT NULL DEFAULT 'text',
        sort_order INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE,
        FOREIGN KEY (character_id) REFERENCES characters(id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_character_attributes_character
      ON character_attributes(character_id, sort_order);

      CREATE TABLE IF NOT EXISTS timeline_events (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL,
        title TEXT NOT NULL,
        story_time_label TEXT NOT NULL DEFAULT '',
        story_time_sort INTEGER NOT NULL DEFAULT 0,
        description TEXT NOT NULL DEFAULT '',
        linked_chapter_id TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE,
        FOREIGN KEY (linked_chapter_id) REFERENCES chapters(id) ON DELETE SET NULL
      );

      CREATE INDEX IF NOT EXISTS idx_timeline_project_sort
      ON timeline_events(project_id, story_time_sort);

      CREATE TABLE IF NOT EXISTS timeline_event_characters (
        event_id TEXT NOT NULL,
        character_id TEXT NOT NULL,
        created_at TEXT NOT NULL,
        PRIMARY KEY (event_id, character_id),
        FOREIGN KEY (event_id) REFERENCES timeline_events(id) ON DELETE CASCADE,
        FOREIGN KEY (character_id) REFERENCES characters(id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_timeline_event_characters_character
      ON timeline_event_characters(character_id);
    `);

    db.prepare(
      'INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)'
    ).run(STORY_ORGANIZATION_MIGRATION_VERSION, '005_story_organization_tables', new Date().toISOString());
  });

  runMigration();
}

function applyChapterContextMigration(db: BetterSqlite3.Database): void {
  const runMigration = db.transaction(() => {
    db.exec(`
      CREATE TABLE IF NOT EXISTS chapter_notes (
        chapter_id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL,
        content TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE,
        FOREIGN KEY (chapter_id) REFERENCES chapters(id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_chapter_notes_project
      ON chapter_notes(project_id);

      CREATE TABLE IF NOT EXISTS chapter_characters (
        chapter_id TEXT NOT NULL,
        character_id TEXT NOT NULL,
        created_at TEXT NOT NULL,
        PRIMARY KEY (chapter_id, character_id),
        FOREIGN KEY (chapter_id) REFERENCES chapters(id) ON DELETE CASCADE,
        FOREIGN KEY (character_id) REFERENCES characters(id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_chapter_characters_character
      ON chapter_characters(character_id);

      CREATE TABLE IF NOT EXISTS chapter_outline_nodes (
        chapter_id TEXT NOT NULL,
        outline_node_id TEXT NOT NULL,
        created_at TEXT NOT NULL,
        PRIMARY KEY (chapter_id, outline_node_id),
        FOREIGN KEY (chapter_id) REFERENCES chapters(id) ON DELETE CASCADE,
        FOREIGN KEY (outline_node_id) REFERENCES outline_nodes(id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_chapter_outline_nodes_outline
      ON chapter_outline_nodes(outline_node_id);

      CREATE TABLE IF NOT EXISTS chapter_timeline_events (
        chapter_id TEXT NOT NULL,
        event_id TEXT NOT NULL,
        created_at TEXT NOT NULL,
        PRIMARY KEY (chapter_id, event_id),
        FOREIGN KEY (chapter_id) REFERENCES chapters(id) ON DELETE CASCADE,
        FOREIGN KEY (event_id) REFERENCES timeline_events(id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_chapter_timeline_events_event
      ON chapter_timeline_events(event_id);
    `);

    db.prepare(
      'INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)'
    ).run(CHAPTER_CONTEXT_MIGRATION_VERSION, '006_chapter_context_tables', new Date().toISOString());
  });

  runMigration();
}

function applyBackfillContextLinksMigration(db: BetterSqlite3.Database): void {
  const runMigration = db.transaction(() => {
    db.exec(`
      INSERT OR IGNORE INTO chapter_outline_nodes (chapter_id, outline_node_id, created_at)
      SELECT o.linked_chapter_id, o.id, o.updated_at
      FROM outline_nodes o
      INNER JOIN chapters c ON c.id = o.linked_chapter_id AND c.project_id = o.project_id
      WHERE o.linked_chapter_id IS NOT NULL;

      INSERT OR IGNORE INTO chapter_timeline_events (chapter_id, event_id, created_at)
      SELECT t.linked_chapter_id, t.id, t.updated_at
      FROM timeline_events t
      INNER JOIN chapters c ON c.id = t.linked_chapter_id AND c.project_id = t.project_id
      WHERE t.linked_chapter_id IS NOT NULL;
    `);

    db.prepare(
      'INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)'
    ).run(BACKFILL_CONTEXT_LINKS_MIGRATION_VERSION, '007_backfill_context_links', new Date().toISOString());
  });

  runMigration();
}

function applyWritingDailyStatsMigration(db: BetterSqlite3.Database): void {
  const runMigration = db.transaction(() => {
    db.exec(`
      CREATE TABLE IF NOT EXISTS writing_daily_stats (
        project_id TEXT NOT NULL,
        date_key TEXT NOT NULL,
        word_delta INTEGER NOT NULL DEFAULT 0,
        save_count INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        PRIMARY KEY (project_id, date_key),
        FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_writing_daily_stats_project_date
      ON writing_daily_stats(project_id, date_key);
    `);

    db.prepare(
      'INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)'
    ).run(WRITING_DAILY_STATS_MIGRATION_VERSION, '008_writing_daily_stats', new Date().toISOString());
  });

  runMigration();
}

function applyStripChapterPrefixMigration(db: BetterSqlite3.Database): void {
  const stripPrefix = (title: string): string =>
    title
      .trim()
      .replace(/^第(?:\d+|[零〇一二三四五六七八九十百千万]+)章\s*/u, '')
      .trim();

  const runMigration = db.transaction(() => {
    const rows = db.prepare('SELECT id, title FROM chapters').all() as Array<{ id: string; title: string }>;
    const update = db.prepare('UPDATE chapters SET title = ? WHERE id = ?');

    for (const row of rows) {
      const strippedTitle = stripPrefix(row.title);
      if (strippedTitle !== row.title) {
        update.run(strippedTitle, row.id);
      }
    }

    db.prepare(
      'INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)'
    ).run(STRIP_CHAPTER_PREFIX_MIGRATION_VERSION, '003_strip_chapter_title_prefix', new Date().toISOString());
  });

  runMigration();
}

function applyStripVolumePrefixMigration(db: BetterSqlite3.Database): void {
  const stripPrefix = (title: string): string =>
    title
      .trim()
      .replace(/^第(?:\d+|[零〇一二三四五六七八九十百千万]+)卷\s*/u, '')
      .trim();

  const runMigration = db.transaction(() => {
    const rows = db.prepare('SELECT id, title FROM volumes').all() as Array<{ id: string; title: string }>;
    const update = db.prepare('UPDATE volumes SET title = ? WHERE id = ?');

    for (const row of rows) {
      const strippedTitle = stripPrefix(row.title);
      if (strippedTitle !== row.title) {
        update.run(strippedTitle, row.id);
      }
    }

    db.prepare(
      'INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)'
    ).run(STRIP_VOLUME_PREFIX_MIGRATION_VERSION, '004_strip_volume_title_prefix', new Date().toISOString());
  });

  runMigration();
}

function applyQueryIndexes(db: BetterSqlite3.Database): void {
  db.transaction(() => {
    db.exec(`
      DROP INDEX IF EXISTS idx_chapters_project_volume_sort;
      CREATE INDEX idx_chapters_project_volume_sort
        ON chapters(project_id, volume_id, sort_order, created_at);
      CREATE INDEX IF NOT EXISTS idx_chapters_project_words ON chapters(project_id, word_count);
      CREATE INDEX IF NOT EXISTS idx_character_relationships_target_sort
        ON character_relationships(target_character_id, project_id, sort_order, created_at);
      CREATE INDEX IF NOT EXISTS idx_character_first_chapter ON characters(first_appearance_chapter_id)
        WHERE first_appearance_chapter_id IS NOT NULL;
      CREATE INDEX IF NOT EXISTS idx_character_exit_chapter ON characters(exit_chapter_id)
        WHERE exit_chapter_id IS NOT NULL;
      CREATE INDEX IF NOT EXISTS idx_milestones_chapter ON character_milestones(chapter_id)
        WHERE chapter_id IS NOT NULL;
      CREATE INDEX IF NOT EXISTS idx_foreshadowings_target ON foreshadowings(target_chapter_id)
        WHERE target_chapter_id IS NOT NULL;
      -- The existing composite primary key already indexes (project_id, date_key).
      DROP INDEX IF EXISTS idx_writing_daily_stats_project_date;
    `);
    db.prepare('INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)')
      .run(QUERY_INDEX_MIGRATION_VERSION, '016_query_indexes', new Date().toISOString());
  })();
}
