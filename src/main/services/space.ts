import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import type Database from 'better-sqlite3';
import type { SpacePlan } from '../../shared/types/protection';
import { readAppSettings } from '../app/paths';
import { DomainError } from './errors';

function bytes(dir: string): number {
  if (!fs.existsSync(dir)) return 0;
  const stat = fs.lstatSync(dir);
  if (stat.isSymbolicLink()) return 0;
  if (stat.isFile()) return stat.size;
  if (!stat.isDirectory()) return 0;
  return fs.readdirSync(dir).reduce((sum, file) => sum + bytes(path.join(dir, file)), 0);
}
export function planSpace(db: Database.Database, projectId: string, dir: string): SpacePlan {
  const sum = (table: string, column: string) =>
    Number(
      db
        .prepare('SELECT coalesce(sum(length(cast((' + column + ') as blob))),0) FROM ' + table)
        .pluck()
        .get()
    );
  const { autoBackupRoot, backupExportRoot } = readAppSettings();
  const sizes = {
    数据库文件: ['project.db', 'project.db-wal', 'project.db-shm'].reduce(
      (n, f) => n + bytes(path.join(dir, f)),
      0
    ),
    媒体: bytes(path.join(dir, 'media')),
    历史正文: sum('chapter_versions', 'content_json'),
    未提交正文: sum('chapter_drafts', 'content_json'),
    替换记录: sum('replace_history', 'original||applied'),
    书内回收站: sum('recycle_entries', 'payload'),
    自动备份: bytes(path.join(autoBackupRoot, projectId)),
    升级恢复点: bytes(path.join(dir, '升级恢复点')),
    '导出目录（全部作品）': bytes(backupExportRoot)
  };
  const pinned = Number(db.prepare('SELECT count(*) FROM pinned_versions').pluck().get());
  const candidates = db
    .prepare(
      `WITH versions AS (
 SELECT v.*,row_number() OVER(PARTITION BY chapter_id ORDER BY created_at DESC,rowid DESC) ranking
 FROM chapter_versions v WHERE v.id NOT IN (SELECT id FROM pinned_versions))
 SELECT 'v:'||v.id id,'历史版本' kind,coalesce(nullif(c.title,''),'未命名章节')||' · '||reason name,length(cast(v.content_json as blob)) bytes,v.created_at date
 FROM versions v JOIN chapters c ON v.chapter_id=c.id WHERE ranking>5
 UNION ALL SELECT 't:'||id,'回收站',kind||' · '||title,length(cast(payload as blob)),created_at FROM recycle_entries
 WHERE created_at<? AND instr(payload,'"pinned_versions"')=0
 UNION ALL SELECT 'b:'||batch,'替换批次',query||' → '||replacement,sum(length(cast(original||applied as blob))),changed_at
 FROM replace_history GROUP BY batch HAVING max(changed_at)<? OR min(undone)=1
 ORDER BY date ASC`
    )
    .all(...Array(2).fill(new Date(Date.now() - 30 * 86400000).toISOString())) as SpacePlan['candidates'];
  return {
    sizes,
    pinned,
    candidates,
    token: createHash('sha256')
      .update(JSON.stringify([projectId, pinned, candidates]))
      .digest('hex')
  };
}
export function cleanSpace(db: Database.Database, projectId: string, dir: string, token: string, ids: string[]) {
  const plan = planSpace(db, projectId, dir);
  const valid = new Set(plan.candidates.map((c) => c.id));
  if (!ids.length || new Set(ids).size !== ids.length || ids.some((i) => !valid.has(i)) || token !== plan.token)
    throw new DomainError('STALE_SPACE', '可清理内容已改变，请重新预览');
  for (const key of ids) {
    const sql = key.startsWith('v:')
      ? 'DELETE FROM chapter_versions WHERE id=? AND id NOT IN (SELECT id FROM pinned_versions)'
      : key.startsWith('t:')
        ? 'DELETE FROM recycle_entries WHERE id=?'
        : 'DELETE FROM replace_history WHERE batch=?';
    if (!db.prepare(sql).run(key.slice(2)).changes) throw new Error('记录已变更，清理取消');
  }
  return ids.length;
}
