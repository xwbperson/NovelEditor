import type { TimelineEvent, TimelineLaneSide, VolumeSummary } from '@shared/types/domain';
import { chapterDisplayTitle, volumeDisplayTitle } from '@shared/utils/numbering';

type TimelineVisualNode = {
  event: TimelineEvent;
  x: number;
  y: number;
};

type TimelineVisualEdge = {
  key: string;
  d: string;
  kind: 'main' | 'branch' | 'anchor' | 'return';
  side: TimelineLaneSide;
};

type TimelineLayout = {
  nodes: TimelineVisualNode[];
  laneLabels: TimelineLaneLabel[];
  edges: TimelineVisualEdge[];
  mainEvents: TimelineEvent[];
  width: number;
  height: number;
};

export type TimelineLaneLabel = {
  laneId: string;
  name: string;
  side: TimelineLaneSide;
  x: number;
  y: number;
  editable: boolean;
};

type TimelineBranchGroup = {
  laneId: string;
  events: TimelineEvent[];
  side: Exclude<TimelineLaneSide, 'main'>;
  laneOrder: number;
};

type TimelineBranchSummary = {
  laneId: string;
  name: string;
  side: Exclude<TimelineLaneSide, 'main'>;
  laneOrder: number;
  count: number;
};

export type TimelineViewport = {
  x: number;
  y: number;
  scale: number;
};

export type TimelinePanState = {
  pointerId: number;
  startX: number;
  startY: number;
  originX: number;
  originY: number;
};

export const MAIN_LANE_ID = 'main';
const MIN_BRANCH_GAP_X = 210;
const MAX_BRANCH_GAP_X = 300;
export const MIN_TIMELINE_SCALE = 0.5;
export const MAX_TIMELINE_SCALE = 1.8;
export const DEFAULT_TIMELINE_VIEWPORT: TimelineViewport = { x: 0, y: 0, scale: 1 };
const EVENT_GAP_Y = 112;
const TOP_PADDING = 92;
const BOTTOM_PADDING = 140;
const LANE_LABEL_OFFSET_Y = 48;
const NODE_HALF_WIDTH = 170;
const SIDE_PADDING = 220;
export const LOCATE_EVENT_TOP_OFFSET = 110;

export function chapterOptions(volumes: VolumeSummary[]): Array<{ value: string; label: string }> {
  return volumes.flatMap((volume, volumeIndex) =>
    (volume.chapters ?? []).map((chapter, chapterIndex) => ({
      value: chapter.id,
      label: `${volumeDisplayTitle(volumeIndex + 1, volume.title)} / ${chapterDisplayTitle(chapterIndex + 1, chapter.title)}`
    }))
  );
}

function compareTimelineEvents(a: TimelineEvent, b: TimelineEvent): number {
  if (a.storyTimeSort !== b.storyTimeSort) {
    return a.storyTimeSort - b.storyTimeSort;
  }
  return a.createdAt.localeCompare(b.createdAt);
}

export function getEventLinkedChapterIds(event: TimelineEvent): string[] {
  return event.linkedChapterIds ?? [];
}

export function eventLaneSide(event: TimelineEvent): TimelineLaneSide {
  return event.laneSide === 'left' || event.laneSide === 'right' ? event.laneSide : 'main';
}

export function eventLaneId(event: TimelineEvent): string {
  return event.laneId || MAIN_LANE_ID;
}

export function defaultBranchName(side: TimelineLaneSide, laneOrder: number): string {
  if (side === 'main') {
    return '主线';
  }

  return `${side === 'left' ? '左支线' : '右支线'} ${Math.max(1, laneOrder)}`;
}

export function getTimelineBranchName(event: TimelineEvent): string {
  const side = eventLaneSide(event);
  return event.laneName?.trim() || defaultBranchName(side, event.laneOrder || 1);
}

export function getTimelineLaneName(event: TimelineEvent): string {
  return event.laneName?.trim() || defaultBranchName(eventLaneSide(event), event.laneOrder || 1);
}

