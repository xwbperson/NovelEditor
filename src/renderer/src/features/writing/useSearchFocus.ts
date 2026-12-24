import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useRef } from 'react';
import type { SearchResult } from '@shared/types/domain';
import type { WorkspaceView } from '../workbench/layout';

const sections: Partial<Record<SearchResult['type'], string>> = {
  character: '.character-detail-panel',
  profile: '.book-profile-info-scroll',
  worldview: '.worldview-detail-scroll',
  timeline: '.timeline-detail-editor',
  outline: '.outline-detail-editor',
  foreshadowing: '.foreshadowing-detail-panel',
  note: '.chapter-notes',
  line: '.plot-detail',
  idea: '.idea-detail',
  task: '.task-board article'
};

function reveal(container: HTMLElement, query: string) {
  const lower = query.toLocaleLowerCase();
  for (const field of container.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>(
    'textarea,input[type=text]'
  )) {
    const start = field.value.toLocaleLowerCase().indexOf(lower);
    if (start < 0 || !field.getClientRects().length) continue;
    field.focus({ preventScroll: true });
    field.setSelectionRange(start, start + query.length);
    field.scrollIntoView({ block: 'center' });
    return true;
  }
  const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const node = walker.currentNode;
    const start = node.textContent?.toLocaleLowerCase().indexOf(lower) ?? -1;
    if (
      start < 0 ||
      start >= (node.textContent?.length ?? 0) ||
      !node.parentElement?.getClientRects().length ||
      node.parentElement.closest('textarea,button')
    )
      continue;
    node.parentElement.scrollIntoView({ block: 'center' });
    const range = new Range();
    range.setStart(node, start);
    range.setEnd(node, Math.min(start + query.length, node.textContent!.length));
    const selection = window.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
    return true;
  }
  return false;
}

type Request = { result: SearchResult; query: string };
type Ready = (type: SearchResult['type'], id?: string) => void;
export const SearchReadyContext = createContext<Ready | null>(null);

// The owning form signals its commit, including later renders with fetched data.
export function SearchReady({ type, id }: { type: SearchResult['type']; id?: string }) {
  const ready = useContext(SearchReadyContext);
  useLayoutEffect(() => {
    ready?.(type, id);
  });
  return null;
}

export function useSearchFocus(view: WorkspaceView) {
  const pending = useRef<Request>();
  const frame = useRef<number>();
  const observer = useRef<MutationObserver>();
  const cleanup = useRef<() => void>();
  const stop = useCallback(() => {
    cleanup.current?.();
    cleanup.current = undefined;
    pending.current = undefined;
    if (frame.current !== undefined) cancelAnimationFrame(frame.current);
    frame.current = undefined;
    observer.current?.disconnect();
    observer.current = undefined;
  }, []);
  const ready = useCallback<Ready>(
    (type, id) => {
      const request = pending.current;
      const section = sections[type];
      if (!request || !section || !id || type !== request.result.type || id !== request.result.targetId) return;
      const schedule = () => {
        if (frame.current !== undefined || pending.current !== request) return;
        frame.current = requestAnimationFrame(() => {
          frame.current = undefined;
          const container = document.querySelector<HTMLElement>(
            section + '[data-result-id="' + CSS.escape(id) + '"]'
          );
          if (!container || pending.current !== request) return;
          if (reveal(container, request.query)) {
            stop();
            return;
          }
          // Nested tabs or lazy fields can mount after the page itself.
          observer.current?.disconnect();
          observer.current = new MutationObserver(schedule);
          observer.current.observe(container, {
            childList: true,
            subtree: true,
            characterData: true,
            attributes: true,
            attributeFilter: ['hidden', 'value', 'aria-hidden']
          });
        });
      };
      schedule();
    },
    [stop]
  );
  useEffect(() => {
    if (view === 'search') return;
    if (!pending.current) return;
    window.addEventListener('keydown', stop, true);
    window.addEventListener('pointerdown', stop, true);
    window.addEventListener('wheel', stop, true);
    const timeout = window.setTimeout(stop, 15000);
    cleanup.current = () => {
      window.clearTimeout(timeout);
      window.removeEventListener('keydown', stop, true);
      window.removeEventListener('pointerdown', stop, true);
      window.removeEventListener('wheel', stop, true);
    };
    return stop;
  }, [view, stop]);
  return {
    ready,
    focusResult: (result: SearchResult, query: string) => {
      stop();
      pending.current = { result, query };
    },
    characterQuery: pending.current?.result.type === 'character' ? pending.current.query : undefined
  };
}
