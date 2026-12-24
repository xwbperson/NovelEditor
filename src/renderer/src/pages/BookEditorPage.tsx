import { useBackupStatus } from '../features/writing/useBackupStatus';
import { SearchReadyContext, useSearchFocus } from '../features/writing/useSearchFocus';
import { StudioContext, useStudioController } from '../features/writing/studio';
import { ChapterTabs, ReadingPane } from '../features/writing/ReadingPane';
import { DirectoryTools } from '../features/writing/DirectoryTools';
import { DownOutlined, SplitCellsOutlined } from '@ant-design/icons';
import { PlotContext, usePlotController } from '../features/plot/context';
import type { Ref as PlotRef } from '@shared/types/plot';
import type { IdeaSource } from '@shared/types/creation';
import { IdeaComposer, useQuickIdea } from '../features/creation/IdeaComposer';
import { RecoveryCenter } from '../components/RecoveryCenter';
import { HistoryOutlined } from '@ant-design/icons';
import { SaveScope, useSaveScope } from '../features/writing/useSectionSave';
import { lazy, Suspense, useMemo, useCallback, useEffect, useRef, useState, type CSSProperties } from 'react';
import { App, Spin, Button, Space, Tooltip, Typography } from 'antd';
import {
  ArrowLeftOutlined,
  EditOutlined,
  FullscreenExitOutlined,
  FullscreenOutlined,
  LeftOutlined,
  PushpinOutlined,
  ReloadOutlined,
  RightOutlined,
  SaveOutlined
} from '@ant-design/icons';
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
import { chapterSaveMessage, useChapterSave } from '../features/writing/useChapterSave';

import { PlotPage } from '../features/plot/PlotPage';
const CreationPage = lazy(() =>
  import('../features/creation/CreationPage').then((module) => ({ default: module.CreationPage }))
);
const CharactersPage = lazy(() => import('./CharactersPage').then((page) => ({ default: page.CharactersPage })));
const OutlinePage = lazy(() => import('./OutlinePage').then((page) => ({ default: page.OutlinePage })));
const SearchPage = lazy(() => import('./SearchPage').then((page) => ({ default: page.SearchPage })));
const TimelinePage = lazy(() => import('./TimelinePage').then((page) => ({ default: page.TimelinePage })));
const ForeshadowingPage = lazy(() =>
  import('./ForeshadowingPage').then((page) => ({ default: page.ForeshadowingPage }))
);
const BookProfilePage = lazy(() =>
  import('./BookProfilePage').then((page) => ({ default: page.BookProfilePage }))
);

