import { app } from 'electron';
import path from 'node:path';

export function getResourcePath(fileName: string): string {
  if (app.isPackaged) {
    return path.join(process.resourcesPath, 'resources', fileName);
  }

  return path.join(process.cwd(), 'resources', fileName);
}

export function getAppIconPath(): string {
  return getResourcePath(process.platform === 'win32' ? 'app-icon.ico' : 'app-icon.png');
}

export function getTrayIconPath(): string {
  return getResourcePath('app-icon.png');
}
