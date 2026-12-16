import type Database from 'better-sqlite3';
import { flags, phases, taskStates, type Studio, type Task, type Plan } from '../../shared/types/studio';

type DB = Database.Database;
export function studioData(db: DB): Studio {
  const rows = db.prepare('SELECT chapter_id,payload FROM chapter_plans').all() as {
    chapter_id: string;
    payload: string;
  }[];
  const tasks = db
    .prepare("SELECT payload FROM writing_tasks ORDER BY json_extract(payload,'$.updatedAt') DESC")
    .pluck()
    .all() as string[];
  return {
    plans: Object.fromEntries(rows.map((r) => [r.chapter_id, JSON.parse(r.payload)])),
    tasks: tasks.map((s) => JSON.parse(s))
  };
}
export function putPlan(db: DB, id: string, v: Plan) {
  if (
    !phases.includes(v.phase) ||
    !Number.isSafeInteger(v.target) ||
    v.target < 0 ||
    v.target > 999999999 ||
    ![v.goal, v.summary, v.scenes].every((s) => typeof s === 'string') ||
    !v.flags.every((f) => flags.includes(f)) ||
    !v.marks.every(
      (m) => m.anchor.chapterId === id && typeof m.text === 'string' && typeof m.anchor.quote === 'string'
    )
  )
    throw new Error('请检查章节计划和批注');
  db.prepare(
    'INSERT INTO chapter_plans VALUES (?,?) ON CONFLICT(chapter_id) DO UPDATE SET payload=excluded.payload'
  ).run(id, JSON.stringify({ ...v, revision: v.revision + 1 }));
}
export function putTask(db: DB, v: Task) {
  if (
    !v.title.trim() ||
    v.title.length > 200 ||
    !taskStates.includes(v.state) ||
    typeof v.notes !== 'string' ||
    ![v.chapters, v.characters, v.lines, v.clues, v.ideas].every(
      (group) => Array.isArray(group) && group.every((id) => typeof id === 'string')
    )
  )
    throw new Error('请检查任务名称和关联');
  db.prepare('INSERT INTO writing_tasks VALUES (?,?) ON CONFLICT(id) DO UPDATE SET payload=excluded.payload').run(
    v.id,
    JSON.stringify({ ...v, title: v.title.trim(), revision: v.revision + 1, updatedAt: new Date().toISOString() })
  );
}
