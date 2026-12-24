import { DraftSnapshot } from './draftSnapshot';
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID, createHash } from 'node:crypto';
import Database from 'better-sqlite3';
import { Open } from 'unzipper';
import type { CheckResult, RecoveryApi, RecoveryItem, RecoveryRef } from '../../shared/types/recovery';
import { readAppSettings, getProjectDbPath } from '../app/paths';
import { withProjectDatabase } from '../db/connection';
import { PROJECT_SCHEMA_VERSION } from '../db/migrate';
import { findProjectIndex, readProjectIndex } from '../db/projectIndex';
import { extractPlainText } from '../../shared/utils/tiptap';
import { ProjectService } from './ProjectService';
import { ProjectImportService } from './ProjectImportService';
import { checkpoint, checkedContent } from './chapterHistory';
import { restoreDeleted } from './bookRecycle';
import { PROJECT_EXPORT_FORMAT } from './projectArchiveFormat';

type Draft = Parameters<RecoveryApi['draft']>[0];
type Snapshot = {
  chapter_id: string;
  content_json: string;
  base_updated_at: string | null;
  title: string;
  current_json: string;
  updated_at: string;
  volume_id: string;
  word_count: number;
};

function revision(row: Snapshot) {
  return createHash('sha256')
    .update(JSON.stringify([row.updated_at, row.current_json, row.content_json]))
    .digest('hex');
}

function source(db: Database.Database, ref: RecoveryRef): Snapshot {
  if (ref.kind !== 'draft' && ref.kind !== 'version') throw new Error('请选择章节版本或草稿');
  const draft = ref.kind === 'draft';
  const row = db
    .prepare(
      `SELECT s.chapter_id, s.content_json, ${draft ? 's.base_updated_at' : 'NULL'} AS base_updated_at,
      c.content_json AS current_json,c.updated_at,c.word_count,c.volume_id,c.title
    FROM ${draft ? 'chapter_drafts' : 'chapter_versions'} s JOIN chapters c ON s.chapter_id=c.id
    WHERE s.id=? AND c.project_id=?`
    )
    .get(ref.id, ref.projectId) as Snapshot | undefined;
  if (!row) throw new Error('内容已变化，请刷新后重试');
  return row;
}

function listFiles(projectId: string, dir: string, kind: 'upgrade' | 'backup' | 'manual') {
  const settings = readAppSettings();
  const folder =
    kind === 'manual'
      ? settings.backupExportRoot
      : kind === 'upgrade'
        ? path.join(dir, '升级恢复点')
        : path.join(settings.autoBackupRoot, projectId);
  if (!fs.existsSync(folder) || fs.lstatSync(folder).isSymbolicLink()) return [];
  const pattern =
    kind === 'manual'
      ? /-\d{8}-\d{6}(?:-\d+)?\.zip$/i
      : kind === 'upgrade'
        ? /^升级前-v\d+-[\w-]+\.db$/
        : /^自动备份-(关闭前|每日首次保存|定时)-.+\.zip$/i;
  return fs
    .readdirSync(folder, { withFileTypes: true })
    .filter((file) => file.isFile() && pattern.test(file.name))
    .map((file) => {
      const absolute = path.join(folder, file.name);
      const stats = fs.statSync(absolute);
      const item: RecoveryItem = {
        kind,
        id: file.name,
        title: file.name,
        createdAt: stats.mtime.toISOString(),
        bytes: stats.size,
        reason: kind === 'manual' ? '手动备份' : kind === 'upgrade' ? '升级前数据库' : '自动备份'
      };
      return { item, absolute };
    });
}

async function belongsTo(file: string, projectId: string): Promise<boolean> {
  const archive = await Open.file(file);
  const entry = archive.files.find((e) => e.path === 'manifest.json');
  if (!entry || entry.uncompressedSize > 4 * 1024 * 1024) return false;
  const manifest = JSON.parse((await entry.buffer()).toString('utf8'));
  return manifest.format === PROJECT_EXPORT_FORMAT && manifest.project?.id === projectId;
}

