import { recycle } from './bookRecycle';
import { randomUUID } from 'node:crypto';
import { assertNonEmptyString, optionalString } from '../../shared/validators/inputs';
import type {
  CreateVolumeInput,
  DeleteVolumeInput,
  ReorderDirectoryInput,
  SplitVolumeAfterChapterInput,
  UpdateVolumeInput
} from '../../shared/types/api';
import type { ProjectOpenResult, VolumeSummary } from '../../shared/types/domain';
import { withProjectDatabase } from '../db/connection';
import { DomainError } from './errors';
import {
  collectForeshadowingIdsForChapters,
  refreshForeshadowingStatuses
} from './foreshadowingIntegrity';
import { sanitizeVolumeName } from './numbering';
import { ProjectService } from './ProjectService';
import { mapVolume } from './rowMappers';

export class VolumeService {
  constructor(private readonly projectService: ProjectService) {}

  list(projectId: string): VolumeSummary[] {
    const projectPath = this.projectService.getProjectPathOrThrow(projectId);
    return withProjectDatabase(projectPath, (db) =>
      db
        .prepare('SELECT * FROM volumes WHERE project_id = ? ORDER BY sort_order ASC, created_at ASC')
        .all(projectId)
        .map((row) => mapVolume(row as Parameters<typeof mapVolume>[0]))
    );
  }

  create(input: CreateVolumeInput): VolumeSummary {
    const projectId = assertNonEmptyString(input.projectId, 'Project id');
    const projectPath = this.projectService.getProjectPathOrThrow(projectId);
    const now = new Date().toISOString();
    const volumeId = randomUUID();

    return withProjectDatabase(projectPath, (db) => {
      const createVolume = db.transaction(() => {
        const sortOrder =
          Number(
            (
              db
                .prepare('SELECT COALESCE(MAX(sort_order), -1) + 1 AS next_order FROM volumes WHERE project_id = ?')
                .get(projectId) as { next_order: number }
            ).next_order
          ) || 0;

        db.prepare(
          `INSERT INTO volumes (id, project_id, title, description, sort_order, created_at, updated_at)
           VALUES (?, ?, ?, '', ?, ?, ?)`
        ).run(volumeId, projectId, '', sortOrder, now, now);
        this.projectService.touchProject(db, projectId, now);
      });

      createVolume();

      const row = db.prepare('SELECT * FROM volumes WHERE id = ?').get(volumeId);
      return mapVolume(row as Parameters<typeof mapVolume>[0]);
    });
  }

  update(input: UpdateVolumeInput): VolumeSummary {
    const projectId = assertNonEmptyString(input.projectId, 'Project id');
    const volumeId = assertNonEmptyString(input.volumeId, 'Volume id');
    const title = sanitizeVolumeName(optionalString(input.title));
    const description = optionalString(input.description);
    const projectPath = this.projectService.getProjectPathOrThrow(projectId);
    const now = new Date().toISOString();

    return withProjectDatabase(projectPath, (db) => {
      const updateVolume = db.transaction(() => {
        const result = db
          .prepare('UPDATE volumes SET title = ?, description = ?, updated_at = ? WHERE id = ? AND project_id = ?')
          .run(title, description, now, volumeId, projectId);

        if (result.changes === 0) {
          throw new DomainError('VOLUME_NOT_FOUND', 'Volume not found');
        }

        this.projectService.touchProject(db, projectId, now);
      });

      updateVolume();

      const row = db.prepare('SELECT * FROM volumes WHERE id = ?').get(volumeId);
      return mapVolume(row as Parameters<typeof mapVolume>[0]);
    });
  }

