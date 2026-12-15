import { recycle } from './bookRecycle';
import { randomUUID } from 'node:crypto';
import { assertNonEmptyString, optionalString } from '../../shared/validators/inputs';
import type { CreateOutlineNodeInput, DeleteOutlineNodeInput, UpdateOutlineNodeInput } from '../../shared/types/api';
import type { OutlineNode, OutlineStatus } from '../../shared/types/domain';
import { withProjectDatabase } from '../db/connection';
import { DomainError } from './errors';
import { ProjectService } from './ProjectService';
import { mapOutlineNode } from './rowMappers';
import { normalizeRelationIds, StoryRelationService } from './StoryRelationService';

const OUTLINE_STATUSES = new Set<OutlineStatus>(['idea', 'planned', 'writing', 'done', 'discarded']);

export class OutlineService {
  constructor(private readonly projectService: ProjectService) {}

  list(projectId: string): OutlineNode[] {
    const projectPath = this.projectService.getProjectPathOrThrow(projectId);
    return withProjectDatabase(projectPath, (db) => {
      const storyRelations = new StoryRelationService(db);
      const nodes = db
        .prepare('SELECT * FROM outline_nodes WHERE project_id = ? ORDER BY parent_id ASC, sort_order ASC, created_at ASC')
        .all(projectId)
        .map((row) => mapOutlineNode(row as Parameters<typeof mapOutlineNode>[0]));
      const linkedChapterIds = storyRelations.listLinkedChapterIds('outline', nodes.map((node) => node.id));

      return nodes.map((node) => ({
        ...node,
        linkedChapterId: null,
        linkedChapterIds: linkedChapterIds.get(node.id) ?? []
      }));
    });
  }

  create(input: CreateOutlineNodeInput): OutlineNode {
    const projectId = assertNonEmptyString(input.projectId, 'Project id');
    const title = assertNonEmptyString(input.title, 'Outline title');
    const parentId = optionalString(input.parentId) || null;
    const afterNodeId = optionalString(input.afterNodeId) || null;
    const projectPath = this.projectService.getProjectPathOrThrow(projectId);
    const nodeId = randomUUID();
    const now = new Date().toISOString();

    return withProjectDatabase(projectPath, (db) => {
      const createNode = db.transaction(() => {
        if (parentId) {
          const parent = db.prepare('SELECT id FROM outline_nodes WHERE project_id = ? AND id = ?').get(projectId, parentId);
          if (!parent) {
            throw new DomainError('OUTLINE_PARENT_NOT_FOUND', 'Outline parent not found');
          }
        }

        let sortOrder: number;
        let orderedSiblingIdsAfterCreate: string[] | undefined;
        if (afterNodeId) {
          const afterNode = db
            .prepare('SELECT id, parent_id, sort_order FROM outline_nodes WHERE project_id = ? AND id = ?')
            .get(projectId, afterNodeId) as { id: string; parent_id: string | null; sort_order: number } | undefined;
          if (!afterNode) {
            throw new DomainError('OUTLINE_AFTER_NODE_NOT_FOUND', 'Outline after node not found');
          }
          if ((afterNode.parent_id ?? null) !== parentId) {
            throw new DomainError('OUTLINE_AFTER_NODE_PARENT_MISMATCH', 'Outline after node parent mismatch');
          }

          const siblings = db
            .prepare(
              `SELECT id
               FROM outline_nodes
               WHERE project_id = ?
                 AND (parent_id = ? OR (parent_id IS NULL AND ? IS NULL))
               ORDER BY sort_order ASC, created_at ASC, id ASC`
            )
            .all(projectId, parentId, parentId) as Array<{ id: string }>;
          const afterIndex = siblings.findIndex((sibling) => sibling.id === afterNodeId);
          if (afterIndex < 0) {
            throw new DomainError('OUTLINE_AFTER_NODE_NOT_FOUND', 'Outline after node not found');
          }

          orderedSiblingIdsAfterCreate = [
            ...siblings.slice(0, afterIndex + 1).map((sibling) => sibling.id),
            nodeId,
            ...siblings.slice(afterIndex + 1).map((sibling) => sibling.id)
          ];
          sortOrder = afterIndex + 1;
        } else {
          sortOrder = (
            db
              .prepare(
                `SELECT COALESCE(MAX(sort_order), -1) + 1 AS next_order
                 FROM outline_nodes
                 WHERE project_id = ?
                   AND (parent_id = ? OR (parent_id IS NULL AND ? IS NULL))`
              )
              .get(projectId, parentId, parentId) as { next_order: number }
          ).next_order;
        }

        db.prepare(
          `INSERT INTO outline_nodes (
             id, project_id, parent_id, title, content, status,
             sort_order, linked_chapter_id, created_at, updated_at
           ) VALUES (?, ?, ?, ?, '', 'idea', ?, NULL, ?, ?)`
        ).run(nodeId, projectId, parentId, title, sortOrder, now, now);

        if (orderedSiblingIdsAfterCreate) {
          const reorderSibling = db.prepare(
            `UPDATE outline_nodes
             SET sort_order = ?
             WHERE project_id = ? AND id = ?`
          );
          orderedSiblingIdsAfterCreate.forEach((id, index) => {
            reorderSibling.run(index, projectId, id);
          });
        }

        this.projectService.touchProject(db, projectId, now);
      });

      createNode();
      const row = db.prepare('SELECT * FROM outline_nodes WHERE id = ?').get(nodeId);
      return mapOutlineNode(row as Parameters<typeof mapOutlineNode>[0]);
    });
  }

  update(input: UpdateOutlineNodeInput): OutlineNode {
    const projectId = assertNonEmptyString(input.projectId, 'Project id');
    const nodeId = assertNonEmptyString(input.nodeId, 'Outline node id');
    const title = assertNonEmptyString(input.title, 'Outline title');
    const content = optionalString(input.content);
    const status = OUTLINE_STATUSES.has(input.status ?? 'idea') ? input.status ?? 'idea' : 'idea';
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
      const updateNode = db.transaction(() => {
        const storyRelations = new StoryRelationService(db);

        const result = db
          .prepare(
            `UPDATE outline_nodes
             SET title = ?, content = ?, status = ?, updated_at = ?
             WHERE project_id = ? AND id = ?`
          )
          .run(title, content, status, now, projectId, nodeId);

        if (result.changes === 0) {
          throw new DomainError('OUTLINE_NODE_NOT_FOUND', 'Outline node not found');
        }
        storyRelations.replaceEntityChapters(projectId, 'outline', nodeId, linkedChapterIds, now);
        this.projectService.touchProject(db, projectId, now);
      });

      updateNode();
      const row = db.prepare('SELECT * FROM outline_nodes WHERE id = ?').get(nodeId);
      return {
        ...mapOutlineNode(row as Parameters<typeof mapOutlineNode>[0]),
        linkedChapterId: null,
        linkedChapterIds
      };
    });
  }

  delete(input: DeleteOutlineNodeInput): { nodeId: string } {
    const projectId = assertNonEmptyString(input.projectId, 'Project id');
    const nodeId = assertNonEmptyString(input.nodeId, 'Outline node id');
    const projectPath = this.projectService.getProjectPathOrThrow(projectId);

    return recycle(projectPath, 'outline_nodes', nodeId, (db) => {
      const result = db.prepare('DELETE FROM outline_nodes WHERE project_id = ? AND id = ?').run(projectId, nodeId);
      if (result.changes === 0) {
        throw new DomainError('OUTLINE_NODE_NOT_FOUND', 'Outline node not found');
      }
      this.projectService.touchProject(db, projectId);
      return { nodeId };
    });
  }
}
