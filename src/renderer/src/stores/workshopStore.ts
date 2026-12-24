import type {Activity} from '@shared/types/studio';
import { lastChapter, rememberChapter } from '../features/shelf/readingPosition';
import { extractPlainText } from '@shared/utils/tiptap';
import { create } from 'zustand';
import type { ApiResult, DeleteVolumeStrategy, SplitChapterInput } from '@shared/types/api';
import type {
  BookProfileInfo,
  ChapterDetail,
  ChapterSummary,
  ProjectSummary,
  SaveState,
  TextReplaceResult,
  VolumeSummary,
  WritingDailyStats
} from '@shared/types/domain';

function ensureOk<T>(result: ApiResult<T>): T {
  if (!result.ok) {
    throw new Error(result.error.message);
  }
  return result.data;
}

function firstChapterId(volumes: VolumeSummary[]): string | undefined {
  for (const volume of volumes) {
    const chapter = volume.chapters?.[0];
    if (chapter) {
      return chapter.id;
    }
  }
  return undefined;
}

function replaceChapter(volumes: VolumeSummary[], chapter: ChapterSummary): VolumeSummary[] {
  return volumes.map((volume) => ({
    ...volume,
    chapters: volume.chapters?.map((item) => (item.id === chapter.id ? chapter : item)) ?? []
  }));
}

function findChapterSummary(volumes: VolumeSummary[], chapterId?: string): ChapterSummary | undefined {
  if (!chapterId) {
    return undefined;
  }

  for (const volume of volumes) {
    const chapter = volume.chapters?.find((item) => item.id === chapterId);
    if (chapter) {
      return chapter;
    }
  }

  return undefined;
}

function sortProjects(projects: ProjectSummary[]): ProjectSummary[] {
  return [...projects].sort((left, right) => right.updatedAt.localeCompare(left.updatedAt));
}

function upsertProject(projects: ProjectSummary[], project: ProjectSummary): ProjectSummary[] {
  return sortProjects([project, ...projects.filter((item) => item.id !== project.id)]);
}

function patchProject(
  projects: ProjectSummary[],
  projectId: string,
  patch: Partial<ProjectSummary>
): ProjectSummary[] {
  return sortProjects(
    projects.map((project) => (project.id === projectId ? { ...project, ...patch } : project))
  );
}

function totalWordCountFromVolumes(volumes: VolumeSummary[]): number {
  return volumes.reduce(
    (total, volume) => total + (volume.chapters ?? []).reduce((sum, chapter) => sum + chapter.wordCount, 0),
    0
  );
}

type WorkshopState = {
  projects: ProjectSummary[];
  activeProject?: ProjectSummary;
  volumes: VolumeSummary[];
  currentChapter?: ChapterDetail;
  currentWordCount: number;
  totalWordCount: number;
  todayStats?: WritingDailyStats;
  saveState: SaveState;
  loading: boolean;
  errorMessage?: string;
  loadProjects: (options?: { background?: boolean }) => Promise<void>;
  createProject: (input: { name: string; author?: string; description?: string; coverImage?: string | null }) => Promise<void>;
  openProject: (projectId: string, targetChapterId?: string) => Promise<void>;
  updateProject: (input: { projectId: string; name: string; author?: string; description?: string; coverImage?: string | null }) => Promise<void>;
  closeProject: () => void;
  deleteProject: (projectId: string) => Promise<void>;
  createVolume: () => Promise<void>;
  updateVolume: (volumeId: string, title: string) => Promise<void>;
  deleteVolume: (volumeId: string, strategy?: DeleteVolumeStrategy) => Promise<void>;
  splitVolumeAfterChapter: (chapterId: string, title?: string) => Promise<void>;
  reorderDirectory: (volumes: Array<{ volumeId: string; chapterIds: string[] }>) => Promise<void>;
  createChapter: (volumeId: string, title?: string, afterChapterId?: string) => Promise<void>;
  splitChapter: (input: SplitChapterInput) => Promise<void>;
  selectChapter: (chapterId: string) => Promise<void>;
  saveChapter: (contentJson: unknown, draftId?: string, activity?:Activity) => Promise<void>;
  updateChapterTitle: (chapterId: string, title: string) => Promise<void>;
  deleteChapter: (chapterId: string) => Promise<void>;
  loadTodayStats: () => Promise<void>;
  setSaveState: (saveState: SaveState) => void;
  setCurrentWordCount: (wordCount: number) => void;
  applyTextReplaceResult: (result: TextReplaceResult) => Promise<void>;
  applyBookProfileInfo: (info: BookProfileInfo) => void;
  clearError: () => void;
};

