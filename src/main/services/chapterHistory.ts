import type Database from 'better-sqlite3';
import { randomUUID } from 'node:crypto';
import { extractPlainText, countWritingCharacters } from '../../shared/utils/tiptap';

export function checkedContent(value: unknown) {
  if (!value || typeof value !== 'object' || !('type' in value) || value.type !== 'doc' ||
      !('content' in value) || !Array.isArray(value.content)) {
    throw new Error('正文格式异常，已阻止写入。请检查内容后重试。');
  }
  const text = extractPlainText(value);
  return { json: JSON.stringify(value), text, words: countWritingCharacters(text) };
}

// Call inside the same transaction as the edit. Never save a second copy of an identical revision.
type PreviousChapter = { content_json: string; word_count: number };
export function checkpoint(
  db: Database.Database, chapterId: string, reason: string, nextJson: string, existing?: PreviousChapter
): void {
  const row = existing ?? (db.prepare('SELECT content_json, word_count FROM chapters WHERE id = ?')
    .get(chapterId) as PreviousChapter | undefined);
  if (!row || row.content_json === nextJson) return;
  const last = db.prepare(`SELECT content_json FROM chapter_versions WHERE chapter_id = ?
    ORDER BY created_at DESC, rowid DESC LIMIT 1`).pluck().get(chapterId);
  if (row.content_json === last || (!last && !row.word_count && reason === '正文修改前')) return;
  db.prepare('INSERT INTO chapter_versions VALUES (?, ?, ?, ?, ?, ?)').run(
    randomUUID(), chapterId, reason, row.content_json, row.word_count, new Date().toISOString()
  );
  db.prepare(`DELETE FROM chapter_versions WHERE rowid IN (
    SELECT rowid FROM chapter_versions WHERE chapter_id = ? AND id NOT IN (SELECT id FROM pinned_versions) ORDER BY created_at DESC, rowid DESC LIMIT -1 OFFSET 50
  )`).run(chapterId);
}
