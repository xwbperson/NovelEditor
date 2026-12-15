import { ChapterService } from '../src/main/services/ChapterService';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { migrateProjectDb } from '../src/main/db/migrate';
import { TextReplaceService } from '../src/main/services/TextReplaceService';

describe.runIf(Boolean(process.versions.electron))('TextReplaceService', () => {
  let projectPath = '';
  const projectId = 'replace-project';
  const projectService = {
    getProjectPathOrThrow: () => projectPath,
    touchProject: vi.fn()
  };
  let service: TextReplaceService;

  beforeEach(() => {
    projectPath = fs.mkdtempSync(path.join(os.tmpdir(), 'text-replace-'));
    const database = new Database(path.join(projectPath, 'project.db'));
    try {
      migrateProjectDb(database);
      seedProject(database, projectId);
    } finally {
      database.close();
    }
    service = new TextReplaceService(projectService as never);
  });

  afterEach(() => {
    fs.rmSync(projectPath, { recursive: true, force: true });
    vi.clearAllMocks();
  });

  it('previews and replaces matches across chapters without changing rich text or relations', () => {
    const preview = service.preview({
      projectId,
      query: 'alpha',
      replacement: 'Beta',
      caseSensitive: false
    });

    expect(preview.totalMatches).toBe(3);
    expect(preview.chapters).toEqual([
      expect.objectContaining({ chapterId: 'chapter-1', matchCount: 2 }),
      expect.objectContaining({ chapterId: 'chapter-2', matchCount: 1 })
    ]);
    expect(preview.chapters[0]?.snippets[0]).toContain('Alpha alpha');

    const result = service.apply({
      projectId,
      query: preview.query,
      replacement: preview.replacement,
      caseSensitive: preview.caseSensitive,
      chapters: preview.chapters.map((chapter) => ({
        chapterId: chapter.chapterId,
        updatedAt: chapter.updatedAt,
        matchCount: chapter.matchCount
      }))
    });

    expect(result.replacementCount).toBe(3);
    expect(result.updatedChapterIds).toEqual(['chapter-1', 'chapter-2']);
    expect(result.totalWordCount).toBe(12);

    withDatabase(projectPath, (database) => {
      const first = database
        .prepare('SELECT content_json, content_text, word_count FROM chapters WHERE id = ?')
        .get('chapter-1') as {
        content_json: string;
        content_text: string;
        word_count: number;
      };
      expect(JSON.parse(first.content_json)).toEqual({
        type: 'doc',
        content: [
          {
            type: 'paragraph',
            content: [
              {
                type: 'text',
                marks: [{ type: 'bold' }],
                text: 'Beta Beta'
              }
            ]
          }
        ]
      });
      expect(first.content_text).toBe('Beta Beta');
      expect(first.word_count).toBe(8);
      expect(
        database
          .prepare(
            'SELECT COUNT(*) AS count FROM chapter_outline_nodes WHERE chapter_id = ? AND outline_node_id = ?'
          )
          .get('chapter-1', 'outline-1')
      ).toEqual({ count: 1 });
    });
  });

  it('only changes checked chapters and validates the selection against the full preview', () => {
    const values = { projectId, query: 'alpha', replacement: '港' };
    const { chapters } = service.preview(values);
    expect(() => service.apply({ ...values, chapters, selectedChapterIds: ['other'] })).toThrow('请选择');
    expect(() => service.apply({ ...values, chapters, selectedChapterIds: [] })).toThrow('请选择');
    expect(service.apply({ ...values, chapters, selectedChapterIds: ['chapter-2'] }).updatedChapterIds)
      .toEqual(['chapter-2']);
    withDatabase(projectPath, db => {
      expect(db.prepare('SELECT content_text FROM chapters ORDER BY sort_order').pluck().all())
        .toEqual(['Alpha alpha', '港']);
      expect(db.prepare('SELECT chapter_id FROM chapter_versions').pluck().all()).toEqual(['chapter-2']);
    });
  });

  it('inserts the tail in order, preserves a checkpoint and optionally copies links', () => {
    const chapters = new ChapterService(projectService as never);
    const key = { projectId, chapterId: 'chapter-1' };
    const original = chapters.get(key);
    const input = { ...key, updatedAt: original.updatedAt, expectedContent: original.contentJson,
      point: { block: 0, offset: 6 }, title: '余音', copyLinks: true };
    const { first, second } = chapters.split(input);
    expect(first.id).toBe(key.chapterId);
    expect(second.contentText).toBe('alpha');
    expect(first.wordCount + second.wordCount).toBe(original.wordCount);
    expect(() => chapters.split(input)).toThrow('正文已变化');
    withDatabase(projectPath, db => {
      expect(db.prepare('SELECT id FROM chapters ORDER BY sort_order').pluck().all())
        .toEqual(['chapter-1', second.id, 'chapter-2']);
      expect(db.prepare('SELECT COUNT(*) FROM chapter_outline_nodes').pluck().get()).toBe(2);
      expect(db.prepare('SELECT content_json FROM chapter_versions').pluck().get()).toBe(JSON.stringify(original.contentJson));
      expect(db.pragma('foreign_key_check')).toEqual([]);
    });
  });

  it('rolls back split contents, history and order if inserting the tail fails', () => {
    const chapters = new ChapterService(projectService as never);
    const key = { projectId, chapterId: 'chapter-1' };
    const original = chapters.get(key);
    withDatabase(projectPath, db => db.exec(`CREATE TRIGGER fail_split BEFORE INSERT ON chapters
      BEGIN SELECT RAISE(ABORT, 'blocked'); END;`));
    expect(() => chapters.split({ ...key, updatedAt: original.updatedAt, expectedContent: original.contentJson,
      point: { block: 0, offset: 3 } })).toThrow('blocked');
    expect(chapters.get(key)).toEqual(original);
    withDatabase(projectPath, db => {
      expect(db.prepare('SELECT sort_order FROM chapters ORDER BY sort_order').pluck().all()).toEqual([0, 1]);
      expect(db.prepare('SELECT COUNT(*) FROM chapter_versions').pluck().get()).toBe(0);
    });
  });

  it('rolls back every chapter when the preview is stale', () => {
    const preview = service.preview({
      projectId,
      query: 'alpha',
      replacement: 'Beta',
      caseSensitive: false
    });

    withDatabase(projectPath, (database) => {
      database
        .prepare(
          `UPDATE chapters
           SET content_json = ?, content_text = ?, word_count = 10, updated_at = ?
           WHERE id = 'chapter-2'`
        )
        .run(
          JSON.stringify(tiptapDoc('alpha alpha')),
          'alpha alpha',
          '2026-06-22T12:30:00.000Z'
        );
    });

    expect(() =>
      service.apply({
        projectId,
        query: preview.query,
        replacement: preview.replacement,
        caseSensitive: preview.caseSensitive,
        chapters: preview.chapters.map((chapter) => ({
          chapterId: chapter.chapterId,
          updatedAt: chapter.updatedAt,
          matchCount: chapter.matchCount
        }))
      })
    ).toThrow('在预览后发生变化');

    withDatabase(projectPath, (database) => {
      expect(
        database.prepare('SELECT content_text FROM chapters WHERE id = ?').get('chapter-1')
      ).toEqual({ content_text: 'Alpha alpha' });
      expect(
        database.prepare('SELECT content_text FROM chapters WHERE id = ?').get('chapter-2')
      ).toEqual({ content_text: 'alpha alpha' });
    });
  });
});

