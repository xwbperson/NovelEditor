import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState
} from 'react';
import {
  App,
  AutoComplete,
  Button,
  Empty,
  Input,
  Modal,
  Select,
  Spin,
  Typography
} from 'antd';
import {
  BookOutlined,
  CheckCircleOutlined,
  DeleteOutlined,
  FileTextOutlined,
  FolderOpenOutlined,
  GlobalOutlined,
  PlusOutlined,
  SaveOutlined,
  SearchOutlined,
  TagsOutlined
} from '@ant-design/icons';
import type {
  ApiResult,
  BookProfile,
  BookProfileInfo,
  NovelWritingStatus,
  WorldviewCategory,
  WorldviewEntry
} from '@shared/types/api';

type BookProfilePageProps = {
  projectId: string;
  onInfoSaved: (info: BookProfileInfo) => void;
  focusSection?: ProfileTab;
  focusEntryId?: string;
};

export type BookProfilePageHandle = {
  saveNow: () => Promise<boolean>;
};

type SaveStatus = 'saved' | 'dirty' | 'saving' | 'failed';
type ProfileTab = 'info' | 'worldview';
type EntryDraft = Pick<
  WorldviewEntry,
  'id' | 'categoryId' | 'title' | 'summary' | 'content' | 'tags' | 'authorNote'
>;

const NOVEL_TYPE_OPTIONS = [
  '玄幻',
  '仙侠',
  '武侠',
  '都市',
  '历史',
  '科幻',
  '悬疑',
  '奇幻',
  '游戏',
  '现实',
  '轻小说'
].map((value) => ({ value }));

const WRITING_STATUS_OPTIONS: Array<{ value: NovelWritingStatus; label: string }> = [
  { value: 'planning', label: '构思中' },
  { value: 'serializing', label: '连载中' },
  { value: 'paused', label: '暂停' },
  { value: 'completed', label: '完结' },
  { value: 'abandoned', label: '废弃' }
];

const SAVE_STATUS_LABELS: Record<SaveStatus, string> = {
  saved: '已保存',
  dirty: '有未保存修改',
  saving: '正在保存',
  failed: '保存失败'
};

function ensureOk<T>(result: ApiResult<T>): T {
  if (!result.ok) {
    throw new Error(result.error.message);
  }
  return result.data;
}

function toEntryDraft(entry: WorldviewEntry): EntryDraft {
  return {
    id: entry.id,
    categoryId: entry.categoryId,
    title: entry.title,
    summary: entry.summary,
    content: entry.content,
    tags: entry.tags,
    authorNote: entry.authorNote
  };
}

function replaceEntry(profile: BookProfile, entry: WorldviewEntry): BookProfile {
  return {
    ...profile,
    categories: profile.categories.map((category) => ({
      ...category,
      entries:
        category.id === entry.categoryId
          ? [
              ...category.entries.filter((item) => item.id !== entry.id),
              entry
            ].sort((left, right) => left.sortOrder - right.sortOrder)
          : category.entries.filter((item) => item.id !== entry.id)
    }))
  };
}

