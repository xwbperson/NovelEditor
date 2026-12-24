import { SearchReady } from '../features/writing/useSearchFocus';
import {usePagedList} from '../components/usePagedList';
import {useRestoreDraft} from '../features/recovery/useFormJournal';
import { PlotLinks } from '../features/plot/PlotLinks';
import { useSectionSave } from '../features/writing/useSectionSave';
import { useEffect, useMemo, useRef, useState } from 'react';
import { App, Button, Empty, Input, Select, Space, Tabs, Tag, Typography } from 'antd';
import { UserAddOutlined, PlusOutlined, SearchOutlined } from '@ant-design/icons';
import type { CharacterAttribute, CharacterMilestone, CharacterProfile, CharacterRelation, CharacterRole, CharacterStatus, Foreshadowing, VolumeSummary } from '@shared/types/domain';
import { chapterDisplayTitle, volumeDisplayTitle } from '@shared/utils/numbering';
import { type CharacterTab, type ChapterOption, type MilestoneDraft, type RelationDraft, type AttributeDraft, statusOptions, statusLabels, roleOptions, roleLabels, templateLabels } from '../features/characters/profileFields';
import { CharacterStat, CharacterAvatar, CharacterHero, ProfileTab, TemplateTab, GrowthTab, RelationsTab, ReferencesTab, NotesTab, CharacterAssistant } from '../features/characters/CharacterPanels';

type CharactersPageProps = {
  projectId: string;
  volumes: VolumeSummary[];
  searchQuery?: string;
  focusCharacterId?: string;
  onOpenChapter: (chapterId: string) => void;
  onOpenForeshadowing: (foreshadowingId: string) => void;
};

