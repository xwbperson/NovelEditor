import type { WorkspaceView } from './layout';
import type { Ref as PlotRef } from '@shared/types/plot';

export type Visit = { view: WorkspaceView; id?: string; ref?: PlotRef };
export type HistoryState = { items: Visit[]; index: number };

export function recordVisit(old: HistoryState, visit: Visit): HistoryState {
  if (visit.view === 'writing' && !visit.id) return old;
  const prev = old.items[old.index];
  if (prev?.view === visit.view && prev.id === visit.id) return old;
  const items = [...old.items.slice(0, old.index + 1), visit].slice(-80);
  return { items, index: items.length - 1 };
}

export function historyStep(history: HistoryState, delta: 1 | -1, chapterIds: readonly string[]) {
  for (let index = history.index + delta; index >= 0 && index < history.items.length; index += delta) {
    const visit = history.items[index]!;
    if (visit.view !== 'writing' || chapterIds.includes(visit.id ?? '')) return { visit, index };
  }
}

const plotViews = {
  line: 'plot',
  idea: 'creation',
  character: 'characters',
  chapter: 'writing',
  outline: 'outline',
  timeline: 'timeline',
  foreshadowing: 'foreshadowing'
} as const;

export function plotVisit(ref: PlotRef): Visit {
  return { view: plotViews[ref.kind], id: ref.id, ref };
}
