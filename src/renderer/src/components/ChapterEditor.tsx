import { useLayoutEffect } from 'react';
import { useStudio } from '../features/writing/studio';
import { Cleanup, measureEdit, pairInput, deletePair } from '../features/writing/editing';
import { readFormat } from '../features/writing/editorPreferences';
import type { Activity } from '@shared/types/studio';
import { closeHistory } from '@tiptap/pm/history';
import { TextSelection } from '@tiptap/pm/state';
import { captureIdea, locateIdea } from '../features/creation/ideaSource';
import type { IdeaSource } from '@shared/types/creation';
import { BulbOutlined } from '@ant-design/icons';
import { forwardRef, useImperativeHandle, useRef, useState } from 'react';
import {
  UndoOutlined,
  RedoOutlined,
  BoldOutlined,
  ItalicOutlined,
  SearchOutlined,
  UnderlineOutlined,
  StrikethroughOutlined,
  OrderedListOutlined,
  UnorderedListOutlined,
  MoreOutlined,
  ClearOutlined,
  LeftOutlined,
  RightOutlined,
  VerticalAlignBottomOutlined,
  VerticalAlignTopOutlined
} from '@ant-design/icons';
import { SplitChapter, type SplitPreview } from '../features/writing/SplitChapter';
import { splitChapter } from '@shared/utils/splitChapter';
import { useWorkshopStore } from '../stores/workshopStore';
import { App, Button, Dropdown, Empty, Tooltip } from 'antd';
import { EditorContent, useEditor, useEditorState } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import Underline from '@tiptap/extension-underline';
import type { ChapterDetail } from '@shared/types/domain';
import { countWritingCharacters, EMPTY_TIPTAP_DOC } from '@shared/utils/tiptap';
import type { FindValues } from './TextReplaceModal';
import { FormatPanel, useCursor, useFormat } from '../features/writing/editorPreferences';
import { FindBar, type FindSession } from '../features/writing/FindBar';
import { countDocument, Manuscript, plainSlice, showMatches } from '../features/writing/manuscript';

export type ChapterEditorHandle = {
  focus: () => void;
  find: (expanded: boolean, query?: string, occurrence?: number) => void;
  closeFind: () => boolean;
  capture: (title: string) => ReturnType<typeof captureIdea> | undefined;
  locate: (source: IdeaSource) => boolean;
  insertIdea: (content: string) => void;
};

type ChapterEditorProps = {
  chapter?: ChapterDetail;
  onOpenTextReplace: (values: FindValues) => void;
  onDirty: (content: import('@tiptap/pm/model').Node, wordCount: number, activity: Activity) => void;
  onIdea: () => void;
  canSplit: boolean;
  saveNow: () => Promise<void>;
  previous?: () => void;
  next?: () => void;
};

