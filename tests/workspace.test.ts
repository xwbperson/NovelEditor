import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { activateProjectDatabase, releaseProjectDatabase, withProjectDatabase, projectRevision } from '../src/main/db/connection';
import { Workspace } from '../src/main/app/workspace';
import { writeJson, readJson } from '../src/main/app/jsonFile';
import { migrateProjectDb, PROJECT_SCHEMA_VERSION } from '../src/main/db/migrate';
import { ProjectService } from '../src/main/services/ProjectService';
import { ChapterService } from '../src/main/services/ChapterService';
import { VolumeService } from '../src/main/services/VolumeService';
import { ProjectExportService } from '../src/main/services/ProjectExportService';
import { AutoBackupService } from '../src/main/services/AutoBackupService';
import { getWorkspace } from '../src/main/app/paths';

const environment = vi.hoisted(() => ({ dir: '' }));
vi.mock('electron', () => ({ app: { getPath: () => environment.dir } }));

let tmp: string;
let root: string;
let legacy: string;
let workspace: Workspace;
beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'novel-workspace-'));
  root = path.join(tmp, '本地 书架');
  environment.dir = path.join(tmp, 'user');
  legacy = path.join(environment.dir, 'NovelWorkshopData');
  workspace = new Workspace(legacy, root);
});
afterEach(() => { releaseProjectDatabase(); fs.rmSync(tmp, { recursive: true, force: true }); });

describe('workspace layout and persistence', () => {
  it('upgrades the legacy split layout once and keeps overrides and old archives', () => {
    const source = path.join(root, 'book-1');
    fs.mkdirSync(source, { recursive: true });
    fs.writeFileSync(path.join(source, 'project.db'), 'book');
    const external = path.join(tmp, '自选');
    writeJson(path.join(legacy, 'settings.json'), {
      projectRoot: root, backupExportRoot: external, autoBackupEnabled: true, autoBackupIntervalEnabled: false
    });
    writeJson(path.join(legacy, 'projects.json'), [
      { id: 'book-1', projectPath: source, createdAt: 'a', updatedAt: 'b' }
    ]);
    fs.writeFileSync(path.join(legacy, 'global-tools.db'), 'library');
    writeJson(path.join(legacy, 'auto-backup-state.json'), { test: true });
    const initial = workspace.start();
    expect(initial.backupExportRoot).toBe(external);
    expect(initial.autoBackupRoot).toBe(path.join(root, '自动备份'));
    expect(initial.autoBackupEnabled).toBe(true);
    expect(initial.autoBackupIntervalEnabled).toBe(false);
    expect(fs.readFileSync(path.join(initial.projectRoot, 'book-1/project.db'), 'utf8')).toBe('book');
    expect(readJson(path.join(initial.dataRoot, 'auto-backup-state.json'))).toEqual({ test: true });
    expect(fs.readFileSync(path.join(initial.dataRoot, 'global-tools.db'), 'utf8')).toBe('library');
    fs.writeFileSync(path.join(initial.dataRoot, 'global-tools.db'), 'edited');
    expect(new Workspace(legacy, root).start()).toEqual(initial);
    expect(fs.readFileSync(path.join(initial.dataRoot, 'global-tools.db'), 'utf8')).toBe('edited');
  });

  it('copies managed folders, follows defaults, keeps external overrides and supports reset', () => {
    const a = workspace.start();
    const custom = path.join(tmp, 'outside');
    workspace.update({ backupExportRoot: custom, autoBackupRetentionCount: 23 });
    fs.writeFileSync(path.join(a.autoBackupRoot, 'saved.zip'), 'ok');
    fs.writeFileSync(path.join(root, 'unrelated.txt'), 'skip');
    const b = workspace.change(path.join(tmp, '第二个目录'), 'copy');
    expect(b.backupExportRoot).toBe(custom);
    expect(b.autoBackupRoot).toBe(path.join(b.workspaceRoot, '自动备份'));
    expect(fs.existsSync(path.join(b.autoBackupRoot, 'saved.zip'))).toBe(true);
    expect(fs.existsSync(path.join(b.workspaceRoot, 'unrelated.txt'))).toBe(false);
    expect(b.autoBackupRetentionCount).toBe(23);
    workspace.update({ backupExportRoot: b.defaultBackupExportRoot, autoBackupRoot: custom });
    const c = workspace.change(path.join(tmp, '第三个目录'), 'copy');
    expect(c.backupExportRoot).toBe(path.join(c.workspaceRoot, '导出数据'));
    expect(c.autoBackupRoot).toBe(custom);
    expect(new Workspace(legacy, root).start()).toEqual(c);
    expect(workspace.change(root, 'open').backupExportRoot).toBe(custom);
  });

  it('rejects nesting, unrelated folders, unsafe output paths and invalid indexes without switching', () => {
    const current = workspace.start();
    const other = path.join(tmp, 'other');
    writeJson(path.join(other, 'file.json'), { unrelated: true });
    expect(() => workspace.change(other, 'copy')).toThrow();
    expect(() => workspace.change(path.join(root, 'child'), 'new')).toThrow();
    expect(() => workspace.change(tmp, 'copy')).toThrow();
    expect(() => workspace.update({ autoBackupRoot: path.join(root, '回收站') })).toThrow();
    writeJson(path.join(other, '应用数据/settings.json'), { format: 'novel-workshop/1' });
    writeJson(path.join(other, '应用数据/projects.json'), [null]);
    expect(() => workspace.change(other, 'open')).toThrow();
    expect(new Workspace(legacy, root).start()).toEqual(current);
  });

  it('does not recreate a disconnected workspace or reset its pointer', () => {
    workspace.start();
    fs.renameSync(root, path.join(tmp, 'offline'));
    expect(() => new Workspace(legacy, root).start()).toThrow();
    expect(fs.existsSync(root)).toBe(false);
    expect(readJson(path.join(legacy, 'workspace.json'))).toEqual({ workspaceRoot: root });
  });
});

