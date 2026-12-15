import type BetterSqlite3 from 'better-sqlite3';

const INIT_GLOBAL_TOOLS_MIGRATION_VERSION = 1;
const CULTIVATION_LIBRARY_MIGRATION_VERSION = 2;
const CULTIVATION_RELATIONS_MIGRATION_VERSION = 3;
export const GLOBAL_SCHEMA_VERSION = CULTIVATION_RELATIONS_MIGRATION_VERSION;

export function migrateGlobalToolsDb(db: BetterSqlite3.Database): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      applied_at TEXT NOT NULL
    );
  `);

  const versions = db.prepare('SELECT version FROM schema_migrations').pluck().all() as number[];
  if (versions.some(version => version > GLOBAL_SCHEMA_VERSION)) {
    throw new Error('功法数据库版本高于当前程序，请使用新版小说工坊');
  }
  if (!versions.includes(INIT_GLOBAL_TOOLS_MIGRATION_VERSION)) initializeGlobalTools(db);
  if (!versions.includes(CULTIVATION_LIBRARY_MIGRATION_VERSION)) applyCultivationLibraryMigration(db);
  if (!versions.includes(CULTIVATION_RELATIONS_MIGRATION_VERSION)) applyCultivationRelationsMigration(db);
}

function initializeGlobalTools(db: BetterSqlite3.Database): void {
  const runMigration = db.transaction(() => {
    db.prepare(
      'INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)'
    ).run(INIT_GLOBAL_TOOLS_MIGRATION_VERSION, '001_init_global_tools_db', new Date().toISOString());
  });

  runMigration();
}

function applyCultivationLibraryMigration(db: BetterSqlite3.Database): void {
  const runMigration = db.transaction(() => {
    db.exec(`
      CREATE TABLE IF NOT EXISTS cultivation_methods (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL DEFAULT '',
        description TEXT NOT NULL DEFAULT '',
        background TEXT NOT NULL DEFAULT '',
        type TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL DEFAULT '',
        system TEXT NOT NULL DEFAULT '',
        grade TEXT NOT NULL DEFAULT '',
        effects TEXT NOT NULL DEFAULT '',
        side_effects TEXT NOT NULL DEFAULT '',
        acquisition TEXT NOT NULL DEFAULT '',
        remark TEXT NOT NULL DEFAULT '',
        creator TEXT NOT NULL DEFAULT '',
        first_practitioner TEXT NOT NULL DEFAULT '',
        sect TEXT NOT NULL DEFAULT '',
        family TEXT NOT NULL DEFAULT '',
        region TEXT NOT NULL DEFAULT '',
        heritage_system TEXT NOT NULL DEFAULT '',
        is_lost INTEGER NOT NULL DEFAULT 0,
        is_disabled INTEGER NOT NULL DEFAULT 0,
        favorite INTEGER NOT NULL DEFAULT 0,
        cover_image TEXT,
        tags_json TEXT NOT NULL DEFAULT '[]',
        conditions_json TEXT NOT NULL DEFAULT '[]',
        ranks_json TEXT NOT NULL DEFAULT '[]',
        relations_json TEXT NOT NULL DEFAULT '[]',
        users_json TEXT NOT NULL DEFAULT '[]',
        custom_fields_json TEXT NOT NULL DEFAULT '[]',
        stages_json TEXT NOT NULL DEFAULT '[]',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_cultivation_methods_updated
      ON cultivation_methods(updated_at);

      CREATE TABLE IF NOT EXISTS cultivation_systems (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL DEFAULT '',
        sort_order INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS cultivation_system_levels (
        id TEXT PRIMARY KEY,
        system_id TEXT NOT NULL,
        name TEXT NOT NULL DEFAULT '',
        description TEXT NOT NULL DEFAULT '',
        sort_order INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        FOREIGN KEY (system_id) REFERENCES cultivation_systems(id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_cultivation_system_levels_sort
      ON cultivation_system_levels(system_id, sort_order);
    `);

    db.prepare(
      'INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)'
    ).run(CULTIVATION_LIBRARY_MIGRATION_VERSION, '002_cultivation_library_tables', new Date().toISOString());
  });

  runMigration();
}

function applyCultivationRelationsMigration(db: BetterSqlite3.Database): void {
  const runMigration = db.transaction(() => {
    const columns = db.prepare('PRAGMA table_info(cultivation_methods)').all() as Array<{ name: string }>;
    const hasRelationsColumn = columns.some((column) => column.name === 'relations_json');

    if (!hasRelationsColumn) {
      db.exec("ALTER TABLE cultivation_methods ADD COLUMN relations_json TEXT NOT NULL DEFAULT '[]';");
    }

    db.prepare(
      'INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)'
    ).run(CULTIVATION_RELATIONS_MIGRATION_VERSION, '003_cultivation_relations_json', new Date().toISOString());
  });

  runMigration();
}
