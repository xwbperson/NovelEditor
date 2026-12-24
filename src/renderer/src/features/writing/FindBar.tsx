import { useEditorState } from '@tiptap/react';
import { useLayoutEffect, useRef } from 'react';
import type { Editor } from '@tiptap/core';
import { App, Button, Input, type InputRef } from 'antd';
import { ArrowDownOutlined, ArrowUpOutlined, CloseOutlined, RightOutlined } from '@ant-design/icons';
import type { FindValues } from '../../components/TextReplaceModal';
import { manuscriptState, replaceMatches, showMatches } from './manuscript';

export type FindSession = FindValues & { expanded: boolean; request: number; occurrence?: number };

export function FindBar({
  editor,
  value,
  change,
  close,
  onBook
}: {
  editor: Editor;
  value: FindSession;
  change: (value: FindSession) => void;
  close: () => void;
  onBook: (value: FindValues) => void;
}) {
  const { message } = App.useApp();
  const input = useRef<InputRef>(null);
  const { query, replacement, caseSensitive, expanded, request } = value;
  const { index, total } = useEditorState({
    editor,
    selector: ({ editor: ed }) => {
      const state = manuscriptState(ed);
      return { index: state.index, total: state.matches.length };
    }
  });
  useLayoutEffect(() => {
    input.current?.focus({ cursor: 'all' });
  }, [request]);
  useLayoutEffect(() => {
    showMatches(editor, { query: query.trim(), caseSensitive, index: value.occurrence ?? 0 });
  }, [editor, query, caseSensitive, request]);

  const move = (step: number) => showMatches(editor, { index: index + step });
  const replace = (all: boolean) => {
    const count = replaceMatches(editor, replacement, all);
    if (all) message.success('已替换 ' + count + ' 处，可按 Ctrl + Z 撤销');
  };

  return (
    <div className="draft-find" role="search">
      <div>
        <Button
          type="text"
          aria-label="展开替换"
          aria-expanded={expanded}
          icon={<RightOutlined rotate={expanded ? 90 : 0} />}
          onClick={() => change({ ...value, expanded: !expanded })}
        />
        <Input
          ref={input}
          value={query}
          placeholder="在本章查找"
          allowClear
          onChange={(event) => change({ ...value, query: event.target.value, occurrence: 0 })}
          onPressEnter={(event) => {
            if (!event.nativeEvent.isComposing) move(event.shiftKey ? -1 : 1);
          }}
        />
        <Button
          type={caseSensitive ? 'primary' : 'text'}
          title="区分大小写"
          aria-pressed={caseSensitive}
          onClick={() => change({ ...value, caseSensitive: !caseSensitive, occurrence: 0 })}
        >
          Aa
        </Button>
        <output aria-live="polite">{total ? index + 1 + ' / ' + total : query.trim() ? '无匹配' : '—'}</output>
        <Button
          type="text"
          title="上一处 Shift + Enter"
          icon={<ArrowUpOutlined />}
          disabled={!total}
          onClick={() => move(-1)}
        />
        <Button
          type="text"
          title="下一处 Enter"
          icon={<ArrowDownOutlined />}
          disabled={!total}
          onClick={() => move(1)}
        />
        <Button type="text" title="全书查找与替换" onClick={() => onBook(value)}>
          全书
        </Button>
        <Button type="text" title="关闭查找 Esc" icon={<CloseOutlined />} onClick={close} />
      </div>
      {expanded && (
        <div>
          <Input
            value={replacement}
            allowClear
            placeholder="替换为，留空则删除"
            onChange={(event) => change({ ...value, replacement: event.target.value })}
            onPressEnter={(event) => {
              if (!event.nativeEvent.isComposing && total) replace(false);
            }}
          />
          <Button disabled={!total} onClick={() => replace(false)}>
            替换当前
          </Button>
          <Button type="primary" disabled={!total} onClick={() => replace(true)}>
            本章全换
          </Button>
        </div>
      )}
    </div>
  );
}
