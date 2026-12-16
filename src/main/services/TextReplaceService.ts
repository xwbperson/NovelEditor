import {randomUUID} from 'node:crypto';
import { checkpoint } from './chapterHistory';
import type BetterSqlite3 from 'better-sqlite3';
import type {
  ApplyBookTextReplaceInput,
  PreviewBookTextReplaceInput
} from '../../shared/types/api';
import type {
  TextReplaceChapterPreview,
  TextReplacePreview,
  TextReplaceResult
} from '../../shared/types/domain';
import {
  countTiptapTextMatches,
  countWritingCharacters,
  createTextMatchSnippets,
  extractPlainText,
  replaceTiptapText
} from '../../shared/utils/tiptap';
import { assertNonEmptyString } from '../../shared/validators/inputs';
import { withProjectDatabase } from '../db/connection';
import { DomainError } from './errors';
import { ProjectService } from './ProjectService';
import { CHAPTER_SUMMARY_COLUMNS, mapChapter } from './rowMappers';
import { recordActivity, recordWritingDailyStats } from './WritingStatsService';

type ReplaceChapterRow = {
  id: string;
  project_id: string;
  volume_id: string;
  title: string;
  content_json: string;
  content_text: string;
  word_count: number;
  sort_order: number;
  created_at: string;
  updated_at: string;
  last_saved_at?: string | null;
  volume_title: string;
  volume_sort_order: number;
};

export class TextReplaceService {
  constructor(private readonly projectService: ProjectService) {}

  preview(input: PreviewBookTextReplaceInput): TextReplacePreview {
    const projectId = assertNonEmptyString(input.projectId, 'Project id');
    const query = assertNonEmptyString(input.query, 'Search query');
    const replacement = typeof input.replacement === 'string' ? input.replacement : '';
    const caseSensitive = input.caseSensitive === true;
    const projectPath = this.projectService.getProjectPathOrThrow(projectId);

    return withProjectDatabase(projectPath, (db) => {
      const chapters = readReplaceChapters(db, projectId)
        .map((chapter) => createChapterPreview(chapter, query, caseSensitive))
        .filter((chapter): chapter is TextReplaceChapterPreview => Boolean(chapter));
      return {
        query,
        replacement,
        caseSensitive,
        totalMatches: chapters.reduce((total, chapter) => total + chapter.matchCount, 0),
        chapters
      };
    });
  }

