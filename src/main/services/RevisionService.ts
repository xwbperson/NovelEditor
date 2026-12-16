import { randomUUID } from 'node:crypto';
import type Database from 'better-sqlite3';
import type { Batch, BatchEntry, ProtectionApi } from '../../shared/types/protection';
import { withProjectDatabase } from '../db/connection';
import { checkedContent, checkpoint } from './chapterHistory';
import type { ProjectService } from './ProjectService';
import { DomainError } from './errors';
import { planSpace, cleanSpace } from './space';
type DB = Database.Database;
type Input<K extends keyof ProtectionApi> = Parameters<ProtectionApi[K]>[0];
const revisionSql = 'SELECT revision FROM chapter_revisions WHERE chapter_id=h.chapter_id';
const historyFrom = 'FROM replace_history h LEFT JOIN chapters c ON c.id=h.chapter_id WHERE h.batch=?';
function entries(db: DB, batch: string) {
  const rows = db
    .prepare(
      `SELECT h.chapter_id id,COALESCE(NULLIF(c.title,''),NULLIF(h.title,''),'未命名章节') title,
 h.before_revision AS before,h.after_revision AS after,
 CASE WHEN c.id IS NULL THEN NULL ELSE coalesce((${revisionSql}),0) END AS current,
 CASE WHEN h.undone THEN '已撤销' WHEN c.id IS NULL THEN '章节已移除'
 WHEN c.content_json<>h.applied OR coalesce((${revisionSql}),0)<>h.after_revision THEN '后续有修改'
 ELSE '可撤销' END status ${historyFrom} ORDER BY h.rowid`
    )
    .all(batch) as BatchEntry[];
  if (!rows.length) throw new Error('找不到这个替换批次');
  return rows;
}
export class RevisionService {
  constructor(private readonly projects: ProjectService) {}
  private withBook<T>(projectId: string, work: (db: DB, dir: string) => T) {
    const dir = this.projects.getProjectPathOrThrow(projectId);
    return withProjectDatabase(dir, (db) =>
      db.transaction(() => {
        if (!db.prepare('SELECT 1 FROM projects WHERE id=?').get(projectId)) throw new Error('作品与索引不一致');
        return work(db, dir);
      })()
    );
  }
  pin({ projectId, chapter, version, pin }: Input<'pin'>) {
    return this.withBook(projectId, (db) => {
      if (chapter && pin && !version) {
        version = randomUUID();
        const result = db
          .prepare(
            "INSERT INTO chapter_versions SELECT ?,id,'手动固定',content_json,word_count,? FROM chapters WHERE id=?"
          )
          .run(version, new Date().toISOString(), chapter);
        if (!result.changes) throw new Error('章节不存在');
      }
      if (!version || !db.prepare('SELECT 1 FROM chapter_versions WHERE id=?').get(version))
        throw new Error('版本已不存在');
      db.prepare(
        pin ? 'INSERT OR IGNORE INTO pinned_versions VALUES(?)' : 'DELETE FROM pinned_versions WHERE id=?'
      ).run(version);
      return version;
    });
  }
  batches(projectId: string) {
    return this.withBook(
      projectId,
      (db) =>
        db
          .prepare(
            'SELECT batch id,changed_at created,query,replacement,count(*) count,sum(1-undone) remaining FROM replace_history GROUP BY batch ORDER BY changed_at DESC'
          )
          .all() as Batch[]
    );
  }
  entries({ projectId, batch }: Input<'entries'>) {
    return this.withBook(projectId, (db) => entries(db, batch));
  }
  compare({ projectId, batch, chapter }: Input<'compare'>) {
    return this.withBook(projectId, (db) => {
      const row = db
        .prepare(`SELECT h.original,h.applied,c.content_text ${historyFrom} AND h.chapter_id=?`)
        .get(batch, chapter) as { original: string; applied: string; content_text: string | null } | undefined;
      if (!row) throw new Error('请重新选择章节');
      return {
        original: checkedContent(JSON.parse(row.original)).text,
        applied: checkedContent(JSON.parse(row.applied)).text,
        current: row.content_text ?? '（原章已移除）'
      };
    });
  }
  undo({ projectId, batch, ids }: Input<'undo'>) {
    return this.withBook(projectId, (db) => {
      const available = new Set(
        entries(db, batch)
          .filter((e) => e.status === '可撤销')
          .map((e) => e.id)
      );
      if (!ids.length || new Set(ids).size !== ids.length || ids.some((id) => !available.has(id)))
        throw new DomainError('STALE_BATCH', '章节有后续改动或已撤销，请重新核对批次');
      const now = new Date().toISOString();
      const fetch = db.prepare('SELECT original FROM replace_history WHERE batch=? AND chapter_id=?').pluck();
      const write = db.prepare(
        'UPDATE chapters SET content_json=?,content_text=?,word_count=?,updated_at=?,last_saved_at=? WHERE id=?'
      );
      const done = db.prepare('UPDATE replace_history SET undone=1 WHERE batch=? AND chapter_id=?');
      for (const id of ids) {
        const original = checkedContent(JSON.parse(fetch.get(batch, id) as string));
        checkpoint(db, id, '撤销批量替换前', original.json);
        write.run(original.json, original.text, original.words, now, now, id);
        done.run(batch, id);
      }
      this.projects.touchProject(db, projectId, now);
      return ids.length;
    });
  }
  space(id: string) {
    return this.withBook(id, (db, dir) => planSpace(db, id, dir));
  }
  clean({ projectId, token, ids }: Input<'clean'>) {
    return this.withBook(projectId, (db, dir) => cleanSpace(db, projectId, dir, token, ids));
  }
}
