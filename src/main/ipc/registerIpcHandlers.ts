import {validate} from './validate';
import {protectionHandlers} from './protection';
import { StudioService } from '../services/StudioService';
import { PlotService } from '../services/PlotService';
import { CreationService } from '../services/CreationService';
import { RecoveryService } from '../services/RecoveryService';
import { BrowserWindow, dialog, ipcMain } from 'electron';
import type { OpenDialogOptions } from 'electron';
import type { ApiResult } from '../../shared/types/api';
import { readAppSettings, writeAppSettings } from '../app/paths';
import { CloseLifecycleCoordinator } from '../app/closeLifecycle';
import { registerPreferences } from '../app/preferences';
import { chooseWorkspace } from '../app/workspaceDialog';
import { isCultivationWindowOpen, openCultivationLibraryWindow } from '../app/toolWindows';
import { captureWindow } from '../app/windowCapture';
import { ChapterService } from '../services/ChapterService';
import { ChapterContextService } from '../services/ChapterContextService';
import { AutoBackupService } from '../services/AutoBackupService';
import { BookProfileService } from '../services/BookProfileService';
import { CharacterService } from '../services/CharacterService';
import { CultivationLibraryService } from '../services/CultivationLibraryService';
import { CultivationBackupService } from '../services/CultivationBackupService';
import { CultivationImportService } from '../services/CultivationImportService';
import { ForeshadowingService } from '../services/ForeshadowingService';
import { fail, ok } from '../services/errors';
import { OutlineService } from '../services/OutlineService';
import { ProjectService } from '../services/ProjectService';
import { ProjectExportService } from '../services/ProjectExportService';
import { ProjectImportService } from '../services/ProjectImportService';
import { SearchService } from '../services/SearchService';
import { TimelineService } from '../services/TimelineService';
import { TextReplaceService } from '../services/TextReplaceService';
import { VolumeService } from '../services/VolumeService';
import { WritingStatsService } from '../services/WritingStatsService';

type Handler<TInput, TOutput> = (input: TInput) => TOutput | Promise<TOutput>;

let pendingOperations = 0;

function handle<TInput, TOutput>(channel: string, handler: Handler<TInput, TOutput>): void {
  ipcMain.handle(channel, async (_event, input: TInput): Promise<ApiResult<TOutput>> => {
    pendingOperations++;
    try {
      validate(channel,input);
      const data = await handler(input);
      return ok(data);
    } catch (error) {
      return fail(error);
    } finally {
      pendingOperations--;
    }
  });
}

export type IpcRuntime = {
  backupLastActiveProjectOnClose: () => Promise<void>;
};

