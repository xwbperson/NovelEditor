import { useEffect, useState } from 'react';
import { App, Button, Input, Select, Spin, Tooltip } from 'antd';
import {
  ArrowRightOutlined, BarChartOutlined, BulbOutlined, CopyOutlined, DeleteOutlined, EditOutlined,
  InboxOutlined, PlusOutlined, RollbackOutlined, SearchOutlined, StarFilled, StarOutlined
} from '@ant-design/icons';
import { ideaStates, type Idea, type IdeaSource, type IdeaState } from '@shared/types/creation';
import type { ProjectSummary, VolumeSummary } from '@shared/types/domain';
import { findChapterDisplayTitle, type ChapterNumberingMode } from '../writing/directory';
import { IdeaComposer, stateOptions, useQuickIdea } from './IdeaComposer';
import { useWorkshopStore } from '../../stores/workshopStore';
import { WritingProgressPane } from './WritingProgressPane';

type Props = {
  book?: ProjectSummary;
  books?: ProjectSummary[];
  volumes?: VolumeSummary[];
  numbering?: ChapterNumberingMode;
  onLocate?: (source: IdeaSource) => void;
};

type Tab = 'book' | 'inbox' | 'progress';
type Filter = 'all' | 'stars' | 'trash' | IdeaState;
const filters = [
  { value: 'all', label: '全部灵感' }, { value: 'stars', label: '我的星标' }, ...stateOptions,
  { value: 'trash', label: '回收站' }
];
const stamp = (time: string) => new Date(time).toLocaleString('zh-CN', {
  month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false
});

export function CreationPage(props: Props) {
  const { book } = props;
  const [tab, setTab] = useState<Tab>(book ? 'book' : 'inbox');
  const [open, setOpen] = useState(false);
  useQuickIdea(() => { if (tab === 'progress') setTab('book'); setOpen(true); });
  return <section className={book ? 'workspace-module-pane creation' : 'creation shelf-ideas'}>
    <header className="creation-head">
      <h2>{book ? '创作管理' : '灵感收件箱'}</h2>
      {book && <nav aria-label="创作管理">
        <button aria-pressed={tab === 'book'} onClick={() => setTab('book')}><BulbOutlined />本书灵感</button>
        <button aria-pressed={tab === 'inbox'} onClick={() => setTab('inbox')}><InboxOutlined />工作区收件箱</button>
        <button aria-pressed={tab === 'progress'} onClick={() => setTab('progress')}><BarChartOutlined />写作进度</button>
      </nav>}
      {tab !== 'progress' && <Button type="primary" icon={<PlusOutlined />} onClick={() => setOpen(true)}>
        记灵感 <kbd>Ctrl + J</kbd>
      </Button>}
    </header>
    {tab === 'progress' && book ? <WritingProgressPane projectId={book.id} /> :
      <IdeaLibrary key={tab} {...props} projectId={tab === 'book' && book ? book.id : null}
        open={open} setOpen={setOpen} />}
  </section>;
}

