import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import Database from 'better-sqlite3';
import { writeJson } from '../src/main/app/jsonFile';
import { ProjectService } from '../src/main/services/ProjectService';
import { ChapterService } from '../src/main/services/ChapterService';
import { PlotService } from '../src/main/services/PlotService';
import { StudioService } from '../src/main/services/StudioService';
import { CreationService } from '../src/main/services/CreationService';
import { ProjectExportService } from '../src/main/services/ProjectExportService';
import { ProjectImportService } from '../src/main/services/ProjectImportService';
import { RecoveryService } from '../src/main/services/RecoveryService';
import { VolumeService } from '../src/main/services/VolumeService';
import { SearchService } from '../src/main/services/SearchService';
import { ForeshadowingService } from '../src/main/services/ForeshadowingService';
import { TextReplaceService } from '../src/main/services/TextReplaceService';
import { emptyPlan, type Operation, type Task } from '../src/shared/types/studio';
import { getSchema } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { EditorState } from '@tiptap/pm/state';
import { cleanupChanges, measureEdit } from '../src/renderer/src/features/writing/editing';

const env = vi.hoisted(() => ({ profile: '' }));
vi.mock('electron', () => ({ app: { getPath: () => env.profile } }));
const rich = (text: string) => ({
  type: 'doc',
  content: [{ type: 'paragraph', content: [{ type: 'text', text, marks: [{ type: 'bold' }] }] }]
});
const task: Task = {
  id: '',
  revision: 0,
  state: '待处理',
  title: '修订停钟',
  notes: '核查分针',
  updatedAt: '',
  chapters: [],
  characters: [],
  clues: [],
  ideas: [],
  lines: []
};
const idea = {
  id: 'i',
  revision: 0,
  title: '提纲',
  content: '风起',
  starred: false,
  trashed: false,
  tags: ['钟表'],
  state: 'inbox' as const
};
describe.runIf(Boolean(process.versions.electron))('工作台升级', () => {
  let tmp: string;
  const books = new ProjectService(),
    chapters = new ChapterService(books),
    studio = new StudioService(books),
    creation = new CreationService(books);
  const importer = new ProjectImportService(books),
    recovery = new RecoveryService(books, importer);
  beforeAll(() => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nw-studio-'));
    env.profile = path.join(tmp, 'profile');
    writeJson(path.join(env.profile, 'NovelWorkshopData/settings.json'), { projectRoot: path.join(tmp, 'books') });
  });
  afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));
  function sample() {
    const { project, volumes } = books.create({ name: '钟楼' });
    const projectId = project.id,
      first = volumes[0]!.chapters![0]!.id,
      volumeId = volumes[0]!.id;
    const second = chapters.create({ projectId, volumeId, title: '后篇' }).id;
    const run = (action: Operation) => studio.run({ ...action, projectId });
    const write = (chapterId: string, text: string) =>
      chapters.updateContent({ projectId, chapterId, contentJson: rich(text) });
    write(first, '风起');
    write(second, '雨落');
    const input = { projectId, first, second, keep: second, title: '风雨' };
    const db = () => new Database(path.join(project.projectPath, 'project.db'));
    return { projectId, first, second, volumeId, input, run, db, write };
  }
  it('merges both chapters in order with progress, anchors, notes, tasks and reference transfers', async () => {
    const { projectId, first, second, input, run, db } = sample();
    const plot = new PlotService(books);
    const line = plot.run({
      projectId,
      op: 'line',
      value: {
        id: '',
        revision: 0,
        title: '追踪',
        category: '主线',
        archived: false,
        opening: '',
        turn: '',
        climax: '',
        ending: '',
        goal: '',
        development: ''
      }
    }).created!;
    for (const chapterId of [first, second])
      plot.run({
        op: 'beat',
        projectId,
        value: {
          chapterId,
          lineId: line.id,
          plan: chapterId,
          actual: '调查',
          done: chapterId === first,
          revision: 0
        }
      });
    const anchor = { chapterId: first, chapterTitle: '第1章', position: 1, quote: '风起', offset: 0 };
    creation.save({ projectId, idea: { ...idea, source: anchor } });
    run({ op: 'task', value: { ...task, chapters: [first, second], ideas: ['i'] } });
    run({
      op: 'plan',
      chapter: first,
      value: { ...emptyPlan, marks: [{ id: 'mark', kind: '批注', text: '检查', anchor, context: '风起' }] }
    });
    const conn = db();
    for (const id of [first, second])
      conn.prepare('INSERT INTO chapter_notes VALUES (?,?,?,?,?)').run(id, projectId, '来自' + id, 'now', 'now');
    conn.close();
    const review = studio.merge(input);
    expect(review.blocked).toBe(false);
    expect(books.open(projectId).project.chapterCount).toBe(2);
    studio.merge({ ...input, revision: review.revision });
    const chapter = chapters.get({ projectId, chapterId: second });
    expect(chapter.contentText).toBe('风起\n雨落');
    expect(chapter.wordCount).toBe(4);
    expect(JSON.stringify(chapter.contentJson).match(/bold/g)).toHaveLength(2);
    const status = run({ op: 'read' });
    expect(status.plans[second]?.marks[0]?.anchor.chapterId).toBe(second);
    expect(status.tasks[0]?.chapters).toEqual([second]);
    expect(creation.list({ projectId })[0]?.source?.chapterId).toBe(second);
    expect(plot.run({ op: 'read', projectId }).plot.beats[0]).toMatchObject({
      done: false,
      chapterId: second,
      plan: expect.stringContaining(first)
    });
    const result = db();
    expect(result.prepare('SELECT content FROM chapter_notes').pluck().get()).toContain('来自' + first);
    expect(result.pragma('foreign_key_check')).toEqual([]);
    result.close();
    const backup = await new ProjectExportService(books).exportProject(projectId);
    const copy = await importer.importProject(backup.filePath);
    expect(studio.run({ projectId: copy.id, op: 'read' })).toEqual(status);
  });
  it('blocks obsolete previews, conflicting appearances and rolls back a late database error', () => {
    const { projectId, first, second, input, db, write } = sample();
    const revision = studio.merge(input).revision;
    write(second, '月明');
    expect(() => studio.merge({ ...input, revision })).toThrow('预览');
    const conn = db();
    conn.exec("CREATE TRIGGER stop_merge BEFORE DELETE ON chapters BEGIN SELECT RAISE(ABORT,'stopped'); END");
    conn.close();
    expect(() => studio.merge({ ...input, revision: studio.merge(input).revision })).toThrow('stopped');
    expect(chapters.get({ projectId, chapterId: second }).contentText).toBe('月明');
    expect(books.open(projectId).project.chapterCount).toBe(2);
    const f = new ForeshadowingService(books);
    const foreshadowingId = f.create({ projectId, title: '谜' }).id;
    for (const chapterId of [first, second])
      f.upsertOccurrence({ projectId, chapterId, foreshadowingId, role: 'hint' });
    expect(studio.merge(input).blocked).toBe(true);
  });
  it('moves batches in original order and restores a plan with the recycled chapter', async () => {
    const { projectId, first, second, run } = sample();
    const volume = new VolumeService(books).create({ projectId, title: '第二卷' });
    const batch = {
      op: 'batch' as const,
      ids: [second, first],
      order: [first, second],
      phase: '定稿' as const,
      volume: volume.id
    };
    expect(() => run({ ...batch, volume: 'missing' })).toThrow('目标卷');
    expect(run({ op: 'read' }).plans).toEqual({});
    run(batch);
    expect(books.open(projectId).volumes[1]?.chapters?.map((c) => c.id)).toEqual([first, second]);
    chapters.delete({ projectId, chapterId: first });
    expect(run({ op: 'read' }).plans[first]).toBeUndefined();
    const entry = recovery.list({ projectId }).find((r) => r.kind === 'trash')!;
    await recovery.restore({ projectId, ...entry });
    expect(run({ op: 'read' }).plans[first]?.phase).toBe('定稿');
  });
  it('finds tasks, preserves completed evidence and rejects stale writes', () => {
    const { projectId, run } = sample();
    const result = run({ op: 'task', value: task }).tasks[0]!;
    run({ op: 'task', value: { ...result, state: '完成' } });
    expect(() => run({ op: 'task', value: result })).toThrow('变化');
    expect(new SearchService(books).query({ projectId, scope: 'task', query: '分针' })[0]?.targetId).toBe(
      result.id
    );
  });
  it('restores only selected inbox entries, blocks stale conflicts and avoids duplicate records', () => {
    const projectId = null;
    const original = creation.save({ projectId, idea });
    const other = creation.save({ projectId, idea: { ...idea, id: 'ii' } });
    const file = creation.backup();
    const preview = creation.preview(file);
    const changed = creation.save({ projectId, idea: { ...original, content: '已修改' } });
    expect(() => creation.restore({ token: preview.token, ids: ['i'] })).toThrow('变化');
    expect(() => creation.organize({ projectId, items: [{ ...changed, tags: ['改'] }, original] })).toThrow(
      '其他位置'
    );
    expect(creation.list({ projectId })).toContainEqual(changed);
    creation.restore({ token: creation.preview(file).token, ids: ['i'] });
    creation.restore({ token: creation.preview(file).token, ids: ['i'] });
    expect(creation.list({ projectId })).toHaveLength(2);
    expect(creation.list({ projectId })).toContainEqual(other);
    expect(creation.list({ projectId }).find((i) => i.id === 'i')?.content).toBe('风起');
  });
  it('tracks actual changes and batch replacements without inventing legacy details', () => {
    const { projectId, first } = sample();
    expect(studio.periods(projectId)[0]?.activity).toBeNull();
    chapters.updateContent({
      projectId,
      chapterId: first,
      contentJson: rich('风起灯明'),
      activity: { added: 2, removed: 0, ms: 2000, pasted: 2, replaced: 0 }
    });
    const service = new TextReplaceService(books);
    const data = { projectId, query: '灯明', replacement: '夜' };
    service.apply({ ...data, chapters: service.preview(data).chapters });
    expect(studio.periods(projectId)[0]?.activity).toEqual({
      added: 3,
      removed: 2,
      ms: 2000,
      pasted: 2,
      replaced: 1
    });
  });
  it('upgrades a v19 book once and keeps existing writing', () => {
    const { projectId, first, db, run } = sample();
    const conn = db();
    conn.exec(
      'DROP TABLE writing_tasks;DROP TABLE chapter_plans;DROP TABLE writing_activity;ALTER TABLE ideas DROP COLUMN details;DELETE FROM schema_migrations WHERE version>=20'
    );
    conn.close();
    expect(run({ op: 'read' })).toEqual({ plans: {}, tasks: [] });
    expect(chapters.get({ projectId, chapterId: first }).contentText).toBe('风起');
    expect(recovery.list({ projectId }).filter((r) => r.kind === 'upgrade')).toHaveLength(1);
  });
  it('limits punctuation to the selected range and pauses after 60 seconds', () => {
    const schema = getSchema([StarterKit]);
    const doc = schema.nodeFromJSON(rich('风起, 3.14 灯明!'));
    expect(cleanupChanges(doc, 1, 4).map((c) => c.text)).toEqual(['，']);
    const tr = EditorState.create({ doc }).tr.insertText('灯', 1, 1);
    expect(measureEdit(tr, 1, 61000)).toMatchObject({ added: 1, ms: 0 });
    expect(measureEdit(tr, 100, 450)).toMatchObject({ added: 1, ms: 350 });
  });
});
