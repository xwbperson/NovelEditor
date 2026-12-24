export type ApiError = {
  code: string;
  message: string;
  details?: unknown;
};

export type ApiResult<T> =
  | { ok: true; data: T }
  | { ok: false; error: ApiError };

export type CreateProjectInput = {
  name: string;
  author?: string;
  description?: string;
  coverImage?: string | null;
};

export type DeleteProjectInput = {
  projectId: string;
};

export type ProjectExportResult = {
  projectId: string;
  fileName: string;
  filePath: string;
};

export type ProjectImportResult = {
  imported: boolean;
  project?: ProjectSummary;
};

export type UpdateProjectInput = {
  projectId: string;
  name: string;
  author?: string;
  description?: string;
  coverImage?: string | null;
};

export type UpdateBookProfileInfoInput = {
  projectId: string;
  name: string;
  author?: string;
  description?: string;
  coverImage?: string | null;
  novelType?: string;
  tags?: string[];
  synopsis?: string;
  writingStatus?: NovelWritingStatus;
};

export type CreateWorldviewCategoryInput = {
  projectId: string;
  name: string;
};

export type DeleteWorldviewCategoryInput = {
  projectId: string;
  categoryId: string;
};

export type CreateWorldviewEntryInput = {
  projectId: string;
  categoryId: string;
  title: string;
};

export type UpdateWorldviewEntryInput = {
  projectId: string;
  entryId: string;
  categoryId: string;
  title: string;
  summary?: string;
  content?: string;
  tags?: string[];
  authorNote?: string;
};

export type DeleteWorldviewEntryInput = {
  projectId: string;
  entryId: string;
};

export type UpdateAppSettingsInput = {
  backupExportRoot?: string;
  autoBackupRoot?: string;
  autoBackupEnabled?: boolean;
  autoBackupOnDailyFirstSave?: boolean;
  autoBackupOnClose?: boolean;
  autoBackupIntervalEnabled?: boolean;
  autoBackupIntervalMinutes?: number;
  autoBackupRetentionCount?: number;
  closeBehavior?: CloseBehavior;
};

export type RunAutoBackupInput = {
  projectId: string;
  reason: AutoBackupReason;
};

export type WindowState = {
  alwaysOnTop: boolean;
};

export type SetAlwaysOnTopInput = {
  alwaysOnTop: boolean;
};

export type WindowCaptureResult = {
  fileName: string;
  filePath: string;
  width: number;
  height: number;
};

export type ProjectIdInput = {
  projectId: string;
};

export type CreateVolumeInput = {
  projectId: string;
  title?: string;
};

export type UpdateVolumeInput = {
  projectId: string;
  volumeId: string;
  title: string;
  description?: string;
};

export type DeleteVolumeStrategy = 'deleteChapters' | 'moveChaptersToPreviousVolume';

export type DeleteVolumeInput = {
  projectId: string;
  volumeId: string;
  strategy?: DeleteVolumeStrategy;
};

export type DirectoryOrderVolumeInput = {
  volumeId: string;
  chapterIds: string[];
};

export type ReorderDirectoryInput = {
  projectId: string;
  volumes: DirectoryOrderVolumeInput[];
};

export type SplitVolumeAfterChapterInput = {
  projectId: string;
  chapterId: string;
  title?: string;
};

export type ListChaptersByVolumeInput = {
  projectId: string;
  volumeId: string;
};

export type CreateChapterInput = {
  projectId: string;
  volumeId: string;
  title?: string;
  afterChapterId?: string;
};

export type ChapterIdInput = {
  projectId: string;
  chapterId: string;
};

export type SplitChapterInput = ChapterIdInput & {
  point: import('../utils/splitChapter').SplitPoint;
  updatedAt: string;
  expectedContent: unknown;
  title?: string;
  copyLinks?: boolean;
};

export type UpdateChapterContentInput = {
  activity?: import('./studio').Activity;
  projectId: string;
  chapterId: string;
  contentJson: unknown;
  draftId?: string;
  clientUpdatedAt?: string;
};

export type UpdateChapterMetaInput = {
  projectId: string;
  chapterId: string;
  title: string;
};

export type DeleteChapterInput = {
  projectId: string;
  chapterId: string;
};

