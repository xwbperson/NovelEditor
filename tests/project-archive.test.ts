import { writeExport } from '../src/main/services/exportJob';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import { ZipArchive } from 'archiver';
import { Open } from 'unzipper';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { migrateProjectDb, PROJECT_SCHEMA_VERSION } from '../src/main/db/migrate';
import {
  PROJECT_DATABASE_ENTRY_PATH,
  PROJECT_EXPORT_FORMAT,
  PROJECT_EXPORT_REQUIRED_TABLES,
  PROJECT_EXPORT_VERSION
} from '../src/main/services/projectArchiveFormat';

const testState = vi.hoisted(() => ({
  backupRoot: '',
  dataRoot: '',
  projectsRoot: '',
  autoBackupRoot: '',
  autoBackupStatePath: ''
}));

vi.mock('../src/main/app/paths', () => ({
  readAppSettings: () => ({
    backupExportRoot: testState.backupRoot,
    autoBackupRoot: testState.autoBackupRoot,
    autoBackupEnabled: true,
    autoBackupOnDailyFirstSave: true,
    autoBackupOnClose: true,
    autoBackupIntervalEnabled: true,
    autoBackupIntervalMinutes: 60,
    autoBackupRetentionCount: 10
  }),
  getAutoBackupStatePath: () => testState.autoBackupStatePath,
  getProjectDbPath: (projectPath: string) => path.join(projectPath, 'project.db'),
  getProjectPath: (projectId: string) => path.join(testState.projectsRoot, projectId),
  getProjectIndexPath: () => path.join(testState.dataRoot, 'projects.json')
}));

import { ProjectExportService } from '../src/main/services/ProjectExportService';
import { ProjectImportService } from '../src/main/services/ProjectImportService';
import { AutoBackupService } from '../src/main/services/AutoBackupService';

