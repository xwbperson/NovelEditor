import { useState, useRef, useMemo, useCallback, useEffect, type RefObject } from 'react';
import { App } from 'antd';
import type { IdeaSource } from '@shared/types/creation';
import type { Ref as PlotRef } from '@shared/types/plot';
import type { ChapterEditorHandle } from '../../components/ChapterEditor';
import { useWorkshopStore } from '../../stores/workshopStore';
import { chapterSaveMessage } from '../writing/useChapterSave';
import { useSearchFocus } from '../writing/useSearchFocus';
import type { WorkspaceView } from './layout';
import { historyStep, plotVisit as fromPlot, type Visit } from './history';
import { useNavigationHistory } from './navigation';

export function useWorkbenchNavigation(
  workspaceView: WorkspaceView,
  setWorkspaceView: (view: WorkspaceView) => void,
  editorRef: RefObject<ChapterEditorHandle>,
  saveNow: () => Promise<void>
) {
  const { message } = App.useApp();
  const [focusMode, setFocusMode] = useState(false);
  const [plotVisit, setPlotVisit] = useState(0);
  const [ideaJump, setIdeaJump] = useState<IdeaSource>();
  const [jump, setJump] = useState<{ id: string; query: string; occurrence?: number }>();
  const { focusResult, characterQuery, ready: searchReady } = useSearchFocus(workspaceView);
  const searchMemory = useRef<import('../../pages/SearchPage').SearchMemory>({ query: '', scope: 'all' });
  const [directoryEditing, setDirectoryEditing] = useState(false);
  const activeProject = useWorkshopStore((state) => state.activeProject);
  const volumes = useWorkshopStore((state) => state.volumes);
  const currentChapter = useWorkshopStore((state) => state.currentChapter);
  const closeProject = useWorkshopStore((state) => state.closeProject);
  const selectChapter = useWorkshopStore((state) => state.selectChapter);

  const lastDetail = useRef<Partial<Record<WorkspaceView, string>>>({});
  const [target, setTarget] = useState<Omit<Visit, 'view'>>({});
  const { id: focusedId, ref: plotFocus } = target;
  const { visits, setVisits } = useNavigationHistory({
    view: workspaceView,
    id: workspaceView === 'writing' ? currentChapter?.id : focusedId,
    ref: plotFocus
  });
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
  const back = historyStep(visits, -1, chapterIds);
  const forward = historyStep(visits, 1, chapterIds);
  const leaveWritingSafely = useCallback(async () => {
    try {
      await saveNow();
      return true;
    } catch (error) {
      message.error({
        key: chapterSaveMessage,
        content: error instanceof Error ? '尚未保存，' + error.message : '修改尚未保存，暂时不能跳转'
      });
      return false;
    }
  }, [saveNow, message]);

  const loadChapter = useCallback(
    async (id: string) => {
      if (id === currentChapter?.id) return true;
      if (!chapterIds.includes(id) && activeProject) {
        const result = await window.novelWorkshop.project.open(activeProject.id);
        if (!result.ok) {
          message.error(result.error.message);
          return false;
        }
        useWorkshopStore.setState({ volumes: result.data.volumes, activeProject: result.data.project });
      }
      try {
        await selectChapter(id);
      } catch {
        message.error('章节加载失败，请刷新后重试');
        return false;
      }
      return useWorkshopStore.getState().currentChapter?.id === id;
    },
    [activeProject, chapterIds, currentChapter?.id, message, selectChapter]
  );
  const stepChapter = useCallback(
    async (id: string) => {
      if (id !== currentChapter?.id && (await leaveWritingSafely())) await loadChapter(id);
    },
    [currentChapter?.id, leaveWritingSafely, loadChapter]
  );
  const handleBack = async () => {
    if (!(await leaveWritingSafely())) return;
    closeProject();
    void useWorkshopStore.getState().loadProjects();
  };

  // All navigation paths commit only after the current form and manuscript have saved.
  const navigate = async (
    visit: Visit,
    options: { index?: number; query?: string; source?: IdeaSource; occurrence?: number } = {}
  ) => {
    if (!(await leaveWritingSafely())) return;
    const { view, id, ref } = visit;
    if (view === 'writing' && id && !(await loadChapter(id))) return;
    setJump(id && options.query ? { id, query: options.query, occurrence: options.occurrence } : undefined);
    setIdeaJump(options.source);
    if (options.index !== undefined) setVisits({ ...visits, index: options.index });
    if (view !== 'writing') {
      setDirectoryEditing(false);
      if (ref || options.index !== undefined) setPlotVisit((n) => n + 1);
    }
    setFocusMode(false);
    if (['outline', 'timeline', 'characters', 'foreshadowing'].includes(view)) lastDetail.current[view] = id;
    setTarget(view === 'writing' ? {} : { id, ref });
    setWorkspaceView(view);
  };
  const travel = async (delta: -1 | 1) => {
    const step = delta === -1 ? back : forward;
    if (step) await navigate(step.visit, { index: step.index });
  };
  const switchWorkspace = (view: WorkspaceView, id?: string) =>
    navigate({ view, id: id ?? lastDetail.current[view] });
  const openChapterFromWorkspace = (id: string, query?: string, source?: IdeaSource, occurrence?: number) =>
    navigate({ view: 'writing', id }, { query, source, occurrence });
  const navigatePlot = (ref: PlotRef, source?: IdeaSource) => navigate(fromPlot(ref), { source });
  const openOutlineNode = (id: string) => switchWorkspace('outline', id);
  const openCharacter = (id: string) => switchWorkspace('characters', id);
  const openTimelineEvent = (id: string) => switchWorkspace('timeline', id);
  const openForeshadowing = (id: string) => switchWorkspace('foreshadowing', id);
  const openBookProfile = (id?: string) => switchWorkspace('profile', id);

  return {
    workspaceView,
    focusedId,
    plotFocus,
    plotVisit,
    setPlotVisit,
    focusMode,
    setFocusMode,
    directoryEditing,
    setDirectoryEditing,
    focusResult,
    characterQuery,
    searchReady,
    searchMemory,
    previous,
    next,
    stepChapter,
    travel,
    canGoBack: !!back,
    canGoForward: !!forward,
    handleBack,
    switchWorkspace,
    leaveWritingSafely,
    openChapterFromWorkspace,
    navigatePlot,
    openOutlineNode,
    openCharacter,
    openTimelineEvent,
    openForeshadowing,
    openBookProfile
  };
}
export type WorkbenchNavigation = ReturnType<typeof useWorkbenchNavigation>;
