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

export function withProjectDatabase<T>(projectPath: string, action: (db: Database.Database) => T): T {
  const db = openProjectDatabase(projectPath);
  try {
    return action(db);
  } finally {
    db.close();
  }
}
