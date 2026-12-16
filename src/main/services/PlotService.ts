import { randomUUID } from 'node:crypto';
import type Database from 'better-sqlite3';
import { levels, lineKinds, stages, type PlotAction, type PlotResult, type Ref } from '../../shared/types/plot';
import { EMPTY_TIPTAP_DOC } from '../../shared/utils/tiptap';
import { sanitizeChapterName } from '../../shared/utils/numbering';
import { withProjectDatabase } from '../db/connection';
import type { ProjectService } from './ProjectService';
import { recycle } from './bookRecycle';
import { changeLink, checkAnchor, readPlot, requireTarget } from './plotGraph';

type DB = Database.Database;
type Input = PlotAction & { projectId: string };
const stale = '记录已变化，请重新打开后再操作';
function field(value: string, max = 50000) {
  if (typeof value !== 'string' || value.length > max) throw new Error('请检查文字长度');
  return value.trim();
}
function title(value: string) {
  const text = field(value, 120);
  if (!text) throw new Error('请填写名称');
  return text;
}
function setLevel(db: DB, id: string, level: string) {
  if (!levels.includes(level)) throw new Error('未知大纲层级');
  db.prepare('INSERT INTO outline_levels VALUES (?,?) ON CONFLICT(id) DO UPDATE SET level=excluded.level').run(
    id,
    level
  );
}

function moveOutline(db: DB, input: Extract<Input, { op: 'move' }>) {
  const { projectId, id, target, side } = input;
  const rows = db
    .prepare(
      'SELECT id,parent_id AS parent FROM outline_nodes WHERE project_id=? ORDER BY sort_order,created_at,id'
    )
    .all(projectId) as { id: string; parent: string | null }[];
  const byId = new Map(rows.map((r) => [r.id, r]));
  const item = byId.get(id),
    at = byId.get(target);
  if (!item || !at || id === target || !['before', 'after', 'inside'].includes(side))
    throw new Error('移动位置无效');
  const parent = side === 'inside' ? target : at.parent;
  const visited = new Set([id]);
  for (let p = parent; p; p = byId.get(p)?.parent ?? null) {
    if (visited.has(p)) throw new Error('不能移入自己的子节点');
    visited.add(p);
  }
  const update = db.prepare('UPDATE outline_nodes SET parent_id=?,sort_order=? WHERE id=?');
  for (const group of new Set([item.parent, parent])) {
    const order = rows.filter((n) => n.parent === group && n.id !== id).map((n) => n.id);
    if (group === parent)
      order.splice(side === 'inside' ? order.length : order.indexOf(target) + Number(side === 'after'), 0, id);
    order.forEach((node, i) => update.run(group, i, node));
  }
  db.prepare('UPDATE outline_nodes SET updated_at=? WHERE id=?').run(new Date().toISOString(), id);
}

function moveEvent(db: DB, input: Extract<Input, { op: 'moveEvent' }>, now: string) {
  type EventRow = {
    id: string;
    lane_id: string;
    lane_name: string;
    lane_side: string;
    lane_order: number;
    anchor_event_id: string | null;
    return_event_id: string | null;
  };
  const rows = db
    .prepare(`SELECT * FROM timeline_events WHERE project_id=? ORDER BY story_time_sort,created_at,id`)
    .all(input.projectId) as EventRow[];
  const source = rows.find((r) => r.id === input.id),
    target = rows.find((r) => r.id === input.target);
  if (!source || !target || source === target || !['before', 'after'].includes(input.side))
    throw new Error('请选择其他事件作为落点');
  const crossing = source.lane_id !== target.lane_id;
  if (crossing && rows.some((r) => r.anchor_event_id === source.id || r.return_event_id === source.id))
    throw new Error('此事件是分支起点或回归目标，请先调整相应连接');
  if (crossing && target.lane_side === 'main' && source.return_event_id)
    throw new Error('请先取消该事件的回归连接，再移到主线');
  if (crossing && source.lane_side === 'main' && !rows.some((r) => r !== source && r.lane_side === 'main'))
    throw new Error('主线需要至少保留一个事件');
  const lane = (id: string) => rows.filter((r) => r.lane_id === id && r !== source);
  const destination = lane(target.lane_id);
  const anchor = (id: string) => rows.find((r) => r.lane_id === id && r.anchor_event_id)?.anchor_event_id ?? null;
  destination.splice(destination.indexOf(target) + Number(input.side === 'after'), 0, source);
  const reorder = (events: EventRow[], base: EventRow) => {
    const start = base.lane_side === 'main' ? null : anchor(base.lane_id);
    const update = db.prepare(`UPDATE timeline_events SET lane_id=?,lane_side=?,lane_name=?,lane_order=?,
      story_time_sort=?,anchor_event_id=?,updated_at=? WHERE id=?`);
    events.forEach((event, i) =>
      update.run(
        base.lane_id,
        base.lane_side,
        base.lane_name,
        base.lane_order,
        i,
        i === 0 ? start : null,
        now,
        event.id
      )
    );
  };
  if (crossing) reorder(lane(source.lane_id), source);
  reorder(destination, target);
}

