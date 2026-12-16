import { recycle } from './bookRecycle';
import { randomUUID } from 'node:crypto';
import { assertNonEmptyString, optionalString } from '../../shared/validators/inputs';
import type {
  CreateForeshadowingInput,
  DeleteForeshadowingOccurrenceInput,
  DeleteForeshadowingInput,
  UpsertForeshadowingOccurrenceInput,
  UpdateForeshadowingInput
} from '../../shared/types/api';
import type {
  Foreshadowing,
  ForeshadowingImportance,
  ForeshadowingOccurrence,
  ForeshadowingOccurrenceRole,
  ForeshadowingStatus,
  ForeshadowingType,
  ForeshadowingVisibility
} from '../../shared/types/domain';
import { withProjectDatabase } from '../db/connection';
import { DomainError } from './errors';
import { refreshForeshadowingStatuses } from './foreshadowingIntegrity';
import { ProjectService } from './ProjectService';
import { StoryRelationService } from './StoryRelationService';

type ForeshadowingRow = {
  id: string;
  project_id: string;
  title: string;
  summary: string;
  description: string;
  type: string;
  importance: string;
  status: string;
  visibility: string;
  surface: string;
  truth: string;
  misdirection: string;
  author_note: string;
  target_chapter_id?: string | null;
  created_at: string;
  updated_at: string;
};

type OccurrenceRow = {
  id: string;
  foreshadowing_id: string;
  chapter_id: string;
  role: string;
  note: string;
  sort_order: number;
  created_at: string;
  updated_at: string;
};

const STATUSES = new Set<ForeshadowingStatus>([
  'idea',
  'pending',
  'planted',
  'developing',
  'pending_recovery',
  'recovered',
  'abandoned'
]);
const TYPES = new Set<ForeshadowingType>([
  'mystery',
  'character',
  'item',
  'world',
  'reversal',
  'imagery',
  'detail',
  'other'
]);
const IMPORTANCE = new Set<ForeshadowingImportance>(['main', 'branch', 'detail']);
const VISIBILITY = new Set<ForeshadowingVisibility>(['hidden', 'subtle', 'normal', 'obvious']);
const OCCURRENCE_ROLES = new Set<ForeshadowingOccurrenceRole>(['plant', 'hint', 'develop', 'reveal', 'recover']);

export class ForeshadowingService {
  constructor(private readonly projectService: ProjectService) {}

  list(projectId: string): Foreshadowing[] {
    const projectPath = this.projectService.getProjectPathOrThrow(projectId);
    return withProjectDatabase(projectPath, (db) => {
      const storyRelations = new StoryRelationService(db);
      const rows = db
        .prepare(
          `SELECT *
           FROM foreshadowings
           WHERE project_id = ?
           ORDER BY updated_at DESC, created_at DESC`
        )
        .all(projectId) as ForeshadowingRow[];
      const occurrences = db
        .prepare(
          `SELECT *
           FROM foreshadowing_occurrences
           WHERE project_id = ?
           ORDER BY foreshadowing_id, sort_order ASC, created_at ASC`
        )
        .all(projectId) as OccurrenceRow[];
      const byForeshadowing = new Map<string, ForeshadowingOccurrence[]>();
      const linkedCharacterIds = storyRelations.listCharacterIdsByForeshadowing(
        projectId,
        rows.map((row) => row.id)
      );

      for (const occurrence of occurrences) {
        byForeshadowing.set(occurrence.foreshadowing_id, [
          ...(byForeshadowing.get(occurrence.foreshadowing_id) ?? []),
          mapOccurrence(occurrence)
        ]);
      }

      return rows.map((row) =>
        mapForeshadowing(
          row,
          byForeshadowing.get(row.id) ?? [],
          linkedCharacterIds.get(row.id) ?? []
        )
      );
    });
  }

