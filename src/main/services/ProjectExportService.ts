import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { ZipArchive } from 'archiver';
import BetterSqlite3 from 'better-sqlite3';
import { chapterDisplayTitle, volumeDisplayTitle } from '../../shared/utils/numbering';
import { readAppSettings } from '../app/paths';
import { openProjectDatabase } from '../db/connection';
import { PROJECT_SCHEMA_VERSION } from '../db/migrate';
import { ProjectService } from './ProjectService';
import {
  PROJECT_DATABASE_ENTRY_PATH,
  PROJECT_EXPORT_COUNT_TABLES,
  PROJECT_EXPORT_FORMAT,
  PROJECT_EXPORT_REQUIRED_TABLES,
  PROJECT_EXPORT_VERSION,
  PROJECT_MEDIA_ENTRY_PREFIX
} from './projectArchiveFormat';

type ExportChapterRow = {
  id: string;
  volume_id: string;
  title: string;
  content_text: string;
  word_count: number;
  sort_order: number;
};

type ExportVolumeRow = {
  id: string;
  title: string;
  description: string;
  sort_order: number;
};

type ExportProjectRow = {
  id: string;
  name: string;
  author: string;
  description: string;
  cover_image: string | null;
  novel_type: string;
  tags_json: string;
  synopsis: string;
  writing_status: string;
  created_at: string;
  updated_at: string;
};

export type ProjectExportResult = {
  projectId: string;
  fileName: string;
  filePath: string;
};

export type ProjectExportOptions = {
  directory: string;
  fileNamePrefix?: string;
};

export class ProjectExportService {
  constructor(private readonly projectService: ProjectService) {}

  async exportProject(projectId: string): Promise<ProjectExportResult> {
    const settings = readAppSettings();
    return this.exportProjectTo(projectId, { directory: settings.backupExportRoot });
  }

  exportFullText(projectId: string): ProjectExportResult {
    const settings = readAppSettings();
    const projectPath = this.projectService.getProjectPathOrThrow(projectId);
    const exportDirectory = path.resolve(settings.backupExportRoot);
    fs.mkdirSync(exportDirectory, { recursive: true });

    const db = openProjectDatabase(projectPath);
    try {
      const project = this.getProject(db, projectId);
      const volumes = this.getVolumes(db, projectId);
      const chapters = this.getChapters(db, projectId);
      const baseName = sanitizeFileName(project.name || '未命名作品');
      const timestamp = formatTimestamp(new Date());
      const filePath = createUniqueFilePath(
        exportDirectory,
        `${baseName}-全文-${timestamp}`,
        '.txt'
      );
      fs.writeFileSync(filePath, `\uFEFF${createFullText(volumes, chapters)}`, 'utf8');

      return {
        projectId,
        fileName: path.basename(filePath),
        filePath
      };
    } finally {
      db.close();
    }
  }

  async exportProjectTo(projectId: string, options: ProjectExportOptions): Promise<ProjectExportResult> {
    const projectPath = this.projectService.getProjectPathOrThrow(projectId);
    const exportDirectory = path.resolve(options.directory);
    fs.mkdirSync(exportDirectory, { recursive: true });

    const db = openProjectDatabase(projectPath);
    const snapshotPath = path.join(exportDirectory, `.novel-workshop-${randomUUID()}.db`);
    const pendingArchive = snapshotPath + '.partial';
    let snapshot: BetterSqlite3.Database | undefined;

    try {
      await db.backup(snapshotPath);
      snapshot = new BetterSqlite3(snapshotPath, { readonly: true, fileMustExist: true });
      const project = this.getProject(snapshot, projectId);
      const volumes = this.getVolumes(snapshot, projectId);
      const chapters = this.getChapters(snapshot, projectId);
      const exportedAt = new Date();
      const baseName = sanitizeFileName(project.name || '未命名作品');
      const timestamp = formatTimestamp(exportedAt);
      const prefix = options.fileNamePrefix ? `${sanitizeFileName(options.fileNamePrefix)}-` : '';
      await this.writeArchive({
        db: snapshot,
        projectPath,
        snapshotPath,
        filePath: pendingArchive,
        exportedAt,
        project,
        volumes,
        chapters
      });

      // Publish only closed ZIPs. A failed or interrupted export never appears as a valid backup.
      const filePath = createUniqueFilePath(exportDirectory, `${prefix}${baseName}-${timestamp}`, '.zip');
      fs.renameSync(pendingArchive, filePath);
      return { projectId, fileName: path.basename(filePath), filePath };
    } finally {
      snapshot?.close();
      db.close();
      fs.rmSync(pendingArchive, { force: true });
      for (const suffix of ['', '-shm', '-wal']) fs.rmSync(snapshotPath + suffix, { force: true });
    }
  }