let selectionVersion = 0;

export const useWorkshopStore = create<WorkshopState>((set, get) => ({
  projects: [],
  volumes: [],
  currentWordCount: 0,
  totalWordCount: 0,
  saveState: 'idle',
  loading: false,

  loadProjects: async ({ background = false } = {}) => {
    // Refreshing after recovery must not unmount the shelf and its open dialogs.
    if (!background) set({ loading: true, errorMessage: undefined });
    try {
      const projects = ensureOk(await window.novelWorkshop.project.list());
      set({ projects });
    } catch (error) {
      set({ errorMessage: error instanceof Error ? error.message : '加载项目失败' });
    } finally {
      if (!background) set({ loading: false });
    }
  },

  createProject: async (input) => {
    set({ loading: true, errorMessage: undefined });
    try {
      const result = ensureOk(await window.novelWorkshop.project.create(input));
      const todayStats = ensureOk(await window.novelWorkshop.stats.today(result.project.id));
      set({
        activeProject: result.project,
        volumes: result.volumes,
        totalWordCount: result.project.totalWordCount,
        todayStats,
        loading: false,
        saveState: 'idle'
      });
      const chapterId = firstChapterId(result.volumes);
      if (chapterId) {
        await get().selectChapter(chapterId);
      }
      set({ projects: upsertProject(get().projects, result.project) });
    } catch (error) {
      if (!get().activeProject) void window.novelWorkshop.project.release();
      set({ errorMessage: error instanceof Error ? error.message : '创建项目失败', loading: false });
      throw error;
    }
  },

  openProject: async (projectId, targetChapterId) => {
    set({ loading: true, errorMessage: undefined });
    try {
      const result = ensureOk(await window.novelWorkshop.project.open(projectId));
      const todayStats = ensureOk(await window.novelWorkshop.stats.today(result.project.id));
      set({
        activeProject: result.project,
        volumes: result.volumes,
        totalWordCount: result.project.totalWordCount,
        todayStats,
        loading: false,
        saveState: 'idle'
      });
      const preferred = targetChapterId ?? lastChapter(projectId);
      const chapterId = findChapterSummary(result.volumes, preferred)?.id ?? firstChapterId(result.volumes);
      if (chapterId) {
        await get().selectChapter(chapterId);
      } else {
        set({ currentChapter: undefined, currentWordCount: 0 });
      }
    } catch (error) {
      if (!get().activeProject) void window.novelWorkshop.project.release();
      set({ errorMessage: error instanceof Error ? error.message : '打开项目失败', loading: false });
    }
  },

  updateProject: async (input) => {
    set({ errorMessage: undefined });
    try {
      const project = ensureOk(await window.novelWorkshop.project.update(input));
      const activeProject = get().activeProject;
      set({
        projects: upsertProject(get().projects, project),
        activeProject: activeProject?.id === project.id ? project : activeProject,
        totalWordCount: activeProject?.id === project.id ? project.totalWordCount : get().totalWordCount
      });
    } catch (error) {
      set({ errorMessage: error instanceof Error ? error.message : '更新项目失败' });
      throw error;
    }
  },

  closeProject: () => {
    void window.novelWorkshop.project.release();
    selectionVersion++;
    set({
      activeProject: undefined,
      volumes: [],
      currentChapter: undefined,
      currentWordCount: 0,
      totalWordCount: 0,
      todayStats: undefined,
      saveState: 'idle'
    });
  },

  deleteProject: async (projectId) => {
    set({ errorMessage: undefined });
    try {
      ensureOk(await window.novelWorkshop.project.delete(projectId));
      if (get().activeProject?.id === projectId) {
        get().closeProject();
      }
      await get().loadProjects();
    } catch (error) {
      set({ errorMessage: error instanceof Error ? error.message : '删除项目失败' });
      throw error;
    }
  },

  createVolume: async () => {
    const projectId = get().activeProject?.id;
    if (!projectId) return;
    try {
      const volume = ensureOk(await window.novelWorkshop.volume.create({ projectId }));
      const activeProject = get().activeProject;
      const nextActiveProject = activeProject
        ? {
            ...activeProject,
            volumeCount: activeProject.volumeCount + 1,
            updatedAt: volume.updatedAt
          }
        : undefined;
      set({
        activeProject: nextActiveProject,
        projects: nextActiveProject
          ? upsertProject(get().projects, nextActiveProject)
          : patchProject(get().projects, projectId, { updatedAt: volume.updatedAt }),
        volumes: [...get().volumes, { ...volume, chapters: [] }]
      });
    } catch (error) {
      set({ errorMessage: error instanceof Error ? error.message : '创建卷失败' });
    }
  },

  updateVolume: async (volumeId, title) => {
    const projectId = get().activeProject?.id;
    if (!projectId) return;
    try {
      const volume = ensureOk(await window.novelWorkshop.volume.update({ projectId, volumeId, title }));
      const activeProject = get().activeProject;
      const nextActiveProject = activeProject
        ? {
            ...activeProject,
            updatedAt: volume.updatedAt
          }
        : undefined;
      set({
        activeProject: nextActiveProject,
        projects: nextActiveProject
          ? upsertProject(get().projects, nextActiveProject)
          : patchProject(get().projects, projectId, { updatedAt: volume.updatedAt }),
        volumes: get().volumes.map((item) =>
          item.id === volumeId ? { ...volume, chapters: item.chapters ?? [] } : item
        )
      });
    } catch (error) {
      set({ errorMessage: error instanceof Error ? error.message : '更新卷失败' });
    }
  },

  deleteVolume: async (volumeId, strategy = 'deleteChapters') => {
    const projectId = get().activeProject?.id;
    if (!projectId) return;
    try {
      const result = ensureOk(await window.novelWorkshop.volume.delete({ projectId, volumeId, strategy }));
      const currentChapter = get().currentChapter;
      const currentSummary = findChapterSummary(result.volumes, currentChapter?.id);
      set({
        activeProject: result.project,
        projects: upsertProject(get().projects, result.project),
        volumes: result.volumes,
        totalWordCount: result.project.totalWordCount
      });

      if (currentChapter && currentSummary) {
        set({ currentChapter: { ...currentChapter, ...currentSummary } });
      } else {
        const nextChapterId = firstChapterId(result.volumes);
        if (nextChapterId) {
          await get().selectChapter(nextChapterId);
        } else {
          set({ currentChapter: undefined, currentWordCount: 0, saveState: 'idle' });
        }
      }
      await get().loadProjects();
    } catch (error) {
      set({ errorMessage: error instanceof Error ? error.message : '删除卷失败' });
    }
  },

  splitVolumeAfterChapter: async (chapterId, title) => {
    const projectId = get().activeProject?.id;
    if (!projectId) return;
    try {
      const result = ensureOk(await window.novelWorkshop.volume.splitAfterChapter({ projectId, chapterId, title }));
      const currentChapter = get().currentChapter;
      const currentSummary = findChapterSummary(result.volumes, currentChapter?.id);
      set({
        activeProject: result.project,
        projects: upsertProject(get().projects, result.project),
        volumes: result.volumes,
        totalWordCount: result.project.totalWordCount,
        currentChapter: currentChapter && currentSummary ? { ...currentChapter, ...currentSummary } : currentChapter
      });
    } catch (error) {
      set({ errorMessage: error instanceof Error ? error.message : '拆分卷失败' });
      throw error;
    }
  },

  reorderDirectory: async (volumes) => {
    const projectId = get().activeProject?.id;
    if (!projectId) return;
    try {
      const result = ensureOk(await window.novelWorkshop.volume.reorderDirectory({ projectId, volumes }));
      const currentChapter = get().currentChapter;
      const currentSummary = findChapterSummary(result.volumes, currentChapter?.id);
      set({
        activeProject: result.project,
        projects: upsertProject(get().projects, result.project),
        volumes: result.volumes,
        totalWordCount: result.project.totalWordCount,
        currentChapter: currentChapter && currentSummary ? { ...currentChapter, ...currentSummary } : currentChapter
      });
    } catch (error) {
      set({ errorMessage: error instanceof Error ? error.message : '保存目录顺序失败' });
      throw error;
    }
  },

  createChapter: async (volumeId, title, afterChapterId) => {
    const projectId = get().activeProject?.id;
    if (!projectId) return;
    try {
      const chapter = ensureOk(await window.novelWorkshop.chapter.create({ projectId, volumeId, title, afterChapterId }));
      const result = ensureOk(await window.novelWorkshop.project.open(projectId));
      set({
        activeProject: result.project,
        projects: upsertProject(get().projects, result.project),
        volumes: result.volumes,
        totalWordCount: result.project.totalWordCount
      });
      await get().selectChapter(chapter.id);
    } catch (error) {
      set({ errorMessage: error instanceof Error ? error.message : '创建章节失败' });
    }
  },

  splitChapter: async input => {
    const { activeProject, currentChapter, saveState } = get();
    if (activeProject?.id !== input.projectId || currentChapter?.id !== input.chapterId ||
        currentChapter.updatedAt !== input.updatedAt || saveState !== 'saved') {
      throw new Error('请先保存修改，再重新预览拆章');
    }
    const { first, second } = ensureOk(await window.novelWorkshop.chapter.split(input));
    if (get().activeProject?.id !== input.projectId) return;
    ++selectionVersion;
    const { contentJson, contentText, ...summary } = second;
    const volumes = get().volumes.map(volume => volume.id !== first.volumeId ? volume : {
      ...volume,
      chapters: volume.chapters?.flatMap(chapter => chapter.id === first.id ? [first, summary]
        : [chapter.sortOrder >= second.sortOrder ? { ...chapter, sortOrder: chapter.sortOrder + 1 } : chapter])
    });
    const project = { ...activeProject, chapterCount: activeProject.chapterCount + 1,
      totalWordCount: totalWordCountFromVolumes(volumes), updatedAt: second.updatedAt };
    set({ volumes, currentChapter: second, currentWordCount: second.wordCount, saveState: 'saved',
      activeProject: project, totalWordCount: project.totalWordCount, projects: upsertProject(get().projects, project) });
    rememberChapter(project.id, second.id);
  },

  selectChapter: async (chapterId) => {
    const request = ++selectionVersion;
    const projectId = get().activeProject?.id;
    if (!projectId) return;
    try {
      const chapter = ensureOk(await window.novelWorkshop.chapter.get({ projectId, chapterId }));
      if (request !== selectionVersion || get().activeProject?.id !== projectId) return;
      // A late read must not discard text typed while the target chapter was loading.
      if (get().saveState === 'dirty' || get().saveState === 'saving') {
        set({ errorMessage: '正文仍在修改，请保存后再切换章节' });
        return;
      }
      rememberChapter(projectId, chapterId);
      set({
        currentChapter: chapter,
        currentWordCount: chapter.wordCount,
        saveState: 'saved'
      });
    } catch (error) {
      if (request === selectionVersion) set({ errorMessage: error instanceof Error ? error.message : '打开章节失败' });
    }
  },

  saveChapter: async (contentJson, draftId, activity) => {
    const projectId = get().activeProject?.id;
    const chapterId = get().currentChapter?.id;
    if (!projectId || !chapterId) return;

    set({ saveState: 'saving' });
    try {
      const result = ensureOk(
        await window.novelWorkshop.chapter.updateContent({
          projectId,
          chapterId,
          contentJson,
          draftId, activity,
          clientUpdatedAt: new Date().toISOString()
        })
      );
      const currentChapter = get().currentChapter;
      if (get().activeProject?.id !== projectId || currentChapter?.id !== chapterId) return;
      const hasNewerInput = get().saveState === 'dirty';
      const nextCurrentChapter: ChapterDetail | undefined = currentChapter
        ? {
            ...currentChapter,
            ...result.chapter,
            contentJson,
            contentText: extractPlainText(contentJson)
          }
        : undefined;
      const activeProject = get().activeProject;
      const nextActiveProject = activeProject
        ? {
            ...activeProject,
            totalWordCount: result.totalWordCount,
            updatedAt: result.chapter.updatedAt
          }
        : undefined;
      set({
        activeProject: nextActiveProject,
        projects: nextActiveProject
          ? upsertProject(get().projects, nextActiveProject)
          : patchProject(get().projects, projectId, {
              totalWordCount: result.totalWordCount,
              updatedAt: result.chapter.updatedAt
            }),
        currentChapter: nextCurrentChapter,
        volumes: replaceChapter(get().volumes, result.chapter),
        totalWordCount: result.totalWordCount,
        todayStats: result.todayStats,
        currentWordCount: hasNewerInput ? get().currentWordCount : result.chapter.wordCount,
        saveState: hasNewerInput ? 'dirty' : 'saved',
        errorMessage: undefined
      });
    } catch (error) {
      set({ errorMessage: error instanceof Error ? error.message : '保存失败', saveState: 'failed' });
      throw error;
    }
  },

  updateChapterTitle: async (chapterId, title) => {
    const projectId = get().activeProject?.id;
    if (!projectId) return;
    try {
      const chapter = ensureOk(await window.novelWorkshop.chapter.updateMeta({ projectId, chapterId, title }));
      const currentChapter = get().currentChapter;
      const nextCurrentChapter: ChapterDetail | undefined =
        currentChapter?.id === chapter.id ? { ...currentChapter, ...chapter } : currentChapter;
      const activeProject = get().activeProject;
      const nextActiveProject = activeProject
        ? {
            ...activeProject,
            updatedAt: chapter.updatedAt
          }
        : undefined;
      set({
        activeProject: nextActiveProject,
        projects: nextActiveProject
          ? upsertProject(get().projects, nextActiveProject)
          : patchProject(get().projects, projectId, { updatedAt: chapter.updatedAt }),
        volumes: replaceChapter(get().volumes, chapter),
        currentChapter: nextCurrentChapter
      });
    } catch (error) {
      set({ errorMessage: error instanceof Error ? error.message : '更新章节失败' });
    }
  },

  deleteChapter: async (chapterId) => {
    const projectId = get().activeProject?.id;
    if (!projectId) return;
    try {
      ensureOk(await window.novelWorkshop.chapter.delete({ projectId, chapterId }));
      const volumes = get().volumes.map((volume) => ({
        ...volume,
        chapters: volume.chapters?.filter((chapter) => chapter.id !== chapterId) ?? []
      }));
      const totalWordCount = totalWordCountFromVolumes(volumes);
      const activeProject = get().activeProject;
      const nextUpdatedAt = new Date().toISOString();
      const nextActiveProject = activeProject
        ? {
            ...activeProject,
            totalWordCount,
            chapterCount: Math.max(0, activeProject.chapterCount - 1),
            updatedAt: nextUpdatedAt
          }
        : undefined;
      set({
        activeProject: nextActiveProject,
        projects: nextActiveProject
          ? upsertProject(get().projects, nextActiveProject)
          : patchProject(get().projects, projectId, { totalWordCount, updatedAt: nextUpdatedAt }),
        volumes,
        totalWordCount
      });

      if (get().currentChapter?.id === chapterId) {
        const nextChapterId = firstChapterId(volumes);
        if (nextChapterId) {
          await get().selectChapter(nextChapterId);
        } else {
          set({ currentChapter: undefined, currentWordCount: 0, saveState: 'idle' });
        }
      }
    } catch (error) {
      set({ errorMessage: error instanceof Error ? error.message : '删除章节失败' });
    }
  },

  loadTodayStats: async () => {
    const projectId = get().activeProject?.id;
    if (!projectId) return;
    try {
      const todayStats = ensureOk(await window.novelWorkshop.stats.today(projectId));
      set({ todayStats });
    } catch (error) {
      set({ errorMessage: error instanceof Error ? error.message : '加载今日统计失败' });
    }
  },

  setSaveState: (saveState) => set({ saveState }),
  setCurrentWordCount: (wordCount) => set({ currentWordCount: wordCount }),
  applyTextReplaceResult: async (result) => {
    const chapterById = new Map(result.chapters.map((chapter) => [chapter.id, chapter]));
    const activeProject = get().activeProject;
    const nextActiveProject = activeProject
      ? {
          ...activeProject,
          totalWordCount: result.totalWordCount,
          updatedAt: result.updatedAt
        }
      : undefined;
    set({
      activeProject: nextActiveProject,
      projects: nextActiveProject
        ? upsertProject(get().projects, nextActiveProject)
        : get().projects,
      volumes: get().volumes.map((volume) => ({
        ...volume,
        chapters: (volume.chapters ?? []).map(
          (chapter) => chapterById.get(chapter.id) ?? chapter
        )
      })),
      totalWordCount: result.totalWordCount,
      saveState: 'saved',
      errorMessage: undefined
    });

    const projectId = nextActiveProject?.id;
    const currentChapterId = get().currentChapter?.id;
    if (
      projectId &&
      currentChapterId &&
      result.updatedChapterIds.includes(currentChapterId)
    ) {
      const chapterResult = await window.novelWorkshop.chapter.get({
        projectId,
        chapterId: currentChapterId
      });
      if (chapterResult.ok) {
        set({
          currentChapter: chapterResult.data,
          currentWordCount: chapterResult.data.wordCount,
          saveState: 'saved'
        });
      } else {
        set({ errorMessage: chapterResult.error.message });
      }
    }

    await get().loadTodayStats();
  },
  applyBookProfileInfo: (info) => {
    const activeProject = get().activeProject;
    if (!activeProject || activeProject.id !== info.projectId) {
      return;
    }
    const project = {
      ...activeProject,
      name: info.name,
      author: info.author,
      description: info.description,
      coverImage: info.coverImage,
      updatedAt: info.updatedAt
    };
    set({
      activeProject: project,
      projects: upsertProject(get().projects, project)
    });
  },
  clearError: () => set({ errorMessage: undefined })
}));
