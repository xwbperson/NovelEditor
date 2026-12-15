import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import { ProjectService } from '../src/main/services/ProjectService';
import { ProjectExportService } from '../src/main/services/ProjectExportService';
import { ProjectImportService } from '../src/main/services/ProjectImportService';
import { AutoBackupService } from '../src/main/services/AutoBackupService';
import { ChapterService } from '../src/main/services/ChapterService';
import { TextReplaceService } from '../src/main/services/TextReplaceService';
import { RecoveryService } from '../src/main/services/RecoveryService';
import { BookProfileService } from '../src/main/services/BookProfileService';
import { writeJson } from '../src/main/app/jsonFile';

const env = vi.hoisted(() => ({ profile: '' }));
vi.mock('electron', () => ({ app: { getPath: () => env.profile } }));
const doc = (text: string) => ({ type: 'doc', content: [{ type: 'paragraph',
  content: [{ type: 'text', text, marks: [{ type: 'bold' }] }] }] });

describe.runIf(Boolean(process.versions.electron))('book recovery', () => {
  let tmp: string;
  const projects = new ProjectService();
  const importer = new ProjectImportService(projects);
  const exporter = new ProjectExportService(projects);
  const service = new RecoveryService(projects, importer);
  const chapters = new ChapterService(projects);
  beforeAll(() => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'book-recovery-'));
    env.profile = path.join(tmp, 'profile');
    writeJson(path.join(env.profile, 'NovelWorkshopData/settings.json'), {
      projectRoot: path.join(tmp, 'workspace'), autoBackupEnabled: true
    });
  });
  afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));

  function create() {
    const book = projects.create({ name: '同名作品' });
    const ref = { projectId: book.project.id, chapterId: book.volumes[0]!.chapters![0]!.id };
    const save = (text: string, draftId?: string) => chapters.updateContent({ ...ref, contentJson: doc(text), draftId });
    save('初稿');
    return { ref, save, file: path.join(book.project.projectPath, 'project.db') };
  }

  it('isolates crash drafts, protects new input on old save, and saves a draft as a separate chapter', async () => {
    const { ref, save } = create();
    const next = create();
    const draft = { ...ref, draftId: 'session', baseUpdatedAt: chapters.get(ref).updatedAt };
    service.draft({ ...draft, contentJson: doc('最新稿') });
    save('上一稿', draft.draftId);
    expect(projects.getProjectSummary(ref.projectId).draftCount).toBe(1);
    expect(service.list(next.ref)).toHaveLength(0);
    const item = { ...ref, kind: 'draft' as const, id: draft.draftId };
    expect(service.preview(item)).toMatchObject({ text: '最新稿', current: '上一稿', conflict: true });
    const restored = await service.restore({ ...item, revision: service.preview(item).revision, asCopy: true });
    expect(chapters.get(ref).contentText).toBe('上一稿');
    expect(chapters.get({ ...ref, chapterId: restored.chapterId! }).contentJson).toEqual(doc('最新稿'));
    expect(projects.getProjectSummary(ref.projectId).draftCount).toBe(0);
  });

  it('deduplicates edits, rejects stale previews, restores rich text and allows undoing restoration', async () => {
    const { ref, save } = create();
    save('修订稿');
    save('修订稿');
    const list = service.list(ref);
    expect(list).toHaveLength(1);
    const item = { projectId: ref.projectId, ...list[0]! };
    const stale = service.preview(item);
    save('最终稿');
    await expect(service.restore({ ...item, revision: stale.revision })).rejects.toThrow(/预览/);
    await service.restore({ ...item, revision: service.preview(item).revision });
    expect(chapters.get(ref).contentJson).toEqual(doc('初稿'));
    const previous = { projectId: ref.projectId, ...service.list(ref).find(e => e.reason === '恢复前')! };
    await service.restore({ ...previous, revision: service.preview(previous).revision });
    expect(chapters.get(ref).contentJson).toEqual(doc('最终稿'));
  });

  it('includes history and deleted chapters in backups and rewrites restored ownership', async () => {
    const { ref, save } = create();
    save('修订稿');
    chapters.delete(ref);
    await new AutoBackupService(exporter).run(ref.projectId, 'close');
    const backup = service.list({projectId: ref.projectId}).find(item => item.kind === 'backup')!;
    const result = await service.restore({projectId: ref.projectId, ...backup});
    const projectId = result.copy!.id;
    expect(projectId).not.toBe(ref.projectId);
    const trash = service.list({projectId}).find(item => item.kind === 'trash')!;
    await service.restore({ projectId, ...trash });
    expect(chapters.get({ ...ref, projectId }).contentText).toBe('修订稿');
    expect(service.list({ projectId })[0]?.reason).toBe('正文修改前');
    expect(projects.open(ref.projectId).project.chapterCount).toBe(0);
  });

  it('makes a valid snapshot before upgrading and publishes it as another book', async () => {
    const { ref, file } = create();
    const db = new Database(file);
    db.exec('DROP TABLE chapter_drafts; DROP TABLE chapter_versions; DROP TABLE recycle_entries; DROP TABLE ideas; DROP TABLE writing_goals; DELETE FROM schema_migrations WHERE version>=17');
    db.close();
    projects.open(ref.projectId);
    projects.open(ref.projectId);
    const points = service.list({ projectId: ref.projectId }).filter(item => item.kind === 'upgrade');
    expect(points).toHaveLength(1);
    const restored = await service.restore({ projectId: ref.projectId, ...points[0]! });
    expect(chapters.get({ ...ref, projectId: restored.copy!.id }).contentText).toBe('初稿');
    expect(service.check(ref.projectId).filter(c => !c.ok).map(c => c.label)).toEqual(['自动备份']);
  });

  it('checkpoints a whole-book replacement and keeps original formatting', () => {
    const { ref } = create();
    const serviceReplace = new TextReplaceService(projects);
    const input = { projectId: ref.projectId, query: '初稿', replacement: '新版' };
    const preview = serviceReplace.preview(input);
    serviceReplace.apply({ ...input, chapters: preview.chapters });
    expect(service.list(ref)[0]?.reason).toBe('全书替换前');
  });

  it('restores a world category and entries as one operation', async () => {
    const { ref: {projectId} } = create();
    const profile = new BookProfileService(projects);
    const category = profile.createCategory({ projectId, name: '自定义分类' });
    const entry = profile.createEntry({ projectId, categoryId: category.id, title: '雾港' });
    profile.deleteCategory({ projectId, categoryId: category.id });
    await service.restore({ projectId, ...service.list({ projectId })[0]! });
    expect(profile.get(projectId).categories.find(c => c.id === category.id)?.entries[0]?.id).toEqual(entry.id);
  });

  it('can find and restore automatic backups when the source database becomes unreadable', async () => {
    const { ref, file } = create();
    await new AutoBackupService(exporter).run(ref.projectId, 'close');
    fs.writeFileSync(file, 'damaged test database');
    expect(projects.list().find(book => book.id === ref.projectId)?.storageError).toBeTruthy();
    const item = service.list({projectId: ref.projectId, filesOnly: true})[0]!;
    const result = await service.restore({projectId: ref.projectId, ...item});
    expect(chapters.get({...ref, projectId: result.copy!.id}).contentText).toBe('初稿');
    expect(fs.readFileSync(file, 'utf8')).toBe('damaged test database');
  });

  it('stops migration when the protective snapshot cannot be created', () => {
    const { file, ref } = create();
    const original = new Database(file);
    original.exec('DROP TABLE ideas; DROP TABLE writing_goals; DELETE FROM schema_migrations WHERE version>=17; DROP TABLE chapter_versions');
    original.close();
    fs.writeFileSync(path.join(path.dirname(file), '升级恢复点'), 'not a folder');
    expect(() => projects.open(ref.projectId)).toThrow();
    const after = new Database(file, {readonly:true});
    try {
      expect(after.prepare('SELECT MAX(version) FROM schema_migrations').pluck().get()).toBe(16);
      expect(after.prepare('SELECT content_text FROM chapters').pluck().get()).toBe('初稿');
    } finally { after.close(); }
  });

  it('filters manual ZIPs by project ID and restores the correct one independently', async () => {
    const first = create();
    const second = create();
    const projectId = first.ref.projectId;
    await exporter.exportProject(second.ref.projectId);
    const archive = await exporter.exportProject(projectId);
    const files = await service.files(projectId);
    expect(files).toHaveLength(1);
    expect(files[0]).toMatchObject({ kind: 'manual', title: archive.fileName });
    first.save('新版');
    const copy = (await service.restore({ projectId, ...files[0]! })).copy!;
    expect(chapters.get({ ...first.ref, projectId: copy.id }).contentText).toBe('初稿');
    expect(chapters.get(first.ref).contentText).toBe('新版');
  });
});
