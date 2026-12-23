import { isHistoryTransaction } from '@tiptap/pm/history';
import type { Node } from '@tiptap/pm/model';
import type { Transaction } from '@tiptap/pm/state';
import type { Mark } from '@shared/types/studio';

// A document is immutable. Share the lookup across decorations and the right panel.
type Block = { start: number; line: string };
const paragraphs = new WeakMap<Node, Map<string, Block | null>>();
function paragraph(doc: Node, context: string) {
  let index = paragraphs.get(doc);
  if (!index) {
    const blocks = new Map<string, Block | null>();
    doc.descendants((node, pos) => {
      if (!node.isTextblock) return;
      const key = node.textContent;
      blocks.set(
        key,
        blocks.has(key) ? null : { start: pos + 1, line: node.textBetween(0, node.content.size, '', '\n') }
      );
      return false;
    });
    paragraphs.set(doc, blocks);
    index = blocks;
  }
  return index.get(context);
}

export function locateMark(doc: Node, mark: Mark) {
  const { quote, offset } = mark.anchor;
  if (!quote || mark.detached || offset < 0 || offset > quote.length) return;
  const block = paragraph(doc, mark.context);
  if (!block) return;
  const index = block.line.indexOf(quote);
  if (index < 0 || block.line.lastIndexOf(quote) !== index) return;
  return block.start + index + offset;
}

export function mapAnnotations(tr: Transaction, marks: Mark[]): Mark[] {
  if (!tr.docChanged || !marks.length) return marks;
  let changed = false;
  const result = marks.map((mark) => {
    if (mark.detached && isHistoryTransaction(tr)) {
      const restored = { ...mark, detached: false };
      if (locateMark(tr.doc, restored) === mark.anchor.position) {
        changed = true;
        return restored;
      }
    }
    const pos = locateMark(tr.before, mark);
    if (pos === undefined) return mark;
    const start = pos - mark.anchor.offset;
    const first = tr.mapping.mapResult(start, 1);
    const last = tr.mapping.mapResult(start + mark.anchor.quote.length, -1);
    const from = first.pos,
      to = last.pos;
    const orphan = () => {
      changed = true;
      return { ...mark, detached: true };
    };
    // A replaced or deleted range no longer identifies its old text.
    if (to <= from || (first.deleted && last.deleted)) return orphan();
    const left = tr.doc.resolve(from);
    if (!left.parent.isTextblock || !left.sameParent(tr.doc.resolve(to))) return orphan();
    const context = left.parent.textContent;
    if (context === mark.context && from === start) {
      return locateMark(tr.doc, mark) === pos ? mark : orphan();
    }
    const point = Math.max(from, Math.min(to, tr.mapping.map(pos, 1)));
    const begin = Math.max(from, point - 120);
    const quote = tr.doc.textBetween(begin, Math.min(begin + 300, to), '', '\n');
    if (!quote.trim()) return orphan();
    const next = {
      ...mark,
      originalQuote: mark.originalQuote ?? mark.anchor.quote,
      anchor: { ...mark.anchor, quote, position: point, offset: point - begin },
      context
    };
    if (locateMark(tr.doc, next) !== point) return orphan();
    changed = true;
    return next;
  });
  return changed ? result : marks;
}
