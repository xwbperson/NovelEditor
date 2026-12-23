import { isHistoryTransaction } from '@tiptap/pm/history';
import type { Node } from '@tiptap/pm/model';
import type { Transaction } from '@tiptap/pm/state';
import type { Mark } from '@shared/types/studio';

// Share one index per immutable document. Unchanged ProseMirror blocks share their text.
type Block = { start: number; line: string; order: number };
const textCache = new WeakMap<Node, { line: string; context: string }>();
const paragraphs = new WeakMap<Node, { byText: Map<string, Block[]>; lines: Block[] }>();
function indexFor(doc: Node) {
  const found = paragraphs.get(doc);
  if (found) return found;
  const byText = new Map<string, Block[]>(),
    lines: Block[] = [];
  doc.descendants((node, pos) => {
    if (!node.isTextblock) return;
    let text = textCache.get(node);
    if (!text) {
      text = { line: node.textBetween(0, node.content.size, '', '\n'), context: node.textContent };
      textCache.set(node, text);
    }
    const block = { start: pos + 1, line: text.line, order: lines.length };
    lines.push(block);
    const list = byText.get(text.context);
    if (list) list.push(block);
    else byText.set(text.context, [block]);
    return false;
  });
  const result = { byText, lines };
  paragraphs.set(doc, result);
  return result;
}

function neighbors(lines: Block[], block: Block) {
  return {
    before: lines[block.order - 1]?.line.slice(-48) || '',
    after: lines[block.order + 1]?.line.slice(0, 48) || ''
  };
}

export function rememberContext(doc: Node, mark: Mark): Mark {
  const { lines, byText } = indexFor(doc);
  const start = mark.anchor.position - mark.anchor.offset;
  const block = byText.get(mark.context)?.find((b) => start >= b.start && start < b.start + b.line.length);
  if (!block) return mark;
  return { ...mark, nearby: { ...neighbors(lines, block), inline: start - block.start } };
}

export function locateMark(doc: Node, mark: Mark) {
  const { quote, offset } = mark.anchor;
  if (!quote || mark.detached || offset < 0 || offset > quote.length) return;
  const { lines, byText } = indexFor(doc);
  const blocks = byText.get(mark.context);
  if (!blocks?.length) return;
  const hint = mark.nearby;
  let block = blocks[0]!;
  if (blocks.length > 1) {
    if (!hint) return;
    let best = 0,
      tied = false;
    for (const candidate of blocks) {
      const around = neighbors(lines, candidate);
      const score =
        Number(!!hint.before && around.before === hint.before) +
        Number(!!hint.after && around.after === hint.after);
      if (score > best) {
        best = score;
        block = candidate;
        tied = false;
      } else if (score === best) tied = true;
    }
    if (!best || tied) return;
  }
  const index = hint?.inline ?? block.line.indexOf(quote);
  if (index < 0 || !block.line.startsWith(quote, index)) return;
  if (!hint && block.line.lastIndexOf(quote) !== index) return;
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
      const refreshed = mark.nearby ? rememberContext(tr.doc, mark) : mark;
      if (locateMark(tr.doc, refreshed) !== pos) return orphan();
      if (refreshed.nearby?.before === mark.nearby?.before && refreshed.nearby?.after === mark.nearby?.after)
        return mark;
      changed = true;
      return refreshed;
    }
    const point = Math.max(from, Math.min(to, tr.mapping.map(pos, 1)));
    const begin = Math.max(from, point - 120);
    const quote = tr.doc.textBetween(begin, Math.min(begin + 300, to), '', '\n');
    if (!quote.trim()) return orphan();
    const next = rememberContext(tr.doc, {
      ...mark,
      originalQuote: mark.originalQuote ?? mark.anchor.quote,
      anchor: { ...mark.anchor, quote, position: point, offset: point - begin },
      context
    });
    if (locateMark(tr.doc, next) !== point) return orphan();
    changed = true;
    return next;
  });
  return changed ? result : marks;
}