describe.runIf(Boolean(process.versions.electron))('project archive v2', () => {
  let temporaryRoot = '';
  let sourceProjectPath = '';
  const sourceProjectId = 'source-project';

  beforeEach(() => {
    temporaryRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'project-archive-'));
    testState.dataRoot = path.join(temporaryRoot, 'data');
    testState.projectsRoot = path.join(testState.dataRoot, 'projects');
    testState.backupRoot = path.join(temporaryRoot, 'exports');
    testState.autoBackupRoot = path.join(temporaryRoot, 'automatic-backups');
    testState.autoBackupStatePath = path.join(testState.dataRoot, 'auto-backup-state.json');
    sourceProjectPath = path.join(testState.projectsRoot, sourceProjectId);
    fs.mkdirSync(path.join(sourceProjectPath, 'media', 'covers'), { recursive: true });
    fs.writeFileSync(path.join(sourceProjectPath, 'media', 'covers', 'cover.png'), 'cover-file');

    const database = new Database(path.join(sourceProjectPath, 'project.db'));
    try {
      migrateProjectDb(database);
      seedRichProject(database, sourceProjectId);
    } finally {
      database.close();
    }
  });

  afterEach(() => {
    fs.rmSync(temporaryRoot, { recursive: true, force: true });
  });

  it('exports and imports book profile, worldview, character archive, foreshadowing, and media', async () => {
    const projectService = createProjectService(sourceProjectPath);
    const exportResult = await new ProjectExportService(projectService as never).exportProject(sourceProjectId);
    const archive = await Open.file(exportResult.filePath);
    const archivePaths = archive.files.map((entry) => entry.path.replace(/\\/g, '/'));
    const manifest = JSON.parse(
      (await archive.files.find((entry) => entry.path === 'manifest.json')!.buffer()).toString('utf8')
    ) as {
      version: number;
      schemaVersion: number;
      counts: Record<string, number>;
    };

    expect(manifest).toMatchObject({
      version: PROJECT_EXPORT_VERSION,
      schemaVersion: PROJECT_SCHEMA_VERSION,
      counts: {
        worldviewCategories: 1,
        worldviewEntries: 1,
        characters: 2,
        characterAttributes: 1,
        characterMilestones: 1,
        characterRelationships: 1,
        characterForeshadowings: 1,
        foreshadowings: 1,
        foreshadowingOccurrences: 1
      }
    });
    expect(archivePaths).toEqual(
      expect.arrayContaining([
        '资料/作品资料.md',
        '资料/世界观.md',
        '资料/角色档案.md',
        '资料/伏笔清单.md',
        '媒体/covers/cover.png',
        PROJECT_DATABASE_ENTRY_PATH
      ])
    );

    const imported = await new ProjectImportService(projectService as never).importProject(exportResult.filePath);
    expect(imported.id).not.toBe(sourceProjectId);

    const importedProjectPath = path.join(testState.projectsRoot, imported.id);
    const importedDatabase = new Database(path.join(importedProjectPath, 'project.db'));
    importedDatabase.pragma('foreign_keys = ON');
    try {
      expect(
        importedDatabase
          .prepare(
            `SELECT id, name, author, description, cover_image, novel_type, tags_json,
                    synopsis, writing_status
             FROM projects`
          )
          .get()
      ).toEqual({
        id: imported.id,
        name: '长夜行',
        author: '无名',
        description: '创作备注',
        cover_image: 'data:image/png;base64,book-cover',
        novel_type: '玄幻',
        tags_json: '["群像","宗门"]',
        synopsis: '少年从边城进入宗门。',
        writing_status: 'serializing'
      });
      expect(importedDatabase.prepare('SELECT * FROM worldview_entries').get()).toMatchObject({
        title: '梦境不能说出真名',
        summary: '真名会引来梦主注视',
        content: '所有进入梦境的人都会失去一段记忆。',
        tags_json: '["梦境","禁忌"]',
        author_note: '第三卷揭示原因'
      });
      expect(importedDatabase.prepare('SELECT * FROM characters WHERE id = ?').get('character-1')).toMatchObject({
        name: '沈夜',
        avatar_path: 'data:image/png;base64,avatar',
        role_type: 'protagonist',
        motivation: '寻找失踪的姐姐',
        secret: '真实身份是梦主之子',
        template_type: 'xianxia',
        template_data_json: '{"灵根":"冰"}'
      });
      expect(importedDatabase.prepare('SELECT * FROM character_relationships').get()).toMatchObject({
        source_character_id: 'character-1',
        target_character_id: 'character-2',
        relation_type: '师徒'
      });
      expect(importedDatabase.prepare('SELECT * FROM foreshadowings').get()).toMatchObject({
        title: '神秘玉佩',
        truth: '玉佩封存着姐姐的记忆',
        target_chapter_id: 'chapter-1'
      });
      expect(importedDatabase.prepare('SELECT * FROM foreshadowing_occurrences').get()).toMatchObject({
        foreshadowing_id: 'clue-1',
        chapter_id: 'chapter-1',
        role: 'plant'
      });
      expect(importedDatabase.pragma('foreign_key_check')).toEqual([]);
    } finally {
      importedDatabase.close();
    }

    expect(
      fs.readFileSync(path.join(importedProjectPath, 'media', 'covers', 'cover.png'), 'utf8')
    ).toBe('cover-file');
  });

  it('exports a standalone UTF-8 TXT containing only volumes, chapters, and正文', async () => {
    const exportResult = await new ProjectExportService(
      createProjectService(sourceProjectPath) as never
    ).exportFullText(sourceProjectId);
    const content = fs.readFileSync(exportResult.filePath, 'utf8');

    expect(exportResult.filePath.startsWith(testState.backupRoot)).toBe(true);
    expect(exportResult.fileName).toMatch(/^长夜行-全文-\d{8}-\d{6}\.txt$/);
    expect(content.charCodeAt(0)).toBe(0xfeff);
    expect(content.slice(1)).toBe(
      '第1卷 边城\r\n\r\n第1章 初见\r\n\r\n长夜将至。\r\n'
    );
    expect(content).not.toContain('无名');
    expect(content).not.toContain('少年从边城进入宗门');
    expect(content).not.toContain('神秘玉佩');
  });

  it('uses the same snapshot for readable chapters, streamed JSON and the archived database', async () => {
    const exporter = new ProjectExportService(createProjectService(sourceProjectPath) as never, async (job) => {
      const db = new Database(path.join(sourceProjectPath, 'project.db'));
      try {
        db.prepare("UPDATE chapters SET content_text='快照后追加' WHERE id='chapter-1'").run();
      } finally {
        db.close();
      }
      return writeExport(job);
    });
    const result = await exporter.exportProject(sourceProjectId);
    const archive = await Open.file(result.filePath);
    const bytes = (name: string) => archive.files.find((entry) => entry.path === name)!.buffer();
    const body = (await bytes('正文/全书.txt')).toString();
    expect(body).toContain('长夜将至。');
    expect(body).not.toContain('快照后追加');
    const full = JSON.parse((await bytes('数据/全部数据.json')).toString());
    expect(full.chapters).toEqual(JSON.parse((await bytes('数据/数据表/chapters.json')).toString()));
    expect(full.chapters[0].content_text).toBe('长夜将至。');
    expect(full).not.toHaveProperty('chapter_drafts');
    expect(JSON.parse((await bytes('数据/关联信息.json')).toString())).toHaveProperty('chapterCharacters');
    const restored = path.join(temporaryRoot, 'restored.db');
    fs.writeFileSync(restored, await bytes(PROJECT_DATABASE_ENTRY_PATH));
    const db = new Database(restored);
    try {
      expect(db.prepare("SELECT content_text FROM chapters WHERE id='chapter-1'").pluck().get()).toBe(
        full.chapters[0].content_text
      );
    } finally {
      db.close();
    }
  });
  it('removes failed output, serializes jobs and accepts a retry', async () => {
    let attempts = 0;
    const exporter = new ProjectExportService(createProjectService(sourceProjectPath) as never, async (job) => {
      if (++attempts === 1) {
        fs.writeFileSync(job.filePath, 'partial');
        throw new Error('模拟输出失败');
      }
      return writeExport(job);
    });
    const first = exporter.exportProject(sourceProjectId);
    const next = exporter.exportFullText(sourceProjectId);
    expect(exporter.busy).toBe(true);
    await expect(first).rejects.toThrow('模拟输出失败');
    expect(fs.existsSync((await next).filePath)).toBe(true);
    await exporter.idle();
    expect(exporter.busy).toBe(false);
    expect(
      fs
        .readdirSync(testState.backupRoot)
        .filter((file) => file.endsWith('.zip') || file.startsWith('.novel-workshop-'))
    ).toEqual([]);
  });

  it('keeps importing legacy version 1 project archives', async () => {
    const legacyArchivePath = await createLegacyArchive(sourceProjectPath, testState.backupRoot);
    const imported = await new ProjectImportService(createProjectService(sourceProjectPath) as never)
      .importProject(legacyArchivePath);

    const database = new Database(path.join(testState.projectsRoot, imported.id, 'project.db'));
    try {
      expect(database.prepare('SELECT name, synopsis FROM projects').get()).toEqual({
        name: '长夜行',
        synopsis: '少年从边城进入宗门。'
      });
      expect(database.prepare('SELECT COUNT(*) AS count FROM characters').get()).toEqual({ count: 2 });
      expect(database.prepare('SELECT COUNT(*) AS count FROM foreshadowings').get()).toEqual({ count: 1 });
    } finally {
      database.close();
    }
  });

  it('imports an automatic backup with all new modules and media intact', async () => {
    const projectService = createProjectService(sourceProjectPath);
    const projectExportService = new ProjectExportService(projectService as never);
    const autoBackup = await new AutoBackupService(projectExportService).run(sourceProjectId, 'close');

    expect(autoBackup.created).toBe(true);
    expect(autoBackup.filePath).toBeTruthy();
    const imported = await new ProjectImportService(projectService as never).importProject(autoBackup.filePath!);
    const importedProjectPath = path.join(testState.projectsRoot, imported.id);
    const importedDatabase = new Database(path.join(importedProjectPath, 'project.db'));
    try {
      expect(importedDatabase.prepare('SELECT synopsis, cover_image FROM projects').get()).toEqual({
        synopsis: '少年从边城进入宗门。',
        cover_image: 'data:image/png;base64,book-cover'
      });
      expect(importedDatabase.prepare('SELECT COUNT(*) AS count FROM worldview_entries').get()).toEqual({
        count: 1
      });
      expect(importedDatabase.prepare('SELECT COUNT(*) AS count FROM character_relationships').get()).toEqual({
        count: 1
      });
      expect(importedDatabase.prepare('SELECT COUNT(*) AS count FROM foreshadowing_occurrences').get()).toEqual({
        count: 1
      });
    } finally {
      importedDatabase.close();
    }
    expect(
      fs.readFileSync(path.join(importedProjectPath, 'media', 'covers', 'cover.png'), 'utf8')
    ).toBe('cover-file');
  });

  it('rejects a version 2 archive when its module counts do not match the database', async () => {
    const damagedArchivePath = await createVersion2ArchiveWithWrongCounts(
      sourceProjectPath,
      testState.backupRoot
    );

    await expect(
      new ProjectImportService(createProjectService(sourceProjectPath) as never).importProject(
        damagedArchivePath
      )
    ).rejects.toThrow('项目导出包数据不完整');
  });
});

