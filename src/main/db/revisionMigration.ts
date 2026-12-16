import type Database from 'better-sqlite3';
export const REVISION_VERSION = 21;

export function migrateRevisions(db: Database.Database) {
  db.transaction(() => {
    db.exec(`
 CREATE TABLE IF NOT EXISTS pinned_versions(id TEXT PRIMARY KEY REFERENCES chapter_versions(id) ON DELETE CASCADE);
 CREATE TABLE IF NOT EXISTS chapter_revisions(chapter_id TEXT PRIMARY KEY REFERENCES chapters(id) ON DELETE CASCADE,revision INTEGER NOT NULL);
 CREATE TRIGGER IF NOT EXISTS content_revision AFTER UPDATE OF content_json ON chapters
 WHEN NEW.content_json<>OLD.content_json BEGIN
 INSERT INTO chapter_revisions VALUES(NEW.id,1) ON CONFLICT(chapter_id) DO UPDATE SET revision=revision+1;
 END;
 CREATE TABLE IF NOT EXISTS replace_history(
 batch TEXT NOT NULL, chapter_id TEXT NOT NULL, title TEXT NOT NULL,changed_at TEXT NOT NULL, query TEXT NOT NULL, replacement TEXT NOT NULL,
 before_revision INTEGER NOT NULL,after_revision INTEGER NOT NULL,original TEXT NOT NULL, applied TEXT NOT NULL, undone INTEGER NOT NULL DEFAULT 0,
 PRIMARY KEY(batch,chapter_id));
 CREATE INDEX IF NOT EXISTS batch_date ON replace_history(changed_at DESC);
 CREATE VIRTUAL TABLE IF NOT EXISTS manuscript_index USING fts5(content_text,content='chapters',tokenize='trigram',detail=none);
 CREATE TRIGGER IF NOT EXISTS manuscript_add AFTER INSERT ON chapters BEGIN
 INSERT INTO manuscript_index(rowid,content_text) VALUES(new.rowid,new.content_text); END;
 CREATE TRIGGER IF NOT EXISTS manuscript_remove AFTER DELETE ON chapters BEGIN
 INSERT INTO manuscript_index(manuscript_index,rowid,content_text) VALUES('delete',old.rowid,old.content_text); END;
 CREATE TRIGGER IF NOT EXISTS manuscript_update AFTER UPDATE OF content_text ON chapters WHEN new.content_text<>old.content_text BEGIN
 INSERT INTO manuscript_index(manuscript_index,rowid,content_text) VALUES('delete',old.rowid,old.content_text);
 INSERT INTO manuscript_index(rowid,content_text) VALUES(new.rowid,new.content_text); END;
 INSERT INTO manuscript_index(manuscript_index) VALUES('rebuild');
 `);
    db.prepare('INSERT INTO schema_migrations VALUES(?,?,?)').run(
      REVISION_VERSION,
      '021_revisions_and_search',
      new Date().toISOString()
    );
  })();
}
