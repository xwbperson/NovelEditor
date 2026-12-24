import { SearchReady } from '../writing/useSearchFocus';
import {useDialogDraft} from '../recovery/useFormJournal';
import { useContext, useLayoutEffect, useRef, useEffect, useState } from 'react';
import { App, Alert, Button, Checkbox, Empty, Input, Modal, Select, Tooltip } from 'antd';
import {
  ArrowRightOutlined,
  DeleteOutlined,
  EditOutlined,
  InboxOutlined,
  PlusOutlined,
  SearchOutlined
} from '@ant-design/icons';
import { adjacent, lineKinds, type Beat, type Line, type Plot } from '@shared/types/plot';
import { usePlot } from './context';
import { PlotLinks } from './PlotLinks';
import { SaveScope } from '../writing/useSectionSave';

const fresh: Line = {
  id: '',
  title: '',
  category: '主线',
  goal: '',
  opening: '',
  development: '',
  turn: '',
  climax: '',
  ending: '',
  archived: false,
  revision: 0
};
const prompts = {
  goal: '谁想要什么？有什么阻碍？',
  opening: '哪件事打破了原有的生活？',
  development: '第一次尝试带来了什么后果？',
  turn: '什么意外让人物改变计划？',
  climax: '人物必须做出什么选择？',
  ending: '留下了什么改变或悬念？'
};

const fields = [
  ['goal', '核心目标'],
  ['opening', '起点'],
  ['development', '发展'],
  ['turn', '转折'],
  ['climax', '高潮'],
  ['ending', '结局']
] as const;

function ordered(plot: Plot, lineId: string) {
  const byChapter = new Map(plot.beats.filter((b) => b.lineId === lineId).map((b) => [b.chapterId, b]));
  return plot.choices.flatMap((c) =>
    c.kind === 'chapter' && byChapter.has(c.id) ? [{ chapter: c, beat: byChapter.get(c.id)! }] : []
  );
}

