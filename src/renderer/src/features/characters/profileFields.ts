import { CHARACTER_TEMPLATES } from '@shared/config/characterTemplates';
import type { CharacterAttributeType, CharacterRole, CharacterStatus, CharacterTemplateType } from '@shared/types/domain';

export type CharacterTab = 'profile' | 'template' | 'growth' | 'relations' | 'references' | 'notes';

export type ChapterOption = {
  id: string;
  label: string;
  order: number;
};

export type MilestoneDraft = {
  chapterId?: string;
  title: string;
  description: string;
  statusSnapshot: string;
};

export type RelationDraft = {
  targetCharacterId?: string;
  relationType: string;
  description: string;
};

export type AttributeDraft = {
  name: string;
  value: string;
  valueType: CharacterAttributeType;
};

export const statusOptions: Array<{ value: CharacterStatus; label: string }> = [
  { value: 'active', label: '活跃 / 存活' },
  { value: 'hidden', label: '隐藏身份' },
  { value: 'missing', label: '失踪' },
  { value: 'sealed', label: '封印 / 受限' },
  { value: 'dead', label: '死亡' },
  { value: 'left', label: '离场' },
  { value: 'unknown', label: '未知' }
];

export const statusLabels = Object.fromEntries(statusOptions.map((option) => [option.value, option.label])) as Record<
  CharacterStatus,
  string
>;

export const roleOptions: Array<{ value: CharacterRole; label: string }> = [
  { value: 'protagonist', label: '主角' },
  { value: 'supporting', label: '重要配角' },
  { value: 'antagonist', label: '反派' },
  { value: 'mentor', label: '导师' },
  { value: 'ally', label: '盟友 / 队友' },
  { value: 'npc', label: '次要角色' },
  { value: 'other', label: '其他' }
];

export const roleLabels = Object.fromEntries(roleOptions.map((option) => [option.value, option.label])) as Record<
  CharacterRole,
  string
>;

export const templateLabels = Object.fromEntries(
  CHARACTER_TEMPLATES.map((template) => [template.value, template.label])
) as Record<CharacterTemplateType, string>;

export const attributeTypeOptions: Array<{ value: CharacterAttributeType; label: string }> = [
  { value: 'text', label: '文本' },
  { value: 'longText', label: '长文本' },
  { value: 'number', label: '数字' },
  { value: 'tags', label: '标签' }
];