  private getProject(db: BetterSqlite3.Database, projectId: string): ExportProjectRow {
    const row = db
      .prepare(
        `SELECT id, name, author, description, cover_image, novel_type, tags_json,
                synopsis, writing_status, created_at, updated_at
         FROM projects
         WHERE id = ?`
      )
      .get(projectId) as ExportProjectRow | undefined;

    if (!row) {
      throw new Error('找不到要导出的项目');
    }

    return row;
  }

  private getVolumes(db: BetterSqlite3.Database, projectId: string): ExportVolumeRow[] {
    return db
      .prepare(
        `SELECT id, title, description, sort_order
         FROM volumes
         WHERE project_id = ?
         ORDER BY sort_order ASC, created_at ASC`
      )
      .all(projectId) as ExportVolumeRow[];
  }

  private getChapters(db: BetterSqlite3.Database, projectId: string): ExportChapterRow[] {
    return db
      .prepare(
        `SELECT id, volume_id, title, content_text, word_count, sort_order
         FROM chapters
         WHERE project_id = ?
         ORDER BY volume_id ASC, sort_order ASC, created_at ASC`
      )
      .all(projectId) as ExportChapterRow[];
  }

  private async writeArchive(input: {
    db: BetterSqlite3.Database;
    projectPath: string;
    snapshotPath: string;
    filePath: string;
    exportedAt: Date;
    project: ExportProjectRow;
    volumes: ExportVolumeRow[];
    chapters: ExportChapterRow[];
  }): Promise<void> {
    const archive = new ZipArchive({ zlib: { level: 4 } });
    const output = fs.createWriteStream(input.filePath);
    const completed = new Promise<void>((resolve, reject) => {
      output.once('close', resolve);
      output.once('error', reject);
      archive.once('error', reject);
    });

    archive.pipe(output);

    const bookFiles = createBookFiles(input.project, input.volumes, input.chapters);
    const tables = readAllTables(input.db);
    const relationships = readResolvedRelationships(input.db, input.project.id);
    archive.append(bookFiles.markdown, { name: '正文/全书.md' });
    archive.append(bookFiles.text, { name: '正文/全书.txt' });
    archive.append(createBookProfileMarkdown(input.project), { name: '资料/作品资料.md' });
    archive.append(createWorldviewMarkdown(tables), { name: '资料/世界观.md' });
    archive.append(createCharacterArchiveMarkdown(tables), { name: '资料/角色档案.md' });
    archive.append(createForeshadowingMarkdown(tables), { name: '资料/伏笔清单.md' });

    for (const volume of input.volumes) {
      const volumeIndex = input.volumes.findIndex((item) => item.id === volume.id);
      const volumeTitle = volumeDisplayTitle(volumeIndex + 1, volume.title);
      const volumeDir = `正文/分卷/${padNumber(volumeIndex + 1)}-${sanitizeFileName(volumeTitle)}`;
      const volumeChapters = input.chapters
        .filter((chapter) => chapter.volume_id === volume.id)
        .sort((left, right) => left.sort_order - right.sort_order);

      volumeChapters.forEach((chapter, chapterIndex) => {
        const chapterTitle = chapterDisplayTitle(chapterIndex + 1, chapter.title);
        const chapterFileName = `${padNumber(chapterIndex + 1)}-${sanitizeFileName(chapterTitle)}`;
        const content = normalizeLineEndings(chapter.content_text);
        archive.append(`# ${chapterTitle}\n\n${content}\n`, {
          name: `${volumeDir}/${chapterFileName}.md`
        });
        archive.append(`${chapterTitle}\n\n${content}\n`, {
          name: `${volumeDir}/${chapterFileName}.txt`
        });
      });
    }

    const moduleCounts = createModuleCounts(tables);
    const manifest = {
      format: PROJECT_EXPORT_FORMAT,
      version: PROJECT_EXPORT_VERSION,
      schemaVersion: PROJECT_SCHEMA_VERSION,
      exportedAt: input.exportedAt.toISOString(),
      project: {
        id: input.project.id,
        name: input.project.name,
        author: input.project.author,
        description: input.project.description,
        novelType: input.project.novel_type,
        tags: parseStringArray(input.project.tags_json),
        synopsis: input.project.synopsis,
        writingStatus: input.project.writing_status,
        hasCoverImage: Boolean(input.project.cover_image),
        createdAt: input.project.created_at,
        updatedAt: input.project.updated_at
      },
      counts: {
        ...moduleCounts,
        words: input.chapters.reduce((total, chapter) => total + Number(chapter.word_count || 0), 0)
      },
      features: ['book-profile', 'worldview', 'character-archive', 'foreshadowing', 'writing-recovery', 'ideas', 'writing-goals', 'plot-lines'],
      requiredTables: [...PROJECT_EXPORT_REQUIRED_TABLES],
      tables: [...Object.keys(tables), 'chapter_revisions', 'replace_history', 'pinned_versions', 'chapter_versions', 'chapter_drafts', 'recycle_entries']
    };

    archive.append(toJson(manifest), { name: 'manifest.json' });
    archive.append(toJson(tables), { name: '数据/全部数据.json' });
    archive.append(toJson(relationships), { name: '数据/关联信息.json' });
    for (const [tableName, rows] of Object.entries(tables)) {
      archive.append(toJson(rows), { name: `数据/数据表/${tableName}.json` });
    }

    archive.file(input.snapshotPath, { name: PROJECT_DATABASE_ENTRY_PATH });

    const mediaPath = path.join(input.projectPath, 'media');
    if (fs.existsSync(mediaPath)) {
      archive.directory(mediaPath, PROJECT_MEDIA_ENTRY_PREFIX.slice(0, -1));
    }

    archive.append(
      [
        '小说工坊项目导出包',
        '',
        '正文目录：可直接阅读的 Markdown 和 TXT 文件。',
        '资料目录：作品资料、世界观、角色档案和伏笔清单的可读 Markdown 文件。',
        '数据目录：当前作品资料和关联表的 JSON 数据。历史、草稿和回收内容只保存在数据库快照内。',
        '数据库目录：导出时生成的完整 SQLite 数据库快照。',
        '媒体目录：项目内保存的封面、头像和附件文件。',
        '',
        `导出时间：${input.exportedAt.toLocaleString('zh-CN')}`
      ].join('\n'),
      { name: '导出说明.txt' }
    );

    await archive.finalize();
    await completed;
  }
}

