import { SearchReady } from '../features/writing/useSearchFocus';
import { useRestoreDraft } from '../features/recovery/useFormJournal';
import { panels, useStudio } from '../features/writing/studio';
import { ChapterPlan } from '../features/writing/ChapterPlan';
import { usePlot } from '../features/plot/context';
import { ChapterPlot } from '../features/plot/PlotPage';
import { BindOccurrence } from '../features/plot/PlotExtras';
import { PlotLinks } from '../features/plot/PlotLinks';
import { ChapterIdeas } from '../features/creation/ChapterIdeas';
import { useSectionSave } from '../features/writing/useSectionSave';
import { useEffect, useMemo, useState, useRef } from 'react';
import { App, Button, Empty, Input, Select, Space, Spin, Tag, Typography } from 'antd';
import { BulbOutlined, DeleteOutlined, PlusOutlined, ReloadOutlined, SaveOutlined } from '@ant-design/icons';
import type {
  ApiResult,
  ChapterContext,
  CharacterProfile,
  Foreshadowing,
  ForeshadowingOccurrenceRole,
  ForeshadowingStatus,
  OutlineNode,
  TimelineEvent,
  VolumeSummary
} from '@shared/types/api';
import { chapterDistance } from '@shared/utils/foreshadowing';
import { chapterDisplayTitle, volumeDisplayTitle } from '@shared/utils/numbering';

type RightContextPanelProps = {
  flushBody: () => Promise<void>;
  ideaRevision: number;
  onInsertIdea: (content: string) => void;
  projectId: string;
  chapterId: string;
  onOpenCharacter: (characterId: string) => void;
  onOpenOutline: (nodeId: string) => void;
  onOpenTimeline: (eventId: string) => void;
  onOpenForeshadowing: (foreshadowingId: string) => void;
  volumes: VolumeSummary[];
};

type ChapterOption = {
  id: string;
  label: string;
  order: number;
};

type ForeshadowingReminder = {
  foreshadowing: Foreshadowing;
  tone: 'warning' | 'danger';
  text: string;
};

const occurrenceRoleOptions: Array<{ value: ForeshadowingOccurrenceRole; label: string }> = [
  { value: 'plant', label: '埋设' },
  { value: 'hint', label: '暗示' },
  { value: 'develop', label: '推进' },
  { value: 'reveal', label: '阶段揭示' },
  { value: 'recover', label: '最终回收' }
];

const occurrenceRoleLabels: Record<ForeshadowingOccurrenceRole, string> = {
  plant: '埋设',
  hint: '暗示',
  develop: '推进',
  reveal: '阶段揭示',
  recover: '最终回收'
};

const foreshadowingStatusLabels: Record<ForeshadowingStatus, string> = {
  idea: '想法',
  pending: '待埋设',
  planted: '已埋设',
  developing: '推进中',
  pending_recovery: '待回收',
  recovered: '已回收',
  abandoned: '已废弃'
};

function unwrap<T>(result: ApiResult<T>): T {
  if (!result.ok) {
    throw new Error(result.error.message);
  }

  return result.data;
}

async function fetchContextData(projectId: string, chapterId: string) {
  return unwrap(await window.novelWorkshop.context.get({ projectId, chapterId }));
}

function sameIdSet(left: string[], right: string[]): boolean {
  if (left.length !== right.length) {
    return false;
  }

  const rightIds = new Set(right);
  return left.every((id) => rightIds.has(id));
}

