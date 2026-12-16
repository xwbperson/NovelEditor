import type { ApiResult } from './api';

export type Batch = {
  id: string;
  created: string;
  query: string;
  replacement: string;
  count: number;
  remaining: number;
};
export type BatchEntry = {
  id: string;
  title: string;
  before: number;
  after: number;
  current: number | null;
  status: '可撤销' | '已撤销' | '后续有修改' | '章节已移除';
};
export type Compared = { original: string; applied: string; current: string };
export type SpacePlan = {
  sizes: Record<string, number>;
  candidates: {
    id: string;
    kind: '历史版本' | '回收站' | '替换批次';
    name: string;
    bytes: number;
    date: string;
  }[];
  pinned: number;
  token: string;
};
export type FormDraft = {
  id: string;
  projectId: string | null;
  kind: string;
  target: string;
  data: Record<string, unknown>;
  time: string;
};
export type WorkspaceReport = {
  root: string;
  files: number;
  bytes: number;
  books: { name: string; chapters: number; words: number }[];
  inbox: number;
  library: boolean;
  preferences: boolean;
  external: string[];
  media: number;
};
type Call<T, R> = (input: T) => Promise<ApiResult<R>>;
export interface ProtectionApi {
  pin: Call<{ projectId: string; version?: string; chapter?: string; pin: boolean }, string>;
  batches: Call<string, Batch[]>;
  entries: Call<{ projectId: string; batch: string }, BatchEntry[]>;
  compare: Call<{ projectId: string; batch: string; chapter: string }, Compared>;
  undo: Call<{ projectId: string; batch: string; ids: string[] }, number>;
  space: Call<string, SpacePlan>;
  clean: Call<{ projectId: string; token: string; ids: string[] }, number>;
  draft: Call<FormDraft, boolean>;
  drafts: Call<void, FormDraft[]>;
  discard: Call<string, boolean>;
  saveCopy: Call<string, string>;
  workspace: Call<'backup' | 'verify' | 'restore', WorkspaceReport | null>;
}
