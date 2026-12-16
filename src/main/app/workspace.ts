import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import type { AppSettings } from '../../shared/types/domain';
import type { UpdateAppSettingsInput } from '../../shared/types/api';
import { checkWorkspaceDatabase } from '../db/checkWorkspace';
import { readJson, writeJson } from './jsonFile';

export const DEFAULT_WORKSPACE = 'D:\\Project\\91_LocalAppData\\NovelWriting';
const FORMAT = 'novel-workshop/1';
export const MANAGED_DIRS = ['作品', '回收站', '导出数据', '自动备份', '应用数据'];
export type WorkspaceAction = 'open' | 'copy' | 'new';

export function samePath(a: string, b: string): boolean {
  return path.relative(a, b) === '';
}

export function inside(root: string, child: string): boolean {
  const relative = path.relative(root, child);
  return !path.isAbsolute(relative) && relative !== '..' && !relative.startsWith('..' + path.sep);
}

function absolute(value: unknown): string {
  if (typeof value !== 'string' || !path.isAbsolute(value.trim())) {
    throw new Error('请选择有效的绝对目录');
  }
  return path.resolve(value.trim());
}

function settingsFile(root: string): string {
  return path.join(root, '应用数据', 'settings.json');
}

function readObject(file: string): Record<string, unknown> {
  const value = readJson(file);
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('配置无效：' + file);
  return value as Record<string, unknown>;
}

function normalizeSettings(root: string, input: Record<string, unknown>): AppSettings {
  const defaultBackupExportRoot = path.join(root, '导出数据');
  const defaultAutoBackupRoot = path.join(root, '自动备份');
  const bool = (key: string, fallback: boolean) => typeof input[key] === 'boolean' ? input[key] : fallback;
  const int = (key: string, fallback: number, min: number, max: number) => {
    const n = input[key];
    return typeof n === 'number' && Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n))) : fallback;
  };
  return {
    workspaceRoot: root,
    defaultWorkspaceRoot: path.resolve(DEFAULT_WORKSPACE),
    dataRoot: path.join(root, '应用数据'),
    projectRoot: path.join(root, '作品'),
    backupExportRoot: input.backupExportRoot ? absolute(input.backupExportRoot) : defaultBackupExportRoot,
    defaultBackupExportRoot,
    autoBackupRoot: input.autoBackupRoot ? absolute(input.autoBackupRoot) : defaultAutoBackupRoot,
    defaultAutoBackupRoot,
    autoBackupEnabled: bool('autoBackupEnabled', false),
    autoBackupOnDailyFirstSave: bool('autoBackupOnDailyFirstSave', true),
    autoBackupOnClose: bool('autoBackupOnClose', true),
    autoBackupIntervalEnabled: bool('autoBackupIntervalEnabled', true),
    autoBackupIntervalMinutes: int('autoBackupIntervalMinutes', 60, 5, 1440),
    autoBackupRetentionCount: int('autoBackupRetentionCount', 10, 1, 100),
    closeBehavior: input.closeBehavior === 'minimizeToTray' ? 'minimizeToTray' : 'quit'
  };
}

function persist(settings: AppSettings, file = settingsFile(settings.workspaceRoot)): void {
  // Only explicit overrides are absolute. A copied workspace resolves defaults locally.
  const { defaultBackupExportRoot, defaultAutoBackupRoot, backupExportRoot, autoBackupRoot } = settings;
  writeJson(file, {
    format: FORMAT,
    backupExportRoot: samePath(backupExportRoot, defaultBackupExportRoot) ? undefined : backupExportRoot,
    autoBackupRoot: samePath(autoBackupRoot, defaultAutoBackupRoot) ? undefined : autoBackupRoot,
    autoBackupEnabled: settings.autoBackupEnabled,
    autoBackupOnDailyFirstSave: settings.autoBackupOnDailyFirstSave,
    autoBackupOnClose: settings.autoBackupOnClose,
    autoBackupIntervalEnabled: settings.autoBackupIntervalEnabled,
    autoBackupIntervalMinutes: settings.autoBackupIntervalMinutes,
    autoBackupRetentionCount: settings.autoBackupRetentionCount,
    closeBehavior: settings.closeBehavior
  });
}

function createLayout(root: string, includeData = true): void {
  for (const folder of MANAGED_DIRS) {
    if (!includeData && folder === '应用数据') continue;
    const dir = path.join(root, folder);
    fs.mkdirSync(dir, { recursive: true });
    if (fs.lstatSync(dir).isSymbolicLink()) throw new Error('工作区子目录不能是链接：' + dir);
  }
}

