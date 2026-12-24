export type ProjectSummary = {
  draftCount?: number;
  storageError?: string;
  id: string;
  name: string;
  author: string;
  description: string;
  coverImage?: string | null;
  createdAt: string;
  updatedAt: string;
  projectPath: string;
  totalWordCount: number;
  volumeCount: number;
  chapterCount: number;
};

export type NovelWritingStatus = 'planning' | 'serializing' | 'paused' | 'completed' | 'abandoned';

export type BookProfileInfo = {
  projectId: string;
  name: string;
  author: string;
  description: string;
  coverImage?: string | null;
  novelType: string;
  tags: string[];
  synopsis: string;
  writingStatus: NovelWritingStatus;
  updatedAt: string;
};

export type WorldviewEntry = {
  id: string;
  projectId: string;
  categoryId: string;
  title: string;
  summary: string;
  content: string;
  tags: string[];
  authorNote: string;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
};

export type WorldviewCategory = {
  id: string;
  projectId: string;
  name: string;
  sortOrder: number;
  isBuiltin: boolean;
  createdAt: string;
  updatedAt: string;
  entries: WorldviewEntry[];
};

export type BookProfile = {
  info: BookProfileInfo;
  categories: WorldviewCategory[];
};

export type ProjectOpenResult = {
  project: ProjectSummary;
  volumes: VolumeSummary[];
};

export type TrashedProjectSummary = {
  trashId: string;
  projectId: string;
  name: string;
  author: string;
  deletedAt: string;
  totalWordCount: number;
  volumeCount: number;
  chapterCount: number;
};

export type AppSettings = {
  workspaceRoot: string;
  defaultWorkspaceRoot: string;
  projectRoot: string;
  dataRoot: string;
  backupExportRoot: string;
  defaultBackupExportRoot: string;
  autoBackupRoot: string;
  defaultAutoBackupRoot: string;
  autoBackupEnabled: boolean;
  autoBackupOnDailyFirstSave: boolean;
  autoBackupOnClose: boolean;
  autoBackupIntervalEnabled: boolean;
  autoBackupIntervalMinutes: number;
  autoBackupRetentionCount: number;
  closeBehavior: CloseBehavior;
};

export type CloseBehavior = 'quit' | 'minimizeToTray';

export type AutoBackupReason = 'dailyFirstSave' | 'close' | 'interval';

export type AutoBackupRecord = {
  projectId: string;
  reason: AutoBackupReason;
  finishedAt: string;
  durationMs: number;
} & (
  | { ok: true; filePath: string; bytes?: number; deleted: number }
  | { ok: false; error: string }
);

export type AutoBackupResult = {
  reason: AutoBackupReason;
  created: boolean;
  skippedReason?: 'disabled' | 'triggerDisabled' | 'alreadyBackedUpToday';
  filePath?: string;
  deletedOldBackupCount?: number;
};

export type VolumeSummary = {
  id: string;
  projectId: string;
  title: string;
  description: string;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
  chapters?: ChapterSummary[];
};

export type ChapterSummary = {
  id: string;
  projectId: string;
  volumeId: string;
  title: string;
  wordCount: number;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
  lastSavedAt?: string | null;
};

export type ChapterDetail = ChapterSummary & {
  contentJson: unknown;
  contentText: string;
};

export type ChapterSaveResult = {
  chapter: ChapterSummary;
  totalWordCount: number;
  todayStats: WritingDailyStats;
};

export type SaveState = 'idle' | 'dirty' | 'saving' | 'saved' | 'failed';

export type WritingDailyStats = {
  projectId: string;
  dateKey: string;
  wordDelta: number;
  saveCount: number;
  updatedAt?: string | null;
};

export type TiptapDoc = {
  type: 'doc';
  content?: unknown[];
};

export type OutlineStatus = 'idea' | 'planned' | 'writing' | 'done' | 'discarded';

export type OutlineNode = {
  id: string;
  projectId: string;
  parentId?: string | null;
  title: string;
  content: string;
  status: OutlineStatus;
  sortOrder: number;
  linkedChapterId?: string | null;
  linkedChapterIds?: string[];
  createdAt: string;
  updatedAt: string;
};

export type CharacterStatus = 'active' | 'hidden' | 'missing' | 'sealed' | 'dead' | 'left' | 'unknown';
export type CharacterRole = 'protagonist' | 'supporting' | 'antagonist' | 'mentor' | 'ally' | 'npc' | 'other';
export type CharacterTemplateType = 'general' | 'xianxia' | 'game' | 'scifi' | 'mystery' | 'urban' | 'custom';
export type CharacterAttributeType = 'text' | 'longText' | 'number' | 'tags';

export type CharacterAttribute = {
  id: string;
  name: string;
  value: string;
  valueType: CharacterAttributeType;
  sortOrder: number;
};

export type CharacterMilestone = {
  id: string;
  chapterId?: string | null;
  title: string;
  description: string;
  statusSnapshot: string;
  sortOrder: number;
};

export type CharacterRelation = {
  id: string;
  targetCharacterId: string;
  relationType: string;
  description: string;
  sortOrder: number;
};

export type IncomingCharacterRelation = {
  id: string;
  sourceCharacterId: string;
  relationType: string;
  description: string;
  sortOrder: number;
};

