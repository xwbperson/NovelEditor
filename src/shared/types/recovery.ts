import type { ApiResult, UpdateChapterContentInput } from './api';
import type { ProjectSummary } from './domain';

export type RecoveryKind = 'version' | 'draft' | 'trash' | 'backup' | 'upgrade' | 'manual';
export type RecoveryRef = { projectId: string; kind: RecoveryKind; id: string };
export type RecoveryItem = {
  kind: RecoveryKind;
  id: string;
  title: string;
  createdAt: string;
  reason: string;
  chapterId?: string;
  words?: number;
  pinned?:boolean;
  bytes?: number;
};
export type RecoveryPreview = {
  text: string;
  current: string;
  currentWords: number;
  revision: string;
  conflict: boolean;
};
export type CheckResult = { label: string; ok: boolean; detail: string };
export type DraftInput = UpdateChapterContentInput & {
  draftId: string;
  baseUpdatedAt: string;
  sequence?: number;
  patch?: { from: number; remove: number };
};
export type RecoveryApi = {
  draft: (input: DraftInput) => Promise<ApiResult<boolean>>;
  list: (input: { projectId: string; chapterId?: string; filesOnly?: boolean }) => Promise<ApiResult<RecoveryItem[]>>;
  preview: (input: RecoveryRef) => Promise<ApiResult<RecoveryPreview>>;
  restore: (input: RecoveryRef & { revision?: string; asCopy?: boolean }) => Promise<ApiResult<{ chapterId?: string; copy?: ProjectSummary }>>;
  discard: (input: RecoveryRef) => Promise<ApiResult<boolean>>;
  check: (projectId: string) => Promise<ApiResult<CheckResult[]>>;
};
