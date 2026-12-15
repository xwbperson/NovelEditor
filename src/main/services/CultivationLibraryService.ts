import { randomUUID } from 'node:crypto';
import { getGlobalToolsDbPath } from '../app/paths';
import { withGlobalToolsDatabase } from '../db/globalConnection';
import type {
  CultivationCustomField,
  CultivationLibraryMeta,
  CultivationMethodDetail,
  CultivationMethodSummary,
  CultivationRank,
  CultivationRelation,
  CultivationStage,
  CultivationSystem,
  CultivationSystemLevel,
  CultivationUser
} from '../../shared/types/domain';
import type {
  ListCultivationMethodsInput,
  SaveCultivationSystemsInput,
  UpdateCultivationMethodInput
} from '../../shared/types/api';
import { DomainError } from './errors';

type CultivationMethodRow = {
  id: string;
  name: string;
  description: string;
  background: string;
  type: string;
  status: string;
  system: string;
  grade: string;
  effects: string;
  side_effects: string;
  acquisition: string;
  remark: string;
  creator: string;
  first_practitioner: string;
  sect: string;
  family: string;
  region: string;
  heritage_system: string;
  is_lost: number;
  is_disabled: number;
  favorite: number;
  cover_image?: string | null;
  tags_json: string;
  conditions_json: string;
  ranks_json: string;
  relations_json?: string;
  users_json: string;
  custom_fields_json: string;
  stages_json: string;
  created_at: string;
  updated_at: string;
};

type CultivationSystemRow = {
  id: string;
  name: string;
  sort_order: number;
};

type CultivationSystemLevelRow = {
  id: string;
  system_id: string;
  name: string;
  description: string;
  sort_order: number;
};

export class CultivationLibraryService {
  meta(): CultivationLibraryMeta {
    return withGlobalToolsDatabase((db) => {
      const row = db
        .prepare('SELECT COALESCE(MAX(version), 0) AS version FROM schema_migrations')
        .get() as { version: number };

      return {
        databasePath: getGlobalToolsDbPath(),
        migrationVersion: Number(row.version ?? 0)
      };
    });
  }

  list(input: ListCultivationMethodsInput = {}): CultivationMethodSummary[] {
    const query = input.query?.trim().toLocaleLowerCase() ?? '';
    const type = input.type?.trim() ?? '';
    const systemOrGrade = input.systemOrGrade?.trim() ?? '';
    const tag = input.tag?.trim() ?? '';

    return withGlobalToolsDatabase((db) => {
      const rows = db.prepare(
        `SELECT id, name, description, type, status, system, grade, tags_json, cover_image, favorite, updated_at
           ${query ? ', relations_json, users_json' : ''}
         FROM cultivation_methods
         WHERE (? = '' OR type = ?) AND (? = '' OR system = ? OR grade = ?)
         ORDER BY updated_at DESC`
      ).all(type, type, systemOrGrade, systemOrGrade, systemOrGrade) as CultivationListRow[];

      return rows.flatMap(row => {
        const summary = toSummary(row);
        if (tag && !summary.tags.includes(tag)) return [];
        if (query) {
          const searchable = [
            summary.name, summary.description, summary.tags.join(' '),
            parseJsonArray<CultivationRelation>(row.relations_json ?? '[]')
              .map(relation => `${relation.left} ${relation.relation} ${relation.right}`).join(' '),
            parseJsonArray<CultivationUser>(row.users_json ?? '[]')
              .map(user => `${user.name} ${user.stage}`).join(' ')
          ].join(' ').toLocaleLowerCase();
          if (!searchable.includes(query)) return [];
        }
        return [summary];
      });
    });
  }

  create(): CultivationMethodDetail {
    const id = randomUUID();
    const now = new Date().toISOString();

    return withGlobalToolsDatabase((db) => {
      db.prepare(
        `INSERT INTO cultivation_methods (
          id, name, description, background, type, status, system, grade,
          effects, side_effects, acquisition, remark, creator, first_practitioner,
          sect, family, region, heritage_system, is_lost, is_disabled, favorite,
          cover_image, tags_json, conditions_json, ranks_json, relations_json, users_json,
          custom_fields_json, stages_json, created_at, updated_at
        ) VALUES (
          ?, '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '',
          0, 0, 0, NULL, '[]', '[]', '[]', '[]', '[]', '[]', '[]', ?, ?
        )`
      ).run(id, now, now);

      return this.get(id);
    });
  }

