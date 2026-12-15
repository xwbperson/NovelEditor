import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { pipeline } from 'node:stream/promises';
import Database from 'better-sqlite3';
import type BetterSqlite3 from 'better-sqlite3';
import { Open } from 'unzipper';
import { readAppSettings } from '../app/paths';
import { openGlobalToolsDatabase } from '../db/globalConnection';
import { CultivationBackupService } from './CultivationBackupService';

const BACKUP_FORMAT = 'novel-workshop-cultivation-backup';
const DATABASE_ENTRY_PATH = '数据库/global-tools.db';
const MAX_BACKUP_ENTRY_COUNT = 5_000;
const MAX_BACKUP_SIZE = 2 * 1024 * 1024 * 1024;

type BackupManifest = {
  format?: unknown;
  version?: unknown;
};

type MethodRow = {
  id: string;
  name: string;
  description?: string | null;
  background?: string | null;
  type?: string | null;
  status?: string | null;
  system?: string | null;
  grade?: string | null;
  effects?: string | null;
  side_effects?: string | null;
  acquisition?: string | null;
  remark?: string | null;
  creator?: string | null;
  first_practitioner?: string | null;
  sect?: string | null;
  family?: string | null;
  region?: string | null;
  heritage_system?: string | null;
  is_lost?: number | null;
  is_disabled?: number | null;
  favorite?: number | null;
  cover_image?: string | null;
  tags_json?: string | null;
  conditions_json?: string | null;
  ranks_json?: string | null;
  relations_json?: string | null;
  users_json?: string | null;
  custom_fields_json?: string | null;
  stages_json?: string | null;
  created_at?: string | null;
  updated_at?: string | null;
};

type SystemRow = {
  id: string;
  name: string;
  sort_order?: number | null;
  created_at?: string | null;
  updated_at?: string | null;
};

type SystemLevelRow = {
  id: string;
  system_id: string;
  name?: string | null;
  description?: string | null;
  sort_order?: number | null;
  created_at?: string | null;
  updated_at?: string | null;
};

export type CultivationImportResult = {
  imported: boolean;
  methodsAdded: number;
  methodsOverwritten: number;
  methodsSkipped: number;
  systemsAdded: number;
  systemsOverwritten: number;
  systemsSkipped: number;
  safetyBackupPath?: string;
};

export class CultivationImportService {
  constructor(private readonly backupService: CultivationBackupService) {}

  async importBackup(archivePath: string): Promise<CultivationImportResult> {
    const archive = await Open.file(archivePath);
    validateArchiveSize(archive.files);

    const manifestEntry = archive.files.find((entry) => normalizeArchivePath(entry.path) === 'manifest.json');
    const databaseEntry = archive.files.find(
      (entry) => normalizeArchivePath(entry.path) === DATABASE_ENTRY_PATH && entry.type === 'File'
    );
    if (!manifestEntry || !databaseEntry) {
      throw new Error('所选文件不是完整的功法大全备份包');
    }

    const manifest = parseManifest(await manifestEntry.buffer());
    if (manifest.format !== BACKUP_FORMAT || manifest.version !== 1) {
      throw new Error('功法大全备份包格式或版本不受支持');
    }

    const settings = readAppSettings();
    fs.mkdirSync(settings.backupExportRoot, { recursive: true });
    const temporaryDatabasePath = path.join(
      settings.backupExportRoot,
      `.cultivation-import-${randomUUID()}.db`
    );

    try {
      await pipeline(databaseEntry.stream(), fs.createWriteStream(temporaryDatabasePath));
      const source = new Database(temporaryDatabasePath, { readonly: true, fileMustExist: true });
      try {
        validateSourceDatabase(source);
        const sourceMethods = source.prepare('SELECT * FROM cultivation_methods').all() as MethodRow[];
        const sourceSystems = source.prepare('SELECT * FROM cultivation_systems').all() as SystemRow[];
        const sourceLevels = source.prepare('SELECT * FROM cultivation_system_levels').all() as SystemLevelRow[];

        assertNoDuplicateNames(sourceMethods, '备份中存在重复功法名');
        assertNoDuplicateNames(sourceSystems, '备份中存在重复体系名');
        validateSourceContent(sourceMethods, sourceSystems, sourceLevels);
        validateLocalNames();

        const safetyBackup = await this.backupService.backup();
        const result = mergeIntoLocalDatabase(sourceMethods, sourceSystems, sourceLevels);
        return {
          imported: true,
          ...result,
          safetyBackupPath: safetyBackup.filePath
        };
      } finally {
        source.close();
      }
    } finally {
      fs.rmSync(temporaryDatabasePath, { force: true });
    }
  }
}

