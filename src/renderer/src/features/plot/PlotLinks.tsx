import { useState } from 'react';
import { App, Button, Dropdown, Input, Modal, Select, Tag } from 'antd';
import { LinkOutlined, DisconnectOutlined, PlusOutlined } from '@ant-design/icons';
import { adjacent, levels, plotKinds, same, type Edge, type Kind, type Ref } from '@shared/types/plot';
import { volumeDisplayTitle } from '@shared/utils/numbering';
import { useWorkshopStore } from '../../stores/workshopStore';
import { usePlot } from './context';

type NewKind = 'chapter' | 'timeline' | 'outline' | 'foreshadowing';
const targets: Record<Kind, Kind[]> = {
  line: ['timeline', 'foreshadowing', 'character', 'outline'],
  chapter: ['character'],
  timeline: ['line', 'timeline', 'character', 'foreshadowing', 'outline'],
  outline: ['line', 'timeline'],
  character: ['line', 'timeline', 'chapter'],
  foreshadowing: ['line', 'timeline', 'foreshadowing'],
  idea: ['outline', 'timeline', 'foreshadowing', 'chapter', 'line']
};

function directed(source: Ref, target: Ref): Edge {
  if (
    (target.kind === 'line' && source.kind !== 'idea') ||
    (source.kind === 'foreshadowing' && target.kind === 'timeline') ||
    (source.kind === 'character' && target.kind === 'timeline') ||
    (source.kind === 'timeline' && target.kind === 'outline') ||
    (source.kind === 'chapter' && target.kind === 'character')
  )
    return { from: target, to: source };
  return { from: source, to: target };
}

