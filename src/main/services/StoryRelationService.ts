import type BetterSqlite3 from 'better-sqlite3';
import { DomainError } from './errors';

export type ChapterRelationKind = 'character' | 'outline' | 'timeline';

type ChapterRelationConfig = {
  table: 'chapter_characters' | 'chapter_outline_nodes' | 'chapter_timeline_events';
  entityTable: 'characters' | 'outline_nodes' | 'timeline_events';
  entityColumn: 'character_id' | 'outline_node_id' | 'event_id';
  errorCode: string;
  errorMessage: string;
};

export type IncomingCharacterRelationRow = {
  id: string;
  source_character_id: string;
  target_character_id: string;
  relation_type: string;
  description: string;
  sort_order: number;
};

const CHAPTER_RELATIONS: Record<ChapterRelationKind, ChapterRelationConfig> = {
  character: {
    table: 'chapter_characters',
    entityTable: 'characters',
    entityColumn: 'character_id',
    errorCode: 'CHARACTER_NOT_FOUND',
    errorMessage: 'Character not found'
  },
  outline: {
    table: 'chapter_outline_nodes',
    entityTable: 'outline_nodes',
    entityColumn: 'outline_node_id',
    errorCode: 'OUTLINE_NODE_NOT_FOUND',
    errorMessage: 'Outline node not found'
  },
  timeline: {
    table: 'chapter_timeline_events',
    entityTable: 'timeline_events',
    entityColumn: 'event_id',
    errorCode: 'TIMELINE_EVENT_NOT_FOUND',
    errorMessage: 'Timeline event not found'
  }
};

export function normalizeRelationIds(ids: unknown): string[] {
  if (!Array.isArray(ids)) {
    return [];
  }

  return Array.from(
    new Set(ids.filter((id): id is string => typeof id === 'string').map((id) => id.trim()).filter(Boolean))
  );
}

export class StoryRelationService {
  constructor(private readonly db: BetterSqlite3.Database) {}

  ensureChapter(projectId: string, chapterId: string): void {
    const row = this.db
      .prepare('SELECT id FROM chapters WHERE project_id = ? AND id = ?')
      .get(projectId, chapterId);
    if (!row) {
      throw new DomainError('CHAPTER_NOT_FOUND', 'Chapter not found');
    }
  }

  ensureChapters(projectId: string, chapterIds: string[]): void {
    const ids = normalizeRelationIds(chapterIds);
    if (ids.length === 0) {
      return;
    }

    const placeholders = ids.map(() => '?').join(', ');
    const rows = this.db
      .prepare(`SELECT id FROM chapters WHERE project_id = ? AND id IN (${placeholders})`)
      .all(projectId, ...ids) as Array<{ id: string }>;
    const foundIds = new Set(rows.map((row) => row.id));
    const missingIds = ids.filter((id) => !foundIds.has(id));

    if (missingIds.length > 0) {
      throw new DomainError('CHAPTER_NOT_FOUND', 'Linked chapter not found', { ids: missingIds });
    }
  }

  ensureEntities(projectId: string, kind: ChapterRelationKind, entityIds: string[]): void {
    const ids = normalizeRelationIds(entityIds);
    if (ids.length === 0) {
      return;
    }

    const config = CHAPTER_RELATIONS[kind];
    const placeholders = ids.map(() => '?').join(', ');
    const rows = this.db
      .prepare(`SELECT id FROM ${config.entityTable} WHERE project_id = ? AND id IN (${placeholders})`)
      .all(projectId, ...ids) as Array<{ id: string }>;
    const foundIds = new Set(rows.map((row) => row.id));
    const missingIds = ids.filter((id) => !foundIds.has(id));

    if (missingIds.length > 0) {
      throw new DomainError(config.errorCode, config.errorMessage, { ids: missingIds });
    }
  }

  listLinkedChapterIds(kind: ChapterRelationKind, entityIds: string[]): Map<string, string[]> {
    const ids = normalizeRelationIds(entityIds);
    const links = new Map<string, string[]>();
    if (ids.length === 0) {
      return links;
    }

    const config = CHAPTER_RELATIONS[kind];
    const placeholders = ids.map(() => '?').join(', ');
    const rows = this.db
      .prepare(
        `SELECT chapter_id, ${config.entityColumn} AS entity_id
         FROM ${config.table}
         WHERE ${config.entityColumn} IN (${placeholders})
         ORDER BY created_at ASC`
      )
      .all(...ids) as Array<{ chapter_id: string; entity_id: string }>;

    for (const row of rows) {
      links.set(row.entity_id, [...(links.get(row.entity_id) ?? []), row.chapter_id]);
    }
    return links;
  }

