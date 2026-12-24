import { useEffect, useState, type RefObject } from 'react';
import { App, Button, Tooltip, Typography } from 'antd';
import { SplitCellsOutlined, HistoryOutlined, LeftOutlined, RightOutlined } from '@ant-design/icons';
import { usePlot } from '../plot/context';
import type { WorkbenchNavigation } from './useWorkbenchNavigation';
import type { WorkbenchSave } from './useWorkbenchSave';
import type { LayoutControls } from './useWorkbenchLayout';
import { chapterSaveMessage } from '../writing/useChapterSave';
import { findChapterDisplayTitle } from '../writing/directory';
import type { FindValues } from '../../components/TextReplaceModal';
import { ChapterTabs, ReadingPane } from '../writing/ReadingPane';
import { DirectoryTools } from '../writing/DirectoryTools';
import { ChapterEditor, type ChapterEditorHandle } from '../../components/ChapterEditor';
import { RightContextPanel } from '../../components/RightContextPanel';
import { useWorkshopStore } from '../../stores/workshopStore';
import { ChapterDirectory } from '../writing/ChapterDirectory';

type Props = {
  navigation: WorkbenchNavigation;
  saving: WorkbenchSave;
  layout: LayoutControls;
  editorRef: RefObject<ChapterEditorHandle>;
  compare?: string;
  comparing: boolean;
  setCompare: (id?: string) => void;
  reloadBook: (id?: string) => Promise<void>;
  editorRevision: number;
  ideaRevision: number;
  openQuick: () => void;
  setBookFind: (v: FindValues) => void;
  setHistoryOpen: (open: boolean) => void;
};
export function WritingView({
  navigation,
  saving,
  layout,
  editorRef,
  compare,
  comparing,
  setCompare,
  reloadBook,
  editorRevision,
  ideaRevision,
  openQuick,
  setBookFind,
  setHistoryOpen
}: Props) {
  const { message } = App.useApp();
  const plots = usePlot();
  const {
    setFocusMode,
    previous,
    next,
    stepChapter,
    directoryEditing,
    setDirectoryEditing,
    openOutlineNode,
    openCharacter,
    openTimelineEvent,
    openForeshadowing
  } = navigation;
  const { handleDirty, saveNow, saveBody, handleRetrySave } = saving;
  const {
    chapterNumberingMode,
    setChapterNumberingMode,
    setWorkbenchLayout,
    startWorkbenchResize,
    compact,
    contextHidden,
    isFocusMode
  } = layout;
  const activeProject = useWorkshopStore((state) => state.activeProject);
  const volumes = useWorkshopStore((state) => state.volumes);
  const currentChapter = useWorkshopStore((state) => state.currentChapter);
  const [organizing, setOrganizing] = useState(false);
  useEffect(() => {
    if (isFocusMode) {
      const timer = window.setTimeout(() => editorRef.current?.focus(), 0);
      return () => window.clearTimeout(timer);
    }
  }, [currentChapter?.id, isFocusMode]);
  useEffect(() => {
    const shortcut = (event: KeyboardEvent) => {
      if ((event.target as HTMLElement)?.closest('.reading-pane, .idea-dock')) return;
      if (event.isComposing || document.querySelector('.ant-modal-wrap:not([style*="display: none"])')) return;
      if (event.key === 'Escape') {
        if (editorRef.current?.closeFind()) event.preventDefault();
        else setFocusMode(false);
        return;
      }
      if (
        event.altKey &&
        !event.ctrlKey &&
        (event.key === 'ArrowUp' || event.key === 'ArrowDown') &&
        (event.target as HTMLElement)?.closest('.chapter-editor-shell')
      ) {
        event.preventDefault();
        const id = event.key === 'ArrowUp' ? previous : next;
        if (id && !event.repeat) void stepChapter(id);
        return;
      }
      if (!(event.ctrlKey || event.metaKey)) return;
      if (event.key.toLowerCase() === 's' && currentChapter) {
        event.preventDefault();
        void handleRetrySave();
      }
      if (['f', 'h'].includes(event.key.toLowerCase()) && currentChapter) {
        event.preventDefault();
        editorRef.current?.find(event.key.toLowerCase() === 'h');
      }
    };
    window.addEventListener('keydown', shortcut, true);
    return () => window.removeEventListener('keydown', shortcut, true);
  }, [editorRef, setFocusMode, currentChapter, handleRetrySave, previous, next, stepChapter]);

  return (
    <>
      <ChapterDirectory
        selectChapter={stepChapter}
        directoryEditMode={directoryEditing}
        setDirectoryEditMode={setDirectoryEditing}
        saveNow={saveNow}
        chapterNumberingMode={chapterNumberingMode}
        setChapterNumberingMode={setChapterNumberingMode}
        onCollapse={() => setWorkbenchLayout((layout) => ({ ...layout, directoryCollapsed: true }))}
        onResize={(event) => startWorkbenchResize('directory', event)}
      />
      <section className="editor-pane">
        <ChapterTabs select={stepChapter} flush={saveNow} />
        {organizing && (
          <DirectoryTools close={() => setOrganizing(false)} initial={currentChapter?.id} reload={reloadBook} />
        )}
        <div className="editor-titlebar">
          <Typography.Title level={2} ellipsis>
            {findChapterDisplayTitle(volumes, currentChapter?.id, chapterNumberingMode) ?? '未选择章节'}
          </Typography.Title>
          {currentChapter && (
            <div className="chapter-options">
              <Button
                size="small"
                disabled={directoryEditing}
                onClick={() =>
                  void plots.attempt(async () => {
                    await saveNow();
                    setOrganizing(true);
                  })
                }
              >
                整理章节
              </Button>
              <Button
                size="small"
                disabled={directoryEditing}
                icon={<SplitCellsOutlined />}
                onClick={() =>
                  void plots.attempt(async () => {
                    await saveNow();
                    setCompare(comparing ? undefined : (previous ?? next ?? currentChapter.id));
                  })
                }
              >
                {comparing ? '退出对照' : '双栏对照'}
              </Button>
            </div>
          )}
          {currentChapter && (
            <Button
              size="small"
              icon={<HistoryOutlined />}
              onClick={async () => {
                try {
                  await saveNow();
                  setHistoryOpen(true);
                } catch {
                  message.error({ key: chapterSaveMessage, content: '请先保存当前修改，再查看历史版本' });
                }
              }}
            >
              历史版本
            </Button>
          )}
          {!comparing && (
            <Tooltip placement="bottom" title={contextHidden ? '展开章节资料' : '收起章节资料'}>
              <Button
                type="text"
                aria-label="切换章节资料"
                disabled={compact && directoryEditing}
                icon={contextHidden ? <LeftOutlined /> : <RightOutlined />}
                onClick={() => {
                  setWorkbenchLayout((layout) => ({ ...layout, contextHidden: !contextHidden }));
                }}
              />
            </Tooltip>
          )}
        </div>
        <div className={'writing-columns' + (comparing ? ' comparing' : '')}>
          {comparing && compare && (
            <ReadingPane key={compare} id={compare} change={setCompare} close={() => setCompare(undefined)} />
          )}
          <ChapterEditor
            key={`${currentChapter?.id}:${editorRevision}`}
            ref={editorRef}
            chapter={currentChapter}
            onIdea={openQuick}
            canSplit={!directoryEditing}
            saveNow={saveNow}
            previous={previous ? () => void stepChapter(previous) : undefined}
            next={next ? () => void stepChapter(next) : undefined}
            onOpenTextReplace={setBookFind}
            onDirty={handleDirty}
          />
        </div>
      </section>

      <aside className="context-pane">
        <div
          className="studio-resize"
          role="separator"
          aria-label="调整章节资料宽度"
          onPointerDown={(e) => startWorkbenchResize('context', e)}
        />
        {activeProject && currentChapter ? (
          <RightContextPanel
            flushBody={saveBody}
            ideaRevision={ideaRevision}
            onInsertIdea={(content) => editorRef.current?.insertIdea(content)}
            key={currentChapter.id + editorRevision}
            projectId={activeProject.id}
            chapterId={currentChapter.id}
            onOpenOutline={openOutlineNode}
            onOpenCharacter={openCharacter}
            onOpenTimeline={openTimelineEvent}
            onOpenForeshadowing={openForeshadowing}
            volumes={volumes}
          />
        ) : (
          <div className="context-placeholder">
            <Typography.Text type="secondary">选择章节后显示上下文</Typography.Text>
          </div>
        )}
      </aside>
    </>
  );
}
