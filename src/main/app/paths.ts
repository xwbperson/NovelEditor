import { app } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import type { UpdateAppSettingsInput } from '../../shared/types/api';
import { Workspace, validProjectId } from './workspace';

let workspace: Workspace | undefined;

export function getWorkspace(): Workspace {
  return workspace ??= new Workspace(path.join(app.getPath('userData'), 'NovelWorkshopData'));
}

export function readAppSettings() {
  return getWorkspace().settings();
}

export function writeAppSettings(input: UpdateAppSettingsInput) {
  return getWorkspace().update(input);
}

export function ensureDataRoot(): string {
  return readAppSettings().dataRoot;
}

export function getAutoBackupStatePath(): string {
  return path.join(ensureDataRoot(), 'auto-backup-state.json');
}

export function getTrashRoot(): string {
  const root = path.join(readAppSettings().workspaceRoot, '回收站');
  fs.mkdirSync(root, { recursive: true });
  return root;
}

export function getProjectDbPath(projectPath: string): string {
  return path.join(projectPath, 'project.db');
}

export function getGlobalToolsDbPath(): string {
  return path.join(ensureDataRoot(), 'global-tools.db');
}

export function getProjectPath(projectId: string): string {
  if (!validProjectId(projectId.replace(/\.importing$/, ''))) throw new Error('无效的作品目录标识');
  return path.join(readAppSettings().projectRoot, projectId);
}

export function getProjectIndexPath(): string {
  return path.join(ensureDataRoot(), 'projects.json');
}
