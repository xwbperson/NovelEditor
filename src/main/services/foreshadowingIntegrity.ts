import type BetterSqlite3 from 'better-sqlite3';
import type {
  ForeshadowingOccurrenceRole,
  ForeshadowingStatus
} from '../../shared/types/domain';
import { statusFromOccurrences } from '../../shared/utils/foreshadowing';

const STATUSES = new Set<ForeshadowingStatus>([
  'idea',
  'pending',
  'planted',
  'developing',
  'pending_recovery',
  'recovered',
  'abandoned'
]);
const OCCURRENCE_ROLES = new Set<ForeshadowingOccurrenceRole>(['plant', 'hint', 'develop', 'reveal', 'recover']);

export function collectForeshadowingIdsForChapters(
  db: BetterSqlite3.Database,
  projectId: string,
  chapterIds: string[]
): string[] {
  const uniqueChapterIds = Array.from(new Set(chapterIds.filter(Boolean)));
  if (uniqueChapterIds.length === 0) {
    return [];
  }

  const placeholders = uniqueChapterIds.map(() => '?').join(', ');
  const rows = db
    .prepare(
      `SELECT DISTINCT foreshadowing_id
       FROM foreshadowing_occurrences
       WHERE project_id = ? AND chapter_id IN (${placeholders})`
    )
    .all(projectId, ...uniqueChapterIds) as Array<{ foreshadowing_id: string }>;

  return rows.map((row) => row.foreshadowing_id);
}

export function refreshForeshadowingStatuses(
  db: BetterSqlite3.Database,
  projectId: string,
  foreshadowingIds: string[],
  now: string
): void {
  const uniqueIds = Array.from(new Set(foreshadowingIds.filter(Boolean)));
  if (uniqueIds.length === 0) {
    return;
  }

  const readForeshadowing = db.prepare(
    'SELECT status FROM foreshadowings WHERE project_id = ? AND id = ?'
  );
  const readOccurrences = db.prepare(
    `SELECT id, role, sort_order
     FROM foreshadowing_occurrences
     WHERE foreshadowing_id = ?
     ORDER BY sort_order ASC, created_at ASC, id ASC`
  );
  const updateOccurrenceOrder = db.prepare(
    'UPDATE foreshadowing_occurrences SET sort_order = ? WHERE id = ?'
  );
  const updateStatus = db.prepare(
    'UPDATE foreshadowings SET status = ?, updated_at = ? WHERE project_id = ? AND id = ?'
  );

  for (const foreshadowingId of uniqueIds) {
    const foreshadowing = readForeshadowing.get(projectId, foreshadowingId) as
      | { status: string }
      | undefined;
    if (!foreshadowing) {
      continue;
    }

    const occurrences = readOccurrences.all(foreshadowingId) as Array<{
      id: string;
      role: string;
      sort_order: number;
    }>;
    occurrences.forEach((occurrence, index) => {
      if (occurrence.sort_order !== index) {
        updateOccurrenceOrder.run(index, occurrence.id);
      }
    });

    const nextStatus = statusFromOccurrences(
      normalizeEnum(foreshadowing.status, STATUSES, 'idea'),
      occurrences.map((occurrence) => normalizeEnum(occurrence.role, OCCURRENCE_ROLES, 'develop'))
    );
    updateStatus.run(nextStatus, now, projectId, foreshadowingId);
  }
}

function normalizeEnum<T extends string>(value: unknown, allowed: Set<T>, fallback: T): T {
  return typeof value === 'string' && allowed.has(value as T) ? (value as T) : fallback;
}
