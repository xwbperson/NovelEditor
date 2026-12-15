import { useEffect, useState } from 'react';
import { Button, Empty, Input, Modal, Typography } from 'antd';
import { DeleteOutlined, PlusOutlined } from '@ant-design/icons';
import type { CultivationSystem, CultivationSystemLevel } from '@shared/types/domain';
import { createId, displayText } from './fields';

export function SystemManagerModal({
  open,
  systems,
  onClose,
  onSave
}: {
  open: boolean;
  systems: CultivationSystem[];
  onClose: () => void;
  onSave: (systems: CultivationSystem[]) => void;
}): JSX.Element {
  const [drafts, setDrafts] = useState<CultivationSystem[]>(systems);
  const [activeSystemId, setActiveSystemId] = useState<string>();

  useEffect(() => {
    if (open) {
      setDrafts(systems);
      setActiveSystemId((current) => (current && systems.some((system) => system.id === current) ? current : systems[0]?.id));
    }
  }, [open, systems]);

  const commit = (nextDrafts: CultivationSystem[]): void => {
    const normalized = nextDrafts.map((system, index) => ({
      ...system,
      sortOrder: index,
      levels: system.levels.map((level, levelIndex) => ({ ...level, sortOrder: levelIndex }))
    }));
    setDrafts(normalized);
    setActiveSystemId((current) => (current && normalized.some((system) => system.id === current) ? current : normalized[0]?.id));
    onSave(normalized);
  };

  const activeSystem = drafts.find((system) => system.id === activeSystemId) ?? drafts[0];

  const addSystem = (): void => {
    const system: CultivationSystem = { id: createId(), name: '', sortOrder: drafts.length, levels: [] };
    commit([...drafts, system]);
    setActiveSystemId(system.id);
  };

  const updateSystem = (systemId: string, patch: Partial<CultivationSystem>): void => {
    commit(drafts.map((system) => (system.id === systemId ? { ...system, ...patch } : system)));
  };

  const deleteSystem = (systemId: string): void => {
    commit(drafts.filter((system) => system.id !== systemId));
  };

  const addLevel = (systemId: string): void => {
    commit(
      drafts.map((system) =>
        system.id === systemId
          ? {
              ...system,
              levels: [
                ...system.levels,
                { id: createId(), name: '', description: '', sortOrder: system.levels.length }
              ]
            }
          : system
      )
    );
  };

  const updateLevel = (systemId: string, levelId: string, patch: Partial<CultivationSystemLevel>): void => {
    commit(
      drafts.map((system) =>
        system.id === systemId
          ? {
              ...system,
              levels: system.levels.map((level) => (level.id === levelId ? { ...level, ...patch } : level))
            }
          : system
      )
    );
  };

  const deleteLevel = (systemId: string, levelId: string): void => {
    commit(
      drafts.map((system) =>
        system.id === systemId
          ? {
              ...system,
              levels: system.levels.filter((level) => level.id !== levelId)
            }
          : system
      )
    );
  };

  return (
    <Modal
      className="system-modal"
      title="体系管理"
      open={open}
      width={960}
      okText="完成"
      cancelText="关闭"
      onOk={onClose}
      onCancel={onClose}
    >
      <div className="system-manager">
        <aside className="system-sidebar">
          <Button type="primary" icon={<PlusOutlined />} block onClick={addSystem}>
            添加体系
          </Button>

          <div className="system-name-list">
            {drafts.length === 0 ? (
              <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无体系" />
            ) : (
              drafts.map((system, index) => (
                <button
                  className={system.id === activeSystem?.id ? 'system-name-item active' : 'system-name-item'}
                  key={system.id}
                  type="button"
                  onClick={() => setActiveSystemId(system.id)}
                >
                  <span className="system-name-index">{index + 1}</span>
                  <span className="system-name-body">
                    <strong>{displayText(system.name, '未命名体系')}</strong>
                    <small>{system.levels.length} 个等级</small>
                  </span>
                </button>
              ))
            )}
          </div>
        </aside>

        <section className="system-detail-pane">
          {!activeSystem ? (
            <Empty description="选择或添加一个体系" />
          ) : (
            <>
              <div className="system-detail-head">
                <div>
                  <Typography.Text type="secondary">当前体系</Typography.Text>
                  <Typography.Title level={4}>{displayText(activeSystem.name, '未命名体系')}</Typography.Title>
                </div>
                <Button danger icon={<DeleteOutlined />} onClick={() => deleteSystem(activeSystem.id)}>
                  删除体系
                </Button>
              </div>

              <div className="system-name-editor">
                <Input
                  value={activeSystem.name}
                  placeholder="体系名称"
                  onChange={(event) => updateSystem(activeSystem.id, { name: event.target.value })}
                />
              </div>

              <div className="system-level-toolbar">
                <Typography.Text strong>等级划分</Typography.Text>
                <Button icon={<PlusOutlined />} onClick={() => addLevel(activeSystem.id)}>
                  添加等级
                </Button>
              </div>

              <div className="system-level-board">
                {activeSystem.levels.length === 0 ? (
                  <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无等级" />
                ) : (
                  activeSystem.levels.map((level, index) => (
                    <div className="system-level-card" key={level.id}>
                      <span className="system-level-number">{index + 1}</span>
                      <div className="system-level-fields">
                        <Input
                          value={level.name}
                          placeholder="等级名称"
                          onChange={(event) => updateLevel(activeSystem.id, level.id, { name: event.target.value })}
                        />
                        <Input.TextArea
                          value={level.description}
                          rows={3}
                          placeholder="等级说明"
                          onChange={(event) => updateLevel(activeSystem.id, level.id, { description: event.target.value })}
                        />
                      </div>
                      <Button danger icon={<DeleteOutlined />} onClick={() => deleteLevel(activeSystem.id, level.id)}>
                        删除等级
                      </Button>
                    </div>
                  ))
                )}
              </div>
            </>
          )}
        </section>
      </div>
    </Modal>
  );
}
