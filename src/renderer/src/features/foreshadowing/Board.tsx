import { Progress } from 'antd';
import type {
  Foreshadowing,
  ForeshadowingType,
  ForeshadowingVisibility,
  ForeshadowingImportance,
  ForeshadowingStatus,
  ForeshadowingOccurrenceRole
} from '@shared/types/domain';
export type ChapterOption = {
  id: string;
  label: string;
  order: number;
  wordCount: number;
};

export const statusOptions: Array<{ value: ForeshadowingStatus; label: string }> = [
  { value: 'idea', label: '想法' },
  { value: 'pending', label: '待埋设' },
  { value: 'planted', label: '已埋设' },
  { value: 'developing', label: '推进中' },
  { value: 'pending_recovery', label: '待回收' },
  { value: 'recovered', label: '已回收' },
  { value: 'abandoned', label: '已废弃' }
];

export const statusMeta: Record<ForeshadowingStatus, { label: string; progress: number }> = {
  idea: { label: '想法', progress: 5 },
  pending: { label: '待埋设', progress: 15 },
  planted: { label: '已埋设', progress: 38 },
  developing: { label: '推进中', progress: 62 },
  pending_recovery: { label: '待回收', progress: 82 },
  recovered: { label: '已回收', progress: 100 },
  abandoned: { label: '已废弃', progress: 0 }
};

export const typeOptions: Array<{ value: ForeshadowingType; label: string }> = [
  { value: 'mystery', label: '谜团伏笔' },
  { value: 'character', label: '人物伏笔' },
  { value: 'item', label: '物品伏笔' },
  { value: 'world', label: '世界观伏笔' },
  { value: 'reversal', label: '反转伏笔' },
  { value: 'imagery', label: '意象伏笔' },
  { value: 'detail', label: '细节伏笔' },
  { value: 'other', label: '其他' }
];

export const typeLabels = Object.fromEntries(typeOptions.map((option) => [option.value, option.label])) as Record<
  ForeshadowingType,
  string
>;

export const importanceOptions: Array<{ value: ForeshadowingImportance; label: string }> = [
  { value: 'main', label: '主线' },
  { value: 'branch', label: '支线' },
  { value: 'detail', label: '细节' }
];

export const importanceLabels: Record<ForeshadowingImportance, string> = {
  main: '主线',
  branch: '支线',
  detail: '细节'
};

export const visibilityOptions: Array<{ value: ForeshadowingVisibility; label: string }> = [
  { value: 'hidden', label: '极隐蔽' },
  { value: 'subtle', label: '轻微暗示' },
  { value: 'normal', label: '普通暗示' },
  { value: 'obvious', label: '明显提示' }
];

export const occurrenceRoleOptions: Array<{ value: ForeshadowingOccurrenceRole; label: string }> = [
  { value: 'plant', label: '埋设' },
  { value: 'hint', label: '暗示' },
  { value: 'develop', label: '推进' },
  { value: 'reveal', label: '阶段揭示' },
  { value: 'recover', label: '最终回收' }
];

export const occurrenceRoleLabels: Record<ForeshadowingOccurrenceRole, string> = {
  plant: '埋设',
  hint: '暗示',
  develop: '推进',
  reveal: '阶段揭示',
  recover: '最终回收'
};