  replaceEntityChapters(
    projectId: string,
    kind: ChapterRelationKind,
    entityId: string,
    chapterIds: string[],
    now: string
  ): void {
    const ids = normalizeRelationIds(chapterIds);
    this.ensureChapters(projectId, ids);
    this.ensureEntities(projectId, kind, [entityId]);
    const config = CHAPTER_RELATIONS[kind];

    this.db.prepare(`DELETE FROM ${config.table} WHERE ${config.entityColumn} = ?`).run(entityId);
    const insert = this.db.prepare(
      `INSERT INTO ${config.table} (chapter_id, ${config.entityColumn}, created_at) VALUES (?, ?, ?)`
    );
    for (const chapterId of ids) {
      insert.run(chapterId, entityId, now);
    }
  }

  replaceChapterEntities(
    projectId: string,
    chapterId: string,
    kind: ChapterRelationKind,
    entityIds: string[],
    now: string
  ): void {
    const ids = normalizeRelationIds(entityIds);
    this.ensureChapter(projectId, chapterId);
    this.ensureEntities(projectId, kind, ids);
    const config = CHAPTER_RELATIONS[kind];

    this.db.prepare(`DELETE FROM ${config.table} WHERE chapter_id = ?`).run(chapterId);
    const insert = this.db.prepare(
      `INSERT INTO ${config.table} (chapter_id, ${config.entityColumn}, created_at) VALUES (?, ?, ?)`
    );
    for (const entityId of ids) {
      insert.run(chapterId, entityId, now);
    }
  }

  listIncomingCharacterRelations(projectId: string, characterIds: string[]): IncomingCharacterRelationRow[] {
    const ids = normalizeRelationIds(characterIds);
    if (ids.length === 0) {
      return [];
    }

    const placeholders = ids.map(() => '?').join(', ');
    return this.db
      .prepare(
        `SELECT id, source_character_id, target_character_id, relation_type, description, sort_order
         FROM character_relationships
         WHERE project_id = ? AND target_character_id IN (${placeholders})
         ORDER BY target_character_id, sort_order ASC, created_at ASC`
      )
      .all(projectId, ...ids) as IncomingCharacterRelationRow[];
  }

  listForeshadowingIdsByCharacter(projectId: string, characterIds: string[]): Map<string, string[]> {
    const ids = normalizeRelationIds(characterIds);
    const links = new Map<string, string[]>();
    if (ids.length === 0) {
      return links;
    }

    const placeholders = ids.map(() => '?').join(', ');
    const rows = this.db
      .prepare(
        `SELECT cf.character_id, cf.foreshadowing_id
         FROM character_foreshadowings cf
         INNER JOIN characters c ON c.id = cf.character_id
         WHERE c.project_id = ? AND cf.character_id IN (${placeholders})
         ORDER BY cf.created_at ASC`
      )
      .all(projectId, ...ids) as Array<{ character_id: string; foreshadowing_id: string }>;

    for (const row of rows) {
      links.set(row.character_id, [...(links.get(row.character_id) ?? []), row.foreshadowing_id]);
    }
    return links;
  }

  listCharacterIdsByForeshadowing(projectId: string, foreshadowingIds: string[]): Map<string, string[]> {
    const ids = normalizeRelationIds(foreshadowingIds);
    const links = new Map<string, string[]>();
    if (ids.length === 0) {
      return links;
    }

    const placeholders = ids.map(() => '?').join(', ');
    const rows = this.db
      .prepare(
        `SELECT cf.foreshadowing_id, cf.character_id
         FROM character_foreshadowings cf
         INNER JOIN foreshadowings f ON f.id = cf.foreshadowing_id
         WHERE f.project_id = ? AND cf.foreshadowing_id IN (${placeholders})
         ORDER BY cf.created_at ASC`
      )
      .all(projectId, ...ids) as Array<{ foreshadowing_id: string; character_id: string }>;

    for (const row of rows) {
      links.set(row.foreshadowing_id, [...(links.get(row.foreshadowing_id) ?? []), row.character_id]);
    }
    return links;
  }
}
