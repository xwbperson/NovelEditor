import { it, expect, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { writeJson } from '../src/main/app/jsonFile';
import { activateProjectDatabase, releaseProjectDatabase, withProjectDatabase } from '../src/main/db/connection';
import { ProjectService } from '../src/main/services/ProjectService';
import { ChapterService } from '../src/main/services/ChapterService';
import { RecoveryService } from '../src/main/services/RecoveryService';
import { ProjectImportService } from '../src/main/services/ProjectImportService';
import { SearchService } from '../src/main/services/SearchService';

const env = vi.hoisted(() => ({ profile: '' }));
vi.mock('electron', () => ({ app: { getPath: () => env.profile } }));

function manuscript(size: number, marker = '') {
  const line = '山色空蒙雨亦奇春江水'.repeat(10);
  return {
    type: 'doc',
    content: Array.from({ length: size / 100 }, (_, i) => ({
      type: 'paragraph',
      content: [{ type: 'text', text: i === 0 ? marker + line.slice(marker.length) : line }]
    }))
  };
}

it.runIf(!!process.versions.electron && process.env.NOVEL_BENCH === '1')(
  'benchmarks a temporary five-million-character book',
  () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nw-bench-'));
    try {
      env.profile = path.join(root, 'profile');
      writeJson(path.join(env.profile, 'NovelWorkshopData/settings.json'), {
        projectRoot: path.join(root, 'books'),
        autoBackupEnabled: false
      });
      const projects = new ProjectService();
      const chapters = new ChapterService(projects);
      const recovery = new RecoveryService(projects, new ProjectImportService(projects));
      const { project, volumes } = projects.create({ name: '长篇基准' });
      const projectId = project.id,
        dir = project.projectPath;
      expect(path.dirname(path.dirname(dir))).toBe(path.join(root, 'books'));
      const volume = volumes[0]!,
        chapterId = volume.chapters![0]!.id;
      const ref = { projectId, chapterId };
      const long = manuscript(50000, '稀有信物');
      chapters.updateContent({ ...ref, contentJson: long });
      withProjectDatabase(dir, (db) => {
        const insert = db.prepare(
          'INSERT INTO chapters(id,project_id,volume_id,title,content_json,content_text,word_count,sort_order,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?)'
        );
        const rows = [500, 5000].map((size) => {
          const doc = manuscript(size);
          return { json: JSON.stringify(doc), text: doc.content.map((p) => p.content[0]!.text).join('\n'), size };
        });
        const now = new Date().toISOString();
        db.transaction(() => {
          for (let i = 1; i < 1000; i++) {
            const row = rows[i <= 10 ? 0 : 1]!;
            insert.run(
              'sample-' + i,
              projectId,
              volume.id,
              '第' + (i + 1) + '章',
              row.json,
              row.text,
              row.size,
              i,
              now,
              now
            );
          }
        })();
      });
      expect(projects.open(projectId).project.totalWordCount).toBe(5000000);
      const results: Record<string, Record<string, number>> = {};
      const run = (name: string, action: (i: number) => unknown) => {
        const times: number[] = [];
        for (let i = 0; i < 23; i++) {
          const start = performance.now();
          action(i);
          if (i >= 3) times.push(performance.now() - start);
        }
        times.sort((a, b) => a - b);
        results[name] = { median: +((times[9]! + times[10]!) / 2).toFixed(3), p95: +times[18]!.toFixed(3) };
      };
      const measure = () => {
        run('connect', () => withProjectDatabase(dir, (db) => db.prepare('SELECT 1').get()));
        run('open', () => projects.open(projectId));
        run('chapter', () => chapters.get(ref));
        run('draft', (i) =>
          recovery.draft({
            ...ref,
            draftId: 'sample-draft',
            baseUpdatedAt: project.updatedAt,
            contentJson: {
              ...long,
              content: [...long.content, { type: 'paragraph', content: [{ type: 'text', text: String(i) }] }]
            }
          })
        );
        run('search', () =>
          new SearchService(projects).page({ projectId, scope: 'chapter', query: '稀有信物', page: 1 })
        );
      };
      const started = performance.now();
      if (process.env.NOVEL_DB_MODE !== 'transient') {
        activateProjectDatabase(dir);
        console.log('first activation ms', performance.now() - started);
        releaseProjectDatabase();
        const reopened = performance.now();
        activateProjectDatabase(dir);
        console.log('reopen connection ms', performance.now() - reopened);
      }
      measure();
      console.log(JSON.stringify(results));
      expect(
        withProjectDatabase(dir, (db) =>
          db.prepare('SELECT count(*) FROM chapter_drafts WHERE chapter_id=?').pluck().get(chapterId)
        )
      ).toBe(1);
      expect(
        new SearchService(projects).page({ projectId, scope: 'chapter', query: '稀有信物', page: 1 }).total
      ).toBe(1);
    } finally {
      releaseProjectDatabase();
      fs.rmSync(root, { recursive: true, force: true, maxRetries: 3 });
    }
  },
  120000
);