function createTarget(db: DB, input: Extract<Input, { op: 'create' }>, now: string): Ref {
  const { kind, from, projectId } = input;
  const name = title(input.title),
    content = field(input.content);
  requireTarget(readPlot(db), from);
  if (
    !(from.kind === 'idea' && ['outline', 'timeline', 'foreshadowing'].includes(kind)) &&
    !(from.kind === 'outline' && ['timeline', 'chapter'].includes(kind))
  )
    throw new Error('不支持此创建方式');
  const id = randomUUID();
  if (kind === 'outline') {
    const parent = input.parent || null;
    if (parent) requireTarget(readPlot(db), { kind: 'outline', id: parent });
    const pos = db
      .prepare('SELECT coalesce(max(sort_order),-1)+1 FROM outline_nodes WHERE parent_id IS ?')
      .pluck()
      .get(parent);
    db.prepare(
      `INSERT INTO outline_nodes (id,project_id,parent_id,title,content,status,sort_order,created_at,updated_at)
      VALUES (?,?,?,?,?,'idea',?,?,?)`
    ).run(id, projectId, parent, name, field(content, 4000), pos, now, now);
    setLevel(db, id, input.level || '通用节点');
  } else if (kind === 'timeline') {
    const pos = db
      .prepare("SELECT coalesce(max(story_time_sort),-1)+1 FROM timeline_events WHERE lane_id='main'")
      .pluck()
      .get();
    db.prepare(
      `INSERT INTO timeline_events(id,project_id,title,description,story_time_sort,created_at,updated_at)
      VALUES (?,?,?,?,?,?,?)`
    ).run(id, projectId, name, field(content, 3000), pos, now, now);
  } else if (kind === 'foreshadowing') {
    db.prepare(
      'INSERT INTO foreshadowings(id,project_id,title,description,created_at,updated_at) VALUES (?,?,?,?,?,?)'
    ).run(id, projectId, name, field(content, 4000), now, now);
  } else {
    if (
      !input.volume ||
      !db.prepare('SELECT 1 FROM volumes WHERE id=? AND project_id=?').get(input.volume, projectId)
    )
      throw new Error('请选择分卷');
    const pos = db
      .prepare('SELECT coalesce(max(sort_order),-1)+1 FROM chapters WHERE volume_id=?')
      .pluck()
      .get(input.volume);
    db.prepare(
      `INSERT INTO chapters(id,project_id,volume_id,title,content_json,sort_order,created_at,updated_at,last_saved_at)
      VALUES (?,?,?,?,?,?,?,?,?)`
    ).run(
      id,
      projectId,
      input.volume,
      sanitizeChapterName(name),
      JSON.stringify(EMPTY_TIPTAP_DOC),
      pos,
      now,
      now,
      now
    );
    if (content)
      db.prepare(
        'INSERT INTO chapter_notes(chapter_id,project_id,content,created_at,updated_at) VALUES (?,?,?,?,?)'
      ).run(id, projectId, content, now, now);
  }
  const to = { kind, id };
  changeLink(db, readPlot(db), kind === 'chapter' ? { from: to, to: from } : { from, to }, false);
  return to;
}

export class PlotService {
  constructor(private readonly projects: ProjectService) {}

