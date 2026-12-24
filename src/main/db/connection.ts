import fs from 'node:fs';
import { protectBeforeUpgrade } from './safetyMigration';
import Database from 'better-sqlite3';
import { getProjectDbPath } from '../app/paths';
import { migrateProjectDb, PROJECT_SCHEMA_VERSION } from './migrate';

export function openProjectDatabase(projectPath: string): Database.Database {
  const db = new Database(getProjectDbPath(projectPath));
  try {
    db.pragma('journal_mode = WAL');
    db.pragma('foreign_keys = ON');
    protectBeforeUpgrade(db, projectPath, PROJECT_SCHEMA_VERSION);
    migrateProjectDb(db);
    return db;
  } catch (error) {
    db.close();
    throw error;
  }
}

// Only the foreground book owns a long-lived connection. Import/export handles remain private.
type Session = { directory: string; db: Database.Database; identity: string; generation: number };
let active: Session | undefined;
let generation = 0;

function identity(directory: string) {
  const file = fs.lstatSync(getProjectDbPath(directory), { bigint: true });
  if (!file.isFile()) throw new Error('作品数据库路径无效');
  return [file.dev, file.ino, file.birthtimeNs].join(':');
}

export function releaseProjectDatabase(directory?: string) {
  if (!active || (directory && active.directory !== directory)) return;
  const { db } = active;
  if (db.open) db.close();
  active = undefined;
}

function current(directory: string) {
  if (!active || active.directory !== directory) return;
  try {
    if (active.db.open && active.identity === identity(directory)) return active;
  } catch (error) {
    releaseProjectDatabase();
    throw error;
  }
  releaseProjectDatabase();
  throw new Error('作品数据库已更换，请重新打开作品');
}

export function activateProjectDatabase(directory: string) {
  if (current(directory)) return;
  releaseProjectDatabase();
  const key = identity(directory);
  const db = openProjectDatabase(directory);
  try {
    // Optional covering index: avoid fetching large text overflow pages for the chapter list.
    // Older releases can ignore it. Running out of space must not prevent reading a book.
    db.exec(
      'CREATE INDEX IF NOT EXISTS idx_directory_summary ON chapters(project_id, volume_id, sort_order, created_at, id, title, word_count, updated_at, last_saved_at)'
    );
  } catch (error) {
    if (!['SQLITE_FULL', 'SQLITE_BUSY', 'SQLITE_READONLY'].includes((error as NodeJS.ErrnoException).code ?? '')) {
      db.close();
      throw error;
    }
  }
  active = { directory, db, identity: key, generation: ++generation };
}

// total_changes covers our own writes; data_version tracks commits from other handles.
export function projectRevision(directory: string) {
  const session = current(directory);
  if (!session) return;
  const { db, generation } = session;
  return [
    'session',
    generation,
    db.pragma('data_version', { simple: true }),
    db.prepare('SELECT total_changes()').pluck().get()
  ].join(':');
}

export function withProjectDatabase<T>(projectPath: string, action: (db: Database.Database) => T): T {
  const session = current(projectPath);
  if (session) return action(session.db);
  const db = openProjectDatabase(projectPath);
  try {
    return action(db);
  } finally {
    db.close();
  }
}
