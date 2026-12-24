import type { Node } from '@tiptap/pm/model';

// Top-level siblings are immutable. Keep whole changed blocks so inline marks, lists and
// matches crossing text-node boundaries are handled exactly like a complete document.
export function changedBlocks(doc: Node, previous?: Node) {
  let from = 0,
    end = doc.childCount,
    oldEnd = previous?.childCount ?? 0;
  let startPos = 0,
    suffixSize = 0;
  if (previous) {
    while (from < end && from < oldEnd && doc.child(from) === previous.child(from)) {
      startPos += doc.child(from++).nodeSize;
    }
    while (end > from && oldEnd > from && doc.child(end - 1) === previous.child(oldEnd - 1)) {
      suffixSize += doc.child(--end).nodeSize;
      oldEnd--;
    }
  }
  return {
    from,
    end,
    oldEnd,
    startPos,
    endPos: doc.content.size - suffixSize,
    oldEndPos: (previous?.content.size ?? 0) - suffixSize
  };
}