export function registerIpcHandlers(): IpcRuntime {
  const projectService = new ProjectService();
  const projectExportService = new ProjectExportService(projectService);
  const autoBackupService = new AutoBackupService(projectExportService);
  const projectImportService = new ProjectImportService(projectService);
  const plot = new PlotService(projectService);
  handle('plot:run', input => plot.run(input as Parameters<PlotService['run']>[0]));
  const creation = new CreationService(projectService);
  const studio = new StudioService(projectService);
  handle('studio:run',input=>studio.run(input as Parameters<StudioService['run']>[0]));
  handle('studio:merge',input=>studio.merge(input as Parameters<StudioService['merge']>[0]));
  handle('studio:periods',id=>studio.periods(id as string));
  handle('studio:organize',input=>creation.organize(input as Parameters<CreationService['organize']>[0]));
  handle('studio:backup',()=>creation.backup());
  handle('studio:preview',async()=>{
    const picked=await dialog.showOpenDialog({title:'选择灵感收件箱备份',defaultPath:readAppSettings().backupExportRoot,
      properties:['openFile'],filters:[{name:'灵感备份',extensions:['json']}]});
    return picked.canceled||!picked.filePaths[0]?null:creation.preview(picked.filePaths[0]);
  });
  handle('studio:restore',input=>creation.restore(input as Parameters<CreationService['restore']>[0]));
  handle('creation:list', input => creation.list(input as Parameters<CreationService['list']>[0]));
  handle('creation:save', input => creation.save(input as Parameters<CreationService['save']>[0]));
  handle('creation:copy', input => creation.copy(input as Parameters<CreationService['copy']>[0]));
  handle('creation:progress', id => creation.progress(id as string));
  handle('creation:goals', input => creation.goals(input as Parameters<CreationService['goals']>[0]));
  const recovery = new RecoveryService(projectService, projectImportService);
  handle('recovery:draft', input => recovery.draft(input as Parameters<RecoveryService['draft']>[0]));
  handle('recovery:list', input => {
    const request = input as Parameters<RecoveryService['list']>[0];
    return request.filesOnly ? recovery.files(request.projectId) : recovery.list(request);
  });
  handle('recovery:preview', input => recovery.preview(input as Parameters<RecoveryService['preview']>[0]));
  handle('recovery:restore', input => recovery.restore(input as Parameters<RecoveryService['restore']>[0]));
  handle('recovery:discard', input => recovery.discard(input as Parameters<RecoveryService['discard']>[0]));
  handle('recovery:check', projectId => recovery.check(projectId as string));
  const volumeService = new VolumeService(projectService);
  const chapterService = new ChapterService(projectService);
  const chapterContextService = new ChapterContextService(projectService);
  const bookProfileService = new BookProfileService(projectService);
  const outlineService = new OutlineService(projectService);
  const characterService = new CharacterService(projectService);
  const timelineService = new TimelineService(projectService);
  const foreshadowingService = new ForeshadowingService(projectService);
  const searchService = new SearchService(projectService);
  const textReplaceService = new TextReplaceService(projectService);
  const writingStatsService = new WritingStatsService(projectService);
  const cultivationLibraryService = new CultivationLibraryService();
  const cultivationBackupService = new CultivationBackupService();
  const cultivationImportService = new CultivationImportService(cultivationBackupService);
  let lastActiveProjectId: string | undefined;
  const flushPreferences = registerPreferences();
  const ensureIdle=()=>{
    flushPreferences();
    if(isCultivationWindowOpen())throw new Error('请保存并关闭功法大全后再操作工作区');
    if(pendingOperations>1||autoBackupService.busy)throw new Error('正在处理其他任务，请稍后再操作工作区');
  };
  for(const [key,action] of Object.entries(protectionHandlers(projectService,ensureIdle))){
    handle('protection:'+key,input=>action(input as never) as unknown)
  }

  handle('project:list', () => projectService.list());
  handle('project:create', (input) => {
    const result = projectService.create(input as never);
    lastActiveProjectId = result.project.id;
    return result;
  });
  handle('project:open', (projectId) => {
    const id = projectId as string;
    const result = projectService.open(id);
    lastActiveProjectId = id;
    return result;
  });
  handle('project:update', (input) => projectService.update(input as never));
  handle('project:delete', (projectId) => {
    const id = projectId as string;
    const result = projectService.delete(id);
    if (lastActiveProjectId === id) {
      lastActiveProjectId = undefined;
    }
    return result;
  });
  handle('project:export', (projectId) => projectExportService.exportProject(projectId as string));
  handle('project:exportText', (projectId) =>
    projectExportService.exportFullText(projectId as string)
  );
  handle('project:listTrash', () => projectService.listTrash());
  handle('project:restore', (trashId) => projectService.restore(trashId as string));
  handle('project:deletePermanently', (trashId) => projectService.deletePermanently(trashId as string));
  handle('project:emptyTrash', () => projectService.emptyTrash());
  handle('project:import', async () => {
    const settings = readAppSettings();
    const focusedWindow = BrowserWindow.getFocusedWindow();
    const dialogOptions: OpenDialogOptions = {
      title: '导入小说工坊项目',
      defaultPath: settings.backupExportRoot,
      properties: ['openFile'],
      filters: [
        { name: '小说工坊项目导出包', extensions: ['zip'] },
        { name: '所有文件', extensions: ['*'] }
      ]
    };
    const result = focusedWindow
      ? await dialog.showOpenDialog(focusedWindow, dialogOptions)
      : await dialog.showOpenDialog(dialogOptions);

    if (result.canceled || !result.filePaths[0]) {
      return { imported: false as const };
    }

    const project = await projectImportService.importProject(result.filePaths[0]);
    return { imported: true as const, project };
  });
  handle('autoBackup:history', id => autoBackupService.history(id as string));
  handle('autoBackup:latest',id=>autoBackupService.latest(id as string));
  handle('autoBackup:run', (input) => {
    const value = input as { projectId: string; reason: 'dailyFirstSave' | 'close' | 'interval' };
    lastActiveProjectId = value.projectId;
    return autoBackupService.run(value.projectId, value.reason);
  });

  handle('bookProfile:get', (projectId) => bookProfileService.get(projectId as string));
  handle('bookProfile:updateInfo', (input) => bookProfileService.updateInfo(input as never));
  handle('bookProfile:createCategory', (input) => bookProfileService.createCategory(input as never));
  handle('bookProfile:deleteCategory', (input) => bookProfileService.deleteCategory(input as never));
  handle('bookProfile:createEntry', (input) => bookProfileService.createEntry(input as never));
  handle('bookProfile:updateEntry', (input) => bookProfileService.updateEntry(input as never));
  handle('bookProfile:deleteEntry', (input) => bookProfileService.deleteEntry(input as never));

  handle('volume:list', (projectId) => volumeService.list(projectId as string));
  handle('volume:create', (input) => volumeService.create(input as never));
  handle('volume:update', (input) => volumeService.update(input as never));
  handle('volume:delete', (input) => volumeService.delete(input as never));
  handle('volume:splitAfterChapter', (input) => volumeService.splitAfterChapter(input as never));
  handle('volume:reorderDirectory', (input) => volumeService.reorderDirectory(input as never));

  handle('chapter:recent', (projectId) => chapterService.recent(projectId as string));
  handle('chapter:listByVolume', (input) => chapterService.listByVolume(input as never));
  handle('chapter:split', input => chapterService.split(input as never));
  handle('chapter:create', (input) => chapterService.create(input as never));
  handle('chapter:get', (input) => chapterService.get(input as never));
  handle('chapter:updateContent', (input) => chapterService.updateContent(input as never));
  handle('chapter:updateMeta', (input) => chapterService.updateMeta(input as never));
  handle('chapter:delete', (input) => chapterService.delete(input as never));

  handle('context:get', (input) => chapterContextService.get(input as never));
  handle('context:updateNote', (input) => chapterContextService.updateNote(input as never));
  handle('context:updateLinks', (input) => chapterContextService.updateLinks(input as never));

  handle('outline:list', (projectId) => outlineService.list(projectId as string));
  handle('outline:create', (input) => outlineService.create(input as never));
  handle('outline:update', (input) => outlineService.update(input as never));
  handle('outline:delete', (input) => outlineService.delete(input as never));

  handle('character:list', (projectId) => characterService.list(projectId as string));
  handle('character:create', (input) => characterService.create(input as never));
  handle('character:update', (input) => characterService.update(input as never));
  handle('character:delete', (input) => characterService.delete(input as never));

  handle('timeline:list', (projectId) => timelineService.list(projectId as string));
  handle('timeline:create', (input) => timelineService.create(input as never));
  handle('timeline:update', (input) => timelineService.update(input as never));
  handle('timeline:delete', (input) => timelineService.delete(input as never));

  handle('foreshadowing:list', (projectId) => foreshadowingService.list(projectId as string));
  handle('foreshadowing:create', (input) => foreshadowingService.create(input as never));
  handle('foreshadowing:update', (input) => foreshadowingService.update(input as never));
  handle('foreshadowing:upsertOccurrence', (input) => foreshadowingService.upsertOccurrence(input as never));
  handle('foreshadowing:deleteOccurrence', (input) => foreshadowingService.deleteOccurrence(input as never));
  handle('foreshadowing:delete', (input) => foreshadowingService.delete(input as never));

  handle('search:page',input=>searchService.page(input as Parameters<SearchService['page']>[0]));
  handle('search:query', (input) => searchService.query(input as never));
  handle('search:previewTextReplace', (input) => textReplaceService.preview(input as never));
  handle('search:applyTextReplace', (input) => textReplaceService.apply(input as never));

  handle('stats:today', (projectId) => writingStatsService.today(projectId as string));

  handle('cultivation:meta', () => cultivationLibraryService.meta());
  handle('cultivation:list', (input) => cultivationLibraryService.list(input as never));
  handle('cultivation:create', () => cultivationLibraryService.create());
  handle('cultivation:get', (methodId) => cultivationLibraryService.get(methodId as string));
  handle('cultivation:update', (input) => cultivationLibraryService.update(input as never));
  handle('cultivation:delete', (methodId) => cultivationLibraryService.delete(methodId as string));
  handle('cultivation:listSystems', () => cultivationLibraryService.listSystems());
  handle('cultivation:saveSystems', (input) => cultivationLibraryService.saveSystems(input as never));
  handle('cultivation:backup', () => cultivationBackupService.backup());
  handle('cultivation:import', async () => {
    const settings = readAppSettings();
    const focusedWindow = BrowserWindow.getFocusedWindow();
    const dialogOptions: OpenDialogOptions = {
      title: '导入功法大全备份',
      defaultPath: settings.backupExportRoot,
      properties: ['openFile'],
      filters: [
        { name: '功法大全备份包', extensions: ['zip'] },
        { name: '所有文件', extensions: ['*'] }
      ]
    };
    const result = focusedWindow
      ? await dialog.showOpenDialog(focusedWindow, dialogOptions)
      : await dialog.showOpenDialog(dialogOptions);

    if (result.canceled || !result.filePaths[0]) {
      return {
        imported: false as const,
        methodsAdded: 0,
        methodsOverwritten: 0,
        methodsSkipped: 0,
        systemsAdded: 0,
        systemsOverwritten: 0,
        systemsSkipped: 0
      };
    }

    return cultivationImportService.importBackup(result.filePaths[0]);
  });

  handle('app:settings', () => readAppSettings());
  handle('app:updateSettings', (input) => writeAppSettings(input as never));
  handle('app:chooseWorkspace', async (useDefault) => {
    const current = readAppSettings();
    ensureIdle();
    const next = await chooseWorkspace(useDefault === true, ensureIdle);
    if (current.workspaceRoot !== next.workspaceRoot) lastActiveProjectId = undefined;
    return next;
  });
  handle('app:chooseBackupExportRoot', async () => {
    const settings = readAppSettings();
    const focusedWindow = BrowserWindow.getFocusedWindow();
    const dialogOptions: OpenDialogOptions = {
      title: '选择备份导出地址',
      defaultPath: settings.backupExportRoot,
      properties: ['openDirectory', 'createDirectory']
    };
    const result = focusedWindow
      ? await dialog.showOpenDialog(focusedWindow, dialogOptions)
      : await dialog.showOpenDialog(dialogOptions);

    if (result.canceled || !result.filePaths[0]) {
      return settings;
    }

    return writeAppSettings({ backupExportRoot: result.filePaths[0] });
  });
  handle('app:chooseAutoBackupRoot', async () => {
    const settings = readAppSettings();
    const focusedWindow = BrowserWindow.getFocusedWindow();
    const dialogOptions: OpenDialogOptions = {
      title: '选择自动备份地址',
      defaultPath: settings.autoBackupRoot,
      properties: ['openDirectory', 'createDirectory']
    };
    const result = focusedWindow
      ? await dialog.showOpenDialog(focusedWindow, dialogOptions)
      : await dialog.showOpenDialog(dialogOptions);

    if (result.canceled || !result.filePaths[0]) {
      return settings;
    }

    return writeAppSettings({ autoBackupRoot: result.filePaths[0] });
  });

  handle('app:openCultivationLibrary', () => {
    openCultivationLibraryWindow();
    return { opened: true as const };
  });

  ipcMain.handle('app:windowState', (event): ApiResult<{ alwaysOnTop: boolean }> => {
    try {
      const window = BrowserWindow.fromWebContents(event.sender);
      return ok({ alwaysOnTop: window?.isAlwaysOnTop() ?? false });
    } catch (error) {
      return fail(error);
    }
  });

  ipcMain.handle('app:setAlwaysOnTop', (event, input: { alwaysOnTop?: unknown }): ApiResult<{ alwaysOnTop: boolean }> => {
    try {
      const window = BrowserWindow.fromWebContents(event.sender);
      if (!window) {
        throw new Error('无法找到当前窗口');
      }
      validate('app:setAlwaysOnTop',input);
      const alwaysOnTop = input.alwaysOnTop === true;
      window.setAlwaysOnTop(alwaysOnTop);
      return ok({ alwaysOnTop: window.isAlwaysOnTop() });
    } catch (error) {
      return fail(error);
    }
  });

  ipcMain.handle('app:captureCurrentWindow', async (event) => {
    try {
      const window = BrowserWindow.fromWebContents(event.sender);
      if (!window) {
        throw new Error('无法找到当前窗口');
      }
      return ok(await captureWindow(window));
    } catch (error) {
      return fail(error);
    }
  });

  return {
    backupLastActiveProjectOnClose: async () => {
      if (!lastActiveProjectId) {
        return;
      }
      await autoBackupService.run(lastActiveProjectId, 'close');
    }
  };
}