export function PlotLinks({
  source,
  text = '',
  title = '',
  compact = false
}: {
  source: Ref;
  text?: string;
  title?: string;
  compact?: boolean;
}) {
  const { plot, run, attempt, flush, navigate } = usePlot();
  const { message, modal } = App.useApp();
  const [linking, setLinking] = useState(false);
  const [kind, setKind] = useState<Kind>(targets[source.kind][0]!);
  const [target, setTarget] = useState<string>();
  const [creating, setCreating] = useState<NewKind>();
  const [busy, setBusy] = useState(false);
  const related = plot.edges.flatMap((edge) => {
    const other = adjacent(edge, source);
    // Chapter membership is edited by the existing chapter pickers, not by this panel.
    if (!other || edge.from.kind === 'chapter') return [];
    const item = plot.choices.find((c) => same(c, other));
    const label =
      edge.label ||
      (other.kind === 'timeline' && source.kind === 'timeline'
        ? same(edge.from, source)
          ? '前置事件'
          : '后续事件'
        : other.kind === 'chapter' && source.kind === 'idea'
          ? '采用章节'
          : plotKinds[other.kind]);
    const editable = !(edge.from.kind === 'character' && edge.to.kind === 'foreshadowing');
    return [{ edge, other, item, label, editable }];
  });
  const newKinds: NewKind[] =
    source.kind === 'idea'
      ? ['outline', 'timeline', 'foreshadowing']
      : source.kind === 'outline'
        ? ['chapter', 'timeline']
        : [];
  const link = async () => {
    if (!target || busy) return;
    setBusy(true);
    try {
      await run({ op: 'link', edge: directed(source, { kind, id: target }) });
      setLinking(false);
      message.success('关联已保存');
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className={'plot-links' + (compact ? ' compact' : '')}>
      <div className="plot-link-head">
        <strong>
          {source.kind === 'idea' ? '采用记录' : source.kind === 'chapter' ? '灵感与提及' : '剧情关联'}
        </strong>
        <Button
          size="small"
          icon={<LinkOutlined />}
          onClick={() =>
            void attempt(async () => {
              await flush();
              await run({ op: 'read' });
              setTarget(undefined);
              setLinking(true);
            })
          }
        >
          关联已有
        </Button>
        {!!newKinds.length && (
          <Dropdown
            trigger={['click']}
            menu={{
              items: newKinds.map((k) => ({
                key: k,
                label: '新建' + plotKinds[k],
                onClick: () =>
                  void attempt(async () => {
                    await flush();
                    await run({ op: 'read' });
                    setCreating(k);
                  })
              }))
            }}
          >
            <Button size="small" icon={<PlusOutlined />}>
              {source.kind === 'idea' ? '转为' : '根据大纲新建'}
            </Button>
          </Dropdown>
        )}
      </div>
      {!!related.length && (
        <div className="plot-pills">
          {related.map(({ edge, item, other, label, editable }) => (
            <span key={label + other.kind + other.id}>
              <button disabled={!item} onClick={() => void navigate(other, edge.anchor)}>
                <small>{label}</small>
                {item?.title || (edge.snapshot ?? '来源') + '（已移除）'}
              </button>
              {editable && (
                <button
                  title="解除关联"
                  onClick={() =>
                    modal.confirm({
                      title: '解除这条关联？',
                      content: '只移除关联，保留两端内容。',
                      okText: '解除关联',
                      cancelText: '取消',
                      onOk: async () => {
                        try {
                          await run({ op: 'unlink', edge });
                        } catch (e) {
                          message.error((e as Error).message);
                          throw e;
                        }
                      }
                    })
                  }
                >
                  <DisconnectOutlined />
                </button>
              )}
            </span>
          ))}
        </div>
      )}
      <Modal
        maskClosable={false}
        open={linking}
        title={'关联已有内容 · ' + (title || plotKinds[source.kind])}
        onCancel={() => setLinking(false)}
        onOk={() => void attempt(link)}
        okButtonProps={{ disabled: !target }}
        confirmLoading={busy}
        okText="保存关联"
        cancelText="取消"
      >
        <div className="plot-form">
          <Select
            value={kind}
            options={targets[source.kind].map((k) => ({
              value: k,
              label:
                source.kind === 'timeline' && k === 'timeline'
                  ? '前置事件'
                  : source.kind === 'chapter' || (source.kind === 'character' && k === 'chapter')
                    ? '仅提及 · ' + plotKinds[k]
                    : plotKinds[k]
            }))}
            onChange={(k) => {
              setKind(k);
              setTarget(undefined);
            }}
          />
          <Select
            showSearch
            optionFilterProp="label"
            placeholder="选择要关联的内容"
            value={target}
            onChange={setTarget}
            options={plot.choices
              .filter((c) => c.kind === kind && !same(c, source))
              .map((c) => ({
                value: c.id,
                label: c.title + ' · ' + c.id.slice(0, 6),
                disabled: related.some((link) => same(link.other, c) && link.label !== '出场')
              }))}
          />
          <small>已有的关联会显示在详情中。解除关联可保留两端原件。</small>
        </div>
      </Modal>
      {creating && (
        <CreateLinked
          source={source}
          kind={creating}
          title={title}
          text={text}
          close={() => setCreating(undefined)}
        />
      )}
    </div>
  );
}

function CreateLinked({
  source,
  kind,
  title,
  text,
  close
}: {
  source: Ref;
  kind: NewKind;
  title: string;
  text: string;
  close: () => void;
}) {
  const { plot, run, navigate, attempt } = usePlot();
  const { message } = App.useApp();
  const volumes = useWorkshopStore((s) => s.volumes);
  const [name, setName] = useState((title || text.split('\n')[0] || '').slice(0, 120));
  const [content, setContent] = useState(text);
  const [volume, setVolume] = useState(volumes[0]?.id);
  const [level, setLevel] = useState('章节细纲');
  const [parent, setParent] = useState<string>();
  const [busy, setBusy] = useState(false);
  const limit = kind === 'timeline' ? 3000 : 4000;
  const create = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const { created } = await run({
        op: 'create',
        from: source,
        kind,
        title: name,
        content,
        volume,
        level,
        parent
      });
      close();
      message.success('已新建并保留来源关联');
      if (created) await navigate(created);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal
      open
      title={'从' + plotKinds[source.kind] + '新建' + plotKinds[kind]}
      maskClosable={false}
      okText="确认创建并打开"
      cancelText="取消"
      onCancel={close}
      confirmLoading={busy}
      okButtonProps={{ disabled: !name.trim() || content.length > limit || (kind === 'chapter' && !volume) }}
      onOk={() => void attempt(create)}
    >
      <div className="plot-form">
        <Input placeholder="名称" maxLength={120} value={name} onChange={(e) => setName(e.target.value)} />
        {kind === 'chapter' && (
          <Select
            value={volume}
            onChange={setVolume}
            options={volumes.map((v, i) => ({ value: v.id, label: volumeDisplayTitle(i + 1, v.title) }))}
          />
        )}
        {kind === 'outline' && (
          <>
            <Select value={level} onChange={setLevel} options={levels.map((value) => ({ value, label: value }))} />
            <Select
              allowClear
              placeholder="父节点（留空为顶层）"
              value={parent}
              onChange={setParent}
              options={plot.choices
                .filter((c) => c.kind === 'outline')
                .map((c) => ({ value: c.id, label: c.title }))}
            />
          </>
        )}
        <span>{kind === 'chapter' ? '写入本章备注，正文保持空白' : '带入说明，可在创建前修改'}</span>
        <Input.TextArea value={content} rows={6} onChange={(e) => setContent(e.target.value)} />
        <div>
          <Tag color={content.length > limit ? 'red' : 'default'}>
            {content.length} / {limit}
          </Tag>
          {content.length > limit ? '内容较长，请摘取需要的部分。' : '原件保留，可在两端回查。'}
        </div>
      </div>
    </Modal>
  );
}
