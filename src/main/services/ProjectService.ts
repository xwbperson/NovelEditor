import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import type BetterSqlite3 from 'better-sqlite3';
import { EMPTY_TIPTAP_DOC } from '../../shared/utils/tiptap';
import { assertNonEmptyString, optionalString } from '../../shared/validators/inputs';
import type { CreateProjectInput, UpdateProjectInput } from '../../shared/types/api';
import type {
  ChapterSummary,
  ProjectOpenResult,
  ProjectSummary,
  TrashedProjectSummary,
  VolumeSummary
} from '../../shared/types/domain';
import { ensureDataRoot, getProjectPath, getTrashRoot } from '../app/paths';
import { activateProjectDatabase, releaseProjectDatabase, openProjectDatabase, withProjectDatabase } from '../db/connection';
import {
  findProjectIndex,
  readProjectIndex,
  removeProjectIndex,
  upsertProjectIndex
} from '../db/projectIndex';
import { DomainError } from './errors';
import { CHAPTER_SUMMARY_COLUMNS, mapChapter, mapProject, mapVolume } from './rowMappers';

type TrashMetadata = {
  projectId: string;
  originalProjectPath: string;
  deletedAt: string;
};

const TRASH_METADATA_FILE = '.trash-info.json';

export class ProjectService {
  constructor(private readonly keepActive = false) {}

  private summaries = new Map<string, { stamp: string; summary: ProjectSummary }>();
  private expiry?: ReturnType<typeof setTimeout>;
  clearSummaries() {
    clearTimeout(this.expiry);
    this.summaries.clear();
  }