function loadWorkspace(root: string, verifyDatabases = false): AppSettings {
  const raw = readObject(settingsFile(root));
  if (raw.format !== FORMAT) throw new Error('无法识别工作区版本：' + root);
  const settings = normalizeSettings(root, raw);
  const index = readJson(path.join(settings.dataRoot, 'projects.json'));
  if (!Array.isArray(index) || !fs.existsSync(settings.projectRoot)) throw new Error('作品索引或目录缺失：' + root);
  const seen = new Set<string>();
  for (const item of index) {
    if (!item || !validProjectId(item.id) || typeof item.createdAt !== 'string' || typeof item.updatedAt !== 'string' ||
        item.projectPath !== item.id || seen.has(item.id) ||
        (verifyDatabases && !fs.existsSync(path.join(settings.projectRoot, item.id, 'project.db'))) ||
        (fs.existsSync(path.join(settings.projectRoot, item.id)) && fs.lstatSync(path.join(settings.projectRoot, item.id)).isSymbolicLink())) {
      throw new Error('作品索引与实际文件不一致，请检查目录：' + settings.projectRoot);
    }
    seen.add(item.id);
    if (verifyDatabases) checkWorkspaceDatabase(path.join(settings.projectRoot, item.id, 'project.db'), item.id);
  }
  const library = path.join(settings.dataRoot, 'global-tools.db');
  if (verifyDatabases && fs.existsSync(library)) checkWorkspaceDatabase(library);
  createLayout(root);
  fs.accessSync(settings.dataRoot, fs.constants.W_OK);
  return settings;
}

export function validProjectId(value: unknown): value is string {
  return typeof value === 'string' && /^[a-z0-9_-]+$/i.test(value);
}

function copyTree(source: string, dest: string): void {
  fs.cpSync(source, dest, {
    recursive: true, force: false, errorOnExist: true, preserveTimestamps: true,
    filter: (file) => {
      if (fs.lstatSync(file).isSymbolicLink()) throw new Error('无法复制链接，请先检查：' + file);
      return !file.endsWith('.db-shm');
    }
  });
}

// First start only. Old settings and the original global database stay readable.
function initializeLegacy(root: string, legacyDir: string, old: Record<string, unknown>): void {
  const metadata = path.join(root, '应用数据');
  if (fs.existsSync(metadata)) {
    throw new Error('已有应用数据但缺少设置文件，未覆盖原目录：' + metadata);
  }
  const indexFile = path.join(legacyDir, 'projects.json');
  const records = fs.existsSync(indexFile) ? readJson(indexFile) : [];
  if (!Array.isArray(records)) throw new Error('旧版项目索引无效');
  const entries = records.map((record) => {
    if (!record || !validProjectId(record.id) || typeof record.createdAt !== 'string' || typeof record.updatedAt !== 'string') throw new Error('旧版作品标识无效');
    const source = absolute(record.projectPath);
    const target = path.join(root, '作品', record.id);
    if (path.basename(source) !== record.id || !fs.existsSync(path.join(source, 'project.db'))) {
      if (!fs.existsSync(source) && fs.existsSync(path.join(target, 'project.db'))) return { record, source: target, target };
      throw new Error('找不到旧版作品，请确认目录可用：' + source);
    }
    if (!samePath(source, target) && fs.existsSync(target)) throw new Error('作品目录已存在，未覆盖：' + target);
    return { record, source, target };
  });
  fs.mkdirSync(root, { recursive: true });
  const stage = fs.mkdtempSync(path.join(root, '.upgrade-'));
  const moved: Array<{ source: string; target: string }> = [];
  try {
    const settings = normalizeSettings(root, old);
    const previous = normalizeSettings(path.resolve(DEFAULT_WORKSPACE), {});
    if (samePath(settings.backupExportRoot, previous.defaultBackupExportRoot)) {
      settings.backupExportRoot = settings.defaultBackupExportRoot;
    }
    if (samePath(settings.autoBackupRoot, previous.defaultAutoBackupRoot)) {
      settings.autoBackupRoot = settings.defaultAutoBackupRoot;
    }
    createLayout(root, false);
    for (const name of ['global-tools.db', 'global-tools.db-wal', 'auto-backup-state.json', 'screenshots', 'logs']) {
      const source = path.join(legacyDir, name);
      if (fs.existsSync(source)) copyTree(source, path.join(stage, name));
    }
    writeJson(path.join(stage, 'projects.json'), entries.map(({ record }) => ({ ...record, projectPath: record.id })));
    persist(settings, path.join(stage, 'settings.json'));
    for (const { source, target } of entries) {
      if (samePath(source, target)) continue;
      if (fs.lstatSync(source).isSymbolicLink()) throw new Error('作品目录不能是链接：' + source);
      if (samePath(path.dirname(source), root)) {
        fs.renameSync(source, target);
        moved.push({ source, target });
      } else {
        copyTree(source, target);
      }
    }
    fs.renameSync(stage, metadata);
  } catch (error) {
    for (const item of moved.reverse()) fs.renameSync(item.target, item.source);
    throw error;
  } finally {
    fs.rmSync(stage, { force: true, recursive: true });
  }
}

