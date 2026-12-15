import { recycle } from './bookRecycle';
import { randomUUID } from 'node:crypto';
import type BetterSqlite3 from 'better-sqlite3';
import { assertNonEmptyString, optionalString } from '../../shared/validators/inputs';
import type { CreateCharacterInput, DeleteCharacterInput, UpdateCharacterInput } from '../../shared/types/api';
import type {
  CharacterAttribute,
  CharacterAttributeType,
  CharacterMilestone,
  IncomingCharacterRelation,
  CharacterProfile,
  CharacterRelation,
  CharacterRole,
  CharacterStatus,
  CharacterTemplateType
} from '../../shared/types/domain';
import { withProjectDatabase } from '../db/connection';
import { DomainError } from './errors';
import { ProjectService } from './ProjectService';
import { mapCharacter } from './rowMappers';
import { normalizeRelationIds, StoryRelationService } from './StoryRelationService';

type CharacterAttributeRow = {
  id: string;
  character_id: string;
  name: string;
  value: string;
  value_type: string;
  sort_order: number;
};

type CharacterMilestoneRow = {
  id: string;
  character_id: string;
  chapter_id?: string | null;
  title: string;
  description: string;
  status_snapshot: string;
  sort_order: number;
};

type CharacterRelationRow = {
  id: string;
  source_character_id: string;
  target_character_id: string;
  relation_type: string;
  description: string;
  sort_order: number;
};

const CHARACTER_STATUSES = new Set<CharacterStatus>([
  'active',
  'hidden',
  'missing',
  'sealed',
  'dead',
  'left',
  'unknown'
]);
const CHARACTER_ROLES = new Set<CharacterRole>([
  'protagonist',
  'supporting',
  'antagonist',
  'mentor',
  'ally',
  'npc',
  'other'
]);
const CHARACTER_TEMPLATES = new Set<CharacterTemplateType>([
  'general',
  'xianxia',
  'game',
  'scifi',
  'mystery',
  'urban',
  'custom'
]);
const ATTRIBUTE_TYPES = new Set<CharacterAttributeType>(['text', 'longText', 'number', 'tags']);

export class CharacterService {
  constructor(private readonly projectService: ProjectService) {}

  list(projectId: string): CharacterProfile[] {
    const projectPath = this.projectService.getProjectPathOrThrow(projectId);
    return withProjectDatabase(projectPath, (db) => readCharacters(db, projectId));
  }

  create(input: CreateCharacterInput): CharacterProfile {
    const projectId = assertNonEmptyString(input.projectId, 'Project id');
    const name = assertNonEmptyString(input.name, 'Character name');
    const projectPath = this.projectService.getProjectPathOrThrow(projectId);
    const characterId = randomUUID();
    const now = new Date().toISOString();

    return withProjectDatabase(projectPath, (db) => {
      const createCharacter = db.transaction(() => {
        const sortOrder = (
          db
            .prepare('SELECT COALESCE(MAX(sort_order), -1) + 1 AS next_order FROM characters WHERE project_id = ?')
            .get(projectId) as { next_order: number }
        ).next_order;

        db.prepare(
          `INSERT INTO characters (
             id, project_id, name, alias, gender, race, faction, age, identity,
             role_type, current_stage, region, tags_json, personality, appearance,
             description, motivation, strengths, weaknesses, fear, obsession,
             values_text, secret, growth_direction, arc_initial, arc_middle, arc_final,
             author_note, writing_note, template_type, template_data_json, status,
             avatar_path, first_appearance_chapter_id, exit_chapter_id,
             sort_order, created_at, updated_at
           ) VALUES (
             ?, ?, ?, '', '', '', '', '', '', 'supporting', '', '', '[]', '', '', '',
             '', '', '', '', '', '', '', '', '', '', '', '', '', 'general', '{}',
             'active', NULL, NULL, NULL, ?, ?, ?
           )`
        ).run(characterId, projectId, name, sortOrder, now, now);
        this.projectService.touchProject(db, projectId, now);
      });

      createCharacter();
      return readCharacters(db, projectId).find((character) => character.id === characterId)!;
    });
  }

