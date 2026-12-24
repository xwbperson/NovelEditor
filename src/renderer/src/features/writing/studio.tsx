import {useRevisionRefresh} from '../workbench/useRevisionRefresh';
import { useMemo, createContext, useCallback, useContext, useRef, useState } from 'react';
import { App } from 'antd';
import type { Editor } from '@tiptap/core';
import type { Operation, Studio } from '@shared/types/studio';
import { useWorkshopStore } from '../../stores/workshopStore';

export const panels = ['本章计划', '剧情', '人物', '伏笔', '灵感', '备注'];
export function useStudioController(projectId: string | undefined, view: string, directoryKey: string) {
  const { message } = App.useApp();
  const [state, set] = useState<Studio>({ plans: {}, tasks: [] });
  const [ready, setReady] = useState(false);
  const [error, setError] = useState('');
  const flushPlan = useRef<() => Promise<void>>();
  const editor = useRef<Editor | null>(null);
  const [tabs, setTabs] = useState<string[]>([]);
  const [panel, setPanel] = useState(0);
  const version = useRef(0);
  const run = useCallback(
    async (op: Operation) => {
      if (!projectId) throw new Error('请先打开作品');
      const token = ++version.current;
      const result = await window.novelWorkshop.studio.run({ ...op, projectId });
      if (!result.ok) throw new Error(result.error.message);
      if (token === version.current) {
        set(result.data);
        setError('');
        setReady(true);
      }
      return result.data;
    },
    [projectId]
  );
  const refresh = useCallback(() => {
    if (projectId)
      void run({ op: 'read' }).catch((e) => {
        setError(e.message);
        message.error(e.message);
      });
  }, [run, projectId, message]);
  useRevisionRefresh(projectId, view, directoryKey, refresh, !!error);
  const volumes = useWorkshopStore((s) => s.volumes);
  const chapters = useMemo(
    () =>
      volumes.flatMap((v, vi) =>
        (v.chapters ?? []).map((c, i) => ({
          ...c,
          label: '第' + (vi + 1) + '卷 / 第' + (i + 1) + '章 ' + c.title
        }))
      ),
    [volumes]
  );
  return { flushPlan, state, ready, error, tabs, setTabs, run, refresh, editor, panel, setPanel, chapters, volumes };
}
export const StudioContext = createContext<ReturnType<typeof useStudioController> | null>(null);
export function useStudio() {
  return useContext(StudioContext)!;
}
