import { useLayoutEffect, useState } from 'react';
import { themes } from '../../theme/catalog';
import { Button, Select, Popover, Segmented, Slider, Switch } from 'antd';
import { FontSizeOutlined } from '@ant-design/icons';
import type { Editor } from '@tiptap/core';
import { Selection, TextSelection } from '@tiptap/pm/state';
import { showMatches } from './manuscript';

const formatKey = 'novel-workshop-editor-format';
const cursorKey = 'novel-workshop-cursors';
const fonts = {
  黑体: '"Microsoft YaHei", "PingFang SC", sans-serif',
  宋体: '"Source Han Serif SC", "STZhongsong", SimSun, serif',
  楷体: 'KaiTi, STKaiti, "Kaiti SC", serif'
};
export type EditorFormat = {
  font: keyof typeof fonts;
  size: number;
  leading: number;
  gap: number;
  width: number;
  paper: string;
  typewriter: boolean;
  lineHeightPercent: number;
  paragraphHighlight: boolean;
  quotes: boolean;
  brackets: boolean;
  books: boolean;
  firstLineIndent: boolean;
  spaces: boolean;
  plain: boolean;
};
const presets = {
  舒展: { font: '黑体', size: 17, leading: 1.95, gap: 0.8, width: 780 },
  书页: { font: '宋体', size: 20, leading: 1.9, gap: 0.5, width: 700 },
  紧凑: { font: '黑体', size: 16, leading: 1.65, gap: 0.3, width: 900 }
} as const;
const ranges = [
  ['size', '字号', 14, 30, 1, 'px'],
  ['leading', '行高', 1.3, 2.6, 0.05, ''],
  ['gap', '段距', 0, 2, 0.05, 'em'],
  ['lineHeightPercent', '行位', 25, 75, 5, '%'],
  ['width', '栏宽', 480, 1100, 20, 'px']
] as const;

export function readFormat(): EditorFormat {
  const format: EditorFormat = {
    ...presets.舒展,
    paper: '',
    typewriter: false,
    lineHeightPercent: 50,
    paragraphHighlight: true,
    quotes: false,
    brackets: false,
    books: false,
    firstLineIndent: false,
    spaces: false,
    plain: false
  };
  try {
    const raw = JSON.parse(localStorage.getItem(formatKey) ?? '{}');
    if (Object.hasOwn(fonts, raw.font)) format.font = raw.font;
    for (const [key, , min, max] of ranges) {
      if (Number.isFinite(raw[key])) format[key] = Math.max(min, Math.min(max, raw[key]));
    }
    format.paragraphHighlight = raw.paragraphHighlight !== false;
    if (themes.some((t) => t.id === raw.paper)) format.paper = raw.paper;
    for (const key of ['typewriter', 'quotes', 'brackets', 'books', 'firstLineIndent', 'spaces', 'plain'] as const)
      format[key] = raw[key] === true;
  } catch {
    /* Ignore damaged preferences without affecting the manuscript. */
  }
  return format;
}

export function useFormat(editor: Editor | null) {
  const [format, set] = useState(readFormat);
  const change = (patch: Partial<EditorFormat>) => {
    const value = { ...format, ...patch };
    // Anchor the current line while changing typography, without interrupting a scroll back.
    if (editor && !editor.isDestroyed) {
      const view = editor.view;
      const head = view.state.selection.head;
      const bounds = view.dom.getBoundingClientRect();
      const top = view.coordsAtPos(head).top;
      const scroll = view.dom.scrollTop;
      if (top >= bounds.top && top < bounds.bottom)
        requestAnimationFrame(() => {
          if (!view.isDestroyed && head === view.state.selection.head && view.dom.scrollTop === scroll)
            view.dom.scrollTop += view.coordsAtPos(head).top - top;
        });
    }
    set(value);
    window.novelWorkshop.app.savePreference(formatKey, JSON.stringify(value));
  };
  useLayoutEffect(() => {
    if (editor) showMatches(editor, { spaces: format.spaces }, false);
  }, [editor, format.spaces]);
  const paper = themes.find((t) => t.id === format.paper);
  const style = {
    '--paper-fill': paper?.components.editor.background,
    '--paper-ink': paper?.components.editor.text,
    '--paper-hit': paper?.components.editor.hit,
    '--paper-annotation': paper?.components.editor.annotation,
    '--paper-active-text': paper?.components.editor.activeText,
    '--paper-accent': paper?.components.editor.selection,
    '--line-position': format.lineHeightPercent + 'cqh',
    '--draft-font': fonts[format.font],
    '--draft-size': format.size + 'px',
    '--draft-leading': format.leading,
    '--draft-gap': format.gap + 'em',
    '--draft-width': format.width + 'px',
    '--draft-indent': format.firstLineIndent ? '2em' : '0'
  } as React.CSSProperties;
  return { format, change, style };
}

