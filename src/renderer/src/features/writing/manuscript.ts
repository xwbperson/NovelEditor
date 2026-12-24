import { changedBlocks } from './blockRange';
import { locateMark, mapAnnotations } from './annotations';
import type { Mark } from '../../../../shared/types/studio';
import { Extension, type Editor } from '@tiptap/core';
import { Plugin, PluginKey, TextSelection } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import { closeHistory } from '@tiptap/pm/history';
import { Fragment, Slice, type Node, type Schema } from '@tiptap/pm/model';
import { countWritingCharacters, findStringMatchIndexes } from '../../../../shared/utils/tiptap';

type Range = { from: number; to: number };
type Options = {
  preview?: Range;
  annotations?: Mark[];
  query: string;
  caseSensitive: boolean;
  index: number;
  spaces: boolean;
};
type State = Options & { matches: Range[]; decorations: DecorationSet };
const key = new PluginKey<State>('manuscript');

// ProseMirror keeps unchanged subtrees by identity. Never retain an old document here.
const counts = new WeakMap<Node, number>();
export function countDocument(node: Node): number {
  const known = counts.get(node);
  if (known !== undefined) return known;
  let count = 0;
  if (node.isTextblock) count = countWritingCharacters(node.textContent);
  else
    node.forEach((child) => {
      count += countDocument(child);
    });
  counts.set(node, count);
  return count;
}
const blockHits = new WeakMap<Node, { query: string; caseSensitive: boolean; offsets: number[] }>();
export function chapterMatches(
  doc: Node,
  query: string,
  caseSensitive: boolean,
  from = 0,
  to = doc.content.size
): Range[] {
  const matches: Range[] = [];
  if (!query) return matches;
  doc.nodesBetween(from, to, (block, pos) => {
    if (!block.isTextblock) return;
    const known = blockHits.get(block);
    if (known && known.query === query && known.caseSensitive === caseSensitive) {
      for (const offset of known.offsets)
        matches.push({ from: pos + 1 + offset, to: pos + 1 + offset + query.length });
      return false;
    }
    const offsets: number[] = [];
    let text = '';
    let start = pos + 1;
    const flush = () => {
      if (!text) return;
      for (const index of findStringMatchIndexes(text, query, caseSensitive)) {
        offsets.push(start + index - pos - 1);
        matches.push({ from: start + index, to: start + index + query.length });
      }
      text = '';
    };
    block.forEach((child, offset) => {
      if (!child.isText) return flush();
      if (!text) start = pos + 1 + offset;
      text += child.text;
    });
    flush();
    if (offsets.length <= 500 && query.length <= 256) blockHits.set(block, { query, caseSensitive, offsets });
    return false;
  });
  return matches;
}

function boundary(matches: Range[], pos: number) {
  let low = 0,
    high = matches.length;
  while (low < high) {
    const mid = (low + high) >>> 1;
    if (matches[mid]!.from < pos) low = mid + 1;
    else high = mid;
  }
  return low;
}

export function updateMatches(previous: Node, doc: Node, old: Range[], query: string, caseSensitive: boolean) {
  const { startPos, endPos, oldEndPos } = changedBlocks(doc, previous);
  const start = boundary(old, startPos),
    end = boundary(old, oldEndPos);
  const changed = chapterMatches(doc, query, caseSensitive, startPos, endPos);
  const shift = endPos - oldEndPos;
  if (start === end && !changed.length && (shift === 0 || end === old.length)) return old;
  const next = old.slice(0, start).concat(changed);
  for (let i = end; i < old.length; i++) {
    const hit = old[i]!;
    next.push(shift ? { from: hit.from + shift, to: hit.to + shift } : hit);
  }
  return next;
}

