import type Database from 'better-sqlite3';
import { pairs } from '../db/plotMigration';
import { same, type Edge, type Plot, type Kind, type Line, type Beat, type Ref } from '../../shared/types/plot';
import { chapterDisplayTitle, volumeDisplayTitle } from '../../shared/utils/numbering';

type DB = Database.Database;
const legacy: [Kind, Kind, string, string, string][] = [
  ['chapter', 'timeline', 'chapter_timeline_events', 'chapter_id', 'event_id'],
  ['chapter', 'outline', 'chapter_outline_nodes', 'chapter_id', 'outline_node_id'],
  ['chapter', 'character', 'chapter_characters', 'chapter_id', 'character_id'],
  ['timeline', 'character', 'timeline_event_characters', 'event_id', 'character_id'],
  ['character', 'foreshadowing', 'character_foreshadowings', 'character_id', 'foreshadowing_id']
];

export function readPlot(db: DB): Plot {
  const rows = <T>(sql: string) => db.prepare(sql).all() as T[];
  const lines = rows<Line>('SELECT * FROM plot_lines ORDER BY archived,updated_at DESC').map((row) => ({
    ...row,
    archived: !!row.archived
  }));
  const beats = rows<Beat>(
    'SELECT line_id AS lineId, chapter_id AS chapterId,plan,actual,done,revision FROM plot_beats'
  ).map((row) => ({ ...row, done: !!row.done }));
  const choices: Plot['choices'] = lines.map((l) => ({ kind: 'line', id: l.id, title: l.title }));
  const items = (kind: Kind, sql: string) =>
    rows<{ id: string; title: string; detail?: string }>(sql).forEach((row) => choices.push({ ...row, kind }));
  items(
    'timeline',
    'SELECT id,title,story_time_label AS detail FROM timeline_events ORDER BY story_time_sort,created_at'
  );
  items('outline', 'SELECT id,title FROM outline_nodes ORDER BY sort_order');
  items(
    'idea',
    "SELECT id,coalesce(nullif(title,''),substr(content,1,44)) AS title FROM ideas WHERE trashed=0 ORDER BY updated_at DESC"
  );
  items('foreshadowing', 'SELECT id,title,status AS detail FROM foreshadowings');
  items('character', 'SELECT id,name AS title FROM characters');
  const chapters = rows<{
    id: string;
    title: string;
    volume: string;
    name: string;
  }>(`SELECT c.id,c.title,v.id AS volume,v.title AS name
    FROM chapters c JOIN volumes v ON c.volume_id=v.id ORDER BY v.sort_order,v.created_at,c.sort_order,c.created_at`);
  const numbers = new Map(
    rows<{ id: string }>('SELECT id FROM volumes ORDER BY sort_order,created_at').map((v, i) => [v.id, i + 1])
  );
  let index = 0;
  chapters.forEach((c, i) => {
    if (chapters[i - 1]?.volume !== c.volume) index = 0;
    choices.push({
      kind: 'chapter',
      id: c.id,
      title: volumeDisplayTitle(numbers.get(c.volume)!, c.name) + ' / ' + chapterDisplayTitle(++index, c.title)
    });
  });

  const edges: Edge[] = [];
  for (const [from, to, table, a, b] of legacy) {
    for (const row of rows<{ a: string; b: string }>(`SELECT ${a} AS a,${b} AS b FROM ${table}`)) {
      edges.push({
        from: { kind: from, id: row.a },
        to: { kind: to, id: row.b },
        label: table === 'chapter_characters' ? '出场' : undefined
      });
    }
  }
  for (const [from, to, table] of pairs) {
    for (const row of rows<{ source: string; target: string }>(`SELECT * FROM ${table}`)) {
      edges.push({
        from: { kind: from, id: row.source },
        to: { kind: to, id: row.target },
        label: table === 'chapter_mentions' ? '提及' : undefined
      });
    }
  }
  for (const row of rows<{ idea_id: string; kind: Kind; target: string; snapshot: string; anchor: string | null }>(
    'SELECT * FROM idea_targets'
  )) {
    if (!choices.some((c) => c.kind === 'idea' && c.id === row.idea_id)) continue;
    edges.push({
      from: { kind: 'idea', id: row.idea_id },
      to: { kind: row.kind, id: row.target },
      snapshot: row.snapshot,
      anchor: row.anchor ? JSON.parse(row.anchor) : undefined
    });
  }
  return {
    lines,
    beats,
    choices,
    edges,
    events: rows('SELECT * FROM event_details'),
    occurrences: rows(
      'SELECT id,foreshadowing_id AS clue,chapter_id AS chapter,role,note FROM foreshadowing_occurrences'
    ),
    planting: Object.fromEntries(
      rows<{ clue: string; chapter: string }>('SELECT * FROM planned_planting').map((r) => [r.clue, r.chapter])
    ),
    levels: Object.fromEntries(
      rows<{ id: string; level: string }>('SELECT * FROM outline_levels').map((r) => [r.id, r.level])
    ),
    anchors: Object.fromEntries(
      rows<{ id: string; anchor: string }>('SELECT * FROM occurrence_anchors').map((r) => [
        r.id,
        JSON.parse(r.anchor)
      ])
    )
  };
}

