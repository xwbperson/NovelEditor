import path from 'node:path';
import fs from 'node:fs';
import { createHash } from 'node:crypto';
import Database from 'better-sqlite3';
import type { WorkspaceReport } from '../../shared/types/protection';
import type { AppSettings } from '../../shared/types/domain';
import { readJson, writeJson } from '../app/jsonFile';
import { MANAGED_DIRS, inside, validProjectId } from '../app/workspace';
import { checkWorkspaceDatabase } from '../db/checkWorkspace';
import { DomainError } from './errors';

const format = 'novel-workshop-snapshot/1',
  manifest = '工作区清单.json',
  folder = '工作区副本';
type Inventory = Record<string, { hash: string; bytes: number }>;
function regular(file: string) {
  const stat = fs.lstatSync(file);
  if (stat.isSymbolicLink() || !(stat.isDirectory() || stat.isFile()))
    throw new DomainError('PATH_INVALID', '不支持链接或特殊文件：' + file);
  return stat;
}
function digest(file: string) {
  const hash = createHash('sha256'),
    buf = Buffer.allocUnsafe(256 * 1024);
  const fd = fs.openSync(file, 'r');
  try {
    for (;;) {
      const n = fs.readSync(fd, buf);
      if (!n) break;
      hash.update(buf.subarray(0, n));
    }
  } finally {
    fs.closeSync(fd);
  }
  return hash.digest('hex');
}
function inspectDb<T>(file: string, inspect: (db: Database.Database) => T) {
  const db = new Database(file, { readonly: true, fileMustExist: true });
  try {
    if (db.pragma('quick_check', { simple: true }) !== 'ok' || db.prepare('PRAGMA foreign_key_check').get())
      throw new Error('数据库或关联检查失败：' + path.basename(file));
    return inspect(db);
  } finally {
    db.close();
  }
}
// Only traverse the actual tree. Never interpret a path from a manifest as a destination.
function inventory(source: string, destination?: string, snapshot = false) {
  const all: Inventory = {};
  function walk(rel: string) {
    const file = path.join(source, rel),
      out = destination && path.join(destination, rel),
      stat = regular(file);
    if (stat.isDirectory()) {
      if (out) fs.mkdirSync(out);
      for (const name of fs.readdirSync(file).sort()) walk(path.join(rel, name));
      return;
    }
    const database = /^(?:作品[\\/][^\\/]+[\\/]project|应用数据[\\/]ideas)\.db$/i;
    if (database.test(rel.replace(/-(?:wal|shm|journal)$/, '')) && /-(?:wal|shm|journal)$/.test(rel)) {
      if (snapshot) return;
      if (!stat.size || rel.endsWith('-shm')) return;
      throw new Error('备份中存在未合并的数据库日志，请重新备份');
    }
    if (out) {
      if (snapshot && database.test(rel)) inspectDb(file, (db) => db.prepare('VACUUM INTO ?').run(out));
      else fs.copyFileSync(file, out, fs.constants.COPYFILE_EXCL);
    }
    const target = out || file;
    all[rel] = { bytes: fs.statSync(target).size, hash: digest(target) };
  }
  for (const dir of MANAGED_DIRS) {
    if (!regular(path.join(source, dir)).isDirectory()) throw new Error('缺少工作区目录 ' + dir);
    walk(dir);
  }
  return all;
}
function describe(root: string, all: Inventory, external: string[]): WorkspaceReport {
  const data = path.join(root, '应用数据'),
    index = readJson(path.join(data, 'projects.json')) as { id: string; projectPath: string }[];
  if (
    !Array.isArray(index) ||
    (readJson(path.join(data, 'settings.json')) as { format: string }).format !== 'novel-workshop/1'
  )
    throw new Error('工作区元数据不完整');
  const seen = new Set<string>();
  const books = index.map((entry) => {
    if (!validProjectId(entry.id) || entry.projectPath !== entry.id || seen.has(entry.id))
      throw new Error('索引标识无效或重复');
    seen.add(entry.id);
    const file = path.join(root, '作品', entry.id, 'project.db');
    checkWorkspaceDatabase(file, entry.id);
    return inspectDb(file, (db) => {
      const name = String(db.prepare('SELECT name FROM projects').pluck().get());
      const row = db.prepare('SELECT count(*) chapters,coalesce(sum(word_count),0) words FROM chapters').get() as {
        chapters: number;
        words: number;
      };
      if (
        db
          .prepare(
            "SELECT 1 FROM chapters WHERE CASE WHEN json_valid(content_json) THEN json_extract(content_json,'$.type') IS NOT 'doc' ELSE 1 END OR project_id<>? LIMIT 1"
          )
          .get(entry.id)
      )
        throw new Error(name + ' 的正文或作品引用异常');
      const dir = path.dirname(file);
      const media = db
        .prepare('SELECT cover_image FROM projects UNION ALL SELECT avatar_path FROM characters')
        .pluck()
        .all();
      for (const item of media) {
        if (typeof item !== 'string' || !item || item.startsWith('data:')) continue;
        const absolute = path.resolve(dir, item);
        if (!inside(dir, absolute) || !Object.hasOwn(all, path.relative(root, absolute)))
          throw new Error(name + ' 的封面或头像不在备份中，请检查媒体引用：' + item);
      }
      return { name, ...row };
    });
  });
  for (const rel of Object.keys(all)) {
    const parts = rel.split(path.sep);
    if (parts.length === 3 && parts[0] === '作品' && parts[2] === 'project.db' && !seen.has(parts[1]!))
      throw new Error('发现未登记的作品，请先核对作品索引');
  }
  const ideas = path.join(data, 'ideas.db');
  const inbox = fs.existsSync(ideas)
    ? inspectDb(ideas, (db) => Number(db.prepare('SELECT count(*) FROM ideas').pluck().get()))
    : 0;
  const preferences = fs.existsSync(path.join(data, 'preferences.json'));
  if (preferences) readJson(path.join(data, 'preferences.json'));
  return {
    root,
    books,
    external,
    inbox,
    preferences,
    media: Object.keys(all).filter((k) => k.split(path.sep)[2] === 'media').length,
    files: Object.keys(all).length,
    bytes: Object.values(all).reduce((n, i) => n + i.bytes, 0)
  };
}
function emptyTarget(target: string, others: string[]) {
  if (!regular(target).isDirectory() || fs.readdirSync(target).length)
    throw new Error('请选择空目录，已有文件不会被覆盖');
  const real = fs.realpathSync(target);
  for (const other of others) {
    const root = fs.realpathSync(other);
    if (inside(root, real) || inside(real, root))
      throw new DomainError('PATH_INVALID', '目标目录与原工作区或备份目录不能互相包含');
  }
}
export function backupWorkspace(settings: AppSettings, target: string) {
  emptyTarget(target, [settings.workspaceRoot]);
  const stage = fs.mkdtempSync(path.join(target, '.snapshot-'));
  const out = path.join(stage, folder);
  try {
    fs.mkdirSync(out);
    const files = inventory(settings.workspaceRoot, out, true);
    const external = [settings.autoBackupRoot, settings.backupExportRoot].filter(
      (r) => !MANAGED_DIRS.some((dir) => inside(path.join(settings.workspaceRoot, dir), r))
    );
    const report = describe(out, files, external);
    writeJson(path.join(stage, manifest), { format, files, report: { ...report, root: settings.workspaceRoot } });
    if (fs.existsSync(path.join(target, folder)) || fs.existsSync(path.join(target, manifest)))
      throw new Error('目标已变化');
    fs.renameSync(out, path.join(target, folder));
    fs.renameSync(path.join(stage, manifest), path.join(target, manifest));
    return { ...report, root: target };
  } finally {
    fs.rmSync(stage, { recursive: true, force: true });
  }
}
export function inspectArchive(source: string, active: string, target?: string) {
  regular(source);
  regular(path.join(source, manifest));
  const meta = readJson(path.join(source, manifest)) as {
    format: string;
    files: Inventory;
    report: WorkspaceReport & { library?: boolean };
  };
  if (
    meta.format !== format ||
    !Array.isArray(meta.report?.external) ||
    !meta.report.external.every((s) => typeof s === 'string')
  )
    throw new Error('无法识别工作区清单');
  const data = path.join(source, folder);
  regular(data);
  if (target) emptyTarget(target, [active, source]);
  const stage = target ? fs.mkdtempSync(path.join(target, '.restore-')) : undefined;
  const published: string[] = [];
  try {
    const files = inventory(data, stage);
    if (JSON.stringify(files) !== JSON.stringify(meta.files))
      throw new Error('文件摘要不符，备份可能有缺失或更改');
    const report = describe(stage || data, files, meta.report.external);

    // Older v1 manifests included a presence flag. The archived file itself is still hash-checked.
    const { library, ...expected } = meta.report;
    const hasLegacyFile = Object.hasOwn(files, path.join('应用数据', 'global-tools.db'));
    if ((library !== undefined && library !== hasLegacyFile) ||
        JSON.stringify({ ...report, root: expected.root }) !== JSON.stringify(expected))
      throw new Error('工作区内容与清单不符');
    if (stage && target) {
      const config = path.join(stage, '应用数据', 'settings.json');
      const original = readJson(config) as Record<string, unknown>;
      delete original.autoBackupRoot;
      delete original.backupExportRoot;
      writeJson(config, original);
      for (const dir of MANAGED_DIRS) {
        const final = path.join(target, dir);
        if (fs.existsSync(final)) throw new Error('目标目录已变化，已停止恢复');
        fs.renameSync(path.join(stage, dir), final);
        published.push(dir);
      }
    }
    return { ...report, root: target || source };
  } catch (e) {
    if (stage && target)
      for (const dir of published.reverse()) fs.renameSync(path.join(target, dir), path.join(stage, dir));
    throw e;
  } finally {
    if (stage) fs.rmSync(stage, { recursive: true, force: true });
  }
}
