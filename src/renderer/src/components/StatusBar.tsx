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
  saveState,
  chapterTitle,
  currentWordCount,
  totalWordCount,
  todayStats
}: StatusBarProps): JSX.Element {
  const save = saveLabel(saveState);
  return (
    <footer className="status-bar">
      <span className={save.className}>
        {save.icon}
        {save.text}
      </span>
      <span>{chapterTitle ?? '未选择'}</span>
      <span>本章 {currentWordCount}</span>
      <span>全书 {totalWordCount}</span>
      <span>
        <BarChartOutlined />
        今日净增 {formatSigned(todayStats?.wordDelta ?? 0)}
      </span>
      <span>今日保存 {todayStats?.saveCount ?? 0}次</span>
      <span style={{ marginLeft: 'auto' }}>本地写作</span>
    </footer>
  );
}
