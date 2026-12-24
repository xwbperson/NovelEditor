import { BackupHistory } from '../features/recovery/BackupHistory';
import { Paragraphs, BatchPanel, SpacePanel, unwrap } from '../features/recovery/RevisionPanels';
import { useEffect, useState } from 'react';
import { Alert, App, Button, Empty, Input, Modal, Select, Spin, Tabs, Tag } from 'antd';
import {
  CheckCircleOutlined,
  CloudDownloadOutlined,
  HistoryOutlined,
  ReloadOutlined,
  WarningOutlined
} from '@ant-design/icons';
import type { ProjectSummary } from '@shared/types/domain';
import type { CheckResult, RecoveryItem, RecoveryPreview } from '@shared/types/recovery';

type Tab = 'batch' | 'space' | 'version' | 'draft' | 'trash' | 'backup' | 'check';
type Props = {
  books: ProjectSummary[];
  showBackups?: boolean;
  chapterId?: string;
  onClose: (restoredChapter?: string) => void;
};

const tabs: Record<Tab, string> = {
  version: '章节历史',
  draft: '异常草稿',
  trash: '书内回收站',
  backup: '备份与恢复',
  check: '数据诊断',
  batch: '替换撤销',
  space: '空间清理'
};
const help: Record<Tab, string> = {
  version: '固定版本长期保留，每章另外保留最近 50 个普通版本。恢复前会保存当前正文，历史预览以纯文本显示。',
  draft: '上次未正常提交的正文。请核对两个版本，另存新章可保留两份内容。',
  trash: '按一次删除操作整体恢复，包括相关记录。引用冲突时会保留回收项。整本作品请到书架的“设置 → 回收站”找回。',
  backup:
    '列出当前导出目录的本书手动备份、自动备份和升级恢复点。恢复时创建独立作品。其他位置的项目包可从书架导入。',
  batch: '后续修改、已撤销或已移除的章节自动跳过。可逐章比较原稿、替换结果与当前正文。',
  space: '按需选择，预览后才会执行清理。不会自动删除作品、媒体或备份。',
  check: '只读检查当前作品，不会修改正文、删除文件或自动修复。'
};

