import { useEffect, useRef } from 'react';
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

export function useSearchFocus(view: WorkspaceView) {
  const pending = useRef<{ result: SearchResult; query: string }>();
  useEffect(() => {
    if (view === 'search') return;
    const request = pending.current;
    if (!request) return;
    const { result, query } = request;
    const selector = sections[result.type];
    if (!selector) return;
    // Lazy pages and form values mount separately. Stop as soon as the author interacts.
    let timer: number;
    const stop = () => {
      clearTimeout(timer);
      if (pending.current === request) pending.current = undefined;
      window.removeEventListener('keydown', stop, true);
      window.removeEventListener('pointerdown', stop, true);
    };
    let attempts = 0;
    const locate = () => {
      const container = document.querySelector<HTMLElement>(
        selector + '[data-result-id="' + CSS.escape(result.targetId) + '"]'
      );
      if ((container && reveal(container, query)) || ++attempts >= 35) stop();
      else timer = window.setTimeout(locate, 60);
    };
    window.addEventListener('keydown', stop, true);
    window.addEventListener('pointerdown', stop, true);
    timer = window.setTimeout(locate, 100);
    return stop;
  }, [view]);
  return {
    focusResult: (result: SearchResult, query: string) => {
      pending.current = { result, query };
    },
    characterQuery: pending.current?.result.type === 'character' ? pending.current.query : undefined
  };
}