export class Workspace {
  private active?: AppSettings;
  private readonly pointer: string;

  constructor(private readonly legacyDir: string, private readonly fallback = path.resolve(DEFAULT_WORKSPACE)) {
    this.pointer = path.join(legacyDir, 'workspace.json');
  }

  start(): AppSettings {
    if (this.active) return this.active;
    if (fs.existsSync(this.pointer)) {
      const root = absolute(readObject(this.pointer).workspaceRoot);
      this.active = loadWorkspace(root);
      return this.active;
    }
    const file = path.join(this.legacyDir, 'settings.json');
    const old = fs.existsSync(file) ? readObject(file) : {};
    const root = old.projectRoot ? absolute(old.projectRoot) : this.fallback;
    if (!fs.existsSync(settingsFile(root))) initializeLegacy(root, this.legacyDir, old);
    return this.activate(root);
  }

  private activate(root: string, verifyDatabases = false): AppSettings {
    const next = loadWorkspace(root, verifyDatabases);
    writeJson(this.pointer, { workspaceRoot: root });
    this.active = next;
    return next;
  }

  settings(): AppSettings {
    const settings = this.start();
    if (!fs.existsSync(settingsFile(settings.workspaceRoot)) || !fs.existsSync(path.join(settings.dataRoot, 'projects.json'))) {
      throw new Error('工作区或索引暂不可用，请检查磁盘连接');
    }
    return { ...settings };
  }

  update(patch: UpdateAppSettingsInput): AppSettings {
    const current = this.settings();
    const next = normalizeSettings(current.workspaceRoot, { ...current, ...patch });
    for (const key of ['backupExportRoot', 'autoBackupRoot'] as const) {
      if (patch[key] === undefined) continue;
      const directory = next[key];
      if (['回收站', '作品', '应用数据'].some(name => inside(path.join(current.workspaceRoot, name), directory))) {
        throw new Error('请选择作品、回收站和应用数据以外的目录');
      }
      fs.mkdirSync(directory, { recursive: true });
      fs.accessSync(directory, fs.constants.W_OK);
    }
    persist(next);
    this.active = next;
    return { ...next };
  }

  inspect(directory: string): 'current' | 'existing' | 'empty' {
    const root = absolute(directory);
    const target = fs.existsSync(root) ? fs.realpathSync(root) : root;
    if (this.active) {
      const active = fs.realpathSync(this.active.workspaceRoot);
      if (samePath(target, active)) return 'current';
      if (inside(active, target) || inside(target, active)) throw new Error('请选择与当前工作区互不包含的目录');
    }
    if (fs.existsSync(settingsFile(root))) return 'existing';
    if (fs.existsSync(root) && fs.readdirSync(root).length) {
      throw new Error('此目录非空且没有小说工坊工作区标记，请选择空目录或已有工作区根目录');
    }
    return 'empty';
  }

  change(directory: string, action: WorkspaceAction): AppSettings {
    const root = absolute(directory);
    const kind = this.inspect(root);
    if (kind === 'current') return this.settings();
    if (kind === 'existing' && action === 'open') return this.activate(root, true);
    if (kind !== 'empty' || action === 'open') throw new Error('目标目录已变化，请重新选择');
    fs.mkdirSync(root, { recursive: true });
    const stage = path.join(root, '.initializing-' + randomUUID());
    fs.mkdirSync(stage);
    try {
      if (action === 'copy') {
        const from = this.settings().workspaceRoot;
        for (const name of MANAGED_DIRS) copyTree(path.join(from, name), path.join(stage, name));
      } else {
        createLayout(stage);
        const next = normalizeSettings(stage, {});
        writeJson(path.join(next.dataRoot, 'projects.json'), []);
        persist(next);
      }
      loadWorkspace(stage, true);
      // Publish the application metadata last. Never merge two workspaces.
      for (const name of MANAGED_DIRS) {
        const dest = path.join(root, name);
        if (fs.existsSync(dest)) throw new Error('目标目录已变化，请重新选择');
        fs.renameSync(path.join(stage, name), dest);
      }
      return this.activate(root);
    } finally {
      fs.rmSync(stage, { recursive: true, force: true });
    }
  }
}
