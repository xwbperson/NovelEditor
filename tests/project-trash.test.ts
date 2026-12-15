import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const testState = vi.hoisted(() => ({
  dataRoot: '',
  projectsRoot: '',
  trashRoot: ''
}));

vi.mock('../src/main/app/paths', () => ({
  ensureDataRoot: () => testState.dataRoot,
  getProjectPath: (projectId: string) => path.join(testState.projectsRoot, projectId),
  getTrashRoot: () => testState.trashRoot,
  getProjectDbPath: (projectPath: string) => path.join(projectPath, 'project.db'),
  getProjectIndexPath: () => path.join(testState.dataRoot, 'projects.json')
}));

import { ProjectService } from '../src/main/services/ProjectService';

describe.runIf(Boolean(process.versions.electron))('ProjectService recycle bin deletion', () => {
  let temporaryRoot = '';
  let service: ProjectService;

  beforeEach(() => {
    temporaryRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'project-trash-'));
    testState.dataRoot = path.join(temporaryRoot, 'data');
    testState.projectsRoot = path.join(testState.dataRoot, 'projects');
    testState.trashRoot = path.join(testState.dataRoot, 'trash');
    fs.mkdirSync(testState.projectsRoot, { recursive: true });
    fs.mkdirSync(testState.trashRoot, { recursive: true });
    service = new ProjectService();
  });

  afterEach(() => {
    fs.rmSync(temporaryRoot, { recursive: true, force: true });
  });

  it('moves a project to the recycle bin and restores it with its files', () => {
    const created = service.create({ name: '回收站测试作品' });
    const projectId = created.project.id;
    const projectPath = created.project.projectPath;
    const attachment = path.join(projectPath, 'media', 'attachments', 'note.txt');
    fs.writeFileSync(attachment, '需要保留的附件');

    expect(service.delete(projectId)).toEqual({ projectId });
    expect(fs.existsSync(projectPath)).toBe(false);
    const trash = service.listTrash();
    expect(trash).toHaveLength(1);
    expect(trash[0]?.projectId).toBe(projectId);

    const restored = service.restore(trash[0]!.trashId);
    expect(restored.id).toBe(projectId);
    expect(restored.projectPath).toBe(projectPath);
    expect(fs.readFileSync(attachment, 'utf8')).toBe('需要保留的附件');
    expect(service.listTrash()).toEqual([]);
  });

  it('permanently deletes only the selected recycle-bin project', () => {
    createTrashEntry('project-a-100', 'a');
    createTrashEntry('project-b-200', 'b');

    expect(service.deletePermanently('project-a-100')).toEqual({ trashId: 'project-a-100' });
    expect(fs.existsSync(path.join(testState.trashRoot, 'project-a-100'))).toBe(false);
    expect(fs.readFileSync(path.join(testState.trashRoot, 'project-b-200', 'content.txt'), 'utf8')).toBe('b');
  });

  it('empties every direct child without deleting the recycle-bin directory', () => {
    createTrashEntry('project-a-100', 'a');
    createTrashEntry('project-b-200', 'b');
    fs.writeFileSync(path.join(testState.trashRoot, 'orphan.tmp'), 'orphan');

    expect(service.emptyTrash()).toEqual({ deletedCount: 3 });
    expect(fs.existsSync(testState.trashRoot)).toBe(true);
    expect(fs.readdirSync(testState.trashRoot)).toEqual([]);
  });

  it('rejects paths that could escape the recycle-bin directory', () => {
    const outsidePath = path.join(testState.dataRoot, 'outside.txt');
    fs.writeFileSync(outsidePath, 'keep');

    expect(() => service.deletePermanently('../outside.txt')).toThrow('回收站项目标识无效');
    expect(fs.readFileSync(outsidePath, 'utf8')).toBe('keep');
  });

  function createTrashEntry(trashId: string, content: string): void {
    const entryPath = path.join(testState.trashRoot, trashId);
    fs.mkdirSync(path.join(entryPath, 'media'), { recursive: true });
    fs.writeFileSync(path.join(entryPath, 'content.txt'), content);
    fs.writeFileSync(path.join(entryPath, 'media', 'cover.png'), content);
  }

});
