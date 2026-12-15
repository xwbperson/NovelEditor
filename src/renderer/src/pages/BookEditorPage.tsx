import type { IdeaSource } from '@shared/types/creation';
import { IdeaComposer, useQuickIdea } from '../features/creation/IdeaComposer';
import { HighlightOutlined } from '@ant-design/icons';
import { RecoveryCenter } from '../components/RecoveryCenter';
import { HistoryOutlined } from '@ant-design/icons';
import { SaveScope, useSaveScope } from '../features/writing/useSectionSave';
import { lazy, Suspense, useCallback, useEffect, useRef, useState, type CSSProperties } from 'react';
import { App, Spin, Button, Space, Tooltip, Typography } from 'antd';
import { ArrowLeftOutlined, EditOutlined, FileTextOutlined, FullscreenExitOutlined, FullscreenOutlined, LeftOutlined, NodeIndexOutlined, PushpinOutlined, ReloadOutlined, ReadOutlined, RightOutlined, SaveOutlined, SearchOutlined, TeamOutlined, ToolOutlined, FieldTimeOutlined, BulbOutlined } from '@ant-design/icons';
import type { AppSettings, AutoBackupReason } from '@shared/types/domain';
import { ChapterEditor, type ChapterEditorHandle } from '../components/ChapterEditor';
import { ProjectProfileModal, type ProjectProfileValue } from '../components/ProjectProfileModal';
import { RightContextPanel } from '../components/RightContextPanel';
import { StatusBar } from '../components/StatusBar';
import type { BookProfilePageHandle } from './BookProfilePage';
import { TextReplaceModal, type FindValues } from '../components/TextReplaceModal';
import { useWorkshopStore } from '../stores/workshopStore';
import { ThemeToggle } from '../theme/ThemeProvider';
import { type ChapterNumberingMode, findChapterDisplayTitle } from '../features/writing/directory';
import { ChapterDirectory } from '../features/writing/ChapterDirectory';
import { useChapterSave } from '../features/writing/useChapterSave';

const CreationPage = lazy(() => import('../features/creation/CreationPage').then(module => ({ default: module.CreationPage })));
const CharactersPage = lazy(() => import('./CharactersPage').then(page => ({ default: page.CharactersPage })));
const OutlinePage = lazy(() => import('./OutlinePage').then(page => ({ default: page.OutlinePage })));
const SearchPage = lazy(() => import('./SearchPage').then(page => ({ default: page.SearchPage })));
const TimelinePage = lazy(() => import('./TimelinePage').then(page => ({ default: page.TimelinePage })));
const ForeshadowingPage = lazy(() => import('./ForeshadowingPage').then(page => ({ default: page.ForeshadowingPage })));
const BookProfilePage = lazy(() => import('./BookProfilePage').then(page => ({ default: page.BookProfilePage })));

type WorkspaceView = 'creation' | 'profile' | 'writing' | 'outline' | 'characters' | 'timeline' | 'foreshadowing' | 'search';
type WorkbenchLayout = {
  railWidth: number;
  directoryWidth: number;
  directoryCollapsed: boolean;
  contextHidden?: boolean;
};

const WORKBENCH_LAYOUT_KEY = 'novel-workshop-workbench-layout';
const DEFAULT_WORKBENCH_LAYOUT: WorkbenchLayout = {
  railWidth: 104,
  directoryWidth: 286,
  directoryCollapsed: false
};
const RAIL_WIDTH_RANGE = { min: 104, max: 180 };
const DIRECTORY_WIDTH_RANGE = { min: 220, max: 520 };

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function readWorkbenchLayout(): WorkbenchLayout {
  try {
    const raw = window.localStorage.getItem(WORKBENCH_LAYOUT_KEY);
    if (!raw) {
      return DEFAULT_WORKBENCH_LAYOUT;
    }
    const parsed = JSON.parse(raw) as Partial<WorkbenchLayout>;
    return {
      railWidth: clamp(Number(parsed.railWidth) || DEFAULT_WORKBENCH_LAYOUT.railWidth, RAIL_WIDTH_RANGE.min, RAIL_WIDTH_RANGE.max),
      directoryWidth: clamp(
        Number(parsed.directoryWidth) || DEFAULT_WORKBENCH_LAYOUT.directoryWidth,
        DIRECTORY_WIDTH_RANGE.min,
        DIRECTORY_WIDTH_RANGE.max
      ),
      directoryCollapsed: parsed.directoryCollapsed === true,
      contextHidden: typeof parsed.contextHidden === 'boolean' ? parsed.contextHidden : undefined
    };
  } catch {
    return DEFAULT_WORKBENCH_LAYOUT;
  }
}