  create(input: CreateForeshadowingInput): Foreshadowing {
    const projectId = assertNonEmptyString(input.projectId, 'Project id');
    const title = assertNonEmptyString(input.title, 'Foreshadowing title');
    const projectPath = this.projectService.getProjectPathOrThrow(projectId);
    const foreshadowingId = randomUUID();
    const now = new Date().toISOString();

    return withProjectDatabase(projectPath, (db) => {
      db.prepare(
        `INSERT INTO foreshadowings (
           id, project_id, title, summary, description, type, importance, status,
           visibility, surface, truth, misdirection, author_note, target_chapter_id,
           created_at, updated_at
         ) VALUES (?, ?, ?, '', '', 'mystery', 'branch', 'idea', 'normal', '', '', '', '', NULL, ?, ?)`
      ).run(foreshadowingId, projectId, title, now, now);
      this.projectService.touchProject(db, projectId, now);

      const row = db.prepare('SELECT * FROM foreshadowings WHERE id = ?').get(foreshadowingId) as ForeshadowingRow;
      return mapForeshadowing(row, [], []);
    });
  }

  update(input: UpdateForeshadowingInput): Foreshadowing {
    const projectId = assertNonEmptyString(input.projectId, 'Project id');
    const foreshadowingId = assertNonEmptyString(input.foreshadowingId, 'Foreshadowing id');
    const title = assertNonEmptyString(input.title, 'Foreshadowing title');
    const projectPath = this.projectService.getProjectPathOrThrow(projectId);
    const now = new Date().toISOString();
    const targetChapterId = optionalString(input.targetChapterId) || null;
    const shouldUpdateOccurrences = Object.prototype.hasOwnProperty.call(input, 'occurrences');
    const occurrences = shouldUpdateOccurrences ? normalizeOccurrences(input.occurrences) : undefined;

    return withProjectDatabase(projectPath, (db) => {
      const save = db.transaction(() => {
        const storyRelations = new StoryRelationService(db);
        storyRelations.ensureChapters(projectId, [
          ...(targetChapterId ? [targetChapterId] : []),
          ...(occurrences?.map((occurrence) => occurrence.chapterId) ?? [])
        ]);

        const result = db
          .prepare(
            `UPDATE foreshadowings
             SET title = ?, summary = ?, description = ?, type = ?, importance = ?,
                 status = ?, visibility = ?, surface = ?, truth = ?, misdirection = ?,
                 author_note = ?, target_chapter_id = ?, updated_at = ?
             WHERE project_id = ? AND id = ?`
          )
          .run(
            title,
            optionalString(input.summary),
            optionalString(input.description),
            normalizeEnum(input.type, TYPES, 'mystery'),
            normalizeEnum(input.importance, IMPORTANCE, 'branch'),
            normalizeEnum(input.status, STATUSES, 'idea'),
            normalizeEnum(input.visibility, VISIBILITY, 'normal'),
            optionalString(input.surface),
            optionalString(input.truth),
            optionalString(input.misdirection),
            optionalString(input.authorNote),
            targetChapterId,
            now,
            projectId,
            foreshadowingId
          );

        if (result.changes === 0) {
          throw new DomainError('FORESHADOWING_NOT_FOUND', 'Foreshadowing not found');
        }

        if (occurrences) {
          syncOccurrences(db, projectId, foreshadowingId, occurrences, now);
        }

        this.projectService.touchProject(db, projectId, now);
      });

      save();
      return readForeshadowing(db, projectId, foreshadowingId);
    });
  }