export function PlotPage({ focus }: { focus?: string }) {
  const { plot, run, error, attempt, refresh } = usePlot();
  const { modal, message } = App.useApp();
  const [selected, select] = useState(focus);
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('');
  const [archive, setArchive] = useState(false);
  const [edit, setEdit] = useState<Line>();
  const [beat, setBeat] = useState<Beat>();
  useEffect(() => {
    const target = plot.lines.find((l) => l.id === focus);
    if (target) {
      select(target.id);
      setArchive(target.archived);
    }
  }, [focus, plot.lines.find((l) => l.id === focus)?.id]);
  const filtered = plot.lines.filter(
    (l) =>
      l.archived === archive &&
      (!category || category === l.category) &&
      [
        l.title,
        ...fields.map(([k]) => l[k]),
        ...plot.beats.filter((b) => b.lineId === l.id).map((b) => b.plan + ' ' + b.actual)
      ].some((text) => text.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()))
  );
  const current = filtered.find((l) => l.id === selected) ?? filtered[0];
  const modify = async (value: Line) => {
    const { created } = await run({ op: 'line', value });
    select(created?.id ?? value.id);
    setQuery('');
    setCategory('');
    setArchive(value.archived);
    setEdit(undefined);
  };
  const remove = (line: Line) => {
    const count = plot.edges.filter((e) => adjacent(e, { kind: 'line', id: line.id })).length;
    modal.confirm({
      title: '删除《' + line.title + '》？',
      content:
        '将移除 ' +
        ordered(plot, line.id).length +
        ' 条章节推进记录和 ' +
        count +
        ' 项关联。章节、事件和伏笔原件保留，可在书内回收站恢复。',
      okText: '移入回收站',
      cancelText: '取消',
      okButtonProps: { danger: true },
      onOk: async () => {
        try {
          await run({ op: 'remove', id: line.id, revision: line.revision });
          message.success('剧情线已移入书内回收站');
        } catch (e) {
          message.error((e as Error).message);
          throw e;
        }
      }
    });
  };
  return (
    <section className="workspace-module-pane plot-page">
      <header className="module-header">
        <div>
          <h2>剧情线</h2>
          <span>按阅读顺序安排每条线的推进，故事时间由事件单独记录。</span>
        </div>
        <Button type="primary" icon={<PlusOutlined />} onClick={() => setEdit(fresh)}>
          新建剧情线
        </Button>
      </header>
      {error && <Alert type="error" message={error} action={<Button onClick={refresh}>重试</Button>} />}
      <div className="plot-split">
        <aside className="plot-index">
          <Input
            placeholder="搜索剧情线、计划或进展"
            prefix={<SearchOutlined />}
            allowClear
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <div>
            <Select
              value={category}
              onChange={setCategory}
              options={[{ value: '', label: '全部类型' }, ...lineKinds.map((value) => ({ value, label: value }))]}
            />
            <Button
              type={archive ? 'primary' : 'text'}
              icon={<InboxOutlined />}
              onClick={() => setArchive(!archive)}
            >
              已归档
            </Button>
          </div>
          {filtered.map((line) => {
            const beats = ordered(plot, line.id);
            const done = beats.filter((b) => b.beat.done).length;
            return (
              <button
                className="plot-index-item"
                key={line.id}
                aria-pressed={current?.id === line.id}
                onClick={() => select(line.id)}
              >
                <span>
                  {line.category}
                  <small>
                    {done} / {beats.length} 章
                  </small>
                </span>
                <strong>{line.title}</strong>
                <span>{line.goal || '尚未填写核心目标'}</span>
                <progress max={beats.length || 1} value={done} />
              </button>
            );
          })}
        </aside>
        {current ? (
          <article className="plot-detail" data-result-id={current.id} key={current.id}>
            <SearchReady type="line" id={current.id} />
            <header>
              <div>
                <small>
                  {current.category}
                  {archive ? ' · 已归档' : ''}
                </small>
                <h2>{current.title}</h2>
              </div>
              <Button icon={<EditOutlined />} onClick={() => setEdit(current)}>
                编辑剧情线
              </Button>
              <Button onClick={() => void attempt(() => modify({ ...current, archived: !archive }))}>
                {archive ? '移回使用中' : '归档'}
              </Button>
              <Tooltip title="删除剧情线">
                <Button aria-label="删除剧情线" icon={<DeleteOutlined />} onClick={() => remove(current)} />
              </Tooltip>
            </header>
            <p className="plot-goal">{current.goal || '在编辑中填写这条剧情线的核心目标。'}</p>
            <details>
              <summary>起点、发展与结局</summary>
              {fields.slice(1).map(([field, label]) => (
                <div className="plot-stage" key={field}>
                  <strong>{label}</strong>
                  <span>{current[field] || '尚未规划'}</span>
                </div>
              ))}
            </details>
            <LineChapters line={current} edit={setBeat} />
            <PlotLinks source={{ kind: 'line', id: current.id }} title={current.title} />
            <LineReferences lineId={current.id} />
          </article>
        ) : (
          <div className="plot-blank">
            <Empty
              description={
                archive
                  ? '没有符合条件的归档剧情线'
                  : plot.lines.length
                    ? '没有匹配的剧情线'
                    : '从主角最想完成的一件事开始'
              }
            >
              {!archive && <Button onClick={() => setEdit(fresh)}>写下剧情线</Button>}
            </Empty>
          </div>
        )}
      </div>
      {edit && <LineDialog initial={edit} save={modify} close={() => setEdit(undefined)} />}
      {beat && <BeatDialog initial={beat} close={() => setBeat(undefined)} />}
    </section>
  );
}

