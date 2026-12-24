import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import Database from 'better-sqlite3';
import { writeJson } from '../src/main/app/jsonFile';
import { ProjectService } from '../src/main/services/ProjectService';
import { ChapterService } from '../src/main/services/ChapterService';
import { CreationService } from '../src/main/services/CreationService';
import { ProjectImportService } from '../src/main/services/ProjectImportService';
import { RecoveryService } from '../src/main/services/RecoveryService';
import { SearchService } from '../src/main/services/SearchService';
import { TextReplaceService } from '../src/main/services/TextReplaceService';

const env = vi.hoisted(() => ({ profile: '' }));
vi.mock('electron', () => ({ app: { getPath: () => env.profile } }));
const rich = (text: string) => ({
  type: 'doc',
  content: [{ type: 'paragraph', content: [{ type: 'text', text, marks: [{ type: 'bold' }] }] }]
});

import { readAppSettings } from '../src/main/app/paths';
import { RevisionService } from '../src/main/services/RevisionService';
import { backupWorkspace, inspectArchive } from '../src/main/services/workspaceArchive';
import { formDrafts } from '../src/main/services/formDrafts';
import { compareParagraphs } from '../src/renderer/src/features/recovery/paragraphs';
import { validate } from '../src/main/ipc/validate';
import { buildContracts } from '../src/main/ipc/buildContracts';
import { randomUUID } from 'node:crypto';
import { Workspace } from '../src/main/app/workspace';

