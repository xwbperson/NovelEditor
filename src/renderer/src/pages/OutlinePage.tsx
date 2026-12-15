import { useSectionSave } from '../features/writing/useSectionSave';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import { App, Button, Dropdown, Empty, Form, Input, Modal, Select, Space, Tag, Typography } from 'antd';
import type { MenuProps } from 'antd';
import { AimOutlined, DeleteOutlined, EnvironmentOutlined, PlusOutlined, SaveOutlined } from '@ant-design/icons';
import type { OutlineNode, OutlineStatus, VolumeSummary } from '@shared/types/domain';
import { chapterDisplayTitle, volumeDisplayTitle } from '@shared/utils/numbering';
import { LinkedChapters } from '../components/LinkedChapters';

type OutlinePageProps = {
  projectId: string;
  volumes: VolumeSummary[];
  focusNodeId?: string;
  onOpenChapter: (chapterId: string) => void;
};

type OutlineFormValue = {
  title: string;
  status: OutlineStatus;
  linkedChapterIds?: string[];
  content?: string;
};

type OutlineTreeNode = {
  node: OutlineNode;
  children: OutlineTreeNode[];
};

type OutlineEdgePath = {
  key: string;
  d: string;
  arrow: string;
  status: OutlineStatus;
};

type OutlineCanvasSize = {
  width: number;
  height: number;
};

type OutlineViewport = {
  x: number;
  y: number;
  scale: number;
};

type OutlinePanState = {
  pointerId: number;
  startX: number;
  startY: number;
  originX: number;
  originY: number;
};

type OutlineNodeAction = 'add-sibling' | 'add-child' | 'delete';

const DEFAULT_OUTLINE_VIEWPORT: OutlineViewport = { x: 0, y: 0, scale: 1 };
const MIN_OUTLINE_SCALE = 0.5;
const MAX_OUTLINE_SCALE = 1.8;
const LOCATE_ROOT_TOP_OFFSET = 72;

const statusOptions: Array<{ value: OutlineStatus; label: string }> = [
  { value: 'idea', label: '想法' },
  { value: 'planned', label: '已规划' },
  { value: 'writing', label: '写作中' },
  { value: 'done', label: '已完成' },
  { value: 'discarded', label: '废弃' }
];

const statusMeta: Record<OutlineStatus, { label: string; color: string }> = {
  idea: { label: '想法', color: 'default' },
  planned: { label: '已规划', color: 'processing' },
  writing: { label: '写作中', color: 'warning' },
  done: { label: '已完成', color: 'success' },
  discarded: { label: '废弃', color: 'error' }
};

function buildOutlineTree(nodes: OutlineNode[]): OutlineTreeNode[] {
  const byParent = new Map<string, OutlineNode[]>();
  const sortedNodes = [...nodes].sort((a, b) => {
    if ((a.parentId ?? '') !== (b.parentId ?? '')) {
      return (a.parentId ?? '').localeCompare(b.parentId ?? '');
    }
    if (a.sortOrder !== b.sortOrder) {
      return a.sortOrder - b.sortOrder;
    }
    return a.createdAt.localeCompare(b.createdAt);
  });

  for (const node of sortedNodes) {
    const parentKey = node.parentId ?? 'root';
    byParent.set(parentKey, [...(byParent.get(parentKey) ?? []), node]);
  }

  const toTree = (parentKey: string): OutlineTreeNode[] =>
    (byParent.get(parentKey) ?? []).map((node) => ({
      node,
      children: toTree(node.id)
    }));

  return toTree('root');
}

function chapterOptions(volumes: VolumeSummary[]): Array<{ value: string; label: string }> {
  return volumes.flatMap((volume, volumeIndex) =>
    (volume.chapters ?? []).map((chapter, chapterIndex) => ({
      value: chapter.id,
      label: `${volumeDisplayTitle(volumeIndex + 1, volume.title)} / ${chapterDisplayTitle(chapterIndex + 1, chapter.title)}`
    }))
  );
}

