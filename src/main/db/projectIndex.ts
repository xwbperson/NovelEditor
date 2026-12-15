import fs from 'node:fs';
import { getProjectIndexPath, getProjectPath } from '../app/paths';
import { readJson, writeJson } from '../app/jsonFile';
import { validProjectId } from '../app/workspace';

export type ProjectIndexRecord = {
  id: string;
  projectPath: string;
  createdAt: string;
  updatedAt: string;
};

function isRecord(value: unknown): value is ProjectIndexRecord {
  if (!value || typeof value !== 'object') {
    return false;
  }

  const candidate = value as ProjectIndexRecord;
  return (
    validProjectId(candidate.id) &&
    typeof candidate.projectPath === 'string' &&
    typeof candidate.createdAt === 'string' &&
    typeof candidate.updatedAt === 'string'
  );
}

export function readProjectIndex(): ProjectIndexRecord[] {
  const indexPath = getProjectIndexPath();
  if (!fs.existsSync(indexPath)) {
    return [];
  }

  const parsed = readJson(indexPath);
  if (!Array.isArray(parsed) || !parsed.every(isRecord)) {
    throw new Error('作品索引损坏，已停止写入：' + indexPath);
  }
  return parsed.map(record => ({ ...record, projectPath: getProjectPath(record.id) }));
}

export function writeProjectIndex(records: ProjectIndexRecord[]): void {
  writeJson(getProjectIndexPath(), records.map(record => ({ ...record, projectPath: record.id })));
}

export function upsertProjectIndex(record: ProjectIndexRecord): void {
  const records = readProjectIndex().filter((item) => item.id !== record.id);
  records.unshift(record);
  writeProjectIndex(records);
}

export function removeProjectIndex(projectId: string): ProjectIndexRecord | undefined {
  const records = readProjectIndex();
  const existing = records.find((item) => item.id === projectId);
  writeProjectIndex(records.filter((item) => item.id !== projectId));
  return existing;
}

export function findProjectIndex(projectId: string): ProjectIndexRecord | undefined {
  return readProjectIndex().find((item) => item.id === projectId);
}