export function createOccurrenceId(): string {
  return globalThis.crypto?.randomUUID?.() ?? `occurrence-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

export function Stat({
  label,
  value,
  note,
  tone = 'default'
}: {
  label: string;
  value: number;
  note: string;
  tone?: 'default' | 'cyan' | 'warning' | 'success';
}): JSX.Element {
  return (
    <div className={`foreshadowing-stat tone-${tone}`}>
      <span>{label}</span>
      <strong>{value}</strong>
      <small>{note}</small>
    </div>
  );
}

export function ForeshadowingListItem({
  item,
  selected,
  chapterById,
  latestWrittenOrder,
  onClick
}: {
  item: Foreshadowing;
  selected: boolean;
  chapterById: Map<string, ChapterOption>;
  latestWrittenOrder: number;
  onClick: () => void;
}): JSX.Element {
  const risk = getRisk(item, chapterById, latestWrittenOrder);
  const lastOccurrence = [...item.occurrences].sort(
    (left, right) =>
      (chapterById.get(right.chapterId)?.order ?? -1) - (chapterById.get(left.chapterId)?.order ?? -1)
  )[0];

  return (
    <button
      className={`foreshadowing-list-card status-${item.status}${selected ? ' selected' : ''}`}
      type="button"
      onClick={onClick}
    >
      <div className="foreshadowing-list-title">
        <strong>{item.title}</strong>
        <span>{statusMeta[item.status].label}</span>
      </div>
      <p>{item.summary || item.description || '尚未补充伏笔说明'}</p>
      <div className="foreshadowing-list-tags">
        <span>{importanceLabels[item.importance]}</span>
        <span>{typeLabels[item.type]}</span>
        <span className={`risk-${risk.tone}`}>{risk.label}</span>
      </div>
      <div className="foreshadowing-list-foot">
        <span>
          最近：{lastOccurrence ? (chapterById.get(lastOccurrence.chapterId)?.label ?? '章节已删除') : '尚未出现'}
        </span>
        <Progress percent={statusMeta[item.status].progress} showInfo={false} size="small" />
      </div>
    </button>
  );
}

export function ForeshadowingBoard({
  items,
  onSelect
}: {
  items: Foreshadowing[];
  onSelect: (id: string) => void;
}): JSX.Element {
  const columns: Array<{ statuses: ForeshadowingStatus[]; label: string }> = [
    { statuses: ['idea', 'pending'], label: '准备埋设' },
    { statuses: ['planted'], label: '已经埋下' },
    { statuses: ['developing'], label: '持续推进' },
    { statuses: ['pending_recovery'], label: '等待回收' },
    { statuses: ['recovered', 'abandoned'], label: '已经结束' }
  ];

  return (
    <div className="foreshadowing-board">
      {columns.map((column) => {
        const columnItems = items.filter((item) => column.statuses.includes(item.status));
        return (
          <section key={column.label}>
            <header>
              <strong>{column.label}</strong>
              <span>{columnItems.length}</span>
            </header>
            <div>
              {columnItems.map((item) => (
                <button key={item.id} type="button" onClick={() => onSelect(item.id)}>
                  <span className={`foreshadowing-status-dot status-${item.status}`} />
                  <strong>{item.title}</strong>
                  <small>
                    {typeLabels[item.type]} · {importanceLabels[item.importance]}
                  </small>
                </button>
              ))}
              {columnItems.length === 0 ? <p>暂无伏笔</p> : null}
            </div>
          </section>
        );
      })}
    </div>
  );
}

export function getRisk(
  item: Foreshadowing,
  chapterById: Map<string, ChapterOption>,
  latestWrittenOrder: number
): { label: string; tone: 'none' | 'low' | 'warning' | 'danger' | 'success'; description: string } {
  if (item.status === 'recovered') {
    return { label: '已闭环', tone: 'success', description: '这条伏笔已经完成回收。' };
  }
  if (item.status === 'abandoned') {
    return { label: '已废弃', tone: 'none', description: '这条伏笔不会继续参与后续剧情。' };
  }
  if (!item.targetChapterId) {
    return { label: '未设目标', tone: 'none', description: '设置预计回收章节后，可以获得进度风险提示。' };
  }

  const target = chapterById.get(item.targetChapterId);
  if (!target) {
    return { label: '目标失效', tone: 'danger', description: '预计回收章节已不存在，请重新选择。' };
  }
  if (latestWrittenOrder < 0) {
    return { label: '尚未开写', tone: 'low', description: `计划在 ${target.label} 回收。` };
  }

  const gap = target.order - latestWrittenOrder;
  if (gap < 0) {
    return { label: '已经逾期', tone: 'danger', description: `已经写过计划回收位置 ${Math.abs(gap)} 章。` };
  }
  if (gap <= 3) {
    return { label: '接近回收', tone: 'warning', description: `距离计划回收位置还有 ${gap} 章。` };
  }
  return { label: '节奏正常', tone: 'low', description: `距离计划回收位置还有 ${gap} 章。` };
}