function LineReferences({ lineId }: { lineId: string }) {
  const { plot, navigate } = usePlot();
  const links = plot.edges.filter((e) => e.from.kind === 'line' && e.from.id === lineId);
  const linked = (kind: string) => new Set(links.filter((e) => e.to.kind === kind).map((e) => e.to.id));
  const events = linked('timeline'),
    clues = linked('foreshadowing');
  const locations = plot.edges.filter(
    (e) => e.from.kind === 'chapter' && e.to.kind === 'timeline' && events.has(e.to.id)
  );
  const todo = plot.choices.filter(
    (c) => c.kind === 'timeline' && events.has(c.id) && !locations.some((e) => e.to.id === c.id)
  );
  const names: Record<string, string> = {
    plant: '埋设',
    hint: '暗示',
    develop: '推进',
    reveal: '阶段揭示',
    recover: '最终回收'
  };
  const chapters = plot.choices.filter((c) => c.kind === 'chapter');
  const pending = plot.choices.filter(
    (c) => c.kind === 'foreshadowing' && clues.has(c.id) && !['recovered', 'abandoned'].includes(c.detail ?? '')
  );
  return (
    <>
      {!!todo.length && (
        <div className="plot-unassigned">
          <strong>尚未安排章节的事件</strong>
          {todo.map((item) => (
            <Button key={item.id} type="link" onClick={() => void navigate(item)}>
              {item.title}
            </Button>
          ))}
        </div>
      )}
      {!!pending.length && (
        <div className="plot-unassigned">
          <strong>未回收伏笔 · {pending.length}</strong>
          {pending.map((item) => (
            <Button key={item.id} type="link" onClick={() => void navigate(item)}>
              {item.title}
            </Button>
          ))}
        </div>
      )}
      {(events.size > 0 || clues.size > 0) && (
        <section className="plot-unassigned">
          <strong>按章回查事件与线索</strong>
          {chapters.map((c) => {
            const relevant = locations.filter((e) => e.from.id === c.id);
            const occurrences = plot.occurrences.filter((o) => o.chapter === c.id && clues.has(o.clue));
            if (!relevant.length && !occurrences.length) return null;
            return (
              <div key={c.id} className="plot-pills">
                <Button type="link" onClick={() => void navigate(c)}>
                  {c.title}
                </Button>
                {relevant.map((e) => (
                  <span key={e.to.id}>
                    <button onClick={() => void navigate(e.to)}>
                      {plot.choices.find((row) => row.kind === 'timeline' && row.id === e.to.id)?.title}
                    </button>
                  </span>
                ))}
                {occurrences.map((o) => (
                  <span key={o.id}>
                    <button title="在正文中查看" onClick={() => void navigate(c, plot.anchors[o.id])}>
                      <small>{names[o.role]}</small>
                      {plot.choices.find((row) => row.kind === 'foreshadowing' && row.id === o.clue)?.title}
                    </button>
                  </span>
                ))}
              </div>
            );
          })}
        </section>
      )}
    </>
  );
}

const newBeat = (lineId: string, chapterId = ''): Beat => ({
  lineId,
  chapterId,
  plan: '',
  actual: '',
  done: false,
  revision: 0
});
function LineChapters({ line, edit }: { line: Line; edit: (beat: Beat) => void }) {
  const { plot, navigate } = usePlot();
  const rows = ordered(plot, line.id);
  const next = rows.find((r) => !r.beat.done);
  return (
    <section className="plot-chapters">
      <header>
        <h3>章节推进</h3>
        <small>
          已完成 {rows.filter((r) => r.beat.done).length} / {rows.length}
        </small>
        <Button size="small" icon={<PlusOutlined />} onClick={() => edit(newBeat(line.id))}>
          安排章节
        </Button>
      </header>
      {!rows.length && <p>将这条剧情线安排到已有章节，分别记录计划和实际进展。</p>}
      {rows.map(({ chapter, beat }) => (
        <div
          key={chapter.id}
          className={'plot-step ' + (beat.done ? 'done' : chapter.id === next?.chapter.id ? 'next' : '')}
        >
          <header>
            <strong>{chapter.title}</strong>
            <small>{beat.done ? '已完成' : chapter.id === next?.chapter.id ? '下一项' : '待推进'}</small>
            <Button type="link" size="small" onClick={() => edit(beat)}>
              记录进展
            </Button>
            <Button size="small" type="text" onClick={() => void navigate(chapter)}>
              写正文 <ArrowRightOutlined />
            </Button>
          </header>
          <p>
            <span>计划</span>
            {beat.plan || '未填写'}
          </p>
          {beat.actual && (
            <p>
              <span>进展</span>
              {beat.actual}
            </p>
          )}
        </div>
      ))}
    </section>
  );
}