  delete(input: DeleteVolumeInput): ProjectOpenResult {
    const projectId = assertNonEmptyString(input.projectId, 'Project id');
    const volumeId = assertNonEmptyString(input.volumeId, 'Volume id');
    const strategy = input.strategy ?? 'deleteChapters';
    const projectPath = this.projectService.getProjectPathOrThrow(projectId);

    recycle(projectPath, 'volumes', volumeId, (db) => {
      const deleteVolume = db.transaction(() => {
        const volumeCount = (db.prepare('SELECT COUNT(*) AS count FROM volumes WHERE project_id = ?').get(projectId) as { count: number }).count;
        if (volumeCount <= 1) {
          throw new DomainError('LAST_VOLUME', 'At least one volume is required');
        }

        const volume = db
          .prepare('SELECT id, sort_order FROM volumes WHERE id = ? AND project_id = ?')
          .get(volumeId, projectId) as { id: string; sort_order: number } | undefined;

        if (!volume) {
          throw new DomainError('VOLUME_NOT_FOUND', 'Volume not found');
        }

        const now = new Date().toISOString();
        let affectedForeshadowingIds: string[] = [];

        if (strategy === 'moveChaptersToPreviousVolume') {
          const previousVolume = db
            .prepare(
              `SELECT id
               FROM volumes
               WHERE project_id = ? AND sort_order < ?
               ORDER BY sort_order DESC, created_at DESC
               LIMIT 1`
            )
            .get(projectId, volume.sort_order) as { id: string } | undefined;

          if (!previousVolume) {
            throw new DomainError('PREVIOUS_VOLUME_NOT_FOUND', 'No previous volume to receive chapters');
          }

          const nextOrder =
            Number(
              (
                db
                  .prepare(
                    'SELECT COALESCE(MAX(sort_order), -1) + 1 AS next_order FROM chapters WHERE project_id = ? AND volume_id = ?'
                  )
                  .get(projectId, previousVolume.id) as { next_order: number }
              ).next_order
            ) || 0;
          const chapters = db
            .prepare(
              `SELECT id
               FROM chapters
               WHERE project_id = ? AND volume_id = ?
               ORDER BY sort_order ASC, created_at ASC`
            )
            .all(projectId, volumeId) as Array<{ id: string }>;
          const moveChapter = db.prepare(
            `UPDATE chapters
             SET volume_id = ?, sort_order = ?, updated_at = ?
             WHERE project_id = ? AND id = ?`
          );

          chapters.forEach((chapter, index) => {
            moveChapter.run(previousVolume.id, nextOrder + index, now, projectId, chapter.id);
          });
        } else {
          const chapterIds = (
            db
              .prepare('SELECT id FROM chapters WHERE project_id = ? AND volume_id = ?')
              .all(projectId, volumeId) as Array<{ id: string }>
          ).map((chapter) => chapter.id);
          affectedForeshadowingIds = collectForeshadowingIdsForChapters(db, projectId, chapterIds);
        }

        const result = db.prepare('DELETE FROM volumes WHERE id = ? AND project_id = ?').run(volumeId, projectId);
        if (result.changes === 0) {
          throw new DomainError('VOLUME_NOT_FOUND', 'Volume not found');
        }

        db.prepare(
          `UPDATE volumes
           SET sort_order = sort_order - 1, updated_at = ?
           WHERE project_id = ? AND sort_order > ?`
        ).run(now, projectId, volume.sort_order);

        refreshForeshadowingStatuses(db, projectId, affectedForeshadowingIds, now);
        this.projectService.touchProject(db, projectId, now);
      });

      deleteVolume();
    });

    return this.projectService.open(projectId);
  }

