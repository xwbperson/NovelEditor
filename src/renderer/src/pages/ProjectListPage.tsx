import {useBackupStatus,localTime} from '../features/writing/useBackupStatus';
import { WorkspacePanel } from '../features/recovery/WorkspacePanel';
import { BulbOutlined } from '@ant-design/icons';
import { lazy, Suspense } from 'react';
import { IdeaComposer, useQuickIdea } from '../features/creation/IdeaComposer';
import { SaveScope, useSaveScope } from '../features/writing/useSectionSave';
import { RecoveryCenter } from '../components/RecoveryCenter';
import { useMemo, useState, useEffect } from 'react';
import { App, Alert, Button, Empty, Input, Segmented } from 'antd';
import {
  ReadOutlined,
  SearchOutlined,
  FormOutlined,
  BookOutlined,
  FolderOpenOutlined,
  ImportOutlined,
  PlusOutlined,
  SettingOutlined,
  ToolOutlined,
  UnorderedListOutlined,
  AppstoreOutlined
} from '@ant-design/icons';
import type { AppSettings, ProjectSummary } from '@shared/types/domain';
import { ProjectProfileModal, type ProjectProfileValue } from '../components/ProjectProfileModal';
import { useWorkshopStore } from '../stores/workshopStore';
import { ThemePicker } from '../theme/ThemeProvider';
import { BookShelf } from '../features/shelf/BookShelf';
import { InkLandscape } from '../features/shelf/InkLandscape';
import { TrashDialog } from '../features/shelf/TrashDialog';
import { SettingsDialog, type SettingsTool } from '../features/shelf/SettingsDialog';

const CreationPage = lazy(() =>
  import('../features/creation/CreationPage').then((module) => ({ default: module.CreationPage }))
);

