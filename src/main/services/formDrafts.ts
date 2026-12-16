import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import type { FormDraft } from '../../shared/types/protection';
import { ensureDataRoot, readAppSettings } from '../app/paths';
import { writeJson, readJson } from '../app/jsonFile';
import { DomainError } from './errors';
const pattern = /^[0-9a-f-]{36}$/i;
function directory() {
  const dir = path.join(ensureDataRoot(), '表单草稿');
  if (fs.existsSync(dir) && fs.lstatSync(dir).isSymbolicLink())
    throw new DomainError('PATH_INVALID', '草稿目录不能是链接');
  return dir;
}
function file(id: string) {
  if (!pattern.test(id)) throw new DomainError('INVALID_INPUT', '草稿编号无效');
  const f = path.join(directory(), id + '.json');
  if (fs.existsSync(f) && fs.lstatSync(f).isSymbolicLink()) throw new Error('不能读取链接');
  return f;
}
function read(id: string) {
  const draft = readJson(file(id)) as FormDraft;
  if (draft?.id !== id || typeof draft.kind !== 'string' || typeof draft.time !== 'string' || !draft.data)
    throw new Error('草稿内容不完整');
  return draft;
}
export const formDrafts = {
  save(value: FormDraft) {
    writeJson(file(value.id), { ...value, time: new Date().toISOString() });
    return true;
  },
  list() {
    const dir = directory();
    if (!fs.existsSync(dir)) return [];
    return fs
      .readdirSync(dir)
      .filter((f) => f.endsWith('.json') && pattern.test(f.slice(0, -5)))
      .map((f) => read(f.slice(0, -5)))
      .sort((a, b) => b.time.localeCompare(a.time));
  },
  discard(id: string) {
    fs.rmSync(file(id), { force: true });
    return true;
  },
  copy(id: string) {
    const dest = path.join(readAppSettings().backupExportRoot, '资料草稿-' + randomUUID() + '.json');
    writeJson(dest, read(id));
    return dest;
  }
};
