import { describe, it, expect, vi } from 'vitest';
import { getSchema } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { EditorState } from '@tiptap/pm/state';
import { DraftSnapshot } from '../src/main/services/draftSnapshot';
import { DraftQueue, draftPayload } from '../src/renderer/src/features/writing/draftQueue';
import { chapterMatches, updateMatches, countDocument } from '../src/renderer/src/features/writing/manuscript';
import { checkedContent } from '../src/main/services/chapterHistory';
import type { DraftInput } from '../src/shared/types/recovery';

const schema = getSchema([StarterKit]);
const para = (text: string) => schema.node('paragraph', {}, schema.text(text));
const doc = schema.node('doc', {}, [para('第一章'), para('钟楼 钟楼'), para('月色🌙')]);
const state = EditorState.create({ schema, doc });
const target = { projectId: 'p', chapterId: 'c', draftId: 'd' };
const first = { ...target, sequence: 1, baseUpdatedAt: 'base', ...draftPayload(doc) };
const change = state.tr.insertText('新', 6).doc;
const second = { ...target, sequence: 2, baseUpdatedAt: 'base', ...draftPayload(change, doc) };

describe('长章增量输入', () => {
  it('transfers only the changing paragraph and coalesces a synchronous burst in a 50k chapter', async () => {
    const initial = schema.node(
      'doc',
      {},
      Array.from({ length: 500 }, () => para('钟楼潮水映月暮色星光'.repeat(10)))
    );
    let current = EditorState.create({ schema, doc: initial });
    let calls = 0,
      blocks = 0,
      stored = '';
    const snapshot = new DraftSnapshot();
    const queue = new DraftQueue(
      target,
      async (input) => {
        calls++;
        blocks += (input.contentJson as { content: unknown[] }).content.length;
        return snapshot.write(input, (json) => {
          stored = json;
        });
      },
      vi.fn()
    );
    for (let i = 0; i < 60; i++) {
      current = current.apply(current.tr.insertText(i < 20 ? '雨' : '雪', current.doc.content.size - 1));
      queue.stage(current.doc, 'a');
      if (i < 20) await queue.flush();
    }
    await queue.flush();
    expect({ calls, blocks }).toEqual({ calls: 21, blocks: 520 });
    expect(stored).toEqual(JSON.stringify(current.doc.toJSON()));
  });

  it('stores a complete, byte-equivalent document after insert, split, mark, join, deletion and undo', () => {
    const buffer = new DraftSnapshot();
    const sequence = [
      doc,
      change,
      state.tr.split(7).doc,
      state.tr.addMark(6, 8, schema.marks.bold!.create()).doc,
      state.tr.join(5).doc,
      state.tr.delete(0, 5).doc,
      doc
    ];
    sequence.forEach((current, index) => {
      const prev = sequence[index - 1];
      const input = { ...first, ...draftPayload(current, prev), sequence: index + 1 };
      const persisted = vi.fn();
      expect(buffer.write(input, persisted)).toBe(true);
      const expected = checkedContent(current.toJSON());
      expect(persisted).toHaveBeenCalledWith(expected.json, expected.words);
      expect(countDocument(current)).toBe(expected.words);
      if (prev)
        for (const query of ['钟楼', '🌙', '章', '新', '没有']) {
          const old = chapterMatches(prev, query, false);
          expect(updateMatches(prev, current, old, query, false)).toEqual(chapterMatches(current, query, false));
        }
    });
  });
  it('rejects mismatched sessions and invalid ranges, without replacing the acknowledged base', () => {
    const snapshot = new DraftSnapshot(),
      save = vi.fn();
    expect(snapshot.write(second, save)).toBe(false);
    snapshot.write(first, save);
    for (const invalid of [
      { draftId: 'wrong' },
      { projectId: 'other' },
      { chapterId: 'other' },
      { sequence: 3 }
    ]) {
      expect(snapshot.write({ ...second, ...invalid }, save)).toBe(false);
    }
    expect(() => snapshot.write({ ...second, patch: { from: 1, remove: 10 } }, save)).toThrow();
    expect(() =>
      snapshot.write(second, () => {
        throw Error('disk');
      })
    ).toThrow('disk');
    expect(save).toHaveBeenCalledTimes(1);
    expect(snapshot.write(second, save)).toBe(true);
  });
  it('keeps the latest edit during a blocked write and drains it before returning', async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const sent: DraftInput[] = [];
    const queue = new DraftQueue(
      target,
      async (input) => {
        sent.push(input);
        await gate;
        return true;
      },
      vi.fn()
    );
    queue.stage(doc, 'a');
    await Promise.resolve();
    queue.stage(state.tr.insertText('中间', 1).doc, 'b');
    queue.stage(change, 'c');
    const done = vi.fn();
    const flush = queue.flush().then(done);
    await Promise.resolve();
    expect(sent).toHaveLength(1);
    expect(done).not.toHaveBeenCalled();
    release();
    await flush;
    expect(sent).toHaveLength(2);
    expect(sent[1]).toMatchObject({ ...second, baseUpdatedAt: 'c' });
    expect(second.contentJson.content).toHaveLength(1);
  });
  it('resends a full snapshot after losing the base or failing to write', async () => {
    const failed = vi.fn();
    const send = vi
      .fn(async (_input: DraftInput) => true)
      .mockResolvedValueOnce(true)
      .mockResolvedValueOnce(false)
      .mockResolvedValueOnce(true)
      .mockRejectedValueOnce(Error('disk'));
    const queue = new DraftQueue(target, send, failed);
    for (const current of [doc, change, doc, change]) {
      queue.stage(current, 'a');
      await queue.flush();
    }
    expect(send.mock.calls.map(([v]) => !!v.patch)).toEqual([false, true, false, true, false]);
    expect(failed).toHaveBeenCalledTimes(1);
    expect(send.mock.calls.at(-1)![0].contentJson).toEqual(change.toJSON());
  });
});
