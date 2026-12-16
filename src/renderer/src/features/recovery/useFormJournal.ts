import { useLayoutEffect, useMemo } from 'react';
import { App } from 'antd';
import { useWorkshopStore } from '../../stores/workshopStore';

// A session owns one recovery file. New sessions never erase an interrupted edit.
export function useFormJournal(kind: string, target: string | undefined, scope?: string | null) {
  const book = useWorkshopStore((s) => s.activeProject?.id);
  const projectId = scope === undefined ? (book ?? null) : scope;
  const { message } = App.useApp();
  return useMemo(() => {
    const id = crypto.randomUUID();
    let active = false;
    const warn = () => message.warning({ key: 'journal-' + id, content: kind + '的应急草稿写入失败，请立即保存' });
    return {
      write(data: object) {
        active = true;
        void window.novelWorkshop.protection
          .draft({ id, projectId, kind, target: target ?? '', time: '', data: data as Record<string, unknown> })
          .then((r) => {
            if (!r.ok) warn();
          })
          .catch(warn);
      },
      clear() {
        if (!active) return;
        active = false;
        void window.novelWorkshop.protection
          .discard(id)
          .then((r) => {
            if (!r.ok) message.warning('已保存，但未能清除应急草稿');
          })
          .catch(warn);
      }
    };
  }, [kind, target, projectId, message]);
}
export function useDialogDraft(kind: string, dirty: boolean, value: object | undefined, scope?: string | null) {
  const draft = useFormJournal(kind, undefined, scope);
  useLayoutEffect(() => {
    if (dirty && value) draft.write(value);
    else draft.clear();
  }, [draft, dirty, value]);
  return draft;
}

import { useEffect, useRef } from 'react';
import type { FormDraft } from '@shared/types/protection';
let requested: FormDraft | undefined;
export function canFill(d: FormDraft) {
  return (
    !!d.target &&
    ['大纲', '时间线', '伏笔', '角色档案', '作品资料', '世界观', '本章计划', '本章备注'].includes(d.kind)
  );
}
export function armDraft(d: FormDraft) {
  requested = d;
}
export function useRestoreDraft<T>(kind: string, target: string | undefined, apply: (value: T) => void) {
  const { modal } = App.useApp();
  const book = useWorkshopStore((s) => s.activeProject?.id);
  const latest = useRef(apply);
  latest.current = apply;
  useEffect(() => {
    const d = requested;
    if (!d || d.kind !== kind || !target || d.target !== target || d.projectId !== book) return;
    const timer = setTimeout(() => {
      if (requested !== d) return;
      requested = undefined;
      modal.confirm({
        title: '载入' + kind + '的草稿？',
        content: '将覆盖当前表单并按常规自动保存。原草稿仍保留在书架的工作区保护中。',
        okText: '确认载入',
        cancelText: '取消',
        onOk: () => latest.current(d.data as T)
      });
    }, 100);
    return () => clearTimeout(timer);
  }, [kind, target, book, modal]);
}
