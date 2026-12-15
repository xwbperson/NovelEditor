import Database from 'better-sqlite3';
import { getGlobalToolsDbPath } from '../app/paths';
import { migrateGlobalToolsDb } from './migrateGlobalTools';

export function openGlobalToolsDatabase(): Database.Database {
  const db = new Database(getGlobalToolsDbPath());
  try {
    db.pragma('journal_mode = WAL');
    db.pragma('foreign_keys = ON');
    migrateGlobalToolsDb(db);
    return db;
  } catch (error) {
    db.close();
    throw error;
  }
}

export function withGlobalToolsDatabase<T>(action: (db: Database.Database) => T): T {
  const db = openGlobalToolsDatabase();
  try {
    return action(db);
  } finally {
    db.close();
  }
}