  update(input: UpdateCharacterInput): CharacterProfile {
    const projectId = assertNonEmptyString(input.projectId, 'Project id');
    const characterId = assertNonEmptyString(input.characterId, 'Character id');
    const name = assertNonEmptyString(input.name, 'Character name');
    const projectPath = this.projectService.getProjectPathOrThrow(projectId);
    const now = new Date().toISOString();
    const firstAppearanceChapterId = optionalString(input.firstAppearanceChapterId) || null;
    const exitChapterId = optionalString(input.exitChapterId) || null;
    const attributes = normalizeAttributes(input.attributes);
    const milestones = normalizeMilestones(input.milestones);
    const relations = normalizeRelations(input.relations, characterId);
    const linkedForeshadowingIds = normalizeRelationIds(input.linkedForeshadowingIds);

    return withProjectDatabase(projectPath, (db) => {
      const saveCharacter = db.transaction(() => {
        const storyRelations = new StoryRelationService(db);
        storyRelations.ensureChapters(
          projectId,
          Array.from(
            new Set([
              ...(firstAppearanceChapterId ? [firstAppearanceChapterId] : []),
              ...(exitChapterId ? [exitChapterId] : []),
              ...milestones.flatMap((milestone) => (milestone.chapterId ? [milestone.chapterId] : []))
            ])
          )
        );
        ensureCharactersExist(
          db,
          projectId,
          relations.map((relation) => relation.targetCharacterId)
        );
        ensureForeshadowingsExist(db, projectId, linkedForeshadowingIds);

        const result = db
          .prepare(
            `UPDATE characters
             SET name = ?, alias = ?, gender = ?, race = ?, faction = ?, age = ?,
                 identity = ?, role_type = ?, current_stage = ?, region = ?, tags_json = ?,
                 personality = ?, appearance = ?, description = ?, motivation = ?,
                 strengths = ?, weaknesses = ?, fear = ?, obsession = ?, values_text = ?,
                 secret = ?, growth_direction = ?, arc_initial = ?, arc_middle = ?,
                 arc_final = ?, author_note = ?, writing_note = ?, template_type = ?,
                 template_data_json = ?, status = ?, avatar_path = ?,
                 first_appearance_chapter_id = ?, exit_chapter_id = ?, updated_at = ?
             WHERE project_id = ? AND id = ?`
          )
          .run(
            name,
            optionalString(input.alias),
            optionalString(input.gender),
            optionalString(input.race),
            optionalString(input.faction),
            optionalString(input.age),
            optionalString(input.identity),
            normalizeEnum(input.roleType, CHARACTER_ROLES, 'supporting'),
            optionalString(input.currentStage),
            optionalString(input.region),
            JSON.stringify(normalizeStringArray(input.tags)),
            optionalString(input.personality),
            optionalString(input.appearance),
            optionalString(input.description),
            optionalString(input.motivation),
            optionalString(input.strengths),
            optionalString(input.weaknesses),
            optionalString(input.fear),
            optionalString(input.obsession),
            optionalString(input.values),
            optionalString(input.secret),
            optionalString(input.growthDirection),
            optionalString(input.arcInitial),
            optionalString(input.arcMiddle),
            optionalString(input.arcFinal),
            optionalString(input.authorNote),
            optionalString(input.writingNote),
            normalizeEnum(input.templateType, CHARACTER_TEMPLATES, 'general'),
            JSON.stringify(normalizeStringRecord(input.templateData)),
            normalizeEnum(input.status, CHARACTER_STATUSES, 'active'),
            normalizeNullableString(input.avatarPath),
            firstAppearanceChapterId,
            exitChapterId,
            now,
            projectId,
            characterId
          );

        if (result.changes === 0) {
          throw new DomainError('CHARACTER_NOT_FOUND', 'Character not found');
        }

        replaceAttributes(db, projectId, characterId, attributes, now);
        replaceMilestones(db, projectId, characterId, milestones, now);
        replaceRelations(db, projectId, characterId, relations, now);
        replaceForeshadowingLinks(db, characterId, linkedForeshadowingIds, now);
        this.projectService.touchProject(db, projectId, now);
      });

      saveCharacter();
      return readCharacters(db, projectId).find((character) => character.id === characterId)!;
    });
  }

  delete(input: DeleteCharacterInput): { characterId: string } {
    const projectId = assertNonEmptyString(input.projectId, 'Project id');
    const characterId = assertNonEmptyString(input.characterId, 'Character id');
    const projectPath = this.projectService.getProjectPathOrThrow(projectId);

    return recycle(projectPath, 'characters', characterId, (db) => {
      const result = db.prepare('DELETE FROM characters WHERE project_id = ? AND id = ?').run(projectId, characterId);
      if (result.changes === 0) {
        throw new DomainError('CHARACTER_NOT_FOUND', 'Character not found');
      }
      this.projectService.touchProject(db, projectId);
      return { characterId };
    });
  }
}