function validateLocalNames(): void {
  const database = openGlobalToolsDatabase();
  try {
    const methods = database.prepare('SELECT id, name FROM cultivation_methods').all() as MethodRow[];
    const systems = database.prepare('SELECT id, name FROM cultivation_systems').all() as SystemRow[];
    assertNoDuplicateNames(methods, '本地存在重复功法名，请先修改重名功法');
    assertNoDuplicateNames(systems, '本地存在重复体系名，请先修改重名体系');
  } finally {
    database.close();
  }
}

function mergeIntoLocalDatabase(
  sourceMethods: MethodRow[],
  sourceSystems: SystemRow[],
  sourceLevels: SystemLevelRow[]
): Omit<CultivationImportResult, 'imported' | 'safetyBackupPath'> {
  const database = openGlobalToolsDatabase();
  try {
    const now = new Date().toISOString();
    const result = {
      methodsAdded: 0,
      methodsOverwritten: 0,
      methodsSkipped: 0,
      systemsAdded: 0,
      systemsOverwritten: 0,
      systemsSkipped: 0
    };

    const merge = database.transaction(() => {
      const localSystems = database.prepare('SELECT * FROM cultivation_systems').all() as SystemRow[];
      const localMethods = database.prepare('SELECT * FROM cultivation_methods').all() as MethodRow[];
      const localSystemByName = mapByNormalizedName(localSystems);
      const localMethodByName = mapByNormalizedName(localMethods);
      const sourceLevelsBySystem = groupLevelsBySystem(sourceLevels);
      const systemNameRemap = new Map<string, string>();
      let nextSystemOrder =
        Math.max(-1, ...localSystems.map((system) => Number(system.sort_order ?? -1))) + 1;

      const updateSystem = database.prepare(
        `UPDATE cultivation_systems
         SET updated_at = ?
         WHERE id = ?`
      );
      const insertSystem = database.prepare(
        `INSERT INTO cultivation_systems (id, name, sort_order, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?)`
      );
      const deleteSystemLevels = database.prepare(
        'DELETE FROM cultivation_system_levels WHERE system_id = ?'
      );
      const insertSystemLevel = database.prepare(
        `INSERT INTO cultivation_system_levels (
           id, system_id, name, description, sort_order, created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?)`
      );

      for (const sourceSystem of sourceSystems) {
        const sourceName = clean(sourceSystem.name);
        const nameKey = normalizeName(sourceName);
        if (!nameKey) {
          result.systemsSkipped += 1;
          continue;
        }

        const existing = localSystemByName.get(nameKey);
        const targetId = existing?.id ?? randomUUID();
        const targetName = existing ? clean(existing.name) : sourceName;
        systemNameRemap.set(nameKey, targetName);

        if (existing) {
          updateSystem.run(now, targetId);
          result.systemsOverwritten += 1;
        } else {
          insertSystem.run(
            targetId,
            targetName,
            nextSystemOrder,
            sourceSystem.created_at || now,
            now
          );
          nextSystemOrder += 1;
          result.systemsAdded += 1;
        }

        deleteSystemLevels.run(targetId);
        const levels = (sourceLevelsBySystem.get(sourceSystem.id) ?? []).sort(
          (left, right) => Number(left.sort_order ?? 0) - Number(right.sort_order ?? 0)
        );
        levels.forEach((level, levelIndex) => {
          insertSystemLevel.run(
            randomUUID(),
            targetId,
            clean(level.name),
            clean(level.description),
            levelIndex,
            level.created_at || now,
            now
          );
        });
      }

      const methodNameRemap = new Map<string, string>();
      for (const sourceMethod of sourceMethods) {
        const sourceName = clean(sourceMethod.name);
        const nameKey = normalizeName(sourceName);
        if (!nameKey) {
          continue;
        }
        methodNameRemap.set(nameKey, clean(localMethodByName.get(nameKey)?.name) || sourceName);
      }

      const updateMethod = database.prepare(
        `UPDATE cultivation_methods
         SET description = ?, background = ?, type = ?, status = ?, system = ?, grade = ?,
             effects = ?, side_effects = ?, acquisition = ?, remark = ?, creator = ?,
             first_practitioner = ?, sect = ?, family = ?, region = ?, heritage_system = ?,
             is_lost = ?, is_disabled = ?, favorite = ?, cover_image = ?, tags_json = ?,
             conditions_json = ?, ranks_json = ?, relations_json = ?, users_json = ?,
             custom_fields_json = ?, stages_json = ?, updated_at = ?
         WHERE id = ?`
      );
      const insertMethod = database.prepare(
        `INSERT INTO cultivation_methods (
           id, name, description, background, type, status, system, grade,
           effects, side_effects, acquisition, remark, creator, first_practitioner,
           sect, family, region, heritage_system, is_lost, is_disabled, favorite,
           cover_image, tags_json, conditions_json, ranks_json, relations_json, users_json,
           custom_fields_json, stages_json, created_at, updated_at
         ) VALUES (
           ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?,
           ?, ?, ?, ?, ?, ?, ?, ?, ?, ?
         )`
      );

      for (const sourceMethod of sourceMethods) {
        const sourceName = clean(sourceMethod.name);
        const nameKey = normalizeName(sourceName);
        if (!nameKey) {
          result.methodsSkipped += 1;
          continue;
        }

        const existing = localMethodByName.get(nameKey);
        const values = methodValues(sourceMethod, systemNameRemap, methodNameRemap, now);
        if (existing) {
          updateMethod.run(...values, existing.id);
          result.methodsOverwritten += 1;
        } else {
          insertMethod.run(
            randomUUID(),
            sourceName,
            ...values.slice(0, -1),
            sourceMethod.created_at || now,
            now
          );
          result.methodsAdded += 1;
        }
      }
    });

    merge();
    return result;
  } finally {
    database.close();
  }
}