export function RecoveryCenter({ books, chapterId, onClose, showBackups }: Props) {
  const { message, modal } = App.useApp();
  const recovery = window.novelWorkshop.recovery;
  const [projectId, setProjectId] = useState(books[0]?.id);
  const [tab, setTab] = useState<Tab>(
    chapterId
      ? 'version'
      : showBackups || books[0]?.storageError
        ? 'backup'
        : books[0]?.draftCount
          ? 'draft'
          : 'check'
  );
  const unavailable = !!books.find((book) => book.id === projectId)?.storageError;
  const [items, setItems] = useState<RecoveryItem[]>([]);
  const [checks, setChecks] = useState<CheckResult[]>([]);
  const [selected, setSelected] = useState<RecoveryItem>();
  const [preview, setPreview] = useState<RecoveryPreview>();
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [refresh, setRefresh] = useState(0);
  const reload = () => setRefresh((n) => n + 1);
  const matches = items.filter(
    (item) =>
      (item.kind === tab || (tab === 'backup' && (item.kind === 'upgrade' || item.kind === 'manual'))) &&
      item.title.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase())
  );
  const chosen = matches.find((item) => item === selected) ?? matches[0];
  const textMode = tab === 'draft' || tab === 'version';

  useEffect(() => {
    if (!projectId) return;
    let active = true;
    setLoading(true);
    setError('');
    setItems([]);
    setSelected(undefined);
    setPreview(undefined);
    setChecks([]);
    setQuery('');
    const load = async () => {
      if (tab === 'space' || tab === 'batch') return;
      if (tab === 'check') {
        const result = await recovery.check(projectId);
        if (!result.ok) throw new Error(result.error.message);
        if (active) setChecks(result.data);
      } else {
        const result = await recovery.list({ projectId, chapterId, filesOnly: tab === 'backup' });
        if (!result.ok) throw new Error(result.error.message);
        if (active) setItems(result.data);
      }
    };
    void load()
      .catch((err) => {
        if (active) setError(String(err));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [projectId, tab, refresh, chapterId]);

  useEffect(() => {
    setPreview(undefined);
    if (!projectId || !chosen || !textMode) return;
    let active = true;
    void recovery.preview({ projectId, kind: chosen.kind, id: chosen.id }).then((result) => {
      if (!active) return;
      if (result.ok) setPreview(result.data);
      else message.error(result.error.message);
    });
    return () => {
      active = false;
    };
  }, [chosen, projectId, textMode, message]);

  const action = (operation: 'discard' | 'restore' | 'copy') => {
    if (!projectId || !chosen || busy) return;
    const ref = { projectId, kind: chosen.kind, id: chosen.id };
    const discard = operation === 'discard';
    const asCopy = operation === 'copy';
    const caption = discard ? '永久删除' : asCopy ? '另存新章' : tab === 'backup' ? '恢复为新作品' : '确认恢复';
    modal.confirm({
      title: caption + ' · ' + chosen.title,
      content: discard
        ? '这条记录及其关联内容将从本书的恢复列表永久删除，此操作无法撤销。'
        : asCopy
          ? '在原卷末尾新建一章，仅复制正文和格式，原章保持不变。'
          : textMode
            ? '用选中版本替换本章正文。当前正文会先留存为历史版本。'
            : tab === 'trash'
              ? '恢复这次删除的内容及其原有关联，不覆盖其他改动。'
              : '新作品与原书相互独立。升级恢复点只包含数据库，媒体取自当前作品。',
      okText: caption,
      cancelText: '取消',
      okButtonProps: { danger: discard },
      onOk: async () => {
        setBusy(true);
        try {
          if (discard) {
            const result = await recovery.discard(ref);
            if (!result.ok) throw new Error(result.error.message);
            message.success('已永久删除该记录');
            reload();
          } else {
            const result = await recovery.restore({ ...ref, asCopy, revision: preview?.revision });
            if (!result.ok) throw new Error(result.error.message);
            message.success(result.data.copy ? '已恢复为独立作品，请到书架查看' : '内容已恢复');
            onClose(result.data.chapterId);
          }
        } catch (err) {
          message.error(err instanceof Error ? err.message : '操作失败，原记录已保留');
        } finally {
          setBusy(false);
        }
      }
    });
  };

  const pin = async (version?: string) => {
    if (!projectId) return;
    setBusy(true);
    try {
      const pin = !version || !chosen?.pinned;
      unwrap(
        await window.novelWorkshop.protection.pin({
          projectId,
          pin,
          version,
          chapter: version ? undefined : chapterId
        })
      );
      message.success(pin ? '已固定版本' : '已取消固定');
      reload();
    } catch (e) {
      message.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const backup = async () => {
    if (!projectId) return;
    setBusy(true);
    try {
      const result = await window.novelWorkshop.project.export(projectId);
      if (result.ok) {
        message.success('已生成完整项目包 ' + result.data.filePath, 6);
        setTab('backup');
        reload();
      } else message.error(result.error.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      className="recovery-center"
      title={chapterId ? '章节历史与草稿' : '数据安全中心'}
      open
      width={940}
      onCancel={() => onClose()}
      footer={null}
      maskClosable={!busy}
      closable={!busy}
      keyboard={!busy}
    >
      <div className="recovery-tools">
        {chapterId ? (
          <strong>{books[0]?.name}</strong>
        ) : (
          <Select
            showSearch
            optionFilterProp="label"
            aria-label="选择要检查的作品"
            value={projectId}
            disabled={busy}
            options={books.map((book) => ({
              value: book.id,
              label: book.name + (book.draftCount ? ' · 有未提交草稿' : '') + ' · ' + book.id.slice(0, 6)
            }))}
            onChange={(id) => {
              setProjectId(id);
              if (books.find((book) => book.id === id)?.storageError) setTab('backup');
            }}
          />
        )}
        {chapterId && tab === 'version' && (
          <Button disabled={busy} onClick={() => void pin()}>
            固定当前正文
          </Button>
        )}
        {!chapterId && (
          <Button
            disabled={unavailable}
            loading={busy}
            icon={<CloudDownloadOutlined />}
            onClick={() => void backup()}
          >
            立即备份
          </Button>
        )}
        <Button icon={<ReloadOutlined />} disabled={busy} onClick={reload}>
          刷新
        </Button>
      </div>
      <Tabs
        activeKey={tab}
        onChange={(key) => setTab(key as Tab)}
        items={(Object.keys(tabs) as Tab[])
          .filter((key) => !chapterId || key === 'version' || key === 'draft')
          .map((key) => ({
            key,
            label: tabs[key],
            disabled: busy || (unavailable && key !== 'backup' && key !== 'check')
          }))}
      />
      <p className="recovery-caption">{help[tab]}</p>
      {tab === 'backup' && projectId && <BackupHistory key={projectId + ':' + refresh} projectId={projectId} />}
      <Spin spinning={loading}>
        {tab === 'batch' && projectId ? (
          <BatchPanel key={projectId + refresh} projectId={projectId} done={() => onClose()} />
        ) : tab === 'space' && projectId ? (
          <SpacePanel key={projectId + refresh} projectId={projectId} reload={reload} />
        ) : error ? (
          <Alert type="error" showIcon message={error} />
        ) : tab === 'check' ? (
          <div className="recovery-checks">
            {checks.map((check) => (
              <div key={check.label}>
                {check.ok ? (
                  <CheckCircleOutlined className="check-ok" />
                ) : (
                  <WarningOutlined className="check-warning" />
                )}
                <strong>{check.label}</strong>
                <span>{check.detail}</span>
              </div>
            ))}
          </div>
        ) : (
          <div className="recovery-browser">
            <aside>
              <Input
                allowClear
                placeholder={tab === 'backup' ? '筛选备份文件' : '按名称筛选'}
                value={query}
                onChange={(event) => setQuery(event.target.value)}
              />
              <div className="recovery-items">
                {matches.map((item) => (
                  <button
                    type="button"
                    key={item.kind + item.id}
                    aria-pressed={item === chosen}
                    onClick={() => setSelected(item)}
                  >
                    <strong>
                      {item.pinned && <Tag color="blue">固定</Tag>}
                      {item.title}
                    </strong>
                    <span>{new Date(item.createdAt).toLocaleString('zh-CN')}</span>
                    <small>
                      {item.reason}
                      {item.words != null ? ' · ' + item.words + ' 字' : ''}
                    </small>
                  </button>
                ))}
              </div>
            </aside>
            {!chosen ? (
              <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={loading ? '正在读取' : '暂无匹配记录'} />
            ) : (
              <section>
                <h3>
                  <HistoryOutlined /> {chosen.title}
                </h3>
                {textMode ? (
                  <>
                    {preview?.conflict && (
                      <Alert type="warning" message="当前正文已发生变化，建议另存新章。" showIcon />
                    )}
                    {preview ? (
                      <Paragraphs
                        key={chosen.id}
                        left={preview.current}
                        right={preview.text}
                        labels={[
                          '当前正文 · ' + preview.currentWords + ' 字',
                          '所选版本 · ' + chosen.words + ' 字'
                        ]}
                      />
                    ) : (
                      <Spin />
                    )}
                  </>
                ) : (
                  <p>
                    {chosen.reason} · {new Date(chosen.createdAt).toLocaleString('zh-CN')}
                    {chosen.bytes != null && ' · ' + Math.ceil(chosen.bytes / 1024) + ' KB'}
                  </p>
                )}
                <footer>
                  {tab === 'version' && (
                    <Button disabled={busy} onClick={() => void pin(chosen.id)}>
                      {chosen.pinned ? '取消固定' : '固定版本'}
                    </Button>
                  )}
                  {(tab === 'draft' || tab === 'trash') && (
                    <Button danger disabled={busy} onClick={() => action('discard')}>
                      永久删除
                    </Button>
                  )}
                  {textMode && (
                    <Button disabled={!preview || busy} onClick={() => action('copy')}>
                      另存新章
                    </Button>
                  )}
                  <Button
                    type="primary"
                    disabled={busy || (textMode && !preview)}
                    onClick={() => action('restore')}
                  >
                    {textMode ? '恢复此版本' : tab === 'backup' ? '恢复为新作品' : '恢复内容'}
                  </Button>
                </footer>
              </section>
            )}
          </div>
        )}
      </Spin>
    </Modal>
  );
}
