import { useSectionSave } from '../features/writing/useSectionSave';
import { useEffect, useMemo, useState } from 'react';
import {
  App,
  Button,
  Empty,
  Form,
  Input,
  Progress,
  Segmented,
  Select,
  Space,
  Tag,
  Typography
} from 'antd';
import {
  BulbOutlined,
  DeleteOutlined,
  LinkOutlined,
  PlusOutlined,
  SaveOutlined,
  SearchOutlined
} from '@ant-design/icons';
import type {
  CharacterProfile,
  Foreshadowing,
  ForeshadowingImportance,
  ForeshadowingOccurrence,
  ForeshadowingOccurrenceRole,
  ForeshadowingStatus,
  ForeshadowingType,
  ForeshadowingVisibility,
  VolumeSummary
} from '@shared/types/domain';
import { chapterDisplayTitle, volumeDisplayTitle } from '@shared/utils/numbering';

type ForeshadowingPageProps = {
  projectId: string;
  volumes: VolumeSummary[];
  focusForeshadowingId?: string;
  onOpenChapter: (chapterId: string) => void;
  onOpenCharacter: (characterId: string) => void;
};

type ForeshadowingFormValue = {
  title: string;
  summary: string;
  description: string;
  type: ForeshadowingType;
  importance: ForeshadowingImportance;
  status: ForeshadowingStatus;
  visibility: ForeshadowingVisibility;
  surface: string;
  truth: string;
  misdirection: string;
  authorNote: string;
  targetChapterId?: string;
};

type OccurrenceDraft = {
  chapterId?: string;
  role: ForeshadowingOccurrenceRole;
  note: string;
};

type ChapterOption = {
  id: string;
  label: string;
  order: number;
  wordCount: number;
};

const statusOptions: Array<{ value: ForeshadowingStatus; label: string }> = [
  { value: 'idea', label: '想法' },
  { value: 'pending', label: '待埋设' },
  { value: 'planted', label: '已埋设' },
  { value: 'developing', label: '推进中' },
  { value: 'pending_recovery', label: '待回收' },
  { value: 'recovered', label: '已回收' },
  { value: 'abandoned', label: '已废弃' }
];

const statusMeta: Record<ForeshadowingStatus, { label: string; progress: number }> = {
  idea: { label: '想法', progress: 5 },
  pending: { label: '待埋设', progress: 15 },
  planted: { label: '已埋设', progress: 38 },
  developing: { label: '推进中', progress: 62 },
  pending_recovery: { label: '待回收', progress: 82 },
  recovered: { label: '已回收', progress: 100 },
  abandoned: { label: '已废弃', progress: 0 }
};

const typeOptions: Array<{ value: ForeshadowingType; label: string }> = [
  { value: 'mystery', label: '谜团伏笔' },
  { value: 'character', label: '人物伏笔' },
  { value: 'item', label: '物品伏笔' },
  { value: 'world', label: '世界观伏笔' },
  { value: 'reversal', label: '反转伏笔' },
  { value: 'imagery', label: '意象伏笔' },
  { value: 'detail', label: '细节伏笔' },
  { value: 'other', label: '其他' }
];

const typeLabels = Object.fromEntries(typeOptions.map((option) => [option.value, option.label])) as Record<
  ForeshadowingType,
  string
>;

const importanceOptions: Array<{ value: ForeshadowingImportance; label: string }> = [
  { value: 'main', label: '主线' },
  { value: 'branch', label: '支线' },
  { value: 'detail', label: '细节' }
];

const importanceLabels: Record<ForeshadowingImportance, string> = {
  main: '主线',
  branch: '支线',
  detail: '细节'
};

const visibilityOptions: Array<{ value: ForeshadowingVisibility; label: string }> = [
  { value: 'hidden', label: '极隐蔽' },
  { value: 'subtle', label: '轻微暗示' },
  { value: 'normal', label: '普通暗示' },
  { value: 'obvious', label: '明显提示' }
];

