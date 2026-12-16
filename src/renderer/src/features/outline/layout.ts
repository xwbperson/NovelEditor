import type { OutlineNode, OutlineStatus, VolumeSummary } from '@shared/types/domain';
import { chapterDisplayTitle, volumeDisplayTitle } from '@shared/utils/numbering';
export type OutlineTreeNode = {
  node: OutlineNode;
  children: OutlineTreeNode[];
};

export type OutlineEdgePath = {
  key: string;
  d: string;
  arrow: string;
  status: OutlineStatus;
};

export type OutlineCanvasSize = {
  width: number;
  height: number;
};

export type OutlineViewport = {
  x: number;
  y: number;
  scale: number;
};

export type OutlinePanState = {
  pointerId: number;
  startX: number;
  startY: number;
  originX: number;
  originY: number;
};

export type OutlineNodeAction = 'add-sibling' | 'add-child' | 'delete';

export const DEFAULT_OUTLINE_VIEWPORT: OutlineViewport = { x: 0, y: 0, scale: 1 };
export const MIN_OUTLINE_SCALE = 0.5;
export const MAX_OUTLINE_SCALE = 1.8;
export const LOCATE_ROOT_TOP_OFFSET = 72;

export const statusOptions: Array<{ value: OutlineStatus; label: string }> = [
  { value: 'idea', label: '想法' },
  { value: 'planned', label: '已规划' },
  { value: 'writing', label: '写作中' },
  { value: 'done', label: '已完成' },
  { value: 'discarded', label: '废弃' }
];

export const statusMeta: Record<OutlineStatus, { label: string; color: string }> = {
  idea: { label: '想法', color: 'default' },
  planned: { label: '已规划', color: 'processing' },
  writing: { label: '写作中', color: 'warning' },
  done: { label: '已完成', color: 'success' },
  discarded: { label: '废弃', color: 'error' }
};

export function buildOutlineTree(nodes: OutlineNode[]): OutlineTreeNode[] {
  const byParent = new Map<string, OutlineNode[]>();
  const sortedNodes = [...nodes].sort((a, b) => {
    if ((a.parentId ?? '') !== (b.parentId ?? '')) {
      return (a.parentId ?? '').localeCompare(b.parentId ?? '');
    }
    if (a.sortOrder !== b.sortOrder) {
      return a.sortOrder - b.sortOrder;
    }
    return a.createdAt.localeCompare(b.createdAt);
  });

  for (const node of sortedNodes) {
    const parentKey = node.parentId ?? 'root';
    byParent.set(parentKey, [...(byParent.get(parentKey) ?? []), node]);
  }

  const toTree = (parentKey: string): OutlineTreeNode[] =>
    (byParent.get(parentKey) ?? []).map((node) => ({
      node,
      children: toTree(node.id)
    }));

  return toTree('root');
}

export function chapterOptions(volumes: VolumeSummary[]): Array<{ value: string; label: string }> {
  return volumes.flatMap((volume, volumeIndex) =>
    (volume.chapters ?? []).map((chapter, chapterIndex) => ({
      value: chapter.id,
      label: `${volumeDisplayTitle(volumeIndex + 1, volume.title)} / ${chapterDisplayTitle(chapterIndex + 1, chapter.title)}`
    }))
  );
}

export function placeNodeAfter(nodes: OutlineNode[], nodeId: string, afterNodeId: string): OutlineNode[] {
  const node = nodes.find((item) => item.id === nodeId);
  const afterNode = nodes.find((item) => item.id === afterNodeId);
  if (!node || !afterNode || (node.parentId ?? null) !== (afterNode.parentId ?? null)) {
    return nodes;
  }

  const siblingIds = nodes
    .filter((item) => (item.parentId ?? null) === (afterNode.parentId ?? null) && item.id !== nodeId)
    .sort((a, b) => {
      if (a.sortOrder !== b.sortOrder) {
        return a.sortOrder - b.sortOrder;
      }
      return a.createdAt.localeCompare(b.createdAt);
    })
    .map((item) => item.id);
  const afterIndex = siblingIds.indexOf(afterNodeId);
  if (afterIndex < 0) {
    return nodes;
  }

  const orderedSiblingIds = [...siblingIds.slice(0, afterIndex + 1), nodeId, ...siblingIds.slice(afterIndex + 1)];
  const sortOrderById = new Map(orderedSiblingIds.map((id, index) => [id, index]));

  return nodes.map((item) => {
    const sortOrder = sortOrderById.get(item.id);
    return sortOrder === undefined ? item : { ...item, sortOrder };
  });
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function canStartCanvasPan(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) {
    return false;
  }

  return !target.closest(
    '.outline-flow-card, .outline-node-title-input, button, input, textarea, .ant-select, .ant-dropdown, .ant-modal'
  );
}

export function blurActiveElement(): void {
  const activeElement = document.activeElement;
  if (activeElement instanceof HTMLElement) {
    activeElement.blur();
  }
}
