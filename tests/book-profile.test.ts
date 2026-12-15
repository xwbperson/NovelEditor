import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { migrateProjectDb } from '../src/main/db/migrate';
import { BookProfileService } from '../src/main/services/BookProfileService';

describe.runIf(Boolean(process.versions.electron))('BookProfileService', () => {
  let projectPath = '';
  const projectId = 'project-1';
  let service: BookProfileService;

  beforeEach(() => {
    projectPath = fs.mkdtempSync(path.join(os.tmpdir(), 'book-profile-'));
    const database = new Database(path.join(projectPath, 'project.db'));
    try {
      migrateProjectDb(database);
      seedProject(database, projectId);
    } finally {
      database.close();
    }
    service = new BookProfileService({
      getProjectPathOrThrow: () => projectPath,
      touchProject: vi.fn(),
      syncProjectIndex: vi.fn()
    } as never);
  });

  afterEach(() => {
    fs.rmSync(projectPath, { recursive: true, force: true });
  });

  it('creates built-in worldview categories and persists book information', () => {
    expect(service.get(projectId).categories.map((category) => category.name)).toEqual([
      '时代背景',
      '世界结构',
      '地理区域',
      '势力格局',
      '力量规则',
      '社会制度',
      '基础规则',
      '历史事件',
      '禁忌与限制'
    ]);

    const saved = service.updateInfo({
      projectId,
      name: '长夜行',
      author: '无名',
      description: '作者内部备注',
      novelType: '玄幻',
      tags: ['群像', '宗门'],
      synopsis: '少年从边城进入宗门。',
      writingStatus: 'serializing',
      coverImage: 'data:image/png;base64,cover'
    });

    expect(saved.info).toMatchObject({
      name: '长夜行',
      author: '无名',
      description: '作者内部备注',
      novelType: '玄幻',
      tags: ['群像', '宗门'],
      synopsis: '少年从边城进入宗门。',
      writingStatus: 'serializing',
      coverImage: 'data:image/png;base64,cover'
    });
    expect(service.get(projectId).info).toEqual(saved.info);
  });

  it('persists worldview entries and only cascades entries when a custom category is deleted', () => {
    const category = service.createCategory({ projectId, name: '梦境规则' });
    const entry = service.createEntry({
      projectId,
      categoryId: category.id,
      title: '梦境不能说出真名'
    });
    service.updateEntry({
      projectId,
      entryId: entry.id,
      categoryId: category.id,
      title: entry.title,
      summary: '真名会引来梦主注视',
      content: '所有进入梦境的人都会失去一段记忆。',
      tags: ['梦境', '禁忌'],
      authorNote: '第三卷揭示原因'
    });

    const reopened = service.get(projectId);
    expect(reopened.categories.find((item) => item.id === category.id)?.entries).toEqual([
      expect.objectContaining({
        title: '梦境不能说出真名',
        tags: ['梦境', '禁忌']
      })
    ]);

    service.deleteCategory({ projectId, categoryId: category.id });

    const database = new Database(path.join(projectPath, 'project.db'));
    database.pragma('foreign_keys = ON');
    try {
      expect(database.prepare('SELECT COUNT(*) AS count FROM worldview_entries').get()).toEqual({ count: 0 });
      expect(database.prepare('SELECT COUNT(*) AS count FROM chapters').get()).toEqual({ count: 1 });
      expect(database.prepare('SELECT COUNT(*) AS count FROM projects').get()).toEqual({ count: 1 });
      expect(database.pragma('foreign_key_check')).toEqual([]);
    } finally {
      database.close();
    }
  });

  it('does not allow a built-in worldview category to be deleted', () => {
    const category = service.get(projectId).categories[0]!;
    expect(() => service.deleteCategory({ projectId, categoryId: category.id })).toThrow(
      'Built-in worldview categories cannot be deleted'
    );
  });
});

function seedProject(database: Database.Database, projectId: string): void {
  const now = new Date().toISOString();
  database
    .prepare(
      `INSERT INTO projects (id, name, author, description, cover_image, created_at, updated_at)
       VALUES (?, '旧项目', '', '', NULL, ?, ?)`
    )
    .run(projectId, now, now);
  database
    .prepare(
      `INSERT INTO volumes (id, project_id, title, description, sort_order, created_at, updated_at)
       VALUES ('volume-1', ?, '', '', 0, ?, ?)`
    )
    .run(projectId, now, now);
  database
    .prepare(
      `INSERT INTO chapters (
         id, project_id, volume_id, title, content_json, content_text,
         word_count, sort_order, created_at, updated_at, last_saved_at
       ) VALUES ('chapter-1', ?, 'volume-1', '', '{}', '', 0, 0, ?, ?, ?)`
    )
    .run(projectId, now, now, now);
}
