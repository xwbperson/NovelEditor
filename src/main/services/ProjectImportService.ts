import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { pipeline } from 'node:stream/promises';
import { Open } from 'unzipper';
import type BetterSqlite3 from 'better-sqlite3';
import type { ProjectSummary } from '../../shared/types/domain';
import { getProjectDbPath, getProjectPath } from '../app/paths';
import { openProjectDatabase } from '../db/connection';
import { PROJECT_SCHEMA_VERSION } from '../db/migrate';
import { removeProjectIndex, upsertProjectIndex } from '../db/projectIndex';
import { ProjectService } from './ProjectService';
import {
  PROJECT_DATABASE_ENTRY_PATH,
  PROJECT_EXPORT_COUNT_TABLES,
  PROJECT_EXPORT_FORMAT,
  PROJECT_EXPORT_REQUIRED_TABLES,
  PROJECT_MEDIA_ENTRY_PREFIX,
  SUPPORTED_PROJECT_EXPORT_VERSIONS,
  type ProjectExportCountKey
} from './projectArchiveFormat';

const MAX_IMPORT_ENTRY_COUNT = 20_000;
const MAX_IMPORT_SIZE = 4 * 1024 * 1024 * 1024;

type ImportManifest = {
  format?: unknown;
  version?: unknown;
  schemaVersion?: unknown;
  requiredTables?: unknown;
  counts?: unknown;
};

type ImportedProjectRecord = {
  id: string;
  created_at: string;
};

export class ProjectImportService {
  constructor(private readonly projectService: ProjectService) {}

  async importProject(archivePath: string): Promise<ProjectSummary> {
    const archive = await Open.file(archivePath);
    validateArchiveSize(archive.files);

    const manifestEntry = archive.files.find((entry) => normalizeArchivePath(entry.path) === 'manifest.json');
    const databaseEntry = archive.files.find(
      (entry) => normalizeArchivePath(entry.path) === PROJECT_DATABASE_ENTRY_PATH && entry.type === 'File'
    );

    if (!manifestEntry || !databaseEntry) {
      throw new Error('所选文件不是完整的小说工坊项目导出包');
    }

    const manifest = parseManifest(await manifestEntry.buffer());
    if (
      manifest.format !== PROJECT_EXPORT_FORMAT ||
      typeof manifest.version !== 'number' ||
      !SUPPORTED_PROJECT_EXPORT_VERSIONS.has(manifest.version)
    ) {
      throw new Error('项目导出包格式或版本不受支持');
    }
    validateManifestCompatibility(manifest);

    return this.publish(manifest, async temporaryProjectPath => {
      await pipeline(databaseEntry.stream(), fs.createWriteStream(getProjectDbPath(temporaryProjectPath)));
      await extractMediaFiles(archive.files, temporaryProjectPath);
    });
  }

  async restoreSnapshot(snapshot: string, originalPath: string): Promise<ProjectSummary> {
    return this.publish({ version: 1 }, async temporaryProjectPath => {
      fs.copyFileSync(snapshot, getProjectDbPath(temporaryProjectPath), fs.constants.COPYFILE_EXCL);
      const media = path.join(originalPath, 'media');
      if (fs.existsSync(media)) {
        fs.cpSync(media, path.join(temporaryProjectPath, 'media'), {
          recursive: true, filter: source => !fs.lstatSync(source).isSymbolicLink()
        });
      }
    });
  }

  private async publish(manifest: ImportManifest, prepare: (dir: string) => Promise<void>): Promise<ProjectSummary> {
    const projectId = randomUUID();
    const finalProjectPath = getProjectPath(projectId);
    const temporaryProjectPath = getProjectPath(`${projectId}.importing`);
    const now = new Date().toISOString();
    let movedToFinalPath = false;
    let projectIndexUpdated = false;

    if (fs.existsSync(finalProjectPath) || fs.existsSync(temporaryProjectPath)) {
      throw new Error('无法创建导入项目目录，请重试');
    }

    fs.mkdirSync(temporaryProjectPath, { recursive: true });

    try {
      await prepare(temporaryProjectPath);
      ensureProjectDirectories(temporaryProjectPath);

      const importedRecord = rewriteProjectId(temporaryProjectPath, projectId, now, manifest);
      fs.renameSync(temporaryProjectPath, finalProjectPath);
      movedToFinalPath = true;

      upsertProjectIndex({
        id: projectId,
        projectPath: finalProjectPath,
        createdAt: importedRecord.created_at || now,
        updatedAt: now
      });
      projectIndexUpdated = true;

      return this.projectService.getProjectSummary(projectId);
    } catch (error) {
      if (projectIndexUpdated) {
        removeProjectIndex(projectId);
      }
      fs.rmSync(temporaryProjectPath, { recursive: true, force: true });
      if (movedToFinalPath) {
        fs.rmSync(finalProjectPath, { recursive: true, force: true });
      }
      throw error;
    }
  }
}