function readCharacters(db: BetterSqlite3.Database, projectId: string): CharacterProfile[] {
  const storyRelations = new StoryRelationService(db);
  const characters = db
        .prepare('SELECT * FROM characters WHERE project_id = ? ORDER BY sort_order ASC, created_at ASC')
        .all(projectId)
        .map((row) => mapCharacter(row as Parameters<typeof mapCharacter>[0]));
      const characterIds = characters.map((character) => character.id);
      const linkedChapterIds = storyRelations.listLinkedChapterIds('character', characterIds);
      const attributes = db
        .prepare(
          `SELECT *
           FROM character_attributes
           WHERE project_id = ?
           ORDER BY character_id, sort_order ASC, created_at ASC`
        )
        .all(projectId) as CharacterAttributeRow[];
      const milestones = db
        .prepare(
          `SELECT *
           FROM character_milestones
           WHERE project_id = ?
           ORDER BY character_id, sort_order ASC, created_at ASC`
        )
        .all(projectId) as CharacterMilestoneRow[];
      const relations = db
        .prepare(
          `SELECT *
           FROM character_relationships
           WHERE project_id = ?
           ORDER BY source_character_id, sort_order ASC, created_at ASC`
        )
        .all(projectId) as CharacterRelationRow[];
      const incomingRelations = storyRelations.listIncomingCharacterRelations(projectId, characterIds);

      const attributesByCharacter = groupRows(attributes, (row) => row.character_id, mapAttribute);
      const milestonesByCharacter = groupRows(milestones, (row) => row.character_id, mapMilestone);
      const relationsByCharacter = groupRows(relations, (row) => row.source_character_id, mapRelation);
      const incomingRelationsByCharacter = groupRows(
        incomingRelations,
        (row) => row.target_character_id,
        mapIncomingRelation
      );
      const cluesByCharacter = storyRelations.listForeshadowingIdsByCharacter(projectId, characterIds);

  return characters.map((character) => ({
    ...character,
    linkedChapterIds: linkedChapterIds.get(character.id) ?? [],
    attributes: attributesByCharacter.get(character.id) ?? [],
    milestones: milestonesByCharacter.get(character.id) ?? [],
    relations: relationsByCharacter.get(character.id) ?? [],
    incomingRelations: incomingRelationsByCharacter.get(character.id) ?? [],
    linkedForeshadowingIds: cluesByCharacter.get(character.id) ?? []
  }));
}

