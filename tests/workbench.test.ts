import { describe, expect, it, vi } from 'vitest';
import {
  historyStep,
  plotVisit,
  recordVisit,
  type HistoryState
} from '../src/renderer/src/features/workbench/history';
import { saveWorkbench } from '../src/renderer/src/features/workbench/saveWorkbench';

describe('工作台提交顺序', () => {
  it('saves the profile and body before sections and drains edits staged during section writes', async () => {
    const calls: string[] = [];
    let draft = '甲';
    await saveWorkbench(
      async () => {
        calls.push('资料');
        return true;
      },
      async () => {
        calls.push(draft);
      },
      async () => {
        calls.push('批注');
        draft = '乙';
      }
    );
    expect(calls).toEqual(['资料', '甲', '批注', '乙']);
  });
  it('blocks navigation on rejected profile validation and on body failure', async () => {
    const sections = vi.fn(async () => {});
    const body = vi.fn(async () => {
      throw new Error('写入失败');
    });
    await expect(saveWorkbench(async () => false, body, sections)).rejects.toThrow('作品资料');
    expect(body).not.toHaveBeenCalled();
    await expect(saveWorkbench(() => undefined, body, sections)).rejects.toThrow('写入失败');
    expect(sections).not.toHaveBeenCalled();
  });
  it('propagates partial failures instead of completing the transition', async () => {
    const body = vi.fn(async () => {});
    await expect(
      saveWorkbench(
        () => undefined,
        body,
        async () => {
          throw new Error('表单未保存');
        }
      )
    ).rejects.toThrow('表单未保存');
    expect(body).toHaveBeenCalledTimes(1);
  });
});

describe('工作台访问历史', () => {
  const initial: HistoryState = { items: [], index: -1 };
  it('ignores empty chapters, coalesces revisits and caps the branch at eighty entries', () => {
    expect(recordVisit(initial, { view: 'writing' })).toBe(initial);
    let state = initial;
    for (let i = 0; i < 81; i++) state = recordVisit(state, { view: 'writing', id: String(i) });
    expect(state.items).toHaveLength(80);
    expect(state.items[0]?.id).toBe('1');
    expect(recordVisit(state, { view: 'writing', id: '80' })).toBe(state);
    const fork = recordVisit({ ...state, index: 2 }, { view: 'profile', id: 'world' });
    expect(fork.items.map((entry) => entry.id)).toEqual(['1', '2', '3', 'world']);
    expect(historyStep(fork, 1, [])).toBeUndefined();
  });
  it('skips deleted chapters in both directions without losing the linked target', () => {
    const idea = plotVisit({ kind: 'idea', id: 'i' });
    const history = {
      index: 2,
      items: [idea, plotVisit({ kind: 'chapter', id: 'gone' }), plotVisit({ kind: 'character', id: 'c' })]
    };
    expect(historyStep(history, -1, [])).toEqual({ index: 0, visit: idea });
    expect(historyStep({ ...history, index: 0 }, 1, [])?.visit).toMatchObject({ view: 'characters', id: 'c' });
    expect(historyStep(history, -1, ['gone'])?.index).toBe(1);
  });
});
