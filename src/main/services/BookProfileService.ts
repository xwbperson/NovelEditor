import { recycle } from './bookRecycle';
import { randomUUID } from 'node:crypto';
import type BetterSqlite3 from 'better-sqlite3';
import { assertNonEmptyString, optionalString } from '../../shared/validators/inputs';
import type {
  CreateWorldviewCategoryInput,
  CreateWorldviewEntryInput,
  DeleteWorldviewCategoryInput,
  DeleteWorldviewEntryInput,
  UpdateBookProfileInfoInput,
  UpdateWorldviewEntryInput
} from '../../shared/types/api';
import type {
  BookProfile,
  BookProfileInfo,
  NovelWritingStatus,
  WorldviewCategory,
  WorldviewEntry
} from '../../shared/types/domain';
import { withProjectDatabase } from '../db/connection';
import { DomainError } from './errors';
import { ProjectService } from './ProjectService';

type BookProfileRow = {
  id: string;
  name: string;
  author: string;
  description: string;
  cover_image?: string | null;
  novel_type: string;
  tags_json: string;
  synopsis: string;
  writing_status: string;
  updated_at: string;
};

type WorldviewCategoryRow = {
  id: string;
  project_id: string;
  name: string;
  sort_order: number;
  is_builtin: number;
  created_at: string;
  updated_at: string;
};

type WorldviewEntryRow = {
  id: string;
  project_id: string;
  category_id: string;
  title: string;
  summary: string;
  content: string;
  tags_json: string;
  author_note: string;
  sort_order: number;
  created_at: string;
  updated_at: string;
};

const WRITING_STATUSES = new Set<NovelWritingStatus>([
  'planning',
  'serializing',
  'paused',
  'completed',
  'abandoned'
]);

const BUILTIN_WORLDVIEW_CATEGORIES = [
  '时代背景',
  '世界结构',
  '地理区域',
  '势力格局',
  '力量规则',
  '社会制度',
  '基础规则',
  '历史事件',
  '禁忌与限制'
] as const;

export class BookProfileService {
  constructor(private readonly projectService: ProjectService) {}

  get(projectIdInput: string): BookProfile {
    const projectId = assertNonEmptyString(projectIdInput, 'Project id');
    const projectPath = this.projectService.getProjectPathOrThrow(projectId);

    return withProjectDatabase(projectPath, (db) => {
      ensureBuiltinCategories(db, projectId);
      return readBookProfile(db, projectId);
    });
  }

  updateInfo(input: UpdateBookProfileInfoInput): BookProfile {
    const projectId = assertNonEmptyString(input.projectId, 'Project id');
    const name = assertNonEmptyString(input.name, 'Book name');
    const projectPath = this.projectService.getProjectPathOrThrow(projectId);
    const now = new Date().toISOString();

    withProjectDatabase(projectPath, (db) => {
      const result = db
        .prepare(
          `UPDATE projects
           SET name = ?, author = ?, description = ?, cover_image = ?, novel_type = ?,
               tags_json = ?, synopsis = ?, writing_status = ?, updated_at = ?
           WHERE id = ?`
        )
        .run(
          name,
          optionalString(input.author),
          optionalString(input.description),
          normalizeNullableString(input.coverImage),
          optionalString(input.novelType),
          JSON.stringify(normalizeTags(input.tags)),
          optionalString(input.synopsis),
          normalizeWritingStatus(input.writingStatus),
          now,
          projectId
        );

      if (result.changes === 0) {
        throw new DomainError('PROJECT_NOT_FOUND', 'Project metadata not found');
      }
    });
    this.projectService.syncProjectIndex(projectId, now);
    return this.get(projectId);
  }

