import { useCallback, useEffect, useRef, useState, type MutableRefObject } from 'react';
import { App } from 'antd';
import { useCloseGuard } from './useCloseGuard';
import { saveWorkbench } from './saveWorkbench';
import { useSaveScope } from '../writing/useSectionSave';
import { useBackupStatus } from '../writing/useBackupStatus';
import { chapterSaveMessage, useChapterSave } from '../writing/useChapterSave';
import type { BookProfilePageHandle } from '../../pages/BookProfilePage';
import type { AppSettings, AutoBackupReason } from '@shared/types/domain';

export function useWorkbenchSave(
  projectId: string | undefined,
  chapterId: string | undefined,
  flushPlan: MutableRefObject<(() => Promise<void>) | undefined>
) {
  const { message } = App.useApp();
  const failedReason = useRef<AutoBackupReason>();
  const [autoBackupSettings, setAutoBackupSettings] = useState<AppSettings>();
  const bookProfileRef = useRef<BookProfilePageHandle>(null);
  const [safety, setSafety] = useState<false | 'backup' | 'check'>(false);

  useEffect(() => {
    let active = true;
    failedReason.current = undefined;
    void window.novelWorkshop.app.settings().then((result) => {
      if (active && result.ok) setAutoBackupSettings(result.data);
    });
    return () => {
      active = false;
    };
  }, [projectId]);
  const {
    latest: backupTime,
    error: backupError,
    setError: setBackupError,
    setLatest: setBackupTime
  } = useBackupStatus(projectId, autoBackupSettings?.autoBackupRoot);
  const retryBackup = async () => {
    await saveNow();
    if (!failedReason.current || !projectId) {
      setSafety('backup');
      return;
    }
    await triggerAutoBackup(failedReason.current, true);
  };
  const triggerAutoBackup = useCallback(
    async (reason: AutoBackupReason, retry = false): Promise<void> => {
      if (!projectId) {
        return;
      }
      try {
        const result = await window.novelWorkshop.autoBackup.run({
          projectId,
          reason
        });
        if (!result.ok) throw new Error(result.error.message);
        if (retry && !result.data.created) {
          setSafety('backup');
          return;
        }
        if (result.data.created) {
          failedReason.current = undefined;
          setBackupTime(new Date().toISOString());
          setBackupError('');
          message.destroy('backup-failure');
        }
      } catch (error) {
        failedReason.current = reason;
        const detail = error instanceof Error ? error.message : '未知错误';
        setBackupError(detail);
        message.warning({ key: 'backup-failure', content: '自动备份失败，' + detail });
      }
    },
    [projectId, message, setBackupTime, setBackupError]
  );

  useEffect(() => {
    if (!projectId || !autoBackupSettings?.autoBackupEnabled || !autoBackupSettings.autoBackupIntervalEnabled) {
      return;
    }

    const timer = window.setInterval(
      () => {
        void triggerAutoBackup('interval');
      },
      autoBackupSettings.autoBackupIntervalMinutes * 60 * 1000
    );
    return () => window.clearInterval(timer);
  }, [projectId, autoBackupSettings, triggerAutoBackup]);

  const { registry, flushSections } = useSaveScope();
  const { handleDirty, saveNow: saveBody } = useChapterSave(projectId, chapterId, () => {
    // Never await this inside the body queue. The plan may itself be waiting for that queue.
    const pending = flushPlan.current?.() ?? Promise.resolve();
    void pending.then(
      () => triggerAutoBackup('dailyFirstSave'),
      () => {
        failedReason.current = 'dailyFirstSave';
        setBackupError('本章计划未保存，请先保存后重试自动备份');
      }
    );
  });

  const saveNow = useCallback(
    () => saveWorkbench(() => bookProfileRef.current?.saveNow(), saveBody, flushSections),
    [saveBody, flushSections]
  );
  useCloseGuard(
    true,
    async () => {
      await saveNow();
      window.dispatchEvent(new Event('workshop:save-cursor'));
      await triggerAutoBackup('close');
      await saveNow();
    },
    () => message.error({ key: chapterSaveMessage, content: '保存失败，窗口已保持打开' })
  );
  const handleRetrySave = useCallback(async (): Promise<void> => {
    try {
      await saveNow();
      message.success({ key: chapterSaveMessage, content: '正文已保存' });
    } catch (error) {
      message.error({
        key: chapterSaveMessage,
        content:
          error instanceof Error ? '保存失败。' + error.message : '正文或章节资料未保存，请检查输入和磁盘后重试'
      });
    }
  }, [message, saveNow]);

  return {
    saveNow,
    saveBody,
    handleRetrySave,
    handleDirty,
    bookProfileRef,
    registry,
    backupTime,
    backupError,
    autoEnabled: autoBackupSettings?.autoBackupEnabled,
    canRetry: !!failedReason.current,
    retryBackup,
    safety,
    setSafety
  };
}
export type WorkbenchSave = ReturnType<typeof useWorkbenchSave>;
