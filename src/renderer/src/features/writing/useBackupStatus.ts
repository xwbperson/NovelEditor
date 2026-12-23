import { useEffect, useState } from 'react';

export function localTime(value?: string | null) {
  if (!value) return '';
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return '';
  const today = new Date();
  const day = date.toDateString() === today.toDateString() ? '' : date.toLocaleDateString('zh-CN') + ' ';
  return day + date.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false });
}

export function useBackupStatus(projectId?: string, directory?: string) {
  const [latest, setLatest] = useState<string | null>();
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    setLatest(undefined);
    setError('');
    if (!projectId || !directory) return;
    window.novelWorkshop.autoBackup
      .latest(projectId)
      .then((result) => {
        if (!active) return;
        if (result.ok) setLatest(result.data);
        else setError(result.error.message);
      })
      .catch(() => {
        if (active) setError('无法读取自动备份目录');
      });
    return () => {
      active = false;
    };
  }, [projectId, directory]);
  return { latest, error, setError, setLatest };
}