function createBookFiles(
  project: ExportProjectRow,
  volumes: ExportVolumeRow[],
  chapters: ExportChapterRow[]
): { markdown: string; text: string } {
  const markdown: string[] = [`# ${project.name}`];
  const text: string[] = [project.name];

  if (project.author) {
    markdown.push('', `作者：${project.author}`);
    text.push('', `作者：${project.author}`);
  }
  const introduction = project.synopsis || project.description;
  if (introduction) {
    markdown.push('', introduction);
    text.push('', introduction);
  }

  volumes.forEach((volume, volumeIndex) => {
    const volumeTitle = volumeDisplayTitle(volumeIndex + 1, volume.title);
    markdown.push('', `## ${volumeTitle}`);
    text.push('', '', volumeTitle);

    const volumeChapters = chapters
      .filter((chapter) => chapter.volume_id === volume.id)
      .sort((left, right) => left.sort_order - right.sort_order);
    volumeChapters.forEach((chapter, chapterIndex) => {
      const chapterTitle = chapterDisplayTitle(chapterIndex + 1, chapter.title);
      const content = normalizeLineEndings(chapter.content_text);
      markdown.push('', `### ${chapterTitle}`, '', content);
      text.push('', '', chapterTitle, '', content);
    });
  });

  return {
    markdown: `${markdown.join('\n').trim()}\n`,
    text: `${text.join('\n').trim()}\n`
  };
}