function replaceAttributes(
  db: BetterSqlite3.Database,
  projectId: string,
  characterId: string,
  attributes: CharacterAttribute[],
  now: string
): void {
  db.prepare('DELETE FROM character_attributes WHERE character_id = ?').run(characterId);
  const insert = db.prepare(
    `INSERT INTO character_attributes (
       id, project_id, character_id, name, value, value_type, sort_order, created_at, updated_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );
  attributes.forEach((attribute, index) => {
    insert.run(
      attribute.id,
      projectId,
      characterId,
      attribute.name,
      attribute.value,
      attribute.valueType,
      index,
      now,
      now
    );
  });
}

function replaceMilestones(
  db: BetterSqlite3.Database,
  projectId: string,
  characterId: string,
  milestones: CharacterMilestone[],
  now: string
): void {
  db.prepare('DELETE FROM character_milestones WHERE character_id = ?').run(characterId);
  const insert = db.prepare(
    `INSERT INTO character_milestones (
       id, project_id, character_id, chapter_id, title, description,
       status_snapshot, sort_order, created_at, updated_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );
  milestones.forEach((milestone, index) => {
    insert.run(
      milestone.id,
      projectId,
      characterId,
      milestone.chapterId ?? null,
      milestone.title,
      milestone.description,
      milestone.statusSnapshot,
      index,
      now,
      now
    );
  });
}

function replaceRelations(
  db: BetterSqlite3.Database,
  projectId: string,
  characterId: string,
  relations: CharacterRelation[],
  now: string
): void {
  db.prepare('DELETE FROM character_relationships WHERE source_character_id = ?').run(characterId);
  const insert = db.prepare(
    `INSERT INTO character_relationships (
       id, project_id, source_character_id, target_character_id,
       relation_type, description, sort_order, created_at, updated_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );
  relations.forEach((relation, index) => {
    insert.run(
      relation.id,
      projectId,
      characterId,
      relation.targetCharacterId,
      relation.relationType,
      relation.description,
      index,
      now,
      now
    );
  });
}

function replaceForeshadowingLinks(
  db: BetterSqlite3.Database,
  characterId: string,
  foreshadowingIds: string[],
  now: string
): void {
  db.prepare('DELETE FROM character_foreshadowings WHERE character_id = ?').run(characterId);
  const insert = db.prepare(
    'INSERT INTO character_foreshadowings (character_id, foreshadowing_id, created_at) VALUES (?, ?, ?)'
  );
  for (const foreshadowingId of foreshadowingIds) {
    insert.run(characterId, foreshadowingId, now);
  }
}

function ensureCharactersExist(
  db: BetterSqlite3.Database,
  projectId: string,
  characterIds: string[]
): void {
  const ids = normalizeRelationIds(characterIds);
  if (ids.length === 0) return;
  const placeholders = ids.map(() => '?').join(', ');
  const rows = db
    .prepare(`SELECT id FROM characters WHERE project_id = ? AND id IN (${placeholders})`)
    .all(projectId, ...ids) as Array<{ id: string }>;
  if (rows.length !== ids.length) {
    throw new DomainError('CHARACTER_RELATION_TARGET_NOT_FOUND', 'Related character not found');
  }
}

function ensureForeshadowingsExist(
  db: BetterSqlite3.Database,
  projectId: string,
  foreshadowingIds: string[]
): void {
  if (foreshadowingIds.length === 0) return;
  const placeholders = foreshadowingIds.map(() => '?').join(', ');
  const rows = db
    .prepare(`SELECT id FROM foreshadowings WHERE project_id = ? AND id IN (${placeholders})`)
    .all(projectId, ...foreshadowingIds) as Array<{ id: string }>;
  if (rows.length !== foreshadowingIds.length) {
    throw new DomainError('CHARACTER_FORESHADOWING_NOT_FOUND', 'Linked foreshadowing not found');
  }
}

function normalizeAttributes(value: UpdateCharacterInput['attributes']): CharacterAttribute[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((attribute, index) => {
    const name = optionalString(attribute.name);
    if (!name) return [];
    return [{
      id: optionalString(attribute.id) || randomUUID(),
      name,
      value: optionalString(attribute.value),
      valueType: normalizeEnum(attribute.valueType, ATTRIBUTE_TYPES, 'text'),
      sortOrder: index
    }];
  });
}

function normalizeMilestones(value: UpdateCharacterInput['milestones']): CharacterMilestone[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((milestone, index) => {
    const title = optionalString(milestone.title);
    if (!title) return [];
    return [{
      id: optionalString(milestone.id) || randomUUID(),
      chapterId: optionalString(milestone.chapterId) || null,
      title,
      description: optionalString(milestone.description),
      statusSnapshot: optionalString(milestone.statusSnapshot),
      sortOrder: index
    }];
  });
}

function normalizeRelations(
  value: UpdateCharacterInput['relations'],
  characterId: string
): CharacterRelation[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((relation, index) => {
    const targetCharacterId = optionalString(relation.targetCharacterId);
    const relationType = optionalString(relation.relationType);
    if (!targetCharacterId || !relationType || targetCharacterId === characterId) return [];
    return [{
      id: optionalString(relation.id) || randomUUID(),
      targetCharacterId,
      relationType,
      description: optionalString(relation.description),
      sortOrder: index
    }];
  });
}

function normalizeStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return Array.from(
    new Set(value.filter((item): item is string => typeof item === 'string').map((item) => item.trim()).filter(Boolean))
  );
}

function normalizeStringRecord(value: unknown): Record<string, string> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  return Object.fromEntries(
    Object.entries(value)
      .filter((entry): entry is [string, string] => typeof entry[1] === 'string')
      .map(([key, entryValue]) => [key, entryValue.trim()])
  );
}

function normalizeNullableString(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

function normalizeEnum<T extends string>(value: unknown, allowed: Set<T>, fallback: T): T {
  return typeof value === 'string' && allowed.has(value as T) ? (value as T) : fallback;
}

function mapAttribute(row: CharacterAttributeRow): CharacterAttribute {
  return {
    id: row.id,
    name: row.name,
    value: row.value,
    valueType: normalizeEnum(row.value_type, ATTRIBUTE_TYPES, 'text'),
    sortOrder: Number(row.sort_order ?? 0)
  };
}

function mapMilestone(row: CharacterMilestoneRow): CharacterMilestone {
  return {
    id: row.id,
    chapterId: row.chapter_id ?? null,
    title: row.title,
    description: row.description,
    statusSnapshot: row.status_snapshot,
    sortOrder: Number(row.sort_order ?? 0)
  };
}

function mapRelation(row: CharacterRelationRow): CharacterRelation {
  return {
    id: row.id,
    targetCharacterId: row.target_character_id,
    relationType: row.relation_type,
    description: row.description,
    sortOrder: Number(row.sort_order ?? 0)
  };
}

function mapIncomingRelation(
  row: ReturnType<StoryRelationService['listIncomingCharacterRelations']>[number]
): IncomingCharacterRelation {
  return {
    id: row.id,
    sourceCharacterId: row.source_character_id,
    relationType: row.relation_type,
    description: row.description,
    sortOrder: Number(row.sort_order ?? 0)
  };
}

function groupRows<TRow, TValue>(
  rows: TRow[],
  keyOf: (row: TRow) => string,
  mapValue: (row: TRow) => TValue
): Map<string, TValue[]> {
  const result = new Map<string, TValue[]>();
  for (const row of rows) {
    const key = keyOf(row);
    result.set(key, [...(result.get(key) ?? []), mapValue(row)]);
  }
  return result;
}
