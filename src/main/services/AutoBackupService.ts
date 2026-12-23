import fs from 'node:fs';
import path from 'node:path';
import type { AutoBackupReason, AutoBackupResult } from '../../shared/types/domain';
import { assertNonEmptyString } from '../../shared/validators/inputs';
import { getAutoBackupStatePath, readAppSettings } from '../app/paths';
import { writeJson } from '../app/jsonFile';
import { validProjectId } from '../app/workspace';
import { DomainError } from './errors';
import { ProjectExportService } from './ProjectExportService';

type AutoBackupState = {
  dailyBackupDateByProject: Record<string, string>;
};

const REASON_LABELS: Record<AutoBackupReason, string> = {
  dailyFirstSave: '每日首次保存',
  close: '关闭前',
  interval: '定时'
};
const AUTO_BACKUP_REASONS = new Set<AutoBackupReason>(['dailyFirstSave', 'close', 'interval']);

export class AutoBackupService {
  private readonly inFlightByProject = new Map<string, Promise<AutoBackupResult>>();

  constructor(private readonly projectExportService: ProjectExportService) {}

  latest(projectId: string): string | null {
    if (!validProjectId(projectId)) throw new DomainError('INVALID_INPUT', '作品标识无效');
    const dir = path.join(readAppSettings().autoBackupRoot, projectId);
    if (!fs.existsSync(dir) || fs.lstatSync(dir).isSymbolicLink()) return null;
    const files = backupFilesIn(dir);
    const time = files.reduce((latest, file) => Math.max(latest, file.modifiedAt), 0);
    return time ? new Date(time).toISOString() : null;
  }

  get busy(): boolean {
    return this.inFlightByProject.size > 0;
  }

  run(projectIdInput: string, reasonInput: AutoBackupReason): Promise<AutoBackupResult> {
    const projectId = assertNonEmptyString(projectIdInput, 'Project id');
    if (!AUTO_BACKUP_REASONS.has(reasonInput)) {
      throw new DomainError('INVALID_AUTO_BACKUP_REASON', '自动备份触发类型无效');
    }
    if (!validProjectId(projectId)) throw new Error('无效的作品标识');
    const reason = reasonInput;
    const settings = readAppSettings();
    if (!settings.autoBackupEnabled) {
      return Promise.resolve({ reason, created: false, skippedReason: 'disabled' });
    }
    if (!isTriggerEnabled(settings, reason)) {
      return Promise.resolve({ reason, created: false, skippedReason: 'triggerDisabled' });
    }

    const today = formatLocalDate(new Date());
    if (reason === 'dailyFirstSave' && readAutoBackupState().dailyBackupDateByProject[projectId] === today) {
      return Promise.resolve({
        reason,
        created: false,
        skippedReason: 'alreadyBackedUpToday'
      });
    }

    const existing = this.inFlightByProject.get(projectId);
    if (existing) {
      return existing;
    }

    const backup = this.createBackup(projectId, reason, today).finally(() => {
      if (this.inFlightByProject.get(projectId) === backup) {
        this.inFlightByProject.delete(projectId);
      }
    });
    this.inFlightByProject.set(projectId, backup);
    return backup;
  }

  private async createBackup(
    projectId: string,
    reason: AutoBackupReason,
    today: string
  ): Promise<AutoBackupResult> {
    const settings = readAppSettings();
    const projectBackupRoot = path.join(settings.autoBackupRoot, projectId);
    const result = await this.projectExportService.exportProjectTo(projectId, {
      directory: projectBackupRoot,
      fileNamePrefix: `自动备份-${REASON_LABELS[reason]}`
    });
    const deletedOldBackupCount = removeOldBackups(
      projectBackupRoot,
      settings.autoBackupRetentionCount,
      result.filePath
    );

    if (reason === 'dailyFirstSave') {
      const state = readAutoBackupState();
      state.dailyBackupDateByProject[projectId] = today;
      writeAutoBackupState(state);
    }

    return {
      reason,
      created: true,
      filePath: result.filePath,
      deletedOldBackupCount
    };
  }
}

function isTriggerEnabled(settings: ReturnType<typeof readAppSettings>, reason: AutoBackupReason): boolean {
  if (reason === 'dailyFirstSave') {
    return settings.autoBackupOnDailyFirstSave;
  }
  if (reason === 'close') {
    return settings.autoBackupOnClose;
  }
  return settings.autoBackupIntervalEnabled;
}

function backupFilesIn(directory: string) {
  return fs
    .readdirSync(directory, { withFileTypes: true })
    .filter((entry) => entry.isFile() && /^自动备份-(每日首次保存|关闭前|定时)-.+\.zip$/iu.test(entry.name))
    .map((entry) => {
      const filePath = path.join(directory, entry.name);
      return {
        filePath,
        modifiedAt: fs.statSync(filePath).mtime.getTime()
      };
    });
}

function removeOldBackups(directory: string, retentionCount: number, currentFilePath: string): number {
  const backupFiles = backupFilesIn(directory).sort((left, right) => {
    if (right.modifiedAt !== left.modifiedAt) {
      return right.modifiedAt - left.modifiedAt;
    }
    if (left.filePath === currentFilePath) {
      return -1;
    }
    if (right.filePath === currentFilePath) {
      return 1;
    }
    return right.filePath.localeCompare(left.filePath);
  });
  const expiredFiles = backupFiles.slice(Math.max(1, retentionCount));

  for (const file of expiredFiles) {
    fs.rmSync(file.filePath, { force: true });
  }
  return expiredFiles.length;
}

function readAutoBackupState(): AutoBackupState {
  try {
    const parsed = JSON.parse(fs.readFileSync(getAutoBackupStatePath(), 'utf8')) as Partial<AutoBackupState>;
    if (
      parsed.dailyBackupDateByProject &&
      typeof parsed.dailyBackupDateByProject === 'object' &&
      !Array.isArray(parsed.dailyBackupDateByProject)
    ) {
      return {
        dailyBackupDateByProject: Object.fromEntries(
          Object.entries(parsed.dailyBackupDateByProject).filter(
            (entry): entry is [string, string] => typeof entry[1] === 'string'
          )
        )
      };
    }
  } catch {
    // A missing or damaged state file only causes the next eligible save to create another backup.
  }
  return { dailyBackupDateByProject: {} };
}

function writeAutoBackupState(state: AutoBackupState): void {
  writeJson(getAutoBackupStatePath(), state);
}

function formatLocalDate(date: Date): string {
  return [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, '0'),
    String(date.getDate()).padStart(2, '0')
  ].join('-');
}
