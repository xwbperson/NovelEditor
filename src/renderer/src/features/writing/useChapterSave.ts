import { zeroActivity, type Activity } from '@shared/types/studio';
import { useCallback, useEffect, useMemo, useRef } from 'react';
import { App } from 'antd';
import { useWorkshopStore } from '../../stores/workshopStore';
import { SaveQueue } from './saveQueue';

export const chapterSaveMessage = 'chapter-save-feedback';

export function useChapterSave(bookId: string | undefined, chapterId: string | undefined, onSaved: () => void) {
  const { message } = App.useApp();
  const timer = useRef<ReturnType<typeof setTimeout>>();
  // A fresh ID on each mount keeps a previous crash draft intact until explicitly recovered.
  const draftId = useMemo(() => crypto.randomUUID(), [bookId, chapterId]);
  const notify = useRef(onSaved);
  notify.current = onSaved;
  const warned = useRef(false);
  const stats = useMemo(() => ({ total: { ...zeroActivity }, saved: { ...zeroActivity } }), [draftId]);
  const queue = useMemo(
    () =>
      new SaveQueue<{ content: unknown; total: Activity }>(async ({ content, total }) => {
        const store = useWorkshopStore.getState();
        if (!chapterId || store.currentChapter?.id !== chapterId || store.activeProject?.id !== bookId) {
          throw new Error('当前章节已变化，无法写入其他章节');
        }
        const delta = { ...total };
        for (const k of Object.keys(delta) as (keyof Activity)[]) delta[k] -= stats.saved[k];
        await store.saveChapter(content, draftId, delta);
        stats.saved = total;
        if (warned.current) {
          message.destroy(chapterSaveMessage);
          warned.current = false;
        }
        notify.current();
      }),
    [bookId, chapterId, draftId, message]
  );

  useEffect(() => () => clearTimeout(timer.current), [queue]);

  const saveNow = useCallback(async () => {
    clearTimeout(timer.current);
    await queue.flush();
  }, [queue]);

  const handleDirty = useCallback(
    (content: unknown, count: number, edits: Activity) => {
      for (const k of Object.keys(stats.total) as (keyof Activity)[]) stats.total[k] += edits[k];
      queue.stage({ content, total: { ...stats.total } });
      const current = useWorkshopStore.getState().currentChapter;
      if (bookId && current && current.id === chapterId) {
        // Send the draft immediately, independently of the one-second debounce on official saves.
        void window.novelWorkshop.recovery
          .draft({
            projectId: bookId,
            chapterId,
            draftId,
            baseUpdatedAt: current.updatedAt,
            contentJson: content
          })
          .then((result) => {
            if (!result.ok) throw new Error(result.error.message);
          })
          .catch((error) => {
            if (useWorkshopStore.getState().currentChapter?.id !== chapterId) return;
            warned.current = true;
            message.warning({
              key: chapterSaveMessage,
              content: '异常草稿未写入。' + (error instanceof Error ? error.message : '请立即保存正文')
            });
          });
      }
      useWorkshopStore.setState({ saveState: 'dirty', currentWordCount: count });
      clearTimeout(timer.current);
      timer.current = setTimeout(() => {
        void saveNow().catch((error) => {
          warned.current = true;
          message.error({
            key: chapterSaveMessage,
            content: '自动保存失败。' + (error instanceof Error ? error.message : '请检查磁盘后重试')
          });
        });
      }, 1000);
    },
    [queue, message, saveNow, bookId, chapterId, draftId]
  );

  return { saveNow, handleDirty };
}
