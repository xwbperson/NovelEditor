import { useFormJournal } from '../recovery/useFormJournal';
import { createContext, useCallback, useContext, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { App } from 'antd';
import { SaveQueue } from './saveQueue';

type Flush = () => Promise<void>;
export const SaveScope = createContext<Set<Flush> | null>(null);

export function useSaveScope() {
  const [registry] = useState(() => new Set<Flush>());
  const flushSections = useCallback(async () => {
    for (const flush of registry) await flush();
  }, [registry]);
  return { registry, flushSections };
}

// A form owns its validation and API call. This hook owns timers, retries and navigation barriers.
export function useSectionSave(
  id: string | undefined,
  label: string,
  save: (latest: () => boolean) => Promise<void>
) {
  const journal = useFormJournal(label, id);
  const scope = useContext(SaveScope);
  const { message } = App.useApp();
  const handler = useRef(save);
  useLayoutEffect(() => {
    handler.current = save;
  });
  const [status, setStatus] = useState<'idle' | 'dirty' | 'saving' | 'saved' | 'error'>('idle');
  const session = useMemo(() => {
    const state = { revision: 0, timer: undefined as ReturnType<typeof setTimeout> | undefined };
    const queue = new SaveQueue<number>(async (revision) => {
      setStatus('saving');
      const latest = () => revision === state.revision;
      try {
        await handler.current(latest);
        if (latest()) {
          journal.clear();
          setStatus('saved');
        }
      } catch (error) {
        setStatus('error');
        const detail = error instanceof Error ? error.message : '请检查必填项';
        message.error({ key: 'save-' + label, content: label + '未保存，' + detail });
        throw error;
      }
    });
    const flush = async () => {
      clearTimeout(state.timer);
      await queue.flush();
    };
    const run = async (next?: () => void) => {
      try {
        await flush();
      } catch {
        return;
      }
      next?.();
    };
    const stage = (change?: object, form?: object) => {
      if (!id) return;
      const record = form ?? change;
      if (record) journal.write(record);
      setStatus('dirty');
      queue.stage(++state.revision);
      clearTimeout(state.timer);
      state.timer = setTimeout(() => void run(), 800);
    };
    return { stage, run, flush, stop: () => clearTimeout(state.timer) };
  }, [id, label, message, journal]);

  useLayoutEffect(() => {
    setStatus('idle');
    scope?.add(session.flush);
    return () => {
      scope?.delete(session.flush);
      session.stop();
    };
  }, [session, scope]);
  return {
    ...session,
    status,
    text: { idle: '自动保存', dirty: '待保存', saving: '保存中', saved: '已保存', error: '保存失败' }[status]
  };
}
