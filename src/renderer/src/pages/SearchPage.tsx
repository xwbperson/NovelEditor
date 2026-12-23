import { usePlot } from '../features/plot/context';
import { useEffect, useMemo, useRef, useState } from 'react';
import { App, Empty, Input, List, Pagination, Select, Space, Tag, Typography } from 'antd';
import { SearchOutlined } from '@ant-design/icons';
import { SEARCH_PAGE_SIZE, type SearchResult, type SearchResultType } from '@shared/types/domain';

type SearchScope = SearchResultType | 'all';

export type SearchMemory = { query: string; scope: SearchScope; target?: string; page?: number };

type SearchPageProps = {
  memory: SearchMemory;
  onOpenTask: (id: string) => void;
  projectId: string;
  onField: (result: SearchResult, query: string) => void;
  onOpenChapter: (chapterId: string, query?: string, occurrence?: number) => void;
  onOpenOutline: (nodeId: string) => void;
  onOpenCharacter: (characterId: string) => void;
  onOpenTimeline: (eventId: string) => void;
  onOpenProfile: () => void;
  onOpenWorldview: (entryId: string) => void;
  onOpenForeshadowing: (foreshadowingId: string) => void;
};

const scopeOptions: Array<{ value: SearchScope; label: string }> = [
  { value: 'all', label: '全部' },
  { value: 'task', label: '创作任务' },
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
  task: '任务',
  line: '剧情线',
  idea: '灵感',
  chapter: '正文',
  note: '备注',
  profile: '作品资料',
  worldview: '世界观',
  outline: '大纲',
  character: '角色',
  timeline: '时间线',
  foreshadowing: '伏笔'
};

const typeColors: Record<SearchResultType, string> = {
  task: 'cyan',
  line: 'blue',
  idea: 'gold',
  chapter: 'green',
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
  const escaped = query.replace(/[.*+?^${}()|[\]\\]/g, (match) => '\\' + match);
  return value
    .split(new RegExp('(' + escaped + ')', 'gi'))
    .map((chunk, index) => (index % 2 ? <mark key={index}>{chunk}</mark> : chunk));
}

export function SearchPage({
  projectId,
  memory,
  onOpenTask,
  onField,
  onOpenChapter,
  onOpenOutline,
  onOpenCharacter,
  onOpenTimeline,
  onOpenProfile,
  onOpenWorldview,
  onOpenForeshadowing
}: SearchPageProps): JSX.Element {
  const { navigate } = usePlot();
  const { message } = App.useApp();
  const [query, setQuery] = useState(memory.query);
  const [scope, setScope] = useState<SearchScope>(memory.scope);
  const [results, setResults] = useState<SearchResult[]>([]);
  const [loading, setLoading] = useState(false);

  const [page, setPage] = useState(memory.page ?? 1);
  const [total, setTotal] = useState(0);
  const [hits, setHits] = useState(0);
  const changePage = (next: number) => {
    memory.page = next;
    setPage(next);
    memory.target = undefined;
  };
  const trimmedQuery = query.trim();
  const lastQuery = useRef<string>();

  useEffect(() => {
    setResults([]);
    if (page === 1) setTotal(0);
    if (!trimmedQuery) {
      setLoading(false);
      return;
    }

    let active = true;
    setLoading(true);
    const delay = lastQuery.current === trimmedQuery ? 0 : 250;
    const timer = setTimeout(() => {
      lastQuery.current = trimmedQuery;
      void window.novelWorkshop.search
        .page({ projectId, query: trimmedQuery, scope, page })
        .then((result) => {
          if (!active) {
            return;
          }
          if (result.ok) {
            const lastPage = Math.max(1, Math.ceil(result.data.total / SEARCH_PAGE_SIZE));
            if (page > lastPage) {
              changePage(lastPage);
              return;
            }
            setTotal(result.data.total);
            setHits(result.data.bodyHits);
            setResults(result.data.items);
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
    }, delay);

    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [message, projectId, scope, trimmedQuery, page]);

  useEffect(() => {
    const box = document.querySelector('.search-results');
    if (box) box.scrollTop = 0;
    box?.querySelector('.search-result-item.is-current')?.scrollIntoView({ block: 'nearest' });
  }, [results]);

  const description = useMemo(() => {
    if (!trimmedQuery) {
      return '搜索本书正文、备注、任务和故事资料';
    }
    if (loading) return '正在查找…';
    if (results.length === 0) {
      return '没有找到匹配内容';
    }
    return `共 ${total} 条 · 正文 ${hits} 处 · 标题及资料 ${total - hits} 条`;
  }, [loading, results.length, trimmedQuery, total, hits]);

  const openResult = (result: SearchResult): void => {
    memory.target = result.id;
    if (result.type !== 'chapter') onField(result, trimmedQuery);
    if (result.type === 'task') {
      onOpenTask(result.targetId);
      return;
    }
    if (result.type === 'idea' || result.type === 'line') {
      void navigate({ kind: result.type, id: result.targetId });
      return;
    }
    if (result.type === 'chapter' || result.type === 'note') {
      onOpenChapter(
        result.chapterId ?? result.targetId,
        result.occurrence !== undefined ? trimmedQuery : undefined,
        result.occurrence
      );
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
            onChange={(event) => {
              changePage(1);
              memory.query = event.target.value;
              setQuery(memory.query);
            }}
          />
          <Select
            className="search-scope"
            value={scope}
            options={scopeOptions}
            onChange={(value) => {
              changePage(1);
              memory.scope = value;
              setScope(value);
            }}
          />
        </div>

        <div className="search-results" aria-live="polite">
          {!trimmedQuery ? (
            <Empty description="输入关键词开始搜索" />
          ) : results.length === 0 && !loading ? (
            <Empty description="没有搜索结果" />
          ) : (
            <List
              loading={loading}
              rowKey="id"
              dataSource={results}
              renderItem={(result) => (
                <List.Item
                  className={memory.target === result.id ? 'search-result-item is-current' : 'search-result-item'}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(event) => {
                    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
                      event.preventDefault();
                      const sibling =
                        event.key === 'ArrowDown'
                          ? event.currentTarget.nextElementSibling
                          : event.currentTarget.previousElementSibling;
                      if (sibling instanceof HTMLElement) sibling.focus();
                    }
                    if (event.key === 'Enter' || event.key === ' ') {
                      event.preventDefault();
                      openResult(result);
                    }
                  }}
                  onClick={() => openResult(result)}
                >
                  <List.Item.Meta
                    title={
                      <Space size={8}>
                        <Tag color={typeColors[result.type]}>{typeLabels[result.type]}</Tag>
                        <Typography.Text strong>{highlight(result.title, trimmedQuery)}</Typography.Text>
                      </Space>
                    }
                    description={
                      <div className="search-result-description">
                        <Typography.Text type="secondary">
                          {highlight(result.subtitle, trimmedQuery)}
                        </Typography.Text>
                        <Typography.Paragraph ellipsis={{ rows: 2 }}>
                          {highlight(result.snippet, trimmedQuery)}
                        </Typography.Paragraph>
                      </div>
                    }
                  />
                </List.Item>
              )}
            />
          )}
        </div>
        {trimmedQuery && total > SEARCH_PAGE_SIZE && (
          <Pagination
            aria-label="搜索结果分页"
            size="small"
            current={page}
            total={total}
            pageSize={SEARCH_PAGE_SIZE}
            showSizeChanger={false}
            showQuickJumper
            onChange={changePage}
          />
        )}
      </div>
    </section>
  );
}
