import { contextBridge, ipcRenderer } from 'electron';
import type {
  ApiResult,
  AppSettings,
  AutoBackupResult,
  BookProfile,
  ChapterContext,
  ChapterIdInput,
  ChapterSaveResult,
  ChapterSummary,
  CharacterProfile,
  CreateCharacterInput,
  CreateChapterInput,
  CreateWorldviewCategoryInput,
  CreateWorldviewEntryInput,
  CreateOutlineNodeInput,
  CreateProjectInput,
  CreateTimelineEventInput,
  CreateVolumeInput,
  CultivationLibraryMeta,
  CultivationBackupResult,
  CultivationImportResult,
  CultivationMethodDetail,
  CultivationMethodSummary,
  CultivationSystem,
  DeleteCharacterInput,
  DeleteChapterInput,
  DeleteWorldviewCategoryInput,
  DeleteWorldviewEntryInput,
  DeleteOutlineNodeInput,
  DeleteTimelineEventInput,
  DeleteVolumeInput,
  CreateForeshadowingInput,
  DeleteForeshadowingInput,
  DeleteForeshadowingOccurrenceInput,
  Foreshadowing,
  GetChapterContextInput,
  ListChaptersByVolumeInput,
  ListCultivationMethodsInput,
  NovelWorkshopApi,
  OutlineNode,
  ProjectOpenResult,
  ProjectExportResult,
  ProjectImportResult,
  ProjectSummary,
  PreviewBookTextReplaceInput,
  ApplyBookTextReplaceInput,
  ReorderDirectoryInput,
  RunAutoBackupInput,
  SearchInput,
  SearchResult,
  TextReplacePreview,
  TextReplaceResult,
  SetAlwaysOnTopInput,
  SplitVolumeAfterChapterInput,
  TimelineEvent,
  TrashedProjectSummary,
  UpdateCharacterInput,
  UpdateChapterContentInput,
  UpdateChapterLinksInput,
  UpdateChapterMetaInput,
  UpdateChapterNoteInput,
  UpdateCultivationMethodInput,
  UpdateAppSettingsInput,
  UpdateBookProfileInfoInput,
  UpdateOutlineNodeInput,
  UpdateProjectInput,
  UpdateTimelineEventInput,
  UpdateVolumeInput,
  UpdateWorldviewEntryInput,
  UpdateForeshadowingInput,
  UpsertForeshadowingOccurrenceInput,
  VolumeSummary,
  WindowState,
  WindowCaptureResult,
  WritingDailyStats
} from '../shared/types/api';

function invoke<T>(channel: string, input?: unknown): Promise<ApiResult<T>> {
  return ipcRenderer.invoke(channel, input) as Promise<ApiResult<T>>;
}

// localStorage is shared by the two in-memory windows. Restore only this workspace's preferences.
const preferences = ipcRenderer.sendSync('preferences:read');
for (const key of preferences.keys) {
  const value = preferences.values[key];
  if (value === undefined) window.localStorage.removeItem(key);
  else window.localStorage.setItem(key, value);
}