function createFullText(
  volumes: ExportVolumeRow[],
  chapters: ExportChapterRow[]
): string {
  const lines: string[] = [];

  volumes.forEach((volume, volumeIndex) => {
    const volumeTitle = volumeDisplayTitle(volumeIndex + 1, volume.title);
    if (lines.length > 0) {
      lines.push('');
    }
    lines.push(volumeTitle);

    const volumeChapters = chapters
      .filter((chapter) => chapter.volume_id === volume.id)
      .sort((left, right) => left.sort_order - right.sort_order);
    volumeChapters.forEach((chapter, chapterIndex) => {
      const chapterTitle = chapterDisplayTitle(chapterIndex + 1, chapter.title);
      const content = normalizeLineEndings(chapter.content_text);
      lines.push('', chapterTitle, '');
      if (content) {
        lines.push(content);
      }
    });
  });

  return `${lines.join('\r\n').trim()}\r\n`;
}

function createBookProfileMarkdown(project: ExportProjectRow): string {
  const lines = [
    `# ${project.name}`,
    '',
    `- 作者：${displayValue(project.author)}`,
    `- 小说类型：${displayValue(project.novel_type)}`,
    `- 创作状态：${writingStatusLabel(project.writing_status)}`,
    `- 标签：${parseStringArray(project.tags_json).join('、') || '暂无'}`,
    `- 封面：${project.cover_image ? '已保存' : '未设置'}`,
    '',
    '## 小说简介',
    '',
    displayValue(project.synopsis),
    '',
    '## 创作备注',
    '',
    displayValue(project.description)
  ];

  return `${lines.join('\n').trim()}\n`;
}

function createWorldviewMarkdown(tables: Record<string, unknown[]>): string {
  const categories = tableRows<WorldviewCategoryExportRow>(tables, 'worldview_categories')
    .sort(compareSortOrder);
  const entries = tableRows<WorldviewEntryExportRow>(tables, 'worldview_entries')
    .sort(compareSortOrder);
  const lines = ['# 世界观', ''];

  if (categories.length === 0) {
    lines.push('暂无世界观分类。');
  }

  for (const category of categories) {
    lines.push(`## ${category.name}`, '');
    const categoryEntries = entries.filter((entry) => entry.category_id === category.id);
    if (categoryEntries.length === 0) {
      lines.push('暂无条目。', '');
      continue;
    }

    for (const entry of categoryEntries) {
      lines.push(
        `### ${entry.title}`,
        '',
        `- 标签：${parseStringArray(entry.tags_json).join('、') || '暂无'}`,
        '',
        entry.summary ? `**摘要：** ${entry.summary}` : '**摘要：** 暂无',
        '',
        displayValue(entry.content),
        '',
        entry.author_note ? `> 作者备注：${entry.author_note}` : '> 作者备注：暂无',
        ''
      );
    }
  }

  return `${lines.join('\n').trim()}\n`;
}

