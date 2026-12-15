import type { CharacterTemplateType } from '../types/domain';

export type CharacterTemplateField = {
  key: string;
  label: string;
  multiline?: boolean;
};

export type CharacterTemplateSection = {
  title: string;
  fields: CharacterTemplateField[];
};

export type CharacterTemplateDefinition = {
  value: CharacterTemplateType;
  label: string;
  description: string;
  sections: CharacterTemplateSection[];
};

export const CHARACTER_TEMPLATES: CharacterTemplateDefinition[] = [
  {
    value: 'general',
    label: '通用模板',
    description: '适合不依赖数值能力体系的角色。',
    sections: [
      {
        title: '能力与资源',
        fields: [
          { key: 'expertise', label: '擅长领域' },
          { key: 'resources', label: '掌握资源', multiline: true },
          { key: 'limitations', label: '能力限制', multiline: true }
        ]
      }
    ]
  },
  {
    value: 'xianxia',
    label: '修仙模板',
    description: '记录境界、体质、功法和修炼瓶颈。',
    sections: [
      {
        title: '境界与资质',
        fields: [
          { key: 'realm', label: '当前境界' },
          { key: 'spiritualRoot', label: '灵根' },
          { key: 'constitution', label: '体质 / 血脉' },
          { key: 'lifespan', label: '寿元' },
          { key: 'breakthrough', label: '突破条件', multiline: true },
          { key: 'bottleneck', label: '当前瓶颈', multiline: true }
        ]
      },
      {
        title: '功法与资源',
        fields: [
          { key: 'primaryMethod', label: '主修功法' },
          { key: 'secondaryMethod', label: '辅修功法' },
          { key: 'techniques', label: '神通 / 法术', multiline: true },
          { key: 'treasures', label: '法宝 / 丹药', multiline: true }
        ]
      }
    ]
  },
  {
    value: 'game',
    label: '游戏模板',
    description: '记录等级职业、属性、技能和装备。',
    sections: [
      {
        title: '等级与职业',
        fields: [
          { key: 'level', label: '等级' },
          { key: 'profession', label: '职业' },
          { key: 'subProfession', label: '副职业' },
          { key: 'combatPower', label: '战斗力' },
          { key: 'progression', label: '升级 / 转职方向', multiline: true }
        ]
      },
      {
        title: '技能与装备',
        fields: [
          { key: 'attributes', label: '核心属性', multiline: true },
          { key: 'skills', label: '技能', multiline: true },
          { key: 'equipment', label: '装备', multiline: true },
          { key: 'effects', label: 'Buff / Debuff', multiline: true }
        ]
      }
    ]
  },
  {
    value: 'scifi',
    label: '科幻模板',
    description: '记录改造、芯片、权限和失控风险。',
    sections: [
      {
        title: '科技状态',
        fields: [
          { key: 'permission', label: '权限等级' },
          { key: 'augmentation', label: '义体 / 基因改造' },
          { key: 'chip', label: '芯片 / AI' },
          { key: 'syncRate', label: '同步率' },
          { key: 'risk', label: '失控 / 污染风险' }
        ]
      },
      {
        title: '装备与载具',
        fields: [
          { key: 'technology', label: '核心科技', multiline: true },
          { key: 'equipment', label: '武器装备', multiline: true },
          { key: 'vehicle', label: '飞船 / 载具', multiline: true }
        ]
      }
    ]
  },
  {
    value: 'mystery',
    label: '悬疑模板',
    description: '记录嫌疑、证词、秘密与线索。',
    sections: [
      {
        title: '调查视角',
        fields: [
          { key: 'suspicion', label: '嫌疑等级' },
          { key: 'credibility', label: '可信度' },
          { key: 'alibi', label: '不在场证明', multiline: true },
          { key: 'testimonyConflict', label: '证词矛盾', multiline: true },
          { key: 'heldClues', label: '持有线索', multiline: true },
          { key: 'hiddenTruth', label: '隐藏秘密', multiline: true }
        ]
      }
    ]
  },
  {
    value: 'urban',
    label: '都市模板',
    description: '记录职业、家庭、资源和现实压力。',
    sections: [
      {
        title: '现实身份',
        fields: [
          { key: 'occupation', label: '职业' },
          { key: 'socialIdentity', label: '社会身份' },
          { key: 'familyBackground', label: '家庭背景', multiline: true },
          { key: 'network', label: '人脉资源', multiline: true },
          { key: 'careerGoal', label: '事业目标', multiline: true },
          { key: 'pressure', label: '现实压力 / 隐藏问题', multiline: true }
        ]
      }
    ]
  },
  {
    value: 'custom',
    label: '自定义模板',
    description: '题材能力字段由下方自定义字段维护。',
    sections: []
  }
];

export function getCharacterTemplate(type: CharacterTemplateType): CharacterTemplateDefinition {
  return CHARACTER_TEMPLATES.find((template) => template.value === type) ?? CHARACTER_TEMPLATES[0]!;
}
