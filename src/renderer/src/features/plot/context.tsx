import {useRevisionRefresh} from '../workbench/useRevisionRefresh';
import { createContext, useCallback, useContext, useRef, useState } from 'react';
import { App } from 'antd';
import type { IdeaSource } from '@shared/types/creation';
import { blankPlot, type Plot, type PlotAction, type Ref } from '@shared/types/plot';

export function usePlotController(
  projectId: string | undefined,
  view: string,
  directoryKey: string,
  navigate: (ref: Ref, anchor?: IdeaSource) => Promise<void>,
  flush: () => Promise<void>,
  capture: () => IdeaSource | undefined
) {
  const { message } = App.useApp();
  const [plot, setPlot] = useState<Plot>(blankPlot);
  const [error, setError] = useState('');
  const version = useRef(0);
  const run = useCallback(
    async (action: PlotAction) => {
      if (!projectId) throw new Error('请先打开作品');
      const request = ++version.current;
      const result = await window.novelWorkshop.plot.run({ ...action, projectId });
      if (!result.ok) throw new Error(result.error.message);
      if (request === version.current) {
        setPlot(result.data.plot);
        setError('');
      }
      return result.data;
    },
    [projectId]
  );
  const refresh = useCallback(() => {
    if (projectId) void run({ op: 'read' }).catch((e) => setError(e.message));
  }, [run, projectId]);
  useRevisionRefresh(projectId, view, directoryKey, refresh, !!error);
  const attempt = async (fn: () => Promise<unknown>) => {
    try {
      await fn();
    } catch (e) {
      message.error(e instanceof Error ? e.message : '剧情操作失败');
    }
  };
  return { plot, run, error, refresh, navigate, flush, capture, attempt };
}
export const PlotContext = createContext<ReturnType<typeof usePlotController> | null>(null);
export function usePlot() {
  const value = useContext(PlotContext);
  if (!value) throw new Error('请在本书工作区打开剧情管理');
  return value;
}