import {
  type WorkspaceView,
  type WorkbenchLayout,
  readWorkbenchLayout,
  resizeHandler,
  WORKBENCH_LAYOUT_KEY
} from '../features/workbench/layout';
import { groups, useNavigationHistory } from '../features/workbench/navigation';
export function BookEditorPage(): JSX.Element {
  const { message } = App.useApp();
  const [workspaceView, setWorkspaceView] = useState<WorkspaceView>('writing');
  const [focusMode, setFocusMode] = useState(false);
  const [plotFocus, setPlotFocus] = useState<PlotRef>();
  const [plotVisit, setPlotVisit] = useState(0);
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
  const [jump, setJump] = useState<{ id: string; query: string; occurrence?: number }>();
  const { focusResult, characterQuery, ready: searchReady } = useSearchFocus(workspaceView);
  const searchMemory = useRef<import('./SearchPage').SearchMemory>({ query: '', scope: 'all' });
  const [savingProjectProfile, setSavingProjectProfile] = useState(false);
  const [directoryEditing, setDirectoryEditing] = useState(false);
  const [chapterNumberingMode, setChapterNumberingMode] = useState<ChapterNumberingMode>(
    () => readWorkbenchLayout().numbering ?? 'volume'
  );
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
  const [taskFocus, setTaskFocus] = useState<string>();
  const [compare, setCompare] = useState<string>();
  const [organizing, setOrganizing] = useState(false);
  const [safety, setSafety] = useState<false | 'backup' | 'check'>(false);
  const directoryKey = useMemo(
    () => JSON.stringify(volumes.map((v) => [v.id, v.title, v.chapters?.map((c) => [c.id, c.title])])),
    [volumes]
  );
  const studio = useStudioController(activeProject?.id, workspaceView, directoryKey);
  const comparing = workspaceView === 'writing' && !!compare && studio.chapters.some((c) => c.id === compare);
  const isFocusMode = focusMode && workspaceView === 'writing';
  const [viewportWidth, setViewportWidth] = useState(() => window.innerWidth);
  useEffect(() => {
    const onResize = () => setViewportWidth(window.innerWidth);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);
  const compact = viewportWidth < 900;
  const contextHidden =
    comparing || (compact && directoryEditing) || (workbenchLayout.contextHidden ?? viewportWidth < 1180);
  const isDirectoryCollapsed =
    workspaceView === 'writing' &&
    (workbenchLayout.directoryCollapsed || comparing || (compact && !contextHidden));

  const workbench = useRef<HTMLElement>(null);
  useEffect(() => {
    const root = workbench.current;
    if (!root || !isFocusMode) return;
    let timer: number;
    const show = () => {
      root.classList.remove('focus-quiet');
      window.clearTimeout(timer);
      timer = window.setTimeout(() => root.classList.add('focus-quiet'), 2200);
    };
    show();
    root.addEventListener('pointermove', show);
    root.addEventListener('pointerdown', show);
    return () => {
      window.clearTimeout(timer);
      root.classList.remove('focus-quiet');
      root.removeEventListener('pointermove', show);
      root.removeEventListener('pointerdown', show);
    };
  }, [isFocusMode]);
  const openQuick = () => {
    if (quick) {
      document.querySelector<HTMLTextAreaElement>('.idea-dock textarea')?.focus();
      return;
    }
    const title = findChapterDisplayTitle(volumes, currentChapter?.id, chapterNumberingMode) ?? '未命名章节';
    setQuick(workspaceView === 'writing' ? (editorRef.current?.capture(title) ?? {}) : {});
  };
  useQuickIdea(workspaceView !== 'creation' ? openQuick : undefined);

  const workbenchStyle = {
    '--studio-side': (workbenchLayout.contextWidth ?? 308) + 'px',
    '--nw-rail-width': `${workbenchLayout.railWidth}px`,
    '--nw-directory-width': isDirectoryCollapsed ? '0px' : `${workbenchLayout.directoryWidth}px`
  } as CSSProperties;

  useEffect(() => {
    window.novelWorkshop.app.savePreference(
      WORKBENCH_LAYOUT_KEY,
      JSON.stringify({ ...workbenchLayout, numbering: chapterNumberingMode })
    );
  }, [workbenchLayout, chapterNumberingMode]);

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

  const {
    latest: backupTime,
    error: backupError,
    setError: setBackupError,
    setLatest: setBackupTime
  } = useBackupStatus(activeProject?.id, autoBackupSettings?.autoBackupRoot);
  const failedReason = useRef<AutoBackupReason>();
  const retryBackup = async () => {
    await saveNow();
    if (!failedReason.current || !activeProject) {
      setSafety('backup');
      return;
    }
    await triggerAutoBackup(failedReason.current, true);
  };
  const triggerAutoBackup = useCallback(
    async (reason: AutoBackupReason, retry = false): Promise<void> => {
      if (!activeProject) {
        return;
      }
      try {
        const result = await window.novelWorkshop.autoBackup.run({
          projectId: activeProject.id,
          reason
        });
        if (!result.ok) throw new Error(result.error.message);
        if (retry && !result.data.created) {
          setSafety('backup');
          return;
        }
        if (result.data.created) {
          failedReason.current = undefined;
          setBackupTime(new Date().toISOString());
          setBackupError('');
          message.destroy('backup-failure');
        }
      } catch (error) {
        failedReason.current = reason;
        const detail = error instanceof Error ? error.message : '未知错误';
        setBackupError(detail);
        message.warning({ key: 'backup-failure', content: '自动备份失败，' + detail });
      }
    },
    [activeProject?.id, message, setBackupTime, setBackupError]
  );

  useEffect(() => {
    if (
      !activeProject ||
      !autoBackupSettings?.autoBackupEnabled ||
      !autoBackupSettings.autoBackupIntervalEnabled
    ) {
      return;
    }

    const timer = window.setInterval(
      () => {
        void triggerAutoBackup('interval');
      },
      autoBackupSettings.autoBackupIntervalMinutes * 60 * 1000
    );
    return () => window.clearInterval(timer);
  }, [activeProject?.id, autoBackupSettings, triggerAutoBackup]);

  const startWorkbenchResize = resizeHandler(workbenchLayout, setWorkbenchLayout);
  const { registry, flushSections } = useSaveScope();
  const { handleDirty, saveNow: saveBody } = useChapterSave(activeProject?.id, currentChapter?.id, () => {
    // Never await this inside the body queue. The plan may itself be waiting for that queue.
    const pending = studio.flushPlan.current?.() ?? Promise.resolve();
    void pending.then(
      () => triggerAutoBackup('dailyFirstSave'),
      () => {
        failedReason.current = 'dailyFirstSave';
        setBackupError('本章计划未保存，请先保存后重试自动备份');
      }
    );
  });
  const saveNow = useCallback(async () => {
    await saveBody();
    await flushSections();
    await saveBody();
  }, [saveBody, flushSections]);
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
        message.error({ key: chapterSaveMessage, content: '保存失败，窗口已保持打开' });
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
      message.error({ key: chapterSaveMessage, content: '修改尚未保存，暂时不能返回项目列表' });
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
        message.error({ key: chapterSaveMessage, content: '修改尚未保存，暂时不能切换工作区' });
        return;
      }
    }
    if (nextView !== 'writing') {
      setDirectoryEditing(false);
      setFocusMode(false);
    }
    setPlotFocus(undefined);
    setWorkspaceView(nextView);
  };

  const openChapterFromWorkspace = async (
    chapterId: string,
    query?: string,
    source?: IdeaSource,
    occurrence?: number
  ): Promise<void> => {
    try {
      await saveNow();
      if (chapterId !== currentChapter?.id) await selectChapter(chapterId);
      if (useWorkshopStore.getState().currentChapter?.id !== chapterId) return;
      setIdeaJump(source);
      setJump(query ? { id: chapterId, query, occurrence } : undefined);
      setWorkspaceView('writing');
      setFocusMode(false);
    } catch {
      message.error({ key: chapterSaveMessage, content: '修改尚未保存，暂时不能跳转' });
    }
  };

  useEffect(() => {
    if (workspaceView === 'writing' && jump?.id === currentChapter?.id && jump) {
      editorRef.current?.find(false, jump.query, jump.occurrence);
      setJump(undefined);
    }
  }, [jump, workspaceView, currentChapter?.id]);

  useEffect(() => {
    if (!ideaJump || workspaceView !== 'writing' || currentChapter?.id !== ideaJump.chapterId) return;
    if (!editorRef.current?.locate(ideaJump)) message.info('原文片段已变化，已回到记录时的大致位置');
    setIdeaJump(undefined);
  }, [ideaJump, workspaceView, currentChapter?.id, message]);

  const chapterIds = useMemo(
    () => volumes.flatMap((volume) => (volume.chapters ?? []).map((chapter) => chapter.id)),
    [volumes]
  );
  const currentIndex = currentChapter ? chapterIds.indexOf(currentChapter.id) : -1;
  const previous = chapterIds[currentIndex - 1];
  const next = currentIndex >= 0 ? chapterIds[currentIndex + 1] : undefined;
  const stepChapter = useCallback(
    async (id: string) => {
      try {
        await saveNow();
        await selectChapter(id);
      } catch {
        message.error({ key: chapterSaveMessage, content: '修改尚未保存，暂时不能切换章节' });
      }
    },
    [message, saveNow, selectChapter]
  );

  const leaveWritingSafely = async (): Promise<boolean> => {
    try {
      await saveNow();
      return true;
    } catch {
      message.error({ key: chapterSaveMessage, content: '修改尚未保存，暂时不能跳转' });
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

  const navigatePlot = async (target: PlotRef, anchor?: IdeaSource) => {
    if (!activeProject || !(await leaveWritingSafely())) return;
    if (target.kind === 'chapter') {
      if (!chapterIds.includes(target.id)) {
        const result = await window.novelWorkshop.project.open(activeProject.id);
        if (!result.ok) {
          message.error(result.error.message);
          return;
        }
        useWorkshopStore.setState({ volumes: result.data.volumes, activeProject: result.data.project });
      }
      await openChapterFromWorkspace(target.id, undefined, anchor);
      return;
    }
    setPlotFocus(target);
    setPlotVisit((n) => n + 1);
    setFocusMode(false);
    setDirectoryEditing(false);
    if (target.kind === 'outline') setFocusedOutlineId(target.id);
    if (target.kind === 'timeline') setFocusedTimelineEventId(target.id);
    if (target.kind === 'foreshadowing') setFocusedForeshadowingId(target.id);
    if (target.kind === 'character') setFocusedCharacterId(target.id);
    setWorkspaceView(
      target.kind === 'idea'
        ? 'creation'
        : target.kind === 'line'
          ? 'plot'
          : target.kind === 'character'
            ? 'characters'
            : target.kind
    );
  };
  const plots = usePlotController(
    activeProject?.id,
    workspaceView,
    directoryKey,
    navigatePlot,
    saveNow,
    () =>
      editorRef.current?.capture(
        findChapterDisplayTitle(volumes, currentChapter?.id, chapterNumberingMode) ?? '未命名章节'
      )?.source
  );

  const openCultivationLibrary = async (): Promise<void> => {
    const result = await window.novelWorkshop.app.openCultivationLibrary();
    if (!result.ok) {
      message.error(result.error.message);
    }
  };

  const handleRetrySave = useCallback(async (): Promise<void> => {
    try {
      await saveNow();
      message.success({ key: chapterSaveMessage, content: '正文已保存' });
    } catch (error) {
      message.error({
        key: chapterSaveMessage,
        content:
          error instanceof Error ? '保存失败。' + error.message : '正文或章节资料未保存，请检查输入和磁盘后重试'
      });
    }
  }, [message, saveNow]);

  useEffect(() => {
    if (workspaceView !== 'writing') return;
    const shortcut = (event: KeyboardEvent) => {
      if ((event.target as HTMLElement)?.closest('.reading-pane, .idea-dock')) return;
      if (event.isComposing || document.querySelector('.ant-modal-wrap:not([style*="display: none"])')) return;
      if (event.key === 'Escape') {
        if (editorRef.current?.closeFind()) event.preventDefault();
        else setFocusMode(false);
        return;
      }
      if (
        event.altKey &&
        !event.ctrlKey &&
        (event.key === 'ArrowUp' || event.key === 'ArrowDown') &&
        (event.target as HTMLElement)?.closest('.chapter-editor-shell')
      ) {
        event.preventDefault();
        const id = event.key === 'ArrowUp' ? previous : next;
        if (id && !event.repeat) void stepChapter(id);
        return;
      }
      if (!(event.ctrlKey || event.metaKey)) return;
      if (event.key.toLowerCase() === 's' && currentChapter) {
        event.preventDefault();
        void handleRetrySave();
      }
      if (['f', 'h'].includes(event.key.toLowerCase()) && currentChapter) {
        event.preventDefault();
        editorRef.current?.find(event.key.toLowerCase() === 'h');
      }
    };
    window.addEventListener('keydown', shortcut, true);
    return () => window.removeEventListener('keydown', shortcut, true);
  }, [workspaceView, currentChapter, handleRetrySave, previous, next, stepChapter]);

  const visitId =
    workspaceView === 'writing'
      ? currentChapter?.id
      : workspaceView === 'outline'
        ? focusedOutlineId
        : workspaceView === 'characters'
          ? focusedCharacterId
          : workspaceView === 'timeline'
            ? focusedTimelineEventId
            : workspaceView === 'foreshadowing'
              ? focusedForeshadowingId
              : workspaceView === 'tasks'
                ? taskFocus
                : plotFocus?.id;
  const { visits, setVisits } = useNavigationHistory(workspaceView, visitId, plotFocus);
  const travel = async (delta: number) => {
    let index = visits.index + delta;
    let v = visits.items[index];
    while (v?.view === 'writing' && !chapterIds.includes(v.id ?? '')) {
      index += delta;
      v = visits.items[index];
    }
    if (!v) return;
    if (workspaceView === 'profile' && (await bookProfileRef.current?.saveNow()) === false) return;
    if (!(await leaveWritingSafely())) return;
    if (v.view === 'writing' && v.id && v.id !== currentChapter?.id) {
      await selectChapter(v.id);
      if (useWorkshopStore.getState().currentChapter?.id !== v.id) return;
    }
    if (v.view === 'outline') setFocusedOutlineId(v.id);
    if (v.view === 'timeline') setFocusedTimelineEventId(v.id);
    if (v.view === 'characters') setFocusedCharacterId(v.id);
    if (v.view === 'foreshadowing') setFocusedForeshadowingId(v.id);
    if (v.view === 'tasks') setTaskFocus(v.id);
    setVisits({ ...visits, index });
    setPlotFocus(v.ref);
    setFocusMode(false);
    setWorkspaceView(v.view);
    if (v.view !== 'writing') {
      setDirectoryEditing(false);
      setPlotVisit((n) => n + 1);
    }
  };
  const reloadBook = async (id?: string) => {
    if (!activeProject) return;
    await useWorkshopStore.getState().openProject(activeProject.id, id);
    await studio.run({ op: 'read' });
    plots.refresh();
    setEditorRevision((n) => n + 1);
  };
  const folded = workbenchLayout.folded ?? [];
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

    if (workspaceView === 'plot') {
      return <PlotPage focus={plotFocus?.kind === 'line' ? plotFocus.id : undefined} />;
    }
    if (workspaceView === 'creation' || workspaceView === 'tasks' || workspaceView === 'progress') {
      return (
        <CreationPage
          key={workspaceView}
          focusTask={taskFocus}
          initialTab={workspaceView === 'creation' ? 'book' : workspaceView}
          onTab={(tab) => {
            setTaskFocus(undefined);
            setWorkspaceView(tab === 'inbox' || tab === 'book' ? 'creation' : tab);
          }}
          focusIdea={plotFocus?.kind === 'idea' ? plotFocus.id : undefined}
          book={activeProject}
          volumes={volumes}
          numbering={chapterNumberingMode}
          onLocate={(source) => void openChapterFromWorkspace(source.chapterId, undefined, source)}
        />
      );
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
          searchQuery={characterQuery}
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
          onOpenTask={(id) => {
            setTaskFocus(id);
            void switchWorkspace('tasks');
          }}
          memory={searchMemory.current}
          onField={(result, query) => {
            if (result.type === 'note') {
              studio.setPanel(5);
              setCompare(undefined);
              setWorkbenchLayout((old) => ({ ...old, contextHidden: false }));
            }
            focusResult(result, query);
          }}
          onOpenChapter={(chapterId, query, occurrence) =>
            void openChapterFromWorkspace(chapterId, query, undefined, occurrence)
          }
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
        <ChapterDirectory
          directoryEditMode={directoryEditing}
          setDirectoryEditMode={setDirectoryEditing}
          saveNow={saveNow}
          chapterNumberingMode={chapterNumberingMode}
          setChapterNumberingMode={setChapterNumberingMode}
          onCollapse={() => setWorkbenchLayout((layout) => ({ ...layout, directoryCollapsed: true }))}
          onResize={(event) => startWorkbenchResize('directory', event)}
        />
        <section className="editor-pane">
          <ChapterTabs select={stepChapter} flush={saveNow} />
          {organizing && (
            <DirectoryTools close={() => setOrganizing(false)} initial={currentChapter?.id} reload={reloadBook} />
          )}
          <div className="editor-titlebar">
            <Typography.Title level={2} ellipsis>
              {findChapterDisplayTitle(volumes, currentChapter?.id, chapterNumberingMode) ?? '未选择章节'}
            </Typography.Title>
            {currentChapter && (
              <div className="chapter-options">
                <Button
                  size="small"
                  disabled={directoryEditing}
                  onClick={() =>
                    void plots.attempt(async () => {
                      await saveNow();
                      setOrganizing(true);
                    })
                  }
                >
                  整理章节
                </Button>
                <Button
                  size="small"
                  disabled={directoryEditing}
                  icon={<SplitCellsOutlined />}
                  onClick={() =>
                    void plots.attempt(async () => {
                      await saveNow();
                      setCompare(comparing ? undefined : (previous ?? next ?? currentChapter.id));
                    })
                  }
                >
                  {comparing ? '退出对照' : '双栏对照'}
                </Button>
              </div>
            )}
            {currentChapter && (
              <Button
                size="small"
                icon={<HistoryOutlined />}
                onClick={async () => {
                  try {
                    await saveNow();
                    setHistoryOpen(true);
                  } catch {
                    message.error({ key: chapterSaveMessage, content: '请先保存当前修改，再查看历史版本' });
                  }
                }}
              >
                历史版本
              </Button>
            )}
            {!comparing && (
              <Tooltip placement="bottom" title={contextHidden ? '展开章节资料' : '收起章节资料'}>
                <Button
                  type="text"
                  aria-label="切换章节资料"
                  disabled={compact && directoryEditing}
                  icon={contextHidden ? <LeftOutlined /> : <RightOutlined />}
                  onClick={() => {
                    setWorkbenchLayout((layout) => ({ ...layout, contextHidden: !contextHidden }));
                  }}
                />
              </Tooltip>
            )}
          </div>
          <div className={'writing-columns' + (comparing ? ' comparing' : '')}>
            {comparing && compare && (
              <ReadingPane key={compare} id={compare} change={setCompare} close={() => setCompare(undefined)} />
            )}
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
          </div>
        </section>

        <aside className="context-pane">
          <div
            className="studio-resize"
            role="separator"
            aria-label="调整章节资料宽度"
            onPointerDown={(e) => startWorkbenchResize('context', e)}
          />
          {activeProject && currentChapter ? (
            <RightContextPanel
              flushBody={saveBody}
              ideaRevision={ideaRevision}
              onInsertIdea={(content) => editorRef.current?.insertIdea(content)}
              key={currentChapter.id + editorRevision}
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
    comparing ? 'has-compare' : '',
    contextHidden ? 'context-hidden' : '',
    isFocusMode ? 'focus-mode' : ''
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <main ref={workbench} className={workbenchClassName} style={workbenchStyle}>
      <header className="top-menu">
        <Space>
          <Tooltip title="返回项目列表">
            <Button icon={<ArrowLeftOutlined />} onClick={() => void handleBack()} />
          </Tooltip>
          <Button
            aria-label="后退"
            disabled={visits.index <= 0}
            icon={<LeftOutlined />}
            onClick={() => void travel(-1)}
          />
          <Button
            aria-label="前进"
            disabled={visits.index >= visits.items.length - 1}
            icon={<RightOutlined />}
            onClick={() => void travel(1)}
          />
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
          {['profile', 'outline', 'timeline', 'characters', 'foreshadowing'].includes(workspaceView) && (
            <Button
              icon={<SaveOutlined />}
              onClick={() =>
                void plots.attempt(async () => {
                  if (workspaceView === 'profile' && (await bookProfileRef.current?.saveNow()) === false)
                    throw new Error('作品资料保存失败，请检查表单后重试');
                  await saveNow();
                  message.success('当前页面修改已提交');
                })
              }
            >
              保存
            </Button>
          )}
          {workspaceView === 'writing' && currentChapter ? (
            <Button
              title="保存正文 Ctrl+S"
              icon={saveState === 'failed' ? <ReloadOutlined /> : <SaveOutlined />}
              type="primary"
              loading={saveState === 'saving'}
              onClick={() => void handleRetrySave()}
            >
              {saveState === 'failed' ? '重试保存' : '保存'}
            </Button>
          ) : null}
        </Space>
      </header>

      <aside className="project-rail">
        {groups.map(([group, items]) => (
          <div className="rail-group" key={group}>
            <button
              className="rail-group-head"
              aria-expanded={!folded.includes(group)}
              onClick={() =>
                setWorkbenchLayout((layout) => ({
                  ...layout,
                  folded: folded.includes(group) ? folded.filter((g) => g !== group) : [...folded, group]
                }))
              }
            >
              {group}
              <DownOutlined rotate={folded.includes(group) ? -90 : 0} />
            </button>
            {!folded.includes(group) &&
              items.map(([view, name, icon]) => (
                <Button
                  key={view}
                  block
                  type={workspaceView === view ? 'primary' : 'text'}
                  icon={icon}
                  onClick={async () => {
                    if (view === 'library') return openCultivationLibrary();
                    if (view === 'safety') {
                      if (workspaceView === 'profile' && (await bookProfileRef.current?.saveNow()) === false)
                        return;
                      if (await leaveWritingSafely()) setSafety('check');
                      return;
                    }
                    if (view === 'profile') setProfileFocus(undefined);
                    if (view === 'tasks') setTaskFocus(undefined);
                    await switchWorkspace(view);
                  }}
                >
                  {name}
                </Button>
              ))}
          </div>
        ))}
        <div
          aria-label="调整本书工作区宽度"
          className="rail-resize-handle"
          role="separator"
          onPointerDown={(event) => startWorkbenchResize('rail', event)}
        />
      </aside>

      <SaveScope.Provider value={registry}>
        {quick && activeProject && (
          <IdeaComposer
            inline={workspaceView === 'writing'}
            projectId={activeProject.id}
            {...quick}
            onClose={(saved) => {
              if (saved) setIdeaRevision((n) => n + 1);
              setQuick(undefined);
              if (workspaceView === 'writing') window.requestAnimationFrame(() => editorRef.current?.focus());
            }}
          />
        )}
        <StudioContext.Provider value={studio}>
          <PlotContext.Provider value={plots}>
            <Suspense
              key={plotVisit}
              fallback={
                <section className="workspace-module-pane centered-screen">
                  <Spin />
                </section>
              }
            >
              <SearchReadyContext.Provider value={searchReady}>
                {renderWorkspaceContent()}
              </SearchReadyContext.Provider>
            </Suspense>
          </PlotContext.Provider>
        </StudioContext.Provider>
      </SaveScope.Provider>

      {isDirectoryCollapsed && !isFocusMode && !comparing ? (
        <Tooltip title="展开正文目录">
          <Button
            className="directory-expand-button"
            icon={<RightOutlined />}
            onClick={() =>
              setWorkbenchLayout((layout) => ({
                ...layout,
                directoryCollapsed: false,
                ...(compact ? { contextHidden: true } : {})
              }))
            }
          >
            目录
          </Button>
        </Tooltip>
      ) : null}

      <StatusBar
        savedAt={currentChapter?.lastSavedAt}
        backupTime={backupTime}
        backupError={backupError}
        autoEnabled={autoBackupSettings?.autoBackupEnabled}
        canRetry={!!failedReason.current}
        retrySave={handleRetrySave}
        retryBackup={() => void plots.attempt(retryBackup)}
        openSafety={() =>
          void plots.attempt(async () => {
            await saveNow();
            setSafety('backup');
          })
        }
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
            <Button
              className="focus-exit-button"
              icon={<FullscreenExitOutlined />}
              onClick={() => setFocusMode(false)}
            />
          </Tooltip>
        </>
      ) : null}

      {activeProject ? (
        <>
          {safety && (
            <RecoveryCenter
              showBackups={safety === 'backup'}
              books={[activeProject]}
              onClose={async (id) => {
                setSafety(false);
                await reloadBook(id ?? currentChapter?.id);
                setPlotVisit((n) => n + 1);
                if (id) setWorkspaceView('writing');
              }}
            />
          )}
          {historyOpen && currentChapter && (
            <RecoveryCenter
              books={[activeProject]}
              chapterId={currentChapter.id}
              onClose={async (chapterId) => {
                if (chapterId) {
                  await useWorkshopStore.getState().openProject(activeProject.id, chapterId);
                  setEditorRevision((value) => value + 1);
                }
                setHistoryOpen(false);
              }}
            />
          )}
          {bookFind && (
            <TextReplaceModal
              initial={bookFind}
              numbering={chapterNumberingMode}
              projectId={activeProject.id}
              onBeforeBookPreview={saveNow}
              onBookReplaced={async (result) => {
                await applyTextReplaceResult(result);
                if (currentChapter && result.updatedChapterIds.includes(currentChapter.id))
                  setEditorRevision((n) => n + 1);
              }}
              onClose={() => setBookFind(undefined)}
            />
          )}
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
