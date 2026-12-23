import { describe, expect, it } from 'vitest';
import { getSchema } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { EditorState } from '@tiptap/pm/state';
import type { Mark } from '../src/shared/types/studio';
import { mapAnnotations, locateMark } from '../src/renderer/src/features/writing/annotations';

const schema = getSchema([StarterKit]);
const line = '今天的钟楼没有人。';
const paragraph = schema.node('paragraph', {}, schema.text(line));
const doc = schema.node('doc', {}, [paragraph]);
const state = EditorState.create({ schema, doc });
const mark: Mark = {
  kind: '批注',
  id: 'a',
  text: '核对',
  context: line,
  anchor: { chapterId: 'first', chapterTitle: '第一章', position: 4, quote: '钟楼', offset: 0 }
};

describe('段落标记', () => {
  it('moves with edits and preserves the initial quote through serialization', () => {
    const tr = state.tr.insertText('清晨，', 1).insertText('鼓', 8);
    const [next] = JSON.parse(JSON.stringify(mapAnnotations(tr, [mark]))) as Mark[];
    expect(next?.originalQuote).toBe('钟楼');
    expect(next?.anchor.quote).toBe('钟鼓楼');
    expect(locateMark(tr.doc, next!)).toBe(7);
    expect(locateMark(doc, mark)).toBe(4);
  });
  it('detaches on full replacement, deletion, or ambiguous duplication', () => {
    for (const tr of [
      state.tr.insertText('街口', 4, 6),
      state.tr.delete(4, 6),
      state.tr.insert(doc.content.size, paragraph)
    ]) {
      const next = mapAnnotations(tr, [mark])[0]!;
      expect(next.detached).toBe(true);
      expect(locateMark(tr.doc, next)).toBeUndefined();
      expect(next.anchor.quote).toBe('钟楼');
    }
  });
});