function rewriteProjectId(
  projectPath: string,
  newProjectId: string,
  now: string,
  manifest: ImportManifest
): ImportedProjectRecord {
  const db = openProjectDatabase(projectPath);
  try {
    const projects = db.prepare('SELECT id, created_at FROM projects').all() as ImportedProjectRecord[];
    if (projects.length !== 1 || !projects[0]) {
      throw new Error('项目数据库中的项目信息无效');
    }

    const importedProject = projects[0];
    validateImportedDatabase(db, manifest);
    db.pragma('foreign_keys = OFF');
    const rewrite = db.transaction(() => {
      const tables = db
        .prepare(
          `SELECT name
           FROM sqlite_master
           WHERE type = 'table' AND name NOT LIKE 'sqlite_%'`
        )
        .all() as Array<{ name: string }>;

      for (const table of tables) {
        if (table.name === 'projects' || !hasColumn(db, table.name, 'project_id')) {
          continue;
        }

        const tableName = quoteIdentifier(table.name);
        db.prepare(`UPDATE ${tableName} SET project_id = ? WHERE project_id = ?`).run(newProjectId, importedProject.id);
      }

      db.prepare('UPDATE projects SET id = ?, updated_at = ? WHERE id = ?').run(newProjectId, now, importedProject.id);
    });

    rewrite();
    db.pragma('foreign_keys = ON');

    const foreignKeyErrors = db.pragma('foreign_key_check') as unknown[];
    if (foreignKeyErrors.length > 0) {
      throw new Error('项目数据库关系校验失败，无法导入');
    }

    return importedProject;
  } finally {
    db.close();
  }
}

async function extractMediaFiles(
  entries: Awaited<ReturnType<typeof Open.file>>['files'],
  projectPath: string
): Promise<void> {
  const mediaRoot = path.resolve(projectPath, 'media');

  for (const entry of entries) {
    const archiveEntryPath = normalizeArchivePath(entry.path);
    if (entry.type !== 'File' || !archiveEntryPath.startsWith(PROJECT_MEDIA_ENTRY_PREFIX)) {
      continue;
    }

    const relativePath = archiveEntryPath.slice(PROJECT_MEDIA_ENTRY_PREFIX.length);
    if (!relativePath) {
      continue;
    }

    const targetPath = path.resolve(mediaRoot, ...relativePath.split('/'));
    if (!isPathInside(mediaRoot, targetPath)) {
      throw new Error('项目包中包含不安全的媒体文件路径');
    }

    fs.mkdirSync(path.dirname(targetPath), { recursive: true });
    await pipeline(entry.stream(), fs.createWriteStream(targetPath));
  }
}

function ensureProjectDirectories(projectPath: string): void {
  for (const directory of [
    'media/covers',
    'media/avatars',
    'media/attachments',
    'exports',
    'backups',
    'temp'
  ]) {
    fs.mkdirSync(path.join(projectPath, directory), { recursive: true });
  }
}

function validateArchiveSize(entries: Awaited<ReturnType<typeof Open.file>>['files']): void {
  if (entries.length > MAX_IMPORT_ENTRY_COUNT) {
    throw new Error('项目导出包包含的文件数量过多');
  }

  const totalSize = entries.reduce((total, entry) => total + Number(entry.uncompressedSize || 0), 0);
  if (totalSize > MAX_IMPORT_SIZE) {
    throw new Error('项目导出包过大，无法导入');
  }
}

function parseManifest(buffer: Buffer): ImportManifest {
  try {
    return JSON.parse(buffer.toString('utf8')) as ImportManifest;
  } catch {
    throw new Error('项目导出包清单损坏');
  }
}

