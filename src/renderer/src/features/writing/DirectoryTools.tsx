import { useState } from 'react';
import { App, Button, Input, Modal, Select, Tag, Checkbox, Radio } from 'antd';
import { emptyPlan, flags, phases, type Phase, type MergePreview } from '@shared/types/studio';
import { useStudio } from './studio';
import { usePlot } from '../plot/context';
import { useWorkshopStore } from '../../stores/workshopStore';

export function DirectoryTools({
  close,
  reload,
  initial
}: {
  close: () => void;
  reload: (id: string) => Promise<void>;
  initial?: string;
}) {
  const { state, chapters, volumes, run } = useStudio();
  const { attempt } = usePlot();
  const { message, modal } = App.useApp();
  const projectId = useWorkshopStore((s) => s.activeProject!.id);
  const [filter, filterBy] = useState('');
  const [selected, select] = useState<string[]>(initial ? [initial] : []);
  const [phase, setPhase] = useState<Phase>();
  const [volume, setVolume] = useState<string>();
  const [index, setIndex] = useState<number>();
  const [busy, setBusy] = useState(false);
  const [merge, setMerge] = useState<{
    first: string;
    second: string;
    keep: string;
    title: string;
    preview: MergePreview;
  }>();
  const picked = chapters.filter((c) => selected.includes(c.id));
  const visible = chapters.filter((c) => {
    const p = state.plans[c.id] ?? emptyPlan;
    return !filter || p.phase === filter || p.flags.includes(filter);
  });
  const destinations = chapters.filter((c) => c.volumeId === volume && !selected.includes(c.id));
  const batch = () => {
    modal.confirm({
      title: '确认批量调整 ' + picked.length + ' 章？',
      content: (
        <div>
          {volume && (
            <p>
              按原阅读顺序移入第 {volumes.findIndex((v) => v.id === volume) + 1} 卷，从第{' '}
              {(index ?? destinations.length) + 1} 章开始自动重排编号。
            </p>
          )}
          {phase && <p>状态改为 {phase}</p>}
          <div className="batch-confirm">
            {picked.map((c) => (
              <p key={c.id}>
                {c.label} · {c.wordCount} 字
              </p>
            ))}
          </div>
        </div>
      ),
      okText: '确认调整',
      cancelText: '取消',
      onOk: async () => {
        try {
          setBusy(true);
          await run({ op: 'batch', ids: selected, volume, index, phase, order: chapters.map((c) => c.id) });
          await reload(initial ?? picked[0]!.id);
          close();
        } catch (e) {
          message.error((e as Error).message);
          throw e;
        } finally {
          setBusy(false);
        }
      }
    });
  };
  const preview = async (first: string, second: string, keep: string) => {
    const title = chapters.find((c) => c.id === keep)!.title;
    const result = await window.novelWorkshop.studio.merge({ projectId, first, second, keep, title });
    if (!result.ok) throw new Error(result.error.message);
    setMerge({ first, second, keep, title, preview: result.data });
  };
  const confirmMerge = async () => {
    if (!merge || busy || merge.preview.blocked) return;
    const { first, second, keep, title, preview } = merge;
    setBusy(true);
    try {
      const result = await window.novelWorkshop.studio.merge({
        projectId,
        first,
        second,
        keep,
        title,
        revision: preview.revision
      });
      if (!result.ok) throw new Error(result.error.message);
      await reload(keep);
      close();
      message.success('合并完成，两章原稿已保留在章节历史中');
    } finally {
      setBusy(false);
    }
  };
  const pos = chapters.findIndex((c) => c.id === selected[0]);
  return (
    <Modal
      open
      title={merge ? '合章预览' : '整理章节'}
      width={790}
      maskClosable={false}
      closable={!busy}
      keyboard={!busy}
      onCancel={() => (merge ? setMerge(undefined) : close())}
      footer={null}
    >
      {merge ? (
        <div className="merge-preview">
          <div className="merge-columns">
            {merge.preview.rows.map((r, i) => (
              <article key={i}>
                <strong>
                  {r.name} · {r.words} 字
                </strong>
                <p>
                  {i ? '开头' : '结尾'} · {r.excerpt || '空章'}
                </p>
                <p>备注 · {r.note || '无'}</p>
                <small>{r.links.join(' / ') || '无额外关联'}</small>
              </article>
            ))}
          </div>
          <p>
            按阅读顺序合并，共 {merge.preview.rows.reduce((n, r) => n + r.words, 0)} 字。保留所选章的
            ID，另一章从目录移除。两章备注、任务、引用、批注、历史和草稿归入保留章，状态改为修订中。恢复历史仅恢复正文，不能撤销目录合并。
          </p>
          {merge.preview.warnings.map((w) => (
            <p className="studio-warning" key={w}>
              {w}
            </p>
          ))}
          <Radio.Group
            value={merge.keep}
            onChange={(e) => void attempt(() => preview(merge.first, merge.second, e.target.value))}
            options={[
              { value: merge.first, label: '保留前章' },
              { value: merge.second, label: '保留后章' }
            ]}
          />
          <Input
            placeholder="合并后章名"
            value={merge.title}
            onChange={(e) => setMerge({ ...merge, title: e.target.value })}
          />
          <div className="studio-row">
            <Button disabled={busy} onClick={() => setMerge(undefined)}>
              返回
            </Button>
            <Button
              type="primary"
              loading={busy}
              disabled={merge.preview.blocked}
              onClick={() => void attempt(confirmMerge)}
            >
              确认合并
            </Button>
          </div>
        </div>
      ) : (
        <>
          <div className="studio-row">
            <Select
              aria-label="筛选状态或标记"
              value={filter}
              onChange={filterBy}
              options={[
                { value: '', label: '全部状态与标记' },
                ...[...phases, ...flags].map((value) => ({ value, label: value }))
              ]}
            />
            <Button
              onClick={() => {
                select(visible.map((c) => c.id));
                setIndex(undefined);
              }}
            >
              全选筛选结果
            </Button>
            <Button
              onClick={() => {
                select([]);
                setIndex(undefined);
              }}
            >
              清空
            </Button>
            <span>已选 {selected.length} 章</span>
          </div>
          <div className="directory-batch">
            {visible.map((c) => {
              const p = state.plans[c.id] ?? emptyPlan;
              return (
                <label key={c.id}>
                  <Checkbox
                    checked={selected.includes(c.id)}
                    onChange={(e) => {
                      select(e.target.checked ? [...selected, c.id] : selected.filter((id) => id !== c.id));
                      setIndex(undefined);
                    }}
                  />
                  <span>{c.label}</span>
                  {p.flags.map((f) => (
                    <Tag key={f}>{f}</Tag>
                  ))}
                  <Tag>{p.phase}</Tag>
                  <small>
                    {c.wordCount} / {p.target || '—'} 字
                  </small>
                </label>
              );
            })}
          </div>
          <div className="studio-row">
            <Select
              allowClear
              placeholder="更改状态"
              value={phase}
              onChange={setPhase}
              options={phases.map((value) => ({ value, label: value }))}
            />
            <Select
              allowClear
              placeholder="移动或重排"
              value={volume}
              onChange={(v) => {
                setVolume(v);
                setIndex(undefined);
              }}
              options={volumes.map((v, i) => ({ value: v.id, label: '第' + (i + 1) + '卷 ' + v.title }))}
            />
            <Select
              disabled={!volume}
              value={index ?? destinations.length}
              onChange={setIndex}
              options={[
                ...destinations.map((c, i) => ({
                  value: i,
                  label: '排在第' + (i + 1) + '章 · ' + c.title + ' 前'
                })),
                { value: destinations.length, label: '卷末' }
              ]}
            />
            <Button type="primary" disabled={!picked.length || (!phase && !volume)} loading={busy} onClick={batch}>
              预览调整
            </Button>
          </div>
          <p>调整编号时选择目标卷和插入位置，选中章节按原顺序连续排入，后续章节自动顺延。</p>
          <div className="studio-row">
            <small>选一章，与相邻章合并</small>
            {[-1, 1].map((d) => (
              <Button
                key={d}
                disabled={picked.length !== 1 || !chapters[pos + d]}
                onClick={() =>
                  void attempt(() =>
                    preview(
                      chapters[Math.min(pos, pos + d)]!.id,
                      chapters[Math.max(pos, pos + d)]!.id,
                      selected[0]!
                    )
                  )
                }
              >
                与{d < 0 ? '上' : '下'}一章合并
              </Button>
            ))}
          </div>
        </>
      )}
    </Modal>
  );
}
