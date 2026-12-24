import { lazy } from 'react';
import type { WorkbenchNavigation } from './useWorkbenchNavigation';
import type { WorkbenchSave } from './useWorkbenchSave';
import type { LayoutControls } from './useWorkbenchLayout';
import { useWorkshopStore } from '../../stores/workshopStore';
import { PlotPage } from '../plot/PlotPage';
const CreationPage = lazy(() =>
  import('../creation/CreationPage').then((module) => ({ default: module.CreationPage }))
);
const CharactersPage = lazy(() =>
  import('../../pages/CharactersPage').then((page) => ({ default: page.CharactersPage }))
);
const OutlinePage = lazy(() => import('../../pages/OutlinePage').then((page) => ({ default: page.OutlinePage })));
const SearchPage = lazy(() => import('../../pages/SearchPage').then((page) => ({ default: page.SearchPage })));
const TimelinePage = lazy(() =>
  import('../../pages/TimelinePage').then((page) => ({ default: page.TimelinePage }))
);
const ForeshadowingPage = lazy(() =>
  import('../../pages/ForeshadowingPage').then((page) => ({ default: page.ForeshadowingPage }))
);
const BookProfilePage = lazy(() =>
  import('../../pages/BookProfilePage').then((page) => ({ default: page.BookProfilePage }))
);

type Props = {
  navigation: WorkbenchNavigation;
  bookProfileRef: WorkbenchSave['bookProfileRef'];
  chapterNumberingMode: LayoutControls['chapterNumberingMode'];
  onShowNotes: () => void;
};
export function WorkspaceModules({ navigation, bookProfileRef, chapterNumberingMode, onShowNotes }: Props) {
  const {
    workspaceView,
    plotFocus,
    focusedId,
    characterQuery,
    switchWorkspace,
    openChapterFromWorkspace,
    openForeshadowing,
    openOutlineNode,
    openCharacter,
    openTimelineEvent,
    openBookProfile,
    focusResult,
    searchMemory
  } = navigation;
  const activeProject = useWorkshopStore((state) => state.activeProject);
  const volumes = useWorkshopStore((state) => state.volumes);
  const applyBookProfileInfo = useWorkshopStore((state) => state.applyBookProfileInfo);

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
        focusTask={focusedId}
        initialTab={workspaceView === 'creation' ? 'book' : workspaceView}
        onTab={(tab) => {
          void switchWorkspace(tab === 'inbox' || tab === 'book' ? 'creation' : tab);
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
        focusSection={focusedId ? 'worldview' : 'info'}
        focusEntryId={focusedId}
      />
    );
  }

  if (workspaceView === 'outline') {
    return (
      <OutlinePage
        projectId={activeProject.id}
        volumes={volumes}
        focusNodeId={focusedId}
        onOpenChapter={openChapterFromWorkspace}
      />
    );
  }

  if (workspaceView === 'characters') {
    return (
      <CharactersPage
        projectId={activeProject.id}
        volumes={volumes}
        searchQuery={characterQuery}
        focusCharacterId={focusedId}
        onOpenChapter={openChapterFromWorkspace}
        onOpenForeshadowing={openForeshadowing}
      />
    );
  }

  if (workspaceView === 'timeline') {
    return (
      <TimelinePage
        projectId={activeProject.id}
        volumes={volumes}
        focusEventId={focusedId}
        onOpenChapter={openChapterFromWorkspace}
      />
    );
  }

  if (workspaceView === 'foreshadowing') {
    return (
      <ForeshadowingPage
        projectId={activeProject.id}
        volumes={volumes}
        focusForeshadowingId={focusedId}
        onOpenChapter={openChapterFromWorkspace}
        onOpenCharacter={openCharacter}
      />
    );
  }

  if (workspaceView === 'search') {
    return (
      <SearchPage
        projectId={activeProject.id}
        onOpenTask={(id) => void switchWorkspace('tasks', id)}
        memory={searchMemory.current}
        onField={(result, query) => {
          if (result.type === 'note') onShowNotes();
          focusResult(result, query);
        }}
        onOpenChapter={(chapterId, query, occurrence) =>
          void openChapterFromWorkspace(chapterId, query, undefined, occurrence)
        }
        onOpenOutline={openOutlineNode}
        onOpenCharacter={openCharacter}
        onOpenTimeline={openTimelineEvent}
        onOpenProfile={() => void openBookProfile()}
        onOpenWorldview={openBookProfile}
        onOpenForeshadowing={openForeshadowing}
      />
    );
  }

  return null;
}
