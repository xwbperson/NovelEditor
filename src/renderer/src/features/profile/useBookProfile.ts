import { useRestoreDraft } from '../recovery/useFormJournal';
import { useFormJournal } from '../recovery/useFormJournal';
import { useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { App } from 'antd';
import type {
  ApiResult,
  BookProfile,
  BookProfileInfo,
  NovelWritingStatus,
  WorldviewCategory,
  WorldviewEntry
} from '@shared/types/api';

export type BookProfilePageProps = {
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

export const NOVEL_TYPE_OPTIONS = [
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

export const WRITING_STATUS_OPTIONS: Array<{ value: NovelWritingStatus; label: string }> = [
  { value: 'planning', label: '构思中' },
  { value: 'serializing', label: '连载中' },
  { value: 'paused', label: '暂停' },
  { value: 'completed', label: '完结' },
  { value: 'abandoned', label: '废弃' }
];

export const SAVE_STATUS_LABELS: Record<SaveStatus, string> = {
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
          ? [...category.entries.filter((item) => item.id !== entry.id), entry].sort(
              (left, right) => left.sortOrder - right.sortOrder
            )
          : category.entries.filter((item) => item.id !== entry.id)
    }))
  };
}

export function useBookProfile(
  { projectId, onInfoSaved, focusSection, focusEntryId }: BookProfilePageProps,
  ref: React.ForwardedRef<BookProfilePageHandle>
) {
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
  const focusNewEntry = useRef(false);
  const [creatingEntry, setCreatingEntry] = useState(false);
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

  const infoJournal = useFormJournal('作品资料', projectId);
  const entryJournal = useFormJournal('世界观', entryDraft?.id);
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
        infoJournal.clear();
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
  }, [message, onInfoSaved, projectId, infoJournal]);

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
        entryJournal.clear();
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
  }, [entryDirty, message, projectId, entryJournal]);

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
    infoJournal.write({ ...infoDraft, ...patch });
    setInfoDraft((current) => (current ? { ...current, ...patch } : current));
    setInfoDirty(true);
    setInfoSaveStatus('dirty');
  };

  const patchEntry = (patch: Partial<EntryDraft>): void => {
    entryJournal.write({ ...entryDraft, ...patch });
    setEntryDraft((current) => (current ? { ...current, ...patch } : current));
    setEntryDirty(true);
    setEntrySaveStatus('dirty');
  };

  useRestoreDraft<Partial<BookProfileInfo>>('作品资料', infoDraft ? projectId : undefined, patchInfo);
  useRestoreDraft<Partial<EntryDraft>>('世界观', entryDraft?.id, patchEntry);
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
      const category = ensureOk(await window.novelWorkshop.bookProfile.createCategory({ projectId, name }));
      setProfile((current) => (current ? { ...current, categories: [...current.categories, category] } : current));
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
    if (!title || !entryCategoryId || creatingEntry) return;
    setCreatingEntry(true);
    try {
      if (!(await saveEntry())) return;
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
      focusNewEntry.current = true;
      setSearchQuery('');
      setEntryModalOpen(false);
      setSelectedCategoryId(entry.categoryId);
      setSelectedEntryId(entry.id);
      setEntryDraft(toEntryDraft(entry));
      setEntryDirty(false);
      setEntrySaveStatus('saved');
    } catch (error) {
      message.error(error instanceof Error ? error.message : '创建世界观条目失败');
    } finally {
      setCreatingEntry(false);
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
          [entry.title, entry.summary, entry.content, ...entry.tags].join(' ').toLocaleLowerCase().includes(query)
        )
      }))
      .filter((category) => category.name.toLocaleLowerCase().includes(query) || category.entries.length > 0);
  }, [profile, searchQuery]);

  const activeSaveStatus = activeTab === 'info' ? infoSaveStatus : entrySaveStatus;

  return {
    profile,
    activeTab,
    setActiveTab,
    loading,
    infoDraft,
    selectedCategoryId,
    selectedEntryId,
    entryDraft,
    searchQuery,
    setSearchQuery,
    categoryModalOpen,
    setCategoryModalOpen,
    categoryName,
    setCategoryName,
    focusNewEntry, creatingEntry, entryModalOpen,
    setEntryModalOpen,
    entryTitle,
    setEntryTitle,
    entryCategoryId,
    setEntryCategoryId,
    saveInfo,
    saveEntry,
    patchInfo,
    patchEntry,
    uploadCover,
    selectCategory,
    selectEntry,
    createCategory,
    deleteCategory,
    openEntryModal,
    createEntry,
    deleteEntry,
    filteredCategories,
    activeSaveStatus
  };
}