function createCharacterArchiveMarkdown(tables: Record<string, unknown[]>): string {
  const characters = tableRows<CharacterExportRow>(tables, 'characters').sort(compareSortOrder);
  const attributes = tableRows<CharacterAttributeExportRow>(tables, 'character_attributes').sort(compareSortOrder);
  const milestones = tableRows<CharacterMilestoneExportRow>(tables, 'character_milestones').sort(compareSortOrder);
  const relations = tableRows<CharacterRelationshipExportRow>(tables, 'character_relationships').sort(compareSortOrder);
  const clueLinks = tableRows<CharacterForeshadowingExportRow>(tables, 'character_foreshadowings');
  const clues = tableRows<ForeshadowingExportRow>(tables, 'foreshadowings');
  const chapters = tableRows<ChapterTitleExportRow>(tables, 'chapters');
  const characterNames = new Map(characters.map((character) => [character.id, character.name]));
  const clueNames = new Map(clues.map((clue) => [clue.id, clue.title]));
  const chapterNames = new Map(chapters.map((chapter) => [chapter.id, chapter.title]));
  const lines = ['# 角色档案', ''];

  if (characters.length === 0) {
    lines.push('暂无角色。');
  }

  for (const character of characters) {
    const characterAttributes = attributes.filter((item) => item.character_id === character.id);
    const characterMilestones = milestones.filter((item) => item.character_id === character.id);
    const outgoingRelations = relations.filter((item) => item.source_character_id === character.id);
    const incomingRelations = relations.filter((item) => item.target_character_id === character.id);
    const linkedClues = clueLinks
      .filter((item) => item.character_id === character.id)
      .map((item) => clueNames.get(item.foreshadowing_id) || item.foreshadowing_id);

    lines.push(
      `## ${character.name}`,
      '',
      `- 别名：${displayValue(character.alias)}`,
      `- 年龄：${displayValue(character.age)}`,
      `- 性别：${displayValue(character.gender)}`,
      `- 种族：${displayValue(character.race)}`,
      `- 身份：${displayValue(character.identity)}`,
      `- 角色定位：${displayValue(character.role_type)}`,
      `- 当前阶段：${displayValue(character.current_stage)}`,
      `- 势力：${displayValue(character.faction)}`,
      `- 地域：${displayValue(character.region)}`,
      `- 状态：${displayValue(character.status)}`,
      `- 标签：${parseStringArray(character.tags_json).join('、') || '暂无'}`,
      `- 首次出场：${chapterReference(character.first_appearance_chapter_id, chapterNames)}`,
      `- 退场章节：${chapterReference(character.exit_chapter_id, chapterNames)}`,
      `- 头像：${character.avatar_path ? '已保存' : '未设置'}`,
      '',
      '### 核心设定',
      '',
      `- 性格：${displayValue(character.personality)}`,
      `- 外貌：${displayValue(character.appearance)}`,
      `- 简介：${displayValue(character.description)}`,
      `- 动机：${displayValue(character.motivation)}`,
      `- 优势：${displayValue(character.strengths)}`,
      `- 弱点：${displayValue(character.weaknesses)}`,
      `- 恐惧：${displayValue(character.fear)}`,
      `- 执念：${displayValue(character.obsession)}`,
      `- 价值观：${displayValue(character.values_text)}`,
      `- 秘密：${displayValue(character.secret)}`,
      '',
      '### 成长弧',
      '',
      `- 成长方向：${displayValue(character.growth_direction)}`,
      `- 初始阶段：${displayValue(character.arc_initial)}`,
      `- 中间阶段：${displayValue(character.arc_middle)}`,
      `- 最终阶段：${displayValue(character.arc_final)}`,
      '',
      '### 自定义属性',
      ''
    );
    appendList(
      lines,
      characterAttributes.map((item) => `${item.name}：${displayValue(item.value)}`)
    );
    lines.push('', '### 里程碑', '');
    appendList(
      lines,
      characterMilestones.map((item) => {
        const chapter = chapterReference(item.chapter_id, chapterNames);
        const details = [item.description, item.status_snapshot].filter(Boolean).join('；');
        return `${item.title}（${chapter}）${details ? `：${details}` : ''}`;
      })
    );
    lines.push('', '### 角色关系', '');
    appendList(
      lines,
      [
        ...outgoingRelations.map((item) => {
          const targetName = characterNames.get(item.target_character_id) || item.target_character_id;
          return `指向 ${targetName}：${item.relation_type}${item.description ? `，${item.description}` : ''}`;
        }),
        ...incomingRelations.map((item) => {
          const sourceName = characterNames.get(item.source_character_id) || item.source_character_id;
          return `来自 ${sourceName}：${item.relation_type}${item.description ? `，${item.description}` : ''}`;
        })
      ]
    );
    lines.push('', '### 关联伏笔', '');
    appendList(lines, linkedClues);
    lines.push(
      '',
      '### 模板与创作备注',
      '',
      `- 模板类型：${displayValue(character.template_type)}`,
      `- 模板数据：${formatJsonObject(character.template_data_json)}`,
      `- 作者备注：${displayValue(character.author_note)}`,
      `- 写作提示：${displayValue(character.writing_note)}`,
      ''
    );
  }

  return `${lines.join('\n').trim()}\n`;
}

