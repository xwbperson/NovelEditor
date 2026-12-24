import {activateProjectDatabase,releaseProjectDatabase,withProjectDatabase} from '../src/main/db/connection';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { migrateProjectDb } from '../src/main/db/migrate';
import { SearchService } from '../src/main/services/SearchService';

describe.runIf(Boolean(process.versions.electron))('SearchService extended modules', () => {
  let projectPath = '';
  const projectId = 'search-project';
  let service: SearchService;

  beforeEach(() => {
    projectPath = fs.mkdtempSync(path.join(os.tmpdir(), 'search-service-'));
    const database = new Database(path.join(projectPath, 'project.db'));
    try {
      migrateProjectDb(database);
      seedSearchProject(database, projectId);
    } finally {
      database.close();
    }
    service = new SearchService({
      getProjectPathOrThrow: () => projectPath
    } as never);
  });

  afterEach(() => {
    releaseProjectDatabase();
    fs.rmSync(projectPath, { recursive: true, force: true });
  });

  it('searches book profile and worldview fields added after the original search page', () => {
    expect(service.query({ projectId, query: '群像', scope: 'profile' })).toEqual([
      expect.objectContaining({
        type: 'profile',
        title: '长夜行',
        targetId: projectId
      })
    ]);
    expect(service.query({ projectId, query: '连载中', scope: 'profile' })).toHaveLength(1);

    expect(service.query({ projectId, query: '梦主注视', scope: 'worldview' })).toEqual([
      expect.objectContaining({
        type: 'worldview',
        title: '梦境真名规则',
        targetId: 'worldview-entry-1'
      })
    ]);
  });

  it('searches redesigned character fields, attributes, milestones, relations, and linked clues', () => {
    for (const query of ['月蚀体', '断桥觉醒', '暗中保护', '神秘玉佩']) {
      expect(service.query({ projectId, query, scope: 'character' })).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            type: 'character',
            targetId: 'character-1',
            title: '沈夜'
          })
        ])
      );
    }
    expect(service.query({ projectId, query: '主角', scope: 'character' })).toHaveLength(1);
  });

  it('searches foreshadowing details and occurrence records', () => {
    expect(service.query({ projectId, query: '第七码头', scope: 'foreshadowing' })).toEqual([
      expect.objectContaining({
        type: 'foreshadowing',
        targetId: 'clue-1',
        title: '神秘玉佩'
      })
    ]);
    expect(service.query({ projectId, query: '已埋设', scope: 'foreshadowing' })).toHaveLength(1);
  });

  it('pages all occurrences across chapters and treats wildcard symbols literally', () => {
    const db = new Database(path.join(projectPath, 'project.db'));
    try {
      const insert = db.prepare(`INSERT INTO chapters
        (id,project_id,volume_id,title,content_json,content_text,sort_order,created_at,updated_at)
        VALUES (?,?,'volume-1',?,'{}',?,?,?,?)`);
      db.transaction(() => {
        for (let i=0;i<125;i++) {
          const id=String(i).padStart(3,'0');
          insert.run('more-'+id,projectId,id,'桥畔\n旧港灯塔与旧港灯塔'+(i===0?'100%_!':''),
            i+1,'2026-06-22','2026-06-22');
        }
      })();
    } finally { db.close(); }
    const input={projectId,scope:'chapter' as const,query:'旧港灯塔'};
    const last=service.page({...input,page:9});
    expect(last).toMatchObject({total:250,bodyHits:250});
    expect(last.items).toHaveLength(10);
    expect(last.items.at(-1)).toMatchObject({chapterId:'more-124',occurrence:1});
    expect(last.items[0]?.subtitle).toContain('第 2 段');
    const collect = vi.spyOn(service as unknown as { collect: () => unknown }, 'collect');
    const mid = service.page({...input,page:5});
    expect(mid.items[0]).toMatchObject({chapterId:'more-060',occurrence:0});
    expect(collect).not.toHaveBeenCalled();
    const writer = new Database(path.join(projectPath, 'project.db'));
    try {
      writer.prepare("UPDATE chapters SET content_text = '新稿' WHERE id = 'more-060'").run();
    } finally { writer.close(); }
    expect(service.page({...input,page:5})).toMatchObject({total:248,items:expect.arrayContaining([expect.objectContaining({chapterId:'more-061'})])});
    expect(collect).toHaveBeenCalledTimes(1);
    expect(service.page({...input,query:'%_!',page:1}).total).toBe(1);
    expect(service.page({...input,query:'.*',page:1}).total).toBe(0);
    expect(service.query(input)).toHaveLength(124);
    expect(()=>service.page({...input,page:0})).toThrow('页码');
  });

  it('invalidates cached metadata when a live WAL contains a newer book profile', () => {
    const request = { projectId, query: '群像', scope: 'profile' as const, page: 1 };
    expect(service.page(request).total).toBe(1);
    const writer = new Database(path.join(projectPath, 'project.db'));
    try {
      writer.pragma('journal_mode = WAL');
      writer.prepare("UPDATE projects SET tags_json = '[]', synopsis = '' WHERE id = ?").run(projectId);
      expect(service.page(request).total).toBe(0);
    } finally {
      writer.close();
    }
  });

  it('reuses the session query and invalidates on both local and external commits',()=>{
    activateProjectDatabase(projectPath);
    const request={projectId,query:'群像',scope:'profile' as const,page:1};
    const collect=vi.spyOn(service as unknown as {collect:()=>unknown}, 'collect');
    expect(service.page(request).total).toBe(1);
    expect(service.page(request).total).toBe(1);
    expect(collect).toHaveBeenCalledTimes(1);
    withProjectDatabase(projectPath,db=>db.prepare("UPDATE projects SET tags_json='[]'").run());
    expect(service.page(request).total).toBe(0);
    const external=new Database(path.join(projectPath,'project.db'));
    try {
      external.prepare("UPDATE projects SET synopsis='群像'").run();
      expect(service.page(request).total).toBe(1);
    }finally{external.close()}
    releaseProjectDatabase();
    activateProjectDatabase(projectPath);
    expect(service.page(request).total).toBe(1);
    expect(collect).toHaveBeenCalledTimes(4);
  });

  it('returns matching results from multiple new modules in all scope', () => {
    const resultTypes = service.query({ projectId, query: '姐姐', scope: 'all' }).map((result) => result.type);

    expect(resultTypes).toEqual(expect.arrayContaining(['profile', 'character', 'foreshadowing']));
  });
});

