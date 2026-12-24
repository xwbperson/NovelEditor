import { SearchReady } from '../writing/useSearchFocus';
import { useState } from 'react';
import { Button, Empty, Input, Select, Tag } from 'antd';
import { PlusOutlined } from '@ant-design/icons';
import { taskStates, type Task } from '@shared/types/studio';
import { usePlot } from '../plot/context';
import { PlotDialog } from '../plot/PlotPage';
import { useStudio } from '../writing/studio';
import type { Choice } from '@shared/types/plot';

const groups = [
  ['chapters', 'chapter', '章节'],
  ['characters', 'character', '人物'],
  ['lines', 'line', '剧情线'],
  ['clues', 'foreshadowing', '伏笔'],
  ['ideas', 'idea', '灵感']
] as const;
const statuses = taskStates.map((value) => ({ value, label: value }));
const fresh = (chapter?: string, idea?: string): Task => ({
  id: '',
  title: '',
  notes: '',
  state: '待处理',
  chapters: chapter ? [chapter] : [],
  characters: [],
  lines: [],
  clues: [],
  ideas: idea ? [idea] : [],
  updatedAt: '',
  revision: 0
});
export function TaskEditor({
  initial,
  close,
  chapter,
  idea
}: {
  initial?: Task;
  close: () => void;
  chapter?: string;
  idea?: { id: string; title: string; content: string };
}) {
  const { run } = useStudio();
  const { plot } = usePlot();
  const [task, set] = useState(
    () =>
      initial ?? {
        ...fresh(chapter, idea?.id),
        title: idea ? (idea.title || idea.content).slice(0, 120) : '',
        notes: idea?.content ?? ''
      }
  );
  return (
    <PlotDialog draft={task}
      title={initial ? '编辑任务' : '新建任务'}
      dirty={initial ? task !== initial : !!task.title || !!task.notes}
      close={close}
      submit={async () => {
        await run({ op: 'task', value: task });
        close();
      }}
    >
      <Input
        placeholder="任务名称"
        maxLength={200}
        value={task.title}
        onChange={(e) => set({ ...task, title: e.target.value })}
      />
      <Select value={task.state} options={statuses} onChange={(state) => set({ ...task, state })} />
      <Input.TextArea
        rows={3}
        placeholder="处理依据、修改要求或完成记录"
        value={task.notes}
        onChange={(e) => set({ ...task, notes: e.target.value })}
      />
      {groups.map(([key, kind, label]) => (
        <Select
          key={key}
          mode="multiple"
          allowClear
          showSearch
          optionFilterProp="label"
          placeholder={'关联' + label}
          value={task[key]}
          onChange={(ids) => set({ ...task, [key]: ids })}
          options={plot.choices.filter((c) => c.kind === kind).map((c) => ({ value: c.id, label: c.title }))}
        />
      ))}
    </PlotDialog>
  );
}

export function Tasks({ focus }: { focus?: string }) {
  const { state, error, refresh } = useStudio();
  const { plot, navigate } = usePlot();
  const [edit, setEdit] = useState<Task>();
  const [filter, change] = useState('');
  const [query, search] = useState('');
  const rows = state.tasks
    .filter(
      (t) =>
        (!filter || t.state === filter) &&
        [t.title, t.notes].some((text) => text.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()))
    )
    .sort((a, b) => Number(b.id === focus) - Number(a.id === focus));
  return (
    <section className="task-board">
      <div className="studio-row">
        <Input
          allowClear
          placeholder="搜索任务和处理记录"
          value={query}
          onChange={(e) => search(e.target.value)}
        />
        <Select value={filter} onChange={change} options={[{ value: '', label: '全部状态' }, ...statuses]} />
        <Button type="primary" icon={<PlusOutlined />} onClick={() => setEdit(fresh())}>
          新建任务
        </Button>
      </div>
      {error ? (
        <Button onClick={refresh}>重新载入任务</Button>
      ) : !rows.length ? (
        <Empty description="暂无符合条件的任务" />
      ) : (
        rows.map((t) => (
          <article data-result-id={t.id} className={t.id === focus ? 'focused' : ''} key={t.id}>
            <SearchReady type="task" id={t.id} />
            <header>
              <Tag color={t.state === '完成' ? 'green' : t.state === '进行中' ? 'blue' : undefined}>{t.state}</Tag>
              <strong>{t.title}</strong>
              <Button onClick={() => setEdit(t)}>编辑任务</Button>
            </header>
            <p>{t.notes}</p>
            <div className="plot-pills">
              {groups.flatMap(([key, kind, label]) =>
                t[key].map((id) => {
                  const c = plot.choices.find((row: Choice) => row.id === id && row.kind === kind);
                  return (
                    <span key={kind + id}>
                      <button disabled={!c} onClick={() => c && void navigate(c)}>
                        <small>{label}</small>
                        {c?.title ?? '已移除'}
                      </button>
                    </span>
                  );
                })
              )}
            </div>
          </article>
        ))
      )}
      {edit && <TaskEditor initial={edit.id ? edit : undefined} close={() => setEdit(undefined)} />}
    </section>
  );
}