function createForeshadowingMarkdown(tables: Record<string, unknown[]>): string {
  const clues = tableRows<ForeshadowingExportRow>(tables, 'foreshadowings')
    .sort((left, right) => String(right.updated_at).localeCompare(String(left.updated_at)));
  const occurrences = tableRows<ForeshadowingOccurrenceExportRow>(tables, 'foreshadowing_occurrences')
    .sort(compareSortOrder);
  const clueLinks = tableRows<CharacterForeshadowingExportRow>(tables, 'character_foreshadowings');
  const characters = tableRows<CharacterExportRow>(tables, 'characters');
  const chapters = tableRows<ChapterTitleExportRow>(tables, 'chapters');
  const characterNames = new Map(characters.map((character) => [character.id, character.name]));
  const chapterNames = new Map(chapters.map((chapter) => [chapter.id, chapter.title]));
  const lines = ['# 伏笔清单', ''];

  if (clues.length === 0) {
    lines.push('暂无伏笔。');
  }

  for (const clue of clues) {
    const clueOccurrences = occurrences.filter((item) => item.foreshadowing_id === clue.id);
    const linkedCharacters = clueLinks
      .filter((item) => item.foreshadowing_id === clue.id)
      .map((item) => characterNames.get(item.character_id) || item.character_id);

    lines.push(
      `## ${clue.title}`,
      '',
      `- 类型：${displayValue(clue.type)}`,
      `- 重要性：${displayValue(clue.importance)}`,
      `- 状态：${displayValue(clue.status)}`,
      `- 可见度：${displayValue(clue.visibility)}`,
      `- 目标章节：${chapterReference(clue.target_chapter_id, chapterNames)}`,
      `- 关联角色：${linkedCharacters.join('、') || '暂无'}`,
      '',
      `**摘要：** ${displayValue(clue.summary)}`,
      '',
      `**说明：** ${displayValue(clue.description)}`,
      '',
      `**表层信息：** ${displayValue(clue.surface)}`,
      '',
      `**真相：** ${displayValue(clue.truth)}`,
      '',
      `**误导：** ${displayValue(clue.misdirection)}`,
      '',
      `**作者备注：** ${displayValue(clue.author_note)}`,
      '',
      '### 出现记录',
      ''
    );
    appendList(
      lines,
      clueOccurrences.map(
        (item) =>
          `${chapterReference(item.chapter_id, chapterNames)} / ${item.role}${item.note ? `：${item.note}` : ''}`
      )
    );
    lines.push('');
  }

  return `${lines.join('\n').trim()}\n`;
}

function createModuleCounts(tables: Record<string, unknown[]>): Record<string, number> {
  return Object.fromEntries(
    Object.entries(PROJECT_EXPORT_COUNT_TABLES).map(([countKey, tableName]) => [
      countKey,
      tables[tableName]?.length ?? 0
    ])
  );
}

