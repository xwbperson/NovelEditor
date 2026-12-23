import { describe, expect, it, vi } from 'vitest';
import { SaveQueue, saveAfterBody } from '../src/renderer/src/features/writing/saveQueue';
import { volumeInsertionIndex, moveChapterToLocation, type DirectoryDraftVolume } from '../src/renderer/src/features/writing/directory';
import { themes, resolveTheme } from '../src/renderer/src/theme/catalog';
import { defineTheme } from '../src/renderer/src/theme/palette';

describe('chapter saves', () => {
  it('keeps annotations pending on body failure and skips superseded positions', async () => {
    const body = vi.fn().mockRejectedValueOnce(new Error('disk')).mockResolvedValue(undefined);
    const commit = vi.fn().mockResolvedValue(undefined);
    const queue = new SaveQueue<number>(rev => saveAfterBody(body, () => rev === 2, () => commit(rev)));
    queue.stage(1);
    await expect(queue.flush()).rejects.toThrow('disk');
    expect(commit).not.toHaveBeenCalled();
    await queue.flush();
    expect(commit).not.toHaveBeenCalled();
    queue.stage(2);
    await queue.flush();
    expect(commit).toHaveBeenCalledWith(2);
    expect(body).toHaveBeenCalledTimes(3);
  });

  it('waits for the current write before switching and coalesces newer input', async () => {
    const writes: string[] = [];
    let resume!: () => void;
    const first = new Promise<void>(resolve => { resume = resolve; });
    const queue = new SaveQueue<string>(async text => {
      writes.push(text);
      if (text === 'a') await first;
    });
    queue.stage('a');
    const saving = queue.flush();
    await Promise.resolve();
    queue.stage('ab');
    queue.stage('abc');
    const switching = queue.flush();
    expect(writes).toEqual(['a']);
    resume();
    await Promise.all([saving, switching]);
    expect(writes).toEqual(['a', 'abc']);
  });

  it('keeps the most recent change if a previous write fails', async () => {
    const write = vi.fn().mockRejectedValueOnce(new Error('full')).mockResolvedValue(undefined);
    const queue = new SaveQueue<string>(write);
    queue.stage('older');
    const saving = queue.flush();
    queue.stage('newest');
    await expect(saving).rejects.toThrow('full');
    await queue.flush();
    expect(write).toHaveBeenLastCalledWith('newest');
  });

  it('retries a failed revision without duplicating a successful save', async () => {
    const write = vi.fn().mockRejectedValueOnce(new Error('full')).mockResolvedValue(undefined);
    const queue = new SaveQueue<string>(write);
    queue.stage('one');
    await expect(queue.flush()).rejects.toThrow('full');
    await queue.flush();
    await queue.flush();
    expect(write.mock.calls).toEqual([['one'], ['one']]);
  });
});

it('moves a chapter across volumes without modifying the original draft', () => {
  const volumes = [{id:'first', chapters:[{id:'ch'}]}, {id:'second', chapters:[]}] as DirectoryDraftVolume[];
  const moved = moveChapterToLocation(volumes, 'ch', 'second', 0);
  expect(moved.map(v => v.chapters.length)).toEqual([0, 1]);
  expect(volumes[0]?.chapters[0]?.id).toBe('ch');
});

it('places a drop beneath an expanded volume before its first chapter', () => {
  const drop = { dragNode: { key: 'chapter:b' }, node: { key: 'volume:v', pos: '0-2' }, dropPosition: 2, dropToGap: false };
  expect(volumeInsertionIndex(drop, false, 3)).toBe(0);
  expect(volumeInsertionIndex(drop, true, 3)).toBe(3);
  expect(volumeInsertionIndex({ ...drop, dropToGap: true, dropPosition: 1 }, true, 3)).toBe(0);
  expect(volumeInsertionIndex({ ...drop, dropToGap: true, dropPosition: 3 }, true, 3)).toBe(3);
});

describe('theme registry', () => {
  it('discovers default exports and falls back when a theme is removed', () => {
    expect(themes.map(t => t.id)).toEqual(expect.arrayContaining(['dark', 'light', 'paper']));
    expect(resolveTheme('missing').id).toBe('light');
    expect(resolveTheme('dark').scheme).toBe('dark');
  });

  it('derives all default colors and isolates component overrides', () => {
    const base = resolveTheme('paper');
    const variant = defineTheme({
      id: 'demo', scheme: 'light', name: '测试', colors: base.colors,
      components: { editor: { background: '#ffffff' } }
    });
    expect(variant.components.editor.text).toBe(base.components.editor.text);
    expect(variant.components.editor.background).not.toBe(base.components.editor.background);
    expect(variant.components.button.primary).toBe(base.colors.accent);
  });
});
