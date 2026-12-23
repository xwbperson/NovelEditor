import { describe, expect, it } from 'vitest';
import { countDocument, chapterMatches } from '../src/renderer/src/features/writing/manuscript';
import { getSchema } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { EditorState } from '@tiptap/pm/state';
import type { Mark } from '../src/shared/types/studio';
import { mapAnnotations, locateMark, rememberContext } from '../src/renderer/src/features/writing/annotations';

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
  it('reuses unchanged text blocks without keeping stale counts or search offsets', () => {
    const original = schema.node('doc', {}, [paragraph, paragraph]);
    const changed = EditorState.create({ schema, doc: original }).tr.insertText(' 🌙 ', 1).doc;
    expect(countDocument(original)).toBe(line.length * 2);
    expect(countDocument(changed)).toBe(line.length * 2 + 1);
    const first = chapterMatches(original, '钟楼', false);
    const second = chapterMatches(changed, '钟楼', false);
    expect(second.map((hit) => hit.from)).toEqual(first.map((hit) => hit.from + 4));
    expect(chapterMatches(changed, '无人', true)).toHaveLength(0);
  });
  it('moves with edits and preserves the initial quote through serialization', () => {
    const tr = state.tr.insertText('清晨，', 1).insertText('鼓', 8);
    const [next] = JSON.parse(JSON.stringify(mapAnnotations(tr, [mark]))) as Mark[];
    expect(next?.originalQuote).toBe('钟楼');
    expect(next?.anchor.quote).toBe('钟鼓楼');
    expect(locateMark(tr.doc, next!)).toBe(7);
    expect(locateMark(doc, mark)).toBe(4);
  });
  it('resolves a repeated paragraph after insertion using its surrounding lines and rejects a tie', () => {
    const label = schema.node('paragraph', {}, schema.text('入夜'));
    const group = [label, paragraph, label];
    const source = schema.node('doc', {}, [paragraph, ...group]);
    const position = paragraph.nodeSize + label.nodeSize + 4;
    const saved = rememberContext(source, { ...mark, anchor: { ...mark.anchor, position } });
    const reopened = JSON.parse(JSON.stringify(saved));
    expect(locateMark(source, reopened)).toBe(position);
    expect(locateMark(schema.node('doc', {}, [paragraph, paragraph, ...group]), reopened)).toBe(
      position + paragraph.nodeSize
    );
    expect(locateMark(schema.node('doc', {}, [...group, ...group]), reopened)).toBeUndefined();
  });
  it('retains the selected occurrence of a repeated phrase within one paragraph', () => {
    const context = '钟楼和钟楼';
    const source = schema.node('doc', {}, [schema.node('paragraph', {}, schema.text(context))]);
    const saved = rememberContext(source, { ...mark, context });
    const tr = EditorState.create({ schema, doc: source }).tr.insertText('旧', 1);
    expect(locateMark(tr.doc, mapAnnotations(tr, [saved])[0]!)).toBe(5);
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
