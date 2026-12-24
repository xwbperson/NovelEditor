import { SearchReady } from '../features/writing/useSearchFocus';
import { PlotLinks } from '../features/plot/PlotLinks';
import { usePlot } from '../features/plot/context';
import { useForeshadowingForm, type ForeshadowingFormValue } from '../features/foreshadowing/useForeshadowingForm';
import { useEffect, useMemo, useState } from 'react';
import { App, Button, Empty, Form, Input, Progress, Segmented, Select, Space, Tag, Typography } from 'antd';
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
  ForeshadowingOccurrence,
  ForeshadowingOccurrenceRole,
  ForeshadowingStatus,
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

type OccurrenceDraft = {
  chapterId?: string;
  role: ForeshadowingOccurrenceRole;
  note: string;
};

import {
  type ChapterOption,
  statusOptions,
  statusMeta,
  typeOptions,
  typeLabels,
  importanceOptions,
  visibilityOptions,
  occurrenceRoleOptions,
  occurrenceRoleLabels,
  createOccurrenceId,
  Stat,
  ForeshadowingListItem,
  ForeshadowingBoard,
  getRisk
} from '../features/foreshadowing/Board';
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
  const { plot, navigate, attempt, run } = usePlot();
  const [lineFilter, setLineFilter] = useState('');
  const [importanceFilter, setImportanceFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState<ForeshadowingStatus | 'all' | 'open'>('all');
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
            volumes.slice(0, volumeIndex).reduce((total, item) => total + (item.chapters?.length ?? 0), 0) +
            chapterIndex,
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
    () =>
      chapters.reduce((latest, chapter) => (chapter.wordCount > 0 ? Math.max(latest, chapter.order) : latest), -1),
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
      if (importanceFilter && item.importance !== importanceFilter) return false;
      if (
        lineFilter &&
        !plot.edges.some(
          (edge) =>
            edge.from.kind === 'line' &&
            edge.from.id === lineFilter &&
            edge.to.kind === 'foreshadowing' &&
            edge.to.id === item.id
        )
      )
        return false;
      if (statusFilter === 'open' && ['recovered', 'abandoned'].includes(item.status)) return false;
      if (statusFilter !== 'open' && statusFilter !== 'all' && item.status !== statusFilter) {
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
  }, [items, query, statusFilter, lineFilter, importanceFilter, plot.edges]);

  const createForeshadowing = async (): Promise<void> => {
    try {
      await autosave.flush();
    } catch {
      return;
    }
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

  const autosave = useForeshadowingForm(projectId, selected, form, setItems, setSaving, setOccurrences);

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
    try {
      await autosave.flush();
    } catch {
      return;
    }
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
    try {
      await autosave.flush();
    } catch {
      return;
    }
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
            onChange={(value) => void autosave.run(() => setViewMode(value as 'manage' | 'board'))}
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
          <Button onClick={() => void createForeshadowing()} icon={<PlusOutlined />}>
            创建第一条伏笔
          </Button>
        </div>
      ) : (
        <>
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
              showSearch
              optionFilterProp="label"
              value={lineFilter}
              onChange={setLineFilter}
              options={[
                { value: '', label: '全部剧情线' },
                ...plot.lines.map((l) => ({ value: l.id, label: l.title }))
              ]}
            />
            <Select
              value={importanceFilter}
              onChange={setImportanceFilter}
              options={[{ value: '', label: '全部重要度' }, ...importanceOptions]}
            />
            <Select
              value={statusFilter}
              options={[{ value: 'all', label: '全部状态' }, { value: 'open', label: '未回收' }, ...statusOptions]}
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

              <section className="foreshadowing-detail-panel" data-result-id={selected?.id}>
                <SearchReady type="foreshadowing" id={selected?.id} />
                {selected ? (
                  <>
                    <div className="foreshadowing-detail-heading">
                      <div>
                        <span className={`foreshadowing-status-dot status-${selected.status}`} />
                        <Typography.Title level={3}>{selected.title}</Typography.Title>
                      </div>
                      <Space>
                        <small>{autosave.text}</small>
                        <Button
                          type="primary"
                          icon={<SaveOutlined />}
                          loading={saving}
                          onClick={() => void autosave.run()}
                        >
                          保存
                        </Button>
                        <Button danger icon={<DeleteOutlined />} onClick={deleteForeshadowing}>
                          删除
                        </Button>
                      </Space>
                    </div>

                    <div className="foreshadowing-detail-scroll">
                      <PlotLinks
                        key={selected.id}
                        source={{ kind: 'foreshadowing', id: selected.id }}
                        title={selected.title}
                      />
                      <div className="plot-level">
                        预计埋设
                        <Select
                          allowClear
                          showSearch
                          optionFilterProp="label"
                          placeholder="选择计划埋设章节"
                          value={plot.planting[selected.id]}
                          options={chapters.map((c) => ({ value: c.id, label: c.label }))}
                          onChange={(chapter) =>
                            void attempt(() => run({ op: 'plant', clue: selected.id, chapter }))
                          }
                        />
                      </div>
                      <div className="plot-comparison">
                        <span>预计回收　{chapterById.get(selected.targetChapterId ?? '')?.label || '未指定'}</span>
                        <span>阶段揭示　{occurrences.filter((o) => o.role === 'reveal').length} 次</span>
                        <span>
                          实际回收　
                          {occurrences
                            .filter((o) => o.role === 'recover')
                            .map((o) => chapterById.get(o.chapterId)?.label)
                            .join('、') || '尚未回收'}
                        </span>
                      </div>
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
                          <Form.Item
                            name="title"
                            label="伏笔名称"
                            rules={[{ required: true, message: '请输入伏笔名称' }]}
                          >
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
                      <Tag className={`foreshadowing-risk risk-${risk?.tone ?? 'none'}`}>
                        {risk?.label ?? '未评估'}
                      </Tag>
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
                              <article
                                className={`foreshadowing-occurrence role-${occurrence.role}`}
                                key={occurrence.id}
                              >
                                <span className="foreshadowing-occurrence-index">{index + 1}</span>
                                <div>
                                  <Tag>{occurrenceRoleLabels[occurrence.role]}</Tag>
                                  <button
                                    type="button"
                                    title={plot.anchors[occurrence.id]?.quote}
                                    onClick={() =>
                                      void navigate(
                                        { kind: 'chapter', id: occurrence.chapterId },
                                        plot.anchors[occurrence.id]
                                      )
                                    }
                                  >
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
        </>
      )}
    </section>
  );
}