  createCategory(input: CreateWorldviewCategoryInput): WorldviewCategory {
    const projectId = assertNonEmptyString(input.projectId, 'Project id');
    const name = assertNonEmptyString(input.name, 'Worldview category name');
    const projectPath = this.projectService.getProjectPathOrThrow(projectId);
    const categoryId = randomUUID();
    const now = new Date().toISOString();

    const category = withProjectDatabase(projectPath, (db) => {
      ensureBuiltinCategories(db, projectId);
      const existing = db
        .prepare('SELECT id FROM worldview_categories WHERE project_id = ? AND name = ?')
        .get(projectId, name);
      if (existing) {
        throw new DomainError('WORLDVIEW_CATEGORY_EXISTS', 'Worldview category already exists');
      }
      const sortOrder = (
        db
          .prepare(
            'SELECT COALESCE(MAX(sort_order), -1) + 1 AS next_order FROM worldview_categories WHERE project_id = ?'
          )
          .get(projectId) as { next_order: number }
      ).next_order;
      db.prepare(
        `INSERT INTO worldview_categories (
           id, project_id, name, sort_order, is_builtin, created_at, updated_at
         ) VALUES (?, ?, ?, ?, 0, ?, ?)`
      ).run(categoryId, projectId, name, sortOrder, now, now);
      this.projectService.touchProject(db, projectId, now);
      return readCategory(db, categoryId);
    });
    this.projectService.syncProjectIndex(projectId, now);
    return category;
  }

  deleteCategory(input: DeleteWorldviewCategoryInput): { categoryId: string } {
    const projectId = assertNonEmptyString(input.projectId, 'Project id');
    const categoryId = assertNonEmptyString(input.categoryId, 'Worldview category id');
    const projectPath = this.projectService.getProjectPathOrThrow(projectId);
    const now = new Date().toISOString();

    recycle(projectPath, 'worldview_categories', categoryId, (db) => {
      const category = db
        .prepare('SELECT is_builtin FROM worldview_categories WHERE project_id = ? AND id = ?')
        .get(projectId, categoryId) as { is_builtin: number } | undefined;
      if (!category) {
        throw new DomainError('WORLDVIEW_CATEGORY_NOT_FOUND', 'Worldview category not found');
      }
      if (category.is_builtin === 1) {
        throw new DomainError('WORLDVIEW_CATEGORY_BUILTIN', 'Built-in worldview categories cannot be deleted');
      }
      db.prepare('DELETE FROM worldview_categories WHERE project_id = ? AND id = ?').run(projectId, categoryId);
      this.projectService.touchProject(db, projectId, now);
    });
    this.projectService.syncProjectIndex(projectId, now);
    return { categoryId };
  }

  createEntry(input: CreateWorldviewEntryInput): WorldviewEntry {
    const projectId = assertNonEmptyString(input.projectId, 'Project id');
    const categoryId = assertNonEmptyString(input.categoryId, 'Worldview category id');
    const title = assertNonEmptyString(input.title, 'Worldview entry title');
    const projectPath = this.projectService.getProjectPathOrThrow(projectId);
    const entryId = randomUUID();
    const now = new Date().toISOString();

    const entry = withProjectDatabase(projectPath, (db) => {
      ensureCategoryExists(db, projectId, categoryId);
      const sortOrder = (
        db
          .prepare(
            'SELECT COALESCE(MAX(sort_order), -1) + 1 AS next_order FROM worldview_entries WHERE category_id = ?'
          )
          .get(categoryId) as { next_order: number }
      ).next_order;
      db.prepare(
        `INSERT INTO worldview_entries (
           id, project_id, category_id, title, summary, content, tags_json,
           author_note, sort_order, created_at, updated_at
         ) VALUES (?, ?, ?, ?, '', '', '[]', '', ?, ?, ?)`
      ).run(entryId, projectId, categoryId, title, sortOrder, now, now);
      this.projectService.touchProject(db, projectId, now);
      return readEntry(db, entryId);
    });
    this.projectService.syncProjectIndex(projectId, now);
    return entry;
  }

