import { pairs } from '../db/plotMigration';
import { randomUUID } from 'node:crypto';
import type Database from 'better-sqlite3';
import { withProjectDatabase } from '../db/connection';
import { refreshForeshadowingStatuses } from './foreshadowingIntegrity';

const titles = {
  plot_lines: '剧情线', chapters: '章节', volumes: '卷', characters: '角色', outline_nodes: '大纲',
  timeline_events: '时间线事件', foreshadowings: '伏笔', foreshadowing_occurrences: '伏笔记录',
  worldview_categories: '世界观分类', worldview_entries: '世界观条目'
};
type RootTable = keyof typeof titles;
const tables = new Set([
  ...pairs.map(pair => pair[2]), 'chapter_revisions','pinned_versions','chapter_plans', 'plot_beats', 'planned_planting', 'outline_levels', 'event_details', 'occurrence_anchors',
  ...Object.keys(titles), 'chapter_notes', 'chapter_characters', 'chapter_outline_nodes',
  'chapter_timeline_events', 'chapter_versions', 'chapter_drafts', 'character_attributes',
  'character_milestones', 'character_relationships', 'character_foreshadowings', 'timeline_event_characters'
]);
const refs = new Map<string, string[]>([
  ['characters', ['first_appearance_chapter_id', 'exit_chapter_id']],
  ['character_milestones', ['chapter_id']],
  ['timeline_events', ['anchor_event_id', 'return_event_id']],
  ['foreshadowings', ['target_chapter_id']]
]);

type Row = Record<string, string | number | null>;
type Deleted = { table: string; row: Row };
type Link = { table: string; id: string; field: string; value: string };
type Moved = { id: string; volume: string; target: string; position: number };
type Payload = { deleted: Deleted[]; cleared: Link[]; moved: Moved[] };

function columns(db: Database.Database, table: string): string[] {
  if (!tables.has(table)) throw new Error('回收记录包含未知数据表');
  return (db.pragma('table_info(' + table + ')') as {name: string}[]).map(c => c.name);
}

// A dedicated connection scopes these triggers to one explicit delete. They also see FK cascades.
export function recycle<T>(projectPath: string, root: RootTable, id: string, action: (db: Database.Database) => T): T {
  return withProjectDatabase(projectPath, db => db.transaction(() => {
    const payload: Payload = { deleted: [], cleared: [], moved: [] };
    db.function('capture_deleted', (table: string, json: string) => {
      payload.deleted.push({ table, row: JSON.parse(json) });
      return null;
    });
    db.function('capture_cleared', (table: string, field: string, id: string, value: string) => {
      payload.cleared.push({ table, id, field, value });
      return null;
    });
    db.function('capture_moved', (id: string, volume: string, target: string, position: number) => {
      payload.moved.push({ id, volume, target, position });
      return null;
    });
    for (const table of tables) {
      const fields = columns(db, table).map(key => `'${key}', OLD."${key}"`).join(', ');
      db.exec(`CREATE TEMP TRIGGER collect_${table} BEFORE DELETE ON main.${table}
        BEGIN SELECT capture_deleted('${table}', json_object(${fields})); END`);
    }
    for (const [table, fields] of refs) {
      for (const key of fields) {
        db.exec(`CREATE TEMP TRIGGER clear_${table}_${key} AFTER UPDATE OF ${key} ON main.${table}
          WHEN OLD.${key} IS NOT NULL AND NEW.${key} IS NULL
          BEGIN SELECT capture_cleared('${table}', '${key}', OLD.id, OLD.${key}); END`);
      }
    }
    db.exec(`CREATE TEMP TRIGGER move_chapter AFTER UPDATE OF volume_id ON main.chapters
      WHEN OLD.volume_id <> NEW.volume_id
      BEGIN SELECT capture_moved(OLD.id, OLD.volume_id, NEW.volume_id, OLD.sort_order); END`);
    const result = action(db);
    const parent = payload.deleted.find(item => item.table === root && item.row.id === id)?.row;
    if (!parent) throw new Error('无法建立回收记录，已取消删除');
    const title = String(parent.title || parent.name || parent.note || ('未命名' + titles[root]));
    db.prepare('INSERT INTO recycle_entries VALUES (?,?,?,?,?)')
      .run(randomUUID(), titles[root], title, new Date().toISOString(), JSON.stringify(payload));
    return result;
  })());
}

function makeRoom(db: Database.Database, table: string, row: Row): void {
  if (table === 'volumes') {
    db.prepare('UPDATE volumes SET sort_order=sort_order+1 WHERE sort_order>=?').run(row.sort_order);
  } else if (table === 'chapters') {
    db.prepare('UPDATE chapters SET sort_order=sort_order+1 WHERE volume_id=? AND sort_order>=?').run(row.volume_id, row.sort_order);
  } else if (table === 'foreshadowing_occurrences') {
    db.prepare('UPDATE foreshadowing_occurrences SET sort_order=sort_order+1 WHERE foreshadowing_id=? AND sort_order>=?')
      .run(row.foreshadowing_id, row.sort_order);
  }
}

export function restoreDeleted(db: Database.Database, projectId: string, id: string): void {
  const raw = db.prepare('SELECT payload FROM recycle_entries WHERE id=?').pluck().get(id);
  if (typeof raw !== 'string') throw new Error('回收记录不存在');
  const payload = JSON.parse(raw) as Payload;
  const clues = new Set<string>();
  db.pragma('defer_foreign_keys = ON');
  for (const {table, row} of payload.deleted.sort((a,b) => Number(a.row.sort_order ?? 0) - Number(b.row.sort_order ?? 0))) {
    const keys = columns(db, table).filter(k => Object.hasOwn(row, k));
    if (keys.includes('project_id')) row.project_id = projectId;
    makeRoom(db, table, row);
    db.prepare(`INSERT INTO ${table} (${keys.map(k => '"' + k + '"').join(',')}) VALUES (${keys.map(() => '?').join(',')})`)
      .run(...keys.map(key => row[key]));
    if (table === 'foreshadowing_occurrences') clues.add(String(row.foreshadowing_id));
  }
  for (const {table, id: rowId, field, value} of payload.cleared) {
    if (!refs.get(table)?.includes(field)) throw new Error('无法识别关联字段');
    const result = db.prepare(`UPDATE ${table} SET ${field}=? WHERE id=? AND ${field} IS NULL`).run(value, rowId);
    if (!result.changes) throw new Error('关联对象已删除或已有新引用，请先恢复依赖项。原记录已保留。');
  }
  for (const item of payload.moved) {
    const result = db.prepare('UPDATE chapters SET volume_id=?, sort_order=? WHERE id=? AND volume_id=?')
      .run(item.volume, item.position, item.id, item.target);
    if (!result.changes) throw new Error('原章节已移动或删除，不能恢复卷内顺序');
  }
  if ((db.pragma('foreign_key_check') as unknown[]).length) {
    throw new Error('依赖的卷、章节或资料已删除。请先恢复依赖项，再恢复本条记录。');
  }
  refreshForeshadowingStatuses(db, projectId, [...clues], new Date().toISOString());
  db.prepare('DELETE FROM recycle_entries WHERE id=?').run(id);
}
