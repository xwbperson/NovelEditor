import { useState } from 'react';
import { App, Checkbox, Input, Modal } from 'antd';
import type { ChapterDetail } from '@shared/types/domain';
import type { SplitPoint } from '@shared/utils/splitChapter';
import { extractPlainText, countTiptapWords } from '@shared/utils/tiptap';
import { useWorkshopStore } from '../../stores/workshopStore';

export type SplitPreview = { chapter: ChapterDetail; point: SplitPoint; first: unknown; second: unknown };

export function SplitChapter({ preview, close }: { preview: SplitPreview; close: () => void }) {
  const { message } = App.useApp();
  const [title, setTitle] = useState('');
  const [copyLinks, setCopyLinks] = useState(false);
  const [busy, setBusy] = useState(false);
  const { chapter, point, first, second } = preview;
  const submit = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await useWorkshopStore.getState().splitChapter({
        chapterId: chapter.id, projectId: chapter.projectId, updatedAt: chapter.updatedAt,
        expectedContent: chapter.contentJson, point, title, copyLinks
      });
      message.success('已拆分并打开新章，原章历史中保留了完整正文');
    } catch (error) {
      message.error(error instanceof Error ? error.message : '拆分失败，请重试');
      setBusy(false);
    }
  };
  return <Modal title="从光标处拆分章节" open width={620} onCancel={close}
    maskClosable={!busy} closable={!busy} keyboard={!busy} cancelButtonProps={{ disabled: busy }}
    onOk={() => void submit()} confirmLoading={busy} okText="拆分并打开新章" cancelText="取消">
    <div className="split-chapter">
      <div><strong>原章结尾 · {countTiptapWords(first)} 字</strong>
        <p>{extractPlainText(first).slice(-105)}</p></div>
      <div><strong>新章开头 · {countTiptapWords(second)} 字</strong>
        <p>{extractPlainText(second).slice(0, 105)}</p></div>
      <Input autoFocus placeholder="新章名称（可留空，章号自动生成）" value={title} onChange={e => setTitle(e.target.value)} />
      <Checkbox checked={copyLinks} onChange={event => setCopyLinks(event.target.checked)}>
        同时复制角色、大纲和时间线关联到新章
      </Checkbox>
      <span>新章排在原章之后。原章保留备注、伏笔、全部关联和拆分前的历史版本。恢复历史不会删除新章。</span>
    </div>
  </Modal>;
}
