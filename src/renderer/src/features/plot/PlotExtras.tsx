import { useState } from 'react';
import { App, Radio, Button, Input, Select, Tree, Modal } from 'antd';
import type { DataNode } from 'antd/es/tree';
import { levels, stages, type EventNotes } from '@shared/types/plot';
import type { OutlineNode } from '@shared/types/domain';
import { PlotLinks } from './PlotLinks';
import { PlotDialog } from './PlotPage';
import { usePlot } from './context';

export function EventExtras({ id, title }: { id: string; title: string }) {
  const { plot, run, navigate } = usePlot();
  const clues = plot.edges.filter(
    (e) => e.from.kind === 'timeline' && e.from.id === id && e.to.kind === 'foreshadowing'
  );
  const labelsByRole: Record<string, string> = {
    plant: '埋设',
    hint: '暗示',
    develop: '推进',
    reveal: '阶段揭示',
    recover: '最终回收'
  };
  const notes = plot.events.find((e) => e.id === id);
  const [draft, set] = useState<EventNotes>();
  const labels = [
    ['place', '发生地点'],
    ['cause', '起因'],
    ['process', '经过'],
    ['outcome', '结果'],
    ['impact', '后续影响']
  ] as const;
  return (
    <>
      <div className="plot-event">
        <header>
          <strong>事件脉络 · {notes?.stage || '计划中'}</strong>
          <Button
            size="small"
            onClick={() =>
              set(notes ?? { id, stage: '计划中', cause: '', process: '', outcome: '', place: '', impact: '' })
            }
          >
            编辑脉络
          </Button>
        </header>
        {notes &&
          labels.map(
            ([key, label]) =>
              notes[key] && (
                <p key={key}>
                  <strong>{label}</strong>　{notes[key]}
                </p>
              )
          )}
      </div>
      {draft && (
        <PlotDialog draft={draft}
          title="事件脉络"
          dirty={JSON.stringify(draft) !== JSON.stringify(notes)}
          close={() => set(undefined)}
          submit={async () => {
            await run({ op: 'event', value: draft });
            set(undefined);
          }}
        >
          <Select
            value={draft.stage}
            options={stages.map((value) => ({ value, label: value }))}
            onChange={(stage) => set({ ...draft, stage })}
          />
          {labels.map(([key, label]) => (
            <label key={key}>
              {label}
              <Input.TextArea
                placeholder={label}
                autoSize={{ minRows: 1, maxRows: 4 }}
                value={draft[key]}
                onChange={(e) => set({ ...draft, [key]: e.target.value })}
              />
            </label>
          ))}
        </PlotDialog>
      )}
      <PlotLinks source={{ kind: 'timeline', id }} title={title} />
      {clues.map((edge) => {
        const occurrences = plot.occurrences.filter((o) => o.clue === edge.to.id);
        if (!occurrences.length) return null;
        return (
          <div key={edge.to.id} className="plot-pills">
            <strong>{plot.choices.find((c) => c.kind === 'foreshadowing' && c.id === edge.to.id)?.title}</strong>
            {plot.choices
              .filter((c) => c.kind === 'chapter')
              .map((chapter) => {
                const hit = occurrences.find((o) => o.chapter === chapter.id);
                return (
                  hit && (
                    <span key={hit.id}>
                      <button onClick={() => void navigate(chapter, plot.anchors[hit.id])}>
                        <small>{labelsByRole[hit.role]}</small>
                        {chapter.title}
                      </button>
                    </span>
                  )
                );
              })}
          </div>
        );
      })}
    </>
  );
}

export function OutlineExtras({ node }: { node: OutlineNode }) {
  const { plot, run, attempt } = usePlot();
  return (
    <>
      <div className="plot-level">
        层级
        <Select
          value={plot.levels[node.id] ?? levels[0]}
          options={levels.map((value) => ({ value, label: value }))}
          onChange={(level) => void attempt(() => run({ op: 'level', id: node.id, level }))}
        />
      </div>
      <PlotLinks source={{ kind: 'outline', id: node.id }} text={node.content} title={node.title} />
    </>
  );
}

export function OutlineOrder({ nodes, refresh }: { nodes: OutlineNode[]; refresh: () => Promise<unknown> }) {
  const { plot, flush, run, attempt } = usePlot();
  const { modal } = App.useApp();
  const [open, setOpen] = useState(false);
  const children = new Map<string, OutlineNode[]>();
  for (const n of nodes) {
    const group = n.parentId || '';
    if (!children.has(group)) children.set(group, []);
    children.get(group)!.push(n);
  }
  const build = (parent: string): DataNode[] =>
    (children.get(parent) ?? [])
      .sort((a, b) => a.sortOrder - b.sortOrder)
      .map((n) => ({
        key: n.id,
        title: (
          <span>
            <small>{plot.levels[n.id] || '通用节点'}　</small>
            {n.title}
          </span>
        ),
        children: build(n.id)
      }));
  const leaves = nodes.filter((n) => !children.has(n.id) && n.status !== 'discarded');
  return (
    <>
      <small>
        叶节点完成 {leaves.filter((n) => n.status === 'done').length} / {leaves.length}
      </small>
      <Button
        disabled={!nodes.length}
        onClick={() =>
          void attempt(async () => {
            await flush();
            setOpen(true);
          })
        }
      >
        整理层级
      </Button>
      {open && (
        <Modal open title="整理大纲层级" onCancel={() => setOpen(false)} footer={null} width={630}>
          <p>拖动节点后可选择同级排序或移入子层。每次移动确认后立即保存，正文目录和故事时间保持不变。</p>
          <div className="plot-tree">
            <Tree
              draggable
              blockNode
              defaultExpandAll
              treeData={build('')}
              onDrop={(info) => {
                const id = String(info.dragNode.key),
                  target = String(info.node.key);
                let side: 'inside' | 'before' | 'after' = !info.dropToGap
                  ? 'inside'
                  : info.dropPosition - Number(info.node.pos.split('-').at(-1)) < 0
                    ? 'before'
                    : 'after';
                const name = (key: string) => nodes.find((n) => n.id === key)?.title;
                modal.confirm({
                  title: '确认移动大纲？',
                  content: (
                    <div>
                      <p>
                        将《{name(id)}》及其子树移至《{name(target)}》
                      </p>
                      <Radio.Group
                        defaultValue={side}
                        onChange={(event) => {
                          side = event.target.value;
                        }}
                        options={[
                          { value: 'before', label: '之前' },
                          { value: 'after', label: '之后' },
                          { value: 'inside', label: '作为子节点' }
                        ]}
                      />
                    </div>
                  ),
                  okText: '确认移动',
                  cancelText: '取消',
                  onOk: () =>
                    attempt(async () => {
                      await run({ op: 'move', id, target, side });
                      await refresh();
                    })
                });
              }}
            />
          </div>
        </Modal>
      )}
    </>
  );
}

export function BindOccurrence({ id }: { id: string }) {
  const { run, capture, attempt, flush } = usePlot();
  const { message } = App.useApp();
  return (
    <Button
      size="small"
      type="link"
      onMouseDown={(e) => e.preventDefault()}
      onClick={() =>
        void attempt(async () => {
          const source = capture();
          if (!source?.quote) throw new Error('请将光标放在要标记的正文段落');
          await flush();
          await run({ op: 'anchor', occurrence: id, source });
          message.success('已记录伏笔所在的原文位置');
        })
      }
    >
      标记当前原文位置
    </Button>
  );
}