function render(doc: Node, options: Options, unchangedMatches?: Range[]): State {
  const { query, caseSensitive, spaces } = options;
  const matches = unchangedMatches ?? chapterMatches(doc, query, caseSensitive);
  const index = matches.length ? (options.index + matches.length) % matches.length : 0;
  // For very common terms keep a bounded set of DOM highlights around the active hit.
  const windowStart = matches.length > 500 ? Math.max(0, Math.min(index - 250, matches.length - 500)) : 0;
  const decorations = matches
    .slice(windowStart, windowStart + 500)
    .map(({ from, to }, i) =>
      Decoration.inline(from, to, { class: i + windowStart === index ? 'find-hit find-active' : 'find-hit' })
    );
  if (options.preview)
    decorations.push(Decoration.inline(options.preview.from, options.preview.to, { class: 'idea-origin' }));
  if (spaces)
    doc.descendants((node, pos) => {
      if (node.isTextblock && !node.content.size) {
        decorations.push(Decoration.node(pos, pos + node.nodeSize, { class: 'blank-line' }));
      }
      if (!node.text) return;
      for (const hit of node.text.matchAll(/[ \t\u00a0\u3000]+/g)) {
        const from = pos + hit.index!;
        decorations.push(Decoration.inline(from, from + hit[0].length, { class: 'visible-space' }));
      }
    });
  for (const mark of options.annotations ?? []) {
    const pos = locateMark(doc, mark);
    if (pos === undefined) continue;
    const start = pos - mark.anchor.offset;
    decorations.push(
      Decoration.inline(start, start + mark.anchor.quote.length, {
        class: 'annotated-text',
        title: mark.kind + ' · ' + mark.text
      })
    );
  }
  return {
    preview: options.preview,
    annotations: options.annotations,
    query,
    caseSensitive,
    index,
    spaces,
    matches,
    decorations: DecorationSet.create(doc, decorations)
  };
}

export const Manuscript = Extension.create({
  name: 'manuscript',
  addProseMirrorPlugins() {
    return [
      new Plugin<State>({
        key,
        state: {
          init: (_, state) => render(state.doc, { query: '', caseSensitive: false, index: 0, spaces: false }),
          apply(tr, old) {
            const patch = tr.getMeta(key) as Partial<Options> | undefined;
            if (!patch && !tr.docChanged) return old;
            if (!patch && !old.query && !old.preview && !old.spaces && !old.annotations?.length) return old;
            const options = { ...old, ...patch };
            if (tr.docChanged) options.preview = undefined;
            if (tr.docChanged && old.annotations) options.annotations = mapAnnotations(tr, old.annotations);
            const sameQuery = options.query === old.query && options.caseSensitive === old.caseSensitive;
            const matches = !sameQuery
              ? undefined
              : tr.docChanged && old.query
                ? updateMatches(tr.before, tr.doc, old.matches, old.query, old.caseSensitive)
                : old.matches;
            if (
              tr.docChanged &&
              !patch &&
              !old.spaces &&
              !old.preview &&
              !old.annotations?.length &&
              matches === old.matches &&
              (!old.matches.length ||
                (tr.before.content.findDiffStart(tr.doc.content) ?? 0) > old.matches[old.matches.length - 1]!.to)
            )
              return old;
            return render(tr.doc, options, matches);
          }
        },
        props: {
          decorations(state) {
            const list = key.getState(state)!.decorations;
            const { $head, empty } = state.selection;
            if (!empty || !$head.depth || !$head.parent.isTextblock) return list;
            return list.add(state.doc, [
              Decoration.node($head.before(), $head.after(), { class: 'writing-line' })
            ]);
          }
        }
      })
    ];
  }
});

export function manuscriptState(editor: Editor) {
  return key.getState(editor.state)!;
}

export function showMatches(editor: Editor, patch: Partial<Options>, locate = true) {
  editor.view.dispatch(editor.state.tr.setMeta(key, patch));
  const { matches, index } = manuscriptState(editor);
  const match = matches[index];
  if (locate && match) {
    const tr = editor.state.tr;
    tr.setSelection(TextSelection.create(tr.doc, match.from, match.to));
    editor.view.dispatch(tr.scrollIntoView());
  }
}

export function replaceMatches(editor: Editor, replacement: string, all: boolean) {
  const { matches, index } = manuscriptState(editor);
  const current = matches[index];
  if (!current) return 0;
  const tr = closeHistory(editor.state.tr);
  // Apply from the end so positions refer to the same snapshot. Never parse replacement as HTML.
  const targets = all ? matches.slice().reverse() : [current];
  tr.setMeta('replacements', targets.length);
  for (const { from, to } of targets) {
    const marks = tr.doc.resolve(from).nodeAfter?.marks;
    if (replacement) tr.replaceWith(from, to, tr.doc.type.schema.text(replacement, marks));
    else tr.delete(from, to);
  }
  editor.view.dispatch(tr);
  editor.view.dispatch(closeHistory(editor.state.tr));
  const after = manuscriptState(editor).matches;
  const next = after.findIndex((hit) => hit.from >= current.from + replacement.length);
  showMatches(editor, { index: all || next < 0 ? 0 : next });
  return targets.length;
}

export function plainSlice(schema: Schema, text: string): Slice {
  const lines = text
    .split(/\r\n?|\n/)
    .map((line) => schema.nodes.paragraph!.create(null, line ? schema.text(line) : null));
  return Slice.maxOpen(Fragment.fromArray(lines));
}
