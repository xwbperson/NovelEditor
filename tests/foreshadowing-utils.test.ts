import { describe, expect, it } from 'vitest';
import {
  chapterDistance,
  statusAfterOccurrence,
  statusFromOccurrences
} from '../src/shared/utils/foreshadowing';

describe('foreshadowing writing helpers', () => {
  it('advances the lifecycle according to the chapter occurrence role', () => {
    expect(statusAfterOccurrence('idea', 'plant')).toBe('planted');
    expect(statusAfterOccurrence('planted', 'hint')).toBe('developing');
    expect(statusAfterOccurrence('developing', 'recover')).toBe('recovered');
  });

  it('does not reopen finished or abandoned clues accidentally', () => {
    expect(statusAfterOccurrence('abandoned', 'recover')).toBe('abandoned');
    expect(statusAfterOccurrence('pending_recovery', 'develop')).toBe('pending_recovery');
  });

  it('recalculates status after changing or removing a recovery record', () => {
    expect(statusFromOccurrences('recovered', ['plant', 'hint'])).toBe('developing');
    expect(statusFromOccurrences('recovered', ['plant'])).toBe('planted');
    expect(statusFromOccurrences('recovered', [])).toBe('pending');
    expect(statusFromOccurrences('recovered', ['plant', 'recover'])).toBe('recovered');
  });

  it('calculates the remaining chapter distance from directory order', () => {
    const order = new Map([
      ['chapter-1', 0],
      ['chapter-2', 1],
      ['chapter-3', 2]
    ]);

    expect(chapterDistance('chapter-1', 'chapter-3', order)).toBe(2);
    expect(chapterDistance('chapter-3', 'chapter-1', order)).toBe(-2);
    expect(chapterDistance('missing', 'chapter-1', order)).toBeUndefined();
  });
});