export class RecoveryService {
  private readonly drafts = new WeakMap<Database.Database, DraftSnapshot>();
  constructor(
    private readonly projects: ProjectService,
    private readonly importer: ProjectImportService
  ) {}

  draft(input: Draft): boolean {
    const { projectId, chapterId, draftId, baseUpdatedAt } = input;
    if (!draftId || !baseUpdatedAt) throw new Error('缺少草稿标识');
    return withProjectDatabase(this.projects.getProjectPathOrThrow(projectId), (db) => {
      let buffer = this.drafts.get(db);
      if (!buffer) {
        buffer = new DraftSnapshot();
        this.drafts.set(db, buffer);
      }
      return buffer.write(input, (json, words) => {
        const updated = db
          .prepare(
            `INSERT INTO chapter_drafts (id,chapter_id,content_json,word_count,created_at,base_updated_at)
        SELECT ?,id,?,?,?,? FROM chapters WHERE id=? AND project_id=?
        ON CONFLICT(id) DO UPDATE SET content_json=excluded.content_json, word_count=excluded.word_count,
        created_at=excluded.created_at,base_updated_at=excluded.base_updated_at
        WHERE chapter_drafts.chapter_id=excluded.chapter_id`
          )
          .run(draftId, json, words, new Date().toISOString(), baseUpdatedAt, chapterId, projectId);
        if (!updated.changes) throw new Error('无法匹配草稿与章节');
      });
    });
  }

