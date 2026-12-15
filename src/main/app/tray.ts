import { app, BrowserWindow, Menu, nativeImage, Tray } from 'electron';
import { openCultivationLibraryWindow } from './toolWindows';
import { getTrayIconPath } from './resources';

let appTray: Tray | undefined;

type AppTrayOptions = {
  mainWindow: BrowserWindow;
  requestQuit: () => void;
};

export function createAppTray({ mainWindow, requestQuit }: AppTrayOptions): Tray {
  if (appTray) {
    return appTray;
  }

  const icon = nativeImage.createFromPath(getTrayIconPath());
  appTray = new Tray(icon);
  appTray.setToolTip('小说工坊');
  appTray.setContextMenu(createTrayMenu(mainWindow, requestQuit));
  appTray.on('double-click', () => showMainWindow(mainWindow));

  return appTray;
}

function createTrayMenu(mainWindow: BrowserWindow, requestQuit: () => void): Menu {
  return Menu.buildFromTemplate([
    {
      label: '显示小说工坊',
      click: () => showMainWindow(mainWindow)
    },
    {
      label: '功法大全',
      click: () => openCultivationLibraryWindow()
    },
    { type: 'separator' },
    {
      label: '退出',
      click: () => {
        if (mainWindow.isDestroyed()) {
          app.quit();
          return;
        }
        requestQuit();
      }
    }
  ]);
}

function showMainWindow(mainWindow: BrowserWindow): void {
  if (mainWindow.isDestroyed()) {
    return;
  }

  if (mainWindow.isMinimized()) {
    mainWindow.restore();
  }

  if (!mainWindow.isVisible()) {
    mainWindow.show();
  }

  mainWindow.focus();
}
