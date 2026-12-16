import { beforeAll, afterAll, describe, it, expect, vi } from 'vitest';
import Database from 'better-sqlite3';
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';
import { writeJson } from '../src/main/app/jsonFile';
import { ProjectService } from '../src/main/services/ProjectService';
import { ChapterService } from '../src/main/services/ChapterService';
import { VolumeService } from '../src/main/services/VolumeService';
import { TimelineService } from '../src/main/services/TimelineService';
import { ForeshadowingService } from '../src/main/services/ForeshadowingService';
import { OutlineService } from '../src/main/services/OutlineService';
import { CreationService } from '../src/main/services/CreationService';
import { RecoveryService } from '../src/main/services/RecoveryService';
import { ProjectExportService } from '../src/main/services/ProjectExportService';
import { ProjectImportService } from '../src/main/services/ProjectImportService';
import { PlotService } from '../src/main/services/PlotService';
import { SearchService } from '../src/main/services/SearchService';
import type { PlotAction, Ref } from '../src/shared/types/plot';

const env = vi.hoisted(() => ({ profile: '' }));
vi.mock('electron', () => ({ app: { getPath: () => env.profile } }));

describe.runIf(Boolean(process.versions.electron))('剧情管理', () => {
  let tmp: string;
  const books = new ProjectService();
  const plots = new PlotService(books);
  const chapters = new ChapterService(books);
  const importer = new ProjectImportService(books);
  const recovery = new RecoveryService(books, importer);
  beforeAll(() => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'plot-tests-'));
    env.profile = path.join(tmp, 'profile');
    writeJson(path.join(env.profile, 'NovelWorkshopData/settings.json'), { projectRoot: path.join(tmp, 'books') });
  });
  afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));

  function sample() {
    const book = books.create({ name: '潮汐档案' });
    const projectId = book.project.id,
      volume = book.volumes[0]!,
      chapterId = volume.chapters![0]!.id;
    const run = (input: PlotAction) => plots.run({ ...input, projectId });
    const read = () => run({ op: 'read' }).plot;
    const line = (category = '主线') =>
      run({
        op: 'line',
        value: {
          id: '',
          revision: 0,
          title: '调查' + category,
          category,
          goal: '查清真相',
          opening: '',
          development: '',
          turn: '',
          climax: '',
          ending: '',
          archived: false
        }
      }).created!;
    const track = (ref: Ref, done = false) =>
      run({
        op: 'beat',
        value: { lineId: ref.id, chapterId, plan: '核对时间', actual: '误差七分钟', revision: 0, done }
      });
    const link = (from: Ref, to: Ref) => run({ op: 'link', edge: { from, to } });
    return {
      projectId,
      chapterId,
      volume,
      run,
      read,
      line,
      track,
      link,
      file: path.join(book.project.projectPath, 'project.db')
    };
  }

  it('keeps lines independent after chapter reorder and protects newer edits', () => {
    const { projectId, volume, chapterId, read, run, line, track } = sample();
    const a = line(),
      b = line('暗线');
    track(a, true);
    track(b);
    const second = chapters.create({ projectId, volumeId: volume.id });
    new VolumeService(books).reorderDirectory({
      projectId,
      volumes: [{ volumeId: volume.id, chapterIds: [second.id, chapterId] }]
    });
    expect(read().choices.find((c) => c.id === chapterId)?.title).toContain('第2章');
    const beat = read().beats.find((r) => r.lineId === a.id)!;
    expect(beat.done).toBe(true);
    expect(read().beats.find((r) => r.lineId === b.id)?.done).toBe(false);
    run({ op: 'beat', value: { ...beat, actual: '已调查' } });
    expect(() => run({ op: 'beat', value: beat })).toThrow('变化');
    expect(new SearchService(books).query({ projectId, query: '已调查', scope: 'line' })[0]?.targetId).toBe(a.id);
  });

  it('preserves the source when a line is removed and restores joins and progress', async () => {
    const { projectId, chapterId, line, track, read, run, link } = sample();
    const a = line();
    track(a);
    const event = new TimelineService(books).create({ projectId, title: '调表' });
    link(a, { kind: 'timeline', id: event.id });
    run({ op: 'remove', id: a.id, revision: 1 });
    expect(read().beats).toEqual([]);
    expect(chapters.get({ projectId, chapterId }).id).toBe(chapterId);
    expect(new TimelineService(books).list(projectId)).toHaveLength(1);
    await recovery.restore({ projectId, ...recovery.list({ projectId }).find((r) => r.kind === 'trash')! });
    expect(read().lines[0]?.id).toBe(a.id);
    expect(read().edges[0]?.to.id).toBe(event.id);
    expect(read().beats[0]?.chapterId).toBe(chapterId);
    chapters.delete({ projectId, chapterId });
    expect(read().beats).toEqual([]);
    await recovery.restore({ projectId, ...recovery.list({ projectId }).find((r) => r.kind === 'trash')! });
    expect(read().beats[0]?.lineId).toBe(a.id);
  });

  it('rejects cyclic event dependencies and cyclic outline moves', () => {
    const { projectId, run, link } = sample();
    const timeline = new TimelineService(books),
      outline = new OutlineService(books);
    const [a, b, c] = ['停钟', '误差', '揭示'].map(
      (title) => ({ kind: 'timeline', id: timeline.create({ projectId, title }).id }) as Ref
    );
    link(b!, a!);
    link(c!, b!);
    expect(() => link(a!, c!)).toThrow('循环');
    run({
      op: 'event',
      value: {
        id: b!.id,
        cause: '错过末班船',
        stage: '进行中',
        place: '码头',
        outcome: '',
        impact: '',
        process: ''
      }
    });
    expect(new SearchService(books).query({ projectId, query: '末班船', scope: 'timeline' })[0]?.targetId).toBe(
      b!.id
    );
    const x = outline.create({ projectId, title: '第一卷' }),
      y = outline.create({ projectId, title: '场景' });
    run({ op: 'move', id: y.id, target: x.id, side: 'inside' });
    expect(() => run({ op: 'move', id: x.id, target: y.id, side: 'inside' })).toThrow('子节点');
    expect(outline.list(projectId).find((n) => n.id === y.id)?.parentId).toBe(x.id);
    run({ op: 'move', id: y.id, target: x.id, side: 'before' });
    expect(outline.list(projectId)[0]?.id).toBe(y.id);
  });

  it('moves events between lanes without losing chapter links, branch anchors or return targets', () => {
    const { projectId, chapterId, run } = sample();
    const timeline = new TimelineService(books);
    const a = timeline.create({ projectId, title: '起点' });
    const b = timeline.create({ projectId, title: '过渡' });
    const end = timeline.create({ projectId, title: '回归' });
    const side = timeline.create({
      projectId,
      title: '旁观',
      laneSide: 'left',
      anchorEventId: a.id,
      laneName: '侧线'
    });
    timeline.update({ projectId, title: b.title, eventId: b.id, linkedChapterIds: [chapterId] });
    timeline.update({ projectId, title: side.title, eventId: side.id, returnEventId: end.id });
    run({ op: 'moveEvent', id: b.id, target: side.id, side: 'before' });
    const moved = timeline.list(projectId).find((e) => e.id === b.id)!;
    expect(moved).toMatchObject({
      laneId: side.laneId,
      laneName: side.laneName,
      anchorEventId: a.id,
      linkedChapterIds: [chapterId]
    });
    expect(timeline.list(projectId).find((e) => e.id === side.id)?.returnEventId).toBe(end.id);
    expect(() => run({ op: 'moveEvent', id: end.id, target: side.id, side: 'before' })).toThrow('回归目标');
  });

  it('converts ideas transactionally, keeps sources and rewrites project IDs in backups', async () => {
    const { projectId, chapterId, run, read, line, link, volume, file } = sample();
    new CreationService(books).save({
      projectId,
      idea: {
        id: 'idea1',
        title: '钟表',
        content: '逆转的分针',
        tags: [],
        state: 'inbox',
        revision: 0,
        starred: false,
        trashed: false
      }
    });
    const idea: Ref = { kind: 'idea', id: 'idea1' };
    expect(new SearchService(books).query({ projectId, query: '分针', scope: 'all' })[0]?.type).toBe('idea');
    const made = run({
      op: 'create',
      from: idea,
      kind: 'outline',
      level: '章节细纲',
      title: '一场雨',
      content: '调查'
    }).created!;
    const chapter = run({
      op: 'create',
      from: made,
      kind: 'chapter',
      title: '停钟',
      volume: volume.id,
      content: '核对'
    }).created!;
    expect(chapters.get({ projectId, chapterId: chapter.id }).contentText).toBe('');
    expect(new OutlineService(books).list(projectId)[0]?.linkedChapterIds).toContain(chapter.id);
    const a = line();
    link(a, made);
    expect(() => link(a, made)).toThrow('已有');
    const db = new Database(file);
    db.exec("CREATE TRIGGER fail_link BEFORE INSERT ON idea_targets BEGIN SELECT RAISE(ABORT,'blocked'); END");
    db.close();
    expect(() => run({ op: 'create', from: idea, kind: 'timeline', title: '回忆', content: '第一幕' })).toThrow(
      'blocked'
    );
    expect(read().choices.filter((c) => c.kind === 'timeline')).toHaveLength(0);
    const archive = await new ProjectExportService(books).exportProject(projectId);
    const copy = await importer.importProject(archive.filePath);
    const graph = plots.run({ projectId: copy.id, op: 'read' }).plot;
    expect(graph.lines[0]?.id).toBe(a.id);
    expect(graph.levels[made.id]).toBe('章节细纲');
    expect(graph.edges).toEqual(read().edges);
    expect(graph.choices.some((c) => c.id === chapterId)).toBe(true);
  });

  it('keeps a partial reveal active and returns it to developing after final recovery is removed', () => {
    const { projectId, chapterId, volume, run, read } = sample();
    const service = new ForeshadowingService(books);
    const foreshadowingId = service.create({ projectId, title: '七分钟' }).id;
    const ref = { projectId, foreshadowingId };
    run({ op: 'plant', clue: foreshadowingId, chapter: chapterId });
    expect(read().planting[foreshadowingId]).toBe(chapterId);
    const clue = service.upsertOccurrence({ ...ref, chapterId, role: 'reveal' });
    expect(clue.status).toBe('developing');
    const id = clue.occurrences[0]!.id;
    run({
      op: 'anchor',
      occurrence: id,
      source: { chapterId, chapterTitle: '第一章', quote: '停钟', position: 1, offset: 0 }
    });
    const next = chapters.create({ projectId, volumeId: volume.id });
    const final = service.upsertOccurrence({ ...ref, chapterId: next.id, role: 'recover' });
    expect(final.status).toBe('recovered');
    const occurrenceId = final.occurrences.find((o) => o.chapterId === next.id)!.id;
    expect(service.deleteOccurrence({ ...ref, occurrenceId }).status).toBe('developing');
    expect(read().anchors[id]?.quote).toBe('停钟');
  });

  it('takes a snapshot once when opening v18 and leaves existing chapters untouched', () => {
    const { projectId, chapterId, read, file } = sample();
    const db = new Database(file);
    db.exec('DELETE FROM schema_migrations WHERE version>=19; DROP TABLE plot_beats; DROP TABLE plot_lines');
    db.close();
    expect(read().lines).toEqual([]);
    expect(chapters.get({ projectId, chapterId }).id).toBe(chapterId);
    expect(recovery.list({ projectId }).filter((r) => r.kind === 'upgrade')).toHaveLength(1);
  });
});
