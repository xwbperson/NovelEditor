import { type Key } from 'react';
import type { ChapterSummary, VolumeSummary } from '@shared/types/domain';
import { chapterDisplayTitle } from '../../../../shared/utils/numbering';

export type DirectoryDraftVolume = VolumeSummary & { chapters: ChapterSummary[] };
export type ChapterNumberingMode = 'volume' | 'book';
export type DirectoryDropInfo = {
  dragNode: { key: Key };
  node: { key: Key; pos?: string };
  dropPosition: number;
  dropToGap: boolean;
};
export function chapterTreeKey(chapterId: string): string {
  return `chapter:${chapterId}`;
}

export function volumeTreeKey(volumeId: string): string {
  return `volume:${volumeId}`;
}

export function extractChapterId(key: React.Key): string | undefined {
  const value = String(key);
  return value.startsWith('chapter:') ? value.slice('chapter:'.length) : undefined;
}

export function extractVolumeId(key: React.Key): string | undefined {
  const value = String(key);
  return value.startsWith('volume:') ? value.slice('volume:'.length) : undefined;
}

export function findChapterDisplayTitle(
  volumes: VolumeSummary[],
  chapterId?: string,
  numberingMode: ChapterNumberingMode = 'volume'
): string | undefined {
  if (!chapterId) {
    return undefined;
  }

  let bookChapterIndex = 0;
  for (const volume of volumes) {
    const chapters = volume.chapters ?? [];
    const chapterIndex = chapters.findIndex((chapter) => chapter.id === chapterId);
    if (chapterIndex >= 0) {
      const chapter = chapters[chapterIndex];
      if (!chapter) {
        return undefined;
      }
      return chapterDisplayTitle(numberingMode === 'book' ? bookChapterIndex + chapterIndex + 1 : chapterIndex + 1, chapter.title);
    }
    bookChapterIndex += chapters.length;
  }

  return undefined;
}

export function chapterDisplayOrder(volumes: DirectoryDraftVolume[], volumeIndex: number, chapterIndex: number, mode: ChapterNumberingMode): number {
  if (mode === 'volume') {
    return chapterIndex + 1;
  }

  return volumes.slice(0, volumeIndex).reduce((total, volume) => total + volume.chapters.length, 0) + chapterIndex + 1;
}

export function cloneDirectoryVolumes(volumes: VolumeSummary[]): DirectoryDraftVolume[] {
  return volumes.map((volume) => ({
    ...volume,
    chapters: [...(volume.chapters ?? [])]
  }));
}

export function findChapterLocation(
  volumes: DirectoryDraftVolume[],
  chapterId: string
): { volumeIndex: number; chapterIndex: number } | undefined {
  for (let volumeIndex = 0; volumeIndex < volumes.length; volumeIndex += 1) {
    const volume = volumes[volumeIndex];
    if (!volume) {
      continue;
    }
    const chapterIndex = volume.chapters.findIndex((chapter) => chapter.id === chapterId);
    if (chapterIndex >= 0) {
      return { volumeIndex, chapterIndex };
    }
  }

  return undefined;
}

export function swapItems<T>(items: T[], index: number, nextIndex: number): T[] {
  if (nextIndex < 0 || nextIndex >= items.length) {
    return items;
  }

  const nextItems = [...items];
  const currentItem = nextItems[index];
  const nextItem = nextItems[nextIndex];
  if (currentItem === undefined || nextItem === undefined) {
    return items;
  }
  nextItems[index] = nextItem;
  nextItems[nextIndex] = currentItem;
  return nextItems;
}

export function moveVolumeToIndex(volumes: DirectoryDraftVolume[], volumeId: string, targetIndex: number): DirectoryDraftVolume[] {
  const sourceIndex = volumes.findIndex((volume) => volume.id === volumeId);
  if (sourceIndex < 0 || targetIndex < 0 || targetIndex > volumes.length || sourceIndex === targetIndex) {
    return volumes;
  }

  const nextVolumes = [...volumes];
  const [volume] = nextVolumes.splice(sourceIndex, 1);
  if (!volume) {
    return volumes;
  }
  const normalizedTargetIndex = sourceIndex < targetIndex ? targetIndex - 1 : targetIndex;
  nextVolumes.splice(normalizedTargetIndex, 0, volume);
  return nextVolumes;
}

export function moveChapterToLocation(
  volumes: DirectoryDraftVolume[],
  chapterId: string,
  targetVolumeId: string,
  targetChapterIndex: number
): DirectoryDraftVolume[] {
  const sourceLocation = findChapterLocation(volumes, chapterId);
  const targetVolumeIndex = volumes.findIndex((volume) => volume.id === targetVolumeId);

  if (!sourceLocation || targetVolumeIndex < 0) {
    return volumes;
  }

  const sourceVolume = volumes[sourceLocation.volumeIndex];
  const chapter = sourceVolume?.chapters[sourceLocation.chapterIndex];
  if (!sourceVolume || !chapter) {
    return volumes;
  }
  const normalizedTargetChapterIndex =
    sourceLocation.volumeIndex === targetVolumeIndex && sourceLocation.chapterIndex < targetChapterIndex
      ? targetChapterIndex - 1
      : targetChapterIndex;
  const withoutChapter = volumes.map((volume) => ({
    ...volume,
    chapters: volume.chapters.filter((item) => item.id !== chapterId)
  }));
  const targetVolume = withoutChapter[targetVolumeIndex];
  if (!targetVolume) {
    return volumes;
  }
  const targetChapters = targetVolume.chapters;
  const boundedIndex = Math.max(0, Math.min(normalizedTargetChapterIndex, targetChapters.length));

  return withoutChapter.map((volume, index) =>
    index === targetVolumeIndex
      ? {
          ...volume,
          chapters: [
            ...targetChapters.slice(0, boundedIndex),
            chapter,
            ...targetChapters.slice(boundedIndex)
          ]
        }
      : volume
  );
}

export function relativeDropPosition(info: DirectoryDropInfo): number {
  const targetPositionIndex = Number(String(info.node.pos ?? '').split('-').pop() ?? 0);
  return info.dropPosition - targetPositionIndex;
}

export function volumeInsertionIndex(info: DirectoryDropInfo, collapsed: boolean, count: number): number {
  const atStart = info.dropToGap ? relativeDropPosition(info) < 0 : !collapsed;
  return atStart ? 0 : count;
}