export type CreateOutlineNodeInput = {
  projectId: string;
  parentId?: string | null;
  afterNodeId?: string | null;
  title: string;
};

export type UpdateOutlineNodeInput = {
  projectId: string;
  nodeId: string;
  title: string;
  content?: string;
  status?: OutlineStatus;
  linkedChapterId?: string | null;
  linkedChapterIds?: string[];
};

export type DeleteOutlineNodeInput = {
  projectId: string;
  nodeId: string;
};

export type CreateCharacterInput = {
  projectId: string;
  name: string;
};

export type UpdateCharacterInput = {
  projectId: string;
  characterId: string;
  name: string;
  alias?: string;
  gender?: string;
  race?: string;
  faction?: string;
  age?: string;
  identity?: string;
  roleType?: CharacterRole;
  currentStage?: string;
  region?: string;
  tags?: string[];
  personality?: string;
  appearance?: string;
  description?: string;
  motivation?: string;
  strengths?: string;
  weaknesses?: string;
  fear?: string;
  obsession?: string;
  values?: string;
  secret?: string;
  growthDirection?: string;
  arcInitial?: string;
  arcMiddle?: string;
  arcFinal?: string;
  authorNote?: string;
  writingNote?: string;
  templateType?: CharacterTemplateType;
  templateData?: Record<string, string>;
  status?: CharacterStatus;
  avatarPath?: string | null;
  firstAppearanceChapterId?: string | null;
  exitChapterId?: string | null;
  attributes?: Array<{
    id?: string;
    name: string;
    value?: string;
    valueType?: CharacterAttributeType;
  }>;
  milestones?: Array<{
    id?: string;
    chapterId?: string | null;
    title: string;
    description?: string;
    statusSnapshot?: string;
  }>;
  relations?: Array<{
    id?: string;
    targetCharacterId: string;
    relationType: string;
    description?: string;
  }>;
  linkedForeshadowingIds?: string[];
};

export type DeleteCharacterInput = {
  projectId: string;
  characterId: string;
};

export type CreateTimelineEventInput = {
  projectId: string;
  title: string;
  afterEventId?: string | null;
  laneId?: string | null;
  laneSide?: TimelineLaneSide;
  laneOrder?: number;
  laneName?: string;
  anchorEventId?: string | null;
  returnEventId?: string | null;
};

export type UpdateTimelineEventInput = {
  projectId: string;
  eventId: string;
  title: string;
  storyTimeLabel?: string;
  storyTimeSort?: number;
  description?: string;
  linkedChapterId?: string | null;
  linkedChapterIds?: string[];
  laneId?: string | null;
  laneSide?: TimelineLaneSide;
  laneOrder?: number;
  laneName?: string;
  anchorEventId?: string | null;
  returnEventId?: string | null;
};

export type DeleteTimelineEventInput = {
  projectId: string;
  eventId: string;
};

export type CreateForeshadowingInput = {
  projectId: string;
  title: string;
};

export type UpdateForeshadowingInput = {
  projectId: string;
  foreshadowingId: string;
  title: string;
  summary?: string;
  description?: string;
  type?: ForeshadowingType;
  importance?: ForeshadowingImportance;
  status?: ForeshadowingStatus;
  visibility?: ForeshadowingVisibility;
  surface?: string;
  truth?: string;
  misdirection?: string;
  authorNote?: string;
  targetChapterId?: string | null;
  occurrences?: Array<{
    id?: string;
    chapterId: string;
    role: ForeshadowingOccurrenceRole;
    note?: string;
  }>;
};

export type DeleteForeshadowingInput = {
  projectId: string;
  foreshadowingId: string;
};

export type UpsertForeshadowingOccurrenceInput = {
  projectId: string;
  foreshadowingId: string;
  occurrenceId?: string;
  chapterId: string;
  role: ForeshadowingOccurrenceRole;
  note?: string;
};

export type DeleteForeshadowingOccurrenceInput = {
  projectId: string;
  foreshadowingId: string;
  occurrenceId: string;
};

export type GetChapterContextInput = {
  projectId: string;
  chapterId: string;
};

export type UpdateChapterNoteInput = {
  projectId: string;
  chapterId: string;
  content: string;
};

export type UpdateChapterLinksInput = {
  projectId: string;
  chapterId: string;
  characterIds?: string[];
  outlineNodeIds?: string[];
  timelineEventIds?: string[];
};