const api: NovelWorkshopApi = {
  plot: { run: input => invoke('plot:run', input) },
  studio: {
    run: input => invoke('studio:run', input),
    merge: input => invoke('studio:merge', input),
    periods: id => invoke('studio:periods', id),
    organize: input => invoke('studio:organize', input),
    backup: () => invoke('studio:backup'),
    preview: () => invoke('studio:preview'),
    restore: input => invoke('studio:restore', input)
  },
  creation: {
    list: scope => invoke('creation:list', scope),
    save: input => invoke('creation:save', input),
    copy: input => invoke('creation:copy', input),
    progress: id => invoke('creation:progress', id),
    goals: input => invoke('creation:goals', input)
  },
  protection:{
    pin: input=>invoke('protection:pin',input),
    batches: input=>invoke('protection:batches',input),
    entries: input=>invoke('protection:entries',input),
    compare: input=>invoke('protection:compare',input),
    undo: input=>invoke('protection:undo',input),
    space: input=>invoke('protection:space',input),
    clean: input=>invoke('protection:clean',input),
    draft: input=>invoke('protection:draft',input),
    drafts: input=>invoke('protection:drafts',input),
    discard: input=>invoke('protection:discard',input),
    saveCopy: input=>invoke('protection:saveCopy',input),
    workspace: input=>invoke('protection:workspace',input),
  },
  recovery: {
    draft: input => invoke('recovery:draft', input),
    list: input => invoke('recovery:list', input),
    preview: input => invoke('recovery:preview', input),
    restore: input => invoke('recovery:restore', input),
    discard: input => invoke('recovery:discard', input),
    check: projectId => invoke('recovery:check', projectId)
  },
  app: {
    savePreference: (key, value) => {
      window.localStorage.setItem(key, value);
      ipcRenderer.send('preferences:change', preferences.root, key, value);
    },
    onCloseRequest: (callback) => {
      const listener = (): void => {
        void callback();
      };
      ipcRenderer.on('app:requestClose', listener);
      return () => ipcRenderer.removeListener('app:requestClose', listener);
    },
    closeCancelled: () => ipcRenderer.invoke('app:closeCancelled'),
    closeReady: async () => {
      await ipcRenderer.invoke('app:closeReady');
    },
    closeWorking: async () => {
      await ipcRenderer.invoke('app:closeWorking');
    },
    settings: () => invoke<AppSettings>('app:settings'),
    updateSettings: (input: UpdateAppSettingsInput) => invoke<AppSettings>('app:updateSettings', input),
    chooseWorkspace: (useDefault) => invoke<AppSettings>('app:chooseWorkspace', useDefault),
    chooseBackupExportRoot: () => invoke<AppSettings>('app:chooseBackupExportRoot'),
    chooseAutoBackupRoot: () => invoke<AppSettings>('app:chooseAutoBackupRoot'),
    openCultivationLibrary: () => invoke<{ opened: true }>('app:openCultivationLibrary'),
    windowState: () => invoke<WindowState>('app:windowState'),
    setAlwaysOnTop: (input: SetAlwaysOnTopInput) => invoke<WindowState>('app:setAlwaysOnTop', input),
    captureCurrentWindow: () => invoke<WindowCaptureResult>('app:captureCurrentWindow')
  },
  autoBackup: {
    history: id => invoke('autoBackup:history', id),
    latest: id=>invoke('autoBackup:latest',id),
    run: (input: RunAutoBackupInput) => invoke<AutoBackupResult>('autoBackup:run', input)
  },
  project: {
    list: () => invoke<ProjectSummary[]>('project:list'),
    create: (input: CreateProjectInput) => invoke<ProjectOpenResult>('project:create', input),
    open: (projectId: string) => invoke<ProjectOpenResult>('project:open', projectId),
    update: (input: UpdateProjectInput) => invoke<ProjectSummary>('project:update', input),
    delete: (projectId: string) => invoke<{ projectId: string }>('project:delete', projectId),
    export: (projectId: string) => invoke<ProjectExportResult>('project:export', projectId),
    exportText: (projectId: string) =>
      invoke<ProjectExportResult>('project:exportText', projectId),
    import: () => invoke<ProjectImportResult>('project:import'),
    listTrash: () => invoke<TrashedProjectSummary[]>('project:listTrash'),
    restore: (trashId: string) => invoke<ProjectSummary>('project:restore', trashId),
    deletePermanently: (trashId: string) =>
      invoke<{ trashId: string }>('project:deletePermanently', trashId),
    emptyTrash: () => invoke<{ deletedCount: number }>('project:emptyTrash')
  },
  bookProfile: {
    get: (projectId: string) => invoke<BookProfile>('bookProfile:get', projectId),
    updateInfo: (input: UpdateBookProfileInfoInput) =>
      invoke<BookProfile>('bookProfile:updateInfo', input),
    createCategory: (input: CreateWorldviewCategoryInput) =>
      invoke('bookProfile:createCategory', input),
    deleteCategory: (input: DeleteWorldviewCategoryInput) =>
      invoke<{ categoryId: string }>('bookProfile:deleteCategory', input),
    createEntry: (input: CreateWorldviewEntryInput) =>
      invoke('bookProfile:createEntry', input),
    updateEntry: (input: UpdateWorldviewEntryInput) =>
      invoke('bookProfile:updateEntry', input),
    deleteEntry: (input: DeleteWorldviewEntryInput) =>
      invoke<{ entryId: string }>('bookProfile:deleteEntry', input)
  },
  volume: {
    list: (projectId: string) => invoke<VolumeSummary[]>('volume:list', projectId),
    create: (input: CreateVolumeInput) => invoke<VolumeSummary>('volume:create', input),
    update: (input: UpdateVolumeInput) => invoke<VolumeSummary>('volume:update', input),
    delete: (input: DeleteVolumeInput) => invoke<ProjectOpenResult>('volume:delete', input),
    splitAfterChapter: (input: SplitVolumeAfterChapterInput) => invoke<ProjectOpenResult>('volume:splitAfterChapter', input),
    reorderDirectory: (input: ReorderDirectoryInput) => invoke<ProjectOpenResult>('volume:reorderDirectory', input)
  },
  chapter: {
    recent: (projectId) => invoke<ChapterSummary[]>('chapter:recent', projectId),
    listByVolume: (input: ListChaptersByVolumeInput) => invoke<ChapterSummary[]>('chapter:listByVolume', input),
    create: (input: CreateChapterInput) => invoke<ChapterSummary>('chapter:create', input),
    split: input => invoke('chapter:split', input),
    get: (input: ChapterIdInput) => invoke('chapter:get', input),
    updateContent: (input: UpdateChapterContentInput) => invoke<ChapterSaveResult>('chapter:updateContent', input),
    updateMeta: (input: UpdateChapterMetaInput) => invoke<ChapterSummary>('chapter:updateMeta', input),
    delete: (input: DeleteChapterInput) => invoke<{ chapterId: string }>('chapter:delete', input)
  },
  outline: {
    list: (projectId: string) => invoke<OutlineNode[]>('outline:list', projectId),
    create: (input: CreateOutlineNodeInput) => invoke<OutlineNode>('outline:create', input),
    update: (input: UpdateOutlineNodeInput) => invoke<OutlineNode>('outline:update', input),
    delete: (input: DeleteOutlineNodeInput) => invoke<{ nodeId: string }>('outline:delete', input)
  },
  character: {
    list: (projectId: string) => invoke<CharacterProfile[]>('character:list', projectId),
    create: (input: CreateCharacterInput) => invoke<CharacterProfile>('character:create', input),
    update: (input: UpdateCharacterInput) => invoke<CharacterProfile>('character:update', input),
    delete: (input: DeleteCharacterInput) => invoke<{ characterId: string }>('character:delete', input)
  },
  timeline: {
    list: (projectId: string) => invoke<TimelineEvent[]>('timeline:list', projectId),
    create: (input: CreateTimelineEventInput) => invoke<TimelineEvent>('timeline:create', input),
    update: (input: UpdateTimelineEventInput) => invoke<TimelineEvent>('timeline:update', input),
    delete: (input: DeleteTimelineEventInput) => invoke<{ eventId: string }>('timeline:delete', input)
  },
  foreshadowing: {
    list: (projectId: string) => invoke<Foreshadowing[]>('foreshadowing:list', projectId),
    create: (input: CreateForeshadowingInput) => invoke<Foreshadowing>('foreshadowing:create', input),
    update: (input: UpdateForeshadowingInput) => invoke<Foreshadowing>('foreshadowing:update', input),
    upsertOccurrence: (input: UpsertForeshadowingOccurrenceInput) =>
      invoke<Foreshadowing>('foreshadowing:upsertOccurrence', input),
    deleteOccurrence: (input: DeleteForeshadowingOccurrenceInput) =>
      invoke<Foreshadowing>('foreshadowing:deleteOccurrence', input),
    delete: (input: DeleteForeshadowingInput) =>
      invoke<{ foreshadowingId: string }>('foreshadowing:delete', input)
  },
  context: {
    get: (input: GetChapterContextInput) => invoke<ChapterContext>('context:get', input),
    updateNote: (input: UpdateChapterNoteInput) => invoke<{ content: string }>('context:updateNote', input),
    updateLinks: (input: UpdateChapterLinksInput) => invoke<ChapterContext>('context:updateLinks', input)
  },
  search: {
    page: input=>invoke('search:page',input),
    query: (input: SearchInput) => invoke<SearchResult[]>('search:query', input),
    previewTextReplace: (input: PreviewBookTextReplaceInput) =>
      invoke<TextReplacePreview>('search:previewTextReplace', input),
    applyTextReplace: (input: ApplyBookTextReplaceInput) =>
      invoke<TextReplaceResult>('search:applyTextReplace', input)
  },
  stats: {
    today: (projectId: string) => invoke<WritingDailyStats>('stats:today', projectId)
  },
  cultivation: {
    meta: () => invoke<CultivationLibraryMeta>('cultivation:meta'),
    list: (input?: ListCultivationMethodsInput) => invoke<CultivationMethodSummary[]>('cultivation:list', input),
    create: () => invoke<CultivationMethodDetail>('cultivation:create'),
    get: (methodId: string) => invoke<CultivationMethodDetail>('cultivation:get', methodId),
    update: (input: UpdateCultivationMethodInput) => invoke<CultivationMethodDetail>('cultivation:update', input),
    delete: (methodId: string) => invoke<{ methodId: string }>('cultivation:delete', methodId),
    listSystems: () => invoke<CultivationSystem[]>('cultivation:listSystems'),
    saveSystems: (input) => invoke<CultivationSystem[]>('cultivation:saveSystems', input),
    backup: () => invoke<CultivationBackupResult>('cultivation:backup'),
    import: () => invoke<CultivationImportResult>('cultivation:import')
  }
};

contextBridge.exposeInMainWorld('novelWorkshop', api);
