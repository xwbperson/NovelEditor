import { useEffect, useState } from 'react';
import { App, Button, Space, Tooltip, Typography } from 'antd';
import {
  DownOutlined,
  ArrowLeftOutlined,
  EditOutlined,
  FullscreenExitOutlined,
  FullscreenOutlined,
  LeftOutlined,
  PushpinOutlined,
  ReloadOutlined,
  RightOutlined,
  SaveOutlined
} from '@ant-design/icons';
import { ThemeToggle } from '../../theme/ThemeProvider';
import { useWorkshopStore } from '../../stores/workshopStore';
import { groups } from './navigation';
import type { WorkbenchNavigation } from './useWorkbenchNavigation';
import type { WorkbenchSave } from './useWorkbenchSave';
import type { LayoutControls } from './useWorkbenchLayout';

type Props = {
  navigation: WorkbenchNavigation;
  saving: WorkbenchSave;
  layout: LayoutControls;
  comparing: boolean;
  setProjectProfileOpen: (v: boolean) => void;
};
export function WorkbenchControls({ navigation, saving, layout, comparing, setProjectProfileOpen }: Props) {
  const {
    workspaceView,
    setFocusMode,
    handleBack,
    travel,
    canGoBack,
    canGoForward,
    leaveWritingSafely,
    switchWorkspace
  } = navigation;
  const { handleRetrySave, setSafety } = saving;
  const { isFocusMode, compact, isDirectoryCollapsed, folded, setWorkbenchLayout, startWorkbenchResize } = layout;
  const { message } = App.useApp();
  const [alwaysOnTop, setAlwaysOnTop] = useState(false);
  const activeProject = useWorkshopStore((state) => state.activeProject);
  const currentChapter = useWorkshopStore((state) => state.currentChapter);
  const saveState = useWorkshopStore((state) => state.saveState);
  useEffect(() => {
    void window.novelWorkshop.app.windowState().then((result) => {
      if (result.ok) {
        setAlwaysOnTop(result.data.alwaysOnTop);
      }
    });
  }, []);

  const toggleAlwaysOnTop = async (): Promise<void> => {
    const nextAlwaysOnTop = !alwaysOnTop;
    const result = await window.novelWorkshop.app.setAlwaysOnTop({ alwaysOnTop: nextAlwaysOnTop });
    if (result.ok) {
      setAlwaysOnTop(result.data.alwaysOnTop);
      message.success(result.data.alwaysOnTop ? '编辑窗口已置顶' : '已取消窗口置顶');
    } else {
      message.error(result.error.message);
    }
  };
  const openCultivationLibrary = async (): Promise<void> => {
    const result = await window.novelWorkshop.app.openCultivationLibrary();
    if (!result.ok) {
      message.error(result.error.message);
    }
  };

  const pin = (focus: boolean) => (
    <Tooltip title={alwaysOnTop ? '取消置顶' : '置顶窗口'}>
      <Button
        className={focus ? 'focus-pin-button' : undefined}
        aria-label={alwaysOnTop ? '取消置顶' : '置顶窗口'}
        type={alwaysOnTop ? 'primary' : 'default'}
        icon={<PushpinOutlined />}
        onClick={() => void toggleAlwaysOnTop()}
      >
        {focus ? null : '置顶'}
      </Button>
    </Tooltip>
  );
  return (
    <>
      <header className="top-menu">
        <Space>
          <Tooltip title="返回项目列表">
            <Button icon={<ArrowLeftOutlined />} onClick={() => void handleBack()} />
          </Tooltip>
          <Button
            aria-label="后退"
            disabled={!canGoBack}
            icon={<LeftOutlined />}
            onClick={() => void travel(-1)}
          />
          <Button
            aria-label="前进"
            disabled={!canGoForward}
            icon={<RightOutlined />}
            onClick={() => void travel(1)}
          />
          <div className="top-project-summary">
            <button className="top-project-cover" type="button" onClick={() => setProjectProfileOpen(true)}>
              {activeProject?.coverImage ? (
                <img src={activeProject.coverImage} alt="" />
              ) : (
                <span>{activeProject?.name?.slice(0, 1) || '书'}</span>
              )}
            </button>
            <div>
              <Typography.Title level={2}>{activeProject?.name}</Typography.Title>
              {activeProject?.author && <Typography.Text type="secondary">{activeProject.author}</Typography.Text>}
            </div>
            <Tooltip title="编辑项目资料">
              <Button size="small" icon={<EditOutlined />} onClick={() => setProjectProfileOpen(true)} />
            </Tooltip>
          </div>
        </Space>
        <Space>
          <ThemeToggle />

          {pin(false)}
          {workspaceView === 'writing' ? (
            <Tooltip title={isFocusMode ? '退出专注模式' : '进入专注模式'}>
              <Button
                icon={isFocusMode ? <FullscreenExitOutlined /> : <FullscreenOutlined />}
                onClick={() => setFocusMode((value) => !value)}
              >
                专注模式
              </Button>
            </Tooltip>
          ) : null}
          {['profile', 'outline', 'timeline', 'characters', 'foreshadowing'].includes(workspaceView) && (
            <Button
              icon={<SaveOutlined />}
              onClick={async () => {
                if (await leaveWritingSafely()) message.success('当前页面修改已提交');
              }}
            >
              保存
            </Button>
          )}
          {workspaceView === 'writing' && currentChapter ? (
            <Button
              title="保存正文 Ctrl+S"
              icon={saveState === 'failed' ? <ReloadOutlined /> : <SaveOutlined />}
              type="primary"
              loading={saveState === 'saving'}
              onClick={() => void handleRetrySave()}
            >
              {saveState === 'failed' ? '重试保存' : '保存'}
            </Button>
          ) : null}
        </Space>
      </header>

      <aside className="project-rail">
        {groups.map(([group, items]) => (
          <div className="rail-group" key={group}>
            <button
              className="rail-group-head"
              aria-expanded={!folded.includes(group)}
              onClick={() =>
                setWorkbenchLayout((layout) => ({
                  ...layout,
                  folded: folded.includes(group) ? folded.filter((g) => g !== group) : [...folded, group]
                }))
              }
            >
              {group}
              <DownOutlined rotate={folded.includes(group) ? -90 : 0} />
            </button>
            {!folded.includes(group) &&
              items.map(([view, name, icon]) => (
                <Button
                  key={view}
                  block
                  type={workspaceView === view ? 'primary' : 'text'}
                  icon={icon}
                  onClick={async () => {
                    if (view === 'library') return openCultivationLibrary();
                    if (view === 'safety') {
                      if (await leaveWritingSafely()) setSafety('check');
                      return;
                    }
                    await switchWorkspace(view);
                  }}
                >
                  {name}
                </Button>
              ))}
          </div>
        ))}
        <div
          aria-label="调整本书工作区宽度"
          className="rail-resize-handle"
          role="separator"
          onPointerDown={(event) => startWorkbenchResize('rail', event)}
        />
      </aside>
      {isDirectoryCollapsed && !isFocusMode && !comparing ? (
        <Tooltip title="展开正文目录">
          <Button
            className="directory-expand-button"
            icon={<RightOutlined />}
            onClick={() =>
              setWorkbenchLayout((layout) => ({
                ...layout,
                directoryCollapsed: false,
                ...(compact ? { contextHidden: true } : {})
              }))
            }
          >
            目录
          </Button>
        </Tooltip>
      ) : null}
      {isFocusMode ? (
        <>
          <ThemeToggle className="focus-theme-button" iconOnly />

          {pin(true)}
          <Tooltip title="退出专注模式">
            <Button
              className="focus-exit-button"
              icon={<FullscreenExitOutlined />}
              onClick={() => setFocusMode(false)}
            />
          </Tooltip>
        </>
      ) : null}
    </>
  );
}