function seedSearchProject(database: Database.Database, projectId: string): void {
  const now = '2026-06-21T12:00:00.000Z';
  database
    .prepare(
      `INSERT INTO projects (
         id, name, author, description, cover_image, novel_type, tags_json,
         synopsis, writing_status, created_at, updated_at
       ) VALUES (
         ?, '长夜行', '无名', '姐姐失踪是故事主轴', NULL, '玄幻',
         '["群像","宗门"]', '少年寻找失踪的姐姐。', 'serializing', ?, ?
       )`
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
       ) VALUES ('worldview-category-1', ?, '梦境规则', 0, 0, ?, ?)`
    )
    .run(projectId, now, now);
  database
    .prepare(
      `INSERT INTO worldview_entries (
         id, project_id, category_id, title, summary, content, tags_json,
         author_note, sort_order, created_at, updated_at
       ) VALUES (
         'worldview-entry-1', ?, 'worldview-category-1', '梦境真名规则',
         '真名会引来梦主注视', '进入梦境者不可说出完整真名。',
         '["梦境","禁忌"]', '终卷解释来源', 0, ?, ?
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
       ?, ?, ?, '', '', '', '', '', '', '', 'active', NULL, ?, ?, ?, '', '', ?, '',
       '', '[]', ?, '', '', '', '', '', '', '', '', '', '', '', '', 'general', '{}', NULL, NULL
     )`
  );
  insertCharacter.run('character-1', projectId, '沈夜', 0, now, now, 'protagonist', '寻找姐姐');
  insertCharacter.run('character-2', projectId, '闻舟', 1, now, now, 'mentor', '');
  database
    .prepare(
      `INSERT INTO character_attributes (
         id, project_id, character_id, name, value, value_type, sort_order, created_at, updated_at
       ) VALUES ('attribute-1', ?, 'character-1', '特殊体质', '月蚀体', 'text', 0, ?, ?)`
    )
    .run(projectId, now, now);
  database
    .prepare(
      `INSERT INTO character_milestones (
         id, project_id, character_id, chapter_id, title, description,
         status_snapshot, sort_order, created_at, updated_at
       ) VALUES (
         'milestone-1', ?, 'character-1', 'chapter-1', '断桥觉醒',
         '第一次察觉梦境力量', '觉醒', 0, ?, ?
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
         '闻舟一直暗中保护沈夜', 0, ?, ?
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
         '玉佩保存着姐姐的记忆', '看起来只是法器', '终卷回收',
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
         '在第七码头第一次发光', 0, ?, ?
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
