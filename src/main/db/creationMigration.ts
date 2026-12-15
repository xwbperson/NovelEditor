import type Database from 'better-sqlite3';

export const CREATION_VERSION = 18;

// Each book and the workspace inbox have independent stores. The source is a snapshot:
// deleting a chapter must never erase the idea, and restoring it makes the link live again.
export function ensureIdeas(db: Database.Database) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS ideas (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      content TEXT NOT NULL,
      tags_json TEXT NOT NULL,
      state TEXT NOT NULL CHECK (state IN ('inbox','developing','used','archived')),
      starred INTEGER NOT NULL,
      trashed INTEGER NOT NULL,
      source_json TEXT,
      inbox_id TEXT UNIQUE,
      revision INTEGER NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_ideas_order ON ideas(starred DESC, updated_at DESC);
  `);
}

export function applyCreationMigration(db: Database.Database) {
  db.transaction(() => {
    ensureIdeas(db);
    db.exec(`CREATE TABLE IF NOT EXISTS writing_goals (
      project_id TEXT PRIMARY KEY REFERENCES projects(id) ON DELETE CASCADE,
      daily INTEGER NOT NULL DEFAULT 0, total INTEGER NOT NULL DEFAULT 0
    )`);
    db.prepare('INSERT INTO schema_migrations VALUES (?, ?, ?)').run(
      CREATION_VERSION, '018_ideas_and_goals', new Date().toISOString()
    );
  })();
}
