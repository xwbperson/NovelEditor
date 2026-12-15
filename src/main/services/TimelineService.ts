import { recycle } from './bookRecycle';
import { randomUUID } from 'node:crypto';
import type BetterSqlite3 from 'better-sqlite3';
import { assertNonEmptyString, optionalString } from '../../shared/validators/inputs';
import type { CreateTimelineEventInput, DeleteTimelineEventInput, UpdateTimelineEventInput } from '../../shared/types/api';
import type { TimelineEvent, TimelineLaneSide } from '../../shared/types/domain';
import { withProjectDatabase } from '../db/connection';
import { DomainError } from './errors';
import { ProjectService } from './ProjectService';
import { mapTimelineEvent } from './rowMappers';
import { normalizeRelationIds, StoryRelationService } from './StoryRelationService';

type TimelineEventRecord = {
  id: string;
  lane_id?: string | null;
  lane_side?: string | null;
  lane_order?: number | null;
  lane_name?: string | null;
  anchor_event_id?: string | null;
  return_event_id?: string | null;
  story_time_sort?: number | null;
};

const MAIN_TIMELINE_LANE_ID = 'main';
const TIMELINE_LANE_SIDES = new Set<TimelineLaneSide>(['main', 'left', 'right']);

function defaultLaneName(side: TimelineLaneSide, laneOrder: number): string {
  if (side === 'main') {
    return '主线';
  }

  return `${side === 'left' ? '左支线' : '右支线'} ${Math.max(1, laneOrder)}`;
}

function normalizeLaneSide(value: unknown): TimelineLaneSide {
  return TIMELINE_LANE_SIDES.has(value as TimelineLaneSide) ? (value as TimelineLaneSide) : 'main';
}

function hasInputValue<T extends object>(input: T, key: keyof T): boolean {
  return Object.prototype.hasOwnProperty.call(input, key);
}

function getTimelineEventRecord(
  db: BetterSqlite3.Database,
  projectId: string,
  eventId: string
): TimelineEventRecord | undefined {
  return db
    .prepare('SELECT * FROM timeline_events WHERE project_id = ? AND id = ?')
    .get(projectId, eventId) as TimelineEventRecord | undefined;
}

export class TimelineService {
  constructor(private readonly projectService: ProjectService) {}

  list(projectId: string): TimelineEvent[] {
    const projectPath = this.projectService.getProjectPathOrThrow(projectId);
    return withProjectDatabase(projectPath, (db) => {
      const storyRelations = new StoryRelationService(db);
      const events = db
        .prepare(
          `SELECT *
           FROM timeline_events
           WHERE project_id = ?
           ORDER BY
             CASE lane_side WHEN 'main' THEN 0 WHEN 'left' THEN 1 ELSE 2 END,
             lane_order ASC,
             lane_id ASC,
             story_time_sort ASC,
             created_at ASC`
        )
        .all(projectId)
        .map((row) => mapTimelineEvent(row as Parameters<typeof mapTimelineEvent>[0]));
      const linkedChapterIds = storyRelations.listLinkedChapterIds('timeline', events.map((event) => event.id));

      return events.map((event) => ({
        ...event,
        linkedChapterId: null,
        linkedChapterIds: linkedChapterIds.get(event.id) ?? []
      }));
    });
  }