export const BookProfilePage = forwardRef<BookProfilePageHandle, BookProfilePageProps>(
function BookProfilePage({
  projectId,
  onInfoSaved,
  focusSection,
  focusEntryId
}, ref): JSX.Element {
  const { message, modal } = App.useApp();
  const [profile, setProfile] = useState<BookProfile>();
  const [activeTab, setActiveTab] = useState<ProfileTab>('info');
  const [loading, setLoading] = useState(true);
  const [infoDraft, setInfoDraft] = useState<BookProfileInfo>();
  const [infoDirty, setInfoDirty] = useState(false);
  const [infoSaveStatus, setInfoSaveStatus] = useState<SaveStatus>('saved');
  const [selectedCategoryId, setSelectedCategoryId] = useState<string>();
  const [selectedEntryId, setSelectedEntryId] = useState<string>();
  const [entryDraft, setEntryDraft] = useState<EntryDraft>();
  const [entryDirty, setEntryDirty] = useState(false);
  const [entrySaveStatus, setEntrySaveStatus] = useState<SaveStatus>('saved');
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryModalOpen, setCategoryModalOpen] = useState(false);
  const [categoryName, setCategoryName] = useState('');
  const [entryModalOpen, setEntryModalOpen] = useState(false);
  const [entryTitle, setEntryTitle] = useState('');
  const [entryCategoryId, setEntryCategoryId] = useState<string>();
  const infoDraftRef = useRef<BookProfileInfo>();
  const entryDraftRef = useRef<EntryDraft>();

  useEffect(() => {
    infoDraftRef.current = infoDraft;
  }, [infoDraft]);

  useEffect(() => {
    entryDraftRef.current = entryDraft;
  }, [entryDraft]);

  const loadProfile = useCallback(async (): Promise<void> => {
    setLoading(true);
    try {
      const loaded = ensureOk(await window.novelWorkshop.bookProfile.get(projectId));
      setProfile(loaded);
      setInfoDraft(loaded.info);
      setInfoDirty(false);
      setInfoSaveStatus('saved');
      const firstCategory = loaded.categories[0];
      const firstEntry = firstCategory?.entries[0];
      setSelectedCategoryId(firstCategory?.id);
      setSelectedEntryId(firstEntry?.id);
      setEntryDraft(firstEntry ? toEntryDraft(firstEntry) : undefined);
      setEntryDirty(false);
      setEntrySaveStatus('saved');
    } catch (error) {
      message.error(error instanceof Error ? error.message : '加载作品资料失败');
    } finally {
      setLoading(false);
    }
  }, [message, projectId]);

  useEffect(() => {
    void loadProfile();
  }, [loadProfile]);

  useEffect(() => {
    if (!profile || !focusSection) {
      return;
    }

    if (focusSection === 'info') {
      setActiveTab('info');
      return;
    }

    setActiveTab('worldview');
    if (!focusEntryId) {
      return;
    }
    const entry = profile.categories
      .flatMap((category) => category.entries)
      .find((item) => item.id === focusEntryId);
    if (!entry) {
      return;
    }
    setSearchQuery('');
    setSelectedCategoryId(entry.categoryId);
    setSelectedEntryId(entry.id);
    setEntryDraft(toEntryDraft(entry));
    setEntryDirty(false);
    setEntrySaveStatus('saved');
  }, [focusEntryId, focusSection, profile?.info.projectId]);

  const saveInfo = useCallback(async (): Promise<boolean> => {
    const draft = infoDraftRef.current;
    if (!draft) {
      return false;
    }
    if (!draft.name.trim()) {
      setInfoSaveStatus('failed');
      return false;
    }
    const snapshot = JSON.stringify(draft);
    setInfoSaveStatus('saving');
    try {
      const saved = ensureOk(
        await window.novelWorkshop.bookProfile.updateInfo({
          projectId,
          name: draft.name,
          author: draft.author,
          description: draft.description,
          coverImage: draft.coverImage,
          novelType: draft.novelType,
          tags: draft.tags,
          synopsis: draft.synopsis,
          writingStatus: draft.writingStatus
        })
      );
      setProfile((current) => (current ? { ...current, info: saved.info } : saved));
      onInfoSaved(saved.info);
      if (JSON.stringify(infoDraftRef.current) === snapshot) {
        setInfoDraft(saved.info);
        setInfoDirty(false);
        setInfoSaveStatus('saved');
      } else {
        setInfoSaveStatus('dirty');
      }
      return true;
    } catch (error) {
      setInfoSaveStatus('failed');
      message.error(error instanceof Error ? error.message : '保存作品信息失败');
      return false;
    }
  }, [message, onInfoSaved, projectId]);

  const saveEntry = useCallback(async (): Promise<boolean> => {
    const draft = entryDraftRef.current;
    if (!draft || !entryDirty) {
      return true;
    }
    if (!draft.title.trim()) {
      setEntrySaveStatus('failed');
      return false;
    }
    const snapshot = JSON.stringify(draft);
    setEntrySaveStatus('saving');
    try {
      const saved = ensureOk(
        await window.novelWorkshop.bookProfile.updateEntry({
          projectId,
          entryId: draft.id,
          categoryId: draft.categoryId,
          title: draft.title,
          summary: draft.summary,
          content: draft.content,
          tags: draft.tags,
          authorNote: draft.authorNote
        })
      );
      setProfile((current) => (current ? replaceEntry(current, saved) : current));
      setSelectedCategoryId(saved.categoryId);
      if (JSON.stringify(entryDraftRef.current) === snapshot) {
        setEntryDraft(toEntryDraft(saved));
        setEntryDirty(false);
        setEntrySaveStatus('saved');
      } else {
        setEntrySaveStatus('dirty');
      }
      return true;
    } catch (error) {
      setEntrySaveStatus('failed');
      message.error(error instanceof Error ? error.message : '保存世界观条目失败');
      return false;
    }
  }, [entryDirty, message, projectId]);

  useEffect(() => {
    if (!infoDirty) {
      return;
    }
    const timer = window.setTimeout(() => void saveInfo(), 900);
    return () => window.clearTimeout(timer);
  }, [infoDirty, infoDraft, saveInfo]);

  useEffect(() => {
    if (!entryDirty) {
      return;
    }
    const timer = window.setTimeout(() => void saveEntry(), 900);
    return () => window.clearTimeout(timer);
  }, [entryDirty, entryDraft, saveEntry]);

  useImperativeHandle(
    ref,
    () => ({
      saveNow: async () => {
        const infoSaved = !infoDirty || (await saveInfo());
        const entrySaved = !entryDirty || (await saveEntry());
        return infoSaved && entrySaved;
      }
    }),
    [entryDirty, infoDirty, saveEntry, saveInfo]
  );

  const patchInfo = (patch: Partial<BookProfileInfo>): void => {
    setInfoDraft((current) => (current ? { ...current, ...patch } : current));
    setInfoDirty(true);
    setInfoSaveStatus('dirty');
  };

  const patchEntry = (patch: Partial<EntryDraft>): void => {
    setEntryDraft((current) => (current ? { ...current, ...patch } : current));
    setEntryDirty(true);
    setEntrySaveStatus('dirty');
  };

  const uploadCover = (file?: File): void => {
    if (!file) {
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        patchInfo({ coverImage: reader.result });
      }
    };
    reader.readAsDataURL(file);
  };

  const selectCategory = async (category: WorldviewCategory): Promise<void> => {
    if (!(await saveEntry())) {
      return;
    }
    const firstEntry = category.entries[0];
    setSelectedCategoryId(category.id);
    setSelectedEntryId(firstEntry?.id);
    setEntryDraft(firstEntry ? toEntryDraft(firstEntry) : undefined);
    setEntryDirty(false);
    setEntrySaveStatus('saved');
  };

  const selectEntry = async (entry: WorldviewEntry): Promise<void> => {
    if (entry.id === selectedEntryId || !(await saveEntry())) {
      return;
    }
    setSelectedCategoryId(entry.categoryId);
    setSelectedEntryId(entry.id);
    setEntryDraft(toEntryDraft(entry));
    setEntryDirty(false);
    setEntrySaveStatus('saved');
  };

  const createCategory = async (): Promise<void> => {
    const name = categoryName.trim();
    if (!name) {
      return;
    }
    try {
      const category = ensureOk(
        await window.novelWorkshop.bookProfile.createCategory({ projectId, name })
      );
      setProfile((current) =>
        current ? { ...current, categories: [...current.categories, category] } : current
      );
      setCategoryModalOpen(false);
      setCategoryName('');
      await selectCategory(category);
    } catch (error) {
      message.error(error instanceof Error ? error.message : '创建世界观分类失败');
    }
  };

  const deleteCategory = (category: WorldviewCategory): void => {
    modal.confirm({
      title: `删除分类“${category.name}”？`,
      content: category.entries.length > 0 ? `分类内的 ${category.entries.length} 个条目也会删除。` : undefined,
      okText: '删除',
      okButtonProps: { danger: true },
      cancelText: '取消',
      onOk: async () => {
        if (!(await saveEntry())) throw new Error('请先保存条目');
        ensureOk(
          await window.novelWorkshop.bookProfile.deleteCategory({
            projectId,
            categoryId: category.id
          })
        );
        setProfile((current) =>
          current
            ? {
                ...current,
                categories: current.categories.filter((item) => item.id !== category.id)
              }
            : current
        );
        if (selectedCategoryId === category.id) {
          const nextCategory = profile?.categories.find((item) => item.id !== category.id);
          setSelectedCategoryId(nextCategory?.id);
          setSelectedEntryId(nextCategory?.entries[0]?.id);
          setEntryDraft(nextCategory?.entries[0] ? toEntryDraft(nextCategory.entries[0]) : undefined);
          setEntryDirty(false);
        }
      }
    });
  };

  const openEntryModal = (categoryId?: string): void => {
    const targetCategoryId = categoryId ?? selectedCategoryId ?? profile?.categories[0]?.id;
    setEntryCategoryId(targetCategoryId);
    setEntryTitle('');
    setEntryModalOpen(true);
  };

  const createEntry = async (): Promise<void> => {
    const title = entryTitle.trim();
    if (!title || !entryCategoryId || !(await saveEntry())) {
      return;
    }
    try {
      const entry = ensureOk(
        await window.novelWorkshop.bookProfile.createEntry({
          projectId,
          categoryId: entryCategoryId,
          title
        })
      );
      setProfile((current) =>
        current
          ? {
              ...current,
              categories: current.categories.map((category) =>
                category.id === entry.categoryId
                  ? { ...category, entries: [...category.entries, entry] }
                  : category
              )
            }
          : current
      );
      setEntryModalOpen(false);
      setSelectedCategoryId(entry.categoryId);
      setSelectedEntryId(entry.id);
      setEntryDraft(toEntryDraft(entry));
      setEntryDirty(false);
      setEntrySaveStatus('saved');
    } catch (error) {
      message.error(error instanceof Error ? error.message : '创建世界观条目失败');
    }
  };

  const deleteEntry = (): void => {
    const draft = entryDraftRef.current;
    if (!draft) {
      return;
    }
    modal.confirm({
      title: `删除条目“${draft.title}”？`,
      okText: '删除',
      okButtonProps: { danger: true },
      cancelText: '取消',
      onOk: async () => {
        if (!(await saveEntry())) throw new Error('请先保存条目');
        ensureOk(
          await window.novelWorkshop.bookProfile.deleteEntry({
            projectId,
            entryId: draft.id
          })
        );
        const nextProfile = profile
          ? {
              ...profile,
              categories: profile.categories.map((category) => ({
                ...category,
                entries: category.entries.filter((entry) => entry.id !== draft.id)
              }))
            }
          : undefined;
        const nextEntry =
          nextProfile?.categories.find((category) => category.id === draft.categoryId)?.entries[0] ??
          nextProfile?.categories.flatMap((category) => category.entries)[0];
        setProfile((current) => {
          if (!current) {
            return current;
          }
          return {
            ...current,
            categories: current.categories.map((category) => ({
              ...category,
              entries: category.entries.filter((entry) => entry.id !== draft.id)
            }))
          };
        });
        setSelectedCategoryId(nextEntry?.categoryId ?? draft.categoryId);
        setSelectedEntryId(nextEntry?.id);
        setEntryDraft(nextEntry ? toEntryDraft(nextEntry) : undefined);
        setEntryDirty(false);
        setEntrySaveStatus('saved');
      }
    });
  };

  const filteredCategories = useMemo(() => {
    if (!profile) {
      return [];
    }
    const query = searchQuery.trim().toLocaleLowerCase();
    if (!query) {
      return profile.categories;
    }
    return profile.categories
      .map((category) => ({
        ...category,
        entries: category.entries.filter((entry) =>
          [entry.title, entry.summary, entry.content, ...entry.tags]
            .join(' ')
            .toLocaleLowerCase()
            .includes(query)
        )
      }))
      .filter(
        (category) =>
          category.name.toLocaleLowerCase().includes(query) || category.entries.length > 0
      );
  }, [profile, searchQuery]);

  const activeSaveStatus = activeTab === 'info' ? infoSaveStatus : entrySaveStatus;

  if (loading || !profile || !infoDraft) {
    return (
      <section className="workspace-module-pane book-profile-page is-loading">
        <Spin size="large" />
      </section>
    );
  }

  return (
    <section className="workspace-module-pane book-profile-page">
      <header className="book-profile-header">
        <div>
          <Typography.Text className="book-profile-kicker">BOOK PROFILE</Typography.Text>
          <Typography.Title level={2}>作品资料</Typography.Title>
          <Typography.Text type="secondary">
            管理作品定位、简介与整本书的世界观设定
          </Typography.Text>
        </div>
        <div className={`book-profile-save-state status-${activeSaveStatus}`}>
          <CheckCircleOutlined />
          <span>{SAVE_STATUS_LABELS[activeSaveStatus]}</span>
          <Button
            icon={<SaveOutlined />}
            loading={activeSaveStatus === 'saving'}
            onClick={() => void (activeTab === 'info' ? saveInfo() : saveEntry())}
          >
            保存
          </Button>
        </div>
      </header>

      <nav className="book-profile-tabs" aria-label="作品资料视图">
        <button
          className={activeTab === 'info' ? 'active' : ''}
          type="button"
          onClick={() => setActiveTab('info')}
        >
          <BookOutlined />
          作品信息
        </button>
        <button
          className={activeTab === 'worldview' ? 'active' : ''}
          type="button"
          onClick={() => setActiveTab('worldview')}
        >
          <GlobalOutlined />
          世界观
        </button>
      </nav>

      {activeTab === 'info' ? (
        <div className="book-profile-info-scroll">
          <section className="book-profile-info-band">
            <div className="book-profile-cover-column">
              <label
                className={
                  infoDraft.coverImage
                    ? 'book-profile-cover-uploader has-image'
                    : 'book-profile-cover-uploader'
                }
              >
                {infoDraft.coverImage ? (
                  <img src={infoDraft.coverImage} alt="" />
                ) : (
                  <span>{infoDraft.name.slice(0, 1) || '书'}</span>
                )}
                <input
                  type="file"
                  accept="image/*"
                  onChange={(event) => uploadCover(event.target.files?.[0])}
                />
              </label>
              <Typography.Text strong>{infoDraft.name || '未命名作品'}</Typography.Text>
              <Typography.Text type="secondary">{infoDraft.author || '未填写作者'}</Typography.Text>
              {infoDraft.coverImage ? (
                <Button size="small" danger onClick={() => patchInfo({ coverImage: null })}>
                  清除封面
                </Button>
              ) : null}
            </div>

            <div className="book-profile-basic-fields">
              <label>
                <span>书名</span>
                <Input
                  value={infoDraft.name}
                  maxLength={80}
                  status={!infoDraft.name.trim() ? 'error' : undefined}
                  onChange={(event) => patchInfo({ name: event.target.value })}
                  onBlur={() => void saveInfo()}
                />
              </label>
              <label>
                <span>作者 / 笔名</span>
                <Input
                  value={infoDraft.author}
                  maxLength={80}
                  onChange={(event) => patchInfo({ author: event.target.value })}
                  onBlur={() => void saveInfo()}
                />
              </label>
              <label>
                <span>小说类型</span>
                <AutoComplete
                  value={infoDraft.novelType}
                  options={NOVEL_TYPE_OPTIONS}
                  placeholder="选择或输入类型"
                  onChange={(value) => patchInfo({ novelType: value })}
                  onBlur={() => void saveInfo()}
                />
              </label>
              <label>
                <span>创作状态</span>
                <Select
                  value={infoDraft.writingStatus}
                  options={WRITING_STATUS_OPTIONS}
                  onChange={(value) => patchInfo({ writingStatus: value })}
                />
              </label>
              <label className="book-profile-field-wide">
                <span>小说标签</span>
                <Select
                  mode="tags"
                  value={infoDraft.tags}
                  tokenSeparators={[',', '，']}
                  maxTagCount="responsive"
                  placeholder="输入标签后按回车"
                  suffixIcon={<TagsOutlined />}
                  onChange={(tags) => patchInfo({ tags })}
                  onBlur={() => void saveInfo()}
                />
              </label>
            </div>
          </section>

          <section className="book-profile-writing-fields">
            <label>
              <span className="book-profile-field-heading">
                <FileTextOutlined />
                小说简介
              </span>
              <Input.TextArea
                value={infoDraft.synopsis}
                rows={7}
                maxLength={2000}
                showCount
                placeholder="概括主角、核心矛盾、故事目标与作品吸引力"
                onChange={(event) => patchInfo({ synopsis: event.target.value })}
                onBlur={() => void saveInfo()}
              />
            </label>
            <label>
              <span className="book-profile-field-heading">
                <BookOutlined />
                作者备注
              </span>
              <Input.TextArea
                value={infoDraft.description}
                rows={7}
                maxLength={3000}
                showCount
                placeholder="记录创作方向、读者定位、投稿计划或内部提醒"
                onChange={(event) => patchInfo({ description: event.target.value })}
                onBlur={() => void saveInfo()}
              />
            </label>
          </section>
        </div>
      ) : (
        <div className="worldview-workspace">
          <aside className="worldview-directory">
            <div className="worldview-directory-head">
              <div>
                <Typography.Text strong>世界观目录</Typography.Text>
                <Typography.Text type="secondary">
                  {profile.categories.reduce((total, category) => total + category.entries.length, 0)} 个条目
                </Typography.Text>
              </div>
              <Input
                allowClear
                prefix={<SearchOutlined />}
                value={searchQuery}
                placeholder="搜索设定"
                onChange={(event) => setSearchQuery(event.target.value)}
              />
            </div>

            <div className="worldview-category-list">
              {filteredCategories.map((category) => (
                <div
                  className={
                    category.id === selectedCategoryId
                      ? 'worldview-category active'
                      : 'worldview-category'
                  }
                  key={category.id}
                >
                  <div className="worldview-category-row">
                    <button type="button" onClick={() => void selectCategory(category)}>
                      <FolderOpenOutlined />
                      <span>{category.name}</span>
                      <small>{category.entries.length}</small>
                    </button>
                    {!category.isBuiltin ? (
                      <Button
                        type="text"
                        danger
                        size="small"
                        icon={<DeleteOutlined />}
                        onClick={() => deleteCategory(category)}
                      />
                    ) : null}
                  </div>
                  {category.id === selectedCategoryId ? (
                    <div className="worldview-entry-list">
                      {category.entries.map((entry) => (
                        <button
                          className={entry.id === selectedEntryId ? 'active' : ''}
                          key={entry.id}
                          type="button"
                          onClick={() => void selectEntry(entry)}
                        >
                          {entry.title}
                        </button>
                      ))}
                      {category.entries.length === 0 ? (
                        <Typography.Text type="secondary">暂无条目</Typography.Text>
                      ) : null}
                    </div>
                  ) : null}
                </div>
              ))}
            </div>

            <div className="worldview-directory-actions">
              <Button
                type="primary"
                icon={<PlusOutlined />}
                block
                onClick={() => openEntryModal()}
              >
                新建条目
              </Button>
              <Button
                icon={<PlusOutlined />}
                block
                onClick={() => setCategoryModalOpen(true)}
              >
                自定义分类
              </Button>
            </div>
          </aside>

          <main className="worldview-detail-pane">
            {!entryDraft ? (
              <Empty
                image={Empty.PRESENTED_IMAGE_SIMPLE}
                description="选择或新建一个世界观条目"
              >
                <Button type="primary" icon={<PlusOutlined />} onClick={() => openEntryModal()}>
                  新建条目
                </Button>
              </Empty>
            ) : (
              <>
                <header className="worldview-detail-head">
                  <div>
                    <Typography.Text type="secondary">
                      {profile.categories.find((category) => category.id === entryDraft.categoryId)?.name}
                    </Typography.Text>
                    <Typography.Title level={3}>{entryDraft.title || '未命名条目'}</Typography.Title>
                  </div>
                  <Button danger icon={<DeleteOutlined />} onClick={deleteEntry}>
                    删除
                  </Button>
                </header>

                <div className="worldview-detail-scroll">
                  <div className="worldview-detail-fields">
                    <label>
                      <span>条目标题</span>
                      <Input
                        value={entryDraft.title}
                        maxLength={120}
                        status={!entryDraft.title.trim() ? 'error' : undefined}
                        onChange={(event) => patchEntry({ title: event.target.value })}
                        onBlur={() => void saveEntry()}
                      />
                    </label>
                    <label>
                      <span>所属分类</span>
                      <Select
                        value={entryDraft.categoryId}
                        options={profile.categories.map((category) => ({
                          value: category.id,
                          label: category.name
                        }))}
                        onChange={(categoryId) => patchEntry({ categoryId })}
                      />
                    </label>
                    <label className="worldview-field-wide">
                      <span>摘要</span>
                      <Input
                        value={entryDraft.summary}
                        maxLength={300}
                        placeholder="用一句话说明这项设定"
                        onChange={(event) => patchEntry({ summary: event.target.value })}
                        onBlur={() => void saveEntry()}
                      />
                    </label>
                    <label className="worldview-field-wide">
                      <span>标签</span>
                      <Select
                        mode="tags"
                        value={entryDraft.tags}
                        tokenSeparators={[',', '，']}
                        maxTagCount="responsive"
                        placeholder="输入标签后按回车"
                        onChange={(tags) => patchEntry({ tags })}
                        onBlur={() => void saveEntry()}
                      />
                    </label>
                    <label className="worldview-field-wide">
                      <span>详细设定</span>
                      <Input.TextArea
                        className="worldview-content-input"
                        value={entryDraft.content}
                        maxLength={12000}
                        showCount
                        placeholder="记录规则、历史、边界、影响与例外"
                        onChange={(event) => patchEntry({ content: event.target.value })}
                        onBlur={() => void saveEntry()}
                      />
                    </label>
                    <label className="worldview-field-wide">
                      <span>作者备注</span>
                      <Input.TextArea
                        value={entryDraft.authorNote}
                        rows={4}
                        maxLength={3000}
                        showCount
                        placeholder="记录用途、限制或后续补充方向"
                        onChange={(event) => patchEntry({ authorNote: event.target.value })}
                        onBlur={() => void saveEntry()}
                      />
                    </label>
                  </div>
                </div>
              </>
            )}
          </main>
        </div>
      )}

      <Modal
        title="添加自定义分类"
        open={categoryModalOpen}
        okText="添加"
        cancelText="取消"
        okButtonProps={{ disabled: !categoryName.trim() }}
        onOk={() => void createCategory()}
        onCancel={() => {
          setCategoryModalOpen(false);
          setCategoryName('');
        }}
      >
        <Input
          autoFocus
          value={categoryName}
          maxLength={40}
          placeholder="分类名称"
          onChange={(event) => setCategoryName(event.target.value)}
          onPressEnter={() => void createCategory()}
        />
      </Modal>

      <Modal
        title="新建世界观条目"
        open={entryModalOpen}
        okText="创建"
        cancelText="取消"
        okButtonProps={{ disabled: !entryTitle.trim() || !entryCategoryId }}
        onOk={() => void createEntry()}
        onCancel={() => setEntryModalOpen(false)}
      >
        <div className="worldview-create-form">
          <label>
            <span>条目标题</span>
            <Input
              autoFocus
              value={entryTitle}
              maxLength={120}
              onChange={(event) => setEntryTitle(event.target.value)}
              onPressEnter={() => void createEntry()}
            />
          </label>
          <label>
            <span>所属分类</span>
            <Select
              value={entryCategoryId}
              options={profile.categories.map((category) => ({
                value: category.id,
                label: category.name
              }))}
              onChange={setEntryCategoryId}
            />
          </label>
        </div>
      </Modal>
    </section>
  );
});