export function registerLifecycleHandlers(
  mainWindow: BrowserWindow,
  backupLastActiveProjectOnClose: () => Promise<void>
): { requestQuit: () => void } {
  let closeConfirmed = false;
  let closePending = false;
  let quitRequested = false;

  const forceClose = (): void => {
    closePending = false;
    closeConfirmed = true;
    if (!mainWindow.isDestroyed()) {
      mainWindow.close();
    }
  };
  const closeCoordinator = new CloseLifecycleCoordinator({
    initialFallbackDelayMs: 1500,
    workingFallbackDelayMs: 4000,
    onFallback: async () => {
      try {
        await backupLastActiveProjectOnClose();
      } catch (error) {
        console.error('关闭前自动备份失败', error);
      }
    },
    onForceClose: forceClose
  });

  ipcMain.handle('app:closeCancelled', () => {
    closeCoordinator.cancel();
    closePending = false;
    quitRequested = false;
  });
  ipcMain.handle('app:closeReady', () => {
    if (closePending) closeCoordinator.complete();
  });
  ipcMain.handle('app:closeWorking', () => {
    if (!closePending) {
      return;
    }
    closeCoordinator.markWorking();
  });

  mainWindow.on('close', (event) => {
    if (closeConfirmed || mainWindow.webContents.isDestroyed()) {
      return;
    }

    if (!quitRequested && readAppSettings().closeBehavior === 'minimizeToTray') {
      event.preventDefault();
      closeCoordinator.cancel();
      closePending = false;
      mainWindow.hide();
      return;
    }

    if (closePending) {
      event.preventDefault();
      return;
    }

    event.preventDefault();
    closePending = true;
    mainWindow.webContents.send('app:requestClose');
    closeCoordinator.begin();
  });

  return {
    requestQuit: () => {
      quitRequested = true;
      if (mainWindow.isDestroyed()) {
        return;
      }
      mainWindow.close();
    }
  };
}