  create(input: CreateTimelineEventInput): TimelineEvent {
    const projectId = assertNonEmptyString(input.projectId, 'Project id');
    const title = assertNonEmptyString(input.title, 'Timeline event title');
    const afterEventId = optionalString(input.afterEventId) || null;
    const anchorEventId = optionalString(input.anchorEventId) || null;
    const returnEventId = optionalString(input.returnEventId) || null;
    const projectPath = this.projectService.getProjectPathOrThrow(projectId);
    const eventId = randomUUID();
    const now = new Date().toISOString();

    return withProjectDatabase(projectPath, (db) => {
      const createEvent = db.transaction(() => {
        let laneSide = normalizeLaneSide(input.laneSide);
        let laneId = optionalString(input.laneId) || (laneSide === 'main' ? MAIN_TIMELINE_LANE_ID : `${laneSide}-${eventId}`);
        let laneOrder =
          Number.isFinite(input.laneOrder) && typeof input.laneOrder === 'number'
            ? Math.max(0, Math.trunc(input.laneOrder))
            : laneSide === 'main'
              ? 0
              : (
                  db
                    .prepare(
                      `SELECT COALESCE(MAX(lane_order), 0) + 1 AS next_order
                       FROM timeline_events
                       WHERE project_id = ? AND lane_side = ?`
                    )
                    .get(projectId, laneSide) as { next_order: number }
                ).next_order;
        let laneName = optionalString(input.laneName) || defaultLaneName(laneSide, laneOrder);
        let normalizedAnchorEventId = anchorEventId;
        let orderedLaneIdsAfterCreate: string[] | undefined;

        if (afterEventId) {
          const afterEvent = getTimelineEventRecord(db, projectId, afterEventId);
          if (!afterEvent) {
            throw new DomainError('TIMELINE_AFTER_EVENT_NOT_FOUND', 'Timeline after event not found');
          }

          laneId = afterEvent.lane_id || MAIN_TIMELINE_LANE_ID;
          laneSide = normalizeLaneSide(afterEvent.lane_side);
          laneOrder = Number(afterEvent.lane_order ?? 0);
          laneName = optionalString(afterEvent.lane_name) || defaultLaneName(laneSide, laneOrder);
          normalizedAnchorEventId = afterEvent.anchor_event_id ?? null;

          const laneEvents = db
            .prepare(
              `SELECT id
               FROM timeline_events
               WHERE project_id = ? AND lane_id = ?
               ORDER BY story_time_sort ASC, created_at ASC, id ASC`
            )
            .all(projectId, laneId) as Array<{ id: string }>;
          const afterIndex = laneEvents.findIndex((event) => event.id === afterEventId);
          if (afterIndex < 0) {
            throw new DomainError('TIMELINE_AFTER_EVENT_NOT_FOUND', 'Timeline after event not found');
          }

          orderedLaneIdsAfterCreate = [
            ...laneEvents.slice(0, afterIndex + 1).map((event) => event.id),
            eventId,
            ...laneEvents.slice(afterIndex + 1).map((event) => event.id)
          ];
        }

        if (laneSide === 'main') {
          laneId = MAIN_TIMELINE_LANE_ID;
          laneOrder = 0;
          normalizedAnchorEventId = null;
        } else if (normalizedAnchorEventId) {
          const anchorEvent = getTimelineEventRecord(db, projectId, normalizedAnchorEventId);
          if (!anchorEvent) {
            throw new DomainError('TIMELINE_ANCHOR_EVENT_NOT_FOUND', 'Timeline anchor event not found');
          }
        }

        if (returnEventId) {
          const returnEvent = getTimelineEventRecord(db, projectId, returnEventId);
          if (!returnEvent) {
            throw new DomainError('TIMELINE_RETURN_EVENT_NOT_FOUND', 'Timeline return event not found');
          }
          if (normalizeLaneSide(returnEvent.lane_side) !== 'main') {
            throw new DomainError('TIMELINE_RETURN_EVENT_NOT_MAIN', 'Timeline return event must be on main lane');
          }
        }

        const storyTimeSort = orderedLaneIdsAfterCreate
          ? orderedLaneIdsAfterCreate.indexOf(eventId)
          : (
              db
                .prepare(
                  `SELECT COALESCE(MAX(story_time_sort), -1) + 1 AS next_order
                   FROM timeline_events
                   WHERE project_id = ? AND lane_id = ?`
                )
                .get(projectId, laneId) as { next_order: number }
            ).next_order;

        db.prepare(
          `INSERT INTO timeline_events (
             id, project_id, title, story_time_label, story_time_sort,
             description, linked_chapter_id, lane_id, lane_side, lane_order,
             lane_name, anchor_event_id, return_event_id, created_at, updated_at
           ) VALUES (?, ?, ?, '', ?, '', NULL, ?, ?, ?, ?, ?, ?, ?, ?)`
        ).run(
          eventId,
          projectId,
          title,
          storyTimeSort,
          laneId,
          laneSide,
          laneOrder,
          laneName,
          normalizedAnchorEventId,
          returnEventId,
          now,
          now
        );

        if (orderedLaneIdsAfterCreate) {
          const reorderEvent = db.prepare(
            `UPDATE timeline_events
             SET story_time_sort = ?
             WHERE project_id = ? AND id = ?`
          );
          orderedLaneIdsAfterCreate.forEach((id, index) => {
            reorderEvent.run(index, projectId, id);
          });
        }

        this.projectService.touchProject(db, projectId, now);
      });

      createEvent();
      const row = db.prepare('SELECT * FROM timeline_events WHERE id = ?').get(eventId);
      return mapTimelineEvent(row as Parameters<typeof mapTimelineEvent>[0]);
    });
  }

