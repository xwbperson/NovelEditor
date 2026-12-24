import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { readAppSettings, getProjectDbPath } from '../app/paths';
import { openProjectDatabase } from '../db/connection';
import { PROJECT_SCHEMA_VERSION } from '../db/migrate';
import type { ProjectService } from './ProjectService';
import { sanitizeFileName, writeExport, type ExportJob } from './exportJob';

export type ProjectExportResult = {
  projectId: string;
  fileName: string;
  filePath: string;
};

export type ProjectExportOptions = {
  directory: string;
  fileNamePrefix?: string;
};

export class ProjectExportService {
  private tail: Promise<void> = Promise.resolve();
  private pending = 0;
  constructor(
    private readonly projectService: ProjectService,
    private readonly execute: (job: ExportJob) => Promise<string> = writeExport
  ) {}
  get busy() {
    return this.pending > 0;
  }
  async idle() {
    while (this.pending) await this.tail;
  }

  exportProject(projectId: string) {
    return this.exportProjectTo(projectId, { directory: readAppSettings().backupExportRoot });
  }
  exportFullText(projectId: string) {
    return this.enqueue(projectId, { directory: readAppSettings().backupExportRoot }, 'text');
  }
  exportProjectTo(projectId: string, options: ProjectExportOptions) {
    return this.enqueue(projectId, options, 'zip');
  }
  private enqueue(projectId: string, options: ProjectExportOptions, kind: ExportJob['kind']) {
    this.pending++;
    const result = this.tail.then(() => this.publish(projectId, options, kind));
    this.tail = result
      .then(
        () => {},
        () => {}
      )
      .finally(() => {
        this.pending--;
      });
    return result;
  }
  private async publish(
    projectId: string,
    options: ProjectExportOptions,
    kind: ExportJob['kind']
  ): Promise<ProjectExportResult> {
    const projectPath = this.projectService.getProjectPathOrThrow(projectId);
    const directory = path.resolve(options.directory);
    fs.mkdirSync(directory, { recursive: true });
    const snapshot = path.join(directory, '.novel-workshop-' + randomUUID() + '.db');
    const partial = snapshot + '.partial';
    try {
      const db = openProjectDatabase(projectPath);
      try {
        if (kind === 'zip') await db.backup(snapshot);
      } finally {
        db.close();
      }
      const name = await this.execute({
        kind,
        projectId,
        projectPath,
        filePath: partial,
        database: kind === 'zip' ? snapshot : getProjectDbPath(projectPath),
        schemaVersion: PROJECT_SCHEMA_VERSION
      });
      const prefix = options.fileNamePrefix ? sanitizeFileName(options.fileNamePrefix) + '-' : '';
      const base =
        prefix +
        sanitizeFileName(name || '未命名作品') +
        (kind === 'text' ? '-全文-' : '-') +
        formatTimestamp(new Date());
      const filePath = createUniqueFilePath(directory, base, kind === 'zip' ? '.zip' : '.txt');
      fs.renameSync(partial, filePath);
      return { projectId, fileName: path.basename(filePath), filePath };
    } finally {
      for (const suffix of ['.partial', '', '-shm', '-wal', '-journal'])
        fs.rmSync(snapshot + suffix, { force: true });
    }
  }
}
function createUniqueFilePath(directory: string, baseName: string, extension: string): string {
  let suffix = 0;
  let candidate: string;

  do {
    candidate = path.join(directory, `${baseName}${suffix === 0 ? '' : `-${suffix}`}${extension}`);
    suffix += 1;
  } while (fs.existsSync(candidate));

  return candidate;
}

function formatTimestamp(date: Date): string {
  const parts = [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, '0'),
    String(date.getDate()).padStart(2, '0')
  ];
  const time = [
    String(date.getHours()).padStart(2, '0'),
    String(date.getMinutes()).padStart(2, '0'),
    String(date.getSeconds()).padStart(2, '0')
  ].join('');
  return `${parts.join('')}-${time}`;
}
