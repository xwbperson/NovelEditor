import { useEffect, useState } from 'react';
import { Button, Dropdown, Table } from 'antd';
import { ArrowRightOutlined, ClockCircleOutlined, DeleteOutlined, EditOutlined, EllipsisOutlined, ExportOutlined, FileTextOutlined, FormOutlined, ReadOutlined } from '@ant-design/icons';
import type { ChapterSummary, ProjectSummary } from '@shared/types/domain';
import { chapterDisplayTitle } from '@shared/utils/numbering';
import { InkLandscape } from './InkLandscape';

interface ShelfProps {
  books: ProjectSummary[];
  list: boolean;
  busy?: string;
  onOpen: (id: string, chapter?: string) => void;
  onEdit: (book: ProjectSummary) => void;
  onRemove: (book: ProjectSummary) => void;
  onExport: (book: ProjectSummary, kind: 'archive' | 'text') => void;
}

const date = new Intl.DateTimeFormat('zh-CN', {
  month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false
});

function updated(value: string): string {
  const d = new Date(value);
  return (d.getFullYear() === new Date().getFullYear() ? '' : d.getFullYear() + '年') + date.format(d);
}

function Cover({ book }: { book: ProjectSummary }) {
  const chars = [...book.name];
  return (
    <div className="shelf-cover" aria-hidden="true">
      {book.coverImage ? <img src={book.coverImage} alt="" /> : (
        <div className="bound-cover" data-ink={(book.name.codePointAt(0) ?? 0) % 4}>
          <span>{chars.slice(0, 7).join('')}</span>
          <svg viewBox="0 0 120 76" preserveAspectRatio="none">
            {Array.from({ length: 15 }, (_, i) => (
              <path key={i} d={`M-4 ${14+i*3} Q18 ${-4+i*4} 46 ${23+i*3} T124 ${7+i*4}`} />
            ))}
          </svg>
        </div>
      )}
    </div>
  );
}

function BookMenu({ book, actions }: { book: ProjectSummary; actions: ShelfProps }) {
  return (
    <Dropdown trigger={['click']} menu={{
      items: [
        { key: 'edit', icon: <EditOutlined />, label: '编辑作品资料' },
        { key: 'text', icon: <FileTextOutlined />, label: '导出全文 TXT' },
        { key: 'archive', icon: <ExportOutlined />, label: '完整项目备份 ZIP' },
        { type: 'divider' },
        { key: 'trash', icon: <DeleteOutlined />, label: '放入回收站', danger: true }
      ],
      onClick: ({ key }) => {
        if (key === 'edit') actions.onEdit(book);
        if (key === 'trash') actions.onRemove(book);
        if (key === 'text' || key === 'archive') actions.onExport(book, key);
      }
    }}>
      <Button className="book-menu" icon={<EllipsisOutlined />} loading={actions.busy === book.id}
        disabled={!!actions.busy} aria-label={`管理《${book.name}》`} />
    </Dropdown>
  );
}

function RecentChapters({ book, onOpen }: Pick<ShelfProps, 'onOpen'> & { book: ProjectSummary }) {
  const [chapters, setChapters] = useState<ChapterSummary[]>([]);
  useEffect(() => {
    let live = true;
    void window.novelWorkshop.chapter.recent(book.id).then(result => {
      if (live && result.ok) setChapters(result.data);
    });
    return () => { live = false; };
  }, [book.id, book.updatedAt]);
  if (!chapters.length) return null;
  return (
    <section className="recent-chapters">
      <h3>最近编辑的章节 <small>{book.name}</small></h3>
      <div>
        {chapters.map(chapter => (
          <button key={chapter.id} type="button" onClick={() => onOpen(book.id, chapter.id)}>
            <FileTextOutlined />
            <strong>{chapterDisplayTitle(chapter.sortOrder + 1, chapter.title)}</strong>
            <span>{chapter.wordCount.toLocaleString()} 字</span>
            <time dateTime={chapter.updatedAt}>{updated(chapter.updatedAt)}</time>
            <ArrowRightOutlined />
          </button>
        ))}
      </div>
    </section>
  );
}

export function BookShelf(props: ShelfProps) {
  const { books, onOpen } = props;
  const [latest, ...others] = books;
  if (!latest) return null;
  if (props.list) return (
    <Table className="shelf-table" dataSource={books} rowKey="id" pagination={false} tableLayout="fixed"
      columns={[
        { title: '作品名称', dataIndex: 'name', ellipsis: true, render: (name, book) =>
          <button className="shelf-title-link" onClick={() => onOpen(book.id)}>{name}</button> },
        { title: '作者', dataIndex: 'author', width: '17%', ellipsis: true, render: value => value || '—' },
        { title: '字数', dataIndex: 'totalWordCount', width: '14%', render: n => n.toLocaleString() },
        { title: '卷章', width: 108, render: (_, b) => b.volumeCount + ' 卷 · ' + b.chapterCount + ' 章' },
        { title: '最近编辑', dataIndex: 'updatedAt', width: 164, render: updated },
        { title: '操作', width: 112, render: (_, book) =>
          <div className="book-actions"><Button icon={<ReadOutlined />} aria-label="打开作品" onClick={() => onOpen(book.id)} />
            <BookMenu book={book} actions={props} /></div> }
      ]} />
  );
  return (
    <>
      <article className="featured-book project-card">
        <InkLandscape />
        <Cover book={latest} />
        <div className="featured-info">
          <span className="shelf-eyebrow"><ClockCircleOutlined /> 最近编辑 · {updated(latest.updatedAt)}</span>
          <h2 title={latest.name}>{latest.name}</h2>
          <p className="book-facts">{latest.author && <span>{latest.author}</span>}
            <span>{latest.totalWordCount.toLocaleString()} 字</span><span>{latest.volumeCount} 卷</span>
            <span>{latest.chapterCount} 章</span>
          </p>
          <div className="book-actions">
            <Button icon={<FormOutlined />} className="project-open-button" type="primary" onClick={() => onOpen(latest.id)}>
              继续写作
            </Button>
            <BookMenu book={latest} actions={props} />
          </div>
        </div>
      </article>
      {others.length > 0 && <section className="other-books">
        <h3>其他作品 <small>{others.length} 本</small></h3>
        <div className="shelf-grid">
          {others.map(book => (
            <article key={book.id} className="shelf-book project-card">
              <button type="button" onClick={() => onOpen(book.id)} title={book.description || book.name}>
                <Cover book={book} />
                <div><strong>{book.name}</strong><span>{book.author || '未填写作者'}</span>
                  <small>{book.totalWordCount.toLocaleString()} 字 · {book.chapterCount} 章</small>
                </div>
              </button>
              <BookMenu book={book} actions={props} />
            </article>
          ))}
        </div>
      </section>}
      <RecentChapters key={latest.id} book={latest} onOpen={onOpen} />
    </>
  );
}