  get(methodId: string): CultivationMethodDetail {
    return withGlobalToolsDatabase((db) => {
      const row = db.prepare('SELECT * FROM cultivation_methods WHERE id = ?').get(methodId) as
        | CultivationMethodRow
        | undefined;
      if (!row) {
        throw new DomainError('CULTIVATION_METHOD_NOT_FOUND', 'Cultivation method not found');
      }
      return mapMethodDetail(row);
    });
  }

  update(input: UpdateCultivationMethodInput): CultivationMethodDetail {
    const method = input.method;
    const now = new Date().toISOString();

    return withGlobalToolsDatabase((db) => {
      const result = db
        .prepare(
          `UPDATE cultivation_methods
           SET name = ?, description = ?, background = ?, type = ?, status = ?,
               system = ?, grade = ?, effects = ?, side_effects = ?, acquisition = ?,
               remark = ?, creator = ?, first_practitioner = ?, sect = ?, family = ?,
               region = ?, heritage_system = ?, is_lost = ?, is_disabled = ?,
               favorite = ?, cover_image = ?, tags_json = ?, conditions_json = ?,
               ranks_json = ?, relations_json = ?, users_json = ?, custom_fields_json = ?, stages_json = ?,
               updated_at = ?
           WHERE id = ?`
        )
        .run(
          clean(method.name),
          clean(method.description),
          clean(method.background),
          clean(method.type),
          clean(method.status),
          clean(method.system),
          clean(method.grade),
          clean(method.effects),
          clean(method.sideEffects),
          clean(method.acquisition),
          clean(method.remark),
          clean(method.creator),
          clean(method.firstPractitioner),
          clean(method.sect),
          clean(method.family),
          clean(method.region),
          clean(method.heritageSystem),
          method.isLost ? 1 : 0,
          method.isDisabled ? 1 : 0,
          method.favorite ? 1 : 0,
          method.coverImage ?? null,
          JSON.stringify(normalizeStringArray(method.tags)),
          JSON.stringify(normalizeStringArray(method.conditions)),
          JSON.stringify(normalizeRanks(method.ranks)),
          JSON.stringify(normalizeRelations(method.relations)),
          JSON.stringify(normalizeUsers(method.users)),
          JSON.stringify(normalizeCustomFields(method.customFields)),
          JSON.stringify(normalizeStages(method.stages)),
          now,
          method.id
        );

      if (result.changes === 0) {
        throw new DomainError('CULTIVATION_METHOD_NOT_FOUND', 'Cultivation method not found');
      }

      return this.get(method.id);
    });
  }

  delete(methodId: string): { methodId: string } {
    return withGlobalToolsDatabase((db) => {
      const result = db.prepare('DELETE FROM cultivation_methods WHERE id = ?').run(methodId);
      if (result.changes === 0) {
        throw new DomainError('CULTIVATION_METHOD_NOT_FOUND', 'Cultivation method not found');
      }
      return { methodId };
    });
  }

  listSystems(): CultivationSystem[] {
    return withGlobalToolsDatabase((db) => {
      const systems = db
        .prepare('SELECT * FROM cultivation_systems ORDER BY sort_order ASC, name ASC')
        .all() as CultivationSystemRow[];
      const levels = db
        .prepare('SELECT * FROM cultivation_system_levels ORDER BY sort_order ASC, name ASC')
        .all() as CultivationSystemLevelRow[];
      const levelsBySystem = new Map<string, CultivationSystemLevel[]>();

      for (const level of levels) {
        levelsBySystem.set(level.system_id, [
          ...(levelsBySystem.get(level.system_id) ?? []),
          {
            id: level.id,
            name: level.name,
            description: level.description,
            sortOrder: Number(level.sort_order ?? 0)
          }
        ]);
      }

      return systems.map((system) => ({
        id: system.id,
        name: system.name,
        sortOrder: Number(system.sort_order ?? 0),
        levels: levelsBySystem.get(system.id) ?? []
      }));
    });
  }

  saveSystems(input: SaveCultivationSystemsInput): CultivationSystem[] {
    const now = new Date().toISOString();
    const systems = input.systems.map((system, systemIndex) => ({
      ...system,
      id: clean(system.id) || randomUUID(),
      name: clean(system.name),
      sortOrder: systemIndex,
      levels: system.levels.map((level, levelIndex) => ({
        ...level,
        id: clean(level.id) || randomUUID(),
        name: clean(level.name),
        description: clean(level.description),
        sortOrder: levelIndex
      }))
    }));

    return withGlobalToolsDatabase((db) => {
      const save = db.transaction(() => {
        db.prepare('DELETE FROM cultivation_system_levels').run();
        db.prepare('DELETE FROM cultivation_systems').run();

        const insertSystem = db.prepare(
          `INSERT INTO cultivation_systems (id, name, sort_order, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?)`
        );
        const insertLevel = db.prepare(
          `INSERT INTO cultivation_system_levels (
             id, system_id, name, description, sort_order, created_at, updated_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?)`
        );

        for (const system of systems) {
          insertSystem.run(system.id, system.name, system.sortOrder, now, now);
          for (const level of system.levels) {
            insertLevel.run(level.id, system.id, level.name, level.description, level.sortOrder, now, now);
          }
        }
      });

      save();
      return this.listSystems();
    });
  }
}