describe.runIf(Boolean(process.versions.electron))('workspace and SQLite', () => {
  it('keeps book, legacy files, exported files, backups and trash isolated through real switches', async () => {
    writeJson(path.join(legacy, 'settings.json'), { projectRoot: root, autoBackupEnabled: true });
    const manager = getWorkspace();
    const initial = manager.start();
    const books = new ProjectService(true);
    const first = books.create({ name: '测试书' });
    const id = first.project.id;
    const volume = new VolumeService(books).create({ projectId: id, title: '第二卷' });
    new ChapterService(books).create({ projectId: id, volumeId: volume.id, title: '第二章' });
    const legacyFile = path.join(initial.dataRoot, 'global-tools.db');
    expect(fs.existsSync(legacyFile)).toBe(false);
    fs.writeFileSync(legacyFile, 'preserve unchanged');
    const exporter = new ProjectExportService(books);
    expect((await exporter.exportFullText(id)).filePath).toContain(initial.defaultBackupExportRoot);
    const backup = await new AutoBackupService(exporter).run(id, 'dailyFirstSave');
    expect(backup.filePath).toContain(initial.defaultAutoBackupRoot);
    expect(projectRevision(first.project.projectPath)).toBeDefined();
    releaseProjectDatabase();
    const read = vi.spyOn(books as unknown as { readSummary: () => unknown }, 'readSummary');
    books.list();
    books.list();
    expect(read).toHaveBeenCalledTimes(1);
    const writer = new Database(path.join(first.project.projectPath, 'project.db'));
    try {
      writer.pragma('journal_mode = WAL');
      writer.prepare('UPDATE projects SET name=?').run('变更');
      expect(books.list()[0]?.name).toBe('变更');
    } finally {
      writer.close();
      read.mockRestore();
      books.clearSummaries();
    }
    const other = manager.change(path.join(tmp, '复制'), 'copy');
    expect(books.open(id).volumes.map(v => v.chapters?.length)).toEqual([1, 1]);
    expect(books.list()[0]?.projectPath).toBe(path.join(other.projectRoot, id));
    expect(fs.readFileSync(path.join(other.dataRoot, 'global-tools.db'), 'utf8')).toBe('preserve unchanged');
    books.delete(id);
    expect(projectRevision(path.join(other.projectRoot,id))).toBeUndefined();
    expect(books.listTrash()).toHaveLength(1);
    manager.change(path.join(tmp, '空白'), 'new');
    expect([books.list(), books.listTrash()]).toEqual([[], []]);
    expect(fs.existsSync(path.join(manager.settings().dataRoot, 'global-tools.db'))).toBe(false);
    manager.change(root, 'open');
    expect(books.list()[0]?.id).toBe(id);
    expect(books.listTrash()).toHaveLength(0);
  });

  it('leaves the active workspace untouched if the selected database is invalid', () => {
    const current = workspace.start();
    const bad = new Workspace(path.join(tmp, 'second-profile'), path.join(tmp, 'bad')).start();
    fs.mkdirSync(path.join(bad.projectRoot, 'book-1'));
    fs.writeFileSync(path.join(bad.projectRoot, 'book-1', 'project.db'), 'broken');
    writeJson(path.join(bad.dataRoot, 'projects.json'), [{id:'book-1',projectPath:'book-1',createdAt:'a',updatedAt:'b'}]);
    expect(() => workspace.change(bad.workspaceRoot, 'open')).toThrow();
    expect(workspace.settings()).toEqual(current);
    expect(new Workspace(legacy, root).start()).toEqual(current);
  });

  it('retains only the active handle, rolls back failures and releases it before file operations',()=>{
    const one=path.join(tmp,'one'),two=path.join(tmp,'two');
    for(const dir of [one,two]){
      fs.mkdirSync(dir);
      withProjectDatabase(dir,db=>expect(db.open).toBe(true));
    }
    activateProjectDatabase(one);
    const db=withProjectDatabase(one,conn=>conn);
    const other=withProjectDatabase(two,conn=>conn);
    expect(other.open).toBe(false);
    expect(withProjectDatabase(one,conn=>conn===db)).toBe(true);
    expect(db.pragma('foreign_keys',{simple:true})).toBe(1);
    expect(db.pragma('journal_mode',{simple:true})).toBe('wal');
    const plan=db.prepare('EXPLAIN QUERY PLAN SELECT id,project_id,volume_id,title,word_count,sort_order,created_at,updated_at,last_saved_at FROM chapters WHERE project_id=? ORDER BY volume_id,sort_order,created_at').all('p');
    expect(JSON.stringify(plan)).toContain('COVERING INDEX idx_directory_summary');
    expect(()=>withProjectDatabase(one,conn=>conn.transaction(()=>{
      conn.exec("DELETE FROM schema_migrations");
      throw new Error('abort');
    })())).toThrow('abort');
    expect(db.prepare('SELECT count(*) FROM schema_migrations').pluck().get()).toBe(PROJECT_SCHEMA_VERSION);
    activateProjectDatabase(two);
    expect(db.open).toBe(false);
    const second=withProjectDatabase(two,conn=>conn);
    releaseProjectDatabase(one);
    expect(second.open).toBe(true);
    releaseProjectDatabase();
    expect(second.open).toBe(false);
    fs.renameSync(two,path.join(tmp,'renamed'));
  });

  it('migrates v15 once, uses covering and reverse indexes and rejects future versions', () => {
    const db = new Database(':memory:');
    try {
      migrateProjectDb(db);
      db.exec("DROP INDEX idx_chapters_project_words; DELETE FROM schema_migrations WHERE version = 16");
      migrateProjectDb(db);
      migrateProjectDb(db);
      expect(db.prepare('SELECT count(*) FROM schema_migrations').pluck().get()).toBe(PROJECT_SCHEMA_VERSION);
      expect(db.pragma('foreign_key_check')).toEqual([]);
      const plan = (sql: string) => JSON.stringify(db.prepare('EXPLAIN QUERY PLAN ' + sql).all());
      expect(plan('SELECT SUM(word_count) FROM chapters WHERE project_id=1')).toContain('COVERING INDEX idx_chapters_project_words');
      expect(plan('SELECT id FROM character_relationships WHERE project_id=1 AND target_character_id=2')).toContain('idx_character_relationships_target_sort');
      expect(plan('SELECT id FROM chapters WHERE project_id=1 ORDER BY volume_id,sort_order,created_at')).not.toContain('TEMP B-TREE');
      db.exec("INSERT INTO schema_migrations VALUES(999, 'future', 'now')");
      expect(() => migrateProjectDb(db)).toThrow(/新版/);
    } finally { db.close(); }
  });
});
