import type {
  ChapterDetail,
  ChapterSummary,
  CharacterProfile,
  CharacterRole,
  CharacterStatus,
  CharacterTemplateType,
  OutlineNode,
  OutlineStatus,
  ProjectSummary,
  TimelineEvent,
  VolumeSummary
} from '../../shared/types/domain';

type ProjectRow = {
  id: string;
  name: string;
  author?: string | null;
  description: string;
  cover_image?: string | null;
  created_at: string;
  updated_at: string;
  total_word_count: number;
  volume_count: number;
  chapter_count: number;
};

type VolumeRow = {
  id: string;
  project_id: string;
  title: string;
  description: string;
  sort_order: number;
  created_at: string;
  updated_at: string;
};

// Directory views must not load the full text or TipTap JSON of every chapter.
export const CHAPTER_SUMMARY_COLUMNS =
  'id, project_id, volume_id, title, word_count, sort_order, created_at, updated_at, last_saved_at';

type ChapterRow = {
  id: string;
  project_id: string;
  volume_id: string;
  title: string;
  content_json?: string;
  content_text?: string;
  word_count: number;
  sort_order: number;
  created_at: string;
  updated_at: string;
  last_saved_at?: string | null;
};

type OutlineNodeRow = {
  id: string;
  project_id: string;
  parent_id?: string | null;
  title: string;
  content: string;
  status: OutlineStatus;
  sort_order: number;
  linked_chapter_id?: string | null;
  created_at: string;
  updated_at: string;
};

type CharacterRow = {
  id: string;
  project_id: string;
  name: string;
  alias: string;
  gender: string;
  race: string;
  faction: string;
  age?: string | null;
  identity?: string | null;
  role_type?: string | null;
  current_stage?: string | null;
  region?: string | null;
  tags_json?: string | null;
  personality: string;
  appearance: string;
  description: string;
  motivation?: string | null;
  strengths?: string | null;
  weaknesses?: string | null;
  fear?: string | null;
  obsession?: string | null;
  values_text?: string | null;
  secret?: string | null;
  growth_direction?: string | null;
  arc_initial?: string | null;
  arc_middle?: string | null;
  arc_final?: string | null;
  author_note?: string | null;
  writing_note?: string | null;
  template_type?: string | null;
  template_data_json?: string | null;
  status: CharacterStatus;
  avatar_path?: string | null;
  first_appearance_chapter_id?: string | null;
  exit_chapter_id?: string | null;
  sort_order: number;
  created_at: string;
  updated_at: string;
};

type TimelineEventRow = {
  id: string;
  project_id: string;
  title: string;
  story_time_label: string;
  story_time_sort: number;
  description: string;
  linked_chapter_id?: string | null;
  lane_id?: string | null;
  lane_side?: string | null;
  lane_order?: number | null;
  lane_name?: string | null;
  anchor_event_id?: string | null;
  return_event_id?: string | null;
  created_at: string;
  updated_at: string;
};

export function mapProject(row: ProjectRow, projectPath: string): ProjectSummary {
  return {
    id: row.id,
    name: row.name,
    author: row.author ?? '',
    description: row.description,
    coverImage: row.cover_image ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    projectPath,
    totalWordCount: Number(row.total_word_count ?? 0),
    volumeCount: Number(row.volume_count ?? 0),
    chapterCount: Number(row.chapter_count ?? 0)
  };
}

