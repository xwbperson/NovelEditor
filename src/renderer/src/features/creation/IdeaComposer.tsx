import { useDialogDraft } from '../recovery/useFormJournal';
import { useMemo, useContext, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { App, Button, Checkbox, Input, Modal, Select, type InputRef } from 'antd';
import { BulbOutlined, PushpinOutlined } from '@ant-design/icons';
import { ideaStates, type Idea, type IdeaSource, type IdeaState } from '@shared/types/creation';
import { SaveScope } from '../writing/useSectionSave';

export const stateOptions = Object.entries(ideaStates).map(([value, label]) => ({ value, label }));

export function useQuickIdea(open?: () => void) {
  useEffect(() => {
    if (!open) return;
    const key = (event: KeyboardEvent) => {
      if (
        event.isComposing ||
        event.repeat ||
        !(event.ctrlKey || event.metaKey) ||
        event.key.toLowerCase() !== 'j' ||
        document.querySelector('.ant-modal-wrap:not([style*="display: none"])')
      )
        return;
      event.preventDefault();
      open();
    };
    window.addEventListener('keydown', key, true);
    return () => window.removeEventListener('keydown', key, true);
  }, [open]);
}

type Props = {
  projectId: string | null;
  inline?: boolean;
  initial?: Idea;
  source?: IdeaSource;
  selected?: string;
  knownTags?: string[];
  onClose: (saved?: Idea) => void;
};

export function IdeaComposer({
  inline = false,
  projectId,
  initial,
  source,
  selected = '',
  knownTags = [],
  onClose
}: Props) {
  const { message, modal } = App.useApp();
  const [details, setDetails] = useState(!inline);
  const [title, setTitle] = useState(initial?.title ?? '');
  const [content, setContent] = useState(initial?.content ?? '');
  const [category, setCategory] = useState(initial?.category ?? '');
  const [tags, setTags] = useState(initial?.tags ?? []);
  const [state, setState] = useState<IdeaState>(initial?.state ?? 'inbox');
  const [attach, setAttach] = useState(!!source);
  const [busy, setBusy] = useState(false);
  const [id] = useState(() => initial?.id ?? crypto.randomUUID());
  const scope = useContext(SaveScope);
  const writing = useRef<Promise<void>>();
  const committed = useRef(false);
  const input = useRef<InputRef>(null);
  useLayoutEffect(() => {
    input.current?.focus();
  }, []);
  const dirty =
    category !== (initial?.category ?? '') ||
    title !== (initial?.title ?? '') ||
    content !== (initial?.content ?? '') ||
    state !== (initial?.state ?? 'inbox') ||
    tags.join('\n') !== (initial?.tags ?? []).join('\n');

  const snapshot = useMemo(
    () => ({
      id,
      title,
      content,
      category,
      tags,
      state,
      source: initial?.source ?? (attach ? source : undefined)
    }),
    [id, title, content, category, tags, state, initial, attach, source]
  );
  const draft = useDialogDraft('灵感', dirty, snapshot, projectId);
  const submit = async () => {
    if (committed.current) return;
    if (writing.current) return writing.current;
    if (!content.trim()) throw new Error('请先写下灵感内容');
    setBusy(true);
    const pending = window.novelWorkshop.creation
      .save({
        projectId,
        idea: {
          id,
          title,
          content,
          tags,
          state,
          category: category.trim(),
          related: initial?.related,
          revision: initial?.revision ?? 0,
          starred: initial?.starred ?? false,
          trashed: false,
          source: initial?.source ?? (attach ? source : undefined)
        }
      })
      .then((result) => {
        if (!result.ok) throw new Error(result.error.message);
        draft.clear();
        committed.current = true;
        message.success(initial?.revision ? '灵感已更新' : projectId ? '已记入本书灵感' : '已记入工作区收件箱');
        onClose(result.data);
      })
      .finally(() => {
        writing.current = undefined;
        setBusy(false);
      });
    writing.current = pending;
    return pending;
  };
  const save = () => void submit().catch((error) => message.error(error.message));
  // Keep a stable registration while a close request iterates the save scope.
  const latest = useRef({ dirty, submit });
  useLayoutEffect(() => {
    latest.current = { dirty, submit };
  });
  useLayoutEffect(() => {
    const flush = async () => {
      if (writing.current) return writing.current;
      if (latest.current.dirty) await latest.current.submit();
    };
    scope?.add(flush);
    return () => {
      scope?.delete(flush);
    };
  }, [scope]);

  const cancel = () => {
    if (!dirty) return onClose();
    modal.confirm({
      title: '放弃这次灵感编辑？',
      okText: '放弃修改',
      cancelText: '继续写',
      okButtonProps: { danger: true },
      onOk: () => {
        draft.clear();
        onClose();
      }
    });
  };

  const fields = (
    <div
      className="idea-fields"
      onKeyDown={(event) => {
        if (inline && event.key === 'Escape' && !event.nativeEvent.isComposing && !busy) {
          if (event.target instanceof HTMLElement && event.target.closest('.ant-select-open')) return;
          event.preventDefault();
          cancel();
          return;
        }
        if (
          !event.nativeEvent.isComposing &&
          (event.ctrlKey || event.metaKey) &&
          (event.key === 'Enter' || event.key.toLowerCase() === 's')
        ) {
          event.preventDefault();
          save();
        }
      }}
    >
      {details && (
        <Input
          value={title}
          disabled={busy}
          placeholder="标题（可留空）"
          maxLength={120}
          onChange={(e) => setTitle(e.target.value)}
        />
      )}
      <Input.TextArea
        autoFocus
        ref={input}
        value={content}
        disabled={busy}
        placeholder="先记下一句话，稍后再整理…"
        autoSize={{ minRows: inline ? 3 : 5, maxRows: inline ? 6 : 10 }}
        maxLength={50000}
        onChange={(e) => setContent(e.target.value)}
      />
      {details && (
        <>
          {' '}
          <Input
            maxLength={60}
            value={category}
            placeholder="分类（可选）"
            disabled={busy}
            onChange={(e) => setCategory(e.target.value)}
          />
          <div className="idea-meta-fields">
            <Select
              mode="tags"
              allowClear
              maxCount={20}
              disabled={busy}
              value={tags}
              onChange={setTags}
              options={knownTags.map((value) => ({ value, label: value }))}
              tokenSeparators={[',', '，', '、']}
              placeholder="标签，按回车添加"
            />
            <Select value={state} disabled={busy} options={stateOptions} onChange={setState} />
          </div>
        </>
      )}
      {source && (
        <div className="idea-quote">
          <Checkbox checked={attach} disabled={busy} onChange={(e) => setAttach(e.target.checked)}>
            关联 <PushpinOutlined /> {source.chapterTitle}
          </Checkbox>
          {attach && source.quote && <p>{source.quote}</p>}
          {selected.trim() && (
            <Button
              size="small"
              disabled={busy || content.length + selected.length + Number(!!content) > 50000}
              onClick={() => {
                setContent((text) => (text ? text + '\n' + selected : selected));
                input.current?.focus();
              }}
            >
              摘录选中文字
            </Button>
          )}
        </div>
      )}
      {!projectId && <small>存入工作区收件箱，之后可以复制到不同作品。</small>}
    </div>
  );
  const footer = (
    <div className="idea-submit">
      <small>Ctrl + Enter 保存</small>
      <Button disabled={busy} onClick={cancel}>
        取消
      </Button>
      <Button type="primary" loading={busy} onClick={save}>
        保存灵感
      </Button>
    </div>
  );
  if (inline)
    return (
      <aside className="idea-dock" aria-label="速记灵感">
        <header>
          <strong>
            <BulbOutlined /> 速记灵感
          </strong>
          <Button size="small" type="text" aria-expanded={details} onClick={() => setDetails(!details)}>
            {details ? '收起详情' : '标题与分类'}
          </Button>
        </header>
        {fields}
        {footer}
      </aside>
    );
  return (
    <Modal
      open
      width={570}
      className="idea-composer"
      maskClosable={false}
      closable={!busy}
      keyboard={!busy}
      onCancel={cancel}
      afterOpenChange={(open) => {
        if (open) input.current?.focus();
      }}
      title={
        <>
          <BulbOutlined /> {initial ? (initial.revision ? '编辑灵感' : '另存为新灵感') : '速记灵感'}
        </>
      }
      footer={footer}
    >
      {fields}
    </Modal>
  );
}
