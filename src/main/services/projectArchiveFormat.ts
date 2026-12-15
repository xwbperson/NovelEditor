export const PROJECT_EXPORT_FORMAT = 'novel-workshop-project-export';
export const PROJECT_EXPORT_VERSION = 2;
export const SUPPORTED_PROJECT_EXPORT_VERSIONS = new Set([1, PROJECT_EXPORT_VERSION]);

export const PROJECT_DATABASE_ENTRY_PATH = '数据库/project.db';
export const PROJECT_MEDIA_ENTRY_PREFIX = '媒体/';

export const PROJECT_EXPORT_REQUIRED_TABLES = [
  'projects',
  'volumes',
  'chapters',
  'worldview_categories',
  'worldview_entries',
  'characters',
  'character_attributes',
  'character_milestones',
  'character_relationships',
  'character_foreshadowings',
  'foreshadowings',
  'foreshadowing_occurrences'
] as const;

export const PROJECT_EXPORT_COUNT_TABLES = {
  volumes: 'volumes',
  chapters: 'chapters',
  worldviewCategories: 'worldview_categories',
  worldviewEntries: 'worldview_entries',
  characters: 'characters',
  characterAttributes: 'character_attributes',
  characterMilestones: 'character_milestones',
  characterRelationships: 'character_relationships',
  characterForeshadowings: 'character_foreshadowings',
  foreshadowings: 'foreshadowings',
  foreshadowingOccurrences: 'foreshadowing_occurrences'
} as const;

export type ProjectExportCountKey = keyof typeof PROJECT_EXPORT_COUNT_TABLES;