export function RightContextPanel({
  flushBody,
  ideaRevision,
  onInsertIdea,
  projectId,
  chapterId,
  onOpenCharacter,
  onOpenOutline,
  onOpenTimeline,
  onOpenForeshadowing,
  volumes
}: RightContextPanelProps): JSX.Element {
  const { message } = App.useApp();
  const { panel, setPanel } = useStudio();
  const { plot, refresh: refreshPlot, flush, attempt } = usePlot();
  const [context, setContext] = useState<ChapterContext>();
  const [characters, setCharacters] = useState<CharacterProfile[]>([]);
  const [outlineNodes, setOutlineNodes] = useState<OutlineNode[]>([]);
  const [timelineEvents, setTimelineEvents] = useState<TimelineEvent[]>([]);
  const [foreshadowings, setForeshadowings] = useState<Foreshadowing[]>([]);
  const [note, setNote] = useState('');
  const [selectedCharacterIds, setSelectedCharacterIds] = useState<string[]>([]);
  const [selectedOutlineNodeIds, setSelectedOutlineNodeIds] = useState<string[]>([]);
  const [selectedTimelineEventIds, setSelectedTimelineEventIds] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [savingNote, setSavingNote] = useState(false);
  const [savingLinks, setSavingLinks] = useState(false);
  const [selectedForeshadowingId, setSelectedForeshadowingId] = useState<string>();
  const [occurrenceRole, setOccurrenceRole] = useState<ForeshadowingOccurrenceRole>('develop');
  const [occurrenceNote, setOccurrenceNote] = useState('');
  const [newForeshadowingTitle, setNewForeshadowingTitle] = useState('');
  const [newForeshadowingRole, setNewForeshadowingRole] = useState<ForeshadowingOccurrenceRole>('plant');
  const [newForeshadowingNote, setNewForeshadowingNote] = useState('');
  const [savingForeshadowingId, setSavingForeshadowingId] = useState<string>();

  const applyData = (context: ChapterContext): void => {
    setContext(context);
    setNote(context.note);
    setSelectedCharacterIds(context.characters.map((character) => character.id));
    setSelectedOutlineNodeIds(context.outlineNodes.map((node) => node.id));
    setSelectedTimelineEventIds(context.timelineEvents.map((event) => event.id));
    setSelectedForeshadowingId(undefined);
    setOccurrenceRole('develop');
    setOccurrenceNote('');
    setNewForeshadowingTitle('');
    setNewForeshadowingRole('plant');
    setNewForeshadowingNote('');
  };

  const fetched = useRef(new Set<number>());
  const [refreshLists, setRefreshLists] = useState(0);
  const [listsReady, setListsReady] = useState(0);
  useEffect(() => {
    if (loading || panel < 1 || panel > 3) return;
    if (fetched.current.has(panel)) {
      setListsReady(panel);
      return;
    }
    let active = true;
    const api = window.novelWorkshop;
    const fetchLists = async () => {
      if (panel === 1) {
        const [outline, timeline] = await Promise.all([api.outline.list(projectId), api.timeline.list(projectId)]);
        if (!active) return;
        setOutlineNodes(unwrap(outline));
        setTimelineEvents(unwrap(timeline));
      } else if (panel === 2) {
        const result = await api.character.list(projectId);
        if (!active) return;
        setCharacters(unwrap(result));
      } else {
        const result = await api.foreshadowing.list(projectId);
        if (!active) return;
        setForeshadowings(unwrap(result));
      }
      fetched.current.add(panel);
      setListsReady(panel);
    };
    void fetchLists().catch((error) => {
      if (active) {
        setListsReady(-panel);
        message.error(error.message);
      }
    });
    return () => {
      active = false;
    };
  }, [loading, panel, projectId, chapterId, refreshLists, message]);

  const load = async (): Promise<void> => {
    fetched.current.clear();
    setListsReady(0);
    setRefreshLists((n) => n + 1);
    setLoading(true);
    try {
      applyData(await fetchContextData(projectId, chapterId));
    } catch (error) {
      message.error(error instanceof Error ? error.message : '章节上下文加载失败');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    let active = true;
    setLoading(true);

    void fetchContextData(projectId, chapterId)
      .then((data) => {
        if (active) {
          applyData(data);
        }
      })
      .catch((error) => {
        if (active) {
          message.error(error instanceof Error ? error.message : '章节上下文加载失败');
        }
      })
      .finally(() => {
        if (active) {
          setLoading(false);
        }
      });

    return () => {
      active = false;
    };
  }, [projectId, chapterId, message]);

  const characterOptions = useMemo(
    () =>
      characters.map((character) => ({
        value: character.id,
        label: character.alias ? `${character.name} / ${character.alias}` : character.name
      })),
    [characters]
  );

  const outlineOptions = useMemo(
    () =>
      outlineNodes.map((node) => ({
        value: node.id,
        label: node.title
      })),
    [outlineNodes]
  );

  const timelineOptions = useMemo(
    () =>
      timelineEvents.map((event) => ({
        value: event.id,
        label: event.storyTimeLabel ? `${event.storyTimeLabel} / ${event.title}` : event.title
      })),
    [timelineEvents]
  );

  const chapterOptions = useMemo<ChapterOption[]>(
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
            chapterIndex
        }))
      ),
    [volumes]
  );
  const chapterOrder = useMemo(
    () => new Map(chapterOptions.map((chapter) => [chapter.id, chapter.order])),
    [chapterOptions]
  );
  const chapterLabelById = useMemo(
    () => new Map(chapterOptions.map((chapter) => [chapter.id, chapter.label])),
    [chapterOptions]
  );
  const currentForeshadowings = useMemo(
    () =>
      foreshadowings.flatMap((foreshadowing) => {
        const occurrence = foreshadowing.occurrences.find((item) => item.chapterId === chapterId);
        return occurrence ? [{ foreshadowing, occurrence }] : [];
      }),
    [chapterId, foreshadowings]
  );
  const foreshadowingReminders = useMemo(
    () => buildForeshadowingReminders(foreshadowings, chapterId, chapterOrder),
    [chapterId, chapterOrder, foreshadowings]
  );
  const availableForeshadowingOptions = useMemo(
    () =>
      foreshadowings
        .filter((item) => item.status !== 'abandoned')
        .map((item) => ({
          value: item.id,
          label: `${item.title} / ${foreshadowingStatusLabels[item.status]}`
        })),
    [foreshadowings]
  );

  const savedCharacterIds = context?.characters.map((character) => character.id) ?? [];
  const savedOutlineNodeIds = context?.outlineNodes.map((node) => node.id) ?? [];
  const savedTimelineEventIds = context?.timelineEvents.map((event) => event.id) ?? [];
  const noteDirty = Boolean(context && note !== context.note);
  const linksDirty = Boolean(
    context &&
    (!sameIdSet(selectedCharacterIds, savedCharacterIds) ||
      !sameIdSet(selectedOutlineNodeIds, savedOutlineNodeIds) ||
      !sameIdSet(selectedTimelineEventIds, savedTimelineEventIds))
  );

  const notes = useSectionSave(chapterId, '本章备注', async (latest) => {
    setSavingNote(true);
    try {
      const result = await window.novelWorkshop.context.updateNote({ projectId, chapterId, content: note });
      const savedNote = unwrap(result).content;
      setContext((current) => (current ? { ...current, note: savedNote } : current));
      if (latest()) setNote(savedNote);
    } finally {
      setSavingNote(false);
    }
  });

  useRestoreDraft<{ note: string }>('本章备注', loading ? undefined : chapterId, (v) => {
    setNote(v.note);
    notes.stage(v);
  });
  const links = useSectionSave(chapterId, '章节关联', async (latest) => {
    setSavingLinks(true);
    try {
      const result = await window.novelWorkshop.context.updateLinks({
        projectId,
        chapterId,
        characterIds: selectedCharacterIds,
        outlineNodeIds: selectedOutlineNodeIds,
        timelineEventIds: selectedTimelineEventIds
      });
      const savedContext = unwrap(result);
      if (latest()) setContext((previous) => ({ ...savedContext, note: previous?.note ?? savedContext.note }));
    } finally {
      setSavingLinks(false);
    }
  });

  const saveForeshadowing = async (
    foreshadowing: Foreshadowing,
    role: ForeshadowingOccurrenceRole,
    note: string,
    remove = false
  ): Promise<boolean> => {
    setSavingForeshadowingId(foreshadowing.id);
    try {
      const existingOccurrence = foreshadowing.occurrences.find((item) => item.chapterId === chapterId);
      if (remove && !existingOccurrence) {
        return true;
      }
      const result =
        remove && existingOccurrence
          ? await window.novelWorkshop.foreshadowing.deleteOccurrence({
              projectId,
              foreshadowingId: foreshadowing.id,
              occurrenceId: existingOccurrence.id
            })
          : await window.novelWorkshop.foreshadowing.upsertOccurrence({
              projectId,
              foreshadowingId: foreshadowing.id,
              occurrenceId: existingOccurrence?.id,
              chapterId,
              role,
              note
            });
      const saved = unwrap(result);
      refreshPlot();
      setForeshadowings((current) => current.map((item) => (item.id === saved.id ? saved : item)));
      return true;
    } catch (error) {
      message.error(error instanceof Error ? error.message : '伏笔章节记录保存失败');
      return false;
    } finally {
      setSavingForeshadowingId(undefined);
    }
  };

  const addExistingForeshadowing = async (): Promise<void> => {
    const foreshadowing = foreshadowings.find((item) => item.id === selectedForeshadowingId);
    if (!foreshadowing) {
      message.warning('请选择要关联的伏笔');
      return;
    }

    if (await saveForeshadowing(foreshadowing, occurrenceRole, occurrenceNote)) {
      setSelectedForeshadowingId(undefined);
      setOccurrenceRole('develop');
      setOccurrenceNote('');
      message.success('本章伏笔记录已保存');
    }
  };

  const createForeshadowingFromChapter = async (): Promise<void> => {
    const title = newForeshadowingTitle.trim();
    if (!title) {
      message.warning('请输入伏笔名称');
      return;
    }

    setSavingForeshadowingId('new');
    let createdId: string | undefined;
    try {
      const created = unwrap(
        await window.novelWorkshop.foreshadowing.create({
          projectId,
          title
        })
      );
      createdId = created.id;
      const saved = unwrap(
        await window.novelWorkshop.foreshadowing.upsertOccurrence({
          projectId,
          foreshadowingId: created.id,
          chapterId,
          role: newForeshadowingRole,
          note: newForeshadowingNote
        })
      );
      setForeshadowings((current) => [saved, ...current]);
      setNewForeshadowingTitle('');
      setNewForeshadowingRole('plant');
      setNewForeshadowingNote('');
      message.success('伏笔已创建并关联本章');
    } catch (error) {
      if (createdId) {
        await window.novelWorkshop.foreshadowing.delete({
          projectId,
          foreshadowingId: createdId
        });
      }
      message.error(error instanceof Error ? error.message : '伏笔创建失败');
    } finally {
      setSavingForeshadowingId(undefined);
    }
  };

  return (
    <div className="context-panel">
      <div className="chapter-context-tools">
        <nav className="panel-tabs" aria-label="章节资料">
          {panels.map((label, i) => (
            <button key={label} aria-pressed={panel === i} onClick={() => setPanel(i)}>
              {label}
              {i === 3 && foreshadowingReminders.length ? ' · ' + foreshadowingReminders.length : ''}
            </button>
          ))}
        </nav>
        <Button
          type="text"
          size="small"
          aria-label="刷新章节资料"
          title="刷新章节资料"
          icon={<ReloadOutlined />}
          onClick={() =>
            void attempt(async () => {
              await flush();
              await load();
              refreshPlot();
            })
          }
        />
      </div>
      {loading ? (
        <div className="context-loading">
          <Spin />
        </div>
      ) : (
        <div className="context-panel-body">
          {panel >= 1 && panel <= 3 && listsReady !== panel && (
            <div className="context-loading">
              {listsReady === -panel ? (
                <Button onClick={() => setRefreshLists((n) => n + 1)}>重新读取资料</Button>
              ) : (
                <Spin />
              )}
            </div>
          )}
          <div className="panel-items" hidden={panel !== 1 || listsReady !== 1}>
            <ChapterPlot id={chapterId} />
          </div>
          <div className="panel-items" hidden={panel !== 0}>
            <ChapterPlan chapterId={chapterId} flushBody={flushBody} />
            {context?.outlineNodes.map((node) => (
              <details className="plot-outline-brief" key={node.id}>
                <summary>
                  {plot.levels[node.id] || '大纲'} · {node.title}
                </summary>
                <p>{node.content || '尚无说明'}</p>
                <Button size="small" onClick={() => onOpenOutline(node.id)}>
                  查看大纲
                </Button>
              </details>
            ))}
          </div>
          <section hidden={panel !== 5} className="context-section chapter-notes" data-result-id={chapterId}>
            <SearchReady type="note" id={chapterId} />
            <div className="context-section-head">
              <Typography.Text strong>本章备注</Typography.Text>
              <small>{notes.text}</small>
              <Button
                size="small"
                type="primary"
                icon={<SaveOutlined />}
                loading={savingNote}
                disabled={!noteDirty}
                onClick={() => void notes.run()}
              >
                保存
              </Button>
            </div>
            <Input.TextArea
              value={note}
              rows={8}
              placeholder="记录本章要点、写作提醒、临时想法"
              onChange={(event) => {
                setNote(event.target.value);
                notes.stage({ note: event.target.value });
              }}
            />
          </section>

          <div className="panel-items" hidden={panel !== 4}>
            {panel === 4 && (
              <ChapterIdeas
                projectId={projectId}
                chapterId={chapterId}
                insert={onInsertIdea}
                revision={ideaRevision}
              />
            )}
          </div>
          <section
            hidden={panel !== 3 || listsReady !== 3}
            className="context-section context-foreshadowing-section"
          >
            <div className="context-section-head">
              <Space size={6}>
                <BulbOutlined />
                <Typography.Text strong>本章伏笔</Typography.Text>
              </Space>
              <Typography.Text type="secondary">{currentForeshadowings.length} 条</Typography.Text>
            </div>

            {foreshadowings
              .filter(
                (f) =>
                  plot.planting[f.id] === chapterId &&
                  !['recovered', 'abandoned'].includes(f.status) &&
                  !f.occurrences.some((o) => o.role === 'plant')
              )
              .map((f) => (
                <div key={f.id} className="plot-plant">
                  <span>本章拟埋设 · {f.title}</span>
                  {f.occurrences.some((o) => o.chapterId === chapterId) ? (
                    <Button size="small" onClick={() => onOpenForeshadowing(f.id)}>
                      已有记录，查看
                    </Button>
                  ) : (
                    <Button
                      size="small"
                      loading={savingForeshadowingId === f.id}
                      onClick={() => void saveForeshadowing(f, 'plant', '')}
                    >
                      确认埋设
                    </Button>
                  )}
                </div>
              ))}
            {foreshadowingReminders.length > 0 ? (
              <div className="context-foreshadowing-reminders">
                {foreshadowingReminders.slice(0, 3).map((reminder) => (
                  <button
                    key={reminder.foreshadowing.id}
                    className={`context-foreshadowing-reminder tone-${reminder.tone}`}
                    type="button"
                    onClick={() => onOpenForeshadowing(reminder.foreshadowing.id)}
                  >
                    <strong>{reminder.foreshadowing.title}</strong>
                    <span>{reminder.text}</span>
                  </button>
                ))}
              </div>
            ) : null}

            {currentForeshadowings.length > 0 ? (
              <div className="context-foreshadowing-list">
                {currentForeshadowings.map(({ foreshadowing, occurrence }) => (
                  <article className={`context-foreshadowing-card role-${occurrence.role}`} key={foreshadowing.id}>
                    <div className="context-foreshadowing-card-head">
                      <button type="button" onClick={() => onOpenForeshadowing(foreshadowing.id)}>
                        {foreshadowing.title}
                      </button>
                      <Button
                        type="text"
                        danger
                        size="small"
                        icon={<DeleteOutlined />}
                        loading={savingForeshadowingId === foreshadowing.id}
                        aria-label="移除本章伏笔记录"
                        onClick={() =>
                          void saveForeshadowing(foreshadowing, occurrence.role, occurrence.note, true)
                        }
                      />
                    </div>
                    <div className="context-foreshadowing-card-meta">
                      <Tag>{foreshadowingStatusLabels[foreshadowing.status]}</Tag>
                      <Select
                        size="small"
                        value={occurrence.role}
                        options={occurrenceRoleOptions}
                        disabled={savingForeshadowingId === foreshadowing.id}
                        onChange={(role) => void saveForeshadowing(foreshadowing, role, occurrence.note)}
                      />
                    </div>
                    <BindOccurrence id={occurrence.id} />
                    <p>{occurrence.note || `本章标记为“${occurrenceRoleLabels[occurrence.role]}”`}</p>
                  </article>
                ))}
              </div>
            ) : (
              <div className="context-foreshadowing-empty">本章还没有伏笔记录</div>
            )}

            <div className="context-foreshadowing-draft">
              <Typography.Text type="secondary">关联已有伏笔</Typography.Text>
              <Select
                showSearch
                allowClear
                optionFilterProp="label"
                placeholder="选择伏笔"
                value={selectedForeshadowingId}
                options={availableForeshadowingOptions}
                onChange={setSelectedForeshadowingId}
              />
              <div className="context-foreshadowing-draft-row">
                <Select value={occurrenceRole} options={occurrenceRoleOptions} onChange={setOccurrenceRole} />
                <Button
                  icon={<PlusOutlined />}
                  loading={Boolean(savingForeshadowingId)}
                  onClick={() => void addExistingForeshadowing()}
                >
                  关联
                </Button>
              </div>
              <Input.TextArea
                rows={2}
                maxLength={500}
                value={occurrenceNote}
                placeholder="可选：记录本章怎样埋设、推进或回收"
                onChange={(event) => setOccurrenceNote(event.target.value)}
              />
            </div>

            <div className="context-foreshadowing-draft">
              <Typography.Text type="secondary">从本章新建伏笔</Typography.Text>
              <Input
                maxLength={120}
                value={newForeshadowingTitle}
                placeholder="输入伏笔名称"
                onChange={(event) => setNewForeshadowingTitle(event.target.value)}
                onPressEnter={() => void createForeshadowingFromChapter()}
              />
              <Select
                value={newForeshadowingRole}
                options={occurrenceRoleOptions}
                onChange={setNewForeshadowingRole}
              />
              <Input.TextArea
                rows={2}
                maxLength={500}
                value={newForeshadowingNote}
                placeholder="可选：记录这条伏笔在本章的具体作用"
                onChange={(event) => setNewForeshadowingNote(event.target.value)}
              />
              <Button
                type="primary"
                icon={<PlusOutlined />}
                loading={savingForeshadowingId === 'new'}
                onClick={() => void createForeshadowingFromChapter()}
              >
                新建并关联本章
              </Button>
            </div>
          </section>

          <section hidden={(panel !== 1 && panel !== 2) || listsReady !== panel} className="context-section">
            <div className="context-section-head">
              <Typography.Text strong>关联资料</Typography.Text>
              <small>{links.text}</small>
              <Button
                size="small"
                type="primary"
                icon={<SaveOutlined />}
                loading={savingLinks}
                disabled={!linksDirty}
                onClick={() => void links.run()}
              >
                保存
              </Button>
            </div>

            <div hidden={panel !== 2}>
              <PlotLinks compact source={{ kind: 'chapter', id: chapterId }} />
              <div className="context-field">
                <Typography.Text type="secondary">出场角色</Typography.Text>
                <Select
                  mode="multiple"
                  allowClear
                  showSearch
                  maxTagCount="responsive"
                  optionFilterProp="label"
                  placeholder="选择本章出场的角色，提及请用上方关联"
                  value={selectedCharacterIds}
                  options={characterOptions}
                  onChange={(ids) => {
                    setSelectedCharacterIds(ids);
                    links.stage({ selectedCharacterIds: ids, selectedOutlineNodeIds, selectedTimelineEventIds });
                  }}
                />
              </div>
            </div>
            <div hidden={panel !== 1} className="context-field">
              <Typography.Text type="secondary">大纲</Typography.Text>
              <Select
                mode="multiple"
                allowClear
                showSearch
                maxTagCount="responsive"
                optionFilterProp="label"
                placeholder="选择本章对应的大纲节点"
                value={selectedOutlineNodeIds}
                options={outlineOptions}
                onChange={(ids) => {
                  setSelectedOutlineNodeIds(ids);
                  links.stage({ selectedCharacterIds, selectedOutlineNodeIds: ids, selectedTimelineEventIds });
                }}
              />
            </div>

            <div hidden={panel !== 1} className="context-field">
              <Typography.Text type="secondary">时间线</Typography.Text>
              <Select
                mode="multiple"
                allowClear
                showSearch
                maxTagCount="responsive"
                optionFilterProp="label"
                placeholder="选择本章涉及的时间线事件"
                value={selectedTimelineEventIds}
                options={timelineOptions}
                onChange={(ids) => {
                  setSelectedTimelineEventIds(ids);
                  links.stage({ selectedCharacterIds, selectedOutlineNodeIds, selectedTimelineEventIds: ids });
                }}
              />
            </div>

            {context &&
            context.characters.length + context.outlineNodes.length + context.timelineEvents.length > 0 ? (
              <div className="context-linked-list">
                <Typography.Text type="secondary">已关联资料</Typography.Text>
                <Space size={[6, 6]} wrap>
                  {panel === 2 &&
                    context.characters.map((character) => (
                      <Button key={character.id} size="small" onClick={() => onOpenCharacter(character.id)}>
                        {character.name}
                      </Button>
                    ))}
                  {panel === 1 &&
                    context.outlineNodes.map((node) => (
                      <Button key={node.id} size="small" onClick={() => onOpenOutline(node.id)}>
                        {node.title}
                      </Button>
                    ))}
                  {panel === 1 &&
                    context.timelineEvents.map((event) => (
                      <Button key={event.id} size="small" onClick={() => onOpenTimeline(event.id)}>
                        {event.title}
                      </Button>
                    ))}
                </Space>
              </div>
            ) : null}

            {(panel === 2 ? characters.length : outlineNodes.length + timelineEvents.length) === 0 ? (
              <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="先在大纲、角色、时间线里建立资料" />
            ) : null}
          </section>
        </div>
      )}
    </div>
  );
}