function methodValues(
  method: MethodRow,
  systemNameRemap: Map<string, string>,
  methodNameRemap: Map<string, string>,
  now: string
): unknown[] {
  return [
    clean(method.description),
    clean(method.background),
    clean(method.type),
    clean(method.status),
    remapName(method.system, systemNameRemap),
    clean(method.grade),
    clean(method.effects),
    clean(method.side_effects),
    clean(method.acquisition),
    clean(method.remark),
    clean(method.creator),
    clean(method.first_practitioner),
    clean(method.sect),
    clean(method.family),
    clean(method.region),
    remapName(method.heritage_system, systemNameRemap),
    method.is_lost ? 1 : 0,
    method.is_disabled ? 1 : 0,
    method.favorite ? 1 : 0,
    method.cover_image ?? null,
    normalizeJsonArray(method.tags_json, '属性标签'),
    normalizeJsonArray(method.conditions_json, '修炼条件'),
    normalizeJsonArray(method.ranks_json, '排名'),
    remapRelations(method.relations_json, methodNameRemap),
    normalizeJsonArray(method.users_json, '使用者'),
    normalizeJsonArray(method.custom_fields_json, '自定义字段'),
    normalizeJsonArray(method.stages_json, '修炼阶段'),
    now
  ];
}

function remapRelations(value: string | null | undefined, nameMap: Map<string, string>): string {
  const relations = parseJsonArray(value, '功法关系').map((relation) => {
    if (!relation || typeof relation !== 'object') {
      return relation;
    }
    const item = relation as Record<string, unknown>;
    return {
      ...item,
      left: remapName(item.left, nameMap),
      relation: clean(item.relation),
      right: remapName(item.right, nameMap)
    };
  });
  return JSON.stringify(relations);
}

function remapName(value: unknown, nameMap: Map<string, string>): string {
  const cleaned = clean(value);
  return nameMap.get(normalizeName(cleaned)) ?? cleaned;
}

function mapByNormalizedName<T extends { name: string }>(rows: T[]): Map<string, T> {
  const result = new Map<string, T>();
  for (const row of rows) {
    const key = normalizeName(row.name);
    if (key) {
      result.set(key, row);
    }
  }
  return result;
}

function groupLevelsBySystem(levels: SystemLevelRow[]): Map<string, SystemLevelRow[]> {
  const result = new Map<string, SystemLevelRow[]>();
  for (const level of levels) {
    result.set(level.system_id, [...(result.get(level.system_id) ?? []), level]);
  }
  return result;
}

function assertNoDuplicateNames<T extends { name: string }>(rows: T[], message: string): void {
  const names = new Map<string, string>();
  for (const row of rows) {
    const key = normalizeName(row.name);
    if (!key) {
      continue;
    }
    const existing = names.get(key);
    if (existing) {
      throw new Error(`${message}：“${existing}”与“${clean(row.name)}”`);
    }
    names.set(key, clean(row.name));
  }
}