function LineDialog({
  initial,
  save,
  close
}: {
  initial: Line;
  save: (value: Line) => Promise<void>;
  close: () => void;
}) {
  const [line, set] = useState(initial);
  return (
    <PlotDialog
      title={initial.id ? '编辑剧情线' : '新建剧情线'}
      draft={line} dirty={line !== initial}
      submit={() => save(line)}
      close={close}
    >
      <div className="plot-form-row">
        <Input
          data-line-title
          placeholder="剧情线名称"
          value={line.title}
          maxLength={120}
          onChange={(e) => set({ ...line, title: e.target.value })}
        />
        <Select
          value={line.category}
          options={lineKinds.map((value) => ({ value, label: value }))}
          onChange={(category) => set({ ...line, category })}
        />
      </div>
      {fields.map(([key, label]) => (
        <label key={key}>
          {label}
          <Input.TextArea
            placeholder={prompts[key]}
            autoSize={{ minRows: key === 'goal' ? 2 : 1, maxRows: 5 }}
            value={line[key]}
            onChange={(e) => set({ ...line, [key]: e.target.value })}
          />
        </label>
      ))}
    </PlotDialog>
  );
}

export function PlotDialog({draft,
  title,
  dirty,
  submit,
  close,
  children
}: {
  title: string;
 draft?:object;
  dirty: boolean;
  submit: () => Promise<void>;
  close: () => void;
  children: React.ReactNode;
}) {
  const { modal } = App.useApp();
  const { attempt } = usePlot();
  const [busy, setBusy] = useState(false);
  const scope = useContext(SaveScope);
  const pending = useRef<Promise<void>>();
  const formRef = useRef<HTMLDivElement>(null);
  const committed = useRef(false);
 const journal=useDialogDraft(title,dirty,draft);
  const save = async () => {
    if (committed.current) return;
    if (pending.current) return pending.current;
    setBusy(true);
    pending.current = submit()
      .then(() => {
        journal.clear();committed.current = true;
      })
      .finally(() => {
        pending.current = undefined;
        setBusy(false);
      });
    return pending.current;
  };
  const latest = useRef({ dirty, save });
  useLayoutEffect(() => {
    latest.current = { dirty, save };
  });
  useLayoutEffect(() => {
    const flush = async () => {
      if (latest.current.dirty) await latest.current.save();
    };
    scope?.add(flush);
    return () => {
      scope?.delete(flush);
    };
  }, [scope]);
  // Dialog drafts must flush on application exit. Explicit cancel never commits a draft.
  const cancel = () =>
    dirty
      ? modal.confirm({ title: '放弃本次修改？', okText: '放弃', cancelText: '继续编辑', onOk: ()=>{journal.clear();close()} })
      : close();
  return (
    <Modal
      open
      title={title}
      width={590}
      afterOpenChange={(open) => {
        const form = formRef.current;
        if (open && form && !form.contains(document.activeElement))
          form.querySelector<HTMLInputElement>('[data-line-title]')?.focus();
      }}
      okText="保存"
      okButtonProps={{ title: 'Ctrl + Enter 保存' }}
      cancelText="取消"
      maskClosable={false}
      confirmLoading={busy}
      onCancel={() => {
        if (!busy) cancel();
      }}
      onOk={() => void attempt(save)}
    >
      <div ref={formRef} className="plot-form" onKeyDown={(event) => {
        if (event.nativeEvent.isComposing || event.keyCode === 229 || busy) return;
        if (event.key === 'Enter' && (event.ctrlKey || event.metaKey) &&
            (event.target instanceof HTMLTextAreaElement || event.target instanceof HTMLInputElement) &&
            !event.target.closest('.ant-select')) {
          event.preventDefault();
          void attempt(save);
        }
      }}>{children}</div>
    </Modal>
  );
}

