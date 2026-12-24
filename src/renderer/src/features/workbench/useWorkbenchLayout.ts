import { useEffect, useState, useRef, type CSSProperties } from 'react';
import type { ChapterNumberingMode } from '../writing/directory';
import {
  type WorkspaceView,
  type WorkbenchLayout,
  readWorkbenchLayout,
  resizeHandler,
  WORKBENCH_LAYOUT_KEY
} from './layout';

export function useWorkbenchLayout(
  workspaceView: WorkspaceView,
  focusMode: boolean,
  comparing: boolean,
  directoryEditing: boolean
) {
  const [workbenchLayout, setWorkbenchLayout] = useState<WorkbenchLayout>(() => readWorkbenchLayout());
  const [chapterNumberingMode, setChapterNumberingMode] = useState<ChapterNumberingMode>(
    () => workbenchLayout.numbering ?? 'volume'
  );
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

  const startWorkbenchResize = resizeHandler(workbenchLayout, setWorkbenchLayout);
  const folded = workbenchLayout.folded ?? [];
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

  return {
    workbench,
    workbenchClassName,
    workbenchStyle,
    isFocusMode,
    isDirectoryCollapsed,
    compact,
    contextHidden,
    folded,
    chapterNumberingMode,
    setChapterNumberingMode,
    setWorkbenchLayout,
    startWorkbenchResize
  };
}
export type LayoutControls = ReturnType<typeof useWorkbenchLayout>;
