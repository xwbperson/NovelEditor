import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import { ZipArchive } from 'archiver';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { migrateGlobalToolsDb } from '../src/main/db/migrateGlobalTools';

const testState = vi.hoisted(() => ({
  localDatabasePath: '',
  temporaryRoot: ''
}));

vi.mock('../src/main/app/paths', () => ({
  readAppSettings: () => ({
    backupExportRoot: testState.temporaryRoot
  })
}));

vi.mock('../src/main/db/globalConnection', async () => {
  const { default: SqliteDatabase } = await import('better-sqlite3');
  return {
    openGlobalToolsDatabase: () => {
      const database = new SqliteDatabase(testState.localDatabasePath);
      database.pragma('foreign_keys = ON');
      return database;
    }
  };
});

import { CultivationImportService } from '../src/main/services/CultivationImportService';

describe.runIf(Boolean(process.versions.electron))('CultivationImportService', () => {
  beforeEach(() => {
    testState.temporaryRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'cultivation-import-'));
    testState.localDatabasePath = path.join(testState.temporaryRoot, 'local.db');
    withDatabase(testState.localDatabasePath, migrateGlobalToolsDb);
  });

  afterEach(() => {
    fs.rmSync(testState.temporaryRoot, { recursive: true, force: true });
  });

  it('overwrites same-name data, adds new data, and retains unrelated local data', async () => {
    seedSystem(testState.localDatabasePath, 'local-system', '修真体系', '旧境界');
    seedSystem(testState.localDatabasePath, 'untouched-system', '炼体体系', '铜皮');
    seedMethod(testState.localDatabasePath, 'local-method', '火诀', '本地旧内容', '修真体系');
    seedMethod(testState.localDatabasePath, 'untouched-method', '本地秘术', '应保留', '炼体体系');

    const sourcePath = path.join(testState.temporaryRoot, 'source.db');
    withDatabase(sourcePath, migrateGlobalToolsDb);
    seedSystem(sourcePath, 'source-system', '修真体系', '筑基');
    seedSystem(sourcePath, 'new-system', '剑道体系', '剑心');
    seedMethod(sourcePath, 'source-method', '火诀', '备份新内容', '修真体系');
    seedMethod(sourcePath, 'new-method', '剑诀', '新增内容', '剑道体系');

    const archivePath = await createBackupArchive(testState.temporaryRoot, sourcePath);
    const backup = vi.fn().mockResolvedValue({
      fileName: 'safety.zip',
      filePath: path.join(testState.temporaryRoot, 'safety.zip')
    });
    const service = new CultivationImportService({ backup } as never);

    const result = await service.importBackup(archivePath);

    expect(result).toMatchObject({
      methodsAdded: 1,
      methodsOverwritten: 1,
      systemsAdded: 1,
      systemsOverwritten: 1
    });
    expect(backup).toHaveBeenCalledOnce();

    withDatabase(testState.localDatabasePath, (database) => {
      const methods = database
        .prepare('SELECT id, name, description, system FROM cultivation_methods ORDER BY name')
        .all();
      expect(methods).toHaveLength(3);
      expect(methods).toEqual(
        expect.arrayContaining([
          { id: 'local-method', name: '火诀', description: '备份新内容', system: '修真体系' },
          { id: 'untouched-method', name: '本地秘术', description: '应保留', system: '炼体体系' },
          { id: expect.any(String), name: '剑诀', description: '新增内容', system: '剑道体系' }
        ])
      );

      const levels = database
        .prepare(
          `SELECT systems.name AS systemName, levels.name AS levelName
           FROM cultivation_system_levels levels
           JOIN cultivation_systems systems ON systems.id = levels.system_id
           ORDER BY systems.name`
        )
        .all();
      expect(levels).toEqual([
        { systemName: '修真体系', levelName: '筑基' },
        { systemName: '剑道体系', levelName: '剑心' },
        { systemName: '炼体体系', levelName: '铜皮' }
      ]);
    });
  });

  it('rejects damaged JSON before creating a safety backup or changing local data', async () => {
    seedMethod(testState.localDatabasePath, 'local-method', '火诀', '本地旧内容', '');

    const sourcePath = path.join(testState.temporaryRoot, 'damaged-source.db');
    withDatabase(sourcePath, createNullableImportSchema);
    seedMethod(sourcePath, 'source-method', '火诀', '不应导入', '');

    const archivePath = await createBackupArchive(testState.temporaryRoot, sourcePath, 'damaged.zip');
    const backup = vi.fn();
    const service = new CultivationImportService({ backup } as never);

    await expect(service.importBackup(archivePath)).rejects.toThrow('属性标签数据损坏');
    expect(backup).not.toHaveBeenCalled();

    withDatabase(testState.localDatabasePath, (database) => {
      expect(
        database.prepare('SELECT description FROM cultivation_methods WHERE id = ?').get('local-method')
      ).toEqual({ description: '本地旧内容' });
    });
  });
});