  updateEntry(input: UpdateWorldviewEntryInput): WorldviewEntry {
    const projectId = assertNonEmptyString(input.projectId, 'Project id');
    const entryId = assertNonEmptyString(input.entryId, 'Worldview entry id');
    const categoryId = assertNonEmptyString(input.categoryId, 'Worldview category id');
    const title = assertNonEmptyString(input.title, 'Worldview entry title');
    const projectPath = this.projectService.getProjectPathOrThrow(projectId);
    const now = new Date().toISOString();

    const entry = withProjectDatabase(projectPath, (db) => {
      ensureCategoryExists(db, projectId, categoryId);
      const current = db
        .prepare('SELECT category_id FROM worldview_entries WHERE project_id = ? AND id = ?')
        .get(projectId, entryId) as { category_id: string } | undefined;
      if (!current) {
        throw new DomainError('WORLDVIEW_ENTRY_NOT_FOUND', 'Worldview entry not found');
      }

      let sortOrder: number | undefined;
      if (current.category_id !== categoryId) {
        sortOrder = (
          db
            .prepare(
              'SELECT COALESCE(MAX(sort_order), -1) + 1 AS next_order FROM worldview_entries WHERE category_id = ?'
            )
            .get(categoryId) as { next_order: number }
        ).next_order;
      }

      const result = db
        .prepare(
          `UPDATE worldview_entries
           SET category_id = ?, title = ?, summary = ?, content = ?, tags_json = ?,
               author_note = ?, sort_order = COALESCE(?, sort_order), updated_at = ?
           WHERE project_id = ? AND id = ?`
        )
        .run(
          categoryId,
          title,
          optionalString(input.summary),
          optionalString(input.content),
          JSON.stringify(normalizeTags(input.tags)),
          optionalString(input.authorNote),
          sortOrder ?? null,
          now,
          projectId,
          entryId
        );
      if (result.changes === 0) {
        throw new DomainError('WORLDVIEW_ENTRY_NOT_FOUND', 'Worldview entry not found');
      }
      this.projectService.touchProject(db, projectId, now);
      return readEntry(db, entryId);
    });
    this.projectService.syncProjectIndex(projectId, now);
    return entry;
  }

  deleteEntry(input: DeleteWorldviewEntryInput): { entryId: string } {
    const projectId = assertNonEmptyString(input.projectId, 'Project id');
    const entryId = assertNonEmptyString(input.entryId, 'Worldview entry id');
    const projectPath = this.projectService.getProjectPathOrThrow(projectId);
    const now = new Date().toISOString();

    recycle(projectPath, 'worldview_entries', entryId, (db) => {
      const result = db
        .prepare('DELETE FROM worldview_entries WHERE project_id = ? AND id = ?')
        .run(projectId, entryId);
      if (result.changes === 0) {
        throw new DomainError('WORLDVIEW_ENTRY_NOT_FOUND', 'Worldview entry not found');
      }
      this.projectService.touchProject(db, projectId, now);
    });
    this.projectService.syncProjectIndex(projectId, now);
    return { entryId };
  }
}

function ensureBuiltinCategories(db: BetterSqlite3.Database, projectId: string): void {
  const existing = new Set(
    (
      db
        .prepare('SELECT name FROM worldview_categories WHERE project_id = ?')
        .all(projectId) as Array<{ name: string }>
    ).map((category) => category.name)
  );
  const now = new Date().toISOString();
  const insert = db.prepare(
    `INSERT INTO worldview_categories (
       id, project_id, name, sort_order, is_builtin, created_at, updated_at
     ) VALUES (?, ?, ?, ?, 1, ?, ?)`
  );

  BUILTIN_WORLDVIEW_CATEGORIES.forEach((name, index) => {
    if (!existing.has(name)) {
      insert.run(randomUUID(), projectId, name, index, now, now);
    }
  });
}