export type SearchInput = {
  projectId: string;
  query: string;
  scope?: SearchResultType | 'all';
};

export type PreviewBookTextReplaceInput = {
  projectId: string;
  query: string;
  replacement: string;
  caseSensitive?: boolean;
};

export type ApplyBookTextReplaceInput = PreviewBookTextReplaceInput & {
  selectedChapterIds?: string[];
  chapters: Array<{
    chapterId: string;
    updatedAt: string;
    matchCount: number;
  }>;
};

export type ListCultivationMethodsInput = {
  query?: string;
  type?: string;
  systemOrGrade?: string;
  tag?: string;
};

export type CultivationMethodIdInput = {
  methodId: string;
};

export type UpdateCultivationMethodInput = {
  method: CultivationMethodDetail;
};

export type SaveCultivationSystemsInput = {
  systems: CultivationSystem[];
};

export type CultivationBackupResult = {
  fileName: string;
  filePath: string;
};

export type CultivationImportResult = {
  imported: boolean;
  methodsAdded: number;
  methodsOverwritten: number;
  methodsSkipped: number;
  systemsAdded: number;
  systemsOverwritten: number;
  systemsSkipped: number;
  safetyBackupPath?: string;
};

export type NovelWorkshopApi = {
  protection: import('./protection').ProtectionApi;
  studio: import('./studio').StudioApi;
  plot: import('./plot').PlotApi;
  creation: import('./creation').CreationApi;
  recovery: import('./recovery').RecoveryApi;
  app: {
    savePreference: (key: string, value: string) => void;
    onCloseRequest: (callback: () => void | Promise<void>) => () => void;
    closeCancelled: () => Promise<void>;
    closeReady: () => Promise<void>;
    closeWorking: () => Promise<void>;
    settings: () => Promise<ApiResult<AppSettings>>;
    updateSettings: (input: UpdateAppSettingsInput) => Promise<ApiResult<AppSettings>>;
    chooseWorkspace: (useDefault?: boolean) => Promise<ApiResult<AppSettings>>;
    chooseBackupExportRoot: () => Promise<ApiResult<AppSettings>>;
    chooseAutoBackupRoot: () => Promise<ApiResult<AppSettings>>;
    openCultivationLibrary: () => Promise<ApiResult<{ opened: true }>>;
    windowState: () => Promise<ApiResult<WindowState>>;
    setAlwaysOnTop: (input: SetAlwaysOnTopInput) => Promise<ApiResult<WindowState>>;
    captureCurrentWindow: () => Promise<ApiResult<WindowCaptureResult>>;
  };
  autoBackup: {
    history: (projectId: string) => Promise<ApiResult<AutoBackupRecord[]>>;
    latest: (projectId:string)=>Promise<ApiResult<string|null>>;
    run: (input: RunAutoBackupInput) => Promise<ApiResult<AutoBackupResult>>;
  };
  project: {
    list: () => Promise<ApiResult<ProjectSummary[]>>;
    create: (input: CreateProjectInput) => Promise<ApiResult<ProjectOpenResult>>;
    open: (projectId: string) => Promise<ApiResult<ProjectOpenResult>>;
    update: (input: UpdateProjectInput) => Promise<ApiResult<ProjectSummary>>;
    delete: (projectId: string) => Promise<ApiResult<{ projectId: string }>>;
    export: (projectId: string) => Promise<ApiResult<ProjectExportResult>>;
    exportText: (projectId: string) => Promise<ApiResult<ProjectExportResult>>;
    import: () => Promise<ApiResult<ProjectImportResult>>;
    listTrash: () => Promise<ApiResult<TrashedProjectSummary[]>>;
    restore: (trashId: string) => Promise<ApiResult<ProjectSummary>>;
    deletePermanently: (trashId: string) => Promise<ApiResult<{ trashId: string }>>;
    emptyTrash: () => Promise<ApiResult<{ deletedCount: number }>>;
  };
  bookProfile: {
    get: (projectId: string) => Promise<ApiResult<BookProfile>>;
    updateInfo: (input: UpdateBookProfileInfoInput) => Promise<ApiResult<BookProfile>>;
    createCategory: (input: CreateWorldviewCategoryInput) => Promise<ApiResult<WorldviewCategory>>;
    deleteCategory: (input: DeleteWorldviewCategoryInput) => Promise<ApiResult<{ categoryId: string }>>;
    createEntry: (input: CreateWorldviewEntryInput) => Promise<ApiResult<WorldviewEntry>>;
    updateEntry: (input: UpdateWorldviewEntryInput) => Promise<ApiResult<WorldviewEntry>>;
    deleteEntry: (input: DeleteWorldviewEntryInput) => Promise<ApiResult<{ entryId: string }>>;
  };
  volume: {
    list: (projectId: string) => Promise<ApiResult<VolumeSummary[]>>;
    create: (input: CreateVolumeInput) => Promise<ApiResult<VolumeSummary>>;
    update: (input: UpdateVolumeInput) => Promise<ApiResult<VolumeSummary>>;
    delete: (input: DeleteVolumeInput) => Promise<ApiResult<ProjectOpenResult>>;
    splitAfterChapter: (input: SplitVolumeAfterChapterInput) => Promise<ApiResult<ProjectOpenResult>>;
    reorderDirectory: (input: ReorderDirectoryInput) => Promise<ApiResult<ProjectOpenResult>>;
  };
  chapter: {
    recent: (projectId: string) => Promise<ApiResult<ChapterSummary[]>>;
    listByVolume: (input: ListChaptersByVolumeInput) => Promise<ApiResult<ChapterSummary[]>>;
    create: (input: CreateChapterInput) => Promise<ApiResult<ChapterSummary>>;
    split: (input: SplitChapterInput) => Promise<ApiResult<{ first: ChapterSummary; second: ChapterDetail }>>;
    get: (input: ChapterIdInput) => Promise<ApiResult<ChapterDetail>>;
    updateContent: (input: UpdateChapterContentInput) => Promise<ApiResult<ChapterSaveResult>>;
    updateMeta: (input: UpdateChapterMetaInput) => Promise<ApiResult<ChapterSummary>>;
    delete: (input: DeleteChapterInput) => Promise<ApiResult<{ chapterId: string }>>;
  };
  outline: {
    list: (projectId: string) => Promise<ApiResult<OutlineNode[]>>;
    create: (input: CreateOutlineNodeInput) => Promise<ApiResult<OutlineNode>>;
    update: (input: UpdateOutlineNodeInput) => Promise<ApiResult<OutlineNode>>;
    delete: (input: DeleteOutlineNodeInput) => Promise<ApiResult<{ nodeId: string }>>;
  };
  character: {
    list: (projectId: string) => Promise<ApiResult<CharacterProfile[]>>;
    create: (input: CreateCharacterInput) => Promise<ApiResult<CharacterProfile>>;
    update: (input: UpdateCharacterInput) => Promise<ApiResult<CharacterProfile>>;
    delete: (input: DeleteCharacterInput) => Promise<ApiResult<{ characterId: string }>>;
  };
  timeline: {
    list: (projectId: string) => Promise<ApiResult<TimelineEvent[]>>;
    create: (input: CreateTimelineEventInput) => Promise<ApiResult<TimelineEvent>>;
    update: (input: UpdateTimelineEventInput) => Promise<ApiResult<TimelineEvent>>;
    delete: (input: DeleteTimelineEventInput) => Promise<ApiResult<{ eventId: string }>>;
  };
  foreshadowing: {
    list: (projectId: string) => Promise<ApiResult<Foreshadowing[]>>;
    create: (input: CreateForeshadowingInput) => Promise<ApiResult<Foreshadowing>>;
    update: (input: UpdateForeshadowingInput) => Promise<ApiResult<Foreshadowing>>;
    upsertOccurrence: (input: UpsertForeshadowingOccurrenceInput) => Promise<ApiResult<Foreshadowing>>;
    deleteOccurrence: (input: DeleteForeshadowingOccurrenceInput) => Promise<ApiResult<Foreshadowing>>;
    delete: (input: DeleteForeshadowingInput) => Promise<ApiResult<{ foreshadowingId: string }>>;
  };
  context: {
    get: (input: GetChapterContextInput) => Promise<ApiResult<ChapterContext>>;
    updateNote: (input: UpdateChapterNoteInput) => Promise<ApiResult<{ content: string }>>;
    updateLinks: (input: UpdateChapterLinksInput) => Promise<ApiResult<ChapterContext>>;
  };
  search: {
    page: (input: SearchInput & {page:number})=>Promise<ApiResult<import('./domain').SearchPageResult>>;
    query: (input: SearchInput) => Promise<ApiResult<SearchResult[]>>;
    previewTextReplace: (input: PreviewBookTextReplaceInput) => Promise<ApiResult<TextReplacePreview>>;
    applyTextReplace: (input: ApplyBookTextReplaceInput) => Promise<ApiResult<TextReplaceResult>>;
  };
  stats: {
    today: (projectId: string) => Promise<ApiResult<WritingDailyStats>>;
  };
  cultivation: {
    meta: () => Promise<ApiResult<CultivationLibraryMeta>>;
    list: (input?: ListCultivationMethodsInput) => Promise<ApiResult<CultivationMethodSummary[]>>;
    create: () => Promise<ApiResult<CultivationMethodDetail>>;
    get: (methodId: string) => Promise<ApiResult<CultivationMethodDetail>>;
    update: (input: UpdateCultivationMethodInput) => Promise<ApiResult<CultivationMethodDetail>>;
    delete: (methodId: string) => Promise<ApiResult<{ methodId: string }>>;
    listSystems: () => Promise<ApiResult<CultivationSystem[]>>;
    saveSystems: (input: SaveCultivationSystemsInput) => Promise<ApiResult<CultivationSystem[]>>;
    backup: () => Promise<ApiResult<CultivationBackupResult>>;
    import: () => Promise<ApiResult<CultivationImportResult>>;
  };
};

