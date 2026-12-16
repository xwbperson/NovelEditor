import { dialog } from 'electron';
import { readAppSettings } from '../app/paths';
import { RevisionService } from '../services/RevisionService';
import { formDrafts } from '../services/formDrafts';
import { backupWorkspace, inspectArchive } from '../services/workspaceArchive';
import type { ProjectService } from '../services/ProjectService';
import type { ProtectionApi } from '../../shared/types/protection';
import type { ApiResult } from '../../shared/types/api';

async function choose(title: string, empty = false) {
  const result = await dialog.showOpenDialog({
    title,
    properties: empty ? ['openDirectory', 'createDirectory'] : ['openDirectory']
  });
  return result.canceled ? undefined : result.filePaths[0];
}
type Endpoints = {
  [K in keyof ProtectionApi]: (
    input: Parameters<ProtectionApi[K]>[0]
  ) => ReturnType<ProtectionApi[K]> extends Promise<ApiResult<infer R>> ? R | Promise<R> : never;
};
export function protectionHandlers(projects: ProjectService, ready: () => void): Endpoints {
  const service = new RevisionService(projects);
  return {
    pin: (v) => service.pin(v),
    batches: (v) => service.batches(v),
    entries: (v) => service.entries(v),
    compare: (v) => service.compare(v),
    undo: (v) => service.undo(v),
    space: (v) => service.space(v),
    clean: (v) => service.clean(v),
    draft: formDrafts.save,
    drafts: formDrafts.list,
    discard: formDrafts.discard,
    saveCopy: formDrafts.copy,
    workspace: async (action) => {
      const backup = action === 'backup';
      const source = await choose(
        backup ? '选择空目录存放整套工作区备份' : '选择包含工作区清单的备份目录',
        backup
      );
      if (!source) return null;
      const target = action === 'restore' ? await choose('选择空目录试恢复，不切换当前工作区', true) : undefined;
      if (action === 'restore' && !target) return null;
      ready();
      const settings = readAppSettings();
      return backup ? backupWorkspace(settings, source) : inspectArchive(source, settings.workspaceRoot, target);
    }
  };
}
