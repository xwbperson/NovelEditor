import Database from 'better-sqlite3';
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';

export const SAFETY_VERSION = 17;

export function protectBeforeUpgrade(db: Database.Database, projectPath: string, target: number): void {
  if (!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='schema_migrations'").get()) return;
  const version = db.prepare('SELECT MAX(version) FROM schema_migrations').pluck().get() as number;
  // Importing always works on an unpublished copy of an existing archive.
  if (!version || version >= target || projectPath.endsWith('.importing')) return;
  const root = path.join(projectPath, '升级恢复点');
  fs.mkdirSync(root, { recursive: true });
  const file = path.join(root, `升级前-v${version}-${Date.now()}-${randomUUID()}.db`);
  try {
    db.prepare('VACUUM INTO ?').run(file);
    const snapshot = new Database(file, { readonly: true, fileMustExist: true });
    try {
      if (snapshot.pragma('quick_check', { simple: true }) !== 'ok') throw new Error('快照校验失败');
    } finally {
      snapshot.close();
    }
  } catch (error) {
    fs.rmSync(file, { force: true });
    throw new Error('升级前无法建立恢复点，已停止迁移。' + String(error));
  }
}

export function applySafetyMigration(db: Database.Database): void {
  db.transaction(() => {
    db.exec(`
      CREATE TABLE IF NOT EXISTS chapter_versions (
        id TEXT PRIMARY KEY, chapter_id TEXT NOT NULL REFERENCES chapters(id) ON DELETE CASCADE,
        reason TEXT NOT NULL, content_json TEXT NOT NULL, word_count INTEGER NOT NULL, created_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_chapter_versions ON chapter_versions(chapter_id, created_at DESC);
      CREATE TABLE IF NOT EXISTS chapter_drafts (
        id TEXT PRIMARY KEY, chapter_id TEXT NOT NULL REFERENCES chapters(id) ON DELETE CASCADE,
        content_json TEXT NOT NULL, word_count INTEGER NOT NULL, created_at TEXT NOT NULL,
        base_updated_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_chapter_drafts ON chapter_drafts(chapter_id);
      CREATE TABLE IF NOT EXISTS recycle_entries (
        id TEXT PRIMARY KEY, kind TEXT NOT NULL, title TEXT NOT NULL, created_at TEXT NOT NULL, payload TEXT NOT NULL
      );
    `);
    db.prepare('INSERT INTO schema_migrations VALUES (?, ?, ?)').run(
      SAFETY_VERSION, '017_writing_recovery', new Date().toISOString()
    );
  })();
}