const occurrenceRoleOptions: Array<{ value: ForeshadowingOccurrenceRole; label: string }> = [
  { value: 'plant', label: '埋设' },
  { value: 'hint', label: '暗示' },
  { value: 'develop', label: '推进' },
  { value: 'recover', label: '回收' }
];

const occurrenceRoleLabels: Record<ForeshadowingOccurrenceRole, string> = {
  plant: '埋设',
  hint: '暗示',
  develop: '推进',
  recover: '回收'
};

function createOccurrenceId(): string {
  return globalThis.crypto?.randomUUID?.() ?? `occurrence-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

export function ForeshadowingPage({
  projectId,
  volumes,
  focusForeshadowingId,
  onOpenChapter,
  onOpenCharacter
}: ForeshadowingPageProps): JSX.Element {
  const { message, modal } = App.useApp();
  const [form] = Form.useForm<ForeshadowingFormValue>();
  const [items, setItems] = useState<Foreshadowing[]>([]);
  const [characters, setCharacters] = useState<CharacterProfile[]>([]);
  const [selectedId, setSelectedId] = useState<string>();
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<ForeshadowingStatus | 'all'>('all');
  const [viewMode, setViewMode] = useState<'manage' | 'board'>('manage');
  const [occurrences, setOccurrences] = useState<ForeshadowingOccurrence[]>([]);
  const [occurrenceDraft, setOccurrenceDraft] = useState<OccurrenceDraft>({
    role: 'develop',
    note: ''
  });
  const [saving, setSaving] = useState(false);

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
              .reduce((total, item) => total + (item.chapters?.length ?? 0), 0) + chapterIndex,
          wordCount: chapter.wordCount
        }))
      ),
    [volumes]
  );
  const chapterById = useMemo(() => new Map(chapters.map((chapter) => [chapter.id, chapter])), [chapters]);
  const selected = useMemo(() => items.find((item) => item.id === selectedId), [items, selectedId]);
  const characterById = useMemo(
    () => new Map(characters.map((character) => [character.id, character])),
    [characters]
  );
  const latestWrittenOrder = useMemo(
    () => chapters.reduce((latest, chapter) => (chapter.wordCount > 0 ? Math.max(latest, chapter.order) : latest), -1),
    [chapters]
  );

  const load = async (preferredId?: string): Promise<void> => {
    const [foreshadowingResult, characterResult] = await Promise.all([
      window.novelWorkshop.foreshadowing.list(projectId),
      window.novelWorkshop.character.list(projectId)
    ]);
    if (!foreshadowingResult.ok) {
      message.error(foreshadowingResult.error.message);
      return;
    }
    if (!characterResult.ok) {
      message.error(characterResult.error.message);
      return;
    }
    setItems(foreshadowingResult.data);
    setCharacters(characterResult.data);
    setSelectedId((current) => {
      const nextId = preferredId ?? current;
      return foreshadowingResult.data.some((item) => item.id === nextId)
        ? nextId
        : foreshadowingResult.data[0]?.id;
    });
  };

  useEffect(() => {
    void load();
  }, [projectId]);

  useEffect(() => {
    if (focusForeshadowingId) {
      setSelectedId(focusForeshadowingId);
      setViewMode('manage');
    }
  }, [focusForeshadowingId]);

  useEffect(() => {
    if (!selected) {
      form.resetFields();
      setOccurrences([]);
      return;
    }

    form.setFieldsValue({
      title: selected.title,
      summary: selected.summary,
      description: selected.description,
      type: selected.type,
      importance: selected.importance,
      status: selected.status,
      visibility: selected.visibility,
      surface: selected.surface,
      truth: selected.truth,
      misdirection: selected.misdirection,
      authorNote: selected.authorNote,
      targetChapterId: selected.targetChapterId ?? undefined
    });
    setOccurrences(selected.occurrences);
    setOccurrenceDraft({ role: 'develop', note: '' });
  }, [form, selected?.id]);

  const filteredItems = useMemo(() => {
    const keyword = query.trim().toLocaleLowerCase();
    return items.filter((item) => {
      if (statusFilter !== 'all' && item.status !== statusFilter) {
        return false;
      }
      if (!keyword) {
        return true;
      }
      return [
        item.title,
        item.summary,
        item.description,
        item.surface,
        item.truth,
        item.misdirection,
        typeLabels[item.type]
      ]
        .join(' ')
        .toLocaleLowerCase()
        .includes(keyword);
    });
  }, [items, query, statusFilter]);

  const createForeshadowing = async (): Promise<void> => {
    try { await autosave.flush(); } catch { return; }
    const result = await window.novelWorkshop.foreshadowing.create({
      projectId,
      title: '新伏笔'
    });
    if (!result.ok) {
      message.error(result.error.message);
      return;
    }
    setViewMode('manage');
    await load(result.data.id);
  };

  const autosave = useSectionSave(selectedId, '伏笔', async latest => {
    if (!selected) return;
    const value = await form.validateFields();
    if (!value.title?.trim()) throw new Error("请输入伏笔名称");
    setSaving(true);
    try {
      const result = await window.novelWorkshop.foreshadowing.update({
        projectId,
        foreshadowingId: selected.id,
        ...value,
        targetChapterId: value.targetChapterId ?? null
      });
      if (!result.ok) throw new Error(result.error.message);
      if (!latest()) return;
      setItems(current => current.map(item => item.id === result.data.id ? result.data : item));
      setOccurrences(result.data.occurrences);
    } finally {
      setSaving(false);
    }
  });

  const deleteForeshadowing = (): void => {
    if (!selected) return;
    modal.confirm({
      title: `删除伏笔《${selected.title}》？`,
      content: '相关的埋设、推进和回收记录也会一并删除。',
      okText: '删除',
      okButtonProps: { danger: true },
      cancelText: '取消',
      onOk: async () => {
        await autosave.flush();
        const result = await window.novelWorkshop.foreshadowing.delete({
          projectId,
          foreshadowingId: selected.id
        });
        if (!result.ok) {
          message.error(result.error.message);
          return;
        }
        await load();
      }
    });
  };

  const addOccurrence = async (): Promise<void> => {
    try { await autosave.flush(); } catch { return; }
    if (!selected || !occurrenceDraft.chapterId) {
      message.warning('请选择章节');
      return;
    }

    setSaving(true);
    try {
      const result = await window.novelWorkshop.foreshadowing.upsertOccurrence({
        projectId,
        foreshadowingId: selected.id,
        occurrenceId: createOccurrenceId(),
        chapterId: occurrenceDraft.chapterId,
        role: occurrenceDraft.role,
        note: occurrenceDraft.note
      });
      if (!result.ok) {
        message.error(result.error.message);
        return;
      }
      setItems((current) => current.map((item) => (item.id === result.data.id ? result.data : item)));
      setOccurrences(result.data.occurrences);
      setOccurrenceDraft({ role: 'develop', note: '' });
      message.success('章节记录已保存');
    } finally {
      setSaving(false);
    }
  };

  const deleteOccurrence = async (occurrenceId: string): Promise<void> => {
    try { await autosave.flush(); } catch { return; }
    if (!selected) {
      return;
    }

    setSaving(true);
    try {
      const result = await window.novelWorkshop.foreshadowing.deleteOccurrence({
        projectId,
        foreshadowingId: selected.id,
        occurrenceId
      });
      if (!result.ok) {
        message.error(result.error.message);
        return;
      }
      setItems((current) => current.map((item) => (item.id === result.data.id ? result.data : item)));
      setOccurrences(result.data.occurrences);
      message.success('章节记录已删除');
    } finally {
      setSaving(false);
    }
  };

  const risk = selected ? getRisk(selected, chapterById, latestWrittenOrder) : undefined;
  const stats = useMemo(
    () => ({
      total: items.length,
      active: items.filter((item) => ['planted', 'developing'].includes(item.status)).length,
      pendingRecovery: items.filter((item) => item.status === 'pending_recovery').length,
      recovered: items.filter((item) => item.status === 'recovered').length
    }),
    [items]
  );

  return (
    <section className="workspace-module-pane foreshadowing-page">
      <header className="module-header foreshadowing-header">
        <div>
          <Typography.Title level={2}>伏笔管理</Typography.Title>
          <Typography.Text type="secondary">规划埋设、推进与回收，让长线线索始终可追踪</Typography.Text>
        </div>
        <Space>
          <Segmented
            disabled={!items.length}
            value={viewMode}
            options={[
              { label: '管理', value: 'manage' },
              { label: '看板', value: 'board' }
            ]}
            onChange={value => void autosave.run(() => setViewMode(value as 'manage' | 'board'))}
          />
          <Button type="primary" icon={<PlusOutlined />} onClick={() => void createForeshadowing()}>
            新建伏笔
          </Button>
        </Space>
      </header>

      {!items.length ? (
        <div className="module-empty">
          <BulbOutlined />
          <h3>记录第一条线索</h3>
          <p>写下读者看到的表象和背后的真相，再选择计划回收的章节。</p>
          <Button onClick={() => void createForeshadowing()} icon={<PlusOutlined />}>创建第一条伏笔</Button>
        </div>
      ) : <>
      <div className="foreshadowing-stats">
        <Stat label="全部伏笔" value={stats.total} note="本书线索总量" />
        <Stat label="正在推进" value={stats.active} note="已埋设或推进中" tone="cyan" />
        <Stat label="等待回收" value={stats.pendingRecovery} note="需要近期处理" tone="warning" />
        <Stat label="已经回收" value={stats.recovered} note="形成完整闭环" tone="success" />
      </div>

      <div className="foreshadowing-toolbar">
        <Input
          allowClear
          prefix={<SearchOutlined />}
          placeholder="搜索名称、说明、表象或真相"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
        <Select
          value={statusFilter}
          options={[{ value: 'all', label: '全部状态' }, ...statusOptions]}
          onChange={setStatusFilter}
        />
      </div>

      {viewMode === 'board' ? (
        <ForeshadowingBoard
          items={filteredItems}
          onSelect={(id) => {
            setSelectedId(id);
            setViewMode('manage');
          }}
        />
      ) : (
        <div className="foreshadowing-workspace">
          <aside className="foreshadowing-list-panel">
            <div className="foreshadowing-panel-heading">
              <strong>伏笔列表</strong>
              <span>{filteredItems.length} 条</span>
            </div>
            <div className="foreshadowing-list-scroll">
              {filteredItems.length === 0 ? (
                <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无符合条件的伏笔" />
              ) : (
                filteredItems.map((item) => (
                  <ForeshadowingListItem
                    key={item.id}
                    item={item}
                    selected={item.id === selectedId}
                    chapterById={chapterById}
                    latestWrittenOrder={latestWrittenOrder}
                    onClick={() => void autosave.run(() => setSelectedId(item.id))}
                  />
                ))
              )}
            </div>
          </aside>

          <section className="foreshadowing-detail-panel">
            {selected ? (
              <>
                <div className="foreshadowing-detail-heading">
                  <div>
                    <span className={`foreshadowing-status-dot status-${selected.status}`} />
                    <Typography.Title level={3}>{selected.title}</Typography.Title>
                  </div>
                  <Space>
                    <small>{autosave.text}</small>
                    <Button type="primary" icon={<SaveOutlined />} loading={saving} onClick={() => void autosave.run()}>
                      保存
                    </Button>
                    <Button danger icon={<DeleteOutlined />} onClick={deleteForeshadowing}>
                      删除
                    </Button>
                  </Space>
                </div>

                <div className="foreshadowing-detail-scroll">
                  <Form
                    form={form}
                    onValuesChange={autosave.stage}
                    layout="vertical"
                    initialValues={{
                      type: 'mystery',
                      importance: 'branch',
                      status: 'idea',
                      visibility: 'normal'
                    }}
                  >
                    <div className="foreshadowing-form-grid">
                      <Form.Item name="title" label="伏笔名称" rules={[{ required: true, message: '请输入伏笔名称' }]}>
                        <Input maxLength={120} />
                      </Form.Item>
                      <Form.Item name="status" label="当前状态">
                        <Select options={statusOptions} />
                      </Form.Item>
                      <Form.Item name="type" label="伏笔类型">
                        <Select options={typeOptions} />
                      </Form.Item>
                      <Form.Item name="importance" label="重要程度">
                        <Select options={importanceOptions} />
                      </Form.Item>
                      <Form.Item name="visibility" label="读者可见程度">
                        <Select options={visibilityOptions} />
                      </Form.Item>
                      <Form.Item name="targetChapterId" label="预计回收章节">
                        <Select
                          allowClear
                          showSearch
                          optionFilterProp="label"
                          options={chapters.map((chapter) => ({ value: chapter.id, label: chapter.label }))}
                          placeholder="尚未确定"
                        />
                      </Form.Item>
                    </div>

                    <Form.Item name="summary" label="一句话概述">
                      <Input maxLength={240} placeholder="用一句话说明这条伏笔最终要揭示什么" />
                    </Form.Item>

                    <section className="foreshadowing-form-section">
                      <div className="foreshadowing-section-title">
                        <strong>核心设计</strong>
                        <span>分开记录读者所见与作者真相</span>
                      </div>
                      <div className="foreshadowing-form-grid">
                        <Form.Item name="surface" label="读者看到的表象">
                          <Input.TextArea rows={3} maxLength={800} />
                        </Form.Item>
                        <Form.Item name="truth" label="作者知道的真相">
                          <Input.TextArea rows={3} maxLength={800} />
                        </Form.Item>
                        <Form.Item name="misdirection" label="误导方向">
                          <Input.TextArea rows={3} maxLength={800} />
                        </Form.Item>
                        <Form.Item name="authorNote" label="写作注意">
                          <Input.TextArea rows={3} maxLength={800} />
                        </Form.Item>
                      </div>
                    </section>

                    <Form.Item name="description" label="完整说明">
                      <Input.TextArea rows={6} maxLength={4000} showCount />
                    </Form.Item>
                  </Form>
                </div>
              </>
            ) : (
              <Empty description="选择或新建一条伏笔" />
            )}
          </section>

          <aside className="foreshadowing-lifecycle-panel">
            {selected ? (
              <>
                <div className="foreshadowing-panel-heading">
                  <strong>生命周期</strong>
                  <Tag className={`foreshadowing-risk risk-${risk?.tone ?? 'none'}`}>{risk?.label ?? '未评估'}</Tag>
                </div>
                <div className="foreshadowing-lifecycle-scroll">
                  <div className="foreshadowing-progress-card">
                    <div>
                      <span>完成进度</span>
                      <strong>{statusMeta[selected.status].label}</strong>
                    </div>
                    <Progress
                      percent={statusMeta[selected.status].progress}
                      showInfo={false}
                      strokeColor={selected.status === 'recovered' ? 'var(--success)' : 'var(--accent)'}
                    />
                    <p>{risk?.description}</p>
                  </div>

                  <div className="foreshadowing-progress-card">
                    <div>
                      <span>关联角色</span>
                      <strong>{selected.linkedCharacterIds.length} 人</strong>
                    </div>
                    <Space size={[6, 6]} wrap>
                      {selected.linkedCharacterIds.length === 0 ? (
                        <Typography.Text type="secondary">暂无角色关联</Typography.Text>
                      ) : (
                        selected.linkedCharacterIds.map((characterId) => (
                          <Button key={characterId} size="small" onClick={() => onOpenCharacter(characterId)}>
                            {characterById.get(characterId)?.name ?? '角色已删除'}
                          </Button>
                        ))
                      )}
                    </Space>
                  </div>

                  <div className="foreshadowing-occurrence-list">
                    {occurrences.length === 0 ? (
                      <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="还没有章节记录" />
                    ) : (
                      occurrences.map((occurrence, index) => {
                        const chapter = chapterById.get(occurrence.chapterId);
                        return (
                          <article className={`foreshadowing-occurrence role-${occurrence.role}`} key={occurrence.id}>
                            <span className="foreshadowing-occurrence-index">{index + 1}</span>
                            <div>
                              <Tag>{occurrenceRoleLabels[occurrence.role]}</Tag>
                              <button type="button" onClick={() => onOpenChapter(occurrence.chapterId)}>
                                {chapter?.label ?? '章节已不存在'}
                              </button>
                              <p>{occurrence.note || '未补充本次出现的作用'}</p>
                            </div>
                            <Button
                              type="text"
                              danger
                              icon={<DeleteOutlined />}
                              aria-label="删除章节记录"
                              loading={saving}
                              onClick={() => void deleteOccurrence(occurrence.id)}
                            />
                          </article>
                        );
                      })
                    )}
                  </div>

                  <section className="foreshadowing-occurrence-draft">
                    <div className="foreshadowing-section-title">
                      <strong>添加章节记录</strong>
                      <span>添加后立即保存，不会重写其他章节记录</span>
                    </div>
                    <Select
                      showSearch
                      optionFilterProp="label"
                      placeholder="选择章节"
                      value={occurrenceDraft.chapterId}
                      options={chapters.map((chapter) => ({ value: chapter.id, label: chapter.label }))}
                      onChange={(chapterId) => setOccurrenceDraft((draft) => ({ ...draft, chapterId }))}
                    />
                    <Select
                      value={occurrenceDraft.role}
                      options={occurrenceRoleOptions}
                      onChange={(role) => setOccurrenceDraft((draft) => ({ ...draft, role }))}
                    />
                    <Input.TextArea
                      rows={3}
                      value={occurrenceDraft.note}
                      placeholder="本章如何埋设、误导、推进或回收"
                      onChange={(event) =>
                        setOccurrenceDraft((draft) => ({ ...draft, note: event.target.value }))
                      }
                    />
                    <Button icon={<LinkOutlined />} loading={saving} onClick={() => void addOccurrence()}>
                      加入生命周期
                    </Button>
                  </section>
                </div>
              </>
            ) : (
              <Empty description="选择伏笔后查看生命周期" />
            )}
          </aside>
        </div>
      )}
      </>}
    </section>
  );
}

function Stat({
  label,
  value,
  note,
  tone = 'default'
}: {
  label: string;
  value: number;
  note: string;
  tone?: 'default' | 'cyan' | 'warning' | 'success';
}): JSX.Element {
  return (
    <div className={`foreshadowing-stat tone-${tone}`}>
      <span>{label}</span>
      <strong>{value}</strong>
      <small>{note}</small>
    </div>
  );
}

function ForeshadowingListItem({
  item,
  selected,
  chapterById,
  latestWrittenOrder,
  onClick
}: {
  item: Foreshadowing;
  selected: boolean;
  chapterById: Map<string, ChapterOption>;
  latestWrittenOrder: number;
  onClick: () => void;
}): JSX.Element {
  const risk = getRisk(item, chapterById, latestWrittenOrder);
  const lastOccurrence = [...item.occurrences]
    .sort(
      (left, right) =>
        (chapterById.get(right.chapterId)?.order ?? -1) - (chapterById.get(left.chapterId)?.order ?? -1)
    )[0];

  return (
    <button
      className={`foreshadowing-list-card status-${item.status}${selected ? ' selected' : ''}`}
      type="button"
      onClick={onClick}
    >
      <div className="foreshadowing-list-title">
        <strong>{item.title}</strong>
        <span>{statusMeta[item.status].label}</span>
      </div>
      <p>{item.summary || item.description || '尚未补充伏笔说明'}</p>
      <div className="foreshadowing-list-tags">
        <span>{importanceLabels[item.importance]}</span>
        <span>{typeLabels[item.type]}</span>
        <span className={`risk-${risk.tone}`}>{risk.label}</span>
      </div>
      <div className="foreshadowing-list-foot">
        <span>
          最近：{lastOccurrence ? chapterById.get(lastOccurrence.chapterId)?.label ?? '章节已删除' : '尚未出现'}
        </span>
        <Progress percent={statusMeta[item.status].progress} showInfo={false} size="small" />
      </div>
    </button>
  );
}

function ForeshadowingBoard({
  items,
  onSelect
}: {
  items: Foreshadowing[];
  onSelect: (id: string) => void;
}): JSX.Element {
  const columns: Array<{ statuses: ForeshadowingStatus[]; label: string }> = [
    { statuses: ['idea', 'pending'], label: '准备埋设' },
    { statuses: ['planted'], label: '已经埋下' },
    { statuses: ['developing'], label: '持续推进' },
    { statuses: ['pending_recovery'], label: '等待回收' },
    { statuses: ['recovered', 'abandoned'], label: '已经结束' }
  ];

  return (
    <div className="foreshadowing-board">
      {columns.map((column) => {
        const columnItems = items.filter((item) => column.statuses.includes(item.status));
        return (
          <section key={column.label}>
            <header>
              <strong>{column.label}</strong>
              <span>{columnItems.length}</span>
            </header>
            <div>
              {columnItems.map((item) => (
                <button key={item.id} type="button" onClick={() => onSelect(item.id)}>
                  <span className={`foreshadowing-status-dot status-${item.status}`} />
                  <strong>{item.title}</strong>
                  <small>{typeLabels[item.type]} · {importanceLabels[item.importance]}</small>
                </button>
              ))}
              {columnItems.length === 0 ? <p>暂无伏笔</p> : null}
            </div>
          </section>
        );
      })}
    </div>
  );
}

function getRisk(
  item: Foreshadowing,
  chapterById: Map<string, ChapterOption>,
  latestWrittenOrder: number
): { label: string; tone: 'none' | 'low' | 'warning' | 'danger' | 'success'; description: string } {
  if (item.status === 'recovered') {
    return { label: '已闭环', tone: 'success', description: '这条伏笔已经完成回收。' };
  }
  if (item.status === 'abandoned') {
    return { label: '已废弃', tone: 'none', description: '这条伏笔不会继续参与后续剧情。' };
  }
  if (!item.targetChapterId) {
    return { label: '未设目标', tone: 'none', description: '设置预计回收章节后，可以获得进度风险提示。' };
  }

  const target = chapterById.get(item.targetChapterId);
  if (!target) {
    return { label: '目标失效', tone: 'danger', description: '预计回收章节已不存在，请重新选择。' };
  }
  if (latestWrittenOrder < 0) {
    return { label: '尚未开写', tone: 'low', description: `计划在 ${target.label} 回收。` };
  }

  const gap = target.order - latestWrittenOrder;
  if (gap < 0) {
    return { label: '已经逾期', tone: 'danger', description: `已经写过计划回收位置 ${Math.abs(gap)} 章。` };
  }
  if (gap <= 3) {
    return { label: '接近回收', tone: 'warning', description: `距离计划回收位置还有 ${gap} 章。` };
  }
  return { label: '节奏正常', tone: 'low', description: `距离计划回收位置还有 ${gap} 章。` };
}