export function FormatPanel({
  format,
  change
}: {
  format: EditorFormat;
  change: (patch: Partial<EditorFormat>) => void;
}) {
  return (
    <Popover
      trigger="click"
      placement="bottomRight"
      content={
        <div className="draft-format">
          <strong>正文排版</strong>
          <div className="draft-presets">
            {Object.entries(presets).map(([name, preset]) => (
              <Button key={name} style={{ fontFamily: fonts[preset.font] }} onClick={() => change(preset)}>
                {name}
              </Button>
            ))}
          </div>
          <Segmented
            block
            options={Object.keys(fonts)}
            value={format.font}
            onChange={(font) => change({ font: font as EditorFormat['font'] })}
          />
          {ranges
            .filter(([key]) => key !== 'lineHeightPercent' || format.typewriter)
            .map(([key, label, min, max, step, unit]) => (
              <label key={key}>
                {label}
                <Slider
                  ariaLabelForHandle={key === 'lineHeightPercent' ? '打字机光标高度' : label}
                  min={min}
                  max={max}
                  step={step}
                  value={format[key]}
                  onChange={(number) => change({ [key]: number })}
                />
                <output>
                  {format[key]}
                  {unit}
                </output>
              </label>
            ))}
          <Select
            aria-label="正文纸色"
            value={format.paper}
            onChange={(paper) => change({ paper })}
            options={[
              { value: '', label: '纸色跟随界面' },
              ...themes.map((t) => ({ value: t.id, label: '纸色 · ' + t.name }))
            ]}
          />
          <div className="draft-options">
            {(
              [
                ['firstLineIndent', '首行缩进两字'],
                ['spaces', '标出空格与空段'],
                ['plain', '默认粘贴为纯文本'],
                ['paragraphHighlight', '突出当前段落'],
                ['typewriter', '打字机模式'],
                ['quotes', '自动补全中文引号'],
                ['brackets', '自动补全括号'],
                ['books', '自动补全书名号']
              ] as const
            ).map(([key, title]) => (
              <label key={key}>
                {title}
                <Switch
                  aria-label={title}
                  size="small"
                  checked={format[key]}
                  onChange={(value) => change({ [key]: value })}
                />
              </label>
            ))}
          </div>
          <small>排版仅影响显示。按 Ctrl + Shift + V 可单次粘贴纯文本。</small>
        </div>
      }
    >
      <Button type="text" icon={<FontSizeOutlined />} aria-label="正文排版">
        排版
      </Button>
    </Popover>
  );
}

type Cursor = [book: string, chapter: string, head: number, top: number, anchor?: number];
function positions(): Cursor[] {
  try {
    const data = JSON.parse(localStorage.getItem(cursorKey) ?? '[]');
    return Array.isArray(data)
      ? data.filter(
          (p) =>
            Array.isArray(p) &&
            typeof p[0] === 'string' &&
            typeof p[1] === 'string' &&
            Number.isSafeInteger(p[2]) &&
            Number.isFinite(p[3])
        )
      : [];
  } catch {
    return [];
  }
}

export function useCursor(editor: Editor | null, book?: string, chapter?: string) {
  useLayoutEffect(() => {
    if (!editor || !book || !chapter) return;
    const element = editor.view.dom;
    const saved = positions().find((p) => p[0] === book && p[1] === chapter);
    if (saved) {
      const { doc, tr } = editor.state;
      const head = Math.max(0, Math.min(doc.content.size, saved[2]));
      const anchor = Number.isInteger(saved[4]) ? Math.min(doc.content.size, Math.max(0, saved[4]!)) : head;
      const a = doc.resolve(anchor),
        h = doc.resolve(head);
      editor.view.dispatch(
        tr.setSelection(
          a.parent.inlineContent && h.parent.inlineContent
            ? TextSelection.create(doc, anchor, head)
            : Selection.near(h)
        )
      );
      // Restore after flex layout settles, unless the author has already moved or scrolled.
      element.scrollTop = saved[3];
      const restored = element.scrollTop;
      const selection = editor.state.selection;
      requestAnimationFrame(() => {
        if (
          !editor.isDestroyed &&
          element.isConnected &&
          editor.state.selection.eq(selection) &&
          element.scrollTop === restored
        )
          element.scrollTop = saved[3];
      });
    }
    if (
      !document.querySelector('.ant-modal-wrap:not([style*="display: none"])') &&
      !document.activeElement?.closest('.draft-find')
    )
      editor.view.focus();
    let timer: number | undefined;
    const persist = () => {
      window.clearTimeout(timer);
      if (!element.isConnected || !element.clientHeight) return;
      const rest = positions().filter((p) => p[0] !== book || p[1] !== chapter);
      const entry: Cursor = [
        book,
        chapter,
        editor.state.selection.head,
        Math.round(element.scrollTop),
        editor.state.selection.anchor
      ];
      window.novelWorkshop.app.savePreference(cursorKey, JSON.stringify([entry, ...rest].slice(0, 36)));
    };
    const schedule = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(persist, 300);
    };
    editor.on('selectionUpdate', schedule);
    element.addEventListener('scroll', schedule);
    window.addEventListener('pagehide', persist);
    window.addEventListener('workshop:save-cursor', persist);
    return () => {
      editor.off('selectionUpdate', schedule);
      element.removeEventListener('scroll', schedule);
      window.removeEventListener('pagehide', persist);
      window.removeEventListener('workshop:save-cursor', persist);
      persist();
    };
  }, [editor, book, chapter]);
}
