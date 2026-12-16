import { useContext, useState } from 'react';
import { PlotContext } from '../plot/context';
import { App, Button, Checkbox, Input, Modal, Select, Tag } from 'antd';
import { ideaStates } from '@shared/types/creation';
import type { Idea, IdeaInput } from '@shared/types/creation';
import type { InboxReview } from '@shared/types/studio';

function title(i: Idea) {
  return i.title || i.content.slice(0, 48);
}
export function IdeaTools({
  projectId,
  ideas,
  current,
  pick,
  reload
}: {
  projectId: string | null;
  ideas: Idea[];
  current?: Idea;
  pick: (id: string) => void;
  reload: (id?: string) => void;
}) {
  const { message, modal } = App.useApp();
  const [open, setOpen] = useState(false);
  const [review, setReview] = useState<InboxReview>();
  const [chosen, choose] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const available = ideas.filter((i) => !i.trashed);
  const book = useContext(PlotContext);
  const random = () => {
    // A book idea can have an adoption record without a manual change of status.
    const used = new Set(
      projectId ? book?.plot.edges.filter((e) => e.from.kind === 'idea').map((e) => e.from.id) : []
    );
    const items = available.filter((i) => !used.has(i.id) && (i.state === 'inbox' || i.state === 'developing'));
    if (!items.length) {
      message.info('暂无尚未采用的灵感可供回顾');
      return;
    }
    const pool = items.length > 1 ? items.filter((i) => i.id !== current?.id) : items;
    pick(pool[Math.floor(Math.random() * pool.length)]!.id);
  };
  const action = async (mode: 'backup' | 'preview' | 'restore') => {
    setBusy(true);
    try {
      const api = window.novelWorkshop.studio;
      if (mode === 'backup') {
        const r = await api.backup();
        if (!r.ok) throw new Error(r.error.message);
        modal.success({ title: '收件箱备份已保存', content: r.data });
      } else if (mode === 'preview') {
        const r = await api.preview();
        if (!r.ok) throw new Error(r.error.message);
        if (r.data) {
          setReview(r.data);
          choose(r.data.entries.filter((e) => !e.local).map((e) => e.item.id));
        }
      } else if (review) {
        const r = await api.restore({ token: review.token, ids: chosen });
        if (!r.ok) throw new Error(r.error.message);
        message.success('已恢复 ' + r.data + ' 条灵感');
        setReview(undefined);
        reload();
      }
    } catch (e) {
      message.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <div className="idea-tools">
        <Button size="small" disabled={!available.length} onClick={() => setOpen(true)}>
          整理灵感
        </Button>
        <Button size="small" onClick={random}>
          随机回顾
        </Button>
        {!projectId && (
          <>
            <Button size="small" disabled={busy} onClick={() => void action('backup')}>
              备份
            </Button>
            <Button size="small" disabled={busy} onClick={() => void action('preview')}>
              恢复
            </Button>
          </>
        )}
      </div>
      {open && (
        <Organizer
          projectId={projectId}
          available={available}
          initial={current && !current.trashed ? current : available[0]!}
          close={(id) => {
            setOpen(false);
            if (id) reload(id);
          }}
        />
      )}
      {review && (
        <Modal
          open
          width={730}
          title="恢复灵感收件箱"
          confirmLoading={busy}
          onCancel={() => setReview(undefined)}
          okText={'恢复所选 ' + chosen.length + ' 条'}
          okButtonProps={{ disabled: !chosen.length }}
          onOk={() => void action('restore')}
        >
          <p>
            默认只恢复本地缺少的条目。勾选同编号条目会用备份覆盖本地版本，包括状态与标签。已复制到作品的副本不受影响。
          </p>
          <div className="inbox-review">
            {!review.entries.length && '备份为空'}
            {review.entries.map(({ item, local }) => (
              <article key={item.id}>
                <Checkbox
                  checked={chosen.includes(item.id)}
                  onChange={(e) =>
                    choose(e.target.checked ? [...chosen, item.id] : chosen.filter((id) => id !== item.id))
                  }
                >
                  <Tag>{local ? '同编号 · 覆盖' : '新增'}</Tag>
                  {title(item)}
                </Checkbox>
                <div className="merge-columns">
                  {[item, local].map(
                    (v, i) =>
                      v && (
                        <div key={i}>
                          <small>
                            {i ? '本地' : '备份'} · {new Date(v.updatedAt).toLocaleString()} ·{' '}
                            {v.trashed ? '回收站' : ideaStates[v.state]}
                          </small>
                          <strong>
                            {v.title}　{v.category}　{v.tags.join('、')}
                          </strong>
                          <p>{v.content}</p>
                        </div>
                      )
                  )}
                </div>
              </article>
            ))}
          </div>
        </Modal>
      )}
    </>
  );
}

function Organizer({
  available,
  initial,
  projectId,
  close
}: {
  available: Idea[];
  initial: Idea;
  projectId: string | null;
  close: (id?: string) => void;
}) {
  const { message } = App.useApp();
  const [mode, change] = useState('添加标签');
  const [ids, select] = useState([initial.id]);
  const [tags, setTags] = useState<string[]>([]);
  const [category, setCategory] = useState('');
  const [related, setRelated] = useState(initial.related ?? []);
  const [name, setName] = useState('');
  const [point, setPoint] = useState(0);
  const [busy, setBusy] = useState(false);
  const selected = ids.map((id) => available.find((i) => i.id === id)!).filter(Boolean);
  const many = !['关联灵感', '拆分'].includes(mode);
  const options = available.map((i) => ({ value: i.id, label: title(i) }));
  const split = [initial.content.slice(0, point), initial.content.slice(point)];
  const merged = selected.map((i) => (i.title ? i.title + '\n' : '') + i.content).join('\n\n');
  const submit = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const born = (content: string, title: string, parents: Idea[]): IdeaInput => ({
        id: crypto.randomUUID(),
        revision: 0,
        state: 'inbox',
        title: title.slice(0, 120),
        content,
        related: parents.map((i) => i.id),
        starred: false,
        trashed: false,
        category: parents[0]?.category,
        tags: [...new Set(parents.flatMap((p) => p.tags))]
      });
      let items: IdeaInput[];
      if (mode === '合并') items = [born(merged, name || '合并 · ' + title(selected[0]!), selected)];
      else if (mode === '拆分')
        items = split.map((part, i) => born(part, '片段 ' + (i + 1) + ' · ' + title(initial), [initial]));
      else if (mode === '关联灵感') items = [{ ...initial, related }];
      else
        items = selected.map((i) =>
          mode === '设置分类'
            ? { ...i, category: category.trim() }
            : {
                ...i,
                tags:
                  mode === '添加标签'
                    ? [...new Set([...i.tags, ...tags])]
                    : i.tags.filter((t) => !tags.includes(t))
              }
        );
      const result = await window.novelWorkshop.studio.organize({ projectId, items });
      if (!result.ok) throw new Error(result.error.message);
      message.success('已保存 ' + result.data.length + ' 条灵感');
      close(result.data[0]?.id);
    } catch (e) {
      message.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal
      open
      maskClosable={false}
      title="整理灵感"
      width={650}
      confirmLoading={busy}
      onCancel={() => close()}
      onOk={() => void submit()}
      okText="确认整理"
      okButtonProps={{
        disabled:
          (many && !selected.length) ||
          (mode === '合并' && selected.length < 2) ||
          (mode === '拆分' && !split.every((v) => v.trim())) ||
          (mode.endsWith('标签') && !tags.length)
      }}
    >
      <div className="plot-form">
        <Select
          value={mode}
          onChange={change}
          options={['添加标签', '移除标签', '设置分类', '关联灵感', '合并', '拆分'].map((value) => ({
            value,
            label: value
          }))}
        />
        {many ? (
          <Select
            mode="multiple"
            value={ids}
            onChange={select}
            optionFilterProp="label"
            options={options}
            placeholder="选择要整理的灵感"
          />
        ) : (
          <strong>{title(initial)}</strong>
        )}
        {mode.endsWith('标签') && (
          <Select
            mode="tags"
            placeholder="输入后按回车"
            value={tags}
            tokenSeparators={['，', ',']}
            onChange={setTags}
            options={[...new Set(available.flatMap((i) => i.tags))].map((value) => ({ value, label: value }))}
          />
        )}
        {mode === '设置分类' && (
          <Input
            maxLength={60}
            placeholder="统一设置分类，留空则清除"
            value={category}
            onChange={(e) => setCategory(e.target.value)}
          />
        )}
        {mode === '关联灵感' && (
          <Select
            mode="multiple"
            optionFilterProp="label"
            value={related}
            onChange={setRelated}
            placeholder="关联其他灵感"
            options={options.filter((o) => o.value !== initial.id)}
          />
        )}
        {mode === '合并' && (
          <>
            <Input
              maxLength={120}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="新灵感标题"
            />
            <small>按选择顺序合并，保留各自原件。标签取并集，沿用第一条分类。合并预览如下。</small>
            <pre>{merged}</pre>
          </>
        )}
        {mode === '拆分' && (
          <>
            <small>在原文中点击拆分位置。保留原件，生成两条带来源关联的灵感。</small>
            <Input.TextArea
              rows={5}
              readOnly
              value={initial.content}
              onSelect={(e) => setPoint(e.currentTarget.selectionStart)}
              onClick={(e) => setPoint(e.currentTarget.selectionStart)}
            />
            <div className="merge-columns">
              {split.map((s, i) => (
                <pre key={i}>{s}</pre>
              ))}
            </div>
          </>
        )}
      </div>
    </Modal>
  );
}
