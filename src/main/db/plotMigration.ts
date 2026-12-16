import type Database from 'better-sqlite3';
import type { Kind } from '../../shared/types/plot';

export const PLOT_VERSION = 19;
const tables: Record<Kind, string> = {
  line: 'plot_lines',
  chapter: 'chapters',
  timeline: 'timeline_events',
  character: 'characters',
  idea: 'ideas',
  outline: 'outline_nodes',
  foreshadowing: 'foreshadowings'
};
// Only the pairs below create new tables. Existing chapter and character joins keep their original owners.
export const pairs: [Kind, Kind, string][] = [
  ['line', 'timeline', 'plot_events'],
  ['line', 'foreshadowing', 'plot_clues'],
  ['line', 'character', 'plot_people'],
  ['line', 'outline', 'plot_outlines'],
  ['timeline', 'timeline', 'event_dependencies'],
  ['timeline', 'foreshadowing', 'event_clues'],
  ['outline', 'timeline', 'outline_events'],
  ['foreshadowing', 'foreshadowing', 'related_clues'],
  ['character', 'chapter', 'chapter_mentions']
];

export function applyPlotMigration(db: Database.Database) {
  db.transaction(() => {
    db.exec(`
      CREATE TABLE IF NOT EXISTS plot_lines (
        id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
        title TEXT NOT NULL, category TEXT NOT NULL, goal TEXT NOT NULL, opening TEXT NOT NULL,
        development TEXT NOT NULL, turn TEXT NOT NULL, climax TEXT NOT NULL, ending TEXT NOT NULL,
        archived INTEGER NOT NULL, revision INTEGER NOT NULL, updated_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS plot_beats (
        line_id TEXT NOT NULL REFERENCES plot_lines(id) ON DELETE CASCADE,
        chapter_id TEXT NOT NULL REFERENCES chapters(id) ON DELETE CASCADE,
        plan TEXT NOT NULL, actual TEXT NOT NULL, done INTEGER NOT NULL, revision INTEGER NOT NULL,
        PRIMARY KEY (line_id,chapter_id)
      );
      CREATE INDEX IF NOT EXISTS idx_plot_chapter ON plot_beats(chapter_id);
      CREATE TABLE IF NOT EXISTS event_details (
        id TEXT PRIMARY KEY REFERENCES timeline_events(id) ON DELETE CASCADE,
        cause TEXT, place TEXT, process TEXT, outcome TEXT, impact TEXT, stage TEXT
      );
      CREATE TABLE IF NOT EXISTS outline_levels (
        id TEXT PRIMARY KEY REFERENCES outline_nodes(id) ON DELETE CASCADE, level TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS planned_planting (
        clue TEXT PRIMARY KEY REFERENCES foreshadowings(id) ON DELETE CASCADE,
        chapter TEXT NOT NULL REFERENCES chapters(id) ON DELETE CASCADE
      );
      CREATE TABLE IF NOT EXISTS occurrence_anchors (
        id TEXT PRIMARY KEY REFERENCES foreshadowing_occurrences(id) ON DELETE CASCADE, anchor TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS idea_targets (
        idea_id TEXT NOT NULL REFERENCES ideas(id) ON DELETE CASCADE, kind TEXT NOT NULL,
        target TEXT NOT NULL, snapshot TEXT NOT NULL, anchor TEXT, PRIMARY KEY(idea_id,kind,target)
      );
    `);
    for (const [from, to, table] of pairs) {
      db.exec(`CREATE TABLE IF NOT EXISTS ${table} (
        source TEXT NOT NULL REFERENCES ${tables[from]}(id) ON DELETE CASCADE,
        target TEXT NOT NULL REFERENCES ${tables[to]}(id) ON DELETE CASCADE,
        PRIMARY KEY(source,target)
      );
      CREATE INDEX IF NOT EXISTS idx_${table}_target ON ${table}(target)`);
    }
    db.prepare('INSERT INTO schema_migrations VALUES (?,?,?)').run(
      PLOT_VERSION,
      '019_plot',
      new Date().toISOString()
    );
  })();
}