  update(input: UpdateTimelineEventInput): TimelineEvent {
    const projectId = assertNonEmptyString(input.projectId, 'Project id');
    const eventId = assertNonEmptyString(input.eventId, 'Timeline event id');
    const title = assertNonEmptyString(input.title, 'Timeline event title');
    const linkedChapterIds = normalizeRelationIds(
      Array.isArray(input.linkedChapterIds)
        ? input.linkedChapterIds
        : optionalString(input.linkedChapterId)
          ? [input.linkedChapterId]
          : []
    );
    const projectPath = this.projectService.getProjectPathOrThrow(projectId);
    const now = new Date().toISOString();

    return withProjectDatabase(projectPath, (db) => {
      const updateEvent = db.transaction(() => {
        const storyRelations = new StoryRelationService(db);
        const currentEvent = getTimelineEventRecord(db, projectId, eventId);
        if (!currentEvent) {
          throw new DomainError('TIMELINE_EVENT_NOT_FOUND', 'Timeline event not found');
        }

        let laneSide = hasInputValue(input, 'laneSide') ? normalizeLaneSide(input.laneSide) : normalizeLaneSide(currentEvent.lane_side);
        let laneId = hasInputValue(input, 'laneId')
          ? optionalString(input.laneId) || (laneSide === 'main' ? MAIN_TIMELINE_LANE_ID : currentEvent.lane_id || `${laneSide}-${eventId}`)
          : currentEvent.lane_id || MAIN_TIMELINE_LANE_ID;
        let laneOrder =
          Number.isFinite(input.laneOrder) && typeof input.laneOrder === 'number'
            ? Math.max(0, Math.trunc(input.laneOrder))
            : Number(currentEvent.lane_order ?? 0);
        let laneName = hasInputValue(input, 'laneName')
          ? optionalString(input.laneName)
          : optionalString(currentEvent.lane_name) || defaultLaneName(laneSide, laneOrder);
        let anchorEventId = hasInputValue(input, 'anchorEventId')
          ? optionalString(input.anchorEventId) || null
          : currentEvent.anchor_event_id ?? null;
        const returnEventId = hasInputValue(input, 'returnEventId')
          ? optionalString(input.returnEventId) || null
          : currentEvent.return_event_id ?? null;
        const storyTimeSort =
          Number.isFinite(input.storyTimeSort) && typeof input.storyTimeSort === 'number'
            ? Number(input.storyTimeSort)
            : Number(currentEvent.story_time_sort ?? 0);

        if (laneSide === 'main') {
          laneId = MAIN_TIMELINE_LANE_ID;
          laneOrder = 0;
          anchorEventId = null;
        } else if (anchorEventId) {
          const anchorEvent = getTimelineEventRecord(db, projectId, anchorEventId);
          if (!anchorEvent) {
            throw new DomainError('TIMELINE_ANCHOR_EVENT_NOT_FOUND', 'Timeline anchor event not found');
          }
        }

        if (returnEventId) {
          const returnEvent = getTimelineEventRecord(db, projectId, returnEventId);
          if (!returnEvent) {
            throw new DomainError('TIMELINE_RETURN_EVENT_NOT_FOUND', 'Timeline return event not found');
          }
          if (normalizeLaneSide(returnEvent.lane_side) !== 'main') {
            throw new DomainError('TIMELINE_RETURN_EVENT_NOT_MAIN', 'Timeline return event must be on main lane');
          }
        }

        const result = db
          .prepare(
            `UPDATE timeline_events
             SET title = ?, story_time_label = ?, story_time_sort = ?,
                 description = ?, lane_id = ?,
                 lane_side = ?, lane_order = ?, lane_name = ?, anchor_event_id = ?,
                 return_event_id = ?, updated_at = ?
             WHERE project_id = ? AND id = ?`
          )
          .run(
            title,
            optionalString(input.storyTimeLabel),
            storyTimeSort,
            optionalString(input.description),
            laneId,
            laneSide,
            laneOrder,
            laneName,
            anchorEventId,
            returnEventId,
            now,
            projectId,
            eventId
          );

        if (result.changes === 0) {
          throw new DomainError('TIMELINE_EVENT_NOT_FOUND', 'Timeline event not found');
        }

        if (hasInputValue(input, 'laneName')) {
          db
            .prepare(
              `UPDATE timeline_events
               SET lane_name = ?, updated_at = ?
               WHERE project_id = ? AND lane_id = ?`
            )
            .run(laneName || defaultLaneName(laneSide, laneOrder), now, projectId, laneId);
        }

        storyRelations.replaceEntityChapters(projectId, 'timeline', eventId, linkedChapterIds, now);
        this.projectService.touchProject(db, projectId, now);
      });

      updateEvent();
      const row = db.prepare('SELECT * FROM timeline_events WHERE id = ?').get(eventId);
      return {
        ...mapTimelineEvent(row as Parameters<typeof mapTimelineEvent>[0]),
        linkedChapterId: null,
        linkedChapterIds
      };
    });
  }

  delete(input: DeleteTimelineEventInput): { eventId: string } {
    const projectId = assertNonEmptyString(input.projectId, 'Project id');
    const eventId = assertNonEmptyString(input.eventId, 'Timeline event id');
    const projectPath = this.projectService.getProjectPathOrThrow(projectId);

    return recycle(projectPath, 'timeline_events', eventId, (db) => {
      const deleteEvent = db.transaction(() => {
        db
          .prepare('UPDATE timeline_events SET anchor_event_id = NULL WHERE project_id = ? AND anchor_event_id = ?')
          .run(projectId, eventId);
        db
          .prepare('UPDATE timeline_events SET return_event_id = NULL WHERE project_id = ? AND return_event_id = ?')
          .run(projectId, eventId);
        const result = db.prepare('DELETE FROM timeline_events WHERE project_id = ? AND id = ?').run(projectId, eventId);
        if (result.changes === 0) {
          throw new DomainError('TIMELINE_EVENT_NOT_FOUND', 'Timeline event not found');
        }
        this.projectService.touchProject(db, projectId);
      });

      deleteEvent();
      return { eventId };
    });
  }
}