function placeNodeAfter(nodes: OutlineNode[], nodeId: string, afterNodeId: string): OutlineNode[] {
  const node = nodes.find((item) => item.id === nodeId);
  const afterNode = nodes.find((item) => item.id === afterNodeId);
  if (!node || !afterNode || (node.parentId ?? null) !== (afterNode.parentId ?? null)) {
    return nodes;
  }

  const siblingIds = nodes
    .filter((item) => (item.parentId ?? null) === (afterNode.parentId ?? null) && item.id !== nodeId)
    .sort((a, b) => {
      if (a.sortOrder !== b.sortOrder) {
        return a.sortOrder - b.sortOrder;
      }
      return a.createdAt.localeCompare(b.createdAt);
    })
    .map((item) => item.id);
  const afterIndex = siblingIds.indexOf(afterNodeId);
  if (afterIndex < 0) {
    return nodes;
  }

  const orderedSiblingIds = [
    ...siblingIds.slice(0, afterIndex + 1),
    nodeId,
    ...siblingIds.slice(afterIndex + 1)
  ];
  const sortOrderById = new Map(orderedSiblingIds.map((id, index) => [id, index]));

  return nodes.map((item) => {
    const sortOrder = sortOrderById.get(item.id);
    return sortOrder === undefined ? item : { ...item, sortOrder };
  });
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function canStartCanvasPan(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) {
    return false;
  }

  return !target.closest(
    '.outline-flow-card, .outline-node-title-input, button, input, textarea, .ant-select, .ant-dropdown, .ant-modal'
  );
}

function blurActiveElement(): void {
  const activeElement = document.activeElement;
  if (activeElement instanceof HTMLElement) {
    activeElement.blur();
  }
}