export const ChapterEditor = forwardRef<ChapterEditorHandle, ChapterEditorProps>(
  ({ chapter, onIdea, onOpenTextReplace, onDirty, previous, next, canSplit, saveNow }, ref) => {
    const { message } = App.useApp();
    const [preview, setPreview] = useState<SplitPreview>();
    const [search, setSearch] = useState<FindSession>();
    const studio = useStudio();
    const prefs = useRef<ReturnType<typeof readFormat>>();
    const [cleanup, setCleanup] = useState(false);
    const last = useRef(0);
    const warned = useRef(false);
    const final = chapter && studio.state.plans[chapter.id]?.phase === '定稿';
    if (!final) warned.current = false;
    // Remount only on chapter change or external replacement, never on save receipts.
    const frame = useRef<number>();
    const toolbar = useRef<HTMLDivElement>(null);
    const [compact, setCompact] = useState(false);
    const centerLine = (view: import('@tiptap/pm/view').EditorView) => {
      if (frame.current !== undefined || !prefs.current?.typewriter) return;
      frame.current = requestAnimationFrame(() => {
        frame.current = undefined;
        if (view.isDestroyed || !view.hasFocus() || view.composing || !prefs.current?.typewriter) return;
        const rect = view.coordsAtPos(view.state.selection.head);
        const offset =
          (rect.top + rect.bottom) / 2 -
          view.dom.getBoundingClientRect().top -
          (view.dom.clientHeight * prefs.current.lineHeightPercent) / 100;
        if (Math.abs(offset) > 1) view.dom.scrollTop += offset;
      });
    };
    const cancelCenter = () => {
      if (frame.current !== undefined) cancelAnimationFrame(frame.current);
      frame.current = undefined;
    };
    useLayoutEffect(() => cancelCenter, []);
    const editor = useEditor({
      shouldRerenderOnTransaction: false,
      extensions: [
        StarterKit.configure({ history: { newGroupDelay: 750 }, heading: { levels: [1, 2, 3, 4] } }),
        Underline,
        Manuscript
      ],
      content: chapter?.contentJson ?? EMPTY_TIPTAP_DOC,
      editorProps: {
        scrollThreshold: { top: 26, bottom: 46, left: 0, right: 0 },
        scrollMargin: { top: 40, bottom: 68, left: 0, right: 0 },
        attributes: {
          class: 'chapter-editor-content',
          'aria-label': '章节正文',
          role: 'textbox',
          'aria-multiline': 'true'
        },
        handleKeyDown(view, event) {
          // Chromium may deliver deletion before the last Shift+Arrow selectionchange.
          if (view.composing || event.isComposing || !['Backspace', 'Delete'].includes(event.key)) return false;
          const native = view.dom.ownerDocument.getSelection();
          const { selection, doc, tr } = view.state;
          if (
            !(selection instanceof TextSelection) ||
            !native?.anchorNode ||
            !native.focusNode ||
            !view.dom.contains(native.anchorNode) ||
            !view.dom.contains(native.focusNode)
          )
            return false;
          const anchor = view.posAtDOM(native.anchorNode, native.anchorOffset);
          const head = view.posAtDOM(native.focusNode, native.focusOffset);
          if (anchor === selection.anchor && head === selection.head)
            return prefs.current ? deletePair(view, event, prefs.current) : false;
          if (
            anchor >= 0 &&
            head >= 0 &&
            doc.resolve(anchor).parent.inlineContent &&
            doc.resolve(head).parent.inlineContent
          ) {
            view.dispatch(tr.setSelection(TextSelection.create(doc, anchor, head)));
          }
          return prefs.current ? deletePair(view, event, prefs.current) : false;
        },
        handleTextInput: (view, from, to, text) =>
          prefs.current ? pairInput(view, from, to, text, prefs.current) : false,
        handleDOMEvents: {
          compositionend(view) {
            centerLine(view);
            return false;
          },
          wheel() {
            cancelCenter();
            return false;
          },
          blur() {
            cancelCenter();
            last.current = 0;
            return false;
          },
          paste(view, event) {
            const text = event.clipboardData?.getData('text/plain');
            if (!prefs.current?.plain || !text || view.state.selection.$from.parent.type.spec.code) return false;
            event.preventDefault();
            view.dispatch(
              view.state.tr
                .replaceSelection(plainSlice(view.state.schema, text))
                .setMeta('paste', true)
                .scrollIntoView()
            );
            return true;
          }
        }
      },
      onUpdate: ({ editor: active, transaction }) => {
        if (final && !warned.current) {
          warned.current = true;
          message.warning('正在修改定稿章节，可在本章计划中改为修订中');
        }
        const doc = active.state.doc;
        const now = performance.now();
        onDirty(doc, countDocument(doc), measureEdit(transaction, last.current, now));
        last.current = now;
        if (active.isFocused && !active.view.composing && active.state.selection.empty) centerLine(active.view);
      }
    });
    const { format, change, style } = useFormat(editor);
    prefs.current = format;
    useLayoutEffect(() => {
      studio.editor.current = editor;
      return () => {
        if (studio.editor.current === editor) studio.editor.current = null;
      };
    }, [editor, studio.editor]);
    useCursor(editor, chapter?.projectId, chapter?.id);
    useLayoutEffect(() => {
      if (!toolbar.current) return;
      const observer = new ResizeObserver(([entry]) => {
        if (entry) setCompact(entry.contentRect.width < 405);
      });
      observer.observe(toolbar.current);
      return () => observer.disconnect();
    }, [editor, chapter?.id]);

    const find = (expanded: boolean, term?: string, occurrence = 0) => {
      if (!editor) return;
      const { from, to } = editor.state.selection;
      const selected = to - from <= 200 ? editor.state.doc.textBetween(from, to, '\n') : '';
      setSearch((old) => ({
        query: term ?? (old?.query || (selected.includes('\n') ? '' : selected)),
        replacement: old?.replacement ?? '',
        caseSensitive: term !== undefined ? false : (old?.caseSensitive ?? false),
        occurrence,
        expanded,
        request: (old?.request ?? 0) + 1
      }));
    };
    const closeFind = () => {
      if (!search || !editor) return false;
      setSearch(undefined);
      showMatches(editor, { query: '' }, false);
      editor.commands.focus();
      return true;
    };
    useImperativeHandle(ref, () => ({
      focus: () => editor?.commands.focus(undefined, { scrollIntoView: false }),
      find,
      closeFind,
      capture: (title) => (editor && chapter ? captureIdea(editor, chapter.id, title) : undefined),
      locate: (source) => !!editor && locateIdea(editor, source),
      insertIdea: (content) => {
        if (!editor) return;
        const { tr, selection, schema } = editor.state;
        if (!selection.$to.parent.isTextblock || selection.$to.parent.type.spec.code) {
          message.info('请先将光标放在正文段落内');
          return;
        }
        closeHistory(tr);
        tr.setSelection(TextSelection.create(tr.doc, selection.to));
        editor.view.dispatch(tr.replaceSelection(plainSlice(schema, content)).scrollIntoView());
        editor.view.dispatch(closeHistory(editor.state.tr));
        editor.commands.focus();
      }
    }));

    const controls = useEditorState({
      editor,
      selector: ({ editor: ed }) => {
        if (!ed) return null;
        const { selection, doc } = ed.state;
        return {
          position: selection.empty
            ? '第 ' + (selection.$head.index(0) + 1) + ' / ' + doc.childCount + ' 段'
            : '已选 ' + countWritingCharacters(doc.textBetween(selection.from, selection.to)) + ' 字',
          undo: ed.can().undo(),
          redo: ed.can().redo(),
          bold: ed.isActive('bold'),
          italic: ed.isActive('italic'),
          underline: ed.isActive('underline'),
          strike: ed.isActive('strike')
        };
      }
    });
    if (!chapter || !editor || !controls) {
      return (
        <div className="editor-empty">
          <Empty description="创建或选择一个章节后开始写作" />
        </div>
      );
    }

    const button = (
      label: string,
      icon: React.ReactNode,
      action: () => void,
      active?: boolean,
      disabled = false
    ) => (
      <Tooltip title={label}>
        <Button
          type="text"
          aria-label={label}
          aria-pressed={active}
          disabled={disabled}
          onMouseDown={(event) => event.preventDefault()}
          onClick={action}
        >
          {icon}
        </Button>
      </Tooltip>
    );
    const chain = () => editor.chain().focus();
    const previewSplit = async () => {
      const { selection, doc } = editor.state;
      const { $head, empty } = selection;
      if (!empty || $head.depth !== 1) {
        message.info('请将光标放在普通段落或标题中，并取消文字选择');
        return;
      }
      const point = { block: $head.index(0), offset: $head.parentOffset };
      try {
        await saveNow();
        const saved = useWorkshopStore.getState().currentChapter;
        if (
          !saved ||
          saved.id !== chapter.id ||
          editor.state.doc !== doc ||
          !doc.eq(editor.schema.nodeFromJSON(saved.contentJson))
        )
          throw new Error('正文已变化，请重新选择位置');
        setPreview({ chapter: saved, point, ...splitChapter(saved.contentJson, point) });
      } catch (error) {
        message.error(error instanceof Error ? error.message : '暂时不能拆分，请先保存正文');
      }
    };
    const more = [
      ...(compact
        ? [
            {
              key: 'italic',
              label: '斜体',
              icon: <ItalicOutlined />,
              onClick: () => chain().toggleItalic().run()
            },
            {
              key: 'underline',
              label: '下划线',
              icon: <UnderlineOutlined />,
              onClick: () => chain().toggleUnderline().run()
            },
            {
              key: 'strike',
              label: '删除线',
              icon: <StrikethroughOutlined />,
              onClick: () => chain().toggleStrike().run()
            }
          ]
        : []),
      { key: 'cleanup', label: '整理正文', onClick: () => setCleanup(true) },
      {
        key: 'split',
        label: canSplit ? '从光标处拆章' : '结束目录编辑后可拆章',
        disabled: !canSplit,
        onClick: () => void previewSplit()
      },
      { key: 'h1', label: '一级标题', onClick: () => chain().toggleHeading({ level: 1 }).run() },
      { key: 'h2', label: '二级标题', onClick: () => chain().toggleHeading({ level: 2 }).run() },
      { key: 'quote', label: '引用段落', onClick: () => chain().toggleBlockquote().run() },
      {
        key: 'bullet',
        label: '无序列表',
        icon: <UnorderedListOutlined />,
        onClick: () => chain().toggleBulletList().run()
      },
      {
        key: 'number',
        label: '有序列表',
        icon: <OrderedListOutlined />,
        onClick: () => chain().toggleOrderedList().run()
      },
      { key: 'line', label: '插入分隔线', onClick: () => chain().setHorizontalRule().run() },
      {
        key: 'clear',
        label: '清除格式',
        icon: <ClearOutlined />,
        onClick: () => chain().unsetAllMarks().clearNodes().run()
      }
    ];

    return (
      <div
        className={
          'chapter-editor-shell' +
          (format.typewriter ? ' typewriter' : '') +
          (format.paragraphHighlight ? ' highlight-paragraph' : '')
        }
        style={style}
      >
        {cleanup && <Cleanup editor={editor} close={() => setCleanup(false)} />}
        {preview && <SplitChapter preview={preview} close={() => setPreview(undefined)} />}
        <div ref={toolbar} className="editor-toolbar" role="toolbar" aria-label="正文工具">
          {button('撤销 Ctrl+Z', <UndoOutlined />, () => chain().undo().run(), undefined, !controls.undo)}
          {button('重做 Ctrl+Y', <RedoOutlined />, () => chain().redo().run(), undefined, !controls.redo)}
          <i />
          {button('加粗 Ctrl+B', <BoldOutlined />, () => chain().toggleBold().run(), controls.bold)}
          {!compact && (
            <>
              {button('斜体 Ctrl+I', <ItalicOutlined />, () => chain().toggleItalic().run(), controls.italic)}
              {button(
                '下划线 Ctrl+U',
                <UnderlineOutlined />,
                () => chain().toggleUnderline().run(),
                controls.underline
              )}
              {button('删除线', <StrikethroughOutlined />, () => chain().toggleStrike().run(), controls.strike)}
            </>
          )}
          <Dropdown trigger={['click']} menu={{ items: more }}>
            <Button type="text" title="拆章、标题与更多格式" aria-label="更多格式" icon={<MoreOutlined />} />
          </Dropdown>
          <i />
          <FormatPanel format={format} change={change} />
          {button(
            '查找 Ctrl+F · 替换 Ctrl+H',
            <SearchOutlined />,
            () => (search ? closeFind() : find(false)),
            !!search
          )}
          <Tooltip title="速记灵感 Ctrl+J">
            <Button
              type="text"
              className="capture-idea"
              aria-label="速记灵感"
              icon={<BulbOutlined />}
              onMouseDown={(event) => event.preventDefault()}
              onClick={onIdea}
            >
              <span>灵感</span>
            </Button>
          </Tooltip>
        </div>
        {search && (
          <FindBar
            editor={editor}
            value={search}
            change={setSearch}
            close={closeFind}
            onBook={onOpenTextReplace}
          />
        )}
        <EditorContent editor={editor} className="draft-scroll" />
        <div className="draft-foot">
          <span>{controls.position}</span>
          {button('跳到章首 Ctrl+Home', <VerticalAlignTopOutlined />, () => chain().focus('start').run())}
          {button('跳到章末 Ctrl+End', <VerticalAlignBottomOutlined />, () => chain().focus('end').run())}
          <Button type="text" icon={<LeftOutlined />} disabled={!previous} onClick={previous} title="Alt + ↑">
            上一章
          </Button>
          <Button
            type="text"
            icon={<RightOutlined />}
            iconPosition="end"
            disabled={!next}
            onClick={next}
            title="Alt + ↓"
          >
            下一章
          </Button>
        </div>
      </div>
    );
  }
);
ChapterEditor.displayName = 'ChapterEditor';
