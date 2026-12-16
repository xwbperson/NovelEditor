import type { Activity } from '../../shared/types/studio';
import type BetterSqlite3 from 'better-sqlite3';
import type { WritingDailyStats } from '../../shared/types/domain';
import { assertNonEmptyString } from '../../shared/validators/inputs';
import { withProjectDatabase } from '../db/connection';
import { ProjectService } from './ProjectService';

type WritingDailyStatsRow = {
  project_id: string;
  date_key: string;
  word_delta: number;
  save_count: number;
  updated_at?: string | null;
};

export class WritingStatsService {
  constructor(private readonly projectService: ProjectService) {}

  today(projectIdInput: string): WritingDailyStats {
    const projectId = assertNonEmptyString(projectIdInput, 'Project id');
    const projectPath = this.projectService.getProjectPathOrThrow(projectId);
    const dateKey = localDateKey();

    return withProjectDatabase(projectPath, (db) => getWritingDailyStats(db, projectId, dateKey));
  }
}

export function recordWritingDailyStats(
  db: BetterSqlite3.Database,
  projectId: string,
  wordDelta: number,
  now = new Date().toISOString()
): WritingDailyStats {
  const dateKey = localDateKey(new Date(now));
  db.prepare(
    `INSERT INTO writing_daily_stats (project_id, date_key, word_delta, save_count, created_at, updated_at)
     VALUES (?, ?, ?, 1, ?, ?)
     ON CONFLICT(project_id, date_key)
     DO UPDATE SET
       word_delta = word_delta + excluded.word_delta,
       save_count = save_count + 1,
       updated_at = excluded.updated_at`
  ).run(projectId, dateKey, wordDelta, now, now);

  return getWritingDailyStats(db, projectId, dateKey);
}

export function getWritingDailyStats(
  db: BetterSqlite3.Database,
  projectId: string,
  dateKey = localDateKey()
): WritingDailyStats {
  const row = db
    .prepare(
      `SELECT project_id, date_key, word_delta, save_count, updated_at
       FROM writing_daily_stats
       WHERE project_id = ? AND date_key = ?`
    )
    .get(projectId, dateKey) as WritingDailyStatsRow | undefined;

  if (!row) {
    return {
      projectId,
      dateKey,
      wordDelta: 0,
      saveCount: 0,
      updatedAt: null
    };
  }

  return {
    projectId: row.project_id,
    dateKey: row.date_key,
    wordDelta: Number(row.word_delta ?? 0),
    saveCount: Number(row.save_count ?? 0),
    updatedAt: row.updated_at ?? null
  };
}

export function localDateKey(date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function recordActivity(db:BetterSqlite3.Database,now:string,a:Activity){
  if(![a.added,a.removed,a.pasted,a.replaced,a.ms].every(n=>Number.isSafeInteger(n)&&n>=0))throw new Error('写作统计格式无效');
  db.prepare(`INSERT INTO writing_activity VALUES (?,?,?,?,?,?) ON CONFLICT(date_key) DO UPDATE SET
    added=added+excluded.added,removed=removed+excluded.removed,pasted=pasted+excluded.pasted,
    replaced=replaced+excluded.replaced,ms=ms+excluded.ms`).run(localDateKey(new Date(now)),a.added,a.removed,a.pasted,a.replaced,a.ms);
}