  run(input: Input): PlotResult {
    const { projectId } = input;
    const directory = this.projects.getProjectPathOrThrow(projectId);
    const run = (db: DB): PlotResult => {
      if (!db.prepare('SELECT 1 FROM projects WHERE id=?').get(projectId)) throw new Error('作品不匹配');
      const now = new Date().toISOString();
      let created: Ref | undefined;
      switch (input.op) {
        case 'read':
          return { plot: readPlot(db) };
        case 'line': {
          const v = input.value;
          if (!lineKinds.includes(v.category)) throw new Error('请选择剧情线类型');
          const values = [
            title(v.title),
            v.category,
            ...[v.goal, v.opening, v.development, v.turn, v.climax, v.ending].map((s) => field(s)),
            Number(!!v.archived)
          ];
          if (!v.id) {
            const id = randomUUID();
            db.prepare('INSERT INTO plot_lines VALUES (?,?,?,?,?,?,?,?,?,?,?,1,?)').run(
              id,
              projectId,
              ...values,
              now
            );
            created = { kind: 'line', id };
          } else if (
            !db
              .prepare(
                `UPDATE plot_lines SET title=?,category=?,goal=?,opening=?,development=?,turn=?,climax=?,
            ending=?,archived=?,updated_at=?,revision=revision+1 WHERE id=? AND revision=?`
              )
              .run(...values, now, v.id, v.revision).changes
          ) {
            throw new Error(stale);
          }
          break;
        }
        case 'remove':
          if (
            !db.prepare('DELETE FROM plot_lines WHERE id=? AND revision=?').run(input.id, input.revision).changes
          )
            throw new Error(stale);
          break;
        case 'beat': {
          const v = input.value;
          const keys = [v.lineId, v.chapterId];
          if (input.remove) {
            if (
              !db
                .prepare('DELETE FROM plot_beats WHERE line_id=? AND chapter_id=? AND revision=?')
                .run(...keys, v.revision).changes
            )
              throw new Error(stale);
          } else {
            const values = [field(v.plan), field(v.actual), Number(!!v.done)];
            if (v.revision === 0) {
              if (
                !db.prepare('INSERT OR IGNORE INTO plot_beats VALUES (?,?,?,?,?,1)').run(...keys, ...values)
                  .changes
              )
                throw new Error('该章节已有推进记录');
            } else if (
              !db
                .prepare(
                  `UPDATE plot_beats SET plan=?,actual=?,done=?,revision=revision+1
              WHERE line_id=? AND chapter_id=? AND revision=?`
                )
                .run(...values, ...keys, v.revision).changes
            )
              throw new Error(stale);
          }
          db.prepare('UPDATE plot_lines SET updated_at=? WHERE id=?').run(now, v.lineId);
          break;
        }
        case 'event': {
          const v = input.value;
          if (!stages.includes(v.stage)) throw new Error('请选择事件状态');
          db.prepare(
            `INSERT INTO event_details VALUES (?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET
            cause=excluded.cause,place=excluded.place,process=excluded.process,outcome=excluded.outcome,impact=excluded.impact,stage=excluded.stage`
          ).run(v.id, ...[v.cause, v.place, v.process, v.outcome, v.impact].map((s) => field(s)), v.stage);
          db.prepare('UPDATE timeline_events SET updated_at=? WHERE id=?').run(now, v.id);
          break;
        }
        case 'plant':
          if (input.chapter)
            db.prepare(
              'INSERT INTO planned_planting VALUES (?,?) ON CONFLICT(clue) DO UPDATE SET chapter=excluded.chapter'
            ).run(input.clue, input.chapter);
          else db.prepare('DELETE FROM planned_planting WHERE clue=?').run(input.clue);
          break;
        case 'anchor': {
          const ch = db
            .prepare('SELECT chapter_id FROM foreshadowing_occurrences WHERE id=?')
            .pluck()
            .get(input.occurrence);
          if (!ch) throw new Error(stale);
          checkAnchor(input.source, String(ch));
          db.prepare(
            'INSERT INTO occurrence_anchors VALUES (?,?) ON CONFLICT(id) DO UPDATE SET anchor=excluded.anchor'
          ).run(input.occurrence, JSON.stringify(input.source));
          break;
        }
        case 'level':
          setLevel(db, input.id, input.level);
          break;
        case 'moveEvent':
          moveEvent(db, input, now);
          break;
        case 'move':
          moveOutline(db, input);
          break;
        case 'create':
          created = createTarget(db, input, now);
          break;
        case 'link':
        case 'unlink':
          changeLink(db, readPlot(db), input.edge, input.op === 'unlink');
          break;
        default:
          throw new Error('未知剧情操作');
      }
      this.projects.touchProject(db, projectId, now);
      return { plot: readPlot(db), created };
    };
    if (input.op === 'remove') return recycle(directory, 'plot_lines', input.id, run);
    return withProjectDatabase(directory, (db) => db.transaction(run)(db));
  }
}
