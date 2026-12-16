import { useEffect, useMemo, useState } from 'react';
import { App, Button, Checkbox, Empty, Select, Tag, Spin, Alert } from 'antd';
import type { Batch, BatchEntry, Compared, SpacePlan } from '@shared/types/protection';
import { compareParagraphs } from './paragraphs';
import type { ApiResult } from '@shared/types/api';
export function unwrap<T>(result: ApiResult<T>) {
  if (!result.ok) throw new Error(result.error.message);
  return result.data;
}
export const size = (n: number) =>
  n < 1024 ? n + ' B' : n < 1048576 ? (n / 1024).toFixed(1) + ' KB' : (n / 1048576).toFixed(2) + ' MB';
const date = (value: string) => new Date(value).toLocaleString('zh-CN');
export function Paragraphs({
  left,
  right,
  labels = ['当前正文', '所选版本']
}: {
  left: string;
  right: string;
  labels?: string[];
}) {
  const rows = useMemo(() => compareParagraphs(left, right), [left, right]);
  const [only, set] = useState(false);
  const count = rows.filter((row) => !row.same).length;
  return (
    <div className="paragraph-diff">
      <Checkbox checked={only} onChange={(e) => set(e.target.checked)}>
        只看差异 · {count} 处
      </Checkbox>
      <div className="diff-head">
        <b>{labels[0]}</b>
        <b>{labels[1]}</b>
      </div>
      <div className="diff-lines">
        {rows.map(({ left, right, same }, i) =>
          only && same ? null : (
            <div key={i} className={same ? '' : 'changed'}>
              <span>{left ?? '—'}</span>
              <span>{right ?? '—'}</span>
            </div>
          )
        )}
        {only && !count && '文本相同'}
      </div>
    </div>
  );
}
export function BatchPanel({ projectId, done }: { projectId: string; done: () => void }) {
  const api = window.novelWorkshop.protection;
  const { message, modal } = App.useApp();
  const [groups, setGroups] = useState<Batch[]>();
  const [selected, setBatch] = useState('');
  const batch = selected || groups?.[0]?.id;
  const [rows, setRows] = useState<BatchEntry[]>([]);
  const [ids, pick] = useState<string[]>([]);
  const [focus, setFocus] = useState('');
  const [data, setData] = useState<Compared>();
  const [against, mode] = useState<'current' | 'original'>('current');
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    api
      .batches(projectId)
      .then(unwrap)
      .then((v) => {
        if (active) setGroups(v);
      })
      .catch((e) => {
        if (active) setError(e.message);
      });
    return () => {
      active = false;
    };
  }, [projectId, api]);
  useEffect(() => {
    if (!batch) return;
    let active = true;
    setRows([]);
    setFocus('');
    pick([]);
    api
      .entries({ projectId, batch })
      .then(unwrap)
      .then((v) => {
        if (!active) return;
        setRows(v);
        pick(v.filter((i) => i.status === '可撤销').map((i) => i.id));
        setFocus(v.find((i) => i.status === '后续有修改')?.id ?? v[0]!.id);
      })
      .catch((e) => {
        if (active) setError(e.message);
      });
    return () => {
      active = false;
    };
  }, [projectId, batch, api]);
  useEffect(() => {
    setData(undefined);
    if (!batch || !focus) return;
    let active = true;
    api
      .compare({ projectId, batch, chapter: focus })
      .then(unwrap)
      .then((v) => {
        if (active) setData(v);
      })
      .catch((e) => {
        if (active) setError(e.message);
      });
    return () => {
      active = false;
    };
  }, [projectId, batch, focus, api]);
  const undo = () =>
    batch &&
    modal.confirm({
      title: '撤销所选 ' + ids.length + ' 章的替换？',
      content: '所选章节恢复替换前的正文和格式。未选章节与后续改稿保持原样。',
      okText: '确认撤销',
      cancelText: '取消',
      onOk: async () => {
        try {
          const n = unwrap(await api.undo({ projectId, batch, ids }));
          message.success('已撤销 ' + n + ' 章');
          done();
        } catch (e) {
          setError((e as Error).message);
        }
      }
    });
  if (error) return <Alert type="error" message={error} />;
  if (!groups) return <Spin />;
  if (!groups.length) return <Empty description="暂无全书替换记录" />;
  return (
    <div className="revision-panel">
      <Select
        aria-label="选择替换批次"
        value={batch}
        onChange={setBatch}
        options={groups.map((g) => ({
          value: g.id,
          label:
            date(g.created) +
            '　' +
            g.query +
            ' → ' +
            (g.replacement || '（删除）') +
            '　剩余 ' +
            g.remaining +
            ' / ' +
            g.count +
            ' 章'
        }))}
      />
      <div className="recovery-browser">
        <aside className="batch-list">
          <Checkbox
            checked={!!ids.length && ids.length === rows.filter((r) => r.status === '可撤销').length}
            onChange={(e) =>
              pick(e.target.checked ? rows.filter((r) => r.status === '可撤销').map((r) => r.id) : [])
            }
          >
            全选可撤销章节
          </Checkbox>
          <div className="recovery-items">
            {rows.map((row) => (
              <div className="review-row" key={row.id}>
                <Checkbox
                  aria-label={'撤销 ' + row.title}
                  disabled={row.status !== '可撤销'}
                  checked={ids.includes(row.id)}
                  onChange={(e) => pick(e.target.checked ? [...ids, row.id] : ids.filter((id) => id !== row.id))}
                />
                <button aria-pressed={row.id === focus} onClick={() => setFocus(row.id)}>
                  <strong>{row.title}</strong>
                  <small>
                    {row.status} · 修订 {row.before} → {row.after} / 当前 {row.current ?? '—'}
                  </small>
                </button>
              </div>
            ))}
          </div>
        </aside>
        <section>
          <Select
            value={against}
            onChange={mode}
            options={[
              { value: 'current', label: '检查后续改动' },
              { value: 'original', label: '查看本次替换' }
            ]}
          />
          {data ? (
            <Paragraphs
              left={against === 'current' ? data.applied : data.original}
              right={against === 'current' ? data.current : data.applied}
              labels={against === 'current' ? ['替换后', '当前正文'] : ['替换前', '替换后']}
            />
          ) : (
            <Spin />
          )}
          <footer>
            <Button type="primary" disabled={!ids.length} onClick={() => undo()}>
              撤销所选 {ids.length} 章
            </Button>
          </footer>
        </section>
      </div>
    </div>
  );
}

