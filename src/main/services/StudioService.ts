import type Database from 'better-sqlite3';
import { randomUUID } from 'node:crypto';
import type { ProjectService } from './ProjectService';
import { withProjectDatabase } from '../db/connection';
import { emptyPlan, type Studio, type Operation, type Merge, type Day } from '../../shared/types/studio';
import { mergeChapters } from './mergeChapters';

import { studioData, putPlan, putTask } from './studioRecords';

type DB = Database.Database;

function batch(db: DB, input: Extract<Operation, { op: 'batch' }>, studio: Studio) {
  const chapters = db
    .prepare(
      `SELECT c.id,c.volume_id FROM chapters c JOIN volumes v ON c.volume_id=v.id
    ORDER BY v.sort_order,v.created_at,c.sort_order,c.created_at`
    )
    .all() as { id: string; volume_id: string }[];
  const ids = new Set(input.ids);
  const selected = chapters.filter((c) => ids.has(c.id));
  if (
    !ids.size ||
    selected.length !== ids.size ||
    JSON.stringify(chapters.map((c) => c.id)) !== JSON.stringify(input.order)
  )
    throw new Error('目录已变化，请重新选择章节');
  if (input.phase)
    for (const id of ids) putPlan(db, id, { ...(studio.plans[id] ?? emptyPlan), phase: input.phase });
  if (input.volume) {
    const dest = input.volume;
    if (!db.prepare('SELECT 1 FROM volumes WHERE id=?').get(dest)) throw new Error('目标卷已删除');
    const volumes = new Set([...selected.map((c) => c.volume_id), dest]);
    const update = db.prepare('UPDATE chapters SET volume_id=?,sort_order=? WHERE id=?');
    for (const volume of volumes) {
      const items = chapters.filter((c) => c.volume_id === volume && !ids.has(c.id));
      if (volume === dest) items.splice(Math.max(0, input.index ?? items.length), 0, ...selected);
      items.forEach((item, index) => update.run(volume, index, item.id));
    }
  }
}
export class StudioService {
  constructor(private readonly projects: ProjectService) {}
  private access<T>(projectId: string, fn: (db: DB) => T): T {
    return withProjectDatabase(this.projects.getProjectPathOrThrow(projectId), (db) =>
      db.transaction(() => {
        if (!db.prepare('SELECT 1 FROM projects WHERE id=?').get(projectId)) throw new Error('作品身份不一致');
        return fn(db);
      })()
    );
  }
  run(input: Operation & { projectId: string }) {
    return this.access(input.projectId, (db) => {
      const studio = studioData(db);
      if (input.op === 'read') return studio;
      if (input.op === 'plan') {
        if ((studio.plans[input.chapter]?.revision ?? 0) !== input.value.revision)
          throw new Error('计划已变化，请重新打开');
        putPlan(db, input.chapter, input.value);
      } else if (input.op === 'task') {
        const v = input.value,
          old = studio.tasks.find((task) => task.id === v.id);
        if (v.id && old?.revision !== v.revision) throw new Error('任务已变化，请重新打开');
        putTask(db, { ...v, id: v.id || randomUUID() });
      } else if (input.op === 'batch') batch(db, input, studio);
      else throw new Error('未知操作');
      this.projects.touchProject(db, input.projectId);
      return studioData(db);
    });
  }
  merge(input: Merge) {
    return this.access(input.projectId, (db) => {
      const preview = mergeChapters(db, input, studioData(db));
      if (input.revision) this.projects.touchProject(db, input.projectId);
      return preview;
    });
  }
  periods(projectId: string): Day[] {
    return this.access(projectId, (db) => {
      const rows = db
        .prepare(
          `SELECT d.date_key date,word_delta net,save_count saves,added,removed,pasted,replaced,ms
       FROM writing_daily_stats d LEFT JOIN writing_activity a USING(date_key) WHERE project_id=? ORDER BY d.date_key`
        )
        .all(projectId) as Array<{
        date: string;
        net: number;
        saves: number;
        added: number;
        removed: number;
        pasted: number;
        replaced: number;
        ms: number;
      }>;
      return rows.map(({ date, net, saves, ...activity }) => ({
        date,
        net,
        saves,
        activity: activity.added == null ? null : activity
      }));
    });
  }
}
