import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { migrateProjectDb } from '../src/main/db/migrate';
import { CharacterService } from '../src/main/services/CharacterService';
import { ForeshadowingService } from '../src/main/services/ForeshadowingService';

describe.runIf(Boolean(process.versions.electron))('CharacterService archive model', () => {
  let projectPath = '';
  let service: CharacterService;
  const projectId = 'project-1';

  beforeEach(() => {
    projectPath = fs.mkdtempSync(path.join(os.tmpdir(), 'character-archive-'));
    const database = new Database(path.join(projectPath, 'project.db'));
    try {
      migrateProjectDb(database);
      seedProject(database, projectId);
    } finally {
      database.close();
    }
    service = new CharacterService({
      getProjectPathOrThrow: () => projectPath,
      touchProject: vi.fn()
    } as never);
  });

  afterEach(() => {
    fs.rmSync(projectPath, { recursive: true, force: true });
  });

  it('saves the complete character archive in one transaction', () => {
    const hero = service.create({ projectId, name: '林玄' });
    const rival = service.create({ projectId, name: '顾寒舟' });

    const saved = service.update({
      projectId,
      characterId: hero.id,
      name: hero.name,
      alias: '少宗主',
      age: '19',
      identity: '青云宗内门弟子',
      roleType: 'protagonist',
      currentStage: '追查母亲死因',
      tags: ['剑修', '旧王朝血脉'],
      motivation: '查清母亲死亡真相',
      arcInitial: '不信任任何人',
      arcMiddle: '开始接受同伴',
      arcFinal: '承担血脉责任',
      templateType: 'xianxia',
      templateData: { realm: '金丹中期', spiritualRoot: '雷灵根' },
      avatarPath: 'data:image/png;base64,avatar',
      firstAppearanceChapterId: 'chapter-1',
      attributes: [{ name: '命格', value: '无命者', valueType: 'text' }],
      milestones: [
        {
          chapterId: 'chapter-2',
          title: '玉佩觉醒',
          description: '第一次感知血脉',
          statusSnapshot: '怀疑身世'
        }
      ],
      relations: [
        {
          targetCharacterId: rival.id,
          relationType: '宿敌',
          description: '表面合作，彼此提防'
        }
      ],
      linkedForeshadowingIds: ['clue-1']
    });

    expect(saved).toMatchObject({
      roleType: 'protagonist',
      age: '19',
      templateType: 'xianxia',
      templateData: { realm: '金丹中期', spiritualRoot: '雷灵根' },
      avatarPath: 'data:image/png;base64,avatar',
      firstAppearanceChapterId: 'chapter-1',
      tags: ['剑修', '旧王朝血脉'],
      linkedForeshadowingIds: ['clue-1']
    });
    expect(saved.attributes).toHaveLength(1);
    expect(saved.milestones).toHaveLength(1);
    expect(saved.relations).toEqual([
      expect.objectContaining({ targetCharacterId: rival.id, relationType: '宿敌' })
    ]);
    expect(service.list(projectId).find((character) => character.id === rival.id)?.incomingRelations).toEqual([
      expect.objectContaining({ sourceCharacterId: hero.id, relationType: '宿敌' })
    ]);
    const clues = new ForeshadowingService({
      getProjectPathOrThrow: () => projectPath,
      touchProject: vi.fn()
    } as never).list(projectId);
    expect(clues[0]?.linkedCharacterIds).toEqual([hero.id]);
  });

  it('rolls back all changes when a relation points to a missing character', () => {
    const hero = service.create({ projectId, name: '林玄' });

    expect(() =>
      service.update({
        projectId,
        characterId: hero.id,
        name: '不应保存',
        relations: [{ targetCharacterId: 'missing', relationType: '宿敌' }]
      })
    ).toThrow('Related character not found');

    expect(service.list(projectId)[0]).toMatchObject({
      name: '林玄',
      relations: []
    });
  });

  it('cascades relation, milestone, custom field, and clue links on delete', () => {
    const hero = service.create({ projectId, name: '林玄' });
    service.update({
      projectId,
      characterId: hero.id,
      name: hero.name,
      attributes: [{ name: '命格', value: '无命者' }],
      milestones: [{ chapterId: 'chapter-1', title: '首次登场' }],
      linkedForeshadowingIds: ['clue-1']
    });

    service.delete({ projectId, characterId: hero.id });

    const database = new Database(path.join(projectPath, 'project.db'));
    try {
      expect(database.prepare('SELECT COUNT(*) AS count FROM character_attributes').get()).toEqual({ count: 0 });
      expect(database.prepare('SELECT COUNT(*) AS count FROM character_milestones').get()).toEqual({ count: 0 });
      expect(database.prepare('SELECT COUNT(*) AS count FROM character_foreshadowings').get()).toEqual({ count: 0 });
    } finally {
      database.close();
    }
  });
});

function seedProject(database: Database.Database, projectId: string): void {
  const now = new Date().toISOString();
  database
    .prepare(
      `INSERT INTO projects (id, name, author, description, created_at, updated_at)
       VALUES (?, '测试书籍', '', '', ?, ?)`
    )
    .run(projectId, now, now);
  database
    .prepare(
      `INSERT INTO volumes (id, project_id, title, description, sort_order, created_at, updated_at)
       VALUES ('volume-1', ?, '', '', 0, ?, ?)`
    )
    .run(projectId, now, now);
  database
    .prepare(
      `INSERT INTO chapters (
         id, project_id, volume_id, title, content_json, content_text,
         word_count, sort_order, created_at, updated_at, last_saved_at
       ) VALUES
         ('chapter-1', ?, 'volume-1', '初见', '{}', '', 0, 0, ?, ?, ?),
         ('chapter-2', ?, 'volume-1', '觉醒', '{}', '', 0, 1, ?, ?, ?)`
    )
    .run(projectId, now, now, now, projectId, now, now, now);
  database
    .prepare(
      `INSERT INTO foreshadowings (
         id, project_id, title, summary, description, type, importance, status,
         visibility, surface, truth, misdirection, author_note, target_chapter_id,
         created_at, updated_at
       ) VALUES ('clue-1', ?, '神秘玉佩', '', '', 'item', 'main', 'planted',
                 'subtle', '', '', '', '', NULL, ?, ?)`
    )
    .run(projectId, now, now);
}