export function SpacePanel({ projectId, reload }: { projectId: string; reload: () => void }) {
  const { modal, message } = App.useApp();
  const api = window.novelWorkshop.protection;
  const [plan, set] = useState<SpacePlan>();
  const [error, fail] = useState('');
  const [ids, pick] = useState<string[]>([]);
  useEffect(() => {
    let active = true;
    api
      .space(projectId)
      .then(unwrap)
      .then((v) => {
        if (active) set(v);
      })
      .catch((e) => {
        if (active) fail(e.message);
      });
    return () => {
      active = false;
    };
  }, [api, projectId]);
  if (error) return <Alert type="error" message={error} />;
  if (!plan) return <Spin />;
  const chosen = plan.candidates.filter((c) => ids.includes(c.id));
  const estimate = size(chosen.reduce((sum, c) => sum + c.bytes, 0));
  const remove = () =>
    modal.confirm({
      title: '永久清理 ' + ids.length + ' 项 · ' + estimate + '？',
      okText: '永久清理',
      okButtonProps: { danger: true },
      cancelText: '取消',
      content: (
        <>
          <p>清理后无法从本书恢复这些记录。清理替换批次将失去该批次的撤销功能。</p>
          <div className="review-scroll">
            {chosen.map((c) => (
              <p key={c.id}>
                {c.kind} · {c.name}
              </p>
            ))}
          </div>
        </>
      ),
      onOk: async () => {
        try {
          unwrap(await api.clean({ projectId, ids, token: plan.token }));
          message.success('清理完成');
          reload();
        } catch (e) {
          fail((e as Error).message);
        }
      }
    });
  return (
    <div className="revision-panel">
      <div className="space-grid">
        {Object.entries(plan.sizes).map(([k, n]) => (
          <div key={k}>
            {k}
            <b>{size(n)}</b>
          </div>
        ))}
      </div>
      <small>历史、草稿、替换和回收内容均在数据库内。清理后空间可由数据库复用，文件不会立即缩小。</small>
      <p>
        保护全部 {plan.pinned} 个固定版本、各章最近 5 个普通版本、草稿和备份文件。可选更早版本、超过 30
        天的回收项和替换批次，以及已全部撤销的批次。
      </p>
      <div className="review-scroll">
        {!plan.candidates.length && <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无可清理记录" />}
        {plan.candidates.map((c) => (
          <div key={c.id}>
            <Checkbox
              checked={ids.includes(c.id)}
              onChange={(e) => pick(e.target.checked ? [...ids, c.id] : ids.filter((id) => id !== c.id))}
            >
              <Tag>{c.kind}</Tag>
              {c.name} · {date(c.date)} · {size(c.bytes)}
            </Checkbox>
          </div>
        ))}
      </div>
      <Button danger disabled={!ids.length} onClick={remove}>
        预览清理 · {ids.length} 项 · {estimate}
      </Button>
    </div>
  );
}
