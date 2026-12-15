import { BrowserWindow } from 'electron';
import path from 'node:path';
import { getAppIconPath } from './resources';
import { registerAutomaticWindowCapture } from './windowCapture';

let cultivationLibraryWindow: BrowserWindow | undefined;

export function isCultivationWindowOpen(): boolean {
  return !!cultivationLibraryWindow && !cultivationLibraryWindow.isDestroyed();
}

export function openCultivationLibraryWindow(): void {
  if (cultivationLibraryWindow && !cultivationLibraryWindow.isDestroyed()) {
    if (cultivationLibraryWindow.isMinimized()) {
      cultivationLibraryWindow.restore();
    }
    cultivationLibraryWindow.focus();
    return;
  }

  cultivationLibraryWindow = new BrowserWindow({
    width: 980,
    height: 760,
    minWidth: 760,
    minHeight: 560,
    title: '功法大全',
    icon: getAppIconPath(),
    backgroundColor: '#f9fbfa',
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.js'),
      partition: 'workshop-ui',
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false
    }
  });

  cultivationLibraryWindow.on('closed', () => {
    cultivationLibraryWindow = undefined;
  });

  const rendererUrl = process.env.ELECTRON_RENDERER_URL;
  if (rendererUrl) {
    void cultivationLibraryWindow.loadURL(`${rendererUrl}?tool=cultivation`);
  } else {
    void cultivationLibraryWindow.loadFile(path.join(__dirname, '../renderer/index.html'), {
      query: { tool: 'cultivation' }
    });
  }

  registerAutomaticWindowCapture(cultivationLibraryWindow);
}
