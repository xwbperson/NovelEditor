import { chapterSaveMessage } from './useChapterSave';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Button, Select, App, Spin } from 'antd';
import { CloseOutlined } from '@ant-design/icons';
import { useStudio } from './studio';
import { useWorkshopStore } from '../../stores/workshopStore';

const key = 'novel-workshop-reading';
function positions(): Record<string, number | [number, number, number]> {
  try {
    return JSON.parse(localStorage.getItem(key) ?? '{}') ?? {};
  } catch {
    return {};
  }
}

export function ReadingPane({
  id,
  change,
  close
}: {
  id: string;
  change: (id: string) => void;
  close: () => void;
}) {
  const { chapters } = useStudio();
  const projectId = useWorkshopStore((s) => s.activeProject!.id);
  const revision = chapters.find((c) => c.id === id)?.updatedAt;
  const [text, setText] = useState<string>();
  const [error, setError] = useState('');
  const scroll = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    let active = true;
    setError('');
    void window.novelWorkshop.chapter
      .get({ projectId, chapterId: id })
      .then((result) => {
        if (!active) return;
        if (!result.ok) throw new Error(result.error.message);
        setText(result.data.contentText);
      })
      .catch((e) => {
        if (active) setError(e.message);
      });
    return () => {
      active = false;
    };
  }, [id, projectId, revision]);
  useLayoutEffect(() => {
    if (text === undefined || !scroll.current) return;
    const node = scroll.current,
      entry = projectId + '/' + id;
    const saved = positions()[entry];
    if (Array.isArray(saved)) node.setSelectionRange(saved[1], saved[2]);
    node.scrollTop = Array.isArray(saved) ? saved[0] : (saved ?? 0);
    let timer: number;
    const persist = () => {
      clearTimeout(timer);
      const data = positions();
      delete data[entry];
      data[entry] = [node.scrollTop, node.selectionStart, node.selectionEnd];
      window.novelWorkshop.app.savePreference(
        key,
        JSON.stringify(Object.fromEntries(Object.entries(data).slice(-50)))
      );
    };
    const save = () => {
      clearTimeout(timer);
      timer = window.setTimeout(persist, 250);
    };
    node.addEventListener('scroll', save);
    node.addEventListener('select', save);
    window.addEventListener('workshop:save-cursor', persist);
    return () => {
      persist();
      node.removeEventListener('scroll', save);
      node.removeEventListener('select', save);
      window.removeEventListener('workshop:save-cursor', persist);
    };
  }, [id, projectId, text !== undefined]);
  return (
    <aside className="reading-pane">
      <header>
        <small>只读</small>
        <Select
          showSearch
          optionFilterProp="label"
          value={id}
          onChange={change}
          options={chapters.map((c) => ({ value: c.id, label: c.label }))}
        />
        <Button aria-label="关闭对照" type="text" icon={<CloseOutlined />} onClick={close} />
      </header>
      {text === undefined && !error ? (
        <Spin />
      ) : (
        <textarea
          readOnly
          aria-label="只读参考正文"
          className="reading-text"
          ref={scroll}
          value={error || text || ''}
          placeholder="本章暂无正文"
        />
      )}
    </aside>
  );
}

export function ChapterTabs({
  select,
  flush
}: {
  select: (id: string) => Promise<void>;
  flush: () => Promise<void>;
}) {
  const { chapters } = useStudio();
  const current = useWorkshopStore((s) => s.currentChapter?.id);
  const { message } = App.useApp();
  const { tabs, setTabs: set } = useStudio();
  useEffect(() => {
    if (current) set((ids) => (ids.includes(current) ? ids : [...ids, current]));
  }, [current]);
  const active = chapters.filter((c) => tabs.includes(c.id));
  const tab = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    tab.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [current, tabs]);
  const close = async (id: string) => {
    try {
      await flush();
      if (id === current) {
        const other = active.find((c) => c.id !== id);
        if (!other) return;
        await select(other.id);
        if (useWorkshopStore.getState().currentChapter?.id !== other.id) return;
      }
      set((prev) => prev.filter((t) => t !== id));
    } catch {
      message.error({ key: chapterSaveMessage, content: '有未保存的修改，标签页已保留' });
    }
  };
  if (active.length < 2) return null;
  return (
    <div className="chapter-tabs">
      {tabs.map((id) => {
        const c = active.find((t) => t.id === id);
        if (!c) return null;
        return (
          <span key={id} className={current === id ? 'active' : ''}>
            <button
              ref={id === current ? tab : undefined}
              title={c.label}
              onClick={() => {
                if (current !== id) void select(id);
              }}
            >
              {c.title || c.label}
            </button>
            <button aria-label={'关闭 ' + c.label} onClick={() => void close(id)}>
              <CloseOutlined />
            </button>
          </span>
        );
      })}
    </div>
  );
}