  apply(input: ApplyBookTextReplaceInput): TextReplaceResult {
    const projectId = assertNonEmptyString(input.projectId, 'Project id');
    const query = assertNonEmptyString(input.query, 'Search query');
    const replacement = typeof input.replacement === 'string' ? input.replacement : '';
    const caseSensitive = input.caseSensitive === true;
    const expectedChapters = Array.isArray(input.chapters) ? input.chapters : [];
    if (expectedChapters.length === 0) {
      throw new DomainError('TEXT_REPLACE_EMPTY', '没有可替换的章节');
    }
    const expectedByChapterId = new Map(
      expectedChapters.map((chapter) => [
        assertNonEmptyString(chapter.chapterId, 'Chapter id'),
        chapter
      ])
    );
    if (expectedByChapterId.size !== expectedChapters.length) {
      throw new DomainError('TEXT_REPLACE_INVALID_PREVIEW', '替换预览包含重复章节，请重新预览');
    }
    const selected = new Set(input.selectedChapterIds ?? expectedByChapterId.keys());
    if (!selected.size || [...selected].some(id => !expectedByChapterId.has(id))) {
      throw new DomainError('TEXT_REPLACE_INVALID_SELECTION', '请选择预览中的章节');
    }
    const projectPath = this.projectService.getProjectPathOrThrow(projectId);
    const now = new Date().toISOString();

    return withProjectDatabase(projectPath, (db) => {
      let replacementCount = 0;
      let wordDelta = 0;
      const updatedChapterIds: string[] = [];

      const replace = db.transaction(() => {
        const batch=randomUUID();
        const revision=db.prepare('SELECT revision FROM chapter_revisions WHERE chapter_id=?').pluck();
        const record=db.prepare('INSERT INTO replace_history VALUES (?,?,?,?,?,?,?,?,?,?,0)');
        const currentMatches = readReplaceChapters(db, projectId)
          .map((chapter) => ({
            chapter,
            matchCount: countTiptapTextMatches(
              parseContentJson(chapter.content_json),
              query,
              caseSensitive
            )
          }))
          .filter(({ matchCount }) => matchCount > 0);

        if (currentMatches.length !== expectedByChapterId.size) {
          throw stalePreviewError();
        }

        for (const { chapter, matchCount: currentMatchCount } of currentMatches) {
          const expected = expectedByChapterId.get(chapter.id);
          if (
            !expected ||
            chapter.updated_at !== expected.updatedAt ||
            currentMatchCount !== Number(expected.matchCount)
          ) {
            throw stalePreviewError(chapter.title);
          }

          if (!selected.has(chapter.id)) continue;
          const result = replaceTiptapText(
            parseContentJson(chapter.content_json),
            query,
            replacement,
            caseSensitive
          );
          if (result.replacementCount === 0) {
            continue;
          }
          const before=revision.get(chapter.id)??0;
          checkpoint(db, chapter.id, '全书替换前', JSON.stringify(result.content));
          const contentText = extractPlainText(result.content);
          const wordCount = countWritingCharacters(contentText);
          db.prepare(
            `UPDATE chapters
             SET content_json = ?, content_text = ?, word_count = ?,
                 updated_at = ?, last_saved_at = ?
             WHERE project_id = ? AND id = ?`
          ).run(
            JSON.stringify(result.content),
            contentText,
            wordCount,
            now,
            now,
            projectId,
            chapter.id
          );
          record.run(batch,chapter.id,chapter.title,now,query,replacement,before,revision.get(chapter.id)??0,chapter.content_json,JSON.stringify(result.content));
          replacementCount += result.replacementCount;
          wordDelta += wordCount - Number(chapter.word_count ?? 0);
          updatedChapterIds.push(chapter.id);
        }

        if (updatedChapterIds.length === 0) {
          throw new DomainError('TEXT_REPLACE_EMPTY', '没有找到可替换的正文');
        }
        recordActivity(db,now,{added:replacementCount*countWritingCharacters(replacement),removed:replacementCount*countWritingCharacters(query),pasted:0,replaced:replacementCount,ms:0});
        recordWritingDailyStats(db, projectId, wordDelta, now);
        this.projectService.touchProject(db, projectId, now);
      });
      replace();

      const chapters = db.prepare(
        `SELECT c.${CHAPTER_SUMMARY_COLUMNS.split(', ').join(', c.')}
         FROM chapters c JOIN volumes v ON v.id = c.volume_id AND v.project_id = c.project_id
         WHERE c.project_id = ? ORDER BY v.sort_order, c.sort_order, c.created_at`
      ).all(projectId).map((row) =>
        mapChapter(row as Parameters<typeof mapChapter>[0])
      );
      const totalWordCount = (
        db.prepare('SELECT COALESCE(SUM(word_count), 0) AS total FROM chapters WHERE project_id = ?')
          .get(projectId) as { total: number }
      ).total;
      return {
        replacementCount,
        updatedChapterIds,
        chapters,
        totalWordCount: Number(totalWordCount ?? 0),
        updatedAt: now
      };
    });
  }
}

function readReplaceChapters(db: BetterSqlite3.Database, projectId: string): ReplaceChapterRow[] {
  return db
    .prepare(
      `SELECT c.*, v.title AS volume_title, v.sort_order AS volume_sort_order
       FROM chapters c
       INNER JOIN volumes v ON v.id = c.volume_id AND v.project_id = c.project_id
       WHERE c.project_id = ?
       ORDER BY v.sort_order ASC, c.sort_order ASC, c.created_at ASC`
    )
    .all(projectId) as ReplaceChapterRow[];
}

function createChapterPreview(
  chapter: ReplaceChapterRow,
  query: string,
  caseSensitive: boolean
): TextReplaceChapterPreview | undefined {
  const content = parseContentJson(chapter.content_json);
  const matchCount = countTiptapTextMatches(content, query, caseSensitive);
  if (matchCount === 0) {
    return undefined;
  }
  return {
    chapterId: chapter.id,
    volumeId: chapter.volume_id,
    volumeTitle: chapter.volume_title,
    chapterTitle: chapter.title,
    matchCount,
    snippets: createTextMatchSnippets(extractPlainText(content), query, caseSensitive),
    updatedAt: chapter.updated_at
  };
}

function parseContentJson(value: string): unknown {
  try {
    return JSON.parse(value) as unknown;
  } catch {
    return {};
  }
}

function stalePreviewError(chapterTitle?: string): DomainError {
  const subject = chapterTitle ? `《${chapterTitle || '未命名章节'}》` : '全书正文';
  return new DomainError(
    'TEXT_REPLACE_PREVIEW_STALE',
    `${subject}在预览后发生变化，请重新预览`
  );
}
