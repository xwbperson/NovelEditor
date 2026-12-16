import { useState, useRef, useCallback, useEffect, type PointerEvent as ReactPointerEvent } from 'react';
import {
  type TimelineViewport,
  type TimelinePanState,
  MIN_TIMELINE_SCALE,
  MAX_TIMELINE_SCALE,
  DEFAULT_TIMELINE_VIEWPORT,
  LOCATE_EVENT_TOP_OFFSET,
  clamp,
  buildTimelineLayout
} from './layout';
function canStartTimelinePan(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) {
    return false;
  }

  return !target.closest(
    '.timeline-event-node, .timeline-lane-label, .timeline-branch-panel, .timeline-title-input, button, input, textarea, .ant-select, .ant-dropdown, .ant-modal'
  );
}

export function blurActiveElement(): void {
  const activeElement = document.activeElement;
  if (activeElement instanceof HTMLElement) {
    activeElement.blur();
  }
}

export function useTimelineViewport(
  projectId: string,
  layout: ReturnType<typeof buildTimelineLayout>,
  eventCount: number,
  setContextMenuEventId: (value: string | undefined) => void,
  setSelectedId: (id: string) => void
) {
  const [timelineViewport, setTimelineViewport] = useState<TimelineViewport>(DEFAULT_TIMELINE_VIEWPORT);
  const [isPanningTimeline, setIsPanningTimeline] = useState(false);
  const timelineMapRef = useRef<HTMLDivElement | null>(null);
  const timelineViewportRef = useRef<TimelineViewport>(DEFAULT_TIMELINE_VIEWPORT);
  const timelinePanRef = useRef<TimelinePanState | null>(null);

  useEffect(() => {
    timelineViewportRef.current = DEFAULT_TIMELINE_VIEWPORT;
    setTimelineViewport(DEFAULT_TIMELINE_VIEWPORT);
  }, [projectId]);
  const resetTimelineViewport = (): void => {
    setContextMenuEventId(undefined);
    blurActiveElement();
    timelinePanRef.current = null;
    timelineViewportRef.current = DEFAULT_TIMELINE_VIEWPORT;
    setTimelineViewport(DEFAULT_TIMELINE_VIEWPORT);
    setIsPanningTimeline(false);
  };

  const locateTimelineEvent = (eventId: string): void => {
    const mapElement = timelineMapRef.current;
    const node = layout.nodes.find((item) => item.event.id === eventId);
    if (!mapElement || !node) return;

    setContextMenuEventId(undefined);
    blurActiveElement();
    timelinePanRef.current = null;
    setIsPanningTimeline(false);

    const mapRect = mapElement.getBoundingClientRect();
    const current = timelineViewportRef.current;
    const nextViewport = {
      ...current,
      x: mapRect.width / 2 - node.x * current.scale,
      y: LOCATE_EVENT_TOP_OFFSET - node.y * current.scale
    };

    timelineViewportRef.current = nextViewport;
    setTimelineViewport(nextViewport);
    setSelectedId(eventId);
  };

  const handleTimelineWheel = useCallback((event: WheelEvent) => {
    const mapElement = timelineMapRef.current;
    if (!mapElement) return;

    event.preventDefault();
    if (canStartTimelinePan(event.target)) {
      setContextMenuEventId(undefined);
      blurActiveElement();
    }

    if (!event.ctrlKey) {
      const nextViewport = {
        ...timelineViewportRef.current,
        x: timelineViewportRef.current.x - event.deltaX,
        y: timelineViewportRef.current.y - event.deltaY
      };
      timelineViewportRef.current = nextViewport;
      setTimelineViewport(nextViewport);
      return;
    }

    const rect = mapElement.getBoundingClientRect();
    const pointerX = event.clientX - rect.left;
    const pointerY = event.clientY - rect.top;
    const current = timelineViewportRef.current;
    const nextScale = clamp(
      current.scale * Math.exp(-event.deltaY * 0.0012),
      MIN_TIMELINE_SCALE,
      MAX_TIMELINE_SCALE
    );

    if (nextScale === current.scale) return;

    const contentX = (pointerX - current.x) / current.scale;
    const contentY = (pointerY - current.y) / current.scale;
    const nextViewport = {
      x: pointerX - contentX * nextScale,
      y: pointerY - contentY * nextScale,
      scale: nextScale
    };

    timelineViewportRef.current = nextViewport;
    setTimelineViewport(nextViewport);
  }, []);

  useEffect(() => {
    const mapElement = timelineMapRef.current;
    if (!mapElement) return undefined;

    mapElement.addEventListener('wheel', handleTimelineWheel, { passive: false });
    return () => {
      mapElement.removeEventListener('wheel', handleTimelineWheel);
    };
  }, [handleTimelineWheel, eventCount]);

  const handleTimelinePointerDown = (event: ReactPointerEvent<HTMLDivElement>): void => {
    if (event.button !== 0 || !canStartTimelinePan(event.target)) return;

    setContextMenuEventId(undefined);
    blurActiveElement();
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    timelinePanRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      originX: timelineViewportRef.current.x,
      originY: timelineViewportRef.current.y
    };
    setIsPanningTimeline(true);
  };

  const handleTimelinePointerMove = (event: ReactPointerEvent<HTMLDivElement>): void => {
    const panState = timelinePanRef.current;
    if (!panState || panState.pointerId !== event.pointerId) return;

    event.preventDefault();
    const nextViewport = {
      ...timelineViewportRef.current,
      x: panState.originX + event.clientX - panState.startX,
      y: panState.originY + event.clientY - panState.startY
    };
    timelineViewportRef.current = nextViewport;
    setTimelineViewport(nextViewport);
  };

  const stopTimelinePan = (event: ReactPointerEvent<HTMLDivElement>): void => {
    const panState = timelinePanRef.current;
    if (!panState || panState.pointerId !== event.pointerId) return;

    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    timelinePanRef.current = null;
    setIsPanningTimeline(false);
  };

  return {
    timelineViewport,
    isPanningTimeline,
    timelineMapRef,
    resetTimelineViewport,
    locateTimelineEvent,
    handleTimelinePointerDown,
    handleTimelinePointerMove,
    stopTimelinePan
  };
}
