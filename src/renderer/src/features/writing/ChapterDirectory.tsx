import { chapterSaveMessage } from './useChapterSave';
import { useStudio } from './studio';
import { useLayoutEffect, useRef, useMemo, useState } from 'react';
import { App, Button, Dropdown, Form, Input, Modal, Radio, Space, Tooltip, Tree, Typography } from 'antd';
import type { DataNode } from 'antd/es/tree';
import type { MenuProps } from 'antd';
import type { DeleteVolumeStrategy } from '@shared/types/api';
import {
  ArrowDownOutlined,
  ArrowUpOutlined,
  DeleteOutlined,
  EditOutlined,
  FileAddOutlined,
  FileTextOutlined,
  FolderAddOutlined,
  FolderOutlined,
  LeftOutlined
} from '@ant-design/icons';
import type { ChapterSummary, VolumeSummary } from '@shared/types/domain';
import { chapterDisplayTitle, volumeDisplayTitle } from '@shared/utils/numbering';
import { useWorkshopStore } from '../../stores/workshopStore';
import {
  type DirectoryDraftVolume,
  type ChapterNumberingMode,
  type DirectoryDropInfo,
  chapterTreeKey,
  volumeTreeKey,
  extractChapterId,
  extractVolumeId,
  chapterDisplayOrder,
  cloneDirectoryVolumes,
  findChapterLocation,
  swapItems,
  moveVolumeToIndex,
  moveChapterToLocation,
  relativeDropPosition
} from './directory';

type CreateChapterValue = {
  title?: string;
};

interface DirectoryProps {
  directoryEditMode: boolean;
  setDirectoryEditMode: (editing: boolean) => void;
  saveNow: () => Promise<void>;
  chapterNumberingMode: ChapterNumberingMode;
  setChapterNumberingMode: React.Dispatch<React.SetStateAction<ChapterNumberingMode>>;
  onCollapse: () => void;
  onResize: React.PointerEventHandler<HTMLDivElement>;
}

