import { useState, useEffect } from 'react';
import { App, Button, Modal, Alert, Empty, Popconfirm, Space, Tabs, Tag } from 'antd';
import type { WorkspaceReport, FormDraft } from '@shared/types/protection';
import type { ProjectSummary } from '@shared/types/domain';
import { unwrap, size } from './RevisionPanels';
import { armDraft, canFill } from './useFormJournal';
import { IdeaComposer } from '../creation/IdeaComposer';
import type { Idea } from '@shared/types/creation';

const labels = { backup: '备份工作区', verify: '校验备份', restore: '试恢复到空目录' };
export function WorkspacePanel({
  books,
  hasDrafts,
  onClose,
  onFill
}: {
  books: ProjectSummary[];
  hasDrafts: boolean;
  onClose: () => void;
  onFill: () => void;
}) {
  const api = window.novelWorkshop.protection;
  const [busy, setBusy] = useState(false);
  const [report, set] = useState<WorkspaceReport>();
  const [error, fail] = useState('');
  const [list, setList] = useState<FormDraft[]>([]);
  const [current, select] = useState<string>();
  const [idea, edit] = useState<Idea>();
  const [tab, switchTab] = useState(hasDrafts ? 'draft' : 'archive');
  const chosen = list.find((d) => d.id === current) ?? list[0];
  const { message } = App.useApp();
  const load = () =>
    api
      .drafts()
      .then(unwrap)
      .then(setList)
      .catch((e) => fail(e.message));
  useEffect(() => {
    void load();
  }, []);
  const run = async (task: () => Promise<void>) => {
    setBusy(true);
    fail('');
    try {
      await task();
    } catch (e) {
      fail((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const review = (kind: keyof typeof labels) =>
    void run(async () => {
      set(undefined);
      const result = unwrap(await api.workspace(kind));
      if (result) {
        set(result);
        message.success(labels[kind] + '完成');
      }
    });
  const createIdea = (draft: FormDraft) => {
    const value = draft.data;
    const original = draft.kind === '灵感';
    const content = original ? String(value.content ?? '') : JSON.stringify(value, null, 2);
    if (content.length > 50000) {
      message.info('内容超过灵感容量，请先另存完整草稿');
      return;
    }
    edit({
      id: crypto.randomUUID(),
      revision: 0,
      title: original ? String(value.title ?? '') : '恢复 · ' + draft.kind,
      content,
      state: 'inbox',
      trashed: false,
      starred: false,
      source:
        original && draft.projectId && books.some((b) => b.id === draft.projectId)
          ? (value.source as Idea['source'])
          : undefined,
      tags: original && Array.isArray(value.tags) ? value.tags : [],
      category: original ? String(value.category ?? '') : '资料草稿',
      createdAt: '',
      updatedAt: ''
    });
  };
  return (
    <Modal
      title="工作区保护"
      width={850}
      className="recovery-center"
      open
      onCancel={onClose}
      keyboard={!busy}
      closable={!busy}
      maskClosable={!busy}
      footer={null}
    >
      <Tabs
        activeKey={tab}
        onChange={switchTab}
        items={[
          { key: 'archive', label: '整套工作区' },
          { key: 'draft', label: '资料草稿 · ' + list.length }
        ]}
      />
      {error && <Alert showIcon type="error" message={error} />}
      {tab === 'archive' ? (
        <div className="revision-panel">
          <p>
            备份将复制作品、媒体、收件箱、共享库、偏好、回收站和工作区内的备份与导出文件。外部目录只记录地址，文件请另外保管。
          </p>
          <Space wrap>
            {(Object.keys(labels) as (keyof typeof labels)[]).map((k) => (
              <Button
                key={k}
                type={k === 'backup' ? 'primary' : 'default'}
                disabled={busy}
                onClick={() => review(k)}
              >
                {labels[k]}
              </Button>
            ))}
          </Space>
          <small>
            备份时选择独立的空目录。试恢复时先选含“工作区清单.json”的备份，再选另一个空目录。核对结果后可从设置切换，恢复副本使用自己的默认导出与自动备份目录。
          </small>
          {busy && <p>正在处理，请保持程序打开…</p>}
          {report && (
            <>
              <Alert
                type="success"
                showIcon
                message={'已核对 ' + report.files + ' 份文件 · ' + size(report.bytes)}
                description={report.root}
              />
              <div className="space-grid">
                {[
                  '作品 ' + report.books.length + ' 本',
                  '媒体 ' + report.media + ' 份',
                  '收件箱 ' + report.inbox + ' 条',
                  '共享库 ' + (report.library ? '已核对' : '未创建'),
                  '偏好 ' + (report.preferences ? '已核对' : '未创建')
                ].map((s) => (
                  <b key={s}>{s}</b>
                ))}
              </div>
              {report.external.map((p, i) => (
                <span key={i}>外部目录 · {p}</span>
              ))}
              <div className="review-scroll">
                {report.books.map((b, i) => (
                  <p key={i}>
                    {b.name}　{b.chapters} 章 · {b.words} 字
                  </p>
                ))}
              </div>
            </>
          )}
        </div>
      ) : !chosen ? (
        <Empty description="没有遗留的资料草稿" />
      ) : (
        <div className="recovery-browser">
          <aside className="recovery-items">
            {list.map((d) => (
              <button key={d.id} aria-pressed={chosen.id === d.id} onClick={() => select(d.id)}>
                <strong>{d.kind}</strong>
                <span>
                  {d.projectId
                    ? (books.find((b) => b.id === d.projectId)?.name ?? '原作品不可用')
                    : '工作区收件箱'}
                </span>
                <small>{new Date(d.time).toLocaleString()}</small>
              </button>
            ))}
          </aside>
          <section>
            <div>
              <Tag>{chosen.kind}</Tag>
              {String(chosen.data.title ?? chosen.data.name ?? '')}{' '}
            </div>
            <pre className="draft-data">{JSON.stringify(chosen.data, null, 2)}</pre>
            <small>原草稿会保留，确认新内容后可手动移除。表单回填需打开原作品的对应条目再次确认。</small>
            <footer>
              <Button
                disabled={busy}
                onClick={() =>
                  void run(async () => {
                    message.success('已另存至 ' + unwrap(await api.saveCopy(chosen.id)), 6);
                  })
                }
              >
                另存 JSON
              </Button>
              <Button onClick={() => createIdea(chosen)}>另存为新灵感</Button>
              {canFill(chosen) && (
                <Button
                  type="primary"
                  onClick={() => {
                    armDraft(chosen);
                    onFill();
                    message.info('请打开原作品中对应的' + chosen.kind + '，核对后载入');
                  }}
                >
                  回填原表单
                </Button>
              )}
              <Popconfirm
                title="永久移除该草稿？"
                onConfirm={() =>
                  run(async () => {
                    unwrap(await api.discard(chosen.id));
                    await load();
                  })
                }
              >
                <Button danger>移除</Button>
              </Popconfirm>
            </footer>
          </section>
        </div>
      )}
      {idea && (
        <IdeaComposer
          initial={{ ...idea, source: undefined }}
          source={idea.source}
          projectId={books.some((b) => b.id === chosen?.projectId) ? chosen!.projectId : null}
          onClose={() => edit(undefined)}
        />
      )}
    </Modal>
  );
}
