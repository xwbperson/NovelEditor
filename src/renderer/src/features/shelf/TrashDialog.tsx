import { useEffect, useState } from 'react';
import { App, Button, Empty, Modal, Space, Table, Typography } from 'antd';
import { DeleteOutlined, RollbackOutlined } from '@ant-design/icons';
import type { TrashedProjectSummary } from '@shared/types/domain';
import { useWorkshopStore } from '../../stores/workshopStore';

export function TrashDialog({ onClose }: { onClose: () => void }): JSX.Element {
  const { modal, message } = App.useApp();
  const [trashLoading, setTrashLoading] = useState(false);
  const [trashedProjects, setTrashedProjects] = useState<TrashedProjectSummary[]>([]);
  const [restoringTrashId, setRestoringTrashId] = useState<string>();
  const [deletingTrashId, setDeletingTrashId] = useState<string>();
  const [emptyingTrash, setEmptyingTrash] = useState(false);
  const loadProjects = useWorkshopStore((state) => state.loadProjects);
  const trashOperationActive =
    trashLoading || Boolean(restoringTrashId) || Boolean(deletingTrashId) || emptyingTrash;
  const loadTrash = async (): Promise<void> => {
    setTrashLoading(true);
    try {
      const result = await window.novelWorkshop.project.listTrash();
      if (result.ok) {
        setTrashedProjects(result.data);
      } else {
        message.error(result.error.message);
      }
    } catch (error) {
      message.error(error instanceof Error ? error.message : '回收站加载失败');
    } finally {
      setTrashLoading(false);
    }
  };


  useEffect(() => { void loadTrash(); }, []);
  const restoreProject = async (project: TrashedProjectSummary): Promise<void> => {
    setRestoringTrashId(project.trashId);
    try {
      const result = await window.novelWorkshop.project.restore(project.trashId);
      if (!result.ok) {
        message.error(result.error.message);
        return;
      }

      await Promise.all([loadProjects({ background: true }), loadTrash()]);
      message.success(`《${result.data.name}》已恢复`);
    } catch (error) {
      message.error(error instanceof Error ? error.message : '项目恢复失败');
    } finally {
      setRestoringTrashId(undefined);
    }
  };

  const permanentlyDeleteProject = async (project: TrashedProjectSummary): Promise<void> => {
    setDeletingTrashId(project.trashId);
    try {
      const result = await window.novelWorkshop.project.deletePermanently(project.trashId);
      if (!result.ok) {
        message.error(result.error.message);
        await loadTrash();
        return;
      }

      setTrashedProjects((current) => current.filter((item) => item.trashId !== project.trashId));
      message.success(`《${project.name}》已永久删除`);
    } catch (error) {
      message.error(error instanceof Error ? error.message : '永久删除失败');
      await loadTrash();
    } finally {
      setDeletingTrashId(undefined);
    }
  };

  const confirmPermanentDelete = (project: TrashedProjectSummary): void => {
    modal.confirm({
      title: `永久删除《${project.name}》？`,
      content: '永久删除后，正文、资料、封面和项目内全部文件都无法通过回收站恢复。',
      okText: '继续',
      okButtonProps: { danger: true },
      cancelText: '取消',
      onOk: () => {
        modal.confirm({
          title: '最后确认',
          content: `确定彻底删除《${project.name}》吗？此操作不可撤销。`,
          okText: '永久删除',
          okButtonProps: { danger: true },
          cancelText: '返回',
          onOk: () => permanentlyDeleteProject(project)
        });
      }
    });
  };

  const emptyTrash = async (): Promise<void> => {
    setEmptyingTrash(true);
    try {
      const result = await window.novelWorkshop.project.emptyTrash();
      if (!result.ok) {
        message.error(result.error.message);
        await loadTrash();
        return;
      }

      setTrashedProjects([]);
      message.success(`回收站已清空，共永久删除 ${result.data.deletedCount} 个项目`);
    } catch (error) {
      message.error(error instanceof Error ? error.message : '清空回收站失败');
      await loadTrash();
    } finally {
      setEmptyingTrash(false);
    }
  };

  const confirmEmptyTrash = (): void => {
    const projectCount = trashedProjects.length;
    if (projectCount === 0) {
      return;
    }

    modal.confirm({
      title: '清空回收站？',
      content: `回收站中的 ${projectCount} 个项目将被永久删除，无法恢复。`,
      okText: '继续',
      okButtonProps: { danger: true },
      cancelText: '取消',
      onOk: () => {
        modal.confirm({
          title: '最后确认',
          content: '确定永久删除回收站中的全部项目吗？此操作不可撤销。',
          okText: '清空回收站',
          okButtonProps: { danger: true },
          cancelText: '返回',
          onOk: emptyTrash
        });
      }
    });
  };


  return (
    <Modal
      className="recycle-bin-modal"
      title="回收站"
      open
      width={880}
      destroyOnClose
      closable={!trashOperationActive}
      keyboard={!trashOperationActive}
      maskClosable={!trashOperationActive}
      footer={
        <div className="recycle-bin-footer">
          <Button
            danger
            icon={<DeleteOutlined />}
            loading={emptyingTrash}
            disabled={trashedProjects.length === 0 || trashOperationActive}
            onClick={confirmEmptyTrash}
          >
            清空回收站
          </Button>
          <Button disabled={trashOperationActive} onClick={() => onClose()}>
            关闭
          </Button>
        </div>
      }
      onCancel={() => {
        if (!trashOperationActive) {
          onClose();
        }
      }}
    >
      <Typography.Paragraph type="secondary">
        恢复后作品将回到当前工作区。永久删除后无法恢复。
      </Typography.Paragraph>
      <Table<TrashedProjectSummary>
        rowKey="trashId"
        loading={trashLoading}
        dataSource={trashedProjects}
        pagination={false}
        locale={{ emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="回收站为空" /> }}
        columns={[
          {
            title: '书名',
            dataIndex: 'name',
            ellipsis: true,
            render: (name: string, project) => (
              <div className="recycle-project-name">
                <Typography.Text strong>{name}</Typography.Text>
                <Typography.Text type="secondary">
                  {project.author ? `作者：${project.author}` : '未填写作者'}
                </Typography.Text>
              </div>
            )
          },
          {
            title: '内容',
            width: 170,
            render: (_, project) =>
              `${project.volumeCount} 卷 / ${project.chapterCount} 章 / ${project.totalWordCount.toLocaleString()} 字`
          },
          {
            title: '放入时间',
            dataIndex: 'deletedAt',
            width: 180,
            render: (value: string) => new Date(value).toLocaleString()
          },
          {
            title: '操作',
            width: 190,
            render: (_, project) => (
              <Space size={8}>
                <Button
                  type="primary"
                  icon={<RollbackOutlined />}
                  loading={restoringTrashId === project.trashId}
                  disabled={trashOperationActive && restoringTrashId !== project.trashId}
                  onClick={() => void restoreProject(project)}
                >
                  恢复
                </Button>
                <Button
                  danger
                  icon={<DeleteOutlined />}
                  loading={deletingTrashId === project.trashId}
                  disabled={trashOperationActive && deletingTrashId !== project.trashId}
                  onClick={() => confirmPermanentDelete(project)}
                >
                  永久删除
                </Button>
              </Space>
            )
          }
        ]}
      />
    </Modal>
  );
}