export function OutlinePage({ projectId, volumes, focusNodeId, onOpenChapter }: OutlinePageProps): JSX.Element {
  const { message, modal } = App.useApp();
  const [form] = Form.useForm<OutlineFormValue>();
  const [nodes, setNodes] = useState<OutlineNode[]>([]);
  const [selectedId, setSelectedId] = useState<string>();
  const [detailNodeId, setDetailNodeId] = useState<string>();
  const [editingNodeId, setEditingNodeId] = useState<string>();
  const [editingTitle, setEditingTitle] = useState('');
  const [contextMenuNodeId, setContextMenuNodeId] = useState<string>();
  const [outlineViewport, setOutlineViewport] = useState<OutlineViewport>(DEFAULT_OUTLINE_VIEWPORT);
  const [isPanningOutline, setIsPanningOutline] = useState(false);
  const outlineMapRef = useRef<HTMLDivElement | null>(null);
  const outlineCanvasRef = useRef<HTMLDivElement | null>(null);
  const outlineNodeRefs = useRef(new Map<string, HTMLElement>());
  const outlineViewportRef = useRef<OutlineViewport>(DEFAULT_OUTLINE_VIEWPORT);
  const outlinePanRef = useRef<OutlinePanState | null>(null);
  const [outlineEdges, setOutlineEdges] = useState<OutlineEdgePath[]>([]);
  const [outlineCanvasSize, setOutlineCanvasSize] = useState<OutlineCanvasSize>({ width: 0, height: 0 });

  const detailNode = nodes.find((node) => node.id === detailNodeId);
  const chapters = useMemo(() => chapterOptions(volumes), [volumes]);
  const outlineTree = useMemo(() => buildOutlineTree(nodes), [nodes]);
  const rootNodes = useMemo(() => outlineTree.map((treeNode) => treeNode.node), [outlineTree]);

  const load = async (): Promise<OutlineNode[]> => {
    const result = await window.novelWorkshop.outline.list(projectId);
    if (result.ok) {
      setNodes(result.data);
      setSelectedId((current) => current ?? result.data[0]?.id);
      return result.data;
    }

    message.error(result.error.message);
    return [];
  };

  useEffect(() => {
    void load();
  }, [projectId]);

  useEffect(() => {
    setOutlineViewport(DEFAULT_OUTLINE_VIEWPORT);
  }, [projectId]);

  useEffect(() => {
    outlineViewportRef.current = outlineViewport;
  }, [outlineViewport]);

  useEffect(() => {
    if (focusNodeId) {
      setSelectedId(focusNodeId);
      setDetailNodeId(focusNodeId);
    }
  }, [focusNodeId]);

  useEffect(() => {
    if (detailNode) {
      form.setFieldsValue({
        title: detailNode.title,
        status: detailNode.status,
        linkedChapterIds: detailNode.linkedChapterIds ?? [],
        content: detailNode.content
      });
    } else {
      form.resetFields();
    }
  }, [detailNode?.id, form]);

  const registerOutlineNode = useCallback(
    (nodeId: string) => (element: HTMLElement | null) => {
      if (element) {
        outlineNodeRefs.current.set(nodeId, element);
      } else {
        outlineNodeRefs.current.delete(nodeId);
      }
    },
    []
  );

  const updateOutlineEdges = useCallback(() => {
    const canvas = outlineCanvasRef.current;
    if (!canvas) return;

    const canvasRect = canvas.getBoundingClientRect();
    const viewportScale = outlineViewportRef.current.scale;
    const nextEdges: OutlineEdgePath[] = [];

    for (const parent of nodes) {
      const parentElement = outlineNodeRefs.current.get(parent.id);
      if (!parentElement) continue;

      const parentRect = parentElement.getBoundingClientRect();
      const parentX = (parentRect.left - canvasRect.left + parentRect.width / 2) / viewportScale;
      const parentY = (parentRect.bottom - canvasRect.top) / viewportScale + 2;
      const children = nodes.filter((node) => node.parentId === parent.id);

      for (const child of children) {
        const childElement = outlineNodeRefs.current.get(child.id);
        if (!childElement) continue;

        const childRect = childElement.getBoundingClientRect();
        const childX = (childRect.left - canvasRect.left + childRect.width / 2) / viewportScale;
        const arrowTipY = (childRect.top - canvasRect.top) / viewportScale - 7;
        const arrowBaseY = arrowTipY - 9;
        const verticalDistance = Math.max(28, arrowBaseY - parentY);
        const controlOffset = Math.max(20, Math.min(56, verticalDistance * 0.48));
        const d = [
          `M ${parentX.toFixed(1)} ${parentY.toFixed(1)}`,
          `C ${parentX.toFixed(1)} ${(parentY + controlOffset).toFixed(1)}`,
          `${childX.toFixed(1)} ${(arrowBaseY - controlOffset).toFixed(1)}`,
          `${childX.toFixed(1)} ${arrowBaseY.toFixed(1)}`
        ].join(' ');
        const arrow = [
          `M ${childX.toFixed(1)} ${arrowTipY.toFixed(1)}`,
          `L ${(childX - 5.8).toFixed(1)} ${arrowBaseY.toFixed(1)}`,
          `L ${(childX + 5.8).toFixed(1)} ${arrowBaseY.toFixed(1)}`,
          'Z'
        ].join(' ');

        nextEdges.push({
          key: `${parent.id}-${child.id}`,
          d,
          arrow,
          status: child.status
        });
      }
    }

    setOutlineCanvasSize({
      width: Math.ceil(canvas.scrollWidth),
      height: Math.ceil(canvas.scrollHeight)
    });
    setOutlineEdges(nextEdges);
  }, [nodes]);

  const handleOutlineWheel = useCallback((event: WheelEvent) => {
    const mapElement = outlineMapRef.current;
    if (!mapElement) return;

    event.preventDefault();
    if (canStartCanvasPan(event.target)) {
      setContextMenuNodeId(undefined);
      blurActiveElement();
    }

    if (!event.ctrlKey) {
      const nextViewport = {
        ...outlineViewportRef.current,
        x: outlineViewportRef.current.x - event.deltaX,
        y: outlineViewportRef.current.y - event.deltaY
      };
      outlineViewportRef.current = nextViewport;
      setOutlineViewport(nextViewport);
      return;
    }

    const rect = mapElement.getBoundingClientRect();
    const pointerX = event.clientX - rect.left;
    const pointerY = event.clientY - rect.top;
    const current = outlineViewportRef.current;
    const nextScale = clamp(
      current.scale * Math.exp(-event.deltaY * 0.0012),
      MIN_OUTLINE_SCALE,
      MAX_OUTLINE_SCALE
    );

    if (nextScale === current.scale) return;

    const contentX = (pointerX - current.x) / current.scale;
    const contentY = (pointerY - current.y) / current.scale;
    const nextViewport = {
      x: pointerX - contentX * nextScale,
      y: pointerY - contentY * nextScale,
      scale: nextScale
    };

    outlineViewportRef.current = nextViewport;
    setOutlineViewport(nextViewport);
  }, []);

  useEffect(() => {
    const mapElement = outlineMapRef.current;
    if (!mapElement) return undefined;

    mapElement.addEventListener('wheel', handleOutlineWheel, { passive: false });
    return () => {
      mapElement.removeEventListener('wheel', handleOutlineWheel);
    };
  }, [handleOutlineWheel, nodes.length]);

  const handleOutlinePointerDown = (event: ReactPointerEvent<HTMLDivElement>): void => {
    if (event.button !== 0 || !canStartCanvasPan(event.target)) return;

    setContextMenuNodeId(undefined);
    blurActiveElement();
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    outlinePanRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      originX: outlineViewportRef.current.x,
      originY: outlineViewportRef.current.y
    };
    setIsPanningOutline(true);
  };

  const handleOutlinePointerMove = (event: ReactPointerEvent<HTMLDivElement>): void => {
    const panState = outlinePanRef.current;
    if (!panState || panState.pointerId !== event.pointerId) return;

    event.preventDefault();
    const nextViewport = {
      ...outlineViewportRef.current,
      x: panState.originX + event.clientX - panState.startX,
      y: panState.originY + event.clientY - panState.startY
    };
    outlineViewportRef.current = nextViewport;
    setOutlineViewport(nextViewport);
  };

  const stopOutlinePan = (event: ReactPointerEvent<HTMLDivElement>): void => {
    const panState = outlinePanRef.current;
    if (!panState || panState.pointerId !== event.pointerId) return;

    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    outlinePanRef.current = null;
    setIsPanningOutline(false);
  };

  const resetOutlineViewport = (): void => {
    setContextMenuNodeId(undefined);
    blurActiveElement();
    outlinePanRef.current = null;
    outlineViewportRef.current = DEFAULT_OUTLINE_VIEWPORT;
    setOutlineViewport(DEFAULT_OUTLINE_VIEWPORT);
    setIsPanningOutline(false);
  };

  const locateRootNode = (nodeId: string): void => {
    const mapElement = outlineMapRef.current;
    const nodeElement = outlineNodeRefs.current.get(nodeId);
    if (!mapElement || !nodeElement) return;

    setContextMenuNodeId(undefined);
    blurActiveElement();
    outlinePanRef.current = null;
    setIsPanningOutline(false);

    const mapRect = mapElement.getBoundingClientRect();
    const nodeRect = nodeElement.getBoundingClientRect();
    const current = outlineViewportRef.current;
    const nodeScreenX = nodeRect.left - mapRect.left + nodeRect.width / 2;
    const nodeScreenY = nodeRect.top - mapRect.top + nodeRect.height / 2;
    const nodeContentX = (nodeScreenX - current.x) / current.scale;
    const nodeContentY = (nodeScreenY - current.y) / current.scale;
    const nextViewport = {
      ...current,
      x: mapRect.width / 2 - nodeContentX * current.scale,
      y: LOCATE_ROOT_TOP_OFFSET - nodeContentY * current.scale
    };

    outlineViewportRef.current = nextViewport;
    setOutlineViewport(nextViewport);
    setSelectedId(nodeId);
  };

  const locateRootMenu: MenuProps = {
    items:
      rootNodes.length > 0
        ? rootNodes.map((node) => ({
            key: node.id,
            label: node.title || '未命名主线'
          }))
        : [{ key: 'empty', label: '暂无主线节点', disabled: true }],
    onClick: ({ key }) => locateRootNode(String(key))
  };

  useLayoutEffect(() => {
    const frame = window.requestAnimationFrame(updateOutlineEdges);
    const observer = new ResizeObserver(() => updateOutlineEdges());

    if (outlineCanvasRef.current) {
      observer.observe(outlineCanvasRef.current);
    }

    for (const element of outlineNodeRefs.current.values()) {
      observer.observe(element);
    }

    window.addEventListener('resize', updateOutlineEdges);

    return () => {
      window.cancelAnimationFrame(frame);
      observer.disconnect();
      window.removeEventListener('resize', updateOutlineEdges);
    };
  }, [outlineTree, updateOutlineEdges]);

  const createNode = async (input?: { parentId?: string | null; afterNodeId?: string | null }): Promise<void> => {
    const isRoot = !input?.parentId;
    const result = await window.novelWorkshop.outline.create({
      projectId,
      parentId: input?.parentId,
      afterNodeId: input?.afterNodeId,
      title: isRoot ? '新的主线节点' : '新的子节点'
    });

    if (result.ok) {
      const loadedNodes = await load();
      if (input?.afterNodeId) {
        setNodes(placeNodeAfter(loadedNodes, result.data.id, input.afterNodeId));
      }
      setSelectedId(result.data.id);
      setDetailNodeId(undefined);
      setEditingNodeId(result.data.id);
      setEditingTitle(result.data.title);
      return;
    }

    message.error(result.error.message);
  };

  const createSiblingNode = async (node: OutlineNode): Promise<void> => {
    await createNode({
      parentId: node.parentId ?? null,
      afterNodeId: node.id
    });
  };

  const createChildNode = async (node: OutlineNode): Promise<void> => {
    await createNode({ parentId: node.id });
  };

  const commitNodeTitle = async (node: OutlineNode): Promise<void> => {
    if (editingNodeId !== node.id) return;

    const title = editingTitle.trim();
    if (!title) {
      message.warning('节点名称不能为空');
      setEditingTitle(node.title);
      return;
    }

    setEditingNodeId(undefined);
    if (title === node.title) return;

    const result = await window.novelWorkshop.outline.update({
      projectId,
      nodeId: node.id,
      title,
      status: node.status,
      linkedChapterIds: node.linkedChapterIds ?? [],
      content: node.content
    });

    if (result.ok) {
      setNodes((items) => items.map((item) => (item.id === result.data.id ? result.data : item)));
      message.success('节点名称已更新');
    } else {
      setEditingNodeId(node.id);
      setEditingTitle(node.title);
      message.error(result.error.message);
    }
  };

  const deleteNode = (node: OutlineNode): void => {
    modal.confirm({
      title: `删除《${node.title}》？`,
      content: '子节点也会一起删除。',
      okText: '删除',
      okButtonProps: { danger: true },
      cancelText: '取消',
      onOk: async () => {
        await autosave.flush();
        const result = await window.novelWorkshop.outline.delete({ projectId, nodeId: node.id });
        if (result.ok) {
          await load();
          setSelectedId((current) => (current === node.id ? undefined : current));
          setDetailNodeId((current) => (current === node.id ? undefined : current));
          setEditingNodeId((current) => (current === node.id ? undefined : current));
        } else {
          message.error(result.error.message);
        }
      }
    });
  };

  const handleNodeAction = (node: OutlineNode, action: OutlineNodeAction): void => {
    setContextMenuNodeId(undefined);
    if (action === 'add-sibling') {
      void createSiblingNode(node);
      return;
    }

    if (action === 'add-child') {
      void createChildNode(node);
      return;
    }

    deleteNode(node);
  };

  const nodeMenu = (node: OutlineNode): MenuProps => ({
    items: [
      { key: 'add-sibling', label: node.parentId ? '在右侧添加同级节点' : '在右侧添加主线节点', icon: <PlusOutlined /> },
      { key: 'add-child', label: '添加子节点', icon: <PlusOutlined /> },
      { type: 'divider' },
      { key: 'delete', label: '删除', danger: true, icon: <DeleteOutlined /> }
    ],
    onClick: ({ key, domEvent }) => {
      domEvent.stopPropagation();
      setContextMenuNodeId(undefined);
      handleNodeAction(node, key as OutlineNodeAction);
    }
  });

  const openNodeDetail = (node: OutlineNode): void => {
    if (editingNodeId === node.id) return;
    setSelectedId(node.id);
    setDetailNodeId(node.id);
  };

  const autosave = useSectionSave(detailNodeId, '大纲', async latest => {
    if (!detailNode) return;

    const value = await form.validateFields();
    if (!value.title?.trim()) throw new Error('请输入节点名称');
    const result = await window.novelWorkshop.outline.update({
      projectId,
      nodeId: detailNode.id,
      title: value.title,
      status: value.status,
      linkedChapterIds: value.linkedChapterIds ?? [],
      content: value.content
    });

    if (!result.ok) throw new Error(result.error.message);
    if (latest()) setNodes(items => items.map(item => item.id === result.data.id ? result.data : item));
  });

  const renderOutlineTreeNode = (treeNode: OutlineTreeNode): JSX.Element => {
    const node = treeNode.node;
    const isEditing = editingNodeId === node.id;
    const cardClassName = `outline-flow-card status-${node.status}${selectedId === node.id ? ' selected' : ''}${isEditing ? ' editing' : ''}`;
    const card = isEditing ? (
      <div className={cardClassName} ref={registerOutlineNode(node.id)}>
        <Input
          className="outline-node-title-input"
          value={editingTitle}
          autoFocus
          onBlur={() => void commitNodeTitle(node)}
          onChange={(event) => setEditingTitle(event.target.value)}
          onClick={(event) => event.stopPropagation()}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.currentTarget.blur();
            }
            if (event.key === 'Escape') {
              setEditingNodeId(undefined);
              setEditingTitle('');
            }
          }}
        />
      </div>
    ) : (
      <button
        className={cardClassName}
        ref={registerOutlineNode(node.id)}
        type="button"
        onClick={() => openNodeDetail(node)}
      >
        <span className="outline-flow-title">{node.title}</span>
      </button>
    );

    return (
      <article className="outline-tree-node" key={node.id}>
        <Dropdown
          trigger={['contextMenu']}
          menu={nodeMenu(node)}
          open={contextMenuNodeId === node.id}
          onOpenChange={(open) => {
            setContextMenuNodeId((current) => (open ? node.id : current === node.id ? undefined : current));
          }}
        >
          {card}
        </Dropdown>
        {treeNode.children.length > 0 ? (
          <div className="outline-tree-children">
            {treeNode.children.map((child) => (
              <div className="outline-tree-child-branch" key={child.node.id}>
                {renderOutlineTreeNode(child)}
              </div>
            ))}
          </div>
        ) : null}
      </article>
    );
  };

  return (
    <section className="workspace-module-pane outline-page">
      <header className="module-header outline-page-header">
        <div>
          <Typography.Title level={2}>大纲管理</Typography.Title>
          <Typography.Text type="secondary">用剧情地图管理主线、分支和节点详情</Typography.Text>
        </div>
        <Space>
          <Button type="primary" icon={<PlusOutlined />} onClick={() => void createNode()}>
            新建主线
          </Button>
        </Space>
      </header>

      <section className="outline-page-workspace">
        <div className="outline-flow-head outline-page-toolbar">
          <Typography.Text type="secondary">右键节点可以新增同级、添加子节点或删除；点击节点查看详情。</Typography.Text>
          <Space size={[6, 6]} wrap>
            {statusOptions.map((status) => (
              <Tag key={status.value} className={`outline-status-tag status-${status.value}`}>
                {status.label}
              </Tag>
            ))}
          </Space>
        </div>

        {nodes.length === 0 ? (
          <div className="outline-empty-state">
            <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="新建主线后会在这里形成剧情走向">
              <Button type="primary" icon={<PlusOutlined />} onClick={() => void createNode()}>
                新建主线
              </Button>
            </Empty>
          </div>
        ) : (
          <div
            className={`outline-tree-map outline-tree-map-page${isPanningOutline ? ' is-panning' : ''}`}
            ref={outlineMapRef}
            onPointerDown={handleOutlinePointerDown}
            onPointerMove={handleOutlinePointerMove}
            onPointerUp={stopOutlinePan}
            onPointerCancel={stopOutlinePan}
          >
            <div className="outline-view-controls">
              <Button
                className="outline-view-control-button"
                icon={<AimOutlined />}
                onClick={resetOutlineViewport}
              >
                恢复视图
              </Button>
              <Dropdown trigger={['click']} menu={locateRootMenu}>
                <Button className="outline-view-control-button" icon={<EnvironmentOutlined />}>
                  定位到
                </Button>
              </Dropdown>
            </div>
            <div
              className="outline-tree-canvas"
              ref={outlineCanvasRef}
              style={{
                transform: `translate3d(${outlineViewport.x}px, ${outlineViewport.y}px, 0) scale(${outlineViewport.scale})`
              }}
            >
              {outlineCanvasSize.width > 0 && outlineCanvasSize.height > 0 ? (
                <svg
                  className="outline-tree-links"
                  width={outlineCanvasSize.width}
                  height={outlineCanvasSize.height}
                  viewBox={`0 0 ${outlineCanvasSize.width} ${outlineCanvasSize.height}`}
                  aria-hidden="true"
                >
                  {outlineEdges.map((edge) => (
                    <g key={edge.key} className={`outline-tree-link-group status-${edge.status}`}>
                      <path className="outline-tree-link" d={edge.d} />
                      <path className="outline-tree-link-arrow" d={edge.arrow} />
                    </g>
                  ))}
                </svg>
              ) : null}
              {outlineTree.map((treeNode) => renderOutlineTreeNode(treeNode))}
            </div>
          </div>
        )}
      </section>

      <Modal
        className="outline-detail-modal"
        title={detailNode ? '节点详情' : '大纲详情'}
        open={Boolean(detailNode)}
        width={680}
        onCancel={() => void autosave.run(() => setDetailNodeId(undefined))}
        footer={[
          <Button key="delete" danger icon={<DeleteOutlined />} disabled={!detailNode} onClick={() => detailNode && deleteNode(detailNode)}>
            删除
          </Button>,
          <Button key="cancel" onClick={() => void autosave.run(() => setDetailNodeId(undefined))}>
            关闭
          </Button>,
          <Button key="save" type="primary" icon={<SaveOutlined />} onClick={() => void autosave.run()}>
            保存
          </Button>
        ]}
      >
        {detailNode ? (
          <div className="outline-detail-editor">
            <div className="outline-detail-title-row">
              <Typography.Text type="secondary">{autosave.text}</Typography.Text>
              <Typography.Title level={4}>{detailNode.title}</Typography.Title>
              <Tag className={`outline-status-tag status-${detailNode.status}`}>{statusMeta[detailNode.status].label}</Tag>
            </div>
            <Form form={form} onValuesChange={autosave.stage} layout="vertical" initialValues={{ status: 'idea' }}>
              <Form.Item name="title" label="节点名称" rules={[{ required: true, message: '请输入节点名称' }]}>
                <Input maxLength={120} />
              </Form.Item>
              <Form.Item name="status" label="状态">
                <Select options={statusOptions} />
              </Form.Item>
              <Form.Item name="linkedChapterIds" label="关联章节">
                <Select
                  mode="multiple"
                  allowClear
                  showSearch
                  maxTagCount="responsive"
                  optionFilterProp="label"
                  options={chapters}
                />
              </Form.Item>
              <div className="reference-panel">
                <Typography.Text strong>反查章节</Typography.Text>
                <LinkedChapters
                  volumes={volumes}
                  chapterIds={detailNode.linkedChapterIds ?? []}
                  emptyText="暂无章节引用这个大纲节点"
                  onOpenChapter={(chapterId) => {
                    void autosave.run(() => onOpenChapter(chapterId));
                  }}
                />
              </div>
              <Form.Item name="content" label="说明">
                <Input.TextArea rows={8} maxLength={4000} />
              </Form.Item>
            </Form>
          </div>
        ) : null}
      </Modal>
    </section>
  );
}
