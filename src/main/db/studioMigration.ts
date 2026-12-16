import type Database from 'better-sqlite3';

export const STUDIO_VERSION = 20;
export function ensureIdeaDetails(db: Database.Database) {
  if (!(db.pragma('table_info(ideas)') as { name: string }[]).some((row) => row.name === 'details')) {
    db.exec("ALTER TABLE ideas ADD COLUMN details TEXT NOT NULL DEFAULT '{}'");
  }
}
export function applyStudioMigration(db: Database.Database) {
  db.transaction(() => {
    ensureIdeaDetails(db);
    db.exec(`
      CREATE TABLE IF NOT EXISTS chapter_plans(
        chapter_id TEXT PRIMARY KEY REFERENCES chapters(id) ON DELETE CASCADE,payload TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS writing_tasks(id TEXT PRIMARY KEY,payload TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS writing_activity(
        date_key TEXT PRIMARY KEY,added INTEGER,removed INTEGER,pasted INTEGER,replaced INTEGER,ms INTEGER
      );
    `);
    db.prepare('INSERT INTO schema_migrations VALUES (?,?,?)').run(
      STUDIO_VERSION,
      '020_writing_studio',
      new Date().toISOString()
    );
  })();
}
