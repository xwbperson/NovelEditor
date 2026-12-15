import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { ZipArchive } from 'archiver';
import type BetterSqlite3 from 'better-sqlite3';
import { readAppSettings } from '../app/paths';
import { openGlobalToolsDatabase } from '../db/globalConnection';

export type CultivationBackupResult = {
  fileName: string;
  filePath: string;
};

export class CultivationBackupService {
  async backup(): Promise<CultivationBackupResult> {
    const settings = readAppSettings();
    fs.mkdirSync(settings.backupExportRoot, { recursive: true });

    const database = openGlobalToolsDatabase();
    const snapshotPath = path.join(settings.backupExportRoot, `.cultivation-backup-${randomUUID()}.db`);
    const backupPath = createUniqueBackupPath(settings.backupExportRoot, `功法大全备份-${formatTimestamp(new Date())}`);

    try {
      await database.backup(snapshotPath);
      await writeBackupArchive(database, snapshotPath, backupPath);
      return {
        fileName: path.basename(backupPath),
        filePath: backupPath
      };
    } catch (error) {
      fs.rmSync(backupPath, { force: true });
      throw error;
    } finally {
      database.close();
      fs.rmSync(snapshotPath, { force: true });
    }
  }
}

async function writeBackupArchive(
  database: BetterSqlite3.Database,
  snapshotPath: string,
  backupPath: string
): Promise<void> {
  const archive = new ZipArchive({ zlib: { level: 9 } });
  const output = fs.createWriteStream(backupPath);
  const completed = new Promise<void>((resolve, reject) => {
    output.once('close', resolve);
    output.once('error', reject);
    archive.once('error', reject);
  });

  archive.pipe(output);

  const tables = readAllTables(database);
  const migrationVersion = Number(
    (
      database
        .prepare('SELECT COALESCE(MAX(version), 0) AS version FROM schema_migrations')
        .get() as { version: number }
    ).version ?? 0
  );
  const exportedAt = new Date();

  archive.append(
    toJson({
      format: 'novel-workshop-cultivation-backup',
      version: 1,
      exportedAt: exportedAt.toISOString(),
      migrationVersion,
      counts: {
        methods: tables.cultivation_methods?.length ?? 0,
        systems: tables.cultivation_systems?.length ?? 0,
        systemLevels: tables.cultivation_system_levels?.length ?? 0
      },
      tables: Object.keys(tables)
    }),
    { name: 'manifest.json' }
  );
  archive.file(snapshotPath, { name: '数据库/global-tools.db' });
  archive.append(toJson(tables), { name: '数据/全部数据.json' });

  for (const [tableName, rows] of Object.entries(tables)) {
    archive.append(toJson(rows), { name: `数据/数据表/${tableName}.json` });
  }

  archive.append(
    [
      '小说工坊功法大全备份包',
      '',
      '数据库/global-tools.db：完整 SQLite 数据库快照，用于后续恢复。',
      '数据目录：所有功法、体系、等级及关系数据的 JSON 副本。',
      '',
      `备份时间：${exportedAt.toLocaleString('zh-CN')}`
    ].join('\n'),
    { name: '备份说明.txt' }
  );

  await archive.finalize();
  await completed;
}

function readAllTables(database: BetterSqlite3.Database): Record<string, unknown[]> {
  const tableRows = database
    .prepare(
      `SELECT name
       FROM sqlite_master
       WHERE type = 'table' AND name NOT LIKE 'sqlite_%'
       ORDER BY name ASC`
    )
    .all() as Array<{ name: string }>;
  const tables: Record<string, unknown[]> = {};

  for (const { name } of tableRows) {
    const quotedName = name.replace(/"/g, '""');
    tables[name] = database.prepare(`SELECT * FROM "${quotedName}"`).all() as unknown[];
  }

  return tables;
}

function createUniqueBackupPath(directory: string, baseName: string): string {
  let suffix = 0;
  let candidate: string;

  do {
    candidate = path.join(directory, `${baseName}${suffix === 0 ? '' : `-${suffix}`}.zip`);
    suffix += 1;
  } while (fs.existsSync(candidate));

  return candidate;
}

function formatTimestamp(date: Date): string {
  const datePart = [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, '0'),
    String(date.getDate()).padStart(2, '0')
  ].join('');
  const timePart = [
    String(date.getHours()).padStart(2, '0'),
    String(date.getMinutes()).padStart(2, '0'),
    String(date.getSeconds()).padStart(2, '0')
  ].join('');
  return `${datePart}-${timePart}`;
}

function toJson(value: unknown): string {
  return `${JSON.stringify(value, null, 2)}\n`;
}
