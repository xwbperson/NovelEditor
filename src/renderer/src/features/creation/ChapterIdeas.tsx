import { useEffect, useState } from 'react';
import { App, Button } from 'antd';
import { BulbOutlined, DownOutlined, StarFilled } from '@ant-design/icons';
import type { Idea } from '@shared/types/creation';

export function ChapterIdeas({ projectId, chapterId, revision, insert }: {
  projectId: string; chapterId: string; revision: number; insert: (content: string) => void;
}) {
  const { modal } = App.useApp();
  const [open, setOpen] = useState(false);
  const [ideas, setIdeas] = useState<Idea[]>();
  const [error, setError] = useState('');
  useEffect(() => {
    if (!open) return;
    let active = true;
    setError('');
    void window.novelWorkshop.creation.list({ projectId }).then(result => {
      if (!active) return;
      if (!result.ok) throw new Error(result.error.message);
      setIdeas(result.data.filter(idea => !idea.trashed && idea.state !== 'archived' &&
        (idea.starred || idea.source?.chapterId === chapterId)));
    }).catch(e => { if (active) setError(e.message); });
    return () => { active = false; };
  }, [open, projectId, chapterId, revision]);

  return <section className="context-section chapter-ideas">
    <button className="idea-expand" aria-expanded={open} onClick={() => setOpen(!open)}>
      <BulbOutlined />本章与星标灵感<DownOutlined rotate={open ? 180 : 0} />
    </button>
    {open && <div>
      {error ? <small>{error}</small> : !ideas ? <small>读取中…</small> : !ideas.length ?
        <small>按 Ctrl + J 记录本章灵感，或在创作管理中给灵感加星标。</small> :
        ideas.map(idea => <article key={idea.id}>
          <strong>{idea.starred && <StarFilled />} {idea.title || '灵感速记'}</strong>
          <p>{idea.content}</p>
          <Button size="small" onClick={() => modal.confirm({
            title: '将这条灵感插入正文？',
            content: '仅插入灵感内容。若已选中文字，将插入选区末尾，保留原文和灵感。可按 Ctrl + Z 撤销。',
            okText: '确认插入', cancelText: '取消', onOk: () => insert(idea.content)
          })}>插入正文</Button>
        </article>)}
    </div>}
  </section>;
}