  splitAfterChapter(input: SplitVolumeAfterChapterInput): ProjectOpenResult {
    const projectId = assertNonEmptyString(input.projectId, 'Project id');
    const chapterId = assertNonEmptyString(input.chapterId, 'Chapter id');
    const title = sanitizeVolumeName(optionalString(input.title));
    const projectPath = this.projectService.getProjectPathOrThrow(projectId);
    const now = new Date().toISOString();
    const volumeId = randomUUID();

    withProjectDatabase(projectPath, (db) => {
      const split = db.transaction(() => {
        const anchor = db
          .prepare('SELECT volume_id, sort_order FROM chapters WHERE project_id = ? AND id = ?')
          .get(projectId, chapterId) as { volume_id: string; sort_order: number } | undefined;

        if (!anchor) {
          throw new DomainError('CHAPTER_NOT_FOUND', 'Chapter not found');
        }

        const sourceVolume = db
          .prepare('SELECT sort_order FROM volumes WHERE project_id = ? AND id = ?')
          .get(projectId, anchor.volume_id) as { sort_order: number } | undefined;

        if (!sourceVolume) {
          throw new DomainError('VOLUME_NOT_FOUND', 'Volume not found');
        }

        const movingChapters = db
          .prepare(
            `SELECT id
             FROM chapters
             WHERE project_id = ? AND volume_id = ? AND sort_order > ?
             ORDER BY sort_order ASC, created_at ASC`
          )
          .all(projectId, anchor.volume_id, anchor.sort_order) as Array<{ id: string }>;

        if (movingChapters.length === 0) {
          throw new DomainError('NO_CHAPTERS_AFTER_SPLIT', 'No chapters after this chapter to split');
        }

        db.prepare(
          `UPDATE volumes
           SET sort_order = sort_order + 1, updated_at = ?
           WHERE project_id = ? AND sort_order > ?`
        ).run(now, projectId, sourceVolume.sort_order);

        db.prepare(
          `INSERT INTO volumes (id, project_id, title, description, sort_order, created_at, updated_at)
           VALUES (?, ?, ?, '', ?, ?, ?)`
        ).run(volumeId, projectId, title, sourceVolume.sort_order + 1, now, now);

        const moveChapter = db.prepare(
          `UPDATE chapters
           SET volume_id = ?, sort_order = ?, updated_at = ?
           WHERE project_id = ? AND id = ?`
        );

        movingChapters.forEach((chapter, index) => {
          moveChapter.run(volumeId, index, now, projectId, chapter.id);
        });

        this.projectService.touchProject(db, projectId, now);
      });

      split();
    });

    return this.projectService.open(projectId);
  }

  reorderDirectory(input: ReorderDirectoryInput): ProjectOpenResult {
    const projectId = assertNonEmptyString(input.projectId, 'Project id');
    const requestedVolumes = Array.isArray(input.volumes) ? input.volumes : [];
    const projectPath = this.projectService.getProjectPathOrThrow(projectId);
    const now = new Date().toISOString();

    withProjectDatabase(projectPath, (db) => {
      const reorder = db.transaction(() => {
        const existingVolumes = db.prepare('SELECT id FROM volumes WHERE project_id = ?').all(projectId) as Array<{ id: string }>;
        const existingChapters = db.prepare('SELECT id FROM chapters WHERE project_id = ?').all(projectId) as Array<{ id: string }>;
        const requestedVolumeIds = requestedVolumes.map((volume) => volume.volumeId);
        const requestedChapterIds = requestedVolumes.flatMap((volume) => volume.chapterIds);

        assertSameIdSet(existingVolumes.map((volume) => volume.id), requestedVolumeIds, 'DIRECTORY_VOLUME_MISMATCH', 'Volume order is incomplete');
        assertSameIdSet(existingChapters.map((chapter) => chapter.id), requestedChapterIds, 'DIRECTORY_CHAPTER_MISMATCH', 'Chapter order is incomplete');

        const updateVolume = db.prepare(
          `UPDATE volumes
           SET sort_order = ?, updated_at = ?
           WHERE project_id = ? AND id = ?`
        );
        const updateChapter = db.prepare(
          `UPDATE chapters
           SET volume_id = ?, sort_order = ?, updated_at = ?
           WHERE project_id = ? AND id = ?`
        );

        requestedVolumes.forEach((volume, volumeIndex) => {
          updateVolume.run(volumeIndex, now, projectId, volume.volumeId);
          volume.chapterIds.forEach((chapterId, chapterIndex) => {
            updateChapter.run(volume.volumeId, chapterIndex, now, projectId, chapterId);
          });
        });

        this.projectService.touchProject(db, projectId, now);
      });

      reorder();
    });

    return this.projectService.open(projectId);
  }
}

function assertSameIdSet(actualIds: string[], requestedIds: string[], code: string, message: string): void {
  const actual = new Set(actualIds);
  const requested = new Set(requestedIds);

  if (actual.size !== requested.size || actualIds.length !== requestedIds.length) {
    throw new DomainError(code, message);
  }

  for (const id of actual) {
    if (!requested.has(id)) {
      throw new DomainError(code, message);
    }
  }
}
