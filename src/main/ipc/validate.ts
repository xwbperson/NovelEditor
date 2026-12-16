import { validProjectId } from '../app/workspace';
import { DomainError } from '../services/errors';

export type Rule =
  | 'unknown'
  | 'number'
  | 'string'
  | 'boolean'
  | 'undefined'
  | 'null'
  | { any: Rule[] }
  | { literal: string | number | boolean }
  | { array: Rule }
  | { fields: Record<string, Rule> };
declare const __IPC_INPUTS__: Record<string, Rule>;
function matches(rule: Rule, value: unknown): boolean {
  if (typeof rule === 'string')
    return (
      rule === 'unknown' ||
      (rule === 'null' ? value === null : rule === 'number' ? Number.isFinite(value) : typeof value === rule)
    );
  if ('any' in rule) return rule.any.some((r) => matches(r, value));
  if ('literal' in rule) return value === rule.literal;
  if ('array' in rule) return Array.isArray(value) && value.every((v) => matches(rule.array, v));
  return (
    !!value &&
    typeof value === 'object' &&
    !Array.isArray(value) &&
    Object.entries(rule.fields).every(([key, r]) => matches(r, (value as Record<string, unknown>)[key]))
  );
}
function validDocumentNode(node: unknown, depth = 0): boolean {
  if (!node || typeof node !== 'object' || depth > 100) return false;
  const { type, content, text, marks } = node as Record<string, unknown>;
  if (typeof type !== 'string' || !type || (type === 'text' && (typeof text !== 'string' || !text))) return false;
  if (marks !== undefined && (!Array.isArray(marks) || marks.some((m) => typeof m?.type !== 'string')))
    return false;
  return (
    content === undefined ||
    (Array.isArray(content) && content.every((child) => validDocumentNode(child, depth + 1)))
  );
}
export function validate(channel: string, input: unknown, rules = __IPC_INPUTS__) {
  const rule = rules[channel];
  const invalid = () => {
    throw new DomainError('INVALID_INPUT', '提交的数据格式不正确，请检查输入后重试。', { channel });
  };
  if (!rule || !matches(rule, input)) invalid();
  if (typeof input === 'string' && !channel.startsWith('cultivation:') && !validProjectId(input)) invalid();
  if (!input || typeof input !== 'object') return;
  const data = input as Record<string, unknown>;
  if (data.projectId != null && !validProjectId(data.projectId)) invalid();
  if (channel === 'app:updateSettings' && ('backupExportRoot' in data || 'autoBackupRoot' in data)) {
    // Renderer can reset to a known default. Other destinations come from the native picker.
    for (const k of ['backupExportRoot', 'autoBackupRoot']) if (data[k] !== undefined && data[k] !== '') invalid();
  }
  if (
    channel === 'volume:delete' &&
    data.strategy !== undefined &&
    !['deleteChapters', 'moveChaptersToPreviousVolume'].includes(String(data.strategy))
  )
    invalid();
  if (channel === 'chapter:updateContent' || channel === 'recovery:draft') {
    const doc = data.contentJson as { type?: string; content?: unknown[] };
    if (doc?.type !== 'doc' || !Array.isArray(doc.content) || !validDocumentNode(doc)) invalid();
  }
}