function validateManifestCompatibility(manifest: ImportManifest): void {
  if (manifest.version === 1) {
    return;
  }

  if (
    !Number.isInteger(manifest.schemaVersion) ||
    Number(manifest.schemaVersion) < 1
  ) {
    throw new Error('项目导出包缺少有效的数据库版本信息');
  }
  if (Number(manifest.schemaVersion) > PROJECT_SCHEMA_VERSION) {
    throw new Error('项目导出包来自更高版本的小说工坊，请升级软件后再导入');
  }

  if (
    !Array.isArray(manifest.requiredTables) ||
    !manifest.requiredTables.every((tableName) => typeof tableName === 'string')
  ) {
    throw new Error('项目导出包缺少数据表清单');
  }
  const declaredTables = new Set(manifest.requiredTables);
  const missingDeclarations = PROJECT_EXPORT_REQUIRED_TABLES.filter(
    (tableName) => !declaredTables.has(tableName)
  );
  if (missingDeclarations.length > 0) {
    throw new Error(`项目导出包的数据表清单不完整：${missingDeclarations.join('、')}`);
  }

  if (!manifest.counts || typeof manifest.counts !== 'object' || Array.isArray(manifest.counts)) {
    throw new Error('项目导出包缺少模块数量清单');
  }
  const counts = manifest.counts as Record<string, unknown>;
  const invalidCountKeys = Object.keys(PROJECT_EXPORT_COUNT_TABLES).filter(
    (key) => !Number.isInteger(counts[key]) || Number(counts[key]) < 0
  );
  if (invalidCountKeys.length > 0) {
    throw new Error(`项目导出包的模块数量清单无效：${invalidCountKeys.join('、')}`);
  }
}

function validateImportedDatabase(db: BetterSqlite3.Database, manifest: ImportManifest): void {
  if (manifest.version === 1) {
    return;
  }

  const existingTables = new Set(
    (
      db
        .prepare(
          `SELECT name
           FROM sqlite_master
           WHERE type = 'table' AND name NOT LIKE 'sqlite_%'`
        )
        .all() as Array<{ name: string }>
    ).map((table) => table.name)
  );
  const missingTables = PROJECT_EXPORT_REQUIRED_TABLES.filter(
    (tableName) => !existingTables.has(tableName)
  );
  if (missingTables.length > 0) {
    throw new Error(`项目数据库缺少必要数据表：${missingTables.join('、')}`);
  }

  const migratedVersion = (
    db.prepare('SELECT COALESCE(MAX(version), 0) AS version FROM schema_migrations').get() as {
      version: number;
    }
  ).version;
  if (migratedVersion < Number(manifest.schemaVersion)) {
    throw new Error('项目数据库版本与导出清单不一致');
  }

  const expectedCounts = manifest.counts as Record<ProjectExportCountKey, number>;
  const mismatches: string[] = [];
  for (const [countKey, tableName] of Object.entries(PROJECT_EXPORT_COUNT_TABLES) as Array<
    [ProjectExportCountKey, string]
  >) {
    const actualCount = (
      db.prepare(`SELECT COUNT(*) AS count FROM ${quoteIdentifier(tableName)}`).get() as {
        count: number;
      }
    ).count;
    if (actualCount !== expectedCounts[countKey]) {
      mismatches.push(`${countKey}（清单 ${expectedCounts[countKey]}，数据库 ${actualCount}）`);
    }
  }

  if (mismatches.length > 0) {
    throw new Error(`项目导出包数据不完整：${mismatches.join('；')}`);
  }
}

function normalizeArchivePath(value: string): string {
  return value.replace(/\\/g, '/').replace(/^\/+/, '');
}

function quoteIdentifier(value: string): string {
  return `"${value.replace(/"/g, '""')}"`;
}

function hasColumn(db: BetterSqlite3.Database, tableName: string, columnName: string): boolean {
  const columns = db.prepare(`PRAGMA table_info(${quoteIdentifier(tableName)})`).all() as Array<{ name: string }>;
  return columns.some((column) => column.name === columnName);
}

function isPathInside(parentPath: string, childPath: string): boolean {
  const relativePath = path.relative(parentPath, childPath);
  return relativePath.length > 0 && !relativePath.startsWith('..') && !path.isAbsolute(relativePath);
}