function createProjectService(sourceProjectPath: string): {
  getProjectPathOrThrow: (projectId: string) => string;
  getProjectSummary: (projectId: string) => { id: string; name: string };
} {
  return {
    getProjectPathOrThrow: () => sourceProjectPath,
    getProjectSummary: (projectId: string) => {
      const database = new Database(path.join(testState.projectsRoot, projectId, 'project.db'));
      try {
        const project = database.prepare('SELECT name FROM projects WHERE id = ?').get(projectId) as {
          name: string;
        };
        return { id: projectId, name: project.name };
      } finally {
        database.close();
      }
    }
  };
}

function seedRichProject(database: Database.Database, projectId: string): void {
  const now = '2026-06-21T12:00:00.000Z';
  database
    .prepare(
      `INSERT INTO projects (
         id, name, author, description, cover_image, novel_type, tags_json,
         synopsis, writing_status, created_at, updated_at
       ) VALUES (?, '长夜行', '无名', '创作备注', 'data:image/png;base64,book-cover',
                 '玄幻', '["群像","宗门"]', '少年从边城进入宗门。', 'serializing', ?, ?)`
    )
    .run(projectId, now, now);
  database
    .prepare(
      `INSERT INTO volumes (id, project_id, title, description, sort_order, created_at, updated_at)
       VALUES ('volume-1', ?, '边城', '', 0, ?, ?)`
    )
    .run(projectId, now, now);
  database
    .prepare(
      `INSERT INTO chapters (
         id, project_id, volume_id, title, content_json, content_text,
         word_count, sort_order, created_at, updated_at, last_saved_at
       ) VALUES ('chapter-1', ?, 'volume-1', '初见', '{}', '长夜将至。', 5, 0, ?, ?, ?)`
    )
    .run(projectId, now, now, now);
  database
    .prepare(
      `INSERT INTO worldview_categories (
         id, project_id, name, sort_order, is_builtin, created_at, updated_at
       ) VALUES ('world-category-1', ?, '梦境规则', 0, 0, ?, ?)`
    )
    .run(projectId, now, now);
  database
    .prepare(
      `INSERT INTO worldview_entries (
         id, project_id, category_id, title, summary, content, tags_json,
         author_note, sort_order, created_at, updated_at
       ) VALUES (
         'world-entry-1', ?, 'world-category-1', '梦境不能说出真名',
         '真名会引来梦主注视', '所有进入梦境的人都会失去一段记忆。',
         '["梦境","禁忌"]', '第三卷揭示原因', 0, ?, ?
       )`
    )
    .run(projectId, now, now);

  const insertCharacter = database.prepare(
    `INSERT INTO characters (
       id, project_id, name, alias, gender, race, faction, personality, appearance,
       description, status, avatar_path, sort_order, created_at, updated_at, age,
       identity, role_type, current_stage, region, tags_json, motivation, strengths,
       weaknesses, fear, obsession, values_text, secret, growth_direction, arc_initial,
       arc_middle, arc_final, author_note, writing_note, template_type,
       template_data_json, first_appearance_chapter_id, exit_chapter_id
     ) VALUES (
       ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?,
       ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?
     )`
  );
  insertCharacter.run(
    'character-1',
    projectId,
    '沈夜',
    '阿夜',
    '男',
    '人族',
    '问心宗',
    '冷静',
    '黑发',
    '主角',
    'active',
    'data:image/png;base64,avatar',
    0,
    now,
    now,
    '18',
    '外门弟子',
    'protagonist',
    '筑基',
    '北境',
    '["剑修"]',
    '寻找失踪的姐姐',
    '坚韧',
    '不信任他人',
    '遗忘',
    '查明真相',
    '守诺',
    '真实身份是梦主之子',
    '学会信任',
    '孤身',
    '结伴',
    '承担责任',
    '主视角',
    '说话简短',
    'xianxia',
    '{"灵根":"冰"}',
    'chapter-1',
    null
  );
  insertCharacter.run(
    'character-2',
    projectId,
    '闻舟',
    '',
    '男',
    '人族',
    '问心宗',
    '',
    '',
    '导师',
    'active',
    null,
    1,
    now,
    now,
    '',
    '长老',
    'mentor',
    '',
    '',
    '[]',
    '',
    '',
    '',
    '',
    '',
    '',
    '',
    '',
    '',
    '',
    '',
    '',
    '',
    'general',
    '{}',
    null,
    null
  );
  database
    .prepare(
      `INSERT INTO character_attributes (
         id, project_id, character_id, name, value, value_type, sort_order, created_at, updated_at
       ) VALUES ('attribute-1', ?, 'character-1', '灵根', '冰', 'text', 0, ?, ?)`
    )
    .run(projectId, now, now);
  database
    .prepare(
      `INSERT INTO character_milestones (
         id, project_id, character_id, chapter_id, title, description,
         status_snapshot, sort_order, created_at, updated_at
       ) VALUES (
         'milestone-1', ?, 'character-1', 'chapter-1', '踏入宗门',
         '第一次离开边城', '筑基', 0, ?, ?
       )`
    )
    .run(projectId, now, now);
  database
    .prepare(
      `INSERT INTO character_relationships (
         id, project_id, source_character_id, target_character_id, relation_type,
         description, sort_order, created_at, updated_at
       ) VALUES (
         'relation-1', ?, 'character-1', 'character-2', '师徒',
         '闻舟暗中保护沈夜', 0, ?, ?
       )`
    )
    .run(projectId, now, now);
  database
    .prepare(
      `INSERT INTO foreshadowings (
         id, project_id, title, summary, description, type, importance, status,
         visibility, surface, truth, misdirection, author_note, target_chapter_id,
         created_at, updated_at
       ) VALUES (
         'clue-1', ?, '神秘玉佩', '姐姐留下的玉佩', '玉佩会在梦境中发光',
         'item', 'main', 'planted', 'subtle', '普通护身符',
         '玉佩封存着姐姐的记忆', '读者会以为是法器', '终卷回收',
         'chapter-1', ?, ?
       )`
    )
    .run(projectId, now, now);
  database
    .prepare(
      `INSERT INTO foreshadowing_occurrences (
         id, project_id, foreshadowing_id, chapter_id, role, note,
         sort_order, created_at, updated_at
       ) VALUES (
         'occurrence-1', ?, 'clue-1', 'chapter-1', 'plant',
         '玉佩第一次发光', 0, ?, ?
       )`
    )
    .run(projectId, now, now);
  database
    .prepare(
      `INSERT INTO character_foreshadowings (character_id, foreshadowing_id, created_at)
       VALUES ('character-1', 'clue-1', ?)`
    )
    .run(now);
}