function createId(): string {
  return globalThis.crypto?.randomUUID?.() ?? `character-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function cloneCharacter(character: CharacterProfile): CharacterProfile {
  return {
    ...character,
    tags: [...character.tags],
    templateData: { ...character.templateData },
    attributes: character.attributes.map((item) => ({ ...item })),
    milestones: character.milestones.map((item) => ({ ...item })),
    relations: character.relations.map((item) => ({ ...item })),
    incomingRelations: character.incomingRelations.map((item) => ({ ...item })),
    linkedChapterIds: [...(character.linkedChapterIds ?? [])],
    linkedForeshadowingIds: [...character.linkedForeshadowingIds]
  };
}

export function CharactersPage({
  projectId,
  volumes,
  focusCharacterId,
  searchQuery,
  onOpenChapter,
  onOpenForeshadowing
}: CharactersPageProps): JSX.Element {
  const { message, modal } = App.useApp();
  const [characters, setCharacters] = useState<CharacterProfile[]>([]);
  const [foreshadowings, setForeshadowings] = useState<Foreshadowing[]>([]);
  const [selectedId, setSelectedId] = useState<string>();
  const [draft, setDraft] = useState<CharacterProfile>();

  const newCharacter = useRef<string>();
  const [creating, setCreating] = useState(false);
  useEffect(() => {
    if (!draft || draft.id !== newCharacter.current) return;
    newCharacter.current = undefined;
    const field = document.querySelector<HTMLInputElement>('.character-hero .character-name-input');
    field?.focus();
    field?.select();
  }, [draft?.id]);

  const [saving, setSaving] = useState(false);
  const [query, setQuery] = useState('');
  const [roleFilter, setRoleFilter] = useState<CharacterRole | 'all'>('all');
  const [statusFilter, setStatusFilter] = useState<CharacterStatus | 'all'>('all');
  const [activeTab, setActiveTab] = useState<CharacterTab>('profile');
  const [milestoneDraft, setMilestoneDraft] = useState<MilestoneDraft>({
    title: '',
    description: '',
    statusSnapshot: ''
  });
  const [relationDraft, setRelationDraft] = useState<RelationDraft>({
    relationType: '',
    description: ''
  });
  const [attributeDraft, setAttributeDraft] = useState<AttributeDraft>({
    name: '',
    value: '',
    valueType: 'text'
  });

  const chapters = useMemo<ChapterOption[]>(
    () =>
      volumes.flatMap((volume, volumeIndex) =>
        (volume.chapters ?? []).map((chapter, chapterIndex) => ({
          id: chapter.id,
          label: `${volumeDisplayTitle(volumeIndex + 1, volume.title)} / ${chapterDisplayTitle(
            chapterIndex + 1,
            chapter.title
          )}`,
          order:
            volumes
              .slice(0, volumeIndex)
              .reduce((total, item) => total + (item.chapters?.length ?? 0), 0) + chapterIndex
        }))
      ),
    [volumes]
  );
  const chapterById = useMemo(() => new Map(chapters.map((chapter) => [chapter.id, chapter])), [chapters]);
  const characterById = useMemo(
    () => new Map(characters.map((character) => [character.id, character])),
    [characters]
  );
  const foreshadowingById = useMemo(
    () => new Map(foreshadowings.map((foreshadowing) => [foreshadowing.id, foreshadowing])),
    [foreshadowings]
  );
  const selectedCharacter = useMemo(
    () => characters.find((character) => character.id === selectedId),
    [characters, selectedId]
  );

  const load = async (preferredId?: string): Promise<void> => {
    const [charactersResult, foreshadowingResult] = await Promise.all([
      window.novelWorkshop.character.list(projectId),
      window.novelWorkshop.foreshadowing.list(projectId)
    ]);
    if (!charactersResult.ok) {
      message.error(charactersResult.error.message);
      return;
    }
    if (!foreshadowingResult.ok) {
      message.error(foreshadowingResult.error.message);
      return;
    }

    setCharacters(charactersResult.data);
    setForeshadowings(foreshadowingResult.data);
    setSelectedId((current) => {
      const candidate = preferredId ?? current;
      return charactersResult.data.some((character) => character.id === candidate)
        ? candidate
        : charactersResult.data[0]?.id;
    });
  };

  useEffect(() => {
    void load();
  }, [projectId]);

  useEffect(() => {
    const item = characters.find((character) => character.id === focusCharacterId);
    if (!item || newCharacter.current) return;
    setSelectedId(item.id);
    const query = searchQuery?.toLocaleLowerCase();
    function hit(value: unknown): boolean {
      if (!query) return false;
      if (typeof value === 'string') return value.toLocaleLowerCase().includes(query);
      return !!value && typeof value === 'object' && Object.values(value).some(hit);
    }
    if (hit([item.authorNote, item.writingNote])) setActiveTab('notes');
    else if (hit(item.milestones)) setActiveTab('growth');
    else if (hit(item.relations)) setActiveTab('relations');
    else if (hit([item.attributes, item.templateData])) setActiveTab('template');
    else setActiveTab('profile');
  }, [focusCharacterId, characters.length]);

  useEffect(() => {
    if (selectedCharacter) {
      setDraft(cloneCharacter(selectedCharacter));
    } else {
      setDraft(undefined);
    }
  }, [selectedCharacter]);

  const patchDraft = (patch: Partial<CharacterProfile>): void => {
    setDraft((current) => (current ? { ...current, ...patch } : current));
    autosave.stage({...draft,...patch});
  };

useRestoreDraft<Partial<CharacterProfile>>('角色档案',draft?.id,patchDraft);
  const chooseCharacter = (characterId: string): void => {
    if (characterId === selectedId) return;
    void autosave.run(() => setSelectedId(characterId));
  };

  const createCharacter = async (): Promise<void> => {
    if (creating) return;
    setCreating(true);
    try {
      try { await autosave.flush(); } catch { return; }
      const result = await window.novelWorkshop.character.create({ projectId, name: '新角色' });
      if (!result.ok) {
        message.error(result.error.message);
        return;
      }
      newCharacter.current = result.data.id;
      setQuery('');
      setRoleFilter('all');
      setStatusFilter('all');
      await load(result.data.id);
      setActiveTab('profile');
    } finally {
      setCreating(false);
    }
  };

  const autosave = useSectionSave(selectedId, '角色档案', async latest => {
    if (!draft || draft.id !== selectedId || !draft.name.trim()) throw new Error('请输入角色姓名');
    setSaving(true);
    try {
      const result = await window.novelWorkshop.character.update({
        projectId,
        characterId: draft.id,
        name: draft.name,
        alias: draft.alias,
        gender: draft.gender,
        race: draft.race,
        faction: draft.faction,
        age: draft.age,
        identity: draft.identity,
        roleType: draft.roleType,
        currentStage: draft.currentStage,
        region: draft.region,
        tags: draft.tags,
        personality: draft.personality,
        appearance: draft.appearance,
        description: draft.description,
        motivation: draft.motivation,
        strengths: draft.strengths,
        weaknesses: draft.weaknesses,
        fear: draft.fear,
        obsession: draft.obsession,
        values: draft.values,
        secret: draft.secret,
        growthDirection: draft.growthDirection,
        arcInitial: draft.arcInitial,
        arcMiddle: draft.arcMiddle,
        arcFinal: draft.arcFinal,
        authorNote: draft.authorNote,
        writingNote: draft.writingNote,
        templateType: draft.templateType,
        templateData: draft.templateData,
        status: draft.status,
        avatarPath: draft.avatarPath,
        firstAppearanceChapterId: draft.firstAppearanceChapterId,
        exitChapterId: draft.exitChapterId,
        attributes: draft.attributes,
        milestones: draft.milestones,
        relations: draft.relations,
        linkedForeshadowingIds: draft.linkedForeshadowingIds
      });
      if (!result.ok) throw new Error(result.error.message);
      if (!latest()) return;
      setCharacters((current) =>
        current.map((character) => (character.id === result.data.id ? result.data : character))
      );
      setDraft(cloneCharacter(result.data));

    } finally {
      setSaving(false);
    }
  });
  const dirty = autosave.status === 'dirty' || autosave.status === 'error';

  const deleteCharacter = (): void => {
    if (!draft) return;
    modal.confirm({
      title: `删除角色《${draft.name}》？`,
      content: '剧情轨迹、关系和自定义字段会一并删除，章节正文不会删除。',
      okText: '删除',
      okButtonProps: { danger: true },
      cancelText: '取消',
      onOk: async () => {
        await autosave.flush();
        const result = await window.novelWorkshop.character.delete({
          projectId,
          characterId: draft.id
        });
        if (!result.ok) {
          message.error(result.error.message);
          return;
        }
        setSelectedId(undefined);
        await load();
      }
    });
  };

  const uploadAvatar = (file?: File): void => {
    if (!file || !draft) return;
    if (file.size > 5 * 1024 * 1024) {
      message.warning('角色图片请控制在 5MB 以内');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        patchDraft({ avatarPath: reader.result });
      }
    };
    reader.readAsDataURL(file);
  };

  const addMilestone = (): void => {
    if (!draft || !milestoneDraft.title.trim()) {
      message.warning('请填写剧情节点标题');
      return;
    }
    const milestone: CharacterMilestone = {
      id: createId(),
      chapterId: milestoneDraft.chapterId ?? null,
      title: milestoneDraft.title.trim(),
      description: milestoneDraft.description.trim(),
      statusSnapshot: milestoneDraft.statusSnapshot.trim(),
      sortOrder: draft.milestones.length
    };
    patchDraft({ milestones: [...draft.milestones, milestone] });
    setMilestoneDraft({ title: '', description: '', statusSnapshot: '' });
  };

  const addRelation = (): void => {
    if (!draft || !relationDraft.targetCharacterId || !relationDraft.relationType.trim()) {
      message.warning('请选择关联角色并填写关系');
      return;
    }
    const relation: CharacterRelation = {
      id: createId(),
      targetCharacterId: relationDraft.targetCharacterId,
      relationType: relationDraft.relationType.trim(),
      description: relationDraft.description.trim(),
      sortOrder: draft.relations.length
    };
    patchDraft({ relations: [...draft.relations, relation] });
    setRelationDraft({ relationType: '', description: '' });
  };

  const addAttribute = (): void => {
    if (!draft || !attributeDraft.name.trim()) {
      message.warning('请填写字段名称');
      return;
    }
    const attribute: CharacterAttribute = {
      id: createId(),
      name: attributeDraft.name.trim(),
      value: attributeDraft.value.trim(),
      valueType: attributeDraft.valueType,
      sortOrder: draft.attributes.length
    };
    patchDraft({ attributes: [...draft.attributes, attribute] });
    setAttributeDraft({ name: '', value: '', valueType: 'text' });
  };

  const filteredCharacters = useMemo(() => {
    const keyword = query.trim().toLocaleLowerCase();
    return characters.filter((character) => {
      if (roleFilter !== 'all' && character.roleType !== roleFilter) return false;
      if (statusFilter !== 'all' && character.status !== statusFilter) return false;
      if (!keyword) return true;
      return [
        character.name,
        character.alias,
        character.faction,
        character.identity,
        character.currentStage,
        character.tags.join(' '),
        character.description
      ]
        .join(' ')
        .toLocaleLowerCase()
        .includes(keyword);
    });
  }, [characters, query, roleFilter, statusFilter]);

  const page=usePagedList(filteredCharacters,selectedId,JSON.stringify([query,roleFilter,statusFilter]))
  const stats = useMemo(() => {
    const linkedClueIds = new Set(characters.flatMap((character) => character.linkedForeshadowingIds));
    const unresolvedClues = [...linkedClueIds].filter((id) => {
      const clue = foreshadowingById.get(id);
      return clue && clue.status !== 'recovered' && clue.status !== 'abandoned';
    }).length;
    return {
      total: characters.length,
      protagonists: characters.filter((character) => character.roleType === 'protagonist').length,
      unresolvedClues,
      templates: new Set(characters.map((character) => character.templateType)).size
    };
  }, [characters, foreshadowingById]);

  return (
    <section className="workspace-module-pane character-page">
      <header className="module-header character-page-header">
        <div>
          <Typography.Title level={2}>角色管理</Typography.Title>
          <Typography.Text type="secondary">建立角色档案、题材能力、成长轨迹与人物关系</Typography.Text>
        </div>
        <Space>
          <Tag color={dirty ? 'warning' : 'default'}>{autosave.text}</Tag>
          <Button type="primary" icon={<PlusOutlined />} loading={creating} onClick={() => void createCharacter()}>
            新建角色
          </Button>
        </Space>
      </header>

      {!characters.length ? (
        <div className="module-empty">
          <UserAddOutlined />
          <h3>这本书里会有哪些人？</h3>
          <p>先写下名字和人物定位，后续可以补充关系、成长经历和出场章节。</p>
          <Button loading={creating} onClick={() => void createCharacter()} icon={<PlusOutlined />}>创建第一个角色</Button>
        </div>
      ) : <>
      <div className="character-stats">
        <CharacterStat label="全部角色" value={stats.total} note={`主角 ${stats.protagonists} 人`} />
        <CharacterStat label="已有出场记录" value={characters.filter((item) => item.linkedChapterIds?.length).length} note="关联过正文章节" tone="cyan" />
        <CharacterStat label="未解决角色伏笔" value={stats.unresolvedClues} note="仍需推进或回收" tone="warning" />
        <CharacterStat label="已用模板" value={stats.templates} note="模板可随角色单独切换" tone="purple" />
      </div>

      <div className="character-workspace">
        <aside className="character-list-panel">
          <div className="character-list-toolbar">
            <Input
              allowClear
              prefix={<SearchOutlined />}
              placeholder="搜索角色、阵营、标签"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
            <div>
              <Select
                value={roleFilter}
                options={[{ value: 'all', label: '全部定位' }, ...roleOptions]}
                onChange={setRoleFilter}
              />
              <Select
                value={statusFilter}
                options={[{ value: 'all', label: '全部状态' }, ...statusOptions]}
                onChange={setStatusFilter}
              />
            </div>
          </div>
          <div className="character-list-scroll" ref={page.ref}>{page.pager}
            {filteredCharacters.length === 0 ? (
              <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无符合条件的角色" />
            ) : (
              page.items.map((character) => (
                <button
                  key={character.id}
                  className={`character-list-card role-${character.roleType}${
                    character.id === selectedId ? ' selected' : ''
                  }`}
                  type="button"
                  onClick={() => chooseCharacter(character.id)}
                >
                  <CharacterAvatar character={character} size="small" />
                  <span className="character-list-copy">
                    <span className="character-list-name">
                      <strong>{character.name}</strong>
                      <small>{roleLabels[character.roleType]}</small>
                    </span>
                    <span className="character-list-meta">
                      {character.identity || character.faction || templateLabels[character.templateType]}
                    </span>
                    <span className="character-list-summary">
                      {character.description || character.currentStage || '尚未补充角色简介'}
                    </span>
                    <span className="character-list-tags">
                      <i>{statusLabels[character.status]}</i>
                      {character.tags.slice(0, 2).map((tag) => <i key={tag}>{tag}</i>)}
                    </span>
                  </span>
                </button>
              ))
            )}
          </div>
        </aside>

        <main className="character-detail-panel" data-result-id={draft?.id}>
          <SearchReady type="character" id={draft?.id} />
          {draft ? (
            <>
              <CharacterHero
                draft={draft}
                saving={saving}
                dirty={dirty}
                onPatch={patchDraft}
                onUpload={uploadAvatar}
                onSave={() => void autosave.run()}
                onDelete={deleteCharacter}
              />
              <PlotLinks compact key={draft.id} source={{kind:'character',id:draft.id}} title={draft.name}/>
              <Tabs
                className="character-tabs"
                activeKey={activeTab}
                onChange={(key) => setActiveTab(key as CharacterTab)}
                items={[
                  {
                    key: 'profile',
                    label: '角色档案',
                    children: <ProfileTab draft={draft} chapters={chapters} onPatch={patchDraft} />
                  },
                  {
                    key: 'template',
                    label: '类型模板',
                    children: <TemplateTab draft={draft} onPatch={patchDraft} />
                  },
                  {
                    key: 'growth',
                    label: '剧情轨迹',
                    children: (
                      <GrowthTab
                        draft={draft}
                        chapters={chapters}
                        chapterById={chapterById}
                        milestoneDraft={milestoneDraft}
                        setMilestoneDraft={setMilestoneDraft}
                        onAdd={addMilestone}
                        onDelete={(id) =>
                          patchDraft({
                            milestones: draft.milestones
                              .filter((item) => item.id !== id)
                              .map((item, index) => ({ ...item, sortOrder: index }))
                          })
                        }
                        onOpenChapter={onOpenChapter}
                      />
                    )
                  },
                  {
                    key: 'relations',
                    label: '关系网络',
                    children: (
                      <RelationsTab
                        draft={draft}
                        characters={characters}
                        characterById={characterById}
                        relationDraft={relationDraft}
                        setRelationDraft={setRelationDraft}
                        onAdd={addRelation}
                        onDelete={(id) =>
                          patchDraft({
                            relations: draft.relations
                              .filter((item) => item.id !== id)
                              .map((item, index) => ({ ...item, sortOrder: index }))
                          })
                        }
                      />
                    )
                  },
                  {
                    key: 'references',
                    label: '关联资料',
                    children: (
                      <ReferencesTab
                        draft={draft}
                        volumes={volumes}
                        foreshadowings={foreshadowings}
                        attributeDraft={attributeDraft}
                        setAttributeDraft={setAttributeDraft}
                        onPatch={patchDraft}
                        onAddAttribute={addAttribute}
                        onDeleteAttribute={(id) =>
                          patchDraft({
                            attributes: draft.attributes
                              .filter((item) => item.id !== id)
                              .map((item, index) => ({ ...item, sortOrder: index }))
                          })
                        }
                        onOpenChapter={onOpenChapter}
                        onOpenForeshadowing={onOpenForeshadowing}
                      />
                    )
                  },
                  {
                    key: 'notes',
                    label: '写作备注',
                    children: <NotesTab draft={draft} onPatch={patchDraft} />
                  }
                ]}
              />
            </>
          ) : (
            <Empty description="选择或新建一个角色" />
          )}
        </main>

        <aside className="character-assistant-panel">
          {draft ? (
            <CharacterAssistant
              draft={draft}
              chapterById={chapterById}
              foreshadowingById={foreshadowingById}
              characterById={characterById}
              onOpenChapter={onOpenChapter}
              onOpenForeshadowing={onOpenForeshadowing}
            />
          ) : (
            <Empty description="选择角色后显示写作助手" />
          )}
        </aside>
      </div>
      </>}
    </section>
  );
}
