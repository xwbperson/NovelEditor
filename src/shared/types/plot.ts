import type { ApiResult } from './api';
import type { IdeaSource } from './creation';

export const plotKinds = {
  line: '剧情线',
  chapter: '章节',
  outline: '大纲',
  timeline: '事件',
  character: '角色',
  foreshadowing: '伏笔',
  idea: '灵感'
};
export type Kind = keyof typeof plotKinds;
export type Ref = { kind: Kind; id: string };
export type Choice = Ref & { title: string; detail?: string };
export const lineKinds = ['主线', '成长线', '感情线', '宗门线', '暗线', '支线'];
export const levels = ['通用节点', '全书总纲', '分卷大纲', '剧情篇章', '章节细纲', '场景'];
export const stages = ['计划中', '进行中', '已完成', '已搁置'];
export type Line = {
  id: string;
  title: string;
  category: string;
  goal: string;
  opening: string;
  development: string;
  turn: string;
  climax: string;
  ending: string;
  archived: boolean;
  revision: number;
};
export type Beat = {
  lineId: string;
  chapterId: string;
  plan: string;
  actual: string;
  done: boolean;
  revision: number;
};
export type EventNotes = {
  id: string;
  cause: string;
  place: string;
  process: string;
  outcome: string;
  impact: string;
  stage: string;
};
export type Edge = { from: Ref; to: Ref; label?: string; anchor?: IdeaSource; snapshot?: string };
export type Plot = {
  lines: Line[];
  beats: Beat[];
  events: EventNotes[];
  choices: Choice[];
  edges: Edge[];
  planting: Record<string, string>;
  levels: Record<string, string>;
  anchors: Record<string, IdeaSource>;
  occurrences: { id: string; clue: string; chapter: string; role: string; note: string }[];
};
export const blankPlot: Plot = {
  lines: [],
  beats: [],
  events: [],
  choices: [],
  edges: [],
  planting: {},
  levels: {},
  anchors: {},
  occurrences: []
};
export type PlotAction =
  | { op: 'read' }
  | { op: 'line'; value: Line }
  | { op: 'remove'; id: string; revision: number }
  | { op: 'beat'; value: Beat; remove?: boolean }
  | { op: 'event'; value: EventNotes }
  | { op: 'plant'; clue: string; chapter?: string }
  | { op: 'anchor'; occurrence: string; source: IdeaSource }
  | { op: 'level'; id: string; level: string }
  | { op: 'moveEvent'; id: string; target: string; side: 'before' | 'after' }
  | { op: 'move'; id: string; target: string; side: 'before' | 'after' | 'inside' }
  | { op: 'link' | 'unlink'; edge: Edge }
  | {
      op: 'create';
      from: Ref;
      kind: 'outline' | 'chapter' | 'timeline' | 'foreshadowing';
      title: string;
      content: string;
      volume?: string;
      level?: string;
      parent?: string;
    };
export type PlotResult = { plot: Plot; created?: Ref };
export type PlotApi = {
  run: (input: PlotAction & { projectId: string }) => Promise<ApiResult<PlotResult>>;
};
export const same = (a: Ref, b: Ref) => a.kind === b.kind && a.id === b.id;
export function adjacent(edge: Edge, ref: Ref): Ref | undefined {
  return same(edge.from, ref) ? edge.to : same(edge.to, ref) ? edge.from : undefined;
}
