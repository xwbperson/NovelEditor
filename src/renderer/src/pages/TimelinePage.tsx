import { SearchReady } from '../features/writing/useSearchFocus';
import { usePlot } from '../features/plot/context';
import { EventExtras } from '../features/plot/PlotExtras';
import { useTimelineForm, type TimelineFormValue } from '../features/timeline/useTimelineForm';
import { useEffect, useMemo, useRef, useState } from 'react';
import { App, Button, Dropdown, Empty, Form, Input, Modal, Select, Space, Typography } from 'antd';
import type { MenuProps } from 'antd';
import {
  AimOutlined,
  DeleteOutlined,
  EnvironmentOutlined,
  EyeInvisibleOutlined,
  EyeOutlined,
  PlusOutlined
} from '@ant-design/icons';
import type { TimelineEvent, TimelineLaneSide, VolumeSummary } from '@shared/types/domain';
import { LinkedChapters } from '../components/LinkedChapters';
import {
  type TimelineLaneLabel,
  MAIN_LANE_ID,
  chapterOptions,
  getEventLinkedChapterIds,
  eventLaneSide,
  eventLaneId,
  defaultBranchName,
  getTimelineBranchName,
  getTimelineLaneName,
  buildBranchSummaries,
  buildTimelineLayout
} from '../features/timeline/layout';

type TimelinePageProps = {
  projectId: string;
  volumes: VolumeSummary[];
  focusEventId?: string;
  onOpenChapter: (chapterId: string) => void;
};

