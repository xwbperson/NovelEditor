import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const testState = vi.hoisted(() => ({
  root: '',
  statePath: '',
  settings: {
    autoBackupRoot: '',
    autoBackupEnabled: true,
    autoBackupOnDailyFirstSave: true,
    autoBackupOnClose: true,
    autoBackupIntervalEnabled: true,
    autoBackupIntervalMinutes: 60,
    autoBackupRetentionCount: 10
  }
}));

vi.mock('../src/main/app/paths', () => ({
  getAutoBackupStatePath: () => testState.statePath,
  readAppSettings: () => testState.settings
}));

import { AutoBackupService } from '../src/main/services/AutoBackupService';

describe('AutoBackupService', () => {
  beforeEach(() => {
    testState.root = fs.mkdtempSync(path.join(os.tmpdir(), 'auto-backup-'));
    testState.statePath = path.join(testState.root, 'auto-backup-state.json');
    testState.settings = {
      autoBackupRoot: path.join(testState.root, 'backups'),
      autoBackupEnabled: true,
      autoBackupOnDailyFirstSave: true,
      autoBackupOnClose: true,
      autoBackupIntervalEnabled: true,
      autoBackupIntervalMinutes: 60,
      autoBackupRetentionCount: 10
    };
  });

  afterEach(() => {
    fs.rmSync(testState.root, { recursive: true, force: true });
  });

  it('creates only one successful daily-first-save backup per project and day', async () => {
    const exportProjectTo = createFakeExporter();
    const service = new AutoBackupService({ exportProjectTo } as never);

    expect(await service.run('project-1', 'dailyFirstSave')).toMatchObject({ created: true });
    expect(await service.run('project-1', 'dailyFirstSave')).toEqual({
      reason: 'dailyFirstSave',
      created: false,
      skippedReason: 'alreadyBackedUpToday'
    });
    expect(exportProjectTo).toHaveBeenCalledOnce();
  });

  it('does not mark the daily backup complete when exporting fails', async () => {
    const exportProjectTo = vi
      .fn()
      .mockRejectedValueOnce(new Error('disk full'))
      .mockImplementation(createFakeExporter());
    const service = new AutoBackupService({ exportProjectTo } as never);

    await expect(service.run('project-1', 'dailyFirstSave')).rejects.toThrow('disk full');
    expect(await service.run('project-1', 'dailyFirstSave')).toMatchObject({ created: true });
    expect(exportProjectTo).toHaveBeenCalledTimes(2);
  });

  it('removes old automatic backups beyond the per-project retention count', async () => {
    testState.settings.autoBackupRetentionCount = 2;
    const projectBackupRoot = path.join(testState.settings.autoBackupRoot, 'project-1');
    fs.mkdirSync(projectBackupRoot, { recursive: true });
    const oldFiles = ['自动备份-关闭前-1.zip', '自动备份-每日首次保存-2.zip', '自动备份-定时-3.zip'];
    fs.writeFileSync(path.join(projectBackupRoot, '手动归档.zip'), 'keep');
    oldFiles.forEach((fileName, index) => {
      const filePath = path.join(projectBackupRoot, fileName);
      fs.writeFileSync(filePath, fileName);
      const timestamp = new Date(2026, 0, index + 1);
      fs.utimesSync(filePath, timestamp, timestamp);
    });
    const service = new AutoBackupService({ exportProjectTo: createFakeExporter() } as never);

    const result = await service.run('project-1', 'interval');
    const remainingFiles = fs.readdirSync(projectBackupRoot).filter((fileName) => fileName.endsWith('.zip'));

    expect(result).toMatchObject({ created: true, deletedOldBackupCount: 2 });
    expect(service.latest('project-1')).toBe(fs.statSync(result.filePath!).mtime.toISOString());
    expect(service.latest('other-book')).toBeNull();
    expect(remainingFiles).toHaveLength(3);
    expect(remainingFiles).toContain('手动归档.zip');
    expect(remainingFiles).toContain(path.basename(result.filePath!));
  });

  it('skips every trigger when automatic backup is disabled', async () => {
    testState.settings.autoBackupEnabled = false;
    const exportProjectTo = createFakeExporter();
    const service = new AutoBackupService({ exportProjectTo } as never);

    expect(await service.run('project-1', 'close')).toEqual({
      reason: 'close',
      created: false,
      skippedReason: 'disabled'
    });
    expect(exportProjectTo).not.toHaveBeenCalled();
  });
});

function createFakeExporter(): ReturnType<typeof vi.fn> {
  let sequence = 0;
  return vi.fn(async (projectId: string, options: { directory: string }) => {
    sequence += 1;
    fs.mkdirSync(options.directory, { recursive: true });
    const filePath = path.join(options.directory, `自动备份-定时-${sequence}.zip`);
    fs.writeFileSync(filePath, `backup-${sequence}`);
    return {
      projectId,
      fileName: path.basename(filePath),
      filePath
    };
  });
}