export function BookEditorPage(): JSX.Element {
  const { message } = App.useApp();
  const [workspaceView, setWorkspaceView] = useState<WorkspaceView>('writing');
  const [focusMode, setFocusMode] = useState(false);
  const [focusedOutlineId, setFocusedOutlineId] = useState<string>();
  const [focusedCharacterId, setFocusedCharacterId] = useState<string>();
  const [focusedTimelineEventId, setFocusedTimelineEventId] = useState<string>();
  const [focusedForeshadowingId, setFocusedForeshadowingId] = useState<string>();
  const [profileFocus, setProfileFocus] = useState<{
    section: 'info' | 'worldview';
    entryId?: string;
  }>();
  const [projectProfileOpen, setProjectProfileOpen] = useState(false);
  const [bookFind, setBookFind] = useState<FindValues>();
  const [ideaRevision, setIdeaRevision] = useState(0);
  const [ideaJump, setIdeaJump] = useState<IdeaSource>();
  const [quick, setQuick] = useState<{ source?: IdeaSource; selected?: string }>();
  const [jump, setJump] = useState<{ id: string; query: string }>();
  const searchMemory = useRef<import('./SearchPage').SearchMemory>({ query: '', scope: 'all' });
  const [savingProjectProfile, setSavingProjectProfile] = useState(false);
  const [directoryEditing, setDirectoryEditing] = useState(false);
  const [chapterNumberingMode, setChapterNumberingMode] = useState<ChapterNumberingMode>('volume');
  const [alwaysOnTop, setAlwaysOnTop] = useState(false);
  const [autoBackupSettings, setAutoBackupSettings] = useState<AppSettings>();
  const [workbenchLayout, setWorkbenchLayout] = useState<WorkbenchLayout>(() => readWorkbenchLayout());
  const editorRef = useRef<ChapterEditorHandle>(null);
  const bookProfileRef = useRef<BookProfilePageHandle>(null);
  const activeProject = useWorkshopStore((state) => state.activeProject);
  const volumes = useWorkshopStore((state) => state.volumes);
  const currentChapter = useWorkshopStore((state) => state.currentChapter);
  const saveState = useWorkshopStore((state) => state.saveState);
  const currentWordCount = useWorkshopStore((state) => state.currentWordCount);
  const totalWordCount = useWorkshopStore((state) => state.totalWordCount);
  const todayStats = useWorkshopStore((state) => state.todayStats);
  const closeProject = useWorkshopStore((state) => state.closeProject);
  const updateProject = useWorkshopStore((state) => state.updateProject);
  const selectChapter = useWorkshopStore((state) => state.selectChapter);
  const applyTextReplaceResult = useWorkshopStore((state) => state.applyTextReplaceResult);
  const applyBookProfileInfo = useWorkshopStore((state) => state.applyBookProfileInfo);
  const isFocusMode = focusMode && workspaceView === 'writing';
  const isDirectoryCollapsed = workspaceView === 'writing' && workbenchLayout.directoryCollapsed;

  const openQuick = () => {
    const title = findChapterDisplayTitle(volumes, currentChapter?.id, chapterNumberingMode) ?? '未命名章节';
    setQuick(workspaceView === 'writing' ? editorRef.current?.capture(title) ?? {} : {});
  };
  useQuickIdea(workspaceView !== 'creation' ? openQuick : undefined);

  const workbenchStyle = {
    '--nw-rail-width': `${workbenchLayout.railWidth}px`,
    '--nw-directory-width': isDirectoryCollapsed ? '0px' : `${workbenchLayout.directoryWidth}px`
  } as CSSProperties;

  useEffect(() => {
    window.novelWorkshop.app.savePreference(WORKBENCH_LAYOUT_KEY, JSON.stringify(workbenchLayout));
  }, [workbenchLayout]);

  useEffect(() => {
    void window.novelWorkshop.app.windowState().then((result) => {
      if (result.ok) {
        setAlwaysOnTop(result.data.alwaysOnTop);
      }
    });
  }, []);

  useEffect(() => {
    void window.novelWorkshop.app.settings().then((result) => {
      if (result.ok) {
        setAutoBackupSettings(result.data);
      }
    });
  }, [activeProject?.id]);

  const toggleAlwaysOnTop = async (): Promise<void> => {
    const nextAlwaysOnTop = !alwaysOnTop;
    const result = await window.novelWorkshop.app.setAlwaysOnTop({ alwaysOnTop: nextAlwaysOnTop });
    if (result.ok) {
      setAlwaysOnTop(result.data.alwaysOnTop);
      message.success(result.data.alwaysOnTop ? '编辑窗口已置顶' : '已取消窗口置顶');
    } else {
      message.error(result.error.message);
    }
  };

  const triggerAutoBackup = useCallback(
    async (reason: AutoBackupReason): Promise<void> => {
      if (!activeProject) {
        return;
      }
      try {
        const result = await window.novelWorkshop.autoBackup.run({
          projectId: activeProject.id,
          reason
        });
        if (!result.ok) {
          message.warning(`自动备份失败：${result.error.message}`);
        }
      } catch (error) {
        message.warning(`自动备份失败：${error instanceof Error ? error.message : '未知错误'}`);
      }
    },
    [activeProject?.id, message]
  );

  useEffect(() => {
    if (
      !activeProject ||
      !autoBackupSettings?.autoBackupEnabled ||
      !autoBackupSettings.autoBackupIntervalEnabled
    ) {
      return;
    }

    const timer = window.setInterval(() => {
      void triggerAutoBackup('interval');
    }, autoBackupSettings.autoBackupIntervalMinutes * 60 * 1000);
    return () => window.clearInterval(timer);
  }, [activeProject?.id, autoBackupSettings, triggerAutoBackup]);

  const startWorkbenchResize = (target: 'rail' | 'directory', event: React.PointerEvent<HTMLDivElement>): void => {
    event.preventDefault();
    const startX = event.clientX;
    const startWidth = target === 'rail' ? workbenchLayout.railWidth : workbenchLayout.directoryWidth;

    const handlePointerMove = (moveEvent: PointerEvent): void => {
      const nextWidth = startWidth + moveEvent.clientX - startX;
      setWorkbenchLayout((layout) => {
        if (target === 'rail') {
          return {
            ...layout,
            railWidth: clamp(nextWidth, RAIL_WIDTH_RANGE.min, RAIL_WIDTH_RANGE.max)
          };
        }

        return {
          ...layout,
          directoryCollapsed: false,
          directoryWidth: clamp(nextWidth, DIRECTORY_WIDTH_RANGE.min, DIRECTORY_WIDTH_RANGE.max)
        };
      });
    };

    const handlePointerUp = (): void => {
      document.body.classList.remove('is-resizing-workbench');
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
    };

    document.body.classList.add('is-resizing-workbench');
    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerUp);
  };

  const { registry, flushSections } = useSaveScope();
  const { handleDirty, saveNow: saveBody } = useChapterSave(activeProject?.id, currentChapter?.id, () => {
    void triggerAutoBackup('dailyFirstSave');
  });
  const saveNow = useCallback(async () => {
    await saveBody();
    await flushSections();
    await saveBody();
  }, [saveBody, flushSections]);
  const contextHidden = workbenchLayout.contextHidden ?? window.innerWidth < 1180;
  const [historyOpen, setHistoryOpen] = useState(false);
  const [editorRevision, setEditorRevision] = useState(0);

  useEffect(() => {
    if (isFocusMode) {
      window.setTimeout(() => editorRef.current?.focus(), 0);
    }
  }, [currentChapter?.id, isFocusMode]);

  useEffect(() => {
    return window.novelWorkshop.app.onCloseRequest(async () => {
      try {
        await window.novelWorkshop.app.closeWorking();
        const heartbeat = window.setInterval(() => {
          void window.novelWorkshop.app.closeWorking();
        }, 1000);
        try {
          if ((await bookProfileRef.current?.saveNow()) === false) throw new Error('作品资料尚未保存');
          await saveNow();
          window.dispatchEvent(new Event('workshop:save-cursor'));
          await triggerAutoBackup('close');
          await saveNow();
        } finally {
          window.clearInterval(heartbeat);
        }
        await window.novelWorkshop.app.closeReady();
      } catch {
        await window.novelWorkshop.app.closeCancelled();
        message.error('保存失败，窗口已保持打开');
      }
    });
  }, [message, saveNow, triggerAutoBackup]);

  const handleBack = async (): Promise<void> => {
    try {
      if (workspaceView === 'profile' && (await bookProfileRef.current?.saveNow()) === false) {
        message.error('作品资料保存失败，暂时不能返回项目列表');
        return;
      }
      await saveNow();
      setFocusMode(false);
      closeProject();
      void useWorkshopStore.getState().loadProjects();
    } catch {
      message.error('修改尚未保存，暂时不能返回项目列表');
    }
  };

  const switchWorkspace = async (nextView: WorkspaceView): Promise<void> => {
    if (
      workspaceView === 'profile' &&
      nextView !== 'profile' &&
      (await bookProfileRef.current?.saveNow()) === false
    ) {
      message.error('作品资料保存失败，暂时不能切换工作区');
      return;
    }
    if (workspaceView !== nextView) {
      try {
        await saveNow();
      } catch {
        message.error('修改尚未保存，暂时不能切换工作区');
        return;
      }
    }
    if (nextView !== 'writing') {
      setDirectoryEditing(false);
      setFocusMode(false);
    }
    setWorkspaceView(nextView);
  };

  const openChapterFromWorkspace = async (chapterId: string, query?: string, source?: IdeaSource): Promise<void> => {
    try {
      await saveNow();
      await selectChapter(chapterId);
      if (useWorkshopStore.getState().currentChapter?.id !== chapterId) return;
      setIdeaJump(source);
      setJump(query ? { id: chapterId, query } : undefined);
      setWorkspaceView('writing');
      setFocusMode(false);
    } catch {
      message.error('修改尚未保存，暂时不能跳转');
    }
  };

  useEffect(() => {
    if (workspaceView === 'writing' && jump?.id === currentChapter?.id && jump) {
      editorRef.current?.find(false, jump.query);
      setJump(undefined);
    }
  }, [jump, workspaceView, currentChapter?.id]);

  useEffect(() => {
    if (!ideaJump || workspaceView !== 'writing' || currentChapter?.id !== ideaJump.chapterId) return;
    if (!editorRef.current?.locate(ideaJump)) message.info('原文片段已变化，已回到记录时的大致位置');
    setIdeaJump(undefined);
  }, [ideaJump, workspaceView, currentChapter?.id, message]);

  const chapterIds = volumes.flatMap(volume => (volume.chapters ?? []).map(chapter => chapter.id));
  const currentIndex = currentChapter ? chapterIds.indexOf(currentChapter.id) : -1;
  const previous = chapterIds[currentIndex - 1];
  const next = currentIndex >= 0 ? chapterIds[currentIndex + 1] : undefined;
  const stepChapter = useCallback(async (id: string) => {
    try {
      await saveNow();
      await selectChapter(id);
    } catch {
      message.error('修改尚未保存，暂时不能切换章节');
    }
  }, [message, saveNow, selectChapter]);

  const leaveWritingSafely = async (): Promise<boolean> => {
    try {
      await saveNow();
      return true;
    } catch {
      message.error('修改尚未保存，暂时不能跳转');
      return false;
    }
  };

  const openOutlineNode = async (nodeId: string): Promise<void> => {
    if (!(await leaveWritingSafely())) {
      return;
    }
    setFocusedOutlineId(nodeId);
    setWorkspaceView('outline');
  };

  const openCharacter = async (characterId: string): Promise<void> => {
    if (!(await leaveWritingSafely())) {
      return;
    }
    setFocusedCharacterId(characterId);
    setWorkspaceView('characters');
  };

  const openTimelineEvent = async (eventId: string): Promise<void> => {
    if (!(await leaveWritingSafely())) {
      return;
    }
    setFocusedTimelineEventId(eventId);
    setWorkspaceView('timeline');
  };

  const openForeshadowing = async (foreshadowingId: string): Promise<void> => {
    if (!(await leaveWritingSafely())) {
      return;
    }
    setFocusedForeshadowingId(foreshadowingId);
    setWorkspaceView('foreshadowing');
  };

  const openBookProfile = async (entryId?: string): Promise<void> => {
    if (!(await leaveWritingSafely())) {
      return;
    }
    setProfileFocus(entryId ? { section: 'worldview', entryId } : { section: 'info' });
    setWorkspaceView('profile');
  };

  const openCultivationLibrary = async (): Promise<void> => {
    const result = await window.novelWorkshop.app.openCultivationLibrary();
    if (!result.ok) {
      message.error(result.error.message);
    }
  };

  const handleRetrySave = async (): Promise<void> => {
    try {
      await saveNow();
      message.success('正文已保存');
    } catch {
      message.error('重试保存失败');
    }
  };

  useEffect(() => {
    if (workspaceView !== 'writing') return;
    const shortcut = (event: KeyboardEvent) => {
      if (event.isComposing || document.querySelector('.ant-modal-wrap:not([style*="display: none"])')) return;
      if (event.key === 'Escape') {
        if (editorRef.current?.closeFind()) event.preventDefault();
        else setFocusMode(false);
        return;
      }
      if (event.altKey && !event.ctrlKey && (event.key === 'ArrowUp' || event.key === 'ArrowDown') &&
          (event.target as HTMLElement)?.closest('.chapter-editor-shell')) {
        event.preventDefault();
        const id = event.key === 'ArrowUp' ? previous : next;
        if (id && !event.repeat) void stepChapter(id);
        return;
      }
      if (!(event.ctrlKey || event.metaKey)) return;
      if (event.key.toLowerCase() === 's' && currentChapter) {
        event.preventDefault();
        void saveNow().then(() => message.success('正文已保存'), () => message.error('保存失败，请重试'));
      }
      if (['f', 'h'].includes(event.key.toLowerCase()) && currentChapter) {
        event.preventDefault();
        editorRef.current?.find(event.key.toLowerCase() === 'h');
      }
    };
    window.addEventListener('keydown', shortcut, true);
    return () => window.removeEventListener('keydown', shortcut, true);
  }, [workspaceView, currentChapter, saveNow, message, previous, next, stepChapter]);

  const handleUpdateProjectProfile = async (value: ProjectProfileValue): Promise<void> => {
    if (!activeProject) {
      return;
    }

    try {
      setSavingProjectProfile(true);
      await updateProject({ projectId: activeProject.id, ...value });
      setProjectProfileOpen(false);
      message.success('项目资料已更新');
    } catch (error) {
      message.error(error instanceof Error ? error.message : '更新项目资料失败');
    } finally {
      setSavingProjectProfile(false);
    }
  };

  const renderWorkspaceContent = (): JSX.Element => {
    if (!activeProject) {
      return <section className="workspace-module-pane" />;
    }

    if (workspaceView === 'creation') {
      return <CreationPage book={activeProject} volumes={volumes} numbering={chapterNumberingMode}
        onLocate={source => void openChapterFromWorkspace(source.chapterId, undefined, source)} />;
    }

    if (workspaceView === 'profile') {
      return (
        <BookProfilePage
          ref={bookProfileRef}
          projectId={activeProject.id}
          onInfoSaved={applyBookProfileInfo}
          focusSection={profileFocus?.section}
          focusEntryId={profileFocus?.entryId}
        />
      );
    }

    if (workspaceView === 'outline') {
      return (
        <OutlinePage
          projectId={activeProject.id}
          volumes={volumes}
          focusNodeId={focusedOutlineId}
          onOpenChapter={(chapterId) => void openChapterFromWorkspace(chapterId)}
        />
      );
    }

    if (workspaceView === 'characters') {
      return (
        <CharactersPage
          projectId={activeProject.id}
          volumes={volumes}
          focusCharacterId={focusedCharacterId}
          onOpenChapter={(chapterId) => void openChapterFromWorkspace(chapterId)}
          onOpenForeshadowing={(foreshadowingId) => void openForeshadowing(foreshadowingId)}
        />
      );
    }

    if (workspaceView === 'timeline') {
      return (
        <TimelinePage
          projectId={activeProject.id}
          volumes={volumes}
          focusEventId={focusedTimelineEventId}
          onOpenChapter={(chapterId) => void openChapterFromWorkspace(chapterId)}
        />
      );
    }

    if (workspaceView === 'foreshadowing') {
      return (
        <ForeshadowingPage
          projectId={activeProject.id}
          volumes={volumes}
          focusForeshadowingId={focusedForeshadowingId}
          onOpenChapter={(chapterId) => void openChapterFromWorkspace(chapterId)}
          onOpenCharacter={(characterId) => void openCharacter(characterId)}
        />
      );
    }

    if (workspaceView === 'search') {
      return (
        <SearchPage
          projectId={activeProject.id}
          memory={searchMemory.current}
          onOpenChapter={(chapterId, query) => void openChapterFromWorkspace(chapterId, query)}
          onOpenOutline={(nodeId) => void openOutlineNode(nodeId)}
          onOpenCharacter={(characterId) => void openCharacter(characterId)}
          onOpenTimeline={(eventId) => void openTimelineEvent(eventId)}
          onOpenProfile={() => void openBookProfile()}
          onOpenWorldview={(entryId) => void openBookProfile(entryId)}
          onOpenForeshadowing={(foreshadowingId) => void openForeshadowing(foreshadowingId)}
        />
      );
    }

    return (
      <>
        <ChapterDirectory directoryEditMode={directoryEditing} setDirectoryEditMode={setDirectoryEditing}
          saveNow={saveNow} chapterNumberingMode={chapterNumberingMode}
          setChapterNumberingMode={setChapterNumberingMode}
          onCollapse={() => setWorkbenchLayout(layout => ({ ...layout, directoryCollapsed: true }))}
          onResize={event => startWorkbenchResize('directory', event)} />
        <section className="editor-pane">
          <div className="editor-titlebar">
            <Typography.Title level={2} ellipsis>
              {findChapterDisplayTitle(volumes, currentChapter?.id, chapterNumberingMode) ?? '未选择章节'}
            </Typography.Title>
            {currentChapter && (
              <Button size="small" icon={<HistoryOutlined />} onClick={async () => {
                try { await saveNow(); setHistoryOpen(true); }
                catch { message.error('请先保存当前修改，再查看历史版本'); }
              }}>历史版本</Button>
            )}
            <Tooltip title={contextHidden ? '展开章节资料' : '收起章节资料'}>
              <Button type="text" aria-label="切换章节资料" icon={contextHidden ? <LeftOutlined /> : <RightOutlined />}
                onClick={() => {
                  setWorkbenchLayout(layout => ({ ...layout, contextHidden: !contextHidden }));
                }} />
            </Tooltip>
          </div>
          <ChapterEditor
            key={`${currentChapter?.id}:${editorRevision}`}
            ref={editorRef}
            chapter={currentChapter}
            onIdea={openQuick}
            canSplit={!directoryEditing}
            saveNow={saveNow}
            previous={previous ? () => void stepChapter(previous) : undefined}
            next={next ? () => void stepChapter(next) : undefined}
            onOpenTextReplace={setBookFind}
            onDirty={handleDirty}
          />
        </section>

        <aside className="context-pane">
          {activeProject && currentChapter ? (
            <RightContextPanel
              ideaRevision={ideaRevision}
              onInsertIdea={content => editorRef.current?.insertIdea(content)}
              key={currentChapter.id}
              projectId={activeProject.id}
              chapterId={currentChapter.id}
              onOpenOutline={(nodeId) => void openOutlineNode(nodeId)}
              onOpenCharacter={(characterId) => void openCharacter(characterId)}
              onOpenTimeline={(eventId) => void openTimelineEvent(eventId)}
              onOpenForeshadowing={(foreshadowingId) => void openForeshadowing(foreshadowingId)}
              volumes={volumes}
            />
          ) : (
            <div className="context-placeholder">
              <Typography.Text type="secondary">选择章节后显示上下文</Typography.Text>
            </div>
          )}
        </aside>
      </>
    );
  };

  const workbenchClassName = [
    'book-workbench',
    workspaceView !== 'writing' ? 'workspace-mode' : '',
    isDirectoryCollapsed ? 'directory-collapsed' : '',
    contextHidden ? 'context-hidden' : '',
    isFocusMode ? 'focus-mode' : ''
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <main className={workbenchClassName} style={workbenchStyle}>
      <header className="top-menu">
        <Space>
          <Tooltip title="返回项目列表">
            <Button icon={<ArrowLeftOutlined />} onClick={() => void handleBack()} />
          </Tooltip>
          <div className="top-project-summary">
            <button className="top-project-cover" type="button" onClick={() => setProjectProfileOpen(true)}>
              {activeProject?.coverImage ? (
                <img src={activeProject.coverImage} alt="" />
              ) : (
                <span>{activeProject?.name?.slice(0, 1) || '书'}</span>
              )}
            </button>
            <div>
              <Typography.Title level={2}>{activeProject?.name}</Typography.Title>
              {activeProject?.author && <Typography.Text type="secondary">{activeProject.author}</Typography.Text>}
            </div>
            <Tooltip title="编辑项目资料">
              <Button size="small" icon={<EditOutlined />} onClick={() => setProjectProfileOpen(true)} />
            </Tooltip>
          </div>
        </Space>
        <Space>
          <ThemeToggle />
          <Tooltip title={alwaysOnTop ? '取消置顶' : '置顶窗口'}>
            <Button
              type={alwaysOnTop ? 'primary' : 'default'}
              icon={<PushpinOutlined />}
              onClick={() => void toggleAlwaysOnTop()}
            >
              置顶
            </Button>
          </Tooltip>
          {workspaceView === 'writing' ? (
            <Tooltip title={isFocusMode ? '退出专注模式' : '进入专注模式'}>
              <Button
                icon={isFocusMode ? <FullscreenExitOutlined /> : <FullscreenOutlined />}
                onClick={() => setFocusMode((value) => !value)}
              >
                专注模式
              </Button>
            </Tooltip>
          ) : null}
          {workspaceView === 'writing' && currentChapter ? (
            <Button title="保存正文 Ctrl+S" icon={saveState === 'failed' ? <ReloadOutlined /> : <SaveOutlined />}
              type="primary" loading={saveState === 'saving'} onClick={() => void handleRetrySave()}>
              {saveState === 'failed' ? '重试保存' : '保存'}
            </Button>
          ) : null}
        </Space>
      </header>

      <aside className="project-rail">
        <Typography.Text strong>本书工作区</Typography.Text>
        <Button
          type={workspaceView === 'profile' ? 'primary' : 'text'}
          block
          icon={<ReadOutlined />}
          onClick={() => {
            setProfileFocus(undefined);
            void switchWorkspace('profile');
          }}
        >
          作品资料
        </Button>
        <Button
          type={workspaceView === 'writing' ? 'primary' : 'text'}
          block
          icon={<FileTextOutlined />}
          onClick={() => void switchWorkspace('writing')}
        >
          正文
        </Button>
        <Button type={workspaceView === 'creation' ? 'primary' : 'text'} block
          icon={<HighlightOutlined />} onClick={() => void switchWorkspace('creation')}>
          创作管理
        </Button>
        <Button
          type={workspaceView === 'outline' ? 'primary' : 'text'}
          block
          icon={<NodeIndexOutlined />}
          onClick={() => void switchWorkspace('outline')}
        >
          大纲
        </Button>
        <Button
          type={workspaceView === 'characters' ? 'primary' : 'text'}
          block
          icon={<TeamOutlined />}
          onClick={() => void switchWorkspace('characters')}
        >
          角色
        </Button>
        <Button
          type={workspaceView === 'timeline' ? 'primary' : 'text'}
          block
          icon={<FieldTimeOutlined />}
          onClick={() => void switchWorkspace('timeline')}
        >
          时间线
        </Button>
        <Button
          type={workspaceView === 'foreshadowing' ? 'primary' : 'text'}
          block
          icon={<BulbOutlined />}
          onClick={() => void switchWorkspace('foreshadowing')}
        >
          伏笔
        </Button>
        <Button
          type={workspaceView === 'search' ? 'primary' : 'text'}
          block
          icon={<SearchOutlined />}
          onClick={() => void switchWorkspace('search')}
        >
          搜索
        </Button>
        <div className="rail-divider" />
        <Typography.Text strong>全局工具</Typography.Text>
        <Tooltip title="跨书共享资料库">
          <Button type="text" block icon={<ToolOutlined />} onClick={() => void openCultivationLibrary()}>
            功法大全
          </Button>
        </Tooltip>
        <div
          aria-label="调整本书工作区宽度"
          className="rail-resize-handle"
          role="separator"
          onPointerDown={(event) => startWorkbenchResize('rail', event)}
        />
      </aside>

      <SaveScope.Provider value={registry}>
      {quick && activeProject && <IdeaComposer projectId={activeProject.id} {...quick} onClose={saved => {
        if (saved) setIdeaRevision(n => n + 1);
        setQuick(undefined);
        if (workspaceView === 'writing') window.requestAnimationFrame(() => editorRef.current?.focus());
      }} />}
      <Suspense fallback={<section className="workspace-module-pane centered-screen"><Spin /></section>}>
        {renderWorkspaceContent()}
      </Suspense>
      </SaveScope.Provider>

      {isDirectoryCollapsed && !isFocusMode ? (
        <Tooltip title="展开正文目录">
          <Button
            className="directory-expand-button"
            icon={<RightOutlined />}
            onClick={() => setWorkbenchLayout((layout) => ({ ...layout, directoryCollapsed: false }))}
          >
            目录
          </Button>
        </Tooltip>
      ) : null}

      <StatusBar
        saveState={saveState}
        chapterTitle={findChapterDisplayTitle(volumes, currentChapter?.id, chapterNumberingMode)}
        currentWordCount={currentWordCount}
        totalWordCount={totalWordCount}
        todayStats={todayStats}
      />

      {isFocusMode ? (
        <>
          <ThemeToggle className="focus-theme-button" iconOnly />
          <Tooltip title={alwaysOnTop ? '取消置顶' : '置顶窗口'}>
            <Button
              className="focus-pin-button"
              icon={<PushpinOutlined />}
              type={alwaysOnTop ? 'primary' : 'default'}
              onClick={() => void toggleAlwaysOnTop()}
            />
          </Tooltip>
          <Tooltip title="退出专注模式">
            <Button className="focus-exit-button" icon={<FullscreenExitOutlined />} onClick={() => setFocusMode(false)} />
          </Tooltip>
        </>
      ) : null}

      {activeProject ? (
        <>
          {historyOpen && currentChapter && (
            <RecoveryCenter books={[activeProject]} chapterId={currentChapter.id}
              onClose={async chapterId => {
                if (chapterId) {
                  await useWorkshopStore.getState().openProject(activeProject.id, chapterId);
                  setEditorRevision(value => value + 1);
                }
                setHistoryOpen(false);
              }} />
          )}
          {bookFind && <TextReplaceModal
            initial={bookFind}
            numbering={chapterNumberingMode}
            projectId={activeProject.id}
            onBeforeBookPreview={saveNow}
            onBookReplaced={async result => {
              await applyTextReplaceResult(result);
              if (currentChapter && result.updatedChapterIds.includes(currentChapter.id)) setEditorRevision(n => n + 1);
            }}
            onClose={() => setBookFind(undefined)}
          />}
          <ProjectProfileModal
            open={projectProfileOpen}
            title="编辑项目资料"
            okText="保存"
            confirmLoading={savingProjectProfile}
            initialValue={{
              name: activeProject.name,
              author: activeProject.author,
              description: activeProject.description,
              coverImage: activeProject.coverImage
            }}
            onSubmit={handleUpdateProjectProfile}
            onCancel={() => setProjectProfileOpen(false)}
          />
        </>
      ) : null}
    </main>
  );
}
