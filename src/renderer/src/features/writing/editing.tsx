import { useState } from 'react';
import type { Editor } from '@tiptap/core';
import type { EditorView } from '@tiptap/pm/view';
import { TextSelection, type Transaction } from '@tiptap/pm/state';
import { closeHistory } from '@tiptap/pm/history';
import type { Node } from '@tiptap/pm/model';
import { Checkbox, Modal, App, Radio } from 'antd';
import type { EditorFormat } from './editorPreferences';
import { zeroActivity } from '../../../../shared/types/studio';
import { countWritingCharacters } from '../../../../shared/utils/tiptap';

const pairs: Record<string, [string, keyof EditorFormat]> = {
  '“': ['”', 'quotes'],
  '‘': ['’', 'quotes'],
  '「': ['」', 'quotes'],
  '『': ['』', 'quotes'],
  '（': ['）', 'brackets'],
  '(': [')', 'brackets'],
  '[': [']', 'brackets'],
  '【': ['】', 'brackets'],
  '〔': ['〕', 'brackets'],
  '《': ['》', 'books'],
  '〈': ['〉', 'books']
};
export function deletePair(view: EditorView, event: KeyboardEvent, format: EditorFormat) {
  const { selection, doc, tr } = view.state;
  if (
    !selection.empty ||
    view.composing ||
    event.isComposing ||
    event.altKey ||
    event.ctrlKey ||
    event.metaKey ||
    event.shiftKey
  )
    return false;
  const { $from, from } = selection;
  if (
    !$from.parent.isTextblock ||
    $from.parent.type.spec.code ||
    $from.parentOffset === 0 ||
    $from.parentOffset === $from.parent.content.size
  )
    return false;
  const pair = pairs[doc.textBetween(from - 1, from)];
  if (!pair || !format[pair[1]] || doc.textBetween(from, from + 1) !== pair[0]) return false;
  view.dispatch(
    closeHistory(tr)
      .delete(from - 1, from + 1)
      .scrollIntoView()
  );
  view.dispatch(closeHistory(view.state.tr));
  return true;
}

