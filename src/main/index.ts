import { app } from 'electron';
import path from 'node:path';
import { startWorkspace } from './app/workspaceDialog';
import log from 'electron-log/main';
import { ensureDataRoot } from './app/paths';
import { createMainWindow } from './app/windows';
import { registerIpcHandlers } from './ipc/registerIpcHandlers';

const primary = app.requestSingleInstanceLock();
if (!primary) app.quit();

app.whenReady().then(async () => {
  if (!primary) return;
  if (!(await startWorkspace())) {
    app.quit();
    return;
  }
  log.transports.file.resolvePathFn = () => path.join(ensureDataRoot(), 'logs', 'main.log');
  log.initialize();
  const runtime = registerIpcHandlers();
  const mainWindow = createMainWindow({
    backupLastActiveProjectOnClose: runtime.backupLastActiveProjectOnClose
  });

  app.on('second-instance', () => {
    if (mainWindow.isMinimized()) {
      mainWindow.restore();
    }
    if (!mainWindow.isVisible()) {
      mainWindow.show();
    }
    mainWindow.focus();
  });

  app.on('activate', () => {
    if (mainWindow.isDestroyed()) {
      createMainWindow({
        backupLastActiveProjectOnClose: runtime.backupLastActiveProjectOnClose
      });
      return;
    }
    if (!mainWindow.isVisible()) {
      mainWindow.show();
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
