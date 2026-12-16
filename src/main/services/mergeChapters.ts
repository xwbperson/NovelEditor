import type { IdeaSource } from '../../shared/types/creation';
import type Database from 'better-sqlite3';
import { createHash } from 'node:crypto';
import { emptyPlan, type Merge, type MergePreview, type Studio } from '../../shared/types/studio';
import { sanitizeChapterName } from '../../shared/utils/numbering';
import { checkedContent, checkpoint } from './chapterHistory';
import { putPlan, putTask } from './studioRecords';
import { refreshForeshadowingStatuses } from './foreshadowingIntegrity';

type Row = {
  id: string;
  title: string;
  volume_id: string;
  sort_order: number;
  content_json: string;
  word_count: number;
  note: string;
};
type DB = Database.Database;
export function mergeChapters(db: DB, input: Merge, studio: Studio): MergePreview {
  const { projectId, first, second, keep } = input;
  const drop = keep === first ? second : first;
  const ordered = db
    .prepare(
      `SELECT c.id FROM chapters c JOIN volumes v ON v.id=c.volume_id
   WHERE c.project_id=? ORDER BY v.sort_order,v.created_at,c.sort_order,c.created_at`
    )
    .pluck()
    .all(projectId);
  const at = ordered.indexOf(first);
  if (at < 0 || ordered[at + 1] !== second || ![first, second].includes(keep))
    throw new Error('请重新选择相邻章节');
  const rows = [first, second].map(
    (id) =>
      db
        .prepare(
          `SELECT c.*,coalesce(n.content,'') note FROM chapters c LEFT JOIN chapter_notes n
   ON n.chapter_id=c.id WHERE c.id=?`
        )
        .get(id) as Row
  );
  const [a, b] = rows as [Row, Row];
  const names = rows.map((r, i) => '全书第' + (at + i + 1) + '章 ' + r.title);
  const doc = rows.map((r) => JSON.parse(r.content_json));
  if (doc.some((d) => d.type !== 'doc' || !Array.isArray(d.content))) throw new Error('原章格式异常，取消合并');
  const content = checkedContent({ type: 'doc', content: doc.flatMap((d) => d.content) });
  if (content.words !== a.word_count + b.word_count) throw new Error('合并字数核对失败，请先检查正文');
  const joins = [
    ['chapter_characters', 'character_id', '角色'],
    ['chapter_outline_nodes', 'outline_node_id', '大纲'],
    ['chapter_timeline_events', 'event_id', '事件'],
    ['chapter_mentions', 'source', '提及']
  ] as const;
  const refs = [
    ['characters', 'first_appearance_chapter_id', '初登场'],
    ['characters', 'exit_chapter_id', '退场'],
    ['character_milestones', 'chapter_id', '成长节点'],
    ['foreshadowings', 'target_chapter_id', '预计回收'],
    ['planned_planting', 'chapter', '拟埋设'],
    ['outline_nodes', 'linked_chapter_id', '旧大纲'],
    ['timeline_events', 'linked_chapter_id', '旧事件']
  ] as const;
  const beats = db.prepare('SELECT * FROM plot_beats WHERE chapter_id IN (?,?)').all(first, second) as {
    line_id: string;
    chapter_id: string;
    plan: string;
    actual: string;
    done: number;
    revision: number;
  }[];
  const clues = db
    .prepare('SELECT * FROM foreshadowing_occurrences WHERE chapter_id IN (?,?)')
    .all(first, second) as {
    id: string;
    foreshadowing_id: string;
    chapter_id: string;
    role: string;
    note: string;
  }[];
  const sources = db
    .prepare("SELECT id,source_json FROM ideas WHERE json_extract(source_json,'$.chapterId') IN (?,?)")
    .all(first, second) as { id: string; source_json: string }[];
  const uses = db
    .prepare("SELECT * FROM idea_targets WHERE kind='chapter' AND target IN (?,?)")
    .all(first, second) as { idea_id: string; anchor: string | null; target: string }[];
  const planA = studio.plans[first] ?? emptyPlan,
    planB = studio.plans[second] ?? emptyPlan;
  const counts = rows.map(({ id }) => {
    const list: string[] = [];
    for (const [table, column, label] of [
      ...joins.map(([t, , label]) => [t, t === 'chapter_mentions' ? 'target' : 'chapter_id', label] as const),
      ...refs,
      ['chapter_drafts', 'chapter_id', '异常草稿'] as const,
      ['chapter_versions', 'chapter_id', '历史'] as const
    ]) {
      const n = db.prepare(`SELECT count(*) FROM ${table} WHERE ${column}=?`).pluck().get(id);
      if (n) list.push(label + ' ' + n);
    }
    const more: [string, number][] = [
      ['剧情线', beats.filter((r) => r.chapter_id === id).length],
      ['伏笔', clues.filter((r) => r.chapter_id === id).length],
      ['灵感来源', sources.filter((r) => JSON.parse(r.source_json).chapterId === id).length],
      ['采用', uses.filter((r) => r.target === id).length],
      ['批注与书签', studio.plans[id]?.marks.length ?? 0],
      ['任务', studio.tasks.filter((t) => t.chapters.includes(id)).length]
    ];
    return list.concat(more.filter(([, n]) => n).map(([k, n]) => k + ' ' + n));
  });
  const warnings: string[] = [];
  const blocked =
    clues.length > new Set(clues.map((r) => r.foreshadowing_id)).size ||
    uses.length > new Set(uses.map((r) => r.idea_id)).size;
  if (beats.length > new Set(beats.map((r) => r.line_id)).size)
    warnings.push('同线计划和进展按原章分别保留，两章均完成才标为完成。');
  if (clues.length > new Set(clues.map((r) => r.foreshadowing_id)).size)
    warnings.push('两章有同一伏笔的出现记录，请先在伏笔页整理为一条，再合并。');
  if (uses.length > new Set(uses.map((r) => r.idea_id)).size)
    warnings.push('同一灵感在两章都标记了采用位置，请先解除其中一处关联。');

  const revision = createHash('sha256')
    .update(JSON.stringify([rows, at, keep, beats, clues, uses, sources, planA, planB, counts]))
    .digest('hex');
  const preview = {
    revision,
    blocked,
    warnings,
    rows: rows.map((r, i) => ({
      name: names[i]!,
      words: r.word_count,
      note: r.note,
      excerpt: i ? checkedContent(doc[i]).text.slice(0, 90) : checkedContent(doc[i]).text.slice(-90),
      links: counts[i]!
    }))
  };
  if (!input.revision) return preview;
  if (input.revision !== revision || blocked) throw new Error('预览已变化或存在未处理的关联冲突，请重新预览');
  const now = new Date().toISOString();
  const join = (x: string, y: string) =>
    [x && '【' + names[0] + '】\n' + x, y && '【' + names[1] + '】\n' + y].filter(Boolean).join('\n\n');
  const title = sanitizeChapterName(input.title);
  type Node = { type: string; text?: string; content?: Node[] };
  const size = (n: Node): number =>
    n.type === 'text'
      ? n.text!.length
      : ['horizontalRule', 'hardBreak'].includes(n.type)
        ? 1
        : 2 + (n.content ?? []).reduce((sum: number, v) => sum + size(v), 0);
  const shift = size(doc[0]) - 2;
  const anchor = (v: IdeaSource) => ({
    ...v,
    chapterId: keep,
    chapterTitle: title || '合并章节',
    position: v.position + (v.chapterId === second ? shift : 0)
  });
  for (const row of rows) checkpoint(db, row.id, '合章前 · ' + row.title, content.json);
  for (const table of ['chapter_versions', 'chapter_drafts'])
    db.prepare(`UPDATE ${table} SET chapter_id=? WHERE chapter_id=?`).run(keep, drop);
  for (const [table, col] of joins) {
    if (table === 'chapter_mentions')
      db.prepare(
        'INSERT OR IGNORE INTO chapter_mentions SELECT source,? FROM chapter_mentions WHERE target=?'
      ).run(keep, drop);
    else
      db.prepare(
        `INSERT OR IGNORE INTO ${table}(chapter_id,${col},created_at) SELECT ?,${col},created_at FROM ${table} WHERE chapter_id=?`
      ).run(keep, drop);
  }
  for (const [table, col] of refs) db.prepare(`UPDATE ${table} SET ${col}=? WHERE ${col}=?`).run(keep, drop);
  for (const c of clues) {
    const raw = db.prepare('SELECT anchor FROM occurrence_anchors WHERE id=?').pluck().get(c.id);
    if (typeof raw === 'string')
      db.prepare('UPDATE occurrence_anchors SET anchor=? WHERE id=?').run(
        JSON.stringify(anchor(JSON.parse(raw))),
        c.id
      );
  }
  db.prepare('UPDATE foreshadowing_occurrences SET chapter_id=? WHERE chapter_id=?').run(keep, drop);
  for (const line of new Set(beats.map((r) => r.line_id))) {
    const x = beats.find((r) => r.line_id === line && r.chapter_id === first),
      y = beats.find((r) => r.line_id === line && r.chapter_id === second);
    db.prepare('DELETE FROM plot_beats WHERE line_id=? AND chapter_id IN (?,?)').run(line, first, second);
    db.prepare('INSERT INTO plot_beats VALUES (?,?,?,?,?,?)').run(
      line,
      keep,
      join(x?.plan ?? '', y?.plan ?? ''),
      join(x?.actual ?? '', y?.actual ?? ''),
      Number(Boolean((x?.done ?? 1) && (y?.done ?? 1))),
      1 + Math.max(x?.revision ?? 0, y?.revision ?? 0)
    );
  }
  for (const i of sources)
    db.prepare('UPDATE ideas SET source_json=?,revision=revision+1 WHERE id=?').run(
      JSON.stringify(anchor(JSON.parse(i.source_json))),
      i.id
    );
  for (const i of uses)
    db.prepare(
      "UPDATE idea_targets SET target=?,snapshot=?,anchor=? WHERE kind='chapter' AND idea_id=? AND target=?"
    ).run(
      keep,
      title || '合并章节',
      i.anchor ? JSON.stringify(anchor(JSON.parse(i.anchor))) : null,
      i.idea_id,
      i.target
    );
  for (const task of studio.tasks.filter((t) => t.chapters.includes(drop)))
    putTask(db, { ...task, chapters: [...new Set(task.chapters.map((id) => (id === drop ? keep : id)))] });
  const marks = [...planA.marks, ...planB.marks].map((m) => ({ ...m, anchor: anchor(m.anchor) }));
  putPlan(db, keep, {
    ...(studio.plans[keep] ?? emptyPlan),
    phase: '修订中',
    memo: join(planA.memo ?? '', planB.memo ?? ''),
    goal: join(planA.goal, planB.goal),
    summary: join(planA.summary, planB.summary),
    scenes: join(planA.scenes, planB.scenes),
    flags: [...new Set([...planA.flags, ...planB.flags])],
    target: planA.target + planB.target,
    marks
  });
  db.prepare(
    `INSERT INTO chapter_notes(chapter_id,project_id,content,created_at,updated_at) VALUES (?,?,?,?,?)
   ON CONFLICT(chapter_id) DO UPDATE SET content=excluded.content,updated_at=excluded.updated_at`
  ).run(keep, projectId, join(a.note, b.note), now, now);
  db.prepare(
    'UPDATE chapters SET title=?,content_json=?,content_text=?,word_count=?,updated_at=?,last_saved_at=? WHERE id=?'
  ).run(title, content.json, content.text, content.words, now, now, keep);
  const removed = drop === first ? a : b;
  db.prepare('DELETE FROM chapters WHERE id=?').run(drop);
  db.prepare('UPDATE chapters SET sort_order=sort_order-1 WHERE volume_id=? AND sort_order>?').run(
    removed.volume_id,
    removed.sort_order
  );
  refreshForeshadowingStatuses(
    db,
    projectId,
    clues.map((c) => c.foreshadowing_id),
    now
  );
  if ((db.pragma('foreign_key_check') as unknown[]).length) throw new Error('关联校验未通过，已取消合章');
  return preview;
}
