import fs from 'node:fs';
import path from 'node:path';
import type { AutoBackupReason, AutoBackupRecord, AutoBackupResult } from '../../shared/types/domain';
import { assertNonEmptyString } from '../../shared/validators/inputs';
import { getAutoBackupStatePath, readAppSettings } from '../app/paths';
import { writeJson } from '../app/jsonFile';
import { validProjectId } from '../app/workspace';
import { DomainError, toApiError } from './errors';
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

  history(projectId: string): AutoBackupRecord[] {
    if (!validProjectId(projectId)) throw new DomainError('INVALID_INPUT', '作品标识无效');
    try {
      return readHistory(historyPath()).filter((item) => item.projectId === projectId);
    } catch {
      throw new DomainError(
        'BACKUP_HISTORY_UNAVAILABLE',
        '无法读取自动备份记录，请检查记录文件。下方备份文件仍可单独查看。'
      );
    }
  }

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

    const log = historyPath();
    const started = performance.now();
    const details = () => ({
      projectId,
      reason,
      finishedAt: new Date().toISOString(),
      durationMs: Math.round(performance.now() - started)
    });
    const backup = this.createBackup(projectId, reason, today)
      .then(
        (result) => {
          if (result.filePath) {
            const filePath = result.filePath;
            let bytes: number | undefined;
            try {
              bytes = fs.statSync(filePath).size;
            } catch {
              /* Files may have moved since export. */
            }
            appendHistory(log, {
              ...details(),
              ok: true,
              filePath,
              bytes,
              deleted: result.deletedOldBackupCount ?? 0
            });
          }
          return result;
        },
        (error) => {
          const code = (error as NodeJS.ErrnoException | null)?.code;
          const detail =
            code === 'EEXIST' || code === 'ENOTDIR'
              ? '备份目录与已有文件冲突，请检查自动备份位置后重试。'
              : toApiError(error).message;
          appendHistory(log, { ...details(), ok: false, error: detail.slice(0, 500) || '备份未完成' });
          if (code === 'EEXIST' || code === 'ENOTDIR') throw new DomainError('BACKUP_PATH_CONFLICT', detail);
          throw error;
        }
      )
      .finally(() => {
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

// Keep the diagnostic log separate from the daily trigger state and the backup archives.
function historyPath() {
  return path.join(path.dirname(getAutoBackupStatePath()), 'auto-backup-history.json');
}

function readHistory(file: string): AutoBackupRecord[] {
  if (!fs.existsSync(file)) return [];
  const entries: unknown = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (!Array.isArray(entries)) throw new Error('备份记录格式无效');
  return entries.filter(
    (item): item is AutoBackupRecord =>
      item &&
      typeof item.projectId === 'string' &&
      AUTO_BACKUP_REASONS.has(item.reason) &&
      typeof item.finishedAt === 'string' &&
      Number.isFinite(Date.parse(item.finishedAt)) &&
      Number.isFinite(item.durationMs) &&
      item.durationMs >= 0 &&
      (item.ok === true
        ? typeof item.filePath === 'string' &&
          Number.isSafeInteger(item.deleted) &&
          (item.bytes === undefined || Number.isFinite(item.bytes))
        : item.ok === false && typeof item.error === 'string')
  );
}

function appendHistory(file: string, record: AutoBackupRecord) {
  try {
    let count = 0;
    const history = readHistory(file).filter((row) => row.projectId !== record.projectId || ++count < 20);
    writeJson(file, [record, ...history.slice(0, 499)]);
  } catch {
    // A failed log write cannot invalidate a finished ZIP or mask the original backup error.
  }
}
