import { StatusBar } from '../../components/StatusBar';
import { useWorkshopStore } from '../../stores/workshopStore';
import { findChapterDisplayTitle, type ChapterNumberingMode } from '../writing/directory';
import type { WorkbenchSave } from './useWorkbenchSave';
import { App } from 'antd';

export function WorkbenchStatus({
  saving,
  chapterNumberingMode
}: {
  saving: WorkbenchSave;
  chapterNumberingMode: ChapterNumberingMode;
}) {
  const { message } = App.useApp();
  const { backupTime, backupError, autoEnabled, canRetry, handleRetrySave, retryBackup, saveNow, setSafety } =
    saving;
  const volumes = useWorkshopStore((state) => state.volumes);
  const currentChapter = useWorkshopStore((state) => state.currentChapter);
  const saveState = useWorkshopStore((state) => state.saveState);
  const currentWordCount = useWorkshopStore((state) => state.currentWordCount);
  const totalWordCount = useWorkshopStore((state) => state.totalWordCount);
  const todayStats = useWorkshopStore((state) => state.todayStats);

  const openBackup = async (retry: boolean) => {
    try {
      if (retry) await retryBackup();
      else {
        await saveNow();
        setSafety('backup');
      }
    } catch (error) {
      message.error(error instanceof Error ? error.message : '保存失败，请重试');
    }
  };
  return (
    <StatusBar
      savedAt={currentChapter?.lastSavedAt}
      backupTime={backupTime}
      backupError={backupError}
      autoEnabled={autoEnabled}
      canRetry={canRetry}
      retrySave={handleRetrySave}
      retryBackup={() => void openBackup(true)}
      openSafety={() => void openBackup(false)}
      saveState={saveState}
      chapterTitle={findChapterDisplayTitle(volumes, currentChapter?.id, chapterNumberingMode)}
      currentWordCount={currentWordCount}
      totalWordCount={totalWordCount}
      todayStats={todayStats}
    />
  );
}
