import { Open } from 'unzipper';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import { getSchema } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { findSource } from '../src/renderer/src/features/creation/ideaSource';
import { CreationService, readProgress } from '../src/main/services/CreationService';
import { ProjectService } from '../src/main/services/ProjectService';
import { ChapterService } from '../src/main/services/ChapterService';
import { ProjectExportService } from '../src/main/services/ProjectExportService';
import { ProjectImportService } from '../src/main/services/ProjectImportService';
import { RecoveryService } from '../src/main/services/RecoveryService';
import { recordWritingDailyStats } from '../src/main/services/WritingStatsService';
import { getWorkspace } from '../src/main/app/paths';
import { writeJson } from '../src/main/app/jsonFile';
import type { IdeaInput } from '../src/shared/types/creation';

const env = vi.hoisted(() => ({ profile: '' }));
vi.mock('electron', () => ({ app: { getPath: () => env.profile } }));

const draft = (id: string): IdeaInput => ({
  id, title: '潮汐', content: '钟声响了七次', tags: ['伏笔', '伏笔'], state: 'inbox',
  starred: false, trashed: false, revision: 0
});
const source = { chapterId: 'chapter', chapterTitle: '第1章', position: 3, quote: '旧港的钟', offset: 2 };

describe.runIf(Boolean(process.versions.electron))('创作管理', () => {
  const projects = new ProjectService();
  const service = new CreationService(projects);
  const importer = new ProjectImportService(projects);
  const recovery = new RecoveryService(projects, importer);
  let tmp: string;
  beforeAll(() => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nw-creation-'));
    env.profile = path.join(tmp, 'profile');
    writeJson(path.join(env.profile, 'NovelWorkshopData/settings.json'), { projectRoot: path.join(tmp, 'workspace') });
  });
  afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));

  it('isolates the inbox from same-name books and keeps independent copies', () => {
    const a = projects.create({ name: '雾' }).project.id;
    const b = projects.create({ name: '雾' }).project.id;
    const item = service.save({ projectId: null, idea: draft('one') });
    expect(item.tags).toEqual(['伏笔']);
    const copy = service.copy({ ...item, projectId: a });
    expect(() => service.copy({ ...item, projectId: a })).toThrow('已复制');
    service.save({ projectId: a, idea: { ...copy, state: 'used', content: '改稿' } });
    expect(service.list({ projectId: b })).toEqual([]);
    expect(service.list({ projectId: null })).toEqual([item]);
    expect(service.list({ projectId: a })[0]).toMatchObject({ content: '改稿', state: 'used' });
    expect(() => service.save({ projectId: a, idea: copy })).toThrow('已在其他位置修改');
  });

  it('keeps the source excerpt after chapter deletion and restores both independently', async () => {
    const book = projects.create({ name: '雾' });
    const projectId = book.project.id;
    const chapterId = book.volumes[0]!.chapters![0]!.id;
    expect(() => service.save({ projectId, idea: { ...draft('idea'), source } })).toThrow('来源章节');
    const item = service.save({ projectId, idea: { ...draft('idea'), source: { ...source, chapterId } } });
    new ChapterService(projects).delete({ projectId, chapterId });
    const trashed = service.save({ projectId, idea: { ...item, trashed: true } });
    const restored = service.save({ projectId, idea: { ...trashed, trashed: false } });
    expect(restored.source).toEqual(item.source);
    const entry = recovery.list({ projectId }).find(row => row.kind === 'trash')!;
    await recovery.restore({ projectId, ...entry });
    expect(new ChapterService(projects).get({ projectId, chapterId }).id).toBe(restored.source?.chapterId);
  });

  it('upgrades v17 exactly once and preserves ideas and goals in independent archive imports', async () => {
    const book = projects.create({ name: '港' }).project;
    const db = new Database(path.join(book.projectPath, 'project.db'));
    db.exec('DROP TABLE ideas; DROP TABLE writing_goals; DELETE FROM schema_migrations WHERE version>=18');
    db.close();
    const projectId = book.id;
    const item = service.save({ projectId, idea: draft('saved') });
    const hidden = service.save({ projectId, idea: { ...draft('hidden'), trashed: true, content: '回收中的灵感' } });
    service.goals({ projectId, daily: 500, total: 20000 });
    expect(recovery.list({ projectId }).filter(row => row.kind === 'upgrade')).toHaveLength(1);
    const archive = await new ProjectExportService(projects).exportProject(projectId);
    const zip = await Open.file(archive.filePath);
    const json = await zip.files.find(entry => entry.path === '数据/全部数据.json')!.buffer();
    expect(json.toString()).not.toContain('回收中的灵感');
    const copy = await importer.importProject(archive.filePath);
    expect(service.list({ projectId: copy.id })).toEqual(expect.arrayContaining([item, hidden]));
    expect(service.progress(copy.id).goals).toEqual({ daily: 500, total: 20000 });
    expect(service.progress(copy.id).days.at(-1)?.saves).toBe(0);
  });

  it('fills missing dates, counts local consecutive save days and preserves negative net growth', () => {
    const book = projects.create({ name: '晚潮' }).project;
    const db = new Database(path.join(book.projectPath, 'project.db'));
    try {
      const save = (day: number, delta: number) =>
        recordWritingDailyStats(db, book.id, delta, new Date(2026, 2, day, 12).toISOString());
      save(1, 20); save(2, 10); save(2, -15);
      const stats = readProgress(db, book.id, new Date(2026, 2, 3));
      expect(stats.days).toHaveLength(30);
      expect(stats.streak).toBe(2);
      expect(stats.days.slice(-2)).toEqual([
        { date: '2026-03-02', delta: -5, saves: 2 }, { date: '2026-03-03', delta: 0, saves: 0 }
      ]);
      expect(readProgress(db, book.id, new Date(2026, 2, 4)).streak).toBe(0);
      expect(() => service.goals({ projectId: book.id, daily: -1, total: 1 })).toThrow('目标');
    } finally { db.close(); }
  });

  it('finds a shifted source across marks and clamps the fallback when the excerpt disappears', () => {
    const schema = getSchema([StarterKit]);
    const doc = schema.nodeFromJSON({ type: 'doc', content: [{ type: 'paragraph', content: [
      { type: 'text', text: '那天，旧' }, { type: 'text', text: '港', marks: [{ type: 'bold' }] },
      { type: 'text', text: '的钟' }
    ] }] });
    const repeated = schema.node('doc',{},[schema.node('paragraph',{},schema.text('山风山'))]);
    expect(findSource(repeated,{...source,quote:'山',position:2,offset:0})).toEqual({position:2,exact:false});
    expect(findSource(repeated,{...source,quote:'山',position:3,offset:0})).toEqual({position:3,exact:true});
    expect(findSource(doc, source)).toEqual({ position: 6, exact: true });
    expect(findSource(doc, { ...source, quote: '已改写', position: 500 }))
      .toEqual({ position: doc.content.size, exact: false });
  });

  it('copies the inbox with its workspace and starts empty in a new workspace', () => {
    const workspace = getWorkspace();
    const original = workspace.settings().workspaceRoot;
    const input = { projectId: null };
    const item = service.save({ ...input, idea: draft('global') });
    try {
      workspace.change(path.join(tmp, 'copy'), 'copy');
      expect(service.list(input)).toContainEqual(item);
      workspace.change(path.join(tmp, 'empty'), 'new');
      expect(service.list(input)).toEqual([]);
    } finally { workspace.change(original, 'open'); }
  });
});