describe('编辑保护', () => {
  it('aligns insertions, blank lines and changed paragraphs', () => {
    expect(compareParagraphs('甲\n乙\n\n丙', '甲\n前\n乙\n\n末')).toEqual([
      { left: '甲', right: '甲', same: true },
      { right: '前', same: false },
      { left: '乙', right: '乙', same: true },
      { left: '', right: '', same: true },
      { left: '丙', right: '末', same: false }
    ]);
  });
  it('checks channel inputs before dispatch and rejects invalid combinations', () => {
    const rules = buildContracts();
    expect(Object.keys(rules).length).toBeGreaterThan(90);
    expect(() =>
      validate('chapter:updateContent', { projectId: 'p', chapterId: 'c', contentJson: rich('甲') }, rules)
    ).not.toThrow();
    for (const [channel, value] of Object.entries({
      'protection:undo': { ids: [42], batch: 'b', projectId: 'p' },
      'project:open': '../bad',
      'studio:run': { projectId: 'id', op: 'batch', order: [1] },
      'app:updateSettings': { autoBackupRoot: 'C:/test' },
      'chapter:get': null,
      'recovery:restore': { kind: 'other', projectId: 'x', id: '1' }
    }))
      expect(() => validate(channel, value, rules)).toThrow();
  }, 15000);
});
describe.runIf(Boolean(process.versions.electron))('恢复与清理', () => {
  const revisions = new RevisionService(new ProjectService());
  let tmp: string;
  const books = new ProjectService(),
    chapters = new ChapterService(books),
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

    const write = (chapterId: string, text: string) =>
      chapters.updateContent({ projectId, chapterId, contentJson: rich(text) });
    write(first, '风起海面');
    write(second, '风起林间');

    const db = () => new Database(path.join(project.projectPath, 'project.db'));
    return { projectId, first, second, volumeId, project, db, write };
  }

  function batch() {
    const sampleData = sample();
    const { projectId } = sampleData;
    const svc = new TextReplaceService(books);
    const input = { projectId, query: '风起', replacement: '朝阳' };
    svc.apply({ ...input, chapters: svc.preview(input).chapters });
    return { ...sampleData, batch: revisions.batches(projectId)[0]!.id };
  }
  it('migrates a v20 manuscript once and indexes existing chapters', () => {
    const { projectId, first, db } = sample();
    const before = db();
    before.exec(
      'DROP TRIGGER content_revision; DROP TRIGGER manuscript_add; DROP TRIGGER manuscript_remove; DROP TRIGGER manuscript_update; DROP TABLE manuscript_index; DROP TABLE replace_history; DROP TABLE chapter_revisions; DROP TABLE pinned_versions; DELETE FROM schema_migrations WHERE version=21'
    );
    before.close();
    const matches = new SearchService(books).query({ projectId, query: '风起海', scope: 'chapter' });
    expect(matches.map((m) => m.targetId)).toContain(first);
    expect(chapters.get({ projectId, chapterId: first }).contentJson).toEqual(rich('风起海面'));
    expect(recovery.list({ projectId }).filter((i) => i.kind === 'upgrade')).toHaveLength(1);
  });
  it('rolls back stale undo and skips later edits even when the text has reverted', () => {
    const { projectId, first, second, write, batch: id } = batch();
    const ref = { projectId, batch: id };
    write(second, '夜色');
    write(second, '朝阳林间');
    expect(revisions.entries(ref).map((e) => e.status)).toEqual(['可撤销', '后续有修改']);
    expect(revisions.compare({ ...ref, chapter: second })).toEqual({
      original: '风起林间',
      applied: '朝阳林间',
      current: '朝阳林间'
    });
    expect(() => revisions.undo({ ...ref, ids: [first, second] })).toThrow();
    expect(chapters.get({ projectId, chapterId: first }).contentText).toBe('朝阳海面');
    expect(revisions.undo({ ...ref, ids: [first] })).toBe(1);
    expect(chapters.get({ projectId, chapterId: first }).contentJson).toEqual(rich('风起海面'));
    expect(chapters.get({ projectId, chapterId: second }).contentText).toBe('朝阳林间');
    expect(() => revisions.undo({ ...ref, ids: [first] })).toThrow();
  });
  it('rolls back the whole undo on a late write failure', () => {
    const { projectId, first, second, db, batch: id } = batch();
    const conn = db();
    conn.exec(
      "CREATE TRIGGER reject_second BEFORE UPDATE OF content_json ON chapters WHEN OLD.title='后篇' BEGIN SELECT RAISE(ABORT,'test'); END"
    );
    conn.close();
    expect(() => revisions.undo({ projectId, batch: id, ids: [first, second] })).toThrow();
    expect(revisions.batches(projectId)[0]?.remaining).toBe(2);
    expect(chapters.get({ projectId, chapterId: first }).contentText).toBe('朝阳海面');
  });
  it('protects pins across rotation, cleanup, chapter deletion and restoration', async () => {
    const { projectId, first, write } = sample();
    const pin = revisions.pin({ projectId, chapter: first, pin: true });
    for (let i = 0; i < 54; i++) write(first, '文字' + i);
    const original = revisions.space(projectId);
    expect(original.pinned).toBe(1);
    expect(original.candidates).toHaveLength(45);
    const firstItem = original.candidates[0]!.id;
    revisions.pin({ projectId, version: firstItem.slice(2), pin: true });
    expect(() => revisions.clean({ projectId, token: original.token, ids: [firstItem] })).toThrow();
    const next = revisions.space(projectId);
    expect(revisions.clean({ projectId, token: next.token, ids: next.candidates.map((c) => c.id) })).toBe(44);
    chapters.delete({ projectId, chapterId: first });
    const item = recovery.list({ projectId }).find((r) => r.kind === 'trash')!;
    expect(() => recovery.discard({ projectId, id: item.id, kind: 'trash' })).toThrow();
    await recovery.restore({ projectId, id: item.id, kind: 'trash' });
    expect(recovery.list({ projectId }).find((r) => r.id === pin)?.pinned).toBe(true);
  }, 15000);
  it('keeps search synchronized across edits, removal and undo', () => {
    const { projectId, first, batch: id } = batch();
    const search = (query: string) =>
      new SearchService(books).query({ projectId, scope: 'chapter', query }).map((r) => r.targetId);
    expect(search('朝阳海面')).toContain(first);
    revisions.undo({ projectId, batch: id, ids: [first] });
    expect(search('朝阳海面')).toHaveLength(0);
    expect(search('风起海')).toContain(first);
    chapters.delete({ projectId, chapterId: first });
    expect(search('风起海')).toHaveLength(0);
  });
  it('retains independent draft copies and rejects out-of-scope paths', () => {
    const id = randomUUID();
    const draft = { id, projectId: null, kind: '灵感', target: '', data: { content: '江面' }, time: '' };
    formDrafts.save(draft);
    const copy = formDrafts.copy(id);
    formDrafts.save({ ...draft, data: { content: '新内容' } });
    expect(formDrafts.list()[0]!.data.content).toBe('新内容');
    expect(() => formDrafts.discard('../settings')).toThrow();
    formDrafts.discard(id);
    expect(JSON.parse(fs.readFileSync(copy, 'utf8')).data.content).toBe('江面');
  });
  it('preserves legacy attachments and accepts older manifests without weakening file checks', () => {
    const settings = readAppSettings();
    const source = path.join(settings.dataRoot, 'global-tools.db');
    fs.writeFileSync(source, 'legacy content');
    const backup = path.join(tmp, 'legacy-backup');
    const target = path.join(tmp, 'legacy-restored');
    fs.mkdirSync(backup);
    fs.mkdirSync(target);
    const report = backupWorkspace(settings, backup);
    expect(report).not.toHaveProperty('library');
    expect(inspectArchive(backup, settings.workspaceRoot).files).toBe(report.files);
    const manifest = path.join(backup, '工作区清单.json');
    const meta = JSON.parse(fs.readFileSync(manifest, 'utf8'));
    meta.report.library = true;
    fs.writeFileSync(manifest, JSON.stringify(meta));
    inspectArchive(backup, settings.workspaceRoot, target);
    expect(fs.readFileSync(path.join(target, '应用数据', 'global-tools.db'), 'utf8')).toBe('legacy content');
    fs.appendFileSync(path.join(backup, '工作区副本', '应用数据', 'global-tools.db'), 'changed');
    expect(() => inspectArchive(backup, settings.workspaceRoot)).toThrow(/摘要/);
  });

  it('restores verified copies without changing the active workspace and detects tampering', () => {
    const { project, projectId } = sample();
    const settings = readAppSettings();
    creation.save({
      projectId: null,
      idea: {
        id: 's',
        revision: 0,
        title: '',
        content: '收件箱',
        tags: [],
        state: 'inbox',
        starred: false,
        trashed: false
      }
    });
    const media = path.join(project.projectPath, 'media');
    fs.mkdirSync(media, { recursive: true });
    fs.writeFileSync(path.join(media, 'example.txt'), '附件');
    const backup = path.join(tmp, 'backup'),
      dest = path.join(tmp, 'restore');
    fs.mkdirSync(backup);
    fs.mkdirSync(dest);
    const outside = path.join(tmp, 'external');
    const report = backupWorkspace({ ...settings, autoBackupRoot: outside }, backup);
    expect(report.external).toContain(outside);
    expect(report.media).toBe(1);
    expect(report.inbox).toBe(1);
    expect(inspectArchive(backup, settings.workspaceRoot, dest).books).toEqual(report.books);
    expect(readAppSettings().workspaceRoot).toBe(settings.workspaceRoot);
    const restored = new Workspace(path.join(tmp, 'other')).change(dest, 'open');
    expect(restored.autoBackupRoot).toBe(path.join(dest, '自动备份'));
    expect(() => inspectArchive(backup, settings.workspaceRoot, dest)).toThrow();
    fs.appendFileSync(path.join(backup, '工作区副本', '作品', projectId, 'media', 'example.txt'), 'tamper');
    const empty = path.join(tmp, 'empty');
    fs.mkdirSync(empty);
    expect(() => inspectArchive(backup, settings.workspaceRoot, empty)).toThrow(/摘要/);
    expect(fs.readdirSync(empty)).toHaveLength(0);
  }, 20000);
});