import type {
  AppSettings,
  AutoBackupReason,
  AutoBackupRecord,
  AutoBackupResult,
  BookProfile,
  BookProfileInfo,
  ChapterContext,
  ChapterDetail,
  ChapterSaveResult,
  ChapterSummary,
  CharacterProfile,
  CharacterAttribute,
  CharacterAttributeType,
  CharacterMilestone,
  IncomingCharacterRelation,
  CharacterRelation,
  CharacterRole,
  CharacterStatus,
  CharacterTemplateType,
  CloseBehavior,
  CultivationLibraryMeta,
  CultivationMethodDetail,
  CultivationMethodSummary,
  CultivationSystem,
  Foreshadowing,
  ForeshadowingImportance,
  ForeshadowingOccurrenceRole,
  ForeshadowingStatus,
  ForeshadowingType,
  ForeshadowingVisibility,
  OutlineNode,
  OutlineStatus,
  NovelWritingStatus,
  ProjectOpenResult,
  ProjectSummary,
  SearchResult,
  SearchResultType,
  TimelineEvent,
  TimelineLaneSide,
  TextReplacePreview,
  TextReplaceResult,
  TrashedProjectSummary,
  VolumeSummary,
  WritingDailyStats
  ,
  WorldviewCategory,
  WorldviewEntry
} from './domain';