function curvePath(fromX: number, fromY: number, toX: number, toY: number): string {
  const side = toX >= fromX ? 1 : -1;
  const xOffset = Math.max(76, Math.abs(toX - fromX) * 0.34);
  const yOffset = Math.max(20, Math.abs(toY - fromY) * 0.18);
  return [
    `M ${fromX.toFixed(1)} ${fromY.toFixed(1)}`,
    `C ${(fromX + side * xOffset).toFixed(1)} ${(fromY + yOffset).toFixed(1)}`,
    `${(toX - side * xOffset).toFixed(1)} ${(toY - yOffset).toFixed(1)}`,
    `${toX.toFixed(1)} ${toY.toFixed(1)}`
  ].join(' ');
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function getTextLength(value: string): number {
  return Array.from(value.trim()).length;
}

function getBranchGap(events: TimelineEvent[]): number {
  const longestTitleLength = Math.max(0, ...events.map((event) => getTextLength(event.title)));
  return clamp(MIN_BRANCH_GAP_X + Math.max(0, longestTitleLength - 8) * 5, MIN_BRANCH_GAP_X, MAX_BRANCH_GAP_X);
}

function getBranchOffsets(branches: TimelineBranchGroup[], side: Exclude<TimelineLaneSide, 'main'>): Map<string, number> {
  const offsets = new Map<string, number>();
  let currentOffset = 0;
  const sortedBranches = branches
    .filter((branch) => branch.side === side)
    .sort((a, b) => {
      if (a.laneOrder !== b.laneOrder) {
        return a.laneOrder - b.laneOrder;
      }
      return a.laneId.localeCompare(b.laneId);
    });

  for (const branch of sortedBranches) {
    currentOffset += getBranchGap(branch.events);
    offsets.set(branch.laneId, currentOffset);
  }

  return offsets;
}

export function buildBranchSummaries(events: TimelineEvent[]): TimelineBranchSummary[] {
  const groups = new Map<string, TimelineEvent[]>();

  for (const event of events) {
    if (eventLaneSide(event) === 'main' || eventLaneId(event) === MAIN_LANE_ID) {
      continue;
    }

    const laneId = eventLaneId(event);
    groups.set(laneId, [...(groups.get(laneId) ?? []), event]);
  }

  return Array.from(groups.entries())
    .flatMap(([laneId, group]): TimelineBranchSummary[] => {
      const firstEvent = [...group].sort(compareTimelineEvents)[0];
      if (!firstEvent) {
        return [];
      }

      const side: Exclude<TimelineLaneSide, 'main'> =
        eventLaneSide(firstEvent) === 'left' ? 'left' : 'right';
      return [
        {
          laneId,
          name: getTimelineBranchName(firstEvent),
          side,
          laneOrder: Math.max(1, Number(firstEvent.laneOrder || 1)),
          count: group.length
        }
      ];
    })
    .sort((a, b) => {
      if (a.side !== b.side) {
        return a.side === 'left' ? -1 : 1;
      }
      if (a.laneOrder !== b.laneOrder) {
        return a.laneOrder - b.laneOrder;
      }
      return a.laneId.localeCompare(b.laneId);
    });
}

export function buildTimelineLayout(events: TimelineEvent[], hiddenLaneIds: ReadonlySet<string>): TimelineLayout {
  const visibleEvents = events.filter(
    (event) => eventLaneSide(event) === 'main' || eventLaneId(event) === MAIN_LANE_ID || !hiddenLaneIds.has(eventLaneId(event))
  );
  const mainEvents = visibleEvents
    .filter((event) => eventLaneSide(event) === 'main' || eventLaneId(event) === MAIN_LANE_ID)
    .sort(compareTimelineEvents);
  const branchGroups = new Map<string, TimelineEvent[]>();

  for (const event of visibleEvents) {
    if (eventLaneSide(event) === 'main' || eventLaneId(event) === MAIN_LANE_ID) {
      continue;
    }

    const laneId = eventLaneId(event);
    branchGroups.set(laneId, [...(branchGroups.get(laneId) ?? []), event]);
  }

  const branches: TimelineBranchGroup[] = Array.from(branchGroups.entries()).flatMap(
    ([laneId, group]): TimelineBranchGroup[] => {
      const sortedEvents = [...group].sort(compareTimelineEvents);
      const firstEvent = sortedEvents[0];
      if (!firstEvent) {
        return [];
      }

      const side: Exclude<TimelineLaneSide, 'main'> =
        eventLaneSide(firstEvent) === 'left' ? 'left' : 'right';
      return [
        {
          laneId,
          events: sortedEvents,
          side,
          laneOrder: Math.max(1, Number(firstEvent.laneOrder || 1))
        }
      ];
    }
  );
  const leftOffsets = getBranchOffsets(branches, 'left');
  const rightOffsets = getBranchOffsets(branches, 'right');
  const leftMaxOffset = Math.max(0, ...leftOffsets.values());
  const rightMaxOffset = Math.max(0, ...rightOffsets.values());
  const centerX = SIDE_PADDING + NODE_HALF_WIDTH + leftMaxOffset;
  const nodes: TimelineVisualNode[] = [];
  const laneLabels: TimelineLaneLabel[] = [];
  const edges: TimelineVisualEdge[] = [];
  const nodePositionById = new Map<string, TimelineVisualNode>();

  mainEvents.forEach((event, index) => {
    const node = {
      event,
      x: centerX,
      y: TOP_PADDING + index * EVENT_GAP_Y
    };
    nodes.push(node);
    nodePositionById.set(event.id, node);
  });

  const firstMainEvent = mainEvents[0];
  const lastMainEvent = mainEvents[mainEvents.length - 1];
  if (firstMainEvent && lastMainEvent && mainEvents.length > 1) {
    const firstNode = nodePositionById.get(firstMainEvent.id);
    const lastNode = nodePositionById.get(lastMainEvent.id);
    if (firstNode && lastNode) {
      edges.push({
        key: 'main-line',
        d: `M ${centerX.toFixed(1)} ${firstNode.y.toFixed(1)} L ${centerX.toFixed(1)} ${lastNode.y.toFixed(1)}`,
        kind: 'main',
        side: 'main'
      });
    }
  }

  const firstMainNode = firstMainEvent ? nodePositionById.get(firstMainEvent.id) : undefined;
  if (firstMainEvent && firstMainNode) {
    laneLabels.push({
      laneId: MAIN_LANE_ID,
      name: getTimelineLaneName(firstMainEvent),
      side: 'main',
      x: firstMainNode.x,
      y: Math.max(24, firstMainNode.y - LANE_LABEL_OFFSET_Y),
      editable: true
    });
  }

  for (const branch of branches) {
    const { laneId, events: sortedGroup, side } = branch;
    const firstEvent = sortedGroup[0];
    const lastEvent = sortedGroup[sortedGroup.length - 1];
    if (!firstEvent || !lastEvent) {
      continue;
    }

    const laneOffset = side === 'left' ? leftOffsets.get(laneId) ?? MIN_BRANCH_GAP_X : rightOffsets.get(laneId) ?? MIN_BRANCH_GAP_X;
    const laneX = centerX + (side === 'left' ? -laneOffset : laneOffset);
    const anchorNode = firstEvent.anchorEventId ? nodePositionById.get(firstEvent.anchorEventId) : undefined;
    const anchorY = anchorNode?.y ?? TOP_PADDING;

    sortedGroup.forEach((event, index) => {
      const node = {
        event,
        x: laneX,
        y: anchorNode ? anchorY + index * EVENT_GAP_Y : TOP_PADDING + index * EVENT_GAP_Y
      };
      nodes.push(node);
      nodePositionById.set(event.id, node);
    });

    const firstNode = nodePositionById.get(firstEvent.id);
    const lastNode = nodePositionById.get(lastEvent.id);
    if (firstNode) {
      laneLabels.push({
        laneId,
        name: getTimelineBranchName(firstEvent),
        side,
        x: firstNode.x,
        y: Math.max(24, firstNode.y - LANE_LABEL_OFFSET_Y),
        editable: true
      });
    }

    if (firstNode && lastNode && sortedGroup.length > 1) {
      edges.push({
        key: `${laneId}-branch-line`,
        d: `M ${laneX.toFixed(1)} ${firstNode.y.toFixed(1)} L ${laneX.toFixed(1)} ${lastNode.y.toFixed(1)}`,
        kind: 'branch',
        side
      });
    }

    if (anchorNode && firstNode) {
      edges.push({
        key: `${laneId}-anchor`,
        d: curvePath(anchorNode.x, anchorNode.y, firstNode.x, firstNode.y),
        kind: 'anchor',
        side
      });
    }
  }

  for (const node of nodes) {
    if (eventLaneSide(node.event) === 'main' || !node.event.returnEventId) {
      continue;
    }

    const returnNode = nodePositionById.get(node.event.returnEventId);
    if (returnNode) {
      edges.push({
        key: `${node.event.id}-return-${node.event.returnEventId}`,
        d: curvePath(node.x, node.y, returnNode.x, returnNode.y),
        kind: 'return',
        side: eventLaneSide(node.event)
      });
    }
  }

  const maxY = Math.max(TOP_PADDING, ...nodes.map((node) => node.y));
  return {
    nodes,
    laneLabels,
    edges,
    mainEvents,
    width: Math.max(900, centerX + rightMaxOffset + SIDE_PADDING + NODE_HALF_WIDTH),
    height: Math.max(520, maxY + BOTTOM_PADDING)
  };
}