async function createLegacyArchive(projectPath: string, exportRoot: string): Promise<string> {
  fs.mkdirSync(exportRoot, { recursive: true });
  const archivePath = path.join(exportRoot, 'legacy-project.zip');
  const archive = new ZipArchive({ zlib: { level: 1 } });
  const output = fs.createWriteStream(archivePath);
  const completed = new Promise<void>((resolve, reject) => {
    output.once('close', resolve);
    output.once('error', reject);
    archive.once('error', reject);
  });

  archive.pipe(output);
  archive.append(JSON.stringify({ format: PROJECT_EXPORT_FORMAT, version: 1 }), {
    name: 'manifest.json'
  });
  archive.file(path.join(projectPath, 'project.db'), { name: PROJECT_DATABASE_ENTRY_PATH });
  await archive.finalize();
  await completed;
  return archivePath;
}

async function createVersion2ArchiveWithWrongCounts(
  projectPath: string,
  exportRoot: string
): Promise<string> {
  fs.mkdirSync(exportRoot, { recursive: true });
  const archivePath = path.join(exportRoot, 'damaged-project.zip');
  const archive = new ZipArchive({ zlib: { level: 1 } });
  const output = fs.createWriteStream(archivePath);
  const completed = new Promise<void>((resolve, reject) => {
    output.once('close', resolve);
    output.once('error', reject);
    archive.once('error', reject);
  });

  archive.pipe(output);
  archive.append(
    JSON.stringify({
      format: PROJECT_EXPORT_FORMAT,
      version: PROJECT_EXPORT_VERSION,
      schemaVersion: PROJECT_SCHEMA_VERSION,
      requiredTables: [...PROJECT_EXPORT_REQUIRED_TABLES],
      counts: {
        volumes: 1,
        chapters: 1,
        worldviewCategories: 1,
        worldviewEntries: 1,
        characters: 3,
        characterAttributes: 1,
        characterMilestones: 1,
        characterRelationships: 1,
        characterForeshadowings: 1,
        foreshadowings: 1,
        foreshadowingOccurrences: 1
      }
    }),
    { name: 'manifest.json' }
  );
  archive.file(path.join(projectPath, 'project.db'), { name: PROJECT_DATABASE_ENTRY_PATH });
  await archive.finalize();
  await completed;
  return archivePath;
}