export function ProjectListPage(): JSX.Element {
  const { modal, message } = App.useApp();
  const [inbox, setInbox] = useState(false);
  const [panel, setPanel] = useState<'settings' | SettingsTool | 'drafts' | 'unavailable'>();
  const [draftCount, setDraftCount] = useState(0);
  const [draftError, setDraftError] = useState(false);
  const workspaceOpen = panel === 'workspace';
  const [quick, setQuick] = useState(false);
  const { registry, flushSections } = useSaveScope();
  useQuickIdea(!inbox ? () => setQuick(true) : undefined);
  useEffect(() => {
    if (!inbox && !quick && !workspaceOpen) return;
    return window.novelWorkshop.app.onCloseRequest(async () => {
      await window.novelWorkshop.app.closeWorking();
      const timer = setInterval(() => void window.novelWorkshop.app.closeWorking(), 1000);
      try {
        await flushSections();
        await window.novelWorkshop.app.closeReady();
      } catch (error) {
        await window.novelWorkshop.app.closeCancelled();
        message.error('灵感未保存，窗口已保留。' + (error as Error).message);
      } finally {
        clearInterval(timer);
      }
    });
  }, [inbox, quick, workspaceOpen, flushSections, message]);
  const [profileOpen, setProfileOpen] = useState(false);
  const [editingProject, setEditingProject] = useState<ProjectSummary>();
  const [savingProfile, setSavingProfile] = useState(false);
  const [exportingProjectId, setExportingProjectId] = useState<string>();
  const [importingProject, setImportingProject] = useState(false);
  const allProjects = useWorkshopStore((state) => state.projects);
  const projects = useMemo(() => allProjects.filter((book) => !book.storageError), [allProjects]);
  const unavailable = allProjects.filter((book) => book.storageError);
  const createProject = useWorkshopStore((state) => state.createProject);
  const updateProject = useWorkshopStore((state) => state.updateProject);
  const openProject = useWorkshopStore((state) => state.openProject);
  const deleteProject = useWorkshopStore((state) => state.deleteProject);
  const loadProjects = useWorkshopStore((state) => state.loadProjects);
  const drafts = projects.filter((book) => book.draftCount);
  const totalWordCount = useMemo(
    () => projects.reduce((total, project) => total + project.totalWordCount, 0),
    [projects]
  );

  const [viewMode, setViewMode] = useState<'grid' | 'list'>(() =>
    localStorage.getItem('novel-workshop-bookshelf') === 'list' ? 'list' : 'grid'
  );
  const [query, setQuery] = useState('');
  const [workspace, setWorkspace] = useState<AppSettings>();
  const recent=projects[0]
  const backup=useBackupStatus(recent?.id,workspace?.autoBackupRoot)
  const visible = useMemo(() => {
    const keyword = query.trim().toLocaleLowerCase();
    if (!keyword) return projects;
    return projects.filter((book) =>
      [book.name, book.author, book.description].some((s) => s.toLocaleLowerCase().includes(keyword))
    );
  }, [projects, query]);

  useEffect(() => {
    void window.novelWorkshop.app.settings().then((r) => {
      if (r.ok) setWorkspace(r.data);
    });
  }, [panel]);
  useEffect(() => {
    if (workspaceOpen) return;
    let active = true;
    window.novelWorkshop.protection
      .drafts()
      .then((result) => {
        if (!active) return;
        setDraftError(!result.ok);
        if (result.ok) setDraftCount(result.data.length);
      })
      .catch(() => {
        if (active) setDraftError(true);
      });
    return () => {
      active = false;
    };
  }, [workspaceOpen]);

  const openCreateProfile = (): void => {
    setEditingProject(undefined);
    setProfileOpen(true);
  };

  const openEditProfile = (project: ProjectSummary): void => {
    setEditingProject(project);
    setProfileOpen(true);
  };

  const confirmDelete = (project: ProjectSummary): void => {
    modal.confirm({
      title: `将《${project.name}》放入回收站？`,
      content: '可在书架的“设置 → 回收站”中恢复这本作品。',
      okText: '放入回收站',
      okButtonProps: { danger: true },
      cancelText: '取消',
      onOk: async () => {
        await deleteProject(project.id);
        message.success('项目已放入回收站');
      }
    });
  };

  const exportProject = async (project: ProjectSummary, kind: 'archive' | 'text' = 'archive'): Promise<void> => {
    if (exportingProjectId) {
      return;
    }

    setExportingProjectId(project.id);
    try {
      const result =
        kind === 'text'
          ? await window.novelWorkshop.project.exportText(project.id)
          : await window.novelWorkshop.project.export(project.id);
      if (result.ok) {
        message.success(
          kind === 'text'
            ? `《${project.name}》全文 TXT 已导出到 ${result.data.filePath}`
            : `《${project.name}》完整备份已导出到 ${result.data.filePath}`
        );
      } else {
        message.error(result.error.message);
      }
    } catch (error) {
      message.error(error instanceof Error ? error.message : '导出失败');
    } finally {
      setExportingProjectId(undefined);
    }
  };

  const importProject = async (): Promise<void> => {
    if (importingProject) {
      return;
    }

    setImportingProject(true);
    try {
      const result = await window.novelWorkshop.project.import();
      if (!result.ok) {
        message.error(result.error.message);
        return;
      }
      if (!result.data.imported || !result.data.project) {
        return;
      }

      await loadProjects();
      message.success(`《${result.data.project.name}》已导入`);
    } catch (error) {
      message.error(error instanceof Error ? error.message : '项目导入失败');
    } finally {
      setImportingProject(false);
    }
  };

  const handleSaveProfile = async (value: ProjectProfileValue): Promise<void> => {
    try {
      setSavingProfile(true);
      if (editingProject) {
        await updateProject({ projectId: editingProject.id, ...value });
        message.success('项目资料已更新');
      } else {
        await createProject(value);
      }
      setProfileOpen(false);
      setEditingProject(undefined);
    } catch (error) {
      message.error(error instanceof Error ? error.message : '保存项目资料失败');
    } finally {
      setSavingProfile(false);
    }
  };

  const openCultivationLibrary = async (): Promise<void> => {
    const result = await window.novelWorkshop.app.openCultivationLibrary();
    if (!result.ok) {
      message.error(result.error.message);
    }
  };

  return (
    <main className="project-page">
      <aside className="shelf-sidebar">
        <div className="shelf-brand">
          <span>
            <ReadOutlined />
          </span>
          小说工坊
        </div>
        <nav aria-label="书架导航">
          <button
            type="button"
            aria-current={inbox ? undefined : 'page'}
            onClick={() => {
              setInbox(false);
              setQuery('');
            }}
          >
            <BookOutlined />
            我的书架 <small>{projects.length}</small>
          </button>
          <button type="button" aria-current={inbox ? 'page' : undefined} onClick={() => setInbox(true)}>
            <BulbOutlined />
            灵感收件箱
          </button>
          <button type="button" onClick={() => void openCultivationLibrary()}>
            <ToolOutlined />
            功法大全
          </button>
        </nav>
        <div className="sidebar-bottom">
          <div className="workspace-caption" title={workspace?.workspaceRoot}>
            <FolderOpenOutlined />
            <div>
              <strong>{workspace?.workspaceRoot.split(/[\\/]/).pop() || '本地工作区'}</strong>
              <small>{workspace?.autoBackupEnabled ? '已开启自动备份' : '未开启自动备份'}</small>
              {recent && (backup.latest || backup.error) && <small title={'《'+recent.name+'》 · '+(backup.error||'最近自动备份')}>{backup.error?'备份目录读取失败':'最近作品备份 '+localTime(backup.latest)}</small>}
            </div>
          </div>
          <button type="button" aria-label="设置" aria-haspopup="dialog" onClick={() => setPanel('settings')}>
            <SettingOutlined />
            设置
            {draftError ? (
              <small>草稿读取失败</small>
            ) : (
              draftCount > 0 && <small className="shelf-draft-count">{draftCount} 条资料草稿</small>
            )}
          </button>
          <ThemePicker />
        </div>
      </aside>
      <SaveScope.Provider value={registry}>
        {quick && <IdeaComposer projectId={null} onClose={() => setQuick(false)} />}
        {inbox ? (
          <Suspense fallback={<div className="centered-screen">读取灵感…</div>}>
            <CreationPage books={projects} />
          </Suspense>
        ) : (
          <section className="shelf-main">
            <div className="shelf-inner">
              <header className="shelf-header">
                <div>
                  <h1>我的书架</h1>
                  <span>
                    {projects.length} 部作品 · 共 {totalWordCount.toLocaleString()} 字
                  </span>
                </div>
                <div className="book-actions">
                  <Button
                    icon={<ImportOutlined />}
                    loading={importingProject}
                    onClick={() => void importProject()}
                  >
                    导入项目
                  </Button>
                  <Button type="primary" icon={<PlusOutlined />} onClick={openCreateProfile}>
                    新建项目
                  </Button>
                </div>
              </header>
              {unavailable.length > 0 && (
                <Alert
                  className="shelf-recovery"
                  type="error"
                  showIcon
                  message={`${unavailable.length} 本作品暂时无法打开，原索引已保留`}
                  description={unavailable[0]?.storageError}
                  action={<Button onClick={() => setPanel('unavailable')}>查找备份</Button>}
                />
              )}
              {drafts.length > 0 && (
                <Alert
                  className="shelf-recovery"
                  showIcon
                  type="warning"
                  message={`${drafts.length} 本作品有未提交的草稿，原正文已保留`}
                  action={<Button onClick={() => setPanel('drafts')}>检查草稿</Button>}
                />
              )}
              {projects.length > 0 && (
                <div className="shelf-tools">
                  <Input
                    allowClear
                    placeholder="搜索书名、作者或备注"
                    aria-label="搜索书架"
                    prefix={<SearchOutlined />}
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                  />
                  <Segmented
                    value={viewMode}
                    onChange={(value) => {
                      const mode = value === 'list' ? 'list' : 'grid';
                      setViewMode(mode);
                      window.novelWorkshop.app.savePreference('novel-workshop-bookshelf', mode);
                    }}
                    options={[
                      { value: 'grid', icon: <AppstoreOutlined />, label: '书架' },
                      { value: 'list', icon: <UnorderedListOutlined />, label: '列表' }
                    ]}
                  />
                </div>
              )}
              {!projects.length ? (
                <section className="empty-shelf featured-book">
                  <InkLandscape />
                  <div className="featured-info">
                    <h2>写下第一章</h2>
                    <p>创建作品后，即可开始写作，或导入已有项目。</p>
                    <Button type="primary" icon={<FormOutlined />} onClick={openCreateProfile}>
                      创建第一本书
                    </Button>
                  </div>
                </section>
              ) : !visible.length ? (
                <Empty description="没有找到匹配的作品">
                  <Button onClick={() => setQuery('')}>清除搜索</Button>
                </Empty>
              ) : (
                <BookShelf
                  books={visible}
                  list={viewMode === 'list'}
                  busy={exportingProjectId}
                  onOpen={openProject}
                  onEdit={openEditProfile}
                  onRemove={confirmDelete}
                  onExport={exportProject}
                />
              )}
            </div>
          </section>
        )}
        {workspaceOpen && (
          <WorkspacePanel
            books={allProjects}
            hasDrafts={draftCount > 0}
            onClose={() => setPanel('settings')}
            onFill={() => setPanel(undefined)}
          />
        )}
      </SaveScope.Provider>
      <ProjectProfileModal
        open={profileOpen}
        title={editingProject ? '编辑项目资料' : '新建项目'}
        okText={editingProject ? '保存' : '创建'}
        confirmLoading={savingProfile}
        initialValue={
          editingProject
            ? {
                name: editingProject.name,
                author: editingProject.author,
                description: editingProject.description,
                coverImage: editingProject.coverImage
              }
            : undefined
        }
        onSubmit={handleSaveProfile}
        onCancel={() => {
          setProfileOpen(false);
          setEditingProject(undefined);
        }}
      />

      {(panel === 'recovery' || panel === 'drafts' || panel === 'unavailable') && (
        <RecoveryCenter
          books={
            panel === 'unavailable'
              ? [...unavailable, ...projects]
              : [...drafts, ...projects.filter((book) => !book.draftCount), ...unavailable]
          }
          onClose={() => {
            setPanel(panel === 'recovery' ? 'settings' : undefined);
            void loadProjects({ background: true });
          }}
        />
      )}
      {panel === 'trash' && <TrashDialog onClose={() => setPanel('settings')} />}
      {panel === 'settings' && (
        <SettingsDialog
          hasBooks={!!allProjects.length}
          draftCount={draftCount}
          onTool={setPanel}
          onClose={() => setPanel(undefined)}
        />
      )}
    </main>
  );
}
