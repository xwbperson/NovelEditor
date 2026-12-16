import type { ApiResult } from './api';

export const ideaStates = { inbox: '待整理', developing: '构思中', used: '已采用', archived: '已归档' } as const;
export type IdeaState = keyof typeof ideaStates;
export type IdeaSource = {
  chapterId: string;
  chapterTitle: string;
  position: number;
  quote: string;
  offset: number;
};

export type Idea = {
  category?: string;
  related?: string[];
  id: string;
  title: string;
  content: string;
  tags: string[];
  state: IdeaState;
  starred: boolean;
  trashed: boolean;
  source?: IdeaSource;
  createdAt: string;
  updatedAt: string;
  revision: number;
};

export type IdeaInput = Omit<Idea, 'createdAt' | 'updatedAt'>;
export type IdeaScope = { projectId: string | null };
export type SaveIdea = IdeaScope & { idea: IdeaInput };
export type CopyIdea = { projectId: string; id: string; revision: number };
export type Goals = { daily: number; total: number };
export type WritingProgress = {
  goals: Goals;
  words: number;
  streak: number;
  days: { date: string; delta: number; saves: number }[];
};

export type CreationApi = {
  list: (scope: IdeaScope) => Promise<ApiResult<Idea[]>>;
  save: (input: SaveIdea) => Promise<ApiResult<Idea>>;
  copy: (input: CopyIdea) => Promise<ApiResult<Idea>>;
  progress: (projectId: string) => Promise<ApiResult<WritingProgress>>;
  goals: (input: Goals & { projectId: string }) => Promise<ApiResult<WritingProgress>>;
};
