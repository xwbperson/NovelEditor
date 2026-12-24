import type { Editor } from '@tiptap/core';
import type { Node } from '@tiptap/pm/model';
import { Selection } from '@tiptap/pm/state';
import type { IdeaSource } from '../../../../shared/types/creation';
import { chapterMatches, showMatches, manuscriptState } from '../writing/manuscript';

export function captureIdea(editor: Editor, chapterId: string, chapterTitle: string) {
  const {
    doc,
    selection: { $from, from, to }
  } = editor.state;
  const position = from;
  let quote = '';
  let offset = 0;
  if ($from.parent.isTextblock) {
    const line = $from.parent.textBetween(0, $from.parent.content.size, '', '\n');
    const head = $from.parentOffset;
    const left = line.slice(0, head).split('\n').pop()!.slice(-42);
    const right = line.slice(head).split('\n')[0]!.slice(0, 80);
    quote = left + right;
    offset = left.length;
  }
  const selected = doc.textBetween(from, to, '\n', '\n');
  if (selected.trim() && selected.length <= 300 && !selected.includes('\n') && $from.sameParent(doc.resolve(to))) {
    quote = selected;
    offset = 0;
  }
  const source: IdeaSource = { chapterId, chapterTitle: chapterTitle.slice(0, 500), position, quote, offset };
  return { source, selected };
}

export function findSource(doc: Node, source: IdeaSource) {
  const position = Math.max(0, Math.min(doc.content.size, source.position));
  const hits = chapterMatches(doc, source.quote, true);
  let best: number | undefined;
  let tied = false;
  for (const hit of hits) {
    const start = hit.from + source.offset;
    if (best === undefined || Math.abs(start - position) < Math.abs(best - position)) {
      best = start;
      tied = false;
    } else if (Math.abs(start - position) === Math.abs(best - position)) tied = true;
  }
  return { position: tied ? position : (best ?? position), exact: !tied && best !== undefined };
}

export function locateIdea(editor: Editor, source: IdeaSource) {
  const { doc, tr } = editor.state;
  const location = findSource(doc, source);
  editor.view.dispatch(tr.setSelection(Selection.near(doc.resolve(location.position))).scrollIntoView());
  if (location.exact) {
    const from = location.position - source.offset;
    const preview = { from, to: from + source.quote.length };
    showMatches(editor, { preview }, false);
    const cancel=()=>window.clearTimeout(timer);
    const timer=window.setTimeout(() => {
      editor.off('destroy',cancel);
      if (!editor.isDestroyed && manuscriptState(editor).preview === preview)
        showMatches(editor, { preview: undefined }, false);
    }, 2400);
    editor.on('destroy',cancel);
  }
  editor.view.focus();
  return location.exact;
}