function withDatabase(databasePath: string, action: (database: Database.Database) => void): void {
  const database = new Database(databasePath);
  try {
    action(database);
  } finally {
    database.close();
  }
}

function seedSystem(databasePath: string, id: string, name: string, levelName: string): void {
  const now = new Date().toISOString();
  withDatabase(databasePath, (database) => {
    database
      .prepare(
        `INSERT INTO cultivation_systems (id, name, sort_order, created_at, updated_at)
         VALUES (?, ?, 0, ?, ?)`
      )
      .run(id, name, now, now);
    database
      .prepare(
        `INSERT INTO cultivation_system_levels (
           id, system_id, name, description, sort_order, created_at, updated_at
         ) VALUES (?, ?, ?, '', 0, ?, ?)`
      )
      .run(`${id}-level`, id, levelName, now, now);
  });
}

function seedMethod(
  databasePath: string,
  id: string,
  name: string,
  description: string,
  system: string
): void {
  const now = new Date().toISOString();
  withDatabase(databasePath, (database) => {
    database
      .prepare(
        `INSERT INTO cultivation_methods (
           id, name, description, system, created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?)`
      )
      .run(id, name, description, system, now, now);
  });
}

function createNullableImportSchema(database: Database.Database): void {
  database.exec(`
    CREATE TABLE cultivation_methods (
      id TEXT,
      name TEXT,
      description TEXT DEFAULT '',
      background TEXT DEFAULT '',
      type TEXT DEFAULT '',
      status TEXT DEFAULT '',
      system TEXT DEFAULT '',
      grade TEXT DEFAULT '',
      effects TEXT DEFAULT '',
      side_effects TEXT DEFAULT '',
      acquisition TEXT DEFAULT '',
      remark TEXT DEFAULT '',
      creator TEXT DEFAULT '',
      first_practitioner TEXT DEFAULT '',
      sect TEXT DEFAULT '',
      family TEXT DEFAULT '',
      region TEXT DEFAULT '',
      heritage_system TEXT DEFAULT '',
      is_lost INTEGER DEFAULT 0,
      is_disabled INTEGER DEFAULT 0,
      favorite INTEGER DEFAULT 0,
      cover_image TEXT,
      tags_json TEXT DEFAULT NULL,
      conditions_json TEXT DEFAULT '[]',
      ranks_json TEXT DEFAULT '[]',
      relations_json TEXT DEFAULT '[]',
      users_json TEXT DEFAULT '[]',
      custom_fields_json TEXT DEFAULT '[]',
      stages_json TEXT DEFAULT '[]',
      created_at TEXT,
      updated_at TEXT
    );
    CREATE TABLE cultivation_systems (
      id TEXT,
      name TEXT,
      sort_order INTEGER,
      created_at TEXT,
      updated_at TEXT
    );
    CREATE TABLE cultivation_system_levels (
      id TEXT,
      system_id TEXT,
      name TEXT,
      description TEXT,
      sort_order INTEGER,
      created_at TEXT,
      updated_at TEXT
    );
  `);
}

async function createBackupArchive(
  directory: string,
  databasePath: string,
  fileName = 'backup.zip'
): Promise<string> {
  const archivePath = path.join(directory, fileName);
  const archive = new ZipArchive({ zlib: { level: 1 } });
  const output = fs.createWriteStream(archivePath);
  const completed = new Promise<void>((resolve, reject) => {
    output.once('close', resolve);
    output.once('error', reject);
    archive.once('error', reject);
  });

  archive.pipe(output);
  archive.append(
    JSON.stringify({
      format: 'novel-workshop-cultivation-backup',
      version: 1
    }),
    { name: 'manifest.json' }
  );
  archive.file(databasePath, { name: '数据库/global-tools.db' });
  await archive.finalize();
  await completed;
  return archivePath;
}
