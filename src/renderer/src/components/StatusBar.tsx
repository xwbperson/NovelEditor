import { localTime } from '../features/writing/useBackupStatus';
import {
  BarChartOutlined,
  CheckCircleOutlined,
  CloseCircleOutlined,
  CloudSyncOutlined,
  EditOutlined,
  LoadingOutlined
} from '@ant-design/icons';
import type { SaveState, WritingDailyStats } from '@shared/types/domain';

type StatusBarProps = {
  savedAt?: string | null;
  backupTime?: string | null;
  backupError: string;
  autoEnabled?: boolean;
  canRetry: boolean;
  retrySave: () => void;
  retryBackup: () => void;
  openSafety: () => void;
  saveState: SaveState;
  chapterTitle?: string;
  currentWordCount: number;
  totalWordCount: number;
  todayStats?: WritingDailyStats;
};

function saveLabel(saveState: SaveState): { text: string; className: string; icon: JSX.Element } {
  switch (saveState) {
    case 'dirty':
      return { text: '有未保存修改', className: 'status-dirty', icon: <EditOutlined /> };
    case 'saving':
      return { text: '保存中', className: 'status-saving', icon: <LoadingOutlined /> };
    case 'saved':
      return { text: '已保存', className: 'status-saved', icon: <CheckCircleOutlined /> };
    case 'failed':
      return { text: '保存失败', className: 'status-failed', icon: <CloseCircleOutlined /> };
    default:
      return { text: '离线可用', className: 'status-idle', icon: <CloudSyncOutlined /> };
  }
}

function formatSigned(value: number): string {
  return value > 0 ? `+${value}` : String(value);
}

export function StatusBar({
  savedAt,
  backupTime,
  backupError,
  autoEnabled,
  canRetry,
  retrySave,
  retryBackup,
  openSafety,
  saveState,
  chapterTitle,
  currentWordCount,
  totalWordCount,
  todayStats
}: StatusBarProps): JSX.Element {
  const save = saveLabel(saveState);
  return (
    <footer className="status-bar">
      {saveState === 'failed' ? (
        <button className="status-failed" onClick={retrySave}>
          保存失败 · 重试
        </button>
      ) : (
        <span role="status" className={save.className}>
          {save.icon}
          {save.text}
          {saveState === 'saved' && savedAt ? ' ' + localTime(savedAt) : ''}
        </span>
      )}
      <span>{chapterTitle ?? '未选择'}</span>
      <span>本章 {currentWordCount}</span>
      <span>全书 {totalWordCount}</span>
      <span>
        <BarChartOutlined />
        今日净增 {formatSigned(todayStats?.wordDelta ?? 0)}
      </span>
      <span>今日保存 {todayStats?.saveCount ?? 0}次</span>
      <button
        className={'backup-info' + (backupError ? ' status-failed' : '')}
        title={backupError || '查看自动备份记录与恢复文件'}
        onClick={backupError && canRetry ? retryBackup : openSafety}
      >
        {backupError
          ? canRetry
            ? '备份异常 · 重试'
            : '备份异常 · 查看'
          : !autoEnabled
            ? '自动备份关闭'
            : backupTime
              ? '自动备份 ' + localTime(backupTime)
              : '暂无自动备份'}
      </button>
    </footer>
  );
}