export function pairInput(view: EditorView, from: number, to: number, text: string, format: EditorFormat) {
  if (
    view.composing ||
    view.state.selection.$from.parent.type.spec.code ||
    !view.state.selection.$from.sameParent(view.state.selection.$to)
  )
    return false;
  const pair = pairs[text];
  const tr = view.state.tr;
  if (pair && format[pair[1]]) {
    closeHistory(tr).insertText(pair[0], to, to).insertText(text, from, from);
    tr.setSelection(TextSelection.create(tr.doc, from + 1, to + 1));
  } else if (
    from === to &&
    text.length > 1 &&
    Object.values(pairs).some(
      ([right, k]) => format[k] && text.endsWith(right) && view.state.doc.textBetween(from, from + 1) === right
    )
  ) {
    tr.insertText(text.slice(0, -1), from, from);
    tr.setSelection(TextSelection.create(tr.doc, from + text.length));
  } else if (
    from === to &&
    Object.values(pairs).some(([right, k]) => right === text && format[k]) &&
    view.state.doc.textBetween(from, from + 1) === text
  ) {
    tr.setSelection(TextSelection.create(tr.doc, from + 1));
  } else return false;
  view.dispatch(tr.scrollIntoView());
  view.dispatch(closeHistory(view.state.tr));
  return true;
}
export function measureEdit(tr: Transaction, last: number, now: number) {
  const a = { ...zeroActivity };
  for (let i = 0; i < tr.steps.length; i++) {
    const before = tr.docs[i]!,
      after = tr.docs[i + 1] ?? tr.doc;
    tr.steps[i]!.getMap().forEach((oldStart, oldEnd, start, end) => {
      const x = before.textBetween(oldStart, oldEnd),
        y = after.textBetween(start, end);
      if (x === y) return;
      a.removed += countWritingCharacters(x);
      a.added += countWritingCharacters(y);
    });
  }
  if (tr.getMeta('paste') || tr.getMeta('uiEvent') === 'paste') a.pasted = a.added;
  a.replaced = Number(tr.getMeta('replacements') ?? 0);
  if (last > 0 && now >= last && now - last <= 60000) a.ms = Math.round(now - last);
  return a;
}
type Change = { from: number; to: number; text: string; hint: string; type: string };
const punctuation: Record<string, string> = { ',': '，', '.': '。', '?': '？', '!': '！', ':': '：', ';': '；' };
export function cleanupChanges(doc: Node, from: number, to: number) {
  const changes: Change[] = [];
  let blanks = 0;
  doc.descendants((block, pos, parent) => {
    if (!block.isTextblock || block.type.spec.code) return;
    const start = pos + 1;
    if (!block.content.size && parent === doc && block.type.name === 'paragraph') {
      if (++blanks > 1 && from <= pos && to >= pos + block.nodeSize)
        changes.push({
          from: pos,
          to: pos + block.nodeSize,
          text: '',
          hint: '移除连续空段中的额外空行',
          type: '空行'
        });
      return false;
    }
    blanks = 0;
    const line = block.textBetween(0, block.content.size, '', '\n');
    for (const hit of line.matchAll(/^[ \t　]+|[ \t　]+$|[,!?:;.]/gu)) {
      const i = hit.index!,
        old = hit[0],
        left = start + i,
        right = left + old.length;
      if (left < from || right > to) continue;
      const next = punctuation[old] ?? '';
      if (next && !/[\p{Script=Han}”’）》】]/u.test(line[i - 1] ?? '')) continue;
      const excerpt = line.slice(Math.max(0, i - 12), i + old.length + 12);
      changes.push({
        from: left,
        to: right,
        text: next,
        type: next ? '中文标点' : '段首尾空白',
        hint: next ? excerpt + '　' + old + ' → ' + next : '去除 ' + old.length + ' 个空白　' + excerpt.trim()
      });
    }
    return false;
  });
  return changes;
}
export function Cleanup({ editor, close }: { editor: Editor; close: () => void }) {
  const { message } = App.useApp();
  const [{ doc, selection }] = useState(() => editor.state);
  const [range, scope] = useState(!selection.empty);
  const [types, select] = useState(['中文标点', '段首尾空白']);
  const [skipped, skip] = useState<number[]>([]);
  const changes = cleanupChanges(doc, range ? selection.from : 0, range ? selection.to : doc.content.size);
  const accepted = changes.filter((c) => types.includes(c.type) && !skipped.includes(c.from));
  const apply = () => {
    if (editor.state.doc !== doc) {
      message.warning('正文已变化，请重新预览');
      close();
      return;
    }
    const tr = closeHistory(editor.state.tr);
    for (const c of accepted.reverse()) {
      if (c.text) tr.replaceWith(c.from, c.to, doc.type.schema.text(c.text, doc.resolve(c.from).nodeAfter?.marks));
      else tr.delete(c.from, c.to);
    }
    editor.view.dispatch(tr);
    editor.view.dispatch(closeHistory(editor.state.tr));
    close();
    editor.commands.focus();
  };
  return (
    <Modal
      open
      title="整理正文"
      okText={'应用 ' + accepted.length + ' 项修改'}
      okButtonProps={{ disabled: !accepted.length }}
      onOk={apply}
      onCancel={close}
    >
      <div className="studio-row">
        <Radio.Group
          value={range}
          onChange={(e) => scope(e.target.value)}
          options={[
            { value: false, label: '本章' },
            { value: true, label: '选区', disabled: selection.empty }
          ]}
        />
      </div>
      <Checkbox.Group
        options={['中文标点', '段首尾空白', '空行']}
        value={types}
        onChange={(v) => select(v as string[])}
      />
      <p>只转换紧跟汉字或中文闭合符号的标点。连续空段至少保留一行，可逐项取消，应用后可一次撤销。</p>
      <div className="cleanup-list">
        {changes
          .filter((c) => types.includes(c.type))
          .map((c) => (
            <Checkbox
              key={c.from}
              checked={!skipped.includes(c.from)}
              onChange={(e) => skip(e.target.checked ? skipped.filter((i) => i !== c.from) : [...skipped, c.from])}
            >
              {c.hint}
            </Checkbox>
          ))}
        {!changes.some((c) => types.includes(c.type)) && <small>没有需要整理的内容</small>}
      </div>
    </Modal>
  );
}
