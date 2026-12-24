import { BrowserWindow, dialog } from 'electron';
import { getWorkspace } from './paths';
import type { WorkspaceAction } from './workspace';
import type { AppSettings } from '../../shared/types/domain';

export async function chooseWorkspace(useDefault: boolean, beforeChange: () => void): Promise<AppSettings> {
  const workspace = getWorkspace();
  const current = workspace.settings();
  const parent = BrowserWindow.getFocusedWindow();
  if (!parent) throw new Error('请从书架设置切换工作区');
  const target = useDefault ? current.defaultWorkspaceRoot : (await dialog.showOpenDialog(parent, {
    title: '选择已有工作区或空目录',
    defaultPath: current.workspaceRoot,
    properties: ['openDirectory', 'createDirectory']
  })).filePaths[0];
  if (!target) return current;
  const kind = workspace.inspect(target);
  if (kind === 'current') return current;
  const existing = kind === 'existing';
  const { response } = await dialog.showMessageBox(parent, {
    type: 'question',
    title: '切换工作区',
    message: existing ? '打开已有工作区？' : '如何使用这个空目录？',
    detail: target + '\n\n' + (existing
      ? '将加载该目录的作品、灵感收件箱、设置和回收站。当前工作区保留在原处。'
      : '复制会保留原目录，并带上作品、灵感收件箱、设置、回收站和默认位置的备份与导出文件。自选路径保持不变。新建空工作区使用默认设置。'),
    buttons: existing ? ['打开工作区', '取消'] : ['复制当前工作区', '新建空工作区', '取消'],
    defaultId: 0,
    cancelId: existing ? 1 : 2
  });
  if (response === (existing ? 1 : 2)) return current;
  const action: WorkspaceAction = existing ? 'open' : response === 0 ? 'copy' : 'new';
  beforeChange();
  return workspace.change(target, action);
}

// If an external disk disappeared, do not silently create a different library.
export async function startWorkspace(): Promise<boolean> {
  const workspace = getWorkspace();
  try {
    workspace.start();
    return true;
  } catch (error) {
    let reason = error;
    for (;;) {
      const result = await dialog.showMessageBox({
        type: 'warning', title: '打开工作区失败',
        message: '请检查磁盘连接，或选择其他工作区。',
        detail: String(reason),
        buttons: ['重试', '选择目录', '退出'], cancelId: 2
      });
      if (result.response === 2) return false;
      try {
        if (result.response === 0) workspace.start();
        else {
          const target = (await dialog.showOpenDialog({
            title: '选择已有工作区或空目录', properties: ['openDirectory', 'createDirectory']
          })).filePaths[0];
          if (!target) continue;
          workspace.change(target, workspace.inspect(target) === 'existing' ? 'open' : 'new');
        }
        return true;
      } catch (next) {
        reason = next;
      }
    }
  }
}