export type CharacterProfile = {
  id: string;
  projectId: string;
  name: string;
  alias: string;
  gender: string;
  race: string;
  faction: string;
  age: string;
  identity: string;
  roleType: CharacterRole;
  currentStage: string;
  region: string;
  tags: string[];
  personality: string;
  appearance: string;
  description: string;
  motivation: string;
  strengths: string;
  weaknesses: string;
  fear: string;
  obsession: string;
  values: string;
  secret: string;
  growthDirection: string;
  arcInitial: string;
  arcMiddle: string;
  arcFinal: string;
  authorNote: string;
  writingNote: string;
  templateType: CharacterTemplateType;
  templateData: Record<string, string>;
  status: CharacterStatus;
  avatarPath?: string | null;
  firstAppearanceChapterId?: string | null;
  exitChapterId?: string | null;
  attributes: CharacterAttribute[];
  milestones: CharacterMilestone[];
  relations: CharacterRelation[];
  incomingRelations: IncomingCharacterRelation[];
  linkedForeshadowingIds: string[];
  sortOrder: number;
  linkedChapterIds?: string[];
  createdAt: string;
  updatedAt: string;
};

export type TimelineLaneSide = 'main' | 'left' | 'right';

export type TimelineEvent = {
  id: string;
  projectId: string;
  title: string;
  storyTimeLabel: string;
  storyTimeSort: number;
  description: string;
  linkedChapterId?: string | null;
  linkedChapterIds?: string[];
  laneId: string;
  laneSide: TimelineLaneSide;
  laneOrder: number;
  laneName: string;
  anchorEventId?: string | null;
  returnEventId?: string | null;
  createdAt: string;
  updatedAt: string;
};

export type ForeshadowingStatus =
  | 'idea'
  | 'pending'
  | 'planted'
  | 'developing'
  | 'pending_recovery'
  | 'recovered'
  | 'abandoned';

export type ForeshadowingType =
  | 'mystery'
  | 'character'
  | 'item'
  | 'world'
  | 'reversal'
  | 'imagery'
  | 'detail'
  | 'other';

export type ForeshadowingImportance = 'main' | 'branch' | 'detail';
export type ForeshadowingVisibility = 'hidden' | 'subtle' | 'normal' | 'obvious';
export type ForeshadowingOccurrenceRole = 'plant' | 'hint' | 'develop' | 'reveal' | 'recover';

export type ForeshadowingOccurrence = {
  id: string;
  chapterId: string;
  role: ForeshadowingOccurrenceRole;
  note: string;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
};

export type Foreshadowing = {
  id: string;
  projectId: string;
  title: string;
  summary: string;
  description: string;
  type: ForeshadowingType;
  importance: ForeshadowingImportance;
  status: ForeshadowingStatus;
  visibility: ForeshadowingVisibility;
  surface: string;
  truth: string;
  misdirection: string;
  authorNote: string;
  targetChapterId?: string | null;
  occurrences: ForeshadowingOccurrence[];
  linkedCharacterIds: string[];
  createdAt: string;
  updatedAt: string;
};

export type ChapterContext = {
  chapterId: string;
  note: string;
  characters: CharacterProfile[];
  outlineNodes: OutlineNode[];
  timelineEvents: TimelineEvent[];
};

export type SearchResultType =
  | 'task'
  | 'line'
  | 'idea'
  | 'chapter'
  | 'note'
  | 'profile'
  | 'worldview'
  | 'outline'
  | 'character'
  | 'timeline'
  | 'foreshadowing';

export const SEARCH_PAGE_SIZE = 30;
export type SearchPageResult = { items: SearchResult[]; total: number; bodyHits: number };

export type SearchResult = {
  occurrence?: number;
  id: string;
  projectId: string;
  type: SearchResultType;
  title: string;
  subtitle: string;
  snippet: string;
  targetId: string;
  chapterId?: string;
  updatedAt: string;
};

export type TextReplaceChapterPreview = {
  chapterId: string;
  volumeId: string;
  volumeTitle: string;
  chapterTitle: string;
  matchCount: number;
  snippets: string[];
  updatedAt: string;
};

export type TextReplacePreview = {
  query: string;
  replacement: string;
  caseSensitive: boolean;
  totalMatches: number;
  chapters: TextReplaceChapterPreview[];
};

export type TextReplaceResult = {
  replacementCount: number;
  updatedChapterIds: string[];
  chapters: ChapterSummary[];
  totalWordCount: number;
  updatedAt: string;
};

export type CultivationLibraryMeta = {
  databasePath: string;
  migrationVersion: number;
};

export type CultivationRank = {
  id: string;
  rankName: string;
  region: string;
  rank: string;
  remark: string;
};

export type CultivationUser = {
  id: string;
  name: string;
  stage: string;
};

export type CultivationCustomField = {
  id: string;
  fieldName: string;
  fieldValue: string;
};

export type CultivationRelation = {
  id: string;
  left: string;
  relation: string;
  right: string;
};

export type CultivationStage = {
  id: string;
  name: string;
  realm: string;
  requirement: string;
  effect: string;
  bottleneck: string;
  breakthrough: string;
  remark: string;
  sortOrder: number;
};

export type CultivationMethodSummary = {
  id: string;
  name: string;
  description: string;
  type: string;
  status: string;
  system: string;
  grade: string;
  tags: string[];
  coverImage?: string | null;
  favorite: boolean;
  updatedAt: string;
};

export type CultivationMethodDetail = CultivationMethodSummary & {
  background: string;
  effects: string;
  sideEffects: string;
  acquisition: string;
  remark: string;
  creator: string;
  firstPractitioner: string;
  sect: string;
  family: string;
  region: string;
  heritageSystem: string;
  isLost: boolean;
  isDisabled: boolean;
  conditions: string[];
  ranks: CultivationRank[];
  relations: CultivationRelation[];
  users: CultivationUser[];
  customFields: CultivationCustomField[];
  stages: CultivationStage[];
  createdAt: string;
};

export type CultivationSystemLevel = {
  id: string;
  name: string;
  description: string;
  sortOrder: number;
};

export type CultivationSystem = {
  id: string;
  name: string;
  sortOrder: number;
  levels: CultivationSystemLevel[];
};
