import { useMemo } from 'react';
import { Button, Empty, Space } from 'antd';
import type { VolumeSummary } from '@shared/types/domain';
import { chapterDisplayTitle, volumeDisplayTitle } from '@shared/utils/numbering';

type LinkedChaptersProps = {
  volumes: VolumeSummary[];
  chapterIds: string[];
  emptyText: string;
  onOpenChapter: (chapterId: string) => void;
};

export function LinkedChapters({
  volumes,
  chapterIds,
  emptyText,
  onOpenChapter
}: LinkedChaptersProps): JSX.Element {
  const chapterLabels = useMemo(() => {
    const labels = new Map<string, string>();
    for (const [volumeIndex, volume] of volumes.entries()) {
      for (const [chapterIndex, chapter] of (volume.chapters ?? []).entries()) {
        labels.set(
          chapter.id,
          `${volumeDisplayTitle(volumeIndex + 1, volume.title)} / ${chapterDisplayTitle(chapterIndex + 1, chapter.title)}`
        );
      }
    }
    return labels;
  }, [volumes]);

  const knownChapterIds = chapterIds.filter((chapterId) => chapterLabels.has(chapterId));

  if (knownChapterIds.length === 0) {
    return <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={emptyText} />;
  }

  return (
    <Space className="linked-chapters" size={[8, 8]} wrap>
      {knownChapterIds.map((chapterId) => (
        <Button key={chapterId} size="small" onClick={() => onOpenChapter(chapterId)}>
          {chapterLabels.get(chapterId)}
        </Button>
      ))}
    </Space>
  );
}