function seedProject(database: Database.Database, projectId: string): void {
  const now = '2026-06-22T12:00:00.000Z';
  database
    .prepare(
      `INSERT INTO projects (id, name, author, description, created_at, updated_at)
       VALUES (?, '替换测试', '', '', ?, ?)`
    )
    .run(projectId, now, now);
  database
    .prepare(
      `INSERT INTO volumes (id, project_id, title, description, sort_order, created_at, updated_at)
       VALUES ('volume-1', ?, '第一卷', '', 0, ?, ?)`
    )
    .run(projectId, now, now);
  const insertChapter = database.prepare(
    `INSERT INTO chapters (
       id, project_id, volume_id, title, content_json, content_text,
       word_count, sort_order, created_at, updated_at, last_saved_at
     ) VALUES (?, ?, 'volume-1', ?, ?, ?, ?, ?, ?, ?, ?)`
  );
  insertChapter.run(
    'chapter-1',
    projectId,
    '起点',
    JSON.stringify(tiptapDoc('Alpha alpha', true)),
    'Alpha alpha',
    10,
    0,
    now,
    now,
    now
  );
  insertChapter.run(
    'chapter-2',
    projectId,
    '转折',
    JSON.stringify(tiptapDoc('alpha')),
    'alpha',
    5,
    1,
    now,
    now,
    now
  );
  database
    .prepare(
      `INSERT INTO outline_nodes (
         id, project_id, parent_id, title, content, status, sort_order,
         linked_chapter_id, created_at, updated_at
       ) VALUES ('outline-1', ?, NULL, '主线节点', '', 'idea', 0, NULL, ?, ?)`
    )
    .run(projectId, now, now);
  database
    .prepare(
      `INSERT INTO chapter_outline_nodes (chapter_id, outline_node_id, created_at)
       VALUES ('chapter-1', 'outline-1', ?)`
    )
    .run(now);
}

function tiptapDoc(text: string, bold = false): unknown {
  return {
    type: 'doc',
    content: [
      {
        type: 'paragraph',
        content: [
          {
            type: 'text',
            ...(bold ? { marks: [{ type: 'bold' }] } : {}),
            text
          }
        ]
      }
    ]
  };
}

function withDatabase<T>(
  projectPath: string,
  callback: (database: Database.Database) => T
): T {
  const database = new Database(path.join(projectPath, 'project.db'));
  try {
    return callback(database);
  } finally {
    database.close();
  }
}