  upsertOccurrence(input: UpsertForeshadowingOccurrenceInput): Foreshadowing {
    const projectId = assertNonEmptyString(input.projectId, 'Project id');
    const foreshadowingId = assertNonEmptyString(input.foreshadowingId, 'Foreshadowing id');
    const chapterId = assertNonEmptyString(input.chapterId, 'Occurrence chapter id');
    const requestedOccurrenceId = optionalString(input.occurrenceId);
    const role = normalizeEnum(input.role, OCCURRENCE_ROLES, 'develop');
    const note = optionalString(input.note);
    const projectPath = this.projectService.getProjectPathOrThrow(projectId);
    const now = new Date().toISOString();

    return withProjectDatabase(projectPath, (db) => {
      const save = db.transaction(() => {
        const storyRelations = new StoryRelationService(db);
        storyRelations.ensureChapters(projectId, [chapterId]);
        ensureForeshadowingExists(db, projectId, foreshadowingId);

        const requestedOccurrence = requestedOccurrenceId
          ? (db
              .prepare('SELECT id, foreshadowing_id FROM foreshadowing_occurrences WHERE id = ?')
              .get(requestedOccurrenceId) as { id: string; foreshadowing_id: string } | undefined)
          : undefined;
        if (requestedOccurrence && requestedOccurrence.foreshadowing_id !== foreshadowingId) {
          throw new DomainError('FORESHADOWING_OCCURRENCE_NOT_FOUND', 'Foreshadowing occurrence not found');
        }

        const sameChapterOccurrence = db
          .prepare(
            `SELECT id
             FROM foreshadowing_occurrences
             WHERE foreshadowing_id = ? AND chapter_id = ?
             ORDER BY sort_order ASC, created_at ASC
             LIMIT 1`
          )
          .get(foreshadowingId, chapterId) as { id: string } | undefined;
        const occurrenceId = requestedOccurrence?.id ?? sameChapterOccurrence?.id ?? randomUUID();
        const existing = db
          .prepare('SELECT id FROM foreshadowing_occurrences WHERE id = ? AND foreshadowing_id = ?')
          .get(occurrenceId, foreshadowingId);

        if (existing) {
          db.prepare(
            `UPDATE foreshadowing_occurrences
             SET chapter_id = ?, role = ?, note = ?, updated_at = ?
             WHERE id = ? AND foreshadowing_id = ?`
          ).run(chapterId, role, note, now, occurrenceId, foreshadowingId);
        } else {
          const sortOrder = (
            db
              .prepare(
                `SELECT COALESCE(MAX(sort_order), -1) + 1 AS next_order
                 FROM foreshadowing_occurrences
                 WHERE foreshadowing_id = ?`
              )
              .get(foreshadowingId) as { next_order: number }
          ).next_order;
          db.prepare(
            `INSERT INTO foreshadowing_occurrences (
               id, project_id, foreshadowing_id, chapter_id, role, note,
               sort_order, created_at, updated_at
             ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
          ).run(occurrenceId, projectId, foreshadowingId, chapterId, role, note, sortOrder, now, now);
        }

        db.prepare(
          `DELETE FROM foreshadowing_occurrences
           WHERE foreshadowing_id = ? AND chapter_id = ? AND id <> ?`
        ).run(foreshadowingId, chapterId, occurrenceId);
        normalizeOccurrenceOrder(db, foreshadowingId);
        refreshForeshadowingStatuses(db, projectId, [foreshadowingId], now);
        this.projectService.touchProject(db, projectId, now);
      });

      save();
      return readForeshadowing(db, projectId, foreshadowingId);
    });
  }

  deleteOccurrence(input: DeleteForeshadowingOccurrenceInput): Foreshadowing {
    const projectId = assertNonEmptyString(input.projectId, 'Project id');
    const foreshadowingId = assertNonEmptyString(input.foreshadowingId, 'Foreshadowing id');
    const occurrenceId = assertNonEmptyString(input.occurrenceId, 'Foreshadowing occurrence id');
    const projectPath = this.projectService.getProjectPathOrThrow(projectId);
    const now = new Date().toISOString();

    return recycle(projectPath, 'foreshadowing_occurrences', occurrenceId, (db) => {
      const remove = db.transaction(() => {
        ensureForeshadowingExists(db, projectId, foreshadowingId);
        const result = db
          .prepare('DELETE FROM foreshadowing_occurrences WHERE id = ? AND foreshadowing_id = ?')
          .run(occurrenceId, foreshadowingId);
        if (result.changes === 0) {
          throw new DomainError('FORESHADOWING_OCCURRENCE_NOT_FOUND', 'Foreshadowing occurrence not found');
        }
        normalizeOccurrenceOrder(db, foreshadowingId);
        refreshForeshadowingStatuses(db, projectId, [foreshadowingId], now);
        this.projectService.touchProject(db, projectId, now);
      });

      remove();
      return readForeshadowing(db, projectId, foreshadowingId);
    });
  }

  delete(input: DeleteForeshadowingInput): { foreshadowingId: string } {
    const projectId = assertNonEmptyString(input.projectId, 'Project id');
    const foreshadowingId = assertNonEmptyString(input.foreshadowingId, 'Foreshadowing id');
    const projectPath = this.projectService.getProjectPathOrThrow(projectId);

    return recycle(projectPath, 'foreshadowings', foreshadowingId, (db) => {
      const result = db
        .prepare('DELETE FROM foreshadowings WHERE project_id = ? AND id = ?')
        .run(projectId, foreshadowingId);
      if (result.changes === 0) {
        throw new DomainError('FORESHADOWING_NOT_FOUND', 'Foreshadowing not found');
      }
      this.projectService.touchProject(db, projectId);
      return { foreshadowingId };
    });
  }
}

function normalizeOccurrences(
  value: UpdateForeshadowingInput['occurrences']
): Array<{ id: string; chapterId: string; role: ForeshadowingOccurrenceRole; note: string }> {
  if (!Array.isArray(value)) {
    return [];
  }

  return value.map((occurrence) => ({
    id: optionalString(occurrence.id) || randomUUID(),
    chapterId: assertNonEmptyString(occurrence.chapterId, 'Occurrence chapter id'),
    role: normalizeEnum(occurrence.role, OCCURRENCE_ROLES, 'develop'),
    note: optionalString(occurrence.note)
  }));
}

function syncOccurrences(
  db: Parameters<typeof readForeshadowing>[0],
  projectId: string,
  foreshadowingId: string,
  occurrences: Array<{ id: string; chapterId: string; role: ForeshadowingOccurrenceRole; note: string }>,
  now: string
): void {
  const chapterIds = new Set<string>();
  for (const occurrence of occurrences) {
    if (chapterIds.has(occurrence.chapterId)) {
      throw new DomainError(
        'FORESHADOWING_OCCURRENCE_DUPLICATE_CHAPTER',
        'A foreshadowing can only have one occurrence per chapter'
      );
    }
    chapterIds.add(occurrence.chapterId);
  }

  const existingRows = db
    .prepare('SELECT id, foreshadowing_id FROM foreshadowing_occurrences WHERE foreshadowing_id = ?')
    .all(foreshadowingId) as Array<{ id: string; foreshadowing_id: string }>;
  const existingIds = new Set(existingRows.map((row) => row.id));
  const requestedIds = new Set(occurrences.map((occurrence) => occurrence.id));
  const remove = db.prepare('DELETE FROM foreshadowing_occurrences WHERE id = ? AND foreshadowing_id = ?');
  for (const row of existingRows) {
    if (!requestedIds.has(row.id)) {
      remove.run(row.id, foreshadowingId);
    }
  }

  const insert = db.prepare(
    `INSERT INTO foreshadowing_occurrences (
       id, project_id, foreshadowing_id, chapter_id, role, note,
       sort_order, created_at, updated_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );
  const update = db.prepare(
    `UPDATE foreshadowing_occurrences
     SET chapter_id = ?, role = ?, note = ?, sort_order = ?, updated_at = ?
     WHERE id = ? AND foreshadowing_id = ?`
  );

  occurrences.forEach((occurrence, index) => {
    if (existingIds.has(occurrence.id)) {
      update.run(
        occurrence.chapterId,
        occurrence.role,
        occurrence.note,
        index,
        now,
        occurrence.id,
        foreshadowingId
      );
    } else {
      const conflicting = db
        .prepare('SELECT foreshadowing_id FROM foreshadowing_occurrences WHERE id = ?')
        .get(occurrence.id) as { foreshadowing_id: string } | undefined;
      if (conflicting) {
        throw new DomainError('FORESHADOWING_OCCURRENCE_ID_CONFLICT', 'Foreshadowing occurrence id already exists');
      }
      insert.run(
        occurrence.id,
        projectId,
        foreshadowingId,
        occurrence.chapterId,
        occurrence.role,
        occurrence.note,
        index,
        now,
        now
      );
    }
  });
}

function ensureForeshadowingExists(
  db: Parameters<typeof readForeshadowing>[0],
  projectId: string,
  foreshadowingId: string
): ForeshadowingRow {
  const row = db
    .prepare('SELECT * FROM foreshadowings WHERE project_id = ? AND id = ?')
    .get(projectId, foreshadowingId) as ForeshadowingRow | undefined;
  if (!row) {
    throw new DomainError('FORESHADOWING_NOT_FOUND', 'Foreshadowing not found');
  }
  return row;
}

function normalizeOccurrenceOrder(db: Parameters<typeof readForeshadowing>[0], foreshadowingId: string): void {
  const rows = db
    .prepare(
      `SELECT id
       FROM foreshadowing_occurrences
       WHERE foreshadowing_id = ?
       ORDER BY sort_order ASC, created_at ASC, id ASC`
    )
    .all(foreshadowingId) as Array<{ id: string }>;
  const update = db.prepare('UPDATE foreshadowing_occurrences SET sort_order = ? WHERE id = ?');
  rows.forEach((row, index) => update.run(index, row.id));
}

function readForeshadowing(
  db: import('better-sqlite3').Database,
  projectId: string,
  foreshadowingId: string
): Foreshadowing {
  const row = ensureForeshadowingExists(db, projectId, foreshadowingId);
  const occurrences = db
    .prepare(
      `SELECT *
       FROM foreshadowing_occurrences
       WHERE foreshadowing_id = ?
       ORDER BY sort_order ASC, created_at ASC`
    )
    .all(foreshadowingId) as OccurrenceRow[];
  const linkedCharacterIds =
    new StoryRelationService(db).listCharacterIdsByForeshadowing(projectId, [foreshadowingId]).get(foreshadowingId) ??
    [];
  return mapForeshadowing(row, occurrences.map(mapOccurrence), linkedCharacterIds);
}

function normalizeEnum<T extends string>(value: unknown, allowed: Set<T>, fallback: T): T {
  return typeof value === 'string' && allowed.has(value as T) ? (value as T) : fallback;
}

function mapForeshadowing(
  row: ForeshadowingRow,
  occurrences: ForeshadowingOccurrence[],
  linkedCharacterIds: string[]
): Foreshadowing {
  return {
    id: row.id,
    projectId: row.project_id,
    title: row.title,
    summary: row.summary,
    description: row.description,
    type: normalizeEnum(row.type, TYPES, 'mystery'),
    importance: normalizeEnum(row.importance, IMPORTANCE, 'branch'),
    status: normalizeEnum(row.status, STATUSES, 'idea'),
    visibility: normalizeEnum(row.visibility, VISIBILITY, 'normal'),
    surface: row.surface,
    truth: row.truth,
    misdirection: row.misdirection,
    authorNote: row.author_note,
    targetChapterId: row.target_chapter_id ?? null,
    occurrences,
    linkedCharacterIds,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}

function mapOccurrence(row: OccurrenceRow): ForeshadowingOccurrence {
  return {
    id: row.id,
    chapterId: row.chapter_id,
    role: normalizeEnum(row.role, OCCURRENCE_ROLES, 'develop'),
    note: row.note,
    sortOrder: Number(row.sort_order ?? 0),
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}