import { useTimelineViewport } from '../features/timeline/useTimelineViewport';
export function TimelinePage({ projectId, volumes, focusEventId, onOpenChapter }: TimelinePageProps): JSX.Element {
  const { message, modal } = App.useApp();
  const [form] = Form.useForm<TimelineFormValue>();
  const [events, setEvents] = useState<TimelineEvent[]>([]);
  const { run: runPlot, attempt, refresh: refreshPlot } = usePlot();
  const [moving, setMoving] = useState<TimelineEvent>();
  const [destination, setDestination] = useState<string>();
  const [side, setSide] = useState<'before' | 'after'>('after');
  const [selectedId, setSelectedId] = useState<string>();
  const [detailEventId, setDetailEventId] = useState<string>();
  const [contextMenuEventId, setContextMenuEventId] = useState<string>();
  const [hiddenLaneIds, setHiddenLaneIds] = useState<Set<string>>(new Set());
  const [editingEventId, setEditingEventId] = useState<string>();
  const [editingTitle, setEditingTitle] = useState('');
  const [editingLaneId, setEditingLaneId] = useState<string>();
  const [editingLaneName, setEditingLaneName] = useState('');
  const eventClickTimerRef = useRef<number | undefined>(undefined);

  const branchSummaries = useMemo(() => buildBranchSummaries(events), [events]);
  const leftBranchSummaries = useMemo(
    () => branchSummaries.filter((branch) => branch.side === 'left'),
    [branchSummaries]
  );
  const rightBranchSummaries = useMemo(
    () => branchSummaries.filter((branch) => branch.side === 'right'),
    [branchSummaries]
  );
  const layout = useMemo(() => buildTimelineLayout(events, hiddenLaneIds), [events, hiddenLaneIds]);
  const detailEvent = useMemo(() => events.find((event) => event.id === detailEventId), [detailEventId, events]);
  const chapters = useMemo(() => chapterOptions(volumes), [volumes]);
  const hasMainEvents = useMemo(
    () => events.some((event) => eventLaneSide(event) === 'main' || eventLaneId(event) === MAIN_LANE_ID),
    [events]
  );

  const load = async (): Promise<TimelineEvent[]> => {
    const result = await window.novelWorkshop.timeline.list(projectId);
    if (result.ok) {
      setEvents(result.data);
      refreshPlot();
      setSelectedId((current) => current ?? result.data[0]?.id);
      return result.data;
    }

    message.error(result.error.message);
    return [];
  };

  useEffect(() => {
    void load();
  }, [projectId]);

  const {
    timelineViewport,
    isPanningTimeline,
    timelineMapRef,
    resetTimelineViewport,
    locateTimelineEvent,
    handleTimelinePointerDown,
    handleTimelinePointerMove,
    stopTimelinePan
  } = useTimelineViewport(projectId, layout, events.length, setContextMenuEventId, setSelectedId);

  useEffect(() => {
    setHiddenLaneIds(new Set());
    setEditingEventId(undefined);
    setEditingTitle('');
    setEditingLaneId(undefined);
    setEditingLaneName('');
  }, [projectId]);

  useEffect(() => {
    return () => {
      if (eventClickTimerRef.current !== undefined) {
        window.clearTimeout(eventClickTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    const branchLaneIds = new Set(branchSummaries.map((branch) => branch.laneId));
    setHiddenLaneIds((current) => {
      const next = new Set(Array.from(current).filter((laneId) => branchLaneIds.has(laneId)));
      const unchanged = next.size === current.size && Array.from(next).every((laneId) => current.has(laneId));
      return unchanged ? current : next;
    });
  }, [branchSummaries]);

  useEffect(() => {
    if (focusEventId) {
      setSelectedId(focusEventId);
      setDetailEventId(focusEventId);
    }
  }, [focusEventId]);

  useEffect(() => {
    if (detailEvent) {
      form.setFieldsValue({
        title: detailEvent.title,
        storyTimeLabel: detailEvent.storyTimeLabel,
        laneName: getTimelineLaneName(detailEvent),
        linkedChapterIds: getEventLinkedChapterIds(detailEvent),
        description: detailEvent.description
      });
    } else {
      form.resetFields();
    }
  }, [detailEvent?.id, form]);

  const openEventDetail = async (event: TimelineEvent): Promise<void> => {
    if (editingEventId === event.id) return;
    try {
      await autosave.flush();
    } catch {
      return;
    }
    setContextMenuEventId(undefined);
    setSelectedId(event.id);
    setDetailEventId(event.id);
  };

  const scheduleOpenEventDetail = (event: TimelineEvent): void => {
    if (eventClickTimerRef.current !== undefined) {
      window.clearTimeout(eventClickTimerRef.current);
    }

    eventClickTimerRef.current = window.setTimeout(() => {
      eventClickTimerRef.current = undefined;
      openEventDetail(event);
    }, 180);
  };

  const cancelScheduledEventDetail = (): void => {
    if (eventClickTimerRef.current !== undefined) {
      window.clearTimeout(eventClickTimerRef.current);
      eventClickTimerRef.current = undefined;
    }
  };

  const toggleBranchVisibility = (laneId: string): void => {
    setHiddenLaneIds((current) => {
      const next = new Set(current);
      if (next.has(laneId)) {
        next.delete(laneId);
      } else {
        next.add(laneId);
      }
      return next;
    });
  };

  const startTitleEdit = (event: TimelineEvent): void => {
    setContextMenuEventId(undefined);
    setDetailEventId(undefined);
    setSelectedId(event.id);
    setEditingEventId(event.id);
    setEditingTitle(event.title);
  };

  const commitEventTitle = async (event: TimelineEvent): Promise<void> => {
    if (editingEventId !== event.id) return;

    const title = editingTitle.trim();
    if (!title) {
      message.warning('事件标题不能为空');
      setEditingTitle(event.title);
      return;
    }

    setEditingEventId(undefined);
    if (title === event.title) return;

    const result = await window.novelWorkshop.timeline.update({
      projectId,
      eventId: event.id,
      title,
      storyTimeLabel: event.storyTimeLabel,
      description: event.description,
      linkedChapterIds: getEventLinkedChapterIds(event),
      laneId: eventLaneId(event),
      laneSide: eventLaneSide(event),
      laneOrder: event.laneOrder,
      laneName: getTimelineLaneName(event),
      anchorEventId: event.anchorEventId ?? null,
      returnEventId: event.returnEventId ?? null
    });

    if (result.ok) {
      setEvents((items) => items.map((item) => (item.id === result.data.id ? result.data : item)));
      setSelectedId(result.data.id);
      message.success('事件标题已更新');
    } else {
      setEditingEventId(event.id);
      setEditingTitle(event.title);
      message.error(result.error.message);
    }
  };

  const startLaneNameEdit = (label: TimelineLaneLabel): void => {
    if (!label.editable) return;

    setContextMenuEventId(undefined);
    setEditingLaneId(label.laneId);
    setEditingLaneName(label.name);
  };

  const commitLaneName = async (label: TimelineLaneLabel): Promise<void> => {
    if (editingLaneId !== label.laneId) return;

    const laneName = editingLaneName.trim();
    if (!laneName) {
      message.warning('线路名称不能为空');
      setEditingLaneName(label.name);
      return;
    }

    setEditingLaneId(undefined);
    if (laneName === label.name) return;

    const laneEvent = events.find((event) => eventLaneId(event) === label.laneId);
    if (!laneEvent) return;

    const result = await window.novelWorkshop.timeline.update({
      projectId,
      eventId: laneEvent.id,
      title: laneEvent.title,
      storyTimeLabel: laneEvent.storyTimeLabel,
      description: laneEvent.description,
      linkedChapterIds: getEventLinkedChapterIds(laneEvent),
      laneId: eventLaneId(laneEvent),
      laneSide: eventLaneSide(laneEvent),
      laneOrder: laneEvent.laneOrder,
      laneName,
      anchorEventId: laneEvent.anchorEventId ?? null,
      returnEventId: laneEvent.returnEventId ?? null
    });

    if (result.ok) {
      if (result.data.laneName !== laneName) {
        message.warning('线路名称还没有写入数据库，请完全退出并重启应用，让主进程完成时间线迁移。');
        return;
      }

      setEvents((items) =>
        items.map((item) =>
          eventLaneId(item) === label.laneId
            ? {
                ...item,
                laneName
              }
            : item
        )
      );
      message.success('线路名称已更新');
    } else {
      setEditingLaneId(label.laneId);
      setEditingLaneName(label.name);
      message.error(result.error.message);
    }
  };

  const locateEventMenu: MenuProps = {
    items:
      layout.mainEvents.length > 0
        ? layout.mainEvents.map((event, index) => ({
            key: event.id,
            label: event.title || `主线事件 ${index + 1}`
          }))
        : [{ key: 'empty', label: '暂无主线事件', disabled: true }],
    onClick: ({ key }) => locateTimelineEvent(String(key))
  };

  const createMainEvent = async (): Promise<void> => {
    const result = await window.novelWorkshop.timeline.create({
      projectId,
      title: '新时间线事件',
      laneId: MAIN_LANE_ID,
      laneSide: 'main',
      laneOrder: 0,
      laneName: defaultBranchName('main', 0)
    });

    if (result.ok) {
      await load();
      setSelectedId(result.data.id);
      setDetailEventId(undefined);
      setEditingEventId(result.data.id);
      setEditingTitle(result.data.title);
    } else {
      message.error(result.error.message);
    }
  };

  const createNextEvent = async (event: TimelineEvent): Promise<void> => {
    const result = await window.novelWorkshop.timeline.create({
      projectId,
      title: '新时间线事件',
      afterEventId: event.id
    });

    if (result.ok) {
      await load();
      setSelectedId(result.data.id);
      setDetailEventId(undefined);
      setEditingEventId(result.data.id);
      setEditingTitle(result.data.title);
    } else {
      message.error(result.error.message);
    }
  };

  const createBranchEvent = async (
    event: TimelineEvent,
    side: Exclude<TimelineLaneSide, 'main'>
  ): Promise<void> => {
    const nextLaneOrder =
      Math.max(
        0,
        ...events
          .filter((item) => eventLaneSide(item) === side)
          .map((item) => Math.max(1, Number(item.laneOrder || 1)))
      ) + 1;
    const result = await window.novelWorkshop.timeline.create({
      projectId,
      title: side === 'left' ? '新左侧支线事件' : '新右侧支线事件',
      laneSide: side,
      laneOrder: nextLaneOrder,
      laneName: defaultBranchName(side, nextLaneOrder),
      anchorEventId: event.id
    });

    if (result.ok) {
      if (eventLaneSide(result.data) !== side || result.data.anchorEventId !== event.id) {
        message.warning('支线数据未写入，请完全退出并重启应用，让主进程完成时间线迁移。');
      }
      await load();
      setSelectedId(result.data.id);
      setDetailEventId(undefined);
      setEditingEventId(result.data.id);
      setEditingTitle(result.data.title);
    } else {
      message.error(result.error.message);
    }
  };

  const setReturnEvent = async (event: TimelineEvent, returnEventId: string | null): Promise<void> => {
    const result = await window.novelWorkshop.timeline.update({
      projectId,
      eventId: event.id,
      title: event.title,
      storyTimeLabel: event.storyTimeLabel,
      description: event.description,
      linkedChapterIds: getEventLinkedChapterIds(event),
      laneId: eventLaneId(event),
      laneSide: eventLaneSide(event),
      laneOrder: event.laneOrder,
      laneName: getTimelineLaneName(event),
      anchorEventId: event.anchorEventId ?? null,
      returnEventId
    });

    if (result.ok) {
      await load();
      setSelectedId(result.data.id);
      message.success(returnEventId ? '已连接回主线' : '已取消回归连接');
    } else {
      message.error(result.error.message);
    }
  };

  const autosave = useTimelineForm(projectId, detailEvent, form, setEvents);

  const closeDetailModal = () => void autosave.run(() => setDetailEventId(undefined));

  const deleteEvent = (event: TimelineEvent): void => {
    modal.confirm({
      title: `删除事件《${event.title}》？`,
      content: '关联到它的支线锚点或回归线会自动清除。',
      okText: '删除',
      okButtonProps: { danger: true },
      cancelText: '取消',
      onOk: async () => {
        await autosave.flush();
        const result = await window.novelWorkshop.timeline.delete({ projectId, eventId: event.id });
        if (result.ok) {
          await load();
          setSelectedId((current) => (current === event.id ? undefined : current));
          setDetailEventId((current) => (current === event.id ? undefined : current));
        } else {
          message.error(result.error.message);
        }
      }
    });
  };

  const eventMenu = (event: TimelineEvent): MenuProps => {
    const isMainEvent = eventLaneSide(event) === 'main';
    const items: NonNullable<MenuProps['items']> = [
      { key: 'lane-info', label: `所在：${getTimelineLaneName(event)}`, disabled: true },
      { type: 'divider' },
      { key: 'move-event', label: '移动事件', disabled: events.length < 2 },
      { key: 'add-next', label: '在下方添加下一事件', icon: <PlusOutlined /> }
    ];

    if (isMainEvent) {
      items.push(
        { key: 'branch-left', label: '向左添加支线', icon: <PlusOutlined /> },
        { key: 'branch-right', label: '向右添加支线', icon: <PlusOutlined /> }
      );
    } else {
      items.push({
        key: 'return-main',
        label: '连接回主线',
        children:
          layout.mainEvents.length > 0
            ? layout.mainEvents.map((mainEvent, index) => ({
                key: `return:${mainEvent.id}`,
                label: mainEvent.title || `主线事件 ${index + 1}`
              }))
            : [{ key: 'return-empty', label: '暂无主线事件', disabled: true }]
      });

      if (event.returnEventId) {
        items.push({ key: 'clear-return', label: '取消回归连接' });
      }
    }

    items.push({ type: 'divider' }, { key: 'delete', label: '删除', danger: true, icon: <DeleteOutlined /> });

    return {
      items,
      onClick: ({ key, domEvent }) => {
        domEvent.stopPropagation();
        setContextMenuEventId(undefined);
        if (key === 'move-event') {
          setDestination(undefined);
          setSide('after');
          setMoving(event);
          return;
        }
        if (key === 'add-next') {
          void createNextEvent(event);
          return;
        }
        if (key === 'branch-left') {
          void createBranchEvent(event, 'left');
          return;
        }
        if (key === 'branch-right') {
          void createBranchEvent(event, 'right');
          return;
        }
        if (key === 'clear-return') {
          void setReturnEvent(event, null);
          return;
        }
        if (String(key).startsWith('return:')) {
          void setReturnEvent(event, String(key).slice('return:'.length));
          return;
        }
        if (key === 'delete') {
          deleteEvent(event);
        }
      }
    };
  };

  const detailReturnTarget = detailEvent?.returnEventId
    ? events.find((event) => event.id === detailEvent.returnEventId)
    : undefined;

  return (
    <section className="workspace-module-pane timeline-page">
      <header className="module-header timeline-page-header">
        <div>
          <Typography.Title level={2}>时间线管理</Typography.Title>
          <Typography.Text type="secondary">按主线、支线和回归关系梳理故事内事件</Typography.Text>
        </div>
        <Button type="primary" icon={<PlusOutlined />} onClick={() => void createMainEvent()}>
          {hasMainEvents ? '追加主线事件' : '新建主线事件'}
        </Button>
      </header>

      <section className="timeline-workspace">
        <div className="timeline-toolbar">
          <div className="timeline-toolbar-main">
            <Typography.Text type="secondary">
              右键节点添加下一事件、分出支线或连接回主线；双击标题快速改名。
            </Typography.Text>
            <Space size={8} wrap>
              <span className="timeline-legend timeline-legend-main">主线</span>
              <span className="timeline-legend timeline-legend-left">左支线</span>
              <span className="timeline-legend timeline-legend-right">右支线</span>
            </Space>
          </div>
        </div>

        {events.length === 0 ? (
          <div className="timeline-empty-state">
            <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="新建主线事件后会在这里生成可视化时间线">
              <Button type="primary" icon={<PlusOutlined />} onClick={() => void createMainEvent()}>
                新建主线事件
              </Button>
            </Empty>
          </div>
        ) : (
          <div
            className={`timeline-map${isPanningTimeline ? ' is-panning' : ''}`}
            ref={timelineMapRef}
            onClick={() => setContextMenuEventId(undefined)}
            onPointerDown={handleTimelinePointerDown}
            onPointerMove={handleTimelinePointerMove}
            onPointerUp={stopTimelinePan}
            onPointerCancel={stopTimelinePan}
          >
            {branchSummaries.length > 0 ? (
              <div className="timeline-branch-panel">
                {[
                  { key: 'left', title: '左支线', items: leftBranchSummaries },
                  { key: 'right', title: '右支线', items: rightBranchSummaries }
                ].map((group) => (
                  <div className="timeline-branch-column" key={group.key}>
                    <div className="timeline-branch-column-title">{group.title}</div>
                    {group.items.length > 0 ? (
                      group.items.map((branch) => {
                        const hidden = hiddenLaneIds.has(branch.laneId);
                        return (
                          <button
                            className={`timeline-branch-chip timeline-branch-chip-${branch.side}${hidden ? ' hidden' : ''}`}
                            key={branch.laneId}
                            type="button"
                            onClick={() => toggleBranchVisibility(branch.laneId)}
                            title={hidden ? '显示支线' : '隐藏支线'}
                          >
                            {hidden ? <EyeInvisibleOutlined /> : <EyeOutlined />}
                            <span>{branch.name}</span>
                          </button>
                        );
                      })
                    ) : (
                      <span className="timeline-branch-empty">暂无</span>
                    )}
                  </div>
                ))}
              </div>
            ) : null}
            <div className="timeline-view-controls">
              <Button
                className="timeline-view-control-button"
                icon={<AimOutlined />}
                onClick={resetTimelineViewport}
              >
                恢复视图
              </Button>
              <Dropdown trigger={['click']} menu={locateEventMenu}>
                <Button className="timeline-view-control-button" icon={<EnvironmentOutlined />}>
                  定位到
                </Button>
              </Dropdown>
            </div>
            <div
              className="timeline-canvas"
              style={{
                width: layout.width,
                height: layout.height,
                transform: `translate3d(${timelineViewport.x}px, ${timelineViewport.y}px, 0) scale(${timelineViewport.scale})`
              }}
            >
              <svg
                className="timeline-link-layer"
                width={layout.width}
                height={layout.height}
                viewBox={`0 0 ${layout.width} ${layout.height}`}
                aria-hidden="true"
              >
                {layout.edges.map((edge) => (
                  <path
                    key={edge.key}
                    className={`timeline-link timeline-link-${edge.kind} timeline-link-${edge.side}`}
                    d={edge.d}
                  />
                ))}
              </svg>

              {layout.laneLabels.map((label) => (
                <div
                  className={`timeline-lane-label timeline-lane-label-${label.side}${label.editable ? ' editable' : ''}`}
                  key={label.laneId}
                  style={{ left: label.x, top: label.y }}
                  onDoubleClick={(event) => {
                    event.stopPropagation();
                    startLaneNameEdit(label);
                  }}
                >
                  {editingLaneId === label.laneId ? (
                    <Input
                      className="timeline-lane-label-input"
                      value={editingLaneName}
                      autoFocus
                      onBlur={() => void commitLaneName(label)}
                      onChange={(inputEvent) => setEditingLaneName(inputEvent.target.value)}
                      onClick={(inputEvent) => inputEvent.stopPropagation()}
                      onDoubleClick={(inputEvent) => inputEvent.stopPropagation()}
                      onKeyDown={(keyEvent) => {
                        if (keyEvent.key === 'Enter') {
                          keyEvent.currentTarget.blur();
                        }
                        if (keyEvent.key === 'Escape') {
                          setEditingLaneId(undefined);
                          setEditingLaneName('');
                        }
                      }}
                    />
                  ) : (
                    <span>{label.name}</span>
                  )}
                </div>
              ))}

              {layout.nodes.map(({ event, x, y }) => (
                <Dropdown
                  key={event.id}
                  trigger={['contextMenu']}
                  menu={eventMenu(event)}
                  open={contextMenuEventId === event.id}
                  onOpenChange={(open) => {
                    setContextMenuEventId((current) =>
                      open ? event.id : current === event.id ? undefined : current
                    );
                  }}
                >
                  <article
                    className={`timeline-event-node timeline-event-${eventLaneSide(event)}${
                      selectedId === event.id ? ' selected' : ''
                    }`}
                    style={{ left: x, top: y }}
                    onClick={(clickEvent) => {
                      clickEvent.stopPropagation();
                      scheduleOpenEventDetail(event);
                    }}
                    onDoubleClick={(clickEvent) => {
                      clickEvent.stopPropagation();
                      cancelScheduledEventDetail();
                      startTitleEdit(event);
                    }}
                  >
                    <span className="timeline-event-time">{event.storyTimeLabel || '未设时间'}</span>
                    <span className="timeline-event-dot" />
                    {editingEventId === event.id ? (
                      <Input
                        className="timeline-title-input"
                        value={editingTitle}
                        autoFocus
                        onBlur={() => void commitEventTitle(event)}
                        onChange={(inputEvent) => setEditingTitle(inputEvent.target.value)}
                        onClick={(inputEvent) => inputEvent.stopPropagation()}
                        onDoubleClick={(inputEvent) => inputEvent.stopPropagation()}
                        onKeyDown={(keyEvent) => {
                          if (keyEvent.key === 'Enter') {
                            keyEvent.currentTarget.blur();
                          }
                          if (keyEvent.key === 'Escape') {
                            setEditingEventId(undefined);
                            setEditingTitle('');
                          }
                        }}
                      />
                    ) : (
                      <button
                        className="timeline-event-title"
                        type="button"
                        onClick={(clickEvent) => {
                          clickEvent.stopPropagation();
                          scheduleOpenEventDetail(event);
                        }}
                        onDoubleClick={(clickEvent) => {
                          clickEvent.stopPropagation();
                          cancelScheduledEventDetail();
                          startTitleEdit(event);
                        }}
                      >
                        {event.title}
                      </button>
                    )}
                  </article>
                </Dropdown>
              ))}
            </div>
          </div>
        )}
      </section>

      {moving && (
        <Modal
          open
          title={'移动事件 · ' + moving.title}
          okText="确认移动"
          cancelText="取消"
          onCancel={() => setMoving(undefined)}
          okButtonProps={{ disabled: !destination }}
          onOk={() =>
            void attempt(async () => {
              if (!destination) return;
              await autosave.flush();
              await runPlot({ op: 'moveEvent', id: moving.id, target: destination, side });
              setMoving(undefined);
              await load();
              setHiddenLaneIds(new Set());
              message.success('已调整事件顺序，章节和剧情关联保持不变');
            })
          }
        >
          <div className="plot-form">
            <p>选择目标事件，移动后采用目标所在的线路。原有回归连接若与移动冲突，会停止操作。</p>
            <Select
              showSearch
              optionFilterProp="label"
              placeholder="选择线路与事件"
              value={destination}
              onChange={setDestination}
              options={events
                .filter((e) => e.id !== moving.id)
                .map((e) => ({
                  value: e.id,
                  label: getTimelineLaneName(e) + ' / ' + e.title + ' · ' + e.id.slice(0, 6)
                }))}
            />
            <Select
              value={side}
              onChange={setSide}
              options={[
                { value: 'before', label: '移到该事件之前' },
                { value: 'after', label: '移到该事件之后' }
              ]}
            />
          </div>
        </Modal>
      )}
      <Modal
        className="timeline-detail-modal"
        title={detailEvent?.title || '时间线事件'}
        open={Boolean(detailEvent)}
        width={720}
        onCancel={closeDetailModal}
        footer={[
          <Button
            key="delete"
            danger
            icon={<DeleteOutlined />}
            disabled={!detailEvent}
            onClick={() => detailEvent && deleteEvent(detailEvent)}
          >
            删除
          </Button>,
          <Button key="cancel" onClick={closeDetailModal}>
            关闭
          </Button>
        ]}
      >
        {detailEvent ? (
          <div className="timeline-detail-editor" data-result-id={detailEvent?.id}>
            <SearchReady type="timeline" id={detailEvent?.id} />
            <div className="timeline-detail-title-row">
              <div>
                <Typography.Text type="secondary">
                  {eventLaneSide(detailEvent) === 'main'
                    ? `${getTimelineLaneName(detailEvent)} / 主线事件`
                    : `${getTimelineBranchName(detailEvent)} / ${
                        eventLaneSide(detailEvent) === 'left' ? '左支线' : '右支线'
                      }事件`}
                  {detailReturnTarget ? `，回归到《${detailReturnTarget.title}》` : ''}
                </Typography.Text>
              </div>
              <Typography.Text className={'timeline-save-status status-' + autosave.status}>
                {autosave.text}
              </Typography.Text>
            </div>
            <EventExtras key={detailEvent.id} id={detailEvent.id} title={detailEvent.title} />
            <Form form={form} layout="vertical" onValuesChange={autosave.stage}>
              <Form.Item name="title" label="事件标题" rules={[{ required: true, message: '请输入事件标题' }]}>
                <Input maxLength={120} />
              </Form.Item>
              <Form.Item name="storyTimeLabel" label="故事内时间">
                <Input placeholder="例如：青岚历三年春" maxLength={120} />
              </Form.Item>
              <Form.Item name="laneName" label="线路名称">
                <Input maxLength={80} placeholder="例如：主角线、反派线、宗门线、异地线" />
              </Form.Item>
              <Form.Item name="linkedChapterIds" label="关联章节">
                <Select
                  mode="multiple"
                  allowClear
                  showSearch
                  maxTagCount="responsive"
                  optionFilterProp="label"
                  options={chapters}
                />
              </Form.Item>
              <div className="reference-panel">
                <Typography.Text strong>反查章节</Typography.Text>
                <LinkedChapters
                  volumes={volumes}
                  chapterIds={getEventLinkedChapterIds(detailEvent)}
                  emptyText="暂无章节引用这个时间线事件"
                  onOpenChapter={(chapterId) => {
                    void autosave.run(() => onOpenChapter(chapterId));
                  }}
                />
              </div>
              <Form.Item name="description" label="描述">
                <Input.TextArea rows={8} maxLength={3000} />
              </Form.Item>
            </Form>
          </div>
        ) : null}
      </Modal>
    </section>
  );
}