  list({
    projectId,
    chapterId,
    filesOnly
  }: {
    projectId: string;
    chapterId?: string;
    filesOnly?: boolean;
  }): RecoveryItem[] {
    const dir = filesOnly
      ? findProjectIndex(projectId)?.projectPath
      : this.projects.getProjectPathOrThrow(projectId);
    if (!dir) throw new Error('作品索引不存在');
    const items: RecoveryItem[] = filesOnly
      ? []
      : withProjectDatabase(dir, (db) => {
          const items = db
            .prepare(
              `
      SELECT 'version' AS kind,v.id,v.created_at AS createdAt,v.reason,v.chapter_id AS chapterId,
        COALESCE(NULLIF(c.title,''),'未命名章节') AS title,v.word_count AS words
        FROM chapter_versions v JOIN chapters c ON c.id=v.chapter_id WHERE (@chapter IS NULL OR c.id=@chapter)
      UNION ALL
      SELECT 'draft',d.id,d.created_at,'未提交草稿',d.chapter_id,COALESCE(NULLIF(c.title,''),'未命名章节'),d.word_count
        FROM chapter_drafts d JOIN chapters c ON c.id=d.chapter_id WHERE (@chapter IS NULL OR c.id=@chapter)
      UNION ALL SELECT 'trash',id,created_at,kind,NULL,title,NULL FROM recycle_entries WHERE @chapter IS NULL
    `
            )
            .all({ chapter: chapterId ?? null }) as RecoveryItem[];
          const pinned = new Set(db.prepare('SELECT id FROM pinned_versions').pluck().all());
          for (const item of items) if (item.kind === 'version' && pinned.has(item.id)) item.pinned = true;
          return items;
        });
    if (!chapterId) {
      for (const kind of ['backup', 'upgrade'] as const) {
        try {
          items.push(...listFiles(projectId, dir, kind).map((f) => f.item));
        } catch (error) {
          console.warn('无法读取备份目录', error);
        }
      }
    }
    return items.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async files(projectId: string): Promise<RecoveryItem[]> {
    const items = this.list({ projectId, filesOnly: true });
    const dir = findProjectIndex(projectId)!.projectPath;
    for (const file of listFiles(projectId, dir, 'manual')) {
      try {
        if (await belongsTo(file.absolute, projectId)) items.push(file.item);
      } catch {
        // A user-selected export folder may also contain unrelated ZIP files.
      }
    }
    return items.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  preview(ref: RecoveryRef) {
    return withProjectDatabase(this.projects.getProjectPathOrThrow(ref.projectId), (db) => {
      const row = source(db, ref);
      return {
        text: checkedContent(JSON.parse(row.content_json)).text,
        current: extractPlainText(JSON.parse(row.current_json)),
        currentWords: row.word_count,
        revision: revision(row),
        conflict: !!row.base_updated_at && row.base_updated_at !== row.updated_at
      };
    });
  }

  async restore(
    ref: RecoveryRef & { revision?: string; asCopy?: boolean }
  ): Promise<{ chapterId?: string; copy?: import('../../shared/types/domain').ProjectSummary }> {
    const { projectId, kind, id } = ref;
    if (kind === 'backup' || kind === 'manual' || kind === 'upgrade') {
      const dir = findProjectIndex(projectId)?.projectPath;
      if (!dir) throw new Error('作品索引不存在');
      const file = listFiles(projectId, dir, kind).find((f) => f.item.id === id)?.absolute;
      if (!file) throw new Error('找不到所选备份，请刷新后重试');
      if (kind !== 'upgrade' && !(await belongsTo(file, projectId))) {
        throw new Error('项目包与当前作品不符');
      }
      if (kind === 'upgrade') {
        const snapshot = new Database(file, { readonly: true, fileMustExist: true });
        try {
          if (
            snapshot.pragma('quick_check', { simple: true }) !== 'ok' ||
            !snapshot.prepare('SELECT 1 FROM projects WHERE id=?').get(projectId)
          ) {
            throw new Error('恢复点损坏或不属于当前作品');
          }
        } finally {
          snapshot.close();
        }
      }
      const copy =
        kind !== 'upgrade'
          ? await this.importer.importProject(file)
          : await this.importer.restoreSnapshot(file, dir);
      return { copy };
    }
    return withProjectDatabase(this.projects.getProjectPathOrThrow(projectId), (db) =>
      db.transaction(() => {
        let chapterId: string | undefined;
        const now = new Date().toISOString();
        if (kind === 'trash') {
          restoreDeleted(db, projectId, id);
        } else {
          const row = source(db, ref);
          if (revision(row) !== ref.revision) throw new Error('预览后内容已有变化，请重新预览');
          const content = checkedContent(JSON.parse(row.content_json));
          chapterId = row.chapter_id;
          if (ref.asCopy) {
            chapterId = randomUUID();
            db.prepare(
              `INSERT INTO chapters(id,project_id,volume_id,title,content_json,content_text,word_count,
            sort_order,created_at,updated_at,last_saved_at) VALUES(?,?,?,?,?,?,?,
            (SELECT COALESCE(MAX(sort_order),-1)+1 FROM chapters WHERE volume_id=?),?,?,?)`
            ).run(
              chapterId,
              projectId,
              row.volume_id,
              (row.title || '未命名章节') + '（恢复副本）',
              content.json,
              content.text,
              content.words,
              row.volume_id,
              now,
              now,
              now
            );
          } else {
            checkpoint(db, chapterId, '恢复前', content.json);
            db.prepare(
              'UPDATE chapters SET content_json=?,content_text=?,word_count=?,last_saved_at=?,updated_at=? WHERE id=?'
            ).run(content.json, content.text, content.words, now, now, chapterId);
          }
          if (kind === 'draft') db.prepare('DELETE FROM chapter_drafts WHERE id=?').run(id);
        }
        this.projects.touchProject(db, projectId, now);
        return { chapterId };
      })()
    );
  }

  discard(ref: RecoveryRef): boolean {
    if (ref.kind !== 'draft' && ref.kind !== 'trash') throw new Error('仅可清理草稿或回收记录');
    const table = ref.kind === 'draft' ? 'chapter_drafts' : 'recycle_entries';
    return withProjectDatabase(this.projects.getProjectPathOrThrow(ref.projectId), (db) => {
      if (
        ref.kind === 'trash' &&
        db
          .prepare('SELECT 1 FROM recycle_entries WHERE id=? AND instr(payload,\'"pinned_versions"\')>0')
          .get(ref.id)
      )
        throw new Error('回收项包含固定版本，请先恢复后取消固定');
      if (!db.prepare('DELETE FROM ' + table + ' WHERE id=?').run(ref.id).changes) throw new Error('记录已不存在');
      return true;
    });
  }

  check(projectId: string): CheckResult[] {
    const record = readProjectIndex().find((r) => r.id === projectId);
    if (!record) throw new Error('无法找到项目索引');
    const file = getProjectDbPath(record.projectPath);
    const results: CheckResult[] = [];
    const add = (label: string, ok: boolean, detail: string) => results.push({ label, ok, detail });
    add('项目索引与目录', fs.existsSync(file), file);
    if (!fs.existsSync(file)) return results;
    let db: Database.Database | undefined;
    try {
      db = new Database(file, { readonly: true, fileMustExist: true });
      const integrity = db.pragma('integrity_check', { simple: true });
      add('数据库完整性', integrity === 'ok', String(integrity));
      const version = db.prepare('SELECT MAX(version) FROM schema_migrations').pluck().get();
      add(
        '作品与版本',
        !!db.prepare('SELECT 1 FROM projects WHERE id=?').get(projectId) && version === PROJECT_SCHEMA_VERSION,
        '数据库 v' + version
      );
      const broken = db.pragma('foreign_key_check') as { table: string }[];
      add(
        '外键与章节关联',
        !broken.length,
        broken.length ? broken.map((r) => r.table).join('、') : '未发现失效外键'
      );
      const badRefs = db
        .prepare(
          `SELECT
        (SELECT COUNT(*) FROM characters WHERE first_appearance_chapter_id NOT IN (SELECT id FROM chapters)
          OR exit_chapter_id NOT IN (SELECT id FROM chapters)) +
        (SELECT COUNT(*) FROM timeline_events WHERE anchor_event_id NOT IN (SELECT id FROM timeline_events)
          OR return_event_id NOT IN (SELECT id FROM timeline_events))`
        )
        .pluck()
        .get();
      add('人物与事件引用', !badRefs, badRefs + ' 处失效引用');
      const damaged = db
        .prepare(
          `SELECT count(*) FROM chapters WHERE CASE WHEN json_valid(content_json)
        THEN json_extract(content_json,'$.type') IS NOT 'doc' ELSE 1 END`
        )
        .pluck()
        .get();
      add('正文章节格式', !damaged, damaged + ' 章文档格式异常');
      const media = db
        .prepare('SELECT cover_image FROM projects UNION ALL SELECT avatar_path FROM characters')
        .pluck()
        .all() as string[];
      const missing = media.filter(
        (item) => item && !item.startsWith('data:') && !fs.existsSync(path.resolve(record.projectPath, item))
      );
      add('封面与头像', !missing.length, missing.length + ' 个文件找不到');
      const known = new Set(
        media
          .filter((item) => item && !item.startsWith('data:'))
          .map((item) => path.resolve(record.projectPath, item).toLowerCase())
      );
      let unreferenced = 0;
      for (const folder of ['avatars', 'covers']) {
        const base = path.join(record.projectPath, 'media', folder);
        if (!fs.existsSync(base) || fs.lstatSync(base).isSymbolicLink()) continue;
        for (const item of fs.readdirSync(base, { withFileTypes: true })) {
          if (item.isFile() && !known.has(path.join(base, item.name).toLowerCase())) unreferenced++;
        }
      }
      add('媒体引用', !unreferenced, unreferenced + ' 个封面或头像文件未被当前资料引用，未更改文件');
      const settings = readAppSettings();
      const count = listFiles(projectId, record.projectPath, 'backup').length;
      add(
        '自动备份',
        settings.autoBackupEnabled && count > 0,
        (settings.autoBackupEnabled ? '已启用' : '未开启') + '，当前目录有 ' + count + ' 份自动备份'
      );
    } catch (error) {
      add('检查中断', false, String(error) + '。可从备份与恢复中打开独立副本。');
    } finally {
      db?.close();
    }
    return results;
  }
}
