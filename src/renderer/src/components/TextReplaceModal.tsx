import { useState } from 'react';
import {
  App,
  Button,
  Checkbox,
  Empty,
  Input,
  List,
  Modal,
  Space,
  Tag,
  Typography
} from 'antd';
import {
  SearchOutlined,
  SwapOutlined
} from '@ant-design/icons';
import { volumeDisplayTitle, chapterDisplayTitle } from '@shared/utils/numbering';
import { useWorkshopStore } from '../stores/workshopStore';
import { findStringMatchIndexes } from '@shared/utils/tiptap';
import type { TextReplacePreview, TextReplaceResult } from '@shared/types/domain';
export type FindValues = { query: string; replacement: string; caseSensitive: boolean };

type TextReplaceModalProps = {
  projectId: string;
  initial: FindValues;
  numbering: 'book' | 'volume';
  onBeforeBookPreview: () => Promise<void>;
  onBookReplaced: (result: TextReplaceResult) => Promise<void>;
  onClose: () => void;
};

export function TextReplaceModal({
  projectId, initial, numbering, onBeforeBookPreview, onBookReplaced, onClose
}: TextReplaceModalProps): JSX.Element {
  const { message, modal } = App.useApp();
  const [query, setQuery] = useState(initial.query);
  const [replacement, setReplacement] = useState(initial.replacement);
  const [caseSensitive, setCaseSensitive] = useState(initial.caseSensitive);
  const [selected, setSelected] = useState<string[]>([]);
  const [bookPreview, setBookPreview] = useState<TextReplacePreview>();
  const [previewing, setPreviewing] = useState(false);
  const [replacing, setReplacing] = useState(false);
  const normalizedQuery = query.trim();

  const volumes = useWorkshopStore(state => state.volumes);
  const titles = new Map<string, string>();
  let position = 0;
  volumes.forEach((volume, v) => {
    const prefix = volumeDisplayTitle(v + 1, volume.title);
    volume.chapters?.forEach((chapter, c) => {
      position++;
      titles.set(chapter.id, prefix + ' / ' + chapterDisplayTitle(numbering === 'book' ? position : c + 1, chapter.title));
    });
  });
  const selectedIds = new Set(selected);
  const chosen = bookPreview?.chapters.filter(chapter => selectedIds.has(chapter.chapterId)) ?? [];
  const count = chosen.reduce((sum, chapter) => sum + chapter.matchCount, 0);

  const previewBookReplace = async (): Promise<void> => {
    if (!normalizedQuery) {
      return;
    }
    setPreviewing(true);
    try {
      await onBeforeBookPreview();
      const result = await window.novelWorkshop.search.previewTextReplace({
        projectId,
        query: normalizedQuery,
        replacement,
        caseSensitive
      });
      if (!result.ok) {
        message.error(result.error.message);
        return;
      }
      setSelected(result.data.chapters.map(chapter => chapter.chapterId));
      setBookPreview(result.data);
    } catch (error) {
      message.error(error instanceof Error ? error.message : '全书查找失败');
    } finally {
      setPreviewing(false);
    }
  };

  const confirmBookReplace = (): void => {
    if (!bookPreview || !count) {
      return;
    }
    modal.confirm({
      title: '确认替换所选章节？',
      content: `将修改 ${chosen.length} 章，共 ${count} 处。${bookPreview.replacement ? `将「${bookPreview.query}」替换为「${bookPreview.replacement}」。` : `将删除所有选中的「${bookPreview.query}」。`}每章会保留替换前的历史版本。`,
      okText: '确认替换',
      okButtonProps: { danger: true },
      cancelText: '取消',
      onOk: async () => {
        setReplacing(true);
        try {
          const result = await window.novelWorkshop.search.applyTextReplace({
            projectId,
            query: bookPreview.query,
            replacement: bookPreview.replacement,
            caseSensitive: bookPreview.caseSensitive,
            selectedChapterIds: selected,
            chapters: bookPreview.chapters.map((chapter) => ({
              chapterId: chapter.chapterId,
              updatedAt: chapter.updatedAt,
              matchCount: chapter.matchCount
            }))
          });
          if (!result.ok) {
            message.error(result.error.message);
            setBookPreview(undefined);
            return;
          }
          await onBookReplaced(result.data);
          message.success(`所选章节已替换 ${result.data.replacementCount} 处`);
          onClose();
        } catch (error) {
          message.error(error instanceof Error ? error.message : '全书替换失败');
        } finally {
          setReplacing(false);
        }
      }
    });
  };

  return (
    <Modal
      className="text-replace-modal"
      title="全书查找与替换"
      open
      width={760}
      footer={null}
      keyboard={!replacing}
      closable={!replacing}
      maskClosable={!replacing}
      onCancel={onClose}
    >
      <div className="text-replace-layout">
        <div className="text-replace-fields">
          <label>
            <span>查找内容</span>
            <Input
              autoFocus
              allowClear
              prefix={<SearchOutlined />}
              value={query}
              placeholder="输入要查找的文字"
              disabled={previewing || replacing}
              onChange={event => { setBookPreview(undefined); setQuery(event.target.value); }}
            />
          </label>
          <label>
            <span>替换为</span>
            <Input
              allowClear
              prefix={<SwapOutlined />}
              value={replacement}
              placeholder="留空表示删除命中内容"
              disabled={previewing || replacing}
              onChange={event => { setBookPreview(undefined); setReplacement(event.target.value); }}
            />
          </label>
        </div>

        <Checkbox
          checked={caseSensitive}
          disabled={previewing || replacing}
          onChange={event => { setBookPreview(undefined); setCaseSensitive(event.target.checked); }}
        >
          区分大小写
        </Checkbox>

        <section className="text-replace-book">
          <div className="text-replace-book-actions">
            <Typography.Text type="secondary">
              先预览，再勾选章节。跨格式替换沿用首字样式。
            </Typography.Text>
            <Space>
              <Button
                icon={<SearchOutlined />}
                loading={previewing}
                disabled={!normalizedQuery}
                onClick={() => void previewBookReplace()}
              >
                预览全书
              </Button>
              <Button
                type="primary"
                danger
                loading={replacing}
                disabled={!count || previewing}
                onClick={confirmBookReplace}
              >
                替换所选{count ? ` · ${count} 处` : ''}
              </Button>
            </Space>
          </div>

          <div className="text-replace-preview">
            {!bookPreview ? (
              <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="尚未生成替换预览" />
            ) : bookPreview.totalMatches === 0 ? (
              <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="全书正文没有匹配内容" />
            ) : (
              <>
                <div className="text-replace-preview-summary">
                  <Typography.Text strong>
                    <Checkbox checked={selected.length === bookPreview.chapters.length}
                      indeterminate={!!selected.length && selected.length < bookPreview.chapters.length}
                      onChange={event => setSelected(event.target.checked ? bookPreview.chapters.map(c => c.chapterId) : [])}>
                      全选
                    </Checkbox>
                    已选 {chosen.length} / {bookPreview.chapters.length} 章，共 {count} 处
                  </Typography.Text>
                </div>
                <List
                  rowKey="chapterId"
                  dataSource={bookPreview.chapters}
                  renderItem={(chapter) => (
                    <List.Item>
                      <List.Item.Meta
                        title={
                          <Space size={8} wrap>
                            <Checkbox checked={selectedIds.has(chapter.chapterId)}
                              onChange={event => setSelected(ids => event.target.checked
                                ? [...ids, chapter.chapterId] : ids.filter(id => id !== chapter.chapterId))}>
                              {titles.get(chapter.chapterId) ?? (chapter.chapterTitle || '未命名章节')}
                            </Checkbox>
                            <Tag>{chapter.matchCount} 处</Tag>
                          </Space>
                        }
                        description={
                          <div className="text-replace-snippets">
                            {chapter.snippets.map((snippet, index) => (
                              <Typography.Text
                                key={`${chapter.chapterId}-${index}`}
                                type="secondary"
                              >
                                <HighlightedText
                                  text={snippet}
                                  query={bookPreview.query}
                                  caseSensitive={bookPreview.caseSensitive}
                                />
                              </Typography.Text>
                            ))}
                          </div>
                        }
                      />
                    </List.Item>
                  )}
                />
              </>
            )}
          </div>
        </section>
      </div>
    </Modal>
  );
}

function HighlightedText({
  text,
  query,
  caseSensitive
}: {
  text: string;
  query: string;
  caseSensitive: boolean;
}): JSX.Element {
  const indexes = findStringMatchIndexes(text, query, caseSensitive);
  let cursor = 0;
  const pieces = indexes.map(index => {
    const before = text.slice(cursor, index);
    cursor = index + query.length;
    return <span key={index}>{before}<mark>{text.slice(index, cursor)}</mark></span>;
  });
  return <>{pieces}{text.slice(cursor)}</>;
}