function readAllTables(db: BetterSqlite3.Database): Record<string, unknown[]> {
  const tableRows = db
    .prepare(
      `SELECT name
       FROM sqlite_master
       WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT GLOB 'manuscript_index*' AND name NOT IN ('replace_history','pinned_versions','chapter_revisions','recycle_entries','chapter_versions','chapter_drafts')
       ORDER BY name ASC`
    )
    .all() as Array<{ name: string }>;
  const tables: Record<string, unknown[]> = {};

  for (const { name } of tableRows) {
    const quotedName = name.replace(/"/g, '""');
    const visible = name === 'ideas' ? ' WHERE trashed = 0'
      : name === 'idea_targets' ? ' WHERE idea_id IN (SELECT id FROM ideas WHERE trashed=0)' : '';
    tables[name] = db.prepare(`SELECT * FROM "${quotedName}"${visible}`).all() as unknown[];
  }

  return tables;
}

function readResolvedRelationships(db: BetterSqlite3.Database, projectId: string): Record<string, unknown[]> {
  return {
    chapterCharacters: db
      .prepare(
        `SELECT cc.chapter_id AS chapterId, c.title AS chapterTitle,
                cc.character_id AS characterId, p.name AS characterName
         FROM chapter_characters cc
         INNER JOIN chapters c ON c.id = cc.chapter_id
         INNER JOIN characters p ON p.id = cc.character_id
         WHERE c.project_id = ?
         ORDER BY c.volume_id, c.sort_order, p.sort_order`
      )
      .all(projectId) as unknown[],
    chapterOutlineNodes: db
      .prepare(
        `SELECT co.chapter_id AS chapterId, c.title AS chapterTitle,
                co.outline_node_id AS outlineNodeId, o.title AS outlineTitle
         FROM chapter_outline_nodes co
         INNER JOIN chapters c ON c.id = co.chapter_id
         INNER JOIN outline_nodes o ON o.id = co.outline_node_id
         WHERE c.project_id = ?
         ORDER BY c.volume_id, c.sort_order, o.sort_order`
      )
      .all(projectId) as unknown[],
    chapterTimelineEvents: db
      .prepare(
        `SELECT ct.chapter_id AS chapterId, c.title AS chapterTitle,
                ct.event_id AS eventId, t.title AS eventTitle,
                t.story_time_label AS storyTimeLabel
         FROM chapter_timeline_events ct
         INNER JOIN chapters c ON c.id = ct.chapter_id
         INNER JOIN timeline_events t ON t.id = ct.event_id
         WHERE c.project_id = ?
         ORDER BY c.volume_id, c.sort_order, t.story_time_sort`
      )
      .all(projectId) as unknown[],
    timelineEventCharacters: db
      .prepare(
        `SELECT tc.event_id AS eventId, t.title AS eventTitle,
                tc.character_id AS characterId, c.name AS characterName
         FROM timeline_event_characters tc
         INNER JOIN timeline_events t ON t.id = tc.event_id
         INNER JOIN characters c ON c.id = tc.character_id
         WHERE t.project_id = ?
         ORDER BY t.story_time_sort, c.sort_order`
      )
      .all(projectId) as unknown[],
    characterRelationships: db
      .prepare(
        `SELECT cr.id AS relationId,
                cr.source_character_id AS sourceCharacterId, source.name AS sourceCharacterName,
                cr.target_character_id AS targetCharacterId, target.name AS targetCharacterName,
                cr.relation_type AS relationType, cr.description
         FROM character_relationships cr
         INNER JOIN characters source ON source.id = cr.source_character_id
         INNER JOIN characters target ON target.id = cr.target_character_id
         WHERE cr.project_id = ?
         ORDER BY source.sort_order, cr.sort_order`
      )
      .all(projectId) as unknown[],
    characterForeshadowings: db
      .prepare(
        `SELECT cf.character_id AS characterId, c.name AS characterName,
                cf.foreshadowing_id AS foreshadowingId, f.title AS foreshadowingTitle
         FROM character_foreshadowings cf
         INNER JOIN characters c ON c.id = cf.character_id
         INNER JOIN foreshadowings f ON f.id = cf.foreshadowing_id
         WHERE c.project_id = ?
         ORDER BY c.sort_order, f.updated_at DESC`
      )
      .all(projectId) as unknown[],
    characterMilestones: db
      .prepare(
        `SELECT cm.id AS milestoneId, cm.character_id AS characterId, c.name AS characterName,
                cm.chapter_id AS chapterId, chapter.title AS chapterTitle,
                cm.title, cm.description, cm.status_snapshot AS statusSnapshot
         FROM character_milestones cm
         INNER JOIN characters c ON c.id = cm.character_id
         LEFT JOIN chapters chapter ON chapter.id = cm.chapter_id
         WHERE cm.project_id = ?
         ORDER BY c.sort_order, cm.sort_order`
      )
      .all(projectId) as unknown[],
    foreshadowingOccurrences: db
      .prepare(
        `SELECT fo.id AS occurrenceId, f.id AS foreshadowingId, f.title AS foreshadowingTitle,
                fo.role, fo.note, fo.chapter_id AS chapterId, c.title AS chapterTitle
         FROM foreshadowing_occurrences fo
         INNER JOIN foreshadowings f ON f.id = fo.foreshadowing_id
         INNER JOIN chapters c ON c.id = fo.chapter_id
         WHERE fo.project_id = ?
         ORDER BY f.updated_at DESC, fo.sort_order ASC`
      )
      .all(projectId) as unknown[]
  };
}

function createUniqueFilePath(directory: string, baseName: string, extension: string): string {
  let suffix = 0;
  let candidate: string;

  do {
    candidate = path.join(
      directory,
      `${baseName}${suffix === 0 ? '' : `-${suffix}`}${extension}`
    );
    suffix += 1;
  } while (fs.existsSync(candidate));

  return candidate;
}

function sanitizeFileName(value: string): string {
  const sanitized = value
    .trim()
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_')
    .replace(/[. ]+$/g, '');
  return sanitized || '未命名';
}

function normalizeLineEndings(value: string): string {
  return (value || '').replace(/\r\n?/g, '\n').trim();
}

function padNumber(value: number): string {
  return String(value).padStart(3, '0');
}

function formatTimestamp(date: Date): string {
  const parts = [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, '0'),
    String(date.getDate()).padStart(2, '0')
  ];
  const time = [
    String(date.getHours()).padStart(2, '0'),
    String(date.getMinutes()).padStart(2, '0'),
    String(date.getSeconds()).padStart(2, '0')
  ].join('');
  return `${parts.join('')}-${time}`;
}

