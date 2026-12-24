import { Suspense, useMemo, useRef, useState } from 'react';
import { App, Spin } from 'antd';
import { SearchReadyContext } from '../features/writing/useSearchFocus';
import { SaveScope } from '../features/writing/useSectionSave';
import type { ChapterEditorHandle } from '../components/ChapterEditor';
import { findChapterDisplayTitle } from '../features/writing/directory';
import type { WorkspaceView } from '../features/workbench/layout';
import { useWorkbenchSave } from '../features/workbench/useWorkbenchSave';
import { useWorkbenchLayout } from '../features/workbench/useWorkbenchLayout';
import { useWorkbenchNavigation } from '../features/workbench/useWorkbenchNavigation';
import { WorkbenchControls } from '../features/workbench/WorkbenchControls';
import { WorkbenchStatus } from '../features/workbench/WorkbenchStatus';
import { WritingView } from '../features/workbench/WritingView';
import { WorkspaceModules } from '../features/workbench/WorkspaceModules';
import { StudioContext, useStudioController } from '../features/writing/studio';
import { PlotContext, usePlotController } from '../features/plot/context';
import type { IdeaSource } from '@shared/types/creation';
import { IdeaComposer, useQuickIdea } from '../features/creation/IdeaComposer';
import { RecoveryCenter } from '../components/RecoveryCenter';
import { ProjectProfileModal, type ProjectProfileValue } from '../components/ProjectProfileModal';
import { TextReplaceModal, type FindValues } from '../components/TextReplaceModal';
import { useWorkshopStore } from '../stores/workshopStore';

export function BookEditorPage(): JSX.Element {
  const { message } = App.useApp();
  const [workspaceView, setWorkspaceView] = useState<WorkspaceView>('writing');
  const [projectProfileOpen, setProjectProfileOpen] = useState(false);
  const [bookFind, setBookFind] = useState<FindValues>();
  const [ideaRevision, setIdeaRevision] = useState(0);
  const [quick, setQuick] = useState<{ source?: IdeaSource; selected?: string }>();
  const [savingProjectProfile, setSavingProjectProfile] = useState(false);
  const editorRef = useRef<ChapterEditorHandle>(null);
  const activeProject = useWorkshopStore((state) => state.activeProject);
  const volumes = useWorkshopStore((state) => state.volumes);
  const currentChapter = useWorkshopStore((state) => state.currentChapter);
  const updateProject = useWorkshopStore((state) => state.updateProject);
  const applyTextReplaceResult = useWorkshopStore((state) => state.applyTextReplaceResult);
  const [compare, setCompare] = useState<string>();
  const directoryKey = useMemo(
    () => JSON.stringify(volumes.map((v) => [v.id, v.title, v.chapters?.map((c) => [c.id, c.title])])),
    [volumes]
  );
  const studio = useStudioController(activeProject?.id, workspaceView, directoryKey);
  const comparing = workspaceView === 'writing' && !!compare && studio.chapters.some((c) => c.id === compare);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [editorRevision, setEditorRevision] = useState(0);

  const saving = useWorkbenchSave(activeProject?.id, currentChapter?.id, studio.flushPlan);
  const { saveNow, registry, safety, setSafety } = saving;
  const navigation = useWorkbenchNavigation(workspaceView, setWorkspaceView, editorRef, saveNow);
  const { focusMode, directoryEditing, navigatePlot, searchReady, plotVisit, setPlotVisit } = navigation;
  const layout = useWorkbenchLayout(workspaceView, focusMode, comparing, directoryEditing);
  const { workbench, workbenchClassName, workbenchStyle, chapterNumberingMode } = layout;
  const capture = () =>
    editorRef.current?.capture(
      findChapterDisplayTitle(volumes, currentChapter?.id, chapterNumberingMode) ?? '未命名章节'
    );
  const plots = usePlotController(
    activeProject?.id,
    workspaceView,
    directoryKey,
    navigatePlot,
    saveNow,
    () => capture()?.source
  );
  const openQuick = () => {
    if (quick) {
      document.querySelector<HTMLTextAreaElement>('.idea-dock textarea')?.focus();
      return;
    }
    setQuick(workspaceView === 'writing' ? (capture() ?? {}) : {});
  };
  useQuickIdea(workspaceView !== 'creation' ? openQuick : undefined);
  const reloadBook = async (id?: string) => {
    if (!activeProject) return;
    await useWorkshopStore.getState().openProject(activeProject.id, id);
    await studio.run({ op: 'read' });
    plots.refresh();
    setEditorRevision((n) => n + 1);
  };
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

  return (
    <main ref={workbench} className={workbenchClassName} style={workbenchStyle}>
      <WorkbenchControls
        layout={layout}
        navigation={navigation}
        saving={saving}
        comparing={comparing}
        setProjectProfileOpen={setProjectProfileOpen}
      />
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
                {!activeProject ? (
                  <section className="workspace-module-pane" />
                ) : workspaceView === 'writing' ? (
                  <WritingView
                    navigation={navigation}
                    saving={saving}
                    layout={layout}
                    editorRef={editorRef}
                    compare={compare}
                    comparing={comparing}
                    setCompare={setCompare}
                    reloadBook={reloadBook}
                    editorRevision={editorRevision}
                    ideaRevision={ideaRevision}
                    openQuick={openQuick}
                    setBookFind={setBookFind}
                    setHistoryOpen={setHistoryOpen}
                  />
                ) : (
                  <WorkspaceModules
                    navigation={navigation}
                    bookProfileRef={saving.bookProfileRef}
                    chapterNumberingMode={chapterNumberingMode}
                    onShowNotes={() => {
                      studio.setPanel(5);
                      setCompare(undefined);
                      layout.setWorkbenchLayout((old) => ({ ...old, contextHidden: false }));
                    }}
                  />
                )}
              </SearchReadyContext.Provider>
            </Suspense>
          </PlotContext.Provider>
        </StudioContext.Provider>
      </SaveScope.Provider>

      <WorkbenchStatus saving={saving} chapterNumberingMode={chapterNumberingMode} />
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
