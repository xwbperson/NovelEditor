import type { Node } from '@tiptap/pm/model';
import { DraftQueue } from './draftQueue';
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
  const stats = useMemo(
    () => ({ total: { ...zeroActivity }, saved: { ...zeroActivity }, revision: 0 }),
    [draftId]
  );
  const drafts = useMemo(() => {
    if (!bookId || !chapterId) return;
    return new DraftQueue(
      { projectId: bookId, chapterId, draftId },
      async (input) => {
        const result = await window.novelWorkshop.recovery.draft(input);
        if (!result.ok) throw new Error(result.error.message);
        return result.data;
      },
      (error) => {
        if (useWorkshopStore.getState().currentChapter?.id !== chapterId) return;
        warned.current = true;
        message.warning({
          key: chapterSaveMessage,
          content: '异常草稿未写入。' + (error instanceof Error ? error.message : '请立即保存正文')
        });
      }
    );
  }, [bookId, chapterId, draftId, message]);
  const queue = useMemo(
    () =>
      new SaveQueue<{ content: Node; total: Activity; revision: number }>(async ({ content, total, revision }) => {
        await drafts?.flush();
        // New typing during a pending draft already staged a newer save.
        if (revision !== stats.revision) return;
        const store = useWorkshopStore.getState();
        if (!chapterId || store.currentChapter?.id !== chapterId || store.activeProject?.id !== bookId) {
          throw new Error('当前章节已变化，无法写入其他章节');
        }
        const delta = { ...total };
        for (const k of Object.keys(delta) as (keyof Activity)[]) delta[k] -= stats.saved[k];
        await store.saveChapter(content.toJSON(), draftId, delta);
        stats.saved = total;
        if (warned.current) {
          message.destroy(chapterSaveMessage);
          warned.current = false;
        }
        notify.current();
      }),
    [bookId, chapterId, draftId, message, drafts, stats]
  );

  useEffect(() => () => clearTimeout(timer.current), [queue]);

  const saveNow = useCallback(async () => {
    clearTimeout(timer.current);
    await queue.flush();
  }, [queue]);

  const handleDirty = useCallback(
    (content: Node, count: number, edits: Activity) => {
      for (const k of Object.keys(stats.total) as (keyof Activity)[]) stats.total[k] += edits[k];
      queue.stage({ content, total: { ...stats.total }, revision: ++stats.revision });
      const current = useWorkshopStore.getState().currentChapter;
      if (bookId && current && current.id === chapterId) {
        drafts?.stage(content, current.updatedAt);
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
    [queue, message, saveNow, bookId, chapterId, drafts, stats]
  );

  return { saveNow, handleDirty };
}