export function ChapterDirectory({
  directoryEditMode,
  setDirectoryEditMode,
  saveNow,
  chapterNumberingMode,
  setChapterNumberingMode,
  onCollapse,
  onResize
}: DirectoryProps) {
  const { state: studio } = useStudio();
  const { modal, message } = App.useApp();
  const [chapterForm] = Form.useForm<CreateChapterValue>();
  const [createChapterTarget, setCreateChapterTarget] = useState<{ volumeId: string; afterChapterId?: string }>();
  const [directoryDraft, setDirectoryDraft] = useState<DirectoryDraftVolume[]>([]);
  const volumes = useWorkshopStore((state) => state.volumes);
  const currentChapter = useWorkshopStore((state) => state.currentChapter);
  const createVolume = useWorkshopStore((state) => state.createVolume);
  const updateVolume = useWorkshopStore((state) => state.updateVolume);
  const deleteVolume = useWorkshopStore((state) => state.deleteVolume);
  const splitVolumeAfterChapter = useWorkshopStore((state) => state.splitVolumeAfterChapter);
  const reorderDirectory = useWorkshopStore((state) => state.reorderDirectory);
  const createChapter = useWorkshopStore((state) => state.createChapter);
  const selectChapter = useWorkshopStore((state) => state.selectChapter);
  const updateChapterTitle = useWorkshopStore((state) => state.updateChapterTitle);
  const deleteChapter = useWorkshopStore((state) => state.deleteChapter);

  const directoryVolumes = useMemo(
    () => (directoryEditMode ? directoryDraft : cloneDirectoryVolumes(volumes)),
    [directoryEditMode, directoryDraft, volumes]
  );

  const handleSelectChapter = async (chapterId: string): Promise<void> => {
    if (chapterId === currentChapter?.id) {
      return;
    }

    try {
      await saveNow();
      await selectChapter(chapterId);
    } catch {
      message.error({ key: chapterSaveMessage, content: '当前章节保存失败，已取消切换' });
    }
  };

  const handleCreateChapter = async (): Promise<void> => {
    if (!createChapterTarget) {
      return;
    }

    const value = await chapterForm.validateFields();
    try {
      await saveNow();
    } catch {
      message.error({ key: chapterSaveMessage, content: '当前章节保存失败，已取消新建' });
      return;
    }
    await createChapter(createChapterTarget.volumeId, value.title, createChapterTarget.afterChapterId);
    chapterForm.resetFields();
    setCreateChapterTarget(undefined);
  };

  const startDirectoryEdit = async (): Promise<void> => {
    try {
      await saveNow();
      setDirectoryDraft(cloneDirectoryVolumes(volumes));
      setDirectoryEditMode(true);
    } catch {
      message.error({ key: chapterSaveMessage, content: '当前章节保存失败，暂时不能编辑目录' });
    }
  };

  const cancelDirectoryEdit = (): void => {
    setDirectoryDraft([]);
    setDirectoryEditMode(false);
  };

  const saveDirectoryEdit = async (): Promise<void> => {
    try {
      await saveNow();
      await reorderDirectory(
        directoryDraft.map((volume) => ({
          volumeId: volume.id,
          chapterIds: volume.chapters.map((chapter) => chapter.id)
        }))
      );
      setDirectoryDraft([]);
      setDirectoryEditMode(false);
      message.success('目录顺序已保存');
    } catch {
      message.error('目录顺序保存失败');
    }
  };

  const moveDraftVolume = (volumeId: string, direction: -1 | 1): void => {
    setDirectoryDraft((items) => {
      const index = items.findIndex((volume) => volume.id === volumeId);
      return index >= 0 ? swapItems(items, index, index + direction) : items;
    });
  };

  const moveDraftChapter = (chapterId: string, direction: -1 | 1): void => {
    setDirectoryDraft((items) => {
      const location = findChapterLocation(items, chapterId);
      if (!location) {
        return items;
      }

      const volume = items[location.volumeIndex];
      if (!volume) {
        return items;
      }
      const nextChapterIndex = location.chapterIndex + direction;
      if (nextChapterIndex < 0 || nextChapterIndex >= volume.chapters.length) {
        return items;
      }

      const nextItems = [...items];
      nextItems[location.volumeIndex] = {
        ...volume,
        chapters: swapItems(volume.chapters, location.chapterIndex, nextChapterIndex)
      };
      return nextItems;
    });
  };

  const moveDraftChapterToAdjacentVolume = (chapterId: string, direction: -1 | 1): void => {
    setDirectoryDraft((items) => {
      const location = findChapterLocation(items, chapterId);
      if (!location) {
        return items;
      }

      const targetVolumeIndex = location.volumeIndex + direction;
      if (targetVolumeIndex < 0 || targetVolumeIndex >= items.length) {
        return items;
      }

      const sourceVolume = items[location.volumeIndex];
      const targetVolume = items[targetVolumeIndex];
      if (!sourceVolume || !targetVolume) {
        return items;
      }
      const chapter = sourceVolume.chapters[location.chapterIndex];
      if (!chapter) {
        return items;
      }
      const nextItems = [...items];

      nextItems[location.volumeIndex] = {
        ...sourceVolume,
        chapters: sourceVolume.chapters.filter((item) => item.id !== chapterId)
      };
      nextItems[targetVolumeIndex] = {
        ...targetVolume,
        chapters: [...targetVolume.chapters, chapter]
      };
      return nextItems;
    });
  };

  const handleDirectoryDrop = (info: DirectoryDropInfo): void => {
    if (!directoryEditMode) {
      return;
    }

    const draggedVolumeId = extractVolumeId(info.dragNode.key);
    const draggedChapterId = extractChapterId(info.dragNode.key);
    const targetVolumeId = extractVolumeId(info.node.key);
    const targetChapterId = extractChapterId(info.node.key);
    const dropPosition = relativeDropPosition(info);

    setDirectoryDraft((items) => {
      if (draggedVolumeId) {
        if (targetVolumeId && info.dropToGap) {
          const targetVolumeIndex = items.findIndex((volume) => volume.id === targetVolumeId);
          return targetVolumeIndex >= 0
            ? moveVolumeToIndex(items, draggedVolumeId, targetVolumeIndex + (dropPosition > 0 ? 1 : 0))
            : items;
        }

        if (targetChapterId) {
          const targetLocation = findChapterLocation(items, targetChapterId);
          return targetLocation
            ? moveVolumeToIndex(items, draggedVolumeId, targetLocation.volumeIndex + (dropPosition > 0 ? 1 : 0))
            : items;
        }

        return items;
      }

      if (!draggedChapterId) {
        return items;
      }

      if (targetVolumeId) {
        const targetVolume = items.find((volume) => volume.id === targetVolumeId);
        if (!targetVolume) {
          return items;
        }

        const targetIndex = info.dropToGap && dropPosition < 0 ? 0 : targetVolume.chapters.length;
        return moveChapterToLocation(items, draggedChapterId, targetVolumeId, targetIndex);
      }

      if (targetChapterId) {
        const targetLocation = findChapterLocation(items, targetChapterId);
        const targetVolume = targetLocation ? items[targetLocation.volumeIndex] : undefined;
        if (!targetLocation || !targetVolume) {
          return items;
        }

        return moveChapterToLocation(
          items,
          draggedChapterId,
          targetVolume.id,
          targetLocation.chapterIndex + (dropPosition > 0 ? 1 : 0)
        );
      }

      return items;
    });
  };

  const splitAfterChapter = (volume: VolumeSummary, chapter: ChapterSummary): void => {
    const chapters = volume.chapters ?? [];
    const chapterIndex = chapters.findIndex((item) => item.id === chapter.id);
    if (chapterIndex < 0 || chapterIndex >= chapters.length - 1) {
      message.warning('该章节后没有可拆分到新卷的章节');
      return;
    }

    let nextTitle = '';
    modal.confirm({
      title: '从此章后拆分新卷',
      content: (
        <Form layout="vertical">
          <Form.Item label="新卷卷名" extra="可留空，目录会自动显示卷号。该章后、下一卷前的章节会移入新卷。">
            <Input
              maxLength={80}
              placeholder="例如：风起云涌"
              onChange={(event) => (nextTitle = event.target.value)}
            />
          </Form.Item>
        </Form>
      ),
      okText: '拆分',
      cancelText: '取消',
      onOk: async () => {
        await saveNow();
        await splitVolumeAfterChapter(chapter.id, nextTitle);
        message.success('已拆分新卷');
      }
    });
  };

  const renameVolume = (volume: VolumeSummary): void => {
    let nextTitle = volume.title;
    modal.confirm({
      title: '编辑卷名',
      content: (
        <Input defaultValue={volume.title} maxLength={80} onChange={(event) => (nextTitle = event.target.value)} />
      ),
      okText: '保存',
      cancelText: '取消',
      onOk: async () => {
        await updateVolume(volume.id, nextTitle);
      }
    });
  };

  const renameChapter = (chapter: ChapterSummary): void => {
    let nextTitle = chapter.title;
    modal.confirm({
      title: '编辑章节名',
      content: (
        <Input
          defaultValue={chapter.title}
          maxLength={120}
          onChange={(event) => (nextTitle = event.target.value)}
        />
      ),
      okText: '保存',
      cancelText: '取消',
      onOk: async () => {
        await updateChapterTitle(chapter.id, nextTitle);
      }
    });
  };

  const confirmDeleteVolume = (volume: VolumeSummary): void => {
    const volumeIndex = volumes.findIndex((item) => item.id === volume.id);
    const previousVolume = volumeIndex > 0 ? volumes[volumeIndex - 1] : undefined;
    let strategy: DeleteVolumeStrategy = previousVolume ? 'moveChaptersToPreviousVolume' : 'deleteChapters';
    modal.confirm({
      title: `删除《${volumeDisplayTitle(volumeIndex + 1, volume.title)}》？`,
      content: (
        <Radio.Group
          className="delete-volume-options"
          defaultValue={strategy}
          onChange={(event) => {
            strategy = event.target.value as DeleteVolumeStrategy;
          }}
        >
          <Radio value="moveChaptersToPreviousVolume" disabled={!previousVolume}>
            卷内章节归到上一卷末尾
            {previousVolume ? `（${volumeDisplayTitle(volumeIndex, previousVolume.title)}）` : '（第一卷不可用）'}
          </Radio>
          <Radio value="deleteChapters">直接删除卷和卷内章节</Radio>
        </Radio.Group>
      ),
      okText: '删除',
      okButtonProps: { danger: true },
      cancelText: '取消',
      onOk: async () => {
        await saveNow();
        await deleteVolume(volume.id, strategy);
      }
    });
  };

  const confirmDeleteChapter = (chapter: ChapterSummary): void => {
    modal.confirm({
      title: `删除《${chapter.title}》？`,
      content: '章节删除前会先保存当前编辑器内容。',
      okText: '删除',
      okButtonProps: { danger: true },
      cancelText: '取消',
      onOk: async () => {
        await saveNow();
        await deleteChapter(chapter.id);
      }
    });
  };

  const volumeContextMenu = (volume: DirectoryDraftVolume, volumeIndex: number): MenuProps => ({
    items: [
      directoryEditMode
        ? {
            key: 'move-volume-up',
            label: '卷上移',
            disabled: volumeIndex === 0
          }
        : null,
      directoryEditMode
        ? {
            key: 'move-volume-down',
            label: '卷下移',
            disabled: volumeIndex >= directoryVolumes.length - 1
          }
        : null,
      {
        key: 'create-chapter',
        label: '新建章节',
        disabled: directoryEditMode
      },
      {
        key: 'rename-volume',
        label: '重命名卷',
        disabled: directoryEditMode
      },
      {
        key: 'delete-volume',
        label: '删除卷',
        danger: true,
        disabled: directoryEditMode || volumes.length <= 1
      }
    ].filter(Boolean) as MenuProps['items'],
    onClick: ({ key, domEvent }) => {
      domEvent.stopPropagation();
      if (key === 'move-volume-up') moveDraftVolume(volume.id, -1);
      if (key === 'move-volume-down') moveDraftVolume(volume.id, 1);
      if (key === 'create-chapter') setCreateChapterTarget({ volumeId: volume.id });
      if (key === 'rename-volume') renameVolume(volume);
      if (key === 'delete-volume') confirmDeleteVolume(volume);
    }
  });

  const chapterContextMenu = (
    volume: DirectoryDraftVolume,
    volumeIndex: number,
    chapter: ChapterSummary,
    chapterIndex: number
  ): MenuProps => ({
    items: [
      directoryEditMode
        ? {
            key: 'move-chapter-up',
            label: '章节上移',
            disabled: chapterIndex === 0
          }
        : null,
      directoryEditMode
        ? {
            key: 'move-chapter-down',
            label: '章节下移',
            disabled: chapterIndex >= volume.chapters.length - 1
          }
        : null,
      directoryEditMode
        ? {
            key: 'move-previous-volume',
            label: '移到上一卷',
            disabled: volumeIndex === 0
          }
        : null,
      directoryEditMode
        ? {
            key: 'move-next-volume',
            label: '移到下一卷',
            disabled: volumeIndex >= directoryVolumes.length - 1
          }
        : null,
      {
        key: 'create-after',
        label: '在此后新建章节',
        disabled: directoryEditMode
      },
      {
        key: 'split-after',
        label: '从此章后拆分新卷',
        disabled: directoryEditMode || chapterIndex >= volume.chapters.length - 1
      },
      {
        key: 'rename-chapter',
        label: '重命名章节',
        disabled: directoryEditMode
      },
      {
        key: 'delete-chapter',
        label: '删除章节',
        danger: true,
        disabled: directoryEditMode
      }
    ].filter(Boolean) as MenuProps['items'],
    onClick: ({ key, domEvent }) => {
      domEvent.stopPropagation();
      if (key === 'move-chapter-up') moveDraftChapter(chapter.id, -1);
      if (key === 'move-chapter-down') moveDraftChapter(chapter.id, 1);
      if (key === 'move-previous-volume') moveDraftChapterToAdjacentVolume(chapter.id, -1);
      if (key === 'move-next-volume') moveDraftChapterToAdjacentVolume(chapter.id, 1);
      if (key === 'create-after') setCreateChapterTarget({ volumeId: volume.id, afterChapterId: chapter.id });
      if (key === 'split-after') splitAfterChapter(volume, chapter);
      if (key === 'rename-chapter') renameChapter(chapter);
      if (key === 'delete-chapter') confirmDeleteChapter(chapter);
    }
  });

  const bounds = useRef<HTMLDivElement>(null);
  const tree = useRef<React.ElementRef<typeof Tree>>(null);
  const [height, setHeight] = useState(480);
  useLayoutEffect(() => {
    const observer = new ResizeObserver(([entry]) => {
      if (entry?.contentRect.height) setHeight(Math.max(96, Math.floor(entry.contentRect.height) - 16));
    });
    observer.observe(bounds.current!);
    return () => observer.disconnect();
  }, []);
  useLayoutEffect(() => {
    if (currentChapter) tree.current?.scrollTo({ key: chapterTreeKey(currentChapter.id) });
  }, [currentChapter?.id, height]);
  const treeData = useMemo<DataNode[]>(
    () =>
      directoryVolumes.map((volume, volumeIndex) => ({
        key: volumeTreeKey(volume.id),
        title: () => (
          <Dropdown trigger={['contextMenu']} menu={volumeContextMenu(volume, volumeIndex)}>
            <div className={directoryEditMode ? 'tree-row directory-editing-row' : 'tree-row'}>
              <span className="tree-row-label">
                <FolderOutlined />
                <span className="tree-row-text">{volumeDisplayTitle(volumeIndex + 1, volume.title)}</span>
              </span>
              {directoryEditMode ? (
                <Space size={2} className="tree-row-edit-actions">
                  <Tooltip title="卷上移">
                    <Button
                      size="small"
                      type="text"
                      disabled={volumeIndex === 0}
                      icon={<ArrowUpOutlined />}
                      onClick={(event) => {
                        event.stopPropagation();
                        moveDraftVolume(volume.id, -1);
                      }}
                    />
                  </Tooltip>
                  <Tooltip title="卷下移">
                    <Button
                      size="small"
                      type="text"
                      disabled={volumeIndex >= directoryVolumes.length - 1}
                      icon={<ArrowDownOutlined />}
                      onClick={(event) => {
                        event.stopPropagation();
                        moveDraftVolume(volume.id, 1);
                      }}
                    />
                  </Tooltip>
                </Space>
              ) : null}
              <Space size={2} className="tree-row-actions">
                <Tooltip title={directoryEditMode ? '保存或取消目录编辑后可新建章节' : '新建章节'}>
                  <Button
                    size="small"
                    type="text"
                    disabled={directoryEditMode}
                    icon={<FileAddOutlined />}
                    onClick={(event) => {
                      event.stopPropagation();
                      setCreateChapterTarget({ volumeId: volume.id });
                    }}
                  />
                </Tooltip>
                <Tooltip title={directoryEditMode ? '保存或取消目录编辑后可重命名' : '重命名卷'}>
                  <Button
                    size="small"
                    type="text"
                    disabled={directoryEditMode}
                    icon={<EditOutlined />}
                    onClick={(event) => {
                      event.stopPropagation();
                      renameVolume(volume);
                    }}
                  />
                </Tooltip>
                {volumes.length > 1 ? (
                  <Tooltip title={directoryEditMode ? '保存或取消目录编辑后可删除' : '删除卷'}>
                    <Button
                      size="small"
                      danger
                      type="text"
                      disabled={directoryEditMode}
                      icon={<DeleteOutlined />}
                      onClick={(event) => {
                        event.stopPropagation();
                        confirmDeleteVolume(volume);
                      }}
                    />
                  </Tooltip>
                ) : null}
              </Space>
            </div>
          </Dropdown>
        ),
        children: volume.chapters.map((chapter, chapterIndex) => ({
          key: chapterTreeKey(chapter.id),
          title: () => (
            <Dropdown
              trigger={['contextMenu']}
              menu={chapterContextMenu(volume, volumeIndex, chapter, chapterIndex)}
            >
              <div className={directoryEditMode ? 'tree-row directory-editing-row' : 'tree-row'}>
                <span className="tree-row-label chapter-label">
                  <FileTextOutlined />
                  <span className="tree-row-text">
                    {chapterDisplayTitle(
                      chapterDisplayOrder(directoryVolumes, volumeIndex, chapterIndex, chapterNumberingMode),
                      chapter.title
                    )}
                  </span>
                  {studio.plans[chapter.id] && !directoryEditMode && (
                    <small className="directory-phase" title={studio.plans[chapter.id]?.flags.join('、')}>
                      {studio.plans[chapter.id]?.phase}
                    </small>
                  )}
                  <span className="chapter-count">{chapter.wordCount}</span>
                </span>
                {directoryEditMode ? (
                  <Space size={2} className="tree-row-edit-actions">
                    <Tooltip title="章节上移">
                      <Button
                        size="small"
                        type="text"
                        disabled={chapterIndex === 0}
                        icon={<ArrowUpOutlined />}
                        onClick={(event) => {
                          event.stopPropagation();
                          moveDraftChapter(chapter.id, -1);
                        }}
                      />
                    </Tooltip>
                    <Tooltip title="章节下移">
                      <Button
                        size="small"
                        type="text"
                        disabled={chapterIndex >= volume.chapters.length - 1}
                        icon={<ArrowDownOutlined />}
                        onClick={(event) => {
                          event.stopPropagation();
                          moveDraftChapter(chapter.id, 1);
                        }}
                      />
                    </Tooltip>
                    <Tooltip title="移到上一卷">
                      <Button
                        size="small"
                        type="text"
                        disabled={volumeIndex === 0}
                        onClick={(event) => {
                          event.stopPropagation();
                          moveDraftChapterToAdjacentVolume(chapter.id, -1);
                        }}
                      >
                        上卷
                      </Button>
                    </Tooltip>
                    <Tooltip title="移到下一卷">
                      <Button
                        size="small"
                        type="text"
                        disabled={volumeIndex >= directoryVolumes.length - 1}
                        onClick={(event) => {
                          event.stopPropagation();
                          moveDraftChapterToAdjacentVolume(chapter.id, 1);
                        }}
                      >
                        下卷
                      </Button>
                    </Tooltip>
                  </Space>
                ) : null}
                <Space size={2} className="tree-row-actions">
                  <Tooltip title={directoryEditMode ? '保存或取消目录编辑后可新建章节' : '在此后新建章节'}>
                    <Button
                      size="small"
                      type="text"
                      disabled={directoryEditMode}
                      icon={<FileAddOutlined />}
                      onClick={(event) => {
                        event.stopPropagation();
                        setCreateChapterTarget({ volumeId: volume.id, afterChapterId: chapter.id });
                      }}
                    />
                  </Tooltip>
                  <Tooltip title={directoryEditMode ? '保存或取消目录编辑后可重命名' : '重命名章节'}>
                    <Button
                      size="small"
                      type="text"
                      disabled={directoryEditMode}
                      icon={<EditOutlined />}
                      onClick={(event) => {
                        event.stopPropagation();
                        renameChapter(chapter);
                      }}
                    />
                  </Tooltip>
                  <Tooltip title={directoryEditMode ? '保存或取消目录编辑后可删除' : '删除章节'}>
                    <Button
                      size="small"
                      danger
                      type="text"
                      disabled={directoryEditMode}
                      icon={<DeleteOutlined />}
                      onClick={(event) => {
                        event.stopPropagation();
                        confirmDeleteChapter(chapter);
                      }}
                    />
                  </Tooltip>
                </Space>
              </div>
            </Dropdown>
          )
        }))
      })),
    [chapterNumberingMode, directoryVolumes, directoryEditMode, volumes, saveNow, studio]
  );

  return (
    <>
      <aside className={directoryEditMode ? 'outline-pane is-editing' : 'outline-pane'}>
        <div className="pane-header">
          <span className="pane-header-title">
            <Typography.Text strong>{directoryEditMode ? '目录编辑' : '正文目录'}</Typography.Text>
            {directoryEditMode ? <Typography.Text type="secondary">保存后生效</Typography.Text> : null}
          </span>
          {directoryEditMode ? (
            <Space size={6}>
              <Tooltip title={chapterNumberingMode === 'volume' ? '切换为全书连续章号' : '切换为每卷重新计数'}>
                <Button
                  size="small"
                  onClick={() => setChapterNumberingMode((mode) => (mode === 'volume' ? 'book' : 'volume'))}
                >
                  {chapterNumberingMode === 'volume' ? '卷内章号' : '全书章号'}
                </Button>
              </Tooltip>
              <Button size="small" type="primary" onClick={() => void saveDirectoryEdit()}>
                保存
              </Button>
              <Button size="small" onClick={cancelDirectoryEdit}>
                取消
              </Button>
            </Space>
          ) : (
            <Space size={6}>
              <Tooltip title={chapterNumberingMode === 'volume' ? '切换为全书连续章号' : '切换为每卷重新计数'}>
                <Button
                  size="small"
                  onClick={() => setChapterNumberingMode((mode) => (mode === 'volume' ? 'book' : 'volume'))}
                >
                  {chapterNumberingMode === 'volume' ? '卷内章号' : '全书章号'}
                </Button>
              </Tooltip>
              <Tooltip title="新建卷">
                <Button size="small" icon={<FolderAddOutlined />} onClick={() => void createVolume()} />
              </Tooltip>
              <Tooltip title="编辑目录顺序">
                <Button size="small" icon={<EditOutlined />} onClick={() => void startDirectoryEdit()}>
                  编辑
                </Button>
              </Tooltip>
              <Tooltip title="收起正文目录">
                <Button size="small" icon={<LeftOutlined />} onClick={onCollapse} />
              </Tooltip>
            </Space>
          )}
        </div>
        <div ref={bounds} style={{ flex: 1, minHeight: 0 }}>
          <Tree
            ref={tree}
            height={height}
            virtual
            blockNode
            className="outline-tree"
            draggable={directoryEditMode}
            treeData={treeData}
            defaultExpandAll
            selectedKeys={currentChapter ? [chapterTreeKey(currentChapter.id)] : []}
            onDrop={(info) => handleDirectoryDrop(info as DirectoryDropInfo)}
            onSelect={(keys) => {
              if (directoryEditMode) {
                return;
              }
              const chapterId = keys[0] ? extractChapterId(keys[0]) : undefined;
              if (chapterId) {
                void handleSelectChapter(chapterId);
              }
            }}
          />
        </div>
        <div
          aria-label="调整正文目录宽度"
          className="pane-resize-handle"
          role="separator"
          onPointerDown={onResize}
        />
      </aside>
      <Modal
        title="新建章节"
        open={Boolean(createChapterTarget)}
        okText="创建"
        cancelText="取消"
        onOk={() => void handleCreateChapter()}
        onCancel={() => setCreateChapterTarget(undefined)}
        destroyOnClose
      >
        <Form form={chapterForm} layout="vertical">
          <Form.Item name="title" label="章节名" extra="章号会按目录位置自动显示；这里不用输入“第几章”。">
            <Input autoFocus maxLength={120} />
          </Form.Item>
        </Form>
      </Modal>
    </>
  );
}
