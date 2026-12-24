import Database from 'better-sqlite3';
import fs from 'node:fs';
import path from 'node:path';
import { PROJECT_SCHEMA_VERSION } from './migrate';

// Validate selected files without migrating them or creating an empty SQLite database.
export function checkWorkspaceDatabase(file: string, expectedProjectId: string): void {
  if (fs.lstatSync(file).isSymbolicLink()) throw new Error('数据库不能是链接：' + file);
  const db = new Database(file, { readonly: true, fileMustExist: true });
  try {
    const latest = db.prepare('SELECT MAX(version) FROM schema_migrations').pluck().get() as number;
    if (!Number.isInteger(latest) || latest < 1) throw new Error('缺少迁移记录');
    if (latest > PROJECT_SCHEMA_VERSION) {
      throw new Error('数据库来自更高版本，请先升级小说工坊');
    }
    const ids = db.prepare('SELECT id FROM projects LIMIT 2').pluck().all();
    if (ids.length !== 1 || ids[0] !== expectedProjectId) throw new Error('作品与索引不匹配');
  } catch (error) {
    throw new Error('工作区数据库检查失败（' + path.basename(file) + '）：' + String(error));
  } finally {
    db.close();
  }
}