function mapMethodDetail(row: CultivationMethodRow): CultivationMethodDetail {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    background: row.background,
    type: row.type,
    status: row.status,
    system: row.system,
    grade: row.grade,
    effects: row.effects,
    sideEffects: row.side_effects,
    acquisition: row.acquisition,
    remark: row.remark,
    creator: row.creator,
    firstPractitioner: row.first_practitioner,
    sect: row.sect,
    family: row.family,
    region: row.region,
    heritageSystem: row.heritage_system,
    isLost: Boolean(row.is_lost),
    isDisabled: Boolean(row.is_disabled),
    favorite: Boolean(row.favorite),
    coverImage: row.cover_image ?? null,
    tags: parseJsonArray<string>(row.tags_json),
    conditions: parseJsonArray<string>(row.conditions_json),
    ranks: parseJsonArray<CultivationRank>(row.ranks_json),
    relations: parseJsonArray<CultivationRelation>(row.relations_json ?? '[]'),
    users: parseJsonArray<CultivationUser>(row.users_json),
    customFields: parseJsonArray<CultivationCustomField>(row.custom_fields_json),
    stages: parseJsonArray<CultivationStage>(row.stages_json),
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}

type CultivationListRow = Pick<CultivationMethodRow,
  'id' | 'name' | 'description' | 'type' | 'status' | 'system' | 'grade' | 'tags_json' |
  'cover_image' | 'favorite' | 'updated_at'> & { relations_json?: string; users_json?: string };

function toSummary(row: CultivationListRow): CultivationMethodSummary {
  return {
    id: row.id, name: row.name, description: row.description, type: row.type, status: row.status,
    system: row.system, grade: row.grade, tags: parseJsonArray<string>(row.tags_json),
    coverImage: row.cover_image ?? null, favorite: Boolean(row.favorite), updatedAt: row.updated_at
  };
}

function parseJsonArray<T>(value: string): T[] {
  try {
    const parsed = JSON.parse(value) as unknown;
    return Array.isArray(parsed) ? (parsed as T[]) : [];
  } catch {
    return [];
  }
}

function clean(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function normalizeStringArray(values: unknown): string[] {
  if (!Array.isArray(values)) {
    return [];
  }
  return values.filter((value): value is string => typeof value === 'string').map(clean).filter(Boolean);
}

function normalizeRanks(ranks: CultivationRank[]): CultivationRank[] {
  return (Array.isArray(ranks) ? ranks : []).map((rank) => ({
    id: clean(rank.id) || randomUUID(),
    rankName: clean(rank.rankName),
    region: clean(rank.region),
    rank: clean(rank.rank),
    remark: clean(rank.remark)
  }));
}

function normalizeRelations(relations: CultivationRelation[]): CultivationRelation[] {
  return (Array.isArray(relations) ? relations : []).map((relation) => ({
    id: clean(relation.id) || randomUUID(),
    left: clean(relation.left),
    relation: clean(relation.relation),
    right: clean(relation.right)
  }));
}

function normalizeUsers(users: CultivationUser[]): CultivationUser[] {
  return (Array.isArray(users) ? users : []).map((user) => ({
    id: clean(user.id) || randomUUID(),
    name: clean(user.name),
    stage: clean(user.stage)
  }));
}

function normalizeCustomFields(fields: CultivationCustomField[]): CultivationCustomField[] {
  return (Array.isArray(fields) ? fields : []).map((field) => ({
    id: clean(field.id) || randomUUID(),
    fieldName: clean(field.fieldName),
    fieldValue: clean(field.fieldValue)
  }));
}

function normalizeStages(stages: CultivationStage[]): CultivationStage[] {
  return (Array.isArray(stages) ? stages : []).map((stage, index) => ({
    id: clean(stage.id) || randomUUID(),
    name: clean(stage.name),
    realm: clean(stage.realm),
    requirement: clean(stage.requirement),
    effect: clean(stage.effect),
    bottleneck: clean(stage.bottleneck),
    breakthrough: clean(stage.breakthrough),
    remark: clean(stage.remark),
    sortOrder: Number.isFinite(stage.sortOrder) ? Number(stage.sortOrder) : index
  }));
}