function validateSourceContent(
  methods: MethodRow[],
  systems: SystemRow[],
  levels: SystemLevelRow[]
): void {
  for (const method of methods) {
    const methodLabel = clean(method.name) ? `功法“${clean(method.name)}”的` : '未命名功法的';
    parseJsonArray(method.tags_json, `${methodLabel}属性标签`);
    parseJsonArray(method.conditions_json, `${methodLabel}修炼条件`);
    parseJsonArray(method.ranks_json, `${methodLabel}排名`);
    parseJsonArray(method.relations_json, `${methodLabel}功法关系`);
    parseJsonArray(method.users_json, `${methodLabel}使用者`);
    parseJsonArray(method.custom_fields_json, `${methodLabel}自定义字段`);
    parseJsonArray(method.stages_json, `${methodLabel}修炼阶段`);
  }

  const systemIds = new Set(systems.map((system) => system.id));
  const orphanLevel = levels.find((level) => !systemIds.has(level.system_id));
  if (orphanLevel) {
    throw new Error(`备份中的体系等级“${clean(orphanLevel.name) || '未命名等级'}”找不到所属体系`);
  }
}

function validateSourceDatabase(database: BetterSqlite3.Database): void {
  const requiredColumns: Record<string, string[]> = {
    cultivation_methods: [
      'id',
      'name',
      'description',
      'background',
      'type',
      'status',
      'system',
      'grade',
      'effects',
      'side_effects',
      'acquisition',
      'remark',
      'creator',
      'first_practitioner',
      'sect',
      'family',
      'region',
      'heritage_system',
      'is_lost',
      'is_disabled',
      'favorite',
      'cover_image',
      'tags_json',
      'conditions_json',
      'ranks_json',
      'relations_json',
      'users_json',
      'custom_fields_json',
      'stages_json',
      'created_at',
      'updated_at'
    ],
    cultivation_systems: ['id', 'name', 'sort_order', 'created_at', 'updated_at'],
    cultivation_system_levels: [
      'id',
      'system_id',
      'name',
      'description',
      'sort_order',
      'created_at',
      'updated_at'
    ]
  };

  for (const [tableName, columns] of Object.entries(requiredColumns)) {
    const exists = database
      .prepare(`SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?`)
      .get(tableName);
    if (!exists) {
      throw new Error('功法大全备份数据库结构不完整');
    }

    const availableColumns = new Set(
      (
        database
          .prepare(`PRAGMA table_info("${tableName.replace(/"/g, '""')}")`)
          .all() as Array<{ name: string }>
      ).map((column) => column.name)
    );
    if (columns.some((column) => !availableColumns.has(column))) {
      throw new Error(`功法大全备份数据库缺少必要字段：${tableName}`);
    }
  }
}

function validateArchiveSize(entries: Awaited<ReturnType<typeof Open.file>>['files']): void {
  if (entries.length > MAX_BACKUP_ENTRY_COUNT) {
    throw new Error('功法大全备份包包含的文件数量过多');
  }
  const totalSize = entries.reduce((total, entry) => total + Number(entry.uncompressedSize || 0), 0);
  if (totalSize > MAX_BACKUP_SIZE) {
    throw new Error('功法大全备份包过大，无法导入');
  }
}

function parseManifest(buffer: Buffer): BackupManifest {
  try {
    return JSON.parse(buffer.toString('utf8')) as BackupManifest;
  } catch {
    throw new Error('功法大全备份清单损坏');
  }
}

function parseJsonArray(value: string | null | undefined, label: string): unknown[] {
  if (typeof value !== 'string') {
    throw new Error(`备份中的${label}数据损坏，已取消导入`);
  }

  try {
    const parsed = JSON.parse(value) as unknown;
    if (!Array.isArray(parsed)) {
      throw new Error();
    }
    return parsed;
  } catch {
    throw new Error(`备份中的${label}数据损坏，已取消导入`);
  }
}

function normalizeJsonArray(value: string | null | undefined, label: string): string {
  return JSON.stringify(parseJsonArray(value, label));
}

function normalizeName(value: unknown): string {
  return clean(value)
    .normalize('NFKC')
    .replace(/\s+/gu, ' ')
    .toLocaleLowerCase('zh-CN');
}

function clean(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function normalizeArchivePath(value: string): string {
  return value.replace(/\\/g, '/').replace(/^\/+/, '');
}
