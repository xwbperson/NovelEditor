import type { ChapterNumberingMode } from '../writing/directory';
export type WorkspaceView =
  | 'tasks'
  | 'progress'
  | 'plot'
  | 'creation'
  | 'profile'
  | 'writing'
  | 'outline'
  | 'characters'
  | 'timeline'
  | 'foreshadowing'
  | 'search';
export type WorkbenchLayout = {
  railWidth: number;
  directoryWidth: number;
  directoryCollapsed: boolean;
  contextHidden?: boolean;
  contextWidth?: number;
  folded?: string[];
  numbering?: ChapterNumberingMode;
};

export const WORKBENCH_LAYOUT_KEY = 'novel-workshop-workbench-layout';
export const DEFAULT_WORKBENCH_LAYOUT: WorkbenchLayout = {
  railWidth: 104,
  directoryWidth: 286,
  directoryCollapsed: false
};
export const RAIL_WIDTH_RANGE = { min: 104, max: 180 };
export const DIRECTORY_WIDTH_RANGE = { min: 220, max: 520 };

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function readWorkbenchLayout(): WorkbenchLayout {
  try {
    const raw = window.localStorage.getItem(WORKBENCH_LAYOUT_KEY);
    if (!raw) {
      return DEFAULT_WORKBENCH_LAYOUT;
    }
    const parsed = JSON.parse(raw) as Partial<WorkbenchLayout>;
    return {
      railWidth: clamp(
        Number(parsed.railWidth) || DEFAULT_WORKBENCH_LAYOUT.railWidth,
        RAIL_WIDTH_RANGE.min,
        RAIL_WIDTH_RANGE.max
      ),
      directoryWidth: clamp(
        Number(parsed.directoryWidth) || DEFAULT_WORKBENCH_LAYOUT.directoryWidth,
        DIRECTORY_WIDTH_RANGE.min,
        DIRECTORY_WIDTH_RANGE.max
      ),
      directoryCollapsed: parsed.directoryCollapsed === true,
      folded: Array.isArray(parsed.folded) ? parsed.folded : [],
      contextWidth: clamp(Number(parsed.contextWidth) || 308, 260, 480),
      numbering: parsed.numbering === 'book' ? 'book' : 'volume',
      contextHidden: typeof parsed.contextHidden === 'boolean' ? parsed.contextHidden : undefined
    };
  } catch {
    return DEFAULT_WORKBENCH_LAYOUT;
  }
}

export function resizeHandler(
  workbenchLayout: WorkbenchLayout,
  setWorkbenchLayout: React.Dispatch<React.SetStateAction<WorkbenchLayout>>
) {
  const startWorkbenchResize = (
    target: 'rail' | 'directory' | 'context',
    event: React.PointerEvent<HTMLDivElement>
  ): void => {
    event.preventDefault();
    const startX = event.clientX;
    const startWidth =
      target === 'context'
        ? (workbenchLayout.contextWidth ?? 308)
        : target === 'rail'
          ? workbenchLayout.railWidth
          : workbenchLayout.directoryWidth;

    const handlePointerMove = (moveEvent: PointerEvent): void => {
      const nextWidth = startWidth + moveEvent.clientX - startX;
      setWorkbenchLayout((layout) => {
        if (target === 'context')
          return { ...layout, contextWidth: clamp(startWidth + startX - moveEvent.clientX, 260, 480) };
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

  return startWorkbenchResize;
}