function buildForeshadowingReminders(
  foreshadowings: Foreshadowing[],
  currentChapterId: string,
  chapterOrder: Map<string, number>
): ForeshadowingReminder[] {
  const currentOrder = chapterOrder.get(currentChapterId);
  if (currentOrder === undefined) {
    return [];
  }

  return foreshadowings
    .flatMap<ForeshadowingReminder>((foreshadowing) => {
      if (foreshadowing.status === 'recovered' || foreshadowing.status === 'abandoned') {
        return [];
      }

      if (foreshadowing.targetChapterId) {
        const distance = chapterDistance(currentChapterId, foreshadowing.targetChapterId, chapterOrder);
        if (distance !== undefined && distance < 0) {
          return [
            {
              foreshadowing,
              tone: 'danger',
              text: `计划回收位置已经过去 ${Math.abs(distance)} 章`
            }
          ];
        }
        if (distance !== undefined && distance <= 3) {
          return [
            {
              foreshadowing,
              tone: 'warning',
              text: distance === 0 ? '计划在本章回收' : `距离计划回收还有 ${distance} 章`
            }
          ];
        }
      }

      const lastOccurrenceOrder = foreshadowing.occurrences.reduce((latest, occurrence) => {
        const order = chapterOrder.get(occurrence.chapterId);
        return order === undefined || order > currentOrder ? latest : Math.max(latest, order);
      }, -1);
      const inactiveChapterCount = lastOccurrenceOrder < 0 ? 0 : currentOrder - lastOccurrenceOrder;
      if (
        inactiveChapterCount >= 8 &&
        ['planted', 'developing', 'pending_recovery'].includes(foreshadowing.status)
      ) {
        return [
          {
            foreshadowing,
            tone: inactiveChapterCount >= 14 ? 'danger' : 'warning',
            text: `已经 ${inactiveChapterCount} 章没有推进`
          }
        ];
      }

      return [];
    })
    .sort((left, right) => {
      if (left.tone !== right.tone) {
        return left.tone === 'danger' ? -1 : 1;
      }
      const priority = { main: 0, branch: 1, detail: 2 };
      const difference = priority[left.foreshadowing.importance] - priority[right.foreshadowing.importance];
      if (difference) return difference;
      return left.foreshadowing.title.localeCompare(right.foreshadowing.title, 'zh-CN');
    });
}