function readBookProfile(db: BetterSqlite3.Database, projectId: string): BookProfile {
  const row = db.prepare('SELECT * FROM projects WHERE id = ?').get(projectId) as BookProfileRow | undefined;
  if (!row) {
    throw new DomainError('PROJECT_NOT_FOUND', 'Project metadata not found');
  }
  const categories = db
    .prepare(
      `SELECT *
       FROM worldview_categories
       WHERE project_id = ?
       ORDER BY sort_order ASC, created_at ASC`
    )
    .all(projectId) as WorldviewCategoryRow[];
  const entries = db
    .prepare(
      `SELECT *
       FROM worldview_entries
       WHERE project_id = ?
       ORDER BY category_id, sort_order ASC, created_at ASC`
    )
    .all(projectId) as WorldviewEntryRow[];

  return {
    info: mapInfo(row),
    categories: categories.map((category) => ({
      ...mapCategory(category),
      entries: entries.filter((entry) => entry.category_id === category.id).map(mapEntry)
    }))
  };
}

function readCategory(db: BetterSqlite3.Database, categoryId: string): WorldviewCategory {
  const category = db.prepare('SELECT * FROM worldview_categories WHERE id = ?').get(categoryId) as
    | WorldviewCategoryRow
    | undefined;
  if (!category) {
    throw new DomainError('WORLDVIEW_CATEGORY_NOT_FOUND', 'Worldview category not found');
  }
  const entries = db
    .prepare(
      `SELECT *
       FROM worldview_entries
       WHERE category_id = ?
       ORDER BY sort_order ASC, created_at ASC`
    )
    .all(categoryId) as WorldviewEntryRow[];
  return { ...mapCategory(category), entries: entries.map(mapEntry) };
}

function readEntry(db: BetterSqlite3.Database, entryId: string): WorldviewEntry {
  const row = db.prepare('SELECT * FROM worldview_entries WHERE id = ?').get(entryId) as
    | WorldviewEntryRow
    | undefined;
  if (!row) {
    throw new DomainError('WORLDVIEW_ENTRY_NOT_FOUND', 'Worldview entry not found');
  }
  return mapEntry(row);
}

function ensureCategoryExists(db: BetterSqlite3.Database, projectId: string, categoryId: string): void {
  const category = db
    .prepare('SELECT id FROM worldview_categories WHERE project_id = ? AND id = ?')
    .get(projectId, categoryId);
  if (!category) {
    throw new DomainError('WORLDVIEW_CATEGORY_NOT_FOUND', 'Worldview category not found');
  }
}

function mapInfo(row: BookProfileRow): BookProfileInfo {
  return {
    projectId: row.id,
    name: row.name,
    author: row.author ?? '',
    description: row.description ?? '',
    coverImage: row.cover_image ?? null,
    novelType: row.novel_type ?? '',
    tags: parseStringArray(row.tags_json),
    synopsis: row.synopsis ?? '',
    writingStatus: normalizeWritingStatus(row.writing_status),
    updatedAt: row.updated_at
  };
}

function mapCategory(row: WorldviewCategoryRow): Omit<WorldviewCategory, 'entries'> {
  return {
    id: row.id,
    projectId: row.project_id,
    name: row.name,
    sortOrder: Number(row.sort_order ?? 0),
    isBuiltin: row.is_builtin === 1,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}

function mapEntry(row: WorldviewEntryRow): WorldviewEntry {
  return {
    id: row.id,
    projectId: row.project_id,
    categoryId: row.category_id,
    title: row.title,
    summary: row.summary,
    content: row.content,
    tags: parseStringArray(row.tags_json),
    authorNote: row.author_note,
    sortOrder: Number(row.sort_order ?? 0),
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}

function normalizeWritingStatus(value: unknown): NovelWritingStatus {
  return WRITING_STATUSES.has(value as NovelWritingStatus) ? (value as NovelWritingStatus) : 'planning';
}

function normalizeTags(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return [];
  }
  return Array.from(
    new Set(
      value
        .filter((item): item is string => typeof item === 'string')
        .map((item) => item.trim())
        .filter(Boolean)
    )
  ).slice(0, 30);
}

function parseStringArray(value: string | null | undefined): string[] {
  try {
    return normalizeTags(JSON.parse(value ?? '[]'));
  } catch {
    return [];
  }
}

function normalizeNullableString(value: unknown): string | null {
  const normalized = optionalString(value);
  return normalized || null;
}
