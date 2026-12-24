import { useEffect, useState } from 'react';
import { Alert, Spin } from 'antd';
import { CheckCircleOutlined, ExclamationCircleOutlined } from '@ant-design/icons';
import type { AutoBackupRecord } from '@shared/types/domain';

const triggers = { dailyFirstSave: '每日首次保存', close: '关闭前', interval: '定时' };
function duration(ms: number) {
  return ms < 1000 ? ms + ' 毫秒' : (ms / 1000).toFixed(1) + ' 秒';
}
function size(bytes: number) {
  if (bytes < 1024) return bytes + ' B';
  return bytes < 1048576 ? (bytes / 1024).toFixed(1) + ' KB' : (bytes / 1048576).toFixed(1) + ' MB';
}
function Summary({ record }: { record: AutoBackupRecord }) {
  return (
    <>
      {record.ok ? (
        <CheckCircleOutlined className="check-ok" />
      ) : (
        <ExclamationCircleOutlined className="check-warning" />
      )}
      <strong>{record.ok ? '成功' : '失败'}</strong>
      <time dateTime={record.finishedAt}>
        {new Date(record.finishedAt).toLocaleString('zh-CN', { hour12: false })}
      </time>
      <span>{triggers[record.reason]}</span>
      <span>耗时 {duration(record.durationMs)}</span>
      {record.ok && record.bytes != null && <span>{size(record.bytes)}</span>}
    </>
  );
}
export function BackupHistory({ projectId }: { projectId: string }) {
  const [history, setHistory] = useState<AutoBackupRecord[]>();
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    void window.novelWorkshop.autoBackup
      .history(projectId)
      .then((result) => {
        if (!active) return;
        if (result.ok) setHistory(result.data);
        else setError(result.error.message);
      })
      .catch(() => {
        if (active) setError('读取自动备份记录失败');
      });
    return () => {
      active = false;
    };
  }, [projectId]);
  if (error) return <Alert showIcon type="warning" message={error} />;
  if (!history) return <Spin size="small" />;
  const recent = history[0];
  if (!recent) return <p className="backup-history-empty">暂无自动备份运行记录。已有备份可在下方查看。</p>;
  return (
    <details className="backup-history">
      <summary>
        <span>自动备份记录 · {history.length}</span>
        <Summary record={recent} />
      </summary>
      <div className="backup-runs" tabIndex={0} aria-label="自动备份运行记录">
        {history.map((record, index) => (
          <article key={record.finishedAt + index}>
            <header>
              <Summary record={record} />
              {record.ok && record.deleted > 0 && <span>已清理 {record.deleted} 份旧备份</span>}
            </header>
            <p className={record.ok ? '' : 'backup-reason'}>{record.ok ? record.filePath : record.error}</p>
          </article>
        ))}
      </div>
      <small>本书最多显示 20 次实际运行。历史路径仅供核对，当前可恢复文件见下方列表。</small>
    </details>
  );
}