export type {
  AppSettings,
  AutoBackupReason,
  AutoBackupRecord,
  AutoBackupResult,
  BookProfile,
  BookProfileInfo,
  ChapterContext,
  ChapterDetail,
  ChapterSaveResult,
  ChapterSummary,
  CharacterProfile,
  CharacterAttribute,
  CharacterAttributeType,
  CharacterMilestone,
  IncomingCharacterRelation,
  CharacterRelation,
  CharacterRole,
  CharacterStatus,
  CharacterTemplateType,
  CloseBehavior,
  CultivationLibraryMeta,
  CultivationMethodDetail,
  CultivationMethodSummary,
  CultivationSystem,
  Foreshadowing,
  ForeshadowingImportance,
  ForeshadowingOccurrenceRole,
  ForeshadowingStatus,
  ForeshadowingType,
  ForeshadowingVisibility,
  OutlineNode,
  OutlineStatus,
  NovelWritingStatus,
  ProjectOpenResult,
  ProjectSummary,
  SearchResult,
  SearchResultType,
  TimelineEvent,
  TimelineLaneSide,
  TextReplacePreview,
  TextReplaceResult,
  TrashedProjectSummary,
  VolumeSummary,
  WritingDailyStats,
  WorldviewCategory,
  WorldviewEntry
} from './domain';