export function BeatDialog({ initial, close }: { initial: Beat; close: () => void }) {
  const { plot, run, attempt } = usePlot();
  const { modal } = App.useApp();
  const [beat, set] = useState(initial);
  const existing = !!initial.revision;
  const choices = plot.choices
    .filter((c) => c.kind === (initial.lineId ? 'chapter' : 'line'))
    .filter((c) => initial.lineId || !plot.lines.find((l) => l.id === c.id)?.archived)
    .map((c) => ({
      label: c.title,
      value: c.id,
      disabled: plot.beats.some((b) =>
        initial.lineId
          ? b.lineId === initial.lineId && b.chapterId === c.id
          : b.chapterId === initial.chapterId && b.lineId === c.id
      )
    }));
  const save = async (remove = false) => {
    if (!beat.lineId || !beat.chapterId) throw new Error('请选择剧情线和章节');
    await run({ op: 'beat', value: beat, remove });
    close();
  };
  return (
    <PlotDialog title="章节推进" draft={beat} dirty={initial !== beat} submit={() => save()} close={close}>
      {existing ? (
        <strong>
          {plot.lines.find((l) => l.id === initial.lineId)?.title} ·{' '}
          {plot.choices.find((c) => c.kind === 'chapter' && c.id === initial.chapterId)?.title}
        </strong>
      ) : (
        <Select
          showSearch
          optionFilterProp="label"
          placeholder={initial.lineId ? '选择章节' : '选择剧情线'}
          options={choices}
          value={(initial.lineId ? beat.chapterId : beat.lineId) || undefined}
          onChange={(id) => set({ ...beat, [initial.lineId ? 'chapterId' : 'lineId']: id })}
        />
      )}
      <label>
        本章计划
        <Input.TextArea
          rows={3}
          value={beat.plan}
          placeholder="本章计划"
          onChange={(e) => set({ ...beat, plan: e.target.value })}
        />
      </label>
      <label>
        实际进展
        <Input.TextArea
          rows={3}
          value={beat.actual}
          placeholder="实际进展"
          onChange={(e) => set({ ...beat, actual: e.target.value })}
        />
      </label>
      <Checkbox checked={beat.done} onChange={(e) => set({ ...beat, done: e.target.checked })}>
        本章推进已完成
      </Checkbox>
      {existing && (
        <Button
          type="link"
          danger
          onClick={() =>
            modal.confirm({
              title: '移除本条推进记录？',
              content: '保留章节正文和剧情线。',
              okText: '移除',
              cancelText: '取消',
              onOk: () => attempt(() => save(true))
            })
          }
        >
          解除章节关联
        </Button>
      )}
    </PlotDialog>
  );
}

export function ChapterPlot({ id }: { id: string }) {
  const { plot, navigate } = usePlot();
  const [editing, setEditing] = useState<Beat>();
  const lines = plot.lines.filter(
    (l) => !l.archived && plot.beats.some((b) => b.lineId === l.id && b.chapterId === id)
  );
  return (
    <section className="context-section chapter-plot">
      <div className="context-section-head">
        <strong>本章剧情 · {lines.length}</strong>
        <Button
          size="small"
          disabled={!plot.lines.some((l) => !l.archived)}
          onClick={() => setEditing(newBeat('', id))}
        >
          关联剧情线
        </Button>
      </div>
      {lines.map((line) => {
        const rows = ordered(plot, line.id);
        const index = rows.findIndex((r) => r.chapter.id === id);
        const beat = rows[index]!.beat;
        const previous = rows
          .slice(0, index)
          .reverse()
          .find((r) => r.beat.actual);
        const next = rows.slice(index + 1).find((r) => !r.beat.done);
        return (
          <details key={line.id} open>
            <summary>
              {line.title} · {beat.done ? '已完成' : '待推进'}
            </summary>
            <p>{beat.plan || '未填写计划'}</p>
            {beat.actual && <p>进展 · {beat.actual}</p>}
            {previous && <small>上次 · {previous.beat.actual}</small>}
            {next && (
              <small>
                下次 · {next.chapter.title}　{next.beat.plan}
              </small>
            )}
            <Button type="link" size="small" onClick={() => setEditing(beat)}>
              记录进展
            </Button>
            <Button type="link" size="small" onClick={() => void navigate({ kind: 'line', id: line.id })}>
              查看全线
            </Button>
          </details>
        );
      })}
      {!lines.length && (
        <small>{plot.lines.length ? '本章尚未安排剧情。' : '在左侧“剧情线”中新建主线或支线。'}</small>
      )}
      {editing && <BeatDialog initial={editing} close={() => setEditing(undefined)} />}
    </section>
  );
}
