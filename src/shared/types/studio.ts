import type { ApiResult } from './api';
import type { Idea, IdeaInput, IdeaSource } from './creation';

export const phases = ['待写', '草稿', '初稿', '修订中', '定稿'] as const;
export const flags = ['重点', '待重写', '存在问题'];
export type Phase = (typeof phases)[number];
export type Mark = {
  id: string;
  kind: '书签' | '批注' | '待处理';
  text: string;
  anchor: IdeaSource;
  context: string;
  detached?: boolean;
  originalQuote?: string;
  nearby?: { before: string; after: string; inline: number };
};
export type Plan = {
  memo?: string;
  phase: Phase;
  summary: string;
  goal: string;
  scenes: string;
  target: number;
  flags: string[];
  marks: Mark[];
  revision: number;
};
export const emptyPlan: Plan = {
  phase: '待写',
  summary: '',
  goal: '',
  scenes: '',
  target: 0,
  flags: [],
  marks: [],
  revision: 0
};
export const taskStates = ['待处理', '进行中', '完成', '搁置'] as const;
export type Task = {
  id: string;
  title: string;
  notes: string;
  state: (typeof taskStates)[number];
  chapters: string[];
  characters: string[];
  lines: string[];
  clues: string[];
  ideas: string[];
  revision: number;
  updatedAt: string;
};
export type Studio = { plans: Record<string, Plan>; tasks: Task[] };
export type Operation =
  | { op: 'read' }
  | { op: 'plan'; chapter: string; value: Plan }
  | { op: 'task'; value: Task }
  | { op: 'batch'; ids: string[]; phase?: Phase; volume?: string; index?: number; order: string[] };
export type Merge = {
  projectId: string;
  first: string;
  second: string;
  keep: string;
  title: string;
  revision?: string;
};
export type MergePreview = {
  blocked: boolean;
  revision: string;
  rows: { name: string; note: string; words: number; excerpt: string; links: string[] }[];
  warnings: string[];
};
export type Activity = { added: number; removed: number; pasted: number; replaced: number; ms: number };
export const zeroActivity: Activity = { added: 0, removed: 0, pasted: 0, replaced: 0, ms: 0 };
export type Day = { date: string; net: number; saves: number; activity: Activity | null };
export type InboxReview = { token: string; entries: { item: Idea; local?: Idea }[] };
export type StudioApi = {
  run: (input: Operation & { projectId: string }) => Promise<ApiResult<Studio>>;
  merge: (input: Merge) => Promise<ApiResult<MergePreview>>;
  periods: (projectId: string) => Promise<ApiResult<Day[]>>;
  organize: (input: { projectId: string | null; items: IdeaInput[] }) => Promise<ApiResult<Idea[]>>;
  backup: () => Promise<ApiResult<string>>;
  preview: () => Promise<ApiResult<InboxReview | null>>;
  restore: (input: { token: string; ids: string[] }) => Promise<ApiResult<number>>;
};
