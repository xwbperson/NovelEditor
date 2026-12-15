import type { Editor } from '@tiptap/core';
import type { Node } from '@tiptap/pm/model';
import { Selection } from '@tiptap/pm/state';
import type { IdeaSource } from '../../../../shared/types/creation';
import { chapterMatches } from '../writing/manuscript';

export function captureIdea(editor: Editor, chapterId: string, chapterTitle: string) {
  const { doc, selection: { $from, from, to } } = editor.state;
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
  const source: IdeaSource = { chapterId, chapterTitle: chapterTitle.slice(0, 500), position, quote, offset };
  return { source, selected };
}

export function findSource(doc: Node, source: IdeaSource) {
  const position = Math.max(0, Math.min(doc.content.size, source.position));
  const hits = chapterMatches(doc, source.quote, true);
  let best: number | undefined;
  for (const hit of hits) {
    const start = hit.from + source.offset;
    if (best === undefined || Math.abs(start - position) < Math.abs(best - position)) best = start;
  }
  return { position: best ?? position, exact: best !== undefined };
}

export function locateIdea(editor: Editor, source: IdeaSource) {
  const { doc, tr } = editor.state;
  const location = findSource(doc, source);
  editor.view.dispatch(tr.setSelection(Selection.near(doc.resolve(location.position))).scrollIntoView());
  editor.view.focus();
  return location.exact;
}
