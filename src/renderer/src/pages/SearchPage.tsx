import { usePlot } from '../features/plot/context';
import { useEffect, useMemo, useState } from 'react';
import { App, Empty, Input, List, Select, Space, Tag, Typography } from 'antd';
import { SearchOutlined } from '@ant-design/icons';
import type { SearchResult, SearchResultType } from '@shared/types/domain';

type SearchScope = SearchResultType | 'all';

export type SearchMemory = { query: string; scope: SearchScope; target?: string };

type SearchPageProps = {
  memory: SearchMemory;
  onOpenTask:(id:string)=>void;
  projectId: string;
  onOpenChapter: (chapterId: string, query?: string) => void;
  onOpenOutline: (nodeId: string) => void;
  onOpenCharacter: (characterId: string) => void;
  onOpenTimeline: (eventId: string) => void;
  onOpenProfile: () => void;
  onOpenWorldview: (entryId: string) => void;
  onOpenForeshadowing: (foreshadowingId: string) => void;
};

const scopeOptions: Array<{ value: SearchScope; label: string }> = [
  { value: 'all', label: '全部' },
  {value:'task',label:'创作任务'},
  { value: 'line', label: '剧情线' },
  { value: 'idea', label: '灵感' },
  { value: 'chapter', label: '正文' },
  { value: 'note', label: '备注' },
  { value: 'profile', label: '作品资料' },
  { value: 'worldview', label: '世界观' },
  { value: 'outline', label: '大纲' },
  { value: 'character', label: '角色' },
  { value: 'timeline', label: '时间线' },
  { value: 'foreshadowing', label: '伏笔' }
];

const typeLabels: Record<SearchResultType, string> = {
  task:'任务',line:'剧情线', idea:'灵感', chapter: '正文',
  note: '备注',
  profile: '作品资料',
  worldview: '世界观',
  outline: '大纲',
  character: '角色',
  timeline: '时间线',
  foreshadowing: '伏笔'
};

const typeColors: Record<SearchResultType, string> = {
  task:'cyan',line:'blue', idea:'gold', chapter: 'green',
  note: 'gold',
  profile: 'geekblue',
  worldview: 'lime',
  outline: 'blue',
  character: 'purple',
  timeline: 'cyan',
  foreshadowing: 'volcano'
};

function highlight(value: string, query: string) {
  if (!query) return value;
  const escaped = query.replace(/[.*+?^${}()|[\]\\]/g, match => '\\' + match);
  return value.split(new RegExp('(' + escaped + ')', 'gi')).map((chunk, index) =>
    index % 2 ? <mark key={index}>{chunk}</mark> : chunk);
}

export function SearchPage({
  projectId, memory,onOpenTask,
  onOpenChapter,
  onOpenOutline,
  onOpenCharacter,
  onOpenTimeline,
  onOpenProfile,
  onOpenWorldview,
  onOpenForeshadowing
}: SearchPageProps): JSX.Element {
  const {navigate}=usePlot();
  const { message } = App.useApp();
  const [query, setQuery] = useState(memory.query);
  const [scope, setScope] = useState<SearchScope>(memory.scope);
  const [results, setResults] = useState<SearchResult[]>([]);
  const [loading, setLoading] = useState(false);

  const trimmedQuery = query.trim();

  useEffect(() => {
    if (!trimmedQuery) {
      setResults([]);
      setLoading(false);
      return;
    }

    let active = true;
    const timer = setTimeout(() => {
      setLoading(true);
      void window.novelWorkshop.search
        .query({ projectId, query: trimmedQuery, scope })
        .then((result) => {
          if (!active) {
            return;
          }
          if (result.ok) {
            setResults(result.data);
          } else {
            message.error(result.error.message);
          }
        })
        .catch((error) => {
          if (active) {
            message.error(error instanceof Error ? error.message : '搜索失败');
          }
        })
        .finally(() => {
          if (active) {
            setLoading(false);
          }
        });
    }, 250);

    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [message, projectId, scope, trimmedQuery]);

  useEffect(() => {
    if (results.length) document.querySelector('.search-result-item.is-current')?.scrollIntoView({ block: 'nearest' });
  }, [results]);

  const description = useMemo(() => {
    if (!trimmedQuery) {
      return '输入关键词搜索正文、灵感、剧情线、作品资料、世界观、大纲、角色、时间线和伏笔';
    }
    if (results.length === 0 && !loading) {
      return '没有找到匹配内容';
    }
    return `找到 ${results.length} 条结果`;
  }, [loading, results.length, trimmedQuery]);

  const openResult = (result: SearchResult): void => {
    memory.target = result.type + result.targetId;
    if(result.type==='task'){onOpenTask(result.targetId);return;}
    if(result.type==='idea'||result.type==='line'){
      void navigate({kind:result.type,id:result.targetId});
      return;
    }
    if (result.type === 'chapter' || result.type === 'note') {
      onOpenChapter(result.chapterId ?? result.targetId, result.type === 'chapter' ? trimmedQuery : undefined);
      return;
    }

    if (result.type === 'outline') {
      onOpenOutline(result.targetId);
      return;
    }

    if (result.type === 'profile') {
      onOpenProfile();
      return;
    }

    if (result.type === 'worldview') {
      onOpenWorldview(result.targetId);
      return;
    }

    if (result.type === 'character') {
      onOpenCharacter(result.targetId);
      return;
    }

    if (result.type === 'timeline') {
      onOpenTimeline(result.targetId);
      return;
    }

    onOpenForeshadowing(result.targetId);
  };

  return (
    <section className="workspace-module-pane">
      <header className="module-header search-header">
        <div>
          <Typography.Title level={2}>全局搜索</Typography.Title>
          <Typography.Text type="secondary">{description}</Typography.Text>
        </div>
      </header>
      <div className="search-workspace">
        <div className="search-controls">
          <Input
            autoFocus
            allowClear
            prefix={<SearchOutlined />}
            placeholder="搜索本书所有资料"
            value={query}
            onChange={event => { memory.target = undefined; memory.query = event.target.value; setQuery(memory.query); }}
          />
          <Select className="search-scope" value={scope} options={scopeOptions} onChange={value => { memory.target = undefined; memory.scope = value; setScope(value); }} />
        </div>

        <div className="search-results">
          {!trimmedQuery ? (
            <Empty description="输入关键词开始搜索" />
          ) : results.length === 0 && !loading ? (
            <Empty description="没有搜索结果" />
          ) : (
            <List
              loading={loading}
              dataSource={results}
              renderItem={(result) => (
                <List.Item className={memory.target === result.type + result.targetId ? 'search-result-item is-current' : 'search-result-item'} role="button" tabIndex={0}
                  onKeyDown={event => {
                    if (event.key === 'Enter' || event.key === ' ') {
                      event.preventDefault();
                      openResult(result);
                    }
                  }}
                  onClick={() => openResult(result)}>
                  <List.Item.Meta
                    title={
                      <Space size={8}>
                        <Tag color={typeColors[result.type]}>{typeLabels[result.type]}</Tag>
                        <Typography.Text strong>{highlight(result.title, trimmedQuery)}</Typography.Text>
                      </Space>
                    }
                    description={
                      <div className="search-result-description">
                        <Typography.Text type="secondary">{highlight(result.subtitle, trimmedQuery)}</Typography.Text>
                        <Typography.Paragraph ellipsis={{ rows: 2 }}>{highlight(result.snippet, trimmedQuery)}</Typography.Paragraph>
                      </div>
                    }
                  />
                </List.Item>
              )}
            />
          )}
        </div>
      </div>
    </section>
  );
}
