import { afterEach, describe, expect, it, vi } from 'vitest';
import { CloseLifecycleCoordinator } from '../src/main/app/closeLifecycle';

describe('CloseLifecycleCoordinator', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('runs the main-process backup before closing when the current page does not answer', async () => {
    vi.useFakeTimers();
    const events: string[] = [];
    const coordinator = new CloseLifecycleCoordinator({
      initialFallbackDelayMs: 500,
      workingFallbackDelayMs: 4000,
      onFallback: async () => {
        events.push('backup');
      },
      onForceClose: () => {
        events.push('close');
      }
    });

    coordinator.begin();
    await vi.advanceTimersByTimeAsync(500);

    expect(events).toEqual(['backup', 'close']);
  });

  it('lets the editor extend the deadline while it saves and backs up', async () => {
    vi.useFakeTimers();
    const onFallback = vi.fn();
    const onForceClose = vi.fn();
    const coordinator = new CloseLifecycleCoordinator({
      initialFallbackDelayMs: 500,
      workingFallbackDelayMs: 4000,
      onFallback,
      onForceClose
    });

    coordinator.begin();
    await vi.advanceTimersByTimeAsync(300);
    coordinator.markWorking();
    await vi.advanceTimersByTimeAsync(3900);
    expect(onFallback).not.toHaveBeenCalled();

    coordinator.complete();
    expect(onForceClose).toHaveBeenCalledOnce();
    await vi.advanceTimersByTimeAsync(200);
    expect(onFallback).not.toHaveBeenCalled();
  });

  it('cancels an already running fallback if the editor reports a failed save', async () => {
    vi.useFakeTimers();
    const onForceClose = vi.fn();
    let finish!: () => void;
    const task = new Promise<void>(resolve => { finish = resolve; });
    const coordinator = new CloseLifecycleCoordinator({
      initialFallbackDelayMs: 500, workingFallbackDelayMs: 4000,
      onFallback: () => task, onForceClose
    });
    coordinator.begin();
    await vi.advanceTimersByTimeAsync(600);
    coordinator.cancel();
    finish();
    await vi.advanceTimersByTimeAsync(5000);
    expect(onForceClose).not.toHaveBeenCalled();
  });
});
