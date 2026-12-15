import { app, BrowserWindow } from 'electron';
import fs from 'node:fs/promises';
import path from 'node:path';
import { ensureDataRoot } from './paths';

export type WindowCaptureResult = {
  fileName: string;
  filePath: string;
  width: number;
  height: number;
};

const DEFAULT_CAPTURE_DELAY_MS = 1500;
const MAX_CAPTURE_DELAY_MS = 30_000;

function timestampForFileName(date = new Date()): string {
  return date.toISOString().replace(/[:.]/g, '-');
}

function getCaptureRoot(): string {
  return path.join(ensureDataRoot(), 'screenshots');
}

async function captureToPath(window: BrowserWindow, filePath: string): Promise<WindowCaptureResult> {
  if (window.isDestroyed() || window.webContents.isDestroyed()) {
    throw new Error('无法截取已关闭的窗口');
  }

  const image = await window.webContents.capturePage();
  const size = image.getSize();
  if (image.isEmpty() || size.width <= 0 || size.height <= 0) {
    throw new Error('窗口截图为空');
  }

  const resolvedPath = path.resolve(filePath);
  await fs.mkdir(path.dirname(resolvedPath), { recursive: true });
  await fs.writeFile(resolvedPath, image.toPNG());

  return {
    fileName: path.basename(resolvedPath),
    filePath: resolvedPath,
    width: size.width,
    height: size.height
  };
}

export async function captureWindow(window: BrowserWindow): Promise<WindowCaptureResult> {
  const fileName = `novel-workshop-${timestampForFileName()}.png`;
  return captureToPath(window, path.join(getCaptureRoot(), fileName));
}

function captureDelayFromEnvironment(): number {
  const parsed = Number.parseInt(process.env.NOVEL_WORKSHOP_CAPTURE_DELAY_MS ?? '', 10);
  if (!Number.isFinite(parsed) || parsed < 0) {
    return DEFAULT_CAPTURE_DELAY_MS;
  }
  return Math.min(parsed, MAX_CAPTURE_DELAY_MS);
}

export function registerAutomaticWindowCapture(window: BrowserWindow): void {
  const requestedPath = process.env.NOVEL_WORKSHOP_CAPTURE_PATH?.trim();
  if (!requestedPath) {
    return;
  }

  window.webContents.once('did-finish-load', () => {
    const timer = setTimeout(async () => {
      try {
        const result = await captureToPath(window, requestedPath);
        console.log(`[window-capture] ${result.filePath}`);
      } catch (error) {
        console.error('[window-capture] capture failed', error);
        process.exitCode = 1;
      } finally {
        if (process.env.NOVEL_WORKSHOP_CAPTURE_EXIT === '1') {
          app.exit(typeof process.exitCode === 'number' ? process.exitCode : 0);
        }
      }
    }, captureDelayFromEnvironment());

    timer.unref();
  });
}
