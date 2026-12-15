import { useCallback, useEffect, useMemo, useRef } from 'react';
import { App } from 'antd';
import { useWorkshopStore } from '../../stores/workshopStore';
import { SaveQueue } from './saveQueue';

export function useChapterSave(bookId: string | undefined, chapterId: string | undefined, onSaved: () => void) {
  const { message } = App.useApp();
  const timer = useRef<ReturnType<typeof setTimeout>>();
  // A fresh ID on each mount keeps a previous crash draft intact until explicitly recovered.
  const draftId = useMemo(() => crypto.randomUUID(), [bookId, chapterId]);
  const notify = useRef(onSaved);
  notify.current = onSaved;
  const queue = useMemo(() => new SaveQueue<unknown>(async content => {
    const store = useWorkshopStore.getState();
    if (!chapterId || store.currentChapter?.id !== chapterId || store.activeProject?.id !== bookId) {
      throw new Error('当前章节已变化，无法写入其他章节');
    }
    await store.saveChapter(content, draftId);
    notify.current();
  }), [bookId, chapterId, draftId]);

  useEffect(() => () => clearTimeout(timer.current), [queue]);

  const saveNow = useCallback(async () => {
    clearTimeout(timer.current);
    await queue.flush();
  }, [queue]);

  const handleDirty = useCallback((content: unknown, count: number) => {
    queue.stage(content);
    const current = useWorkshopStore.getState().currentChapter;
    if (bookId && current && current.id === chapterId) {
      // Send the draft immediately, independently of the one-second debounce on official saves.
      void window.novelWorkshop.recovery.draft({
        projectId: bookId, chapterId, draftId, baseUpdatedAt: current.updatedAt, contentJson: content
      }).then(result => {
        if (!result.ok) throw new Error(result.error.message);
      }).catch(() => {
        message.warning({ key: 'draft-failed', content: '异常恢复草稿写入失败，请立即保存正文' });
      });
    }
    useWorkshopStore.setState({ saveState: 'dirty', currentWordCount: count });
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      void saveNow().catch(() => message.error('自动保存失败，修改已保留，请重试'));
    }, 1000);
  }, [queue, message, saveNow, bookId, chapterId, draftId]);

  return { saveNow, handleDirty };
}
