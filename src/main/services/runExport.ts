import path from 'node:path';
import { Worker } from 'node:worker_threads';
import type { ExportJob } from './exportJob';

export function runExport(job: ExportJob): Promise<string> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(path.join(__dirname, 'exportWorker.js'), { workerData: job });
    let reply: { name?: string; error?: string; code?: string } | undefined;
    let failure: Error | undefined;
    worker.once('message', (value) => {
      reply = value;
    });
    worker.once('error', (error) => {
      failure = error;
    });
    // Wait until the worker releases file handles before publishing or removing files on Windows.
    worker.once('exit', (code) => {
      if (failure) reject(failure);
      else if (reply?.error) reject(Object.assign(new Error(reply.error), { code: reply.code }));
      else if (code !== 0 || reply?.name === undefined) reject(new Error('导出任务异常结束，请重试'));
      else resolve(reply.name);
    });
  });
}