export function checkAnchor(anchor: NonNullable<Edge['anchor']>, chapterId: string) {
  if (
    anchor.chapterId !== chapterId ||
    !Number.isSafeInteger(anchor.position) ||
    anchor.position < 0 ||
    typeof anchor.quote !== 'string' ||
    anchor.quote.length > 300 ||
    !Number.isInteger(anchor.offset) ||
    anchor.offset < 0 ||
    anchor.offset > anchor.quote.length
  )
    throw new Error('原文位置无效');
}

export function requireTarget(plot: Plot, ref: Ref) {
  const target = plot.choices.find((c) => same(c, ref));
  if (!target) throw new Error('关联对象已变化，请重新打开');
  return target;
}

export function changeLink(db: DB, graph: Plot, edge: Edge, remove: boolean) {
  const { from, to } = edge;
  if (same(from, to)) throw new Error('不能关联自身');
  const exists = graph.edges.some((e) => same(e.from, from) && same(e.to, to));
  if (exists && !remove && from.kind === 'idea' && to.kind === 'chapter' && edge.anchor) {
    requireTarget(graph, from);
    requireTarget(graph, to);
    checkAnchor(edge.anchor, to.id);
    db.prepare('UPDATE idea_targets SET anchor=? WHERE idea_id=? AND kind=? AND target=?').run(
      JSON.stringify(edge.anchor),
      from.id,
      to.kind,
      to.id
    );
    return;
  }
  if (remove !== exists) throw new Error(remove ? '关联已不存在' : '已有关联，请直接查看');
  if (!remove) {
    requireTarget(graph, from);
    requireTarget(graph, to);
  }
  if (from.kind === 'idea' && ['chapter', 'timeline', 'outline', 'foreshadowing', 'line'].includes(to.kind)) {
    if (remove)
      db.prepare('DELETE FROM idea_targets WHERE idea_id=? AND kind=? AND target=?').run(from.id, to.kind, to.id);
    else {
      if (edge.anchor) {
        if (to.kind !== 'chapter') throw new Error('只能定位章节');
        checkAnchor(edge.anchor, to.id);
      }
      db.prepare('INSERT INTO idea_targets VALUES (?,?,?,?,?)').run(
        from.id,
        to.kind,
        to.id,
        requireTarget(graph, to).title,
        edge.anchor ? JSON.stringify(edge.anchor) : null
      );
    }
    return;
  }
  if (from.kind === 'chapter' && to.kind === 'outline') {
    if (remove)
      db.prepare('DELETE FROM chapter_outline_nodes WHERE chapter_id=? AND outline_node_id=?').run(from.id, to.id);
    else
      db.prepare('INSERT INTO chapter_outline_nodes VALUES (?,?,?)').run(from.id, to.id, new Date().toISOString());
    return;
  }
  if (from.kind === 'timeline' && to.kind === 'character') {
    if (remove)
      db.prepare('DELETE FROM timeline_event_characters WHERE event_id=? AND character_id=?').run(from.id, to.id);
    else
      db.prepare('INSERT INTO timeline_event_characters VALUES (?,?,?)').run(
        from.id,
        to.id,
        new Date().toISOString()
      );
    return;
  }
  const pair = pairs.find(([a, b]) => a === from.kind && b === to.kind);
  if (!pair) throw new Error('请在对应资料表单中维护该关联');
  const table = pair[2];
  if (remove) {
    db.prepare(`DELETE FROM ${table} WHERE source=? AND target=?`).run(from.id, to.id);
    return;
  }
  if (table === 'related_clues' && graph.edges.some((e) => same(e.from, to) && same(e.to, from)))
    throw new Error('两条伏笔已关联');
  if (table === 'event_dependencies') {
    const cycle = db
      .prepare(
        `WITH RECURSIVE path(id) AS (SELECT ? UNION
      SELECT d.target FROM event_dependencies d JOIN path p ON d.source=p.id)
      SELECT 1 FROM path WHERE id=?`
      )
      .get(to.id, from.id);
    if (cycle) throw new Error('前置事件会形成循环，请调整事件顺序');
  }
  db.prepare(`INSERT INTO ${table} VALUES (?,?)`).run(from.id, to.id);
}