function toJson(value: unknown): string {
  return `${JSON.stringify(value, null, 2)}\n`;
}

type SortableExportRow = {
  sort_order?: number | null;
};

type WorldviewCategoryExportRow = SortableExportRow & {
  id: string;
  name: string;
};

type WorldviewEntryExportRow = SortableExportRow & {
  category_id: string;
  title: string;
  summary: string;
  content: string;
  tags_json: string;
  author_note: string;
};

type CharacterExportRow = SortableExportRow & {
  id: string;
  name: string;
  alias: string;
  age: string;
  gender: string;
  race: string;
  identity: string;
  role_type: string;
  current_stage: string;
  faction: string;
  region: string;
  status: string;
  tags_json: string;
  personality: string;
  appearance: string;
  description: string;
  motivation: string;
  strengths: string;
  weaknesses: string;
  fear: string;
  obsession: string;
  values_text: string;
  secret: string;
  growth_direction: string;
  arc_initial: string;
  arc_middle: string;
  arc_final: string;
  author_note: string;
  writing_note: string;
  template_type: string;
  template_data_json: string;
  avatar_path: string | null;
  first_appearance_chapter_id: string | null;
  exit_chapter_id: string | null;
};

type CharacterAttributeExportRow = SortableExportRow & {
  character_id: string;
  name: string;
  value: string;
};

type CharacterMilestoneExportRow = SortableExportRow & {
  character_id: string;
  chapter_id: string | null;
  title: string;
  description: string;
  status_snapshot: string;
};

type CharacterRelationshipExportRow = SortableExportRow & {
  source_character_id: string;
  target_character_id: string;
  relation_type: string;
  description: string;
};

type CharacterForeshadowingExportRow = {
  character_id: string;
  foreshadowing_id: string;
};

type ForeshadowingExportRow = {
  id: string;
  title: string;
  summary: string;
  description: string;
  type: string;
  importance: string;
  status: string;
  visibility: string;
  surface: string;
  truth: string;
  misdirection: string;
  author_note: string;
  target_chapter_id: string | null;
  updated_at: string;
};

type ForeshadowingOccurrenceExportRow = SortableExportRow & {
  foreshadowing_id: string;
  chapter_id: string;
  role: string;
  note: string;
};

type ChapterTitleExportRow = {
  id: string;
  title: string;
};

function tableRows<T>(tables: Record<string, unknown[]>, tableName: string): T[] {
  return (tables[tableName] ?? []) as T[];
}

function compareSortOrder(left: SortableExportRow, right: SortableExportRow): number {
  return Number(left.sort_order ?? 0) - Number(right.sort_order ?? 0);
}

function parseStringArray(value: string | null | undefined): string[] {
  if (!value) {
    return [];
  }

  try {
    const parsed = JSON.parse(value) as unknown;
    return Array.isArray(parsed)
      ? parsed.filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
      : [];
  } catch {
    return [];
  }
}

function displayValue(value: unknown): string {
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : '暂无';
}

function writingStatusLabel(value: string): string {
  const labels: Record<string, string> = {
    planning: '构思中',
    serializing: '连载中',
    paused: '暂停',
    completed: '已完结',
    abandoned: '已放弃'
  };
  return labels[value] ?? displayValue(value);
}

function chapterReference(
  chapterId: string | null | undefined,
  chapterNames: Map<string, string>
): string {
  if (!chapterId) {
    return '暂无';
  }
  return chapterNames.get(chapterId) || chapterId;
}

function appendList(lines: string[], values: string[]): void {
  if (values.length === 0) {
    lines.push('- 暂无');
    return;
  }
  lines.push(...values.map((value) => `- ${value}`));
}

function formatJsonObject(value: string | null | undefined): string {
  if (!value) {
    return '暂无';
  }
  try {
    const parsed = JSON.parse(value) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return displayValue(value);
    }
    const entries = Object.entries(parsed as Record<string, unknown>)
      .filter(([, item]) => item !== null && item !== undefined && String(item).trim().length > 0)
      .map(([key, item]) => `${key}=${String(item)}`);
    return entries.join('；') || '暂无';
  } catch {
    return displayValue(value);
  }
}
