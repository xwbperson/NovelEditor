import { BrowserWindow } from 'electron';
import path from 'node:path';
import { registerLifecycleHandlers } from '../ipc/registerIpcHandlers';
import { getAppIconPath } from './resources';
import { createAppTray } from './tray';
import { registerAutomaticWindowCapture } from './windowCapture';

export function createMainWindow(options: {
  backupLastActiveProjectOnClose: () => Promise<void>;
}): BrowserWindow {
  const mainWindow = new BrowserWindow({
    width: 1360,
    height: 860,
    minWidth: 1100,
    minHeight: 720,
    title: '小说工坊',
    icon: getAppIconPath(),
    backgroundColor: '#f6f4ef',
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.js'),
      partition: 'workshop-ui',
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false
    }
  });
  if (process.platform === 'win32' || process.platform === 'linux') {
    mainWindow.removeMenu();
  }

  const rendererUrl = process.env.ELECTRON_RENDERER_URL;
  if (rendererUrl) {
    void mainWindow.loadURL(rendererUrl);
  } else {
    void mainWindow.loadFile(path.join(__dirname, '../renderer/index.html'));
  }

  registerAutomaticWindowCapture(mainWindow);
  const lifecycle = registerLifecycleHandlers(mainWindow, options.backupLastActiveProjectOnClose);
  createAppTray({ mainWindow, requestQuit: lifecycle.requestQuit });
  return mainWindow;
}