export function mapVolume(row: VolumeRow): VolumeSummary {
  return {
    id: row.id,
    projectId: row.project_id,
    title: row.title,
    description: row.description,
    sortOrder: row.sort_order,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}

export function mapChapter(row: ChapterRow): ChapterSummary {
  return {
    id: row.id,
    projectId: row.project_id,
    volumeId: row.volume_id,
    title: row.title,
    wordCount: Number(row.word_count ?? 0),
    sortOrder: row.sort_order,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    lastSavedAt: row.last_saved_at ?? null
  };
}

export function mapChapterDetail(row: ChapterRow): ChapterDetail {
  let contentJson: unknown = {};
  if (typeof row.content_json === 'string' && row.content_json.length > 0) {
    try {
      contentJson = JSON.parse(row.content_json) as unknown;
    } catch {
      contentJson = {};
    }
  }

  return {
    ...mapChapter(row),
    contentJson,
    contentText: row.content_text ?? ''
  };
}

export function mapOutlineNode(row: OutlineNodeRow): OutlineNode {
  return {
    id: row.id,
    projectId: row.project_id,
    parentId: row.parent_id ?? null,
    title: row.title,
    content: row.content,
    status: row.status,
    sortOrder: row.sort_order,
    linkedChapterId: row.linked_chapter_id ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}

export function mapCharacter(row: CharacterRow): CharacterProfile {
  return {
    id: row.id,
    projectId: row.project_id,
    name: row.name,
    alias: row.alias,
    gender: row.gender,
    race: row.race,
    faction: row.faction,
    age: row.age ?? '',
    identity: row.identity ?? '',
    roleType: normalizeCharacterRole(row.role_type),
    currentStage: row.current_stage ?? '',
    region: row.region ?? '',
    tags: parseStringArray(row.tags_json),
    personality: row.personality,
    appearance: row.appearance,
    description: row.description,
    motivation: row.motivation ?? '',
    strengths: row.strengths ?? '',
    weaknesses: row.weaknesses ?? '',
    fear: row.fear ?? '',
    obsession: row.obsession ?? '',
    values: row.values_text ?? '',
    secret: row.secret ?? '',
    growthDirection: row.growth_direction ?? '',
    arcInitial: row.arc_initial ?? '',
    arcMiddle: row.arc_middle ?? '',
    arcFinal: row.arc_final ?? '',
    authorNote: row.author_note ?? '',
    writingNote: row.writing_note ?? '',
    templateType: normalizeCharacterTemplate(row.template_type),
    templateData: parseStringRecord(row.template_data_json),
    status: row.status,
    avatarPath: row.avatar_path ?? null,
    firstAppearanceChapterId: row.first_appearance_chapter_id ?? null,
    exitChapterId: row.exit_chapter_id ?? null,
    attributes: [],
    milestones: [],
    relations: [],
    incomingRelations: [],
    linkedForeshadowingIds: [],
    sortOrder: row.sort_order,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}

function parseStringArray(value: string | null | undefined): string[] {
  try {
    const parsed = JSON.parse(value ?? '[]') as unknown;
    return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === 'string') : [];
  } catch {
    return [];
  }
}

function parseStringRecord(value: string | null | undefined): Record<string, string> {
  try {
    const parsed = JSON.parse(value ?? '{}') as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return {};
    }
    return Object.fromEntries(
      Object.entries(parsed).filter((entry): entry is [string, string] => typeof entry[1] === 'string')
    );
  } catch {
    return {};
  }
}

function normalizeCharacterRole(value: string | null | undefined): CharacterRole {
  return value === 'protagonist' ||
    value === 'supporting' ||
    value === 'antagonist' ||
    value === 'mentor' ||
    value === 'ally' ||
    value === 'npc' ||
    value === 'other'
    ? value
    : 'supporting';
}

function normalizeCharacterTemplate(value: string | null | undefined): CharacterTemplateType {
  return value === 'general' ||
    value === 'xianxia' ||
    value === 'game' ||
    value === 'scifi' ||
    value === 'mystery' ||
    value === 'urban' ||
    value === 'custom'
    ? value
    : 'general';
}

export function mapTimelineEvent(row: TimelineEventRow): TimelineEvent {
  return {
    id: row.id,
    projectId: row.project_id,
    title: row.title,
    storyTimeLabel: row.story_time_label,
    storyTimeSort: row.story_time_sort,
    description: row.description,
    linkedChapterId: row.linked_chapter_id ?? null,
    laneId: row.lane_id ?? 'main',
    laneSide: row.lane_side === 'left' || row.lane_side === 'right' ? row.lane_side : 'main',
    laneOrder: Number(row.lane_order ?? 0),
    laneName: row.lane_name ?? '',
    anchorEventId: row.anchor_event_id ?? null,
    returnEventId: row.return_event_id ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}
