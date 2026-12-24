import { parentPort, workerData } from 'node:worker_threads';
import { writeExport, type ExportJob } from './services/exportJob';

// Exit after one export so large SQLite/ZIP buffers do not survive in an idle process.
writeExport(workerData as ExportJob).then(
  (name) => parentPort!.postMessage({ name }),
  (error: NodeJS.ErrnoException) => parentPort!.postMessage({ error: error.message, code: error.code })
);