function IdeaLibrary({ projectId, open, setOpen, book, books, volumes, numbering, onLocate }: Props & {
  projectId: string | null; open: boolean; setOpen: (open: boolean) => void;
}) {
  const { message } = App.useApp();
  const [ideas, setIdeas] = useState<Idea[]>([]);
  const [selected, setSelected] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [query, setQuery] = useState('');
  const [tag, setTag] = useState<string>();
  const [editing, setEditing] = useState<Idea>();
  const [target, setTarget] = useState(book?.id);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [request, refresh] = useState(0);
  const [here, setHere] = useState(false);
  const currentId = useWorkshopStore(state => state.currentChapter?.id);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    void window.novelWorkshop.creation.list({ projectId }).then(result => {
      if (!active) return;
      if (!result.ok) throw new Error(result.error.message);
      setIdeas(result.data);
    }).catch(e => { if (active) setError(e.message); }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [projectId, request]);

  const tags = [...new Set(ideas.flatMap(idea => idea.tags))].sort((a, b) => a.localeCompare(b, 'zh-CN'));
  const keyword = query.trim().toLocaleLowerCase();
  const chapterName = (source: IdeaSource) => findChapterDisplayTitle(volumes ?? [], source.chapterId, numbering);
  const visible = ideas.filter(idea => {
    if (idea.trashed !== (filter === 'trash') || (tag && !idea.tags.includes(tag))) return false;
    if (here && (!currentId || idea.source?.chapterId !== currentId)) return false;
    if (filter === 'stars' && !idea.starred) return false;
    if (filter !== 'all' && filter !== 'trash' && filter !== 'stars' && idea.state !== filter) return false;
    if (!keyword) return true;
    if ([idea.title, idea.content, ...idea.tags, idea.source?.chapterTitle, idea.source?.quote]
      .some(text => text?.toLocaleLowerCase().includes(keyword))) return true;
    return idea.source && chapterName(idea.source)?.toLocaleLowerCase().includes(keyword);
  });
  const current = visible.find(item => item.id === selected) ?? visible[0];
  const source = current?.source;
  const chapter = source && chapterName(source);
  const reset = () => { setQuery(''); setTag(undefined); setFilter('all'); setHere(false); };
  const accept = (saved: Idea) => {
    setIdeas(old => [saved, ...old.filter(item => item.id !== saved.id)]
      .sort((a, b) => Number(b.starred) - Number(a.starred) || b.updatedAt.localeCompare(a.updatedAt)));
    setSelected(saved.id);
  };
  const change = async (patch: Partial<Pick<Idea, 'starred' | 'trashed' | 'state'>>) => {
    if (!current || busy) return;
    setBusy(true);
    try {
      const result = await window.novelWorkshop.creation.save({ projectId, idea: { ...current, ...patch } });
      if (!result.ok) throw new Error(result.error.message);
      accept(result.data);
      if (patch.trashed !== undefined) message.success(patch.trashed ? '已移至灵感回收站' : '灵感已恢复');
    } catch (e) { message.error((e as Error).message); }
    finally { setBusy(false); }
  };
  const copy = async () => {
    if (!current || !target || busy) return;
    setBusy(true);
    try {
      const result = await window.novelWorkshop.creation.copy({ projectId: target, id: current.id, revision: current.revision });
      if (!result.ok) throw new Error(result.error.message);
      message.success('已复制到作品的待整理列表，收件箱原件已保留');
    } catch (e) { message.error((e as Error).message); }
    finally { setBusy(false); }
  };

  return <>
    <div className="idea-layout">
      <aside className="idea-index">
        <Input allowClear prefix={<SearchOutlined />} placeholder="搜索灵感、标签或原文" value={query}
          onChange={e => setQuery(e.target.value)} />
        <div className="idea-filters">
          <Select options={filters} value={filter} onChange={setFilter} aria-label="灵感状态筛选" />
          <Select allowClear showSearch placeholder="全部标签" options={tags.map(value => ({ value, label: value }))}
            value={tag} onChange={setTag} aria-label="标签筛选" />
        </div>
        <div className="idea-count">
          <span>{visible.length} 条 · 星标优先</span>
          {projectId && currentId && <button aria-pressed={here} onClick={() => setHere(!here)}>仅看当前章</button>}
        </div>
        <div className="idea-list">
          {loading ? <Spin /> : error ? <div>{error}<Button onClick={() => refresh(n => n + 1)}>重试</Button></div> :
            visible.map(item => <button key={item.id} aria-pressed={item.id === current?.id} onClick={() => setSelected(item.id)}>
              <strong>{item.starred && <StarFilled />}{item.title || item.content.trim().split('\n')[0]}</strong>
              <span>{item.title ? item.content : item.content.trim().split('\n').slice(1).join(' ') || item.tags.map(t => '#' + t).join(' ') || (item.source?.quote !== item.content ? item.source?.quote : '')}</span>
              <small><b data-state={item.state}>{ideaStates[item.state]}</b>{stamp(item.updatedAt)}</small>
            </button>)}
          {!loading && !error && !visible.length && !!ideas.length && <Button type="link" onClick={reset}>清除筛选</Button>}
        </div>
      </aside>
      {current ? <article className="idea-detail" key={current.id}>
        <div className="idea-actions">
          {current.trashed ?
            <Button icon={<RollbackOutlined />} disabled={busy} onClick={() => void change({ trashed: false })}>恢复灵感</Button> :
            <>
              <Select aria-label="修改灵感状态" value={current.state} options={stateOptions}
                disabled={busy} onChange={state => void change({ state })} />
              <Tooltip title={current.starred ? '取消星标' : '添加星标'}>
                <Button type="text" aria-label="星标" aria-pressed={current.starred} disabled={busy}
                  icon={current.starred ? <StarFilled /> : <StarOutlined />} onClick={() => void change({ starred: !current.starred })} />
              </Tooltip>
              <Button icon={<EditOutlined />} disabled={busy} onClick={() => setEditing(current)}>编辑</Button>
              <Button icon={<CopyOutlined />} onClick={() => void navigator.clipboard.writeText(current.content)
                .then(() => message.success('已复制灵感内容'), () => message.error('复制失败，请选中文字后手动复制'))}>复制内容</Button>
              <Tooltip title="移至灵感回收站"><Button type="text" disabled={busy} aria-label="移至灵感回收站"
                icon={<DeleteOutlined />} onClick={() => void change({ trashed: true })} /></Tooltip>
            </>}
        </div>
        <div className="idea-paper">
          <small>记录于 {new Date(current.createdAt).toLocaleString('zh-CN')} · {Array.from(current.content.trim()).length} 字符</small>
          {current.title && <h2>{current.title}</h2>}
          <div className="idea-prose">{current.content}</div>
          <div className="idea-tags">{current.tags.map(t => <button key={t} onClick={() => setTag(t)}>#{t}</button>)}</div>
          {source && <div className="idea-quote">
            <strong>{chapter ?? source.chapterTitle}</strong>
            {source.quote && <p>{source.quote}</p>}
            {chapter ? <Button type="link" onClick={() => onLocate?.(source)}>回到原文 <ArrowRightOutlined /></Button>
              : <small>来源章节已移除，恢复章节后可重新定位。</small>}
          </div>}
          {!projectId && !current.trashed && <div className="idea-assign">
            {!book && <Select showSearch optionFilterProp="label" placeholder="选择作品" value={target} onChange={setTarget}
              options={books?.map((b, index) => ({ value: b.id, label: (index + 1) + ' · ' + b.name + (b.author ? ' / ' + b.author : '') + ' · ' + b.id.slice(0, 6) }))} />}
            <Button disabled={!target || busy} icon={<CopyOutlined />} onClick={() => void copy()}>{book ? '复制到本书' : '复制到作品'}</Button>
            <small>保留收件箱原件，副本可独立编辑。</small>
          </div>}
        </div>
      </article> : <div className="idea-empty">
        {!error && !loading && <>
          <IdeaSketch />
          <h2>{ideas.length ? '没有符合条件的灵感' : '记下第一个念头'}</h2>
          <p>{ideas.length ? '试试更换关键词、标签或状态。' : projectId
            ? '在正文中按 Ctrl + J，随时记录想法和当时的原文。' : '还没决定用在哪本书的灵感，可以先留在这里。'}</p>
          <Button onClick={ideas.length ? reset : () => setOpen(true)}>{ideas.length ? '重置筛选' : '写下灵感'}</Button>
        </>}
      </div>}
    </div>
    {(editing || open) && <IdeaComposer projectId={projectId} initial={editing} knownTags={tags} onClose={saved => {
      setOpen(false); setEditing(undefined);
      if (saved) { reset(); accept(saved); }
    }} />}
  </>;
}

function IdeaSketch() {
  return <svg viewBox="0 0 200 132" width="180" fill="none" aria-hidden="true">
    <path d="M29 105Q101 123 173 108L107 125Z" fill="var(--layer)" />
    <path d="m41 46 99-12 13 74-100 10Z" fill="var(--layer)" stroke="var(--field-border)" />
    <g transform="rotate(6 100 74)" stroke="var(--accent)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M49 33h102v65l-15 15H49Z" fill="var(--surface)" />
      <path d="M136 113V98h15M65 54h37m-37 13h68M65 80h68M65 93h42" opacity=".5" />
      <path d="m96 82 7-16 54-53 10 10-54 53Z" fill="var(--layer)" />
      <path d="m103 66 10 10m35-54 10 10m-62 50 5-5" />
    </g>
    <path d="m36 8 4 13 13 4-13 4-4 13-4-13-13-4 13-4Zm135 49 3 8 8 3-8 3-3 8-3-8-8-3 8-3Z" fill="var(--sun)" />
  </svg>;
}
