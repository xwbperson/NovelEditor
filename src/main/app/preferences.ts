import fs from 'node:fs';
import path from 'node:path';
import { app, ipcMain } from 'electron';
import { ensureDataRoot } from './paths';
import { readJson, writeJson } from './jsonFile';

const allowed = new Set(['novel-workshop-theme', 'novel-workshop-bookshelf', 'novel-workshop-positions', 'novel-workshop-workbench-layout', 'novel-workshop-editor-format', 'novel-workshop-cursors','novel-workshop-reading']);

export function registerPreferences(): () => void {
  let root = '';
  let values: Record<string, string> = {};
  let timer: ReturnType<typeof setTimeout> | undefined;

  function flush(): void {
    if (!timer) return;
    clearTimeout(timer);
    timer = undefined;
    writeJson(path.join(root, 'preferences.json'), values);
  }

  ipcMain.on('preferences:read', event => {
    try {
      const directory = ensureDataRoot();
      if (directory !== root) {
        flush();
        root = directory;
        values = {};
        const file = path.join(root, 'preferences.json');
        if (fs.existsSync(file)) {
          const data = readJson(file) as Record<string, unknown>;
          for (const key of allowed) {
            const value = data[key];
            if (typeof value === 'string') values[key] = value;
          }
        }
      }
    } catch (error) {
      console.warn('无法载入界面偏好', error);
    } finally {
      event.returnValue = { root, values, keys: [...allowed] };
    }
  });
  ipcMain.on('preferences:change', (_event, directory, key, value) => {
    if (!root || directory !== root || !allowed.has(key) || typeof value !== 'string' ||
        value.length > (key==='novel-workshop-cursors'||key==='novel-workshop-reading'?16384:4096) || value === values[key]) return;
    values[key] = value;
    clearTimeout(timer);
    timer = setTimeout(() => {
      try { flush(); } catch (error) { console.warn('保存界面偏好失败', error); }
    }, 200);
  });
  app.on('will-quit', () => {
    try { flush(); } catch (error) { console.warn('保存界面偏好失败', error); }
  });
  return flush;
}
