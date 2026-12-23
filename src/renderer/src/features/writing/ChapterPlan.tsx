import { saveAfterBody } from './saveQueue';
import { useRestoreDraft } from '../recovery/useFormJournal';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { App, Button, Input, InputNumber, Select, Tag, Dropdown, Popconfirm } from 'antd';
import { TextSelection } from '@tiptap/pm/state';

import { emptyPlan, phases, flags, type Mark, type Plan } from '@shared/types/studio';
import { captureIdea } from '../creation/ideaSource';
import { locateMark, rememberContext } from './annotations';
import { manuscriptState, showMatches } from './manuscript';
import { useSectionSave } from './useSectionSave';
import { useStudio } from './studio';
import { TaskEditor } from '../creation/Tasks';

type FlushBody = () => Promise<void>;
export function ChapterPlan({ chapterId, flushBody }: { chapterId: string; flushBody: FlushBody }) {
  const { ready, state, error, refresh } = useStudio();
  if (error) return <Button onClick={refresh}>重新读取计划</Button>;
  if (!ready) return <span>正在读取章节计划…</span>;
  return (
    <PlanForm flushBody={flushBody} key={chapterId} id={chapterId} initial={state.plans[chapterId] ?? emptyPlan} />
  );
}

function PlanForm({ id, initial, flushBody }: { id: string; initial: Plan; flushBody: FlushBody }) {
  const { editor, run, state, chapters, flushPlan } = useStudio();
  const { message } = App.useApp();
  const [plan, set] = useState(initial);

  const revision = useRef(initial.revision);
  const memo = plan.memo ?? '';
  const [task, setTask] = useState<string>();

  const save = useSectionSave(id, '本章计划', (latest) =>
    saveAfterBody(flushBody, latest, async () => {
      const result = await run({ op: 'plan', chapter: id, value: { ...plan, revision: revision.current } });
      revision.current = result.plans[id]!.revision;
    })
  );
  useLayoutEffect(() => {
    flushPlan.current = save.flush;
    return () => {
      if (flushPlan.current === save.flush) flushPlan.current = undefined;
    };
  }, [flushPlan, save.flush]);

  useEffect(() => {
    const ed = editor.current;
    if (!ed || ed.isDestroyed) return;
    if (manuscriptState(ed).annotations !== plan.marks) showMatches(ed, { annotations: plan.marks }, false);
    const track = () => {
      const mapped = manuscriptState(ed).annotations;
      if (!mapped || mapped === plan.marks) return;
      set((old) => ({ ...old, marks: mapped }));
      save.stage({ ...plan, marks: mapped });
    };
    ed.on('update', track);
    return () => {
      ed.off('update', track);
    };
  }, [editor, plan, save.stage]);
  const patch = (delta: Partial<Plan>) => {
    set((old) => ({ ...old, ...delta }));
    save.stage({ ...plan, ...delta });
  };
  useRestoreDraft<Plan>('本章计划', id, (v) => patch({ ...v, revision: revision.current }));
  const mark = (kind: Mark['kind'], old?: Mark) => {
    const ed = editor.current;
    if (!ed) return;
    const { source } = captureIdea(ed, id, chapters.find((c) => c.id === id)?.label ?? '');
    const { from, to, $from, $to } = ed.state.selection;
    if (to > from && to - from <= 300 && $from.sameParent($to)) {
      source.quote = ed.state.doc.textBetween(from, to, '', '\n');
      source.offset = 0;
    }
    if (!source.quote.trim()) {
      message.info('请先将光标放在有文字的段落里');
      return;
    }
    const entry = rememberContext(ed.state.doc, {
      kind,
      id: old?.id ?? crypto.randomUUID(),
      text: old?.text ?? memo.trim(),
      anchor: source,
      context: ed.state.selection.$from.parent.textContent
    });
    if (locateMark(ed.state.doc, entry) === undefined) {
      entry.detached = true;
      message.info('当前段落存在重复，已保留摘录。请在原文可以唯一识别后重新定位。');
    }
    patch({
      memo: old ? memo : '',
      marks: old ? plan.marks.map((m) => (m.id === old.id ? entry : m)) : [...plan.marks, entry]
    });
  };
  const jump = (m: Mark) => {
    const ed = editor.current;
    if (!ed) return;
    const at = locateMark(ed.state.doc, m);
    if (at == null) {
      message.warning('原段落已变更或有重复，请重新定位');
      return;
    }
    ed.view.dispatch(ed.state.tr.setSelection(TextSelection.create(ed.state.doc, at)).scrollIntoView());
    ed.view.focus();
  };
  return (
    <>
      <section className="context-section plan-fields">
        <div className="context-section-head">
          <strong>本章计划</strong>
          <small>{save.text}</small>
          <Button size="small" onClick={() => void save.run()}>
            {save.status === 'error' ? '重试' : '保存'}
          </Button>
        </div>
        <div className="plan-grid">
          <Select
            aria-label="章节状态"
            value={plan.phase}
            options={phases.map((value) => ({ value, label: value }))}
            onChange={(phase) => patch({ phase })}
          />
          <InputNumber
            aria-label="计划字数"
            min={0}
            max={999999999}
            precision={0}
            placeholder="计划字数"
            suffix="字"
            value={plan.target || null}
            onChange={(n) => patch({ target: n ?? 0 })}
          />
        </div>
        <Select
          placeholder="章节标记"
          mode="multiple"
          allowClear
          value={plan.flags}
          options={flags.map((value) => ({ value, label: value }))}
          onChange={(flags) => patch({ flags })}
        />
        {(
          [
            ['summary', '章节摘要'],
            ['goal', '本章目标'],
            ['scenes', '场景与细纲']
          ] as const
        ).map(([k, label]) => (
          <Input.TextArea
            key={k}
            aria-label={label}
            placeholder={label}
            value={plan[k]}
            autoSize={{ minRows: 2, maxRows: 7 }}
            onChange={(e) => patch({ [k]: e.target.value })}
          />
        ))}
      </section>
      <section className="context-section">
        <div className="context-section-head">
          <strong>任务</strong>
          <Button size="small" onClick={() => setTask('new')}>
            新建任务
          </Button>
        </div>
        {state.tasks
          .filter((t) => t.chapters.includes(id))
          .map((t) => (
            <button className="task-inline" key={t.id} onClick={() => setTask(t.id)}>
              <Tag>{t.state}</Tag>
              {t.title}
            </button>
          ))}
        {task && (
          <TaskEditor
            chapter={id}
            initial={state.tasks.find((t) => t.id === task)}
            close={() => setTask(undefined)}
          />
        )}
      </section>
      <section className="context-section">
        <div className="context-section-head">
          <strong>段落标记 · {plan.marks.length}</strong>
          <Dropdown
            trigger={['click']}
            menu={{
              items: (['书签', '批注', '待处理'] as const).map((k) => ({
                key: k,
                label: '添加' + k,
                onClick: () => mark(k)
              }))
            }}
          >
            <Button size="small">标记光标处</Button>
          </Dropdown>
        </div>
        <Input.TextArea
          placeholder="批注或待处理事项（可选）"
          value={memo}
          onChange={(e) => patch({ memo: e.target.value })}
          autoSize={{ minRows: 1, maxRows: 4 }}
        />
        {memo && <small>草稿随计划保存，选择“标记光标处”绑定段落。</small>}
        {plan.marks.map((m) => (
          <article key={m.id} className="chapter-mark">
            <strong>
              {m.kind}　{m.text || '段落标记'}
            </strong>
            <p>{m.originalQuote ?? m.anchor.quote}</p>
            {m.originalQuote && m.originalQuote !== m.anchor.quote && <small>现文 · {m.anchor.quote}</small>}
            {editor.current && locateMark(editor.current.state.doc, m) == null ? (
              <small>待重新定位</small>
            ) : (
              <Button type="link" size="small" onClick={() => jump(m)}>
                定位
              </Button>
            )}
            <Button type="link" size="small" onClick={() => mark(m.kind, m)}>
              改到光标处
            </Button>
            <Popconfirm
              title="移除这条标记？"
              onConfirm={() => patch({ marks: plan.marks.filter((x) => x.id !== m.id) })}
            >
              <Button size="small" type="text">
                移除
              </Button>
            </Popconfirm>
          </article>
        ))}
      </section>
    </>
  );
}