  list(): ProjectSummary[] {
    ensureDataRoot();
    const projects: ProjectSummary[] = [];
    const previous = this.summaries;
    this.summaries = new Map();
    clearTimeout(this.expiry);
    let budget = 2_000_000;
    for (const record of readProjectIndex()) {
      const { id, projectPath } = record;
      try {
        const file = path.join(projectPath, 'project.db');
        if (!fs.existsSync(file) || fs.statSync(file).size === 0) throw new Error('作品数据库缺失或为空');
        const stamp = summaryStamp(file);
        const cached = previous.get(projectPath);
        const summary =
          stamp && cached?.stamp === stamp && cached.summary.id === id
            ? cached.summary
            : withProjectDatabase(projectPath, (db) => this.readSummary(db, id, projectPath));
        projects.push({ ...summary });
        if (stamp && this.summaries.size < 128 && budget > 0) {
          const after = summaryStamp(file);
          const cost =
            256 +
            summary.name.length +
            summary.description.length +
            (summary.coverImage?.length ?? 0) +
            (summary.author?.length ?? 0);
          if (after === stamp && cost <= budget) {
            this.summaries.set(projectPath, { stamp: after, summary });
            budget -= cost;
          }
        }
      } catch (error) {
        // Keep this record visible to the recovery center without hiding unrelated books.
        projects.push({
          ...record,
          name: '异常作品 ' + id.slice(0, 6),
          author: '',
          description: '',
          volumeCount: 0,
          chapterCount: 0,
          totalWordCount: 0,
          storageError: String(error)
        });
      }
    }

    if (this.summaries.size) this.expiry = setTimeout(() => this.clearSummaries(), 60000).unref();
    return projects.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  create(input: CreateProjectInput): ProjectOpenResult {
    const name = assertNonEmptyString(input.name, 'Project name');
    const author = optionalString(input.author);
    const description = optionalString(input.description);
    const coverImage = normalizeCoverImage(input.coverImage);
    const projectId = randomUUID();
    const projectPath = getProjectPath(projectId);
    const now = new Date().toISOString();
    const volumeId = randomUUID();
    const chapterId = randomUUID();

    fs.mkdirSync(projectPath, { recursive: true });
    for (const dir of ['media/covers', 'media/avatars', 'media/attachments', 'exports', 'backups', 'temp']) {
      fs.mkdirSync(path.join(projectPath, dir), { recursive: true });
    }

    const db = openProjectDatabase(projectPath);
    try {
      const createProject = db.transaction(() => {
        db.prepare(
          `INSERT INTO projects (id, name, author, description, cover_image, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)`
        ).run(projectId, name, author, description, coverImage, now, now);

        db.prepare(
          `INSERT INTO volumes (id, project_id, title, description, sort_order, created_at, updated_at)
           VALUES (?, ?, ?, '', 0, ?, ?)`
        ).run(volumeId, projectId, '', now, now);

        db.prepare(
          `INSERT INTO chapters (
             id, project_id, volume_id, title, content_json, content_text,
             word_count, sort_order, created_at, updated_at, last_saved_at
           ) VALUES (?, ?, ?, ?, ?, '', 0, 0, ?, ?, ?)`
        ).run(chapterId, projectId, volumeId, '', JSON.stringify(EMPTY_TIPTAP_DOC), now, now, now);
      });
      createProject();
    } finally {
      db.close();
    }

    upsertProjectIndex({
      id: projectId,
      projectPath,
      createdAt: now,
      updatedAt: now
    });

    return this.open(projectId);
  }

  open(projectId: string): ProjectOpenResult {
    const projectPath = this.getProjectPathOrThrow(projectId);
    if (this.keepActive) activateProjectDatabase(projectPath);
    try {
      return withProjectDatabase(projectPath, db => ({
        project: this.readSummary(db, projectId, projectPath),
        volumes: this.getVolumesWithChapters(db, projectId)
      }));
    } catch (error) {
      if (this.keepActive) releaseProjectDatabase(projectPath);
      throw error;
    }
  }

  update(input: UpdateProjectInput): ProjectSummary {
    const projectId = assertNonEmptyString(input.projectId, 'Project id');
    const name = assertNonEmptyString(input.name, 'Project name');
    const author = optionalString(input.author);
    const description = optionalString(input.description);
    const coverImage = normalizeCoverImage(input.coverImage);
    const record = findProjectIndex(projectId);

    if (!record || !fs.existsSync(path.join(record.projectPath, 'project.db'))) {
      throw new DomainError('PROJECT_NOT_FOUND', 'Project not found');
    }

    const now = new Date().toISOString();
    const summary = withProjectDatabase(record.projectPath, (db) => {
      const result = db
        .prepare(
          `UPDATE projects
           SET name = ?, author = ?, description = ?, cover_image = ?, updated_at = ?
           WHERE id = ?`
        )
        .run(name, author, description, coverImage, now, projectId);

      if (result.changes === 0) {
        throw new DomainError('PROJECT_NOT_FOUND', 'Project metadata not found');
      }
      return this.readSummary(db, projectId, record.projectPath);
    });

    upsertProjectIndex({
      id: projectId,
      projectPath: record.projectPath,
      createdAt: record.createdAt,
      updatedAt: now
    });

    return summary;
  }

  delete(projectId: string): { projectId: string } {
    const record = findProjectIndex(projectId);
    if (!record || !fs.existsSync(path.join(record.projectPath, 'project.db'))) {
      throw new DomainError('PROJECT_NOT_FOUND', 'Project not found');
    }

    const deletedAt = new Date().toISOString();
    const trashRoot = getTrashRoot();
    const target = path.join(trashRoot, `${projectId}-${Date.now()}`);
    releaseProjectDatabase(record.projectPath);
    fs.renameSync(record.projectPath, target);
    writeTrashMetadata(target, {
      projectId,
      originalProjectPath: record.projectPath,
      deletedAt
    });
    removeProjectIndex(projectId);

    return { projectId };
  }

  listTrash(): TrashedProjectSummary[] {
    const trashRoot = getTrashRoot();
    const entries = fs.readdirSync(trashRoot, { withFileTypes: true });

    return entries
      .filter((entry) => entry.isDirectory())
      .map((entry) => {
        try {
          return readTrashedProject(path.join(trashRoot, entry.name), entry.name);
        } catch {
          return undefined;
        }
      })
      .filter((project): project is TrashedProjectSummary => Boolean(project))
      .sort((left, right) => right.deletedAt.localeCompare(left.deletedAt));
  }

  restore(trashIdInput: string): ProjectSummary {
    const trashId = assertSafeTrashId(trashIdInput);
    const trashRoot = getTrashRoot();
    const trashPath = resolveTrashChildPath(trashRoot, trashId);

    if (!fs.existsSync(trashPath) || !fs.statSync(trashPath).isDirectory()) {
      throw new DomainError('TRASHED_PROJECT_NOT_FOUND', '回收站中的项目不存在');
    }

    const trashedProject = readTrashedProject(trashPath, trashId);
    if (findProjectIndex(trashedProject.projectId)) {
      throw new DomainError('PROJECT_ALREADY_EXISTS', '同一项目已存在，无法恢复');
    }

    const targetPath = getProjectPath(trashedProject.projectId);
    if (fs.existsSync(targetPath)) {
      throw new DomainError('PROJECT_PATH_ALREADY_EXISTS', '项目保存目录中已存在同名数据，无法恢复');
    }

    fs.mkdirSync(path.dirname(targetPath), { recursive: true });
    fs.renameSync(trashPath, targetPath);
    let indexAdded = false;

    try {
      const projectRow = withProjectDatabase(targetPath, (db) =>
        db
          .prepare('SELECT created_at, updated_at FROM projects WHERE id = ?')
          .get(trashedProject.projectId) as { created_at: string; updated_at: string } | undefined
      );
      if (!projectRow) {
        throw new DomainError('PROJECT_NOT_FOUND', '恢复后的项目数据库无效');
      }

      upsertProjectIndex({
        id: trashedProject.projectId,
        projectPath: targetPath,
        createdAt: projectRow.created_at,
        updatedAt: projectRow.updated_at
      });
      indexAdded = true;
      fs.rmSync(path.join(targetPath, TRASH_METADATA_FILE), { force: true });
      return this.getProjectSummary(trashedProject.projectId);
    } catch (error) {
      if (indexAdded) {
        removeProjectIndex(trashedProject.projectId);
      }
      if (fs.existsSync(targetPath) && !fs.existsSync(trashPath)) {
        fs.renameSync(targetPath, trashPath);
      }
      throw error;
    }
  }

  deletePermanently(trashIdInput: string): { trashId: string } {
    const trashId = assertSafeTrashId(trashIdInput);
    const trashRoot = getTrashRoot();
    const trashPath = resolveTrashChildPath(trashRoot, trashId);

    if (!fs.existsSync(trashPath)) {
      throw new DomainError('TRASHED_PROJECT_NOT_FOUND', '回收站中的项目不存在');
    }

    fs.rmSync(trashPath, { recursive: true, force: false });
    return { trashId };
  }

  emptyTrash(): { deletedCount: number } {
    const trashRoot = getTrashRoot();
    const entries = fs.readdirSync(trashRoot, { withFileTypes: true });
    let deletedCount = 0;

    for (const entry of entries) {
      const targetPath = resolveTrashChildPath(trashRoot, entry.name);
      fs.rmSync(targetPath, { recursive: entry.isDirectory(), force: false });
      deletedCount += 1;
    }

    return { deletedCount };
  }

  getProjectSummary(projectId: string): ProjectSummary {
    const projectPath = this.getProjectPathOrThrow(projectId);
    return withProjectDatabase(projectPath, db => this.readSummary(db, projectId, projectPath));
  }

  private readSummary(db: BetterSqlite3.Database, projectId: string, projectPath: string): ProjectSummary {
    const row = db
      .prepare(
        `SELECT
           p.id,
           p.name,
           p.author,
           p.description,
           p.cover_image,
           p.created_at,
           p.updated_at,
           (SELECT COUNT(*) FROM chapter_drafts) AS draft_count,
           COALESCE((SELECT SUM(word_count) FROM chapters WHERE project_id = p.id), 0) AS total_word_count,
           COALESCE((SELECT COUNT(*) FROM volumes WHERE project_id = p.id), 0) AS volume_count,
           COALESCE((SELECT COUNT(*) FROM chapters WHERE project_id = p.id), 0) AS chapter_count
         FROM projects p
         WHERE p.id = ?`
      )
      .get(projectId) as (Parameters<typeof mapProject>[0] & {draft_count:number}) | undefined;

    if (!row) {
      throw new DomainError('PROJECT_NOT_FOUND', 'Project metadata not found');
    }

    return { ...mapProject(row, projectPath), draftCount: row.draft_count };
  }

  getProjectPathOrThrow(projectId: string): string {
    const record = findProjectIndex(projectId);
    if (!record || !fs.existsSync(path.join(record.projectPath, 'project.db'))) {
      throw new DomainError('PROJECT_NOT_FOUND', 'Project not found');
    }
    if([path.dirname(record.projectPath),record.projectPath,path.join(record.projectPath,'project.db')].some(file=>fs.lstatSync(file).isSymbolicLink())){
      throw new DomainError('PATH_INVALID','作品目录或数据库不能是链接，请检查工作区。')
    }
    return record.projectPath;
  }

  touchProject(db: BetterSqlite3.Database, projectId: string, updatedAt = new Date().toISOString()): void {
    db.prepare('UPDATE projects SET updated_at = ? WHERE id = ?').run(updatedAt, projectId);
  }

  syncProjectIndex(projectId: string, updatedAt: string): void {
    const record = findProjectIndex(projectId);
    if (!record) {
      return;
    }
    upsertProjectIndex({ ...record, updatedAt });
  }

  private getVolumesWithChapters(db: BetterSqlite3.Database, projectId: string): VolumeSummary[] {
    const volumes = db
      .prepare('SELECT * FROM volumes WHERE project_id = ? ORDER BY sort_order, created_at')
      .all(projectId)
      .map(row => mapVolume(row as Parameters<typeof mapVolume>[0]));
    const byVolume = new Map<string, ChapterSummary[]>();
    const rows = db.prepare(
      `SELECT ${CHAPTER_SUMMARY_COLUMNS} FROM chapters
       WHERE project_id = ? ORDER BY volume_id, sort_order, created_at`
    ).iterate(projectId);
    for (const row of rows) {
      const chapter = mapChapter(row as Parameters<typeof mapChapter>[0]);
      const chapters = byVolume.get(chapter.volumeId) ?? [];
      chapters.push(chapter);
      byVolume.set(chapter.volumeId, chapters);
    }
    return volumes.map(volume => ({ ...volume, chapters: byVolume.get(volume.id) ?? [] }));
  }
}

function readTrashedProject(projectPath: string, trashId: string): TrashedProjectSummary {
  const metadata = readTrashMetadata(projectPath);
  const deletedAt = metadata?.deletedAt || inferDeletedAt(projectPath, trashId);

  return withProjectDatabase(projectPath, (db) => {
    const row = db
      .prepare(
        `SELECT
           p.id,
           p.name,
           p.author,
           COALESCE((SELECT SUM(word_count) FROM chapters WHERE project_id = p.id), 0) AS total_word_count,
           COALESCE((SELECT COUNT(*) FROM volumes WHERE project_id = p.id), 0) AS volume_count,
           COALESCE((SELECT COUNT(*) FROM chapters WHERE project_id = p.id), 0) AS chapter_count
         FROM projects p
         LIMIT 1`
      )
      .get() as
      | {
          id: string;
          name: string;
          author?: string | null;
          total_word_count: number;
          volume_count: number;
          chapter_count: number;
        }
      | undefined;

    if (!row) {
      throw new DomainError('TRASHED_PROJECT_INVALID', '回收站项目数据库无效');
    }

    return {
      trashId,
      projectId: row.id,
      name: row.name,
      author: row.author ?? '',
      deletedAt,
      totalWordCount: Number(row.total_word_count ?? 0),
      volumeCount: Number(row.volume_count ?? 0),
      chapterCount: Number(row.chapter_count ?? 0)
    };
  });
}

function writeTrashMetadata(projectPath: string, metadata: TrashMetadata): void {
  try {
    fs.writeFileSync(
      path.join(projectPath, TRASH_METADATA_FILE),
      `${JSON.stringify(metadata, null, 2)}\n`,
      'utf8'
    );
  } catch {
    // Older trash entries without metadata are still recoverable from project.db.
  }
}

function readTrashMetadata(projectPath: string): TrashMetadata | undefined {
  try {
    const raw = fs.readFileSync(path.join(projectPath, TRASH_METADATA_FILE), 'utf8');
    const parsed = JSON.parse(raw) as Partial<TrashMetadata>;
    if (
      typeof parsed.projectId === 'string' &&
      typeof parsed.originalProjectPath === 'string' &&
      typeof parsed.deletedAt === 'string'
    ) {
      return parsed as TrashMetadata;
    }
  } catch {
    return undefined;
  }
  return undefined;
}

function inferDeletedAt(projectPath: string, trashId: string): string {
  const timestamp = Number(trashId.match(/-(\d+)$/)?.[1]);
  if (Number.isFinite(timestamp) && timestamp > 0) {
    return new Date(timestamp).toISOString();
  }
  return fs.statSync(projectPath).mtime.toISOString();
}

function assertSafeTrashId(value: unknown): string {
  const trashId = assertNonEmptyString(value, 'Trash id');
  if (path.basename(trashId) !== trashId || trashId === '.' || trashId === '..') {
    throw new DomainError('INVALID_TRASH_ID', '回收站项目标识无效');
  }
  return trashId;
}

function resolveTrashChildPath(trashRoot: string, trashId: string): string {
  const resolvedRoot = path.resolve(trashRoot);
  const targetPath = path.resolve(resolvedRoot, trashId);
  const relativePath = path.relative(resolvedRoot, targetPath);

  if (
    !relativePath ||
    relativePath.startsWith('..') ||
    path.isAbsolute(relativePath) ||
    relativePath.includes(path.sep)
  ) {
    throw new DomainError('INVALID_TRASH_ID', '回收站项目标识无效');
  }

  return targetPath;
}

function normalizeCoverImage(value: unknown): string | null {
  if (typeof value !== 'string') {
    return null;
  }

  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function summaryStamp(file: string) {
  if (fs.existsSync(file + '-wal') || fs.existsSync(file + '-journal')) return;
  const stat = fs.lstatSync(file, { bigint: true });
  if (!stat.isFile()) return;
  return [stat.dev, stat.ino, stat.size, stat.mtimeNs, stat.ctimeNs].join(':');
}
