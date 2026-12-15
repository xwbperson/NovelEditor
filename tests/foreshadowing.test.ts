import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { migrateProjectDb } from '../src/main/db/migrate';
import { ForeshadowingService } from '../src/main/services/ForeshadowingService';

describe.runIf(Boolean(process.versions.electron))('ForeshadowingService', () => {
  let projectPath = '';
  let service: ForeshadowingService;
  const projectId = 'project-1';
  const chapterIds = ['chapter-1', 'chapter-2', 'chapter-3'] as const;

  beforeEach(() => {
    projectPath = fs.mkdtempSync(path.join(os.tmpdir(), 'foreshadowing-'));
    const databasePath = path.join(projectPath, 'project.db');
    const database = new Database(databasePath);
    try {
      migrateProjectDb(database);
      seedProject(database, projectId, chapterIds);
    } finally {
      database.close();
    }

    service = new ForeshadowingService({
      getProjectPathOrThrow: () => projectPath,
      touchProject: vi.fn()
    } as never);
  });

  afterEach(() => {
    fs.rmSync(projectPath, { recursive: true, force: true });
  });

  it('creates and saves a clue with multiple chapter lifecycle records', () => {
    const created = service.create({ projectId, title: '神秘玉佩' });

    const saved = service.update({
      projectId,
      foreshadowingId: created.id,
      title: '神秘玉佩的来历',
      summary: '普通遗物其实是皇室信物',
      type: 'item',
      importance: 'main',
      status: 'developing',
      visibility: 'subtle',
      surface: '母亲遗物',
      truth: '皇室信物',
      misdirection: '普通护身符',
      targetChapterId: chapterIds[2],
      occurrences: [
        { chapterId: chapterIds[0], role: 'plant', note: '母亲留下玉佩' },
        { chapterId: chapterIds[1], role: 'hint', note: '靠近遗迹时发热' }
      ]
    });

    expect(saved).toMatchObject({
      id: created.id,
      title: '神秘玉佩的来历',
      type: 'item',
      importance: 'main',
      status: 'developing',
      targetChapterId: chapterIds[2]
    });
    expect(saved.occurrences).toHaveLength(2);
    expect(saved.occurrences.map((occurrence) => occurrence.role)).toEqual(['plant', 'hint']);
    expect(service.list(projectId)).toEqual([saved]);
  });

  it('rolls back an update when a linked chapter does not exist', () => {
    const created = service.create({ projectId, title: '黑衣人身份' });

    expect(() =>
      service.update({
        projectId,
        foreshadowingId: created.id,
        title: '不应保存的新标题',
        status: 'planted',
        occurrences: [{ chapterId: 'missing-chapter', role: 'plant' }]
      })
    ).toThrow('Linked chapter not found');

    expect(service.list(projectId)[0]).toMatchObject({
      title: '黑衣人身份',
      status: 'idea',
      occurrences: []
    });
  });

  it('deletes its lifecycle records together with the clue', () => {
    const created = service.create({ projectId, title: '旧纹章' });
    service.update({
      projectId,
      foreshadowingId: created.id,
      title: created.title,
      occurrences: [{ chapterId: chapterIds[0], role: 'plant' }]
    });

    service.delete({ projectId, foreshadowingId: created.id });

    expect(service.list(projectId)).toEqual([]);
    const database = new Database(path.join(projectPath, 'project.db'));
    try {
      expect(
        database.prepare('SELECT COUNT(*) AS count FROM foreshadowing_occurrences').get()
      ).toEqual({ count: 0 });
    } finally {
      database.close();
    }
  });
});

function seedProject(database: Database.Database, projectId: string, chapterIds: readonly string[]): void {
  const now = new Date().toISOString();
  const volumeId = 'volume-1';
  database
    .prepare(
      `INSERT INTO projects (id, name, author, description, created_at, updated_at)
       VALUES (?, '测试书籍', '', '', ?, ?)`
    )
    .run(projectId, now, now);
  database
    .prepare(
      `INSERT INTO volumes (id, project_id, title, description, sort_order, created_at, updated_at)
       VALUES (?, ?, '', '', 0, ?, ?)`
    )
    .run(volumeId, projectId, now, now);

  const insertChapter = database.prepare(
    `INSERT INTO chapters (
       id, project_id, volume_id, title, content_json, content_text,
       word_count, sort_order, created_at, updated_at, last_saved_at
     ) VALUES (?, ?, ?, ?, '{}', '', 0, ?, ?, ?, ?)`
  );
  chapterIds.forEach((chapterId, index) => {
    insertChapter.run(chapterId, projectId, volumeId, `章节${index + 1}`, index, now, now, now);
  });
}
