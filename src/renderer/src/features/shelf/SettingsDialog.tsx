import { useEffect, useState } from 'react';
import { App, Button, Input, InputNumber, Modal, Radio, Switch, Tabs, Typography } from 'antd';
import { FolderOpenOutlined, SafetyOutlined, RestOutlined, RightOutlined } from '@ant-design/icons';
import type { AppSettings, CloseBehavior } from '@shared/types/domain';

export type SettingsTool = 'recovery' | 'workspace' | 'trash';
type SettingsProps = {
  onClose: () => void;
  onTool: (tool: SettingsTool) => void;
  hasBooks: boolean;
  draftCount: number;
};

export function SettingsDialog({ onClose, onTool, hasBooks, draftCount }: SettingsProps): JSX.Element {
  const actions = [
    {
      key: 'recovery',
      icon: <SafetyOutlined />,
      title: '数据安全',
      hint: hasBooks ? '版本、备份与恢复' : '暂无作品可检查'
    },
    {
      key: 'workspace',
      icon: <FolderOpenOutlined />,
      title: '工作区保护',
      hint: draftCount ? draftCount + ' 条资料草稿' : '整套备份与资料草稿'
    },
    { key: 'trash', icon: <RestOutlined />, title: '回收站', hint: '找回已删除的作品' }
  ] as const;
  const { message } = App.useApp();
  const [settingsLoading, setSettingsLoading] = useState(false);
  const [settings, setSettings] = useState<AppSettings>();
  const openSettings = async (): Promise<void> => {
    setSettingsLoading(true);
    try {
      const result = await window.novelWorkshop.app.settings();
      if (result.ok) {
        setSettings(result.data);
      } else {
        message.error(result.error.message);
      }
    } finally {
      setSettingsLoading(false);
    }
  };

  useEffect(() => {
    void openSettings();
  }, []);
  const chooseWorkspace = async (useDefault = false): Promise<void> => {
    if (!settings || settingsLoading) return;
    setSettingsLoading(true);
    try {
      const result = await window.novelWorkshop.app.chooseWorkspace(useDefault);
      if (!result.ok) {
        message.error(result.error.message);
        return;
      }
      if (result.data.workspaceRoot !== settings.workspaceRoot) {
        // Discard stale UI state (including the previous trash selection and preferences).
        window.location.reload();
      }
    } finally {
      setSettingsLoading(false);
    }
  };

  const chooseBackupExportRoot = async (): Promise<void> => {
    setSettingsLoading(true);
    try {
      const result = await window.novelWorkshop.app.chooseBackupExportRoot();
      if (result.ok) {
        setSettings(result.data);
        if (result.data.backupExportRoot !== settings?.backupExportRoot) message.success('导出地址已更新');
      } else {
        message.error(result.error.message);
      }
    } finally {
      setSettingsLoading(false);
    }
  };

  const resetBackupExportRoot = async (): Promise<void> => {
    if (!settings) {
      return;
    }

    setSettingsLoading(true);
    try {
      const result = await window.novelWorkshop.app.updateSettings({
        backupExportRoot: ''
      });
      if (result.ok) {
        setSettings(result.data);
        message.success('已恢复默认备份导出地址');
      } else {
        message.error(result.error.message);
      }
    } finally {
      setSettingsLoading(false);
    }
  };

  const chooseAutoBackupRoot = async (): Promise<void> => {
    setSettingsLoading(true);
    try {
      const result = await window.novelWorkshop.app.chooseAutoBackupRoot();
      if (result.ok) {
        setSettings(result.data);
        if (result.data.autoBackupRoot !== settings?.autoBackupRoot) message.success('自动备份地址已更新');
      } else {
        message.error(result.error.message);
      }
    } finally {
      setSettingsLoading(false);
    }
  };

  const resetAutoBackupRoot = async (): Promise<void> => {
    if (!settings) {
      return;
    }

    setSettingsLoading(true);
    try {
      const result = await window.novelWorkshop.app.updateSettings({
        autoBackupRoot: ''
      });
      if (result.ok) {
        setSettings(result.data);
        message.success('已恢复默认自动备份地址');
      } else {
        message.error(result.error.message);
      }
    } finally {
      setSettingsLoading(false);
    }
  };

  const updateAutoBackupSettings = async (
    patch: Partial<
      Pick<
        AppSettings,
        | 'autoBackupEnabled'
        | 'autoBackupOnDailyFirstSave'
        | 'autoBackupOnClose'
        | 'autoBackupIntervalEnabled'
        | 'autoBackupIntervalMinutes'
        | 'autoBackupRetentionCount'
      >
    >
  ): Promise<void> => {
    setSettingsLoading(true);
    try {
      const result = await window.novelWorkshop.app.updateSettings(patch);
      if (result.ok) {
        setSettings(result.data);
      } else {
        message.error(result.error.message);
      }
    } finally {
      setSettingsLoading(false);
    }
  };

  const updateCloseBehavior = async (closeBehavior: CloseBehavior): Promise<void> => {
    setSettingsLoading(true);
    try {
      const result = await window.novelWorkshop.app.updateSettings({ closeBehavior });
      if (result.ok) {
        setSettings(result.data);
        message.success(closeBehavior === 'minimizeToTray' ? '关闭窗口将最小化到托盘' : '关闭窗口将退出程序');
      } else {
        message.error(result.error.message);
      }
    } finally {
      setSettingsLoading(false);
    }
  };

  return (
    <Modal
      className="settings-modal"
      title="设置"
      open
      width={740}
      centered
      closable={!settingsLoading}
      maskClosable={!settingsLoading}
      keyboard={!settingsLoading}
      footer={
        <Button disabled={settingsLoading} onClick={() => onClose()}>
          关闭
        </Button>
      }
      onCancel={() => onClose()}
    >
      <nav className="settings-actions" aria-label="数据管理">
        {actions.map(({ key, icon, title, hint }) => (
          <button
            type="button"
            aria-haspopup="dialog"
            key={key}
            aria-label={title}
            disabled={settingsLoading || (key === 'recovery' && !hasBooks)}
            onClick={() => onTool(key)}
          >
            {icon}
            <span>
              <strong>{title}</strong>
              <small>{hint}</small>
            </span>
            <RightOutlined />
          </button>
        ))}
      </nav>
      <Tabs
        items={[
          {
            key: 'general',
            label: '常规',
            children: (
              <div className="settings-panel">
                <div className="settings-field">
                  <div className="settings-section-heading">
                    <Typography.Text strong>工作区根目录</Typography.Text>
                    {settings && settings.workspaceRoot !== settings.defaultWorkspaceRoot ? (
                      <Button
                        type="link"
                        size="small"
                        disabled={settingsLoading}
                        onClick={() => void chooseWorkspace(true)}
                      >
                        打开默认工作区
                      </Button>
                    ) : null}
                  </div>
                  <div className="settings-path-row">
                    <Input value={settings?.workspaceRoot ?? ''} readOnly aria-label="工作区根目录" />
                    <Button
                      type="primary"
                      icon={<FolderOpenOutlined />}
                      loading={settingsLoading}
                      disabled={!settings}
                      onClick={() => void chooseWorkspace()}
                    >
                      切换工作区
                    </Button>
                  </div>
                  <Typography.Paragraph className="settings-help" type="secondary">
                    每个工作区独立保存作品、功法库、设置和回收站。选择空目录可复制当前数据或从空书架开始。
                  </Typography.Paragraph>
                  {settings && (
                    <div className="workspace-locations">
                      <span>作品目录</span>
                      <code>{settings.projectRoot}</code>
                      <span>应用数据</span>
                      <code>{settings.dataRoot}</code>
                    </div>
                  )}
                </div>

                <div className="settings-field">
                  <Typography.Text strong>
                    导出数据 ·{' '}
                    {settings?.backupExportRoot === settings?.defaultBackupExportRoot ? '跟随工作区' : '自定义'}
                  </Typography.Text>
                  <div className="settings-path-row">
                    <Input
                      value={settings?.backupExportRoot ?? ''}
                      readOnly
                      placeholder={settingsLoading ? '正在读取设置...' : ''}
                    />
                    <Button loading={settingsLoading} onClick={() => void chooseBackupExportRoot()}>
                      选择目录
                    </Button>
                  </div>
                  <Typography.Paragraph className="settings-help" type="secondary">
                    全文 TXT、完整项目 ZIP 和功法库备份将保存到此目录。
                  </Typography.Paragraph>
                  {settings && settings.backupExportRoot !== settings.defaultBackupExportRoot ? (
                    <Button size="small" onClick={() => void resetBackupExportRoot()}>
                      恢复为工作区默认目录
                    </Button>
                  ) : null}
                </div>

                <div className="settings-field">
                  <Typography.Text strong>关闭窗口时</Typography.Text>
                  <Radio.Group
                    optionType="button"
                    buttonStyle="solid"
                    disabled={settingsLoading || !settings}
                    value={settings?.closeBehavior ?? 'quit'}
                    onChange={(event) => void updateCloseBehavior(event.target.value as CloseBehavior)}
                  >
                    <Radio.Button value="quit">关闭程序</Radio.Button>
                    <Radio.Button value="minimizeToTray">最小化到托盘</Radio.Button>
                  </Radio.Group>
                  <Typography.Paragraph className="settings-help" type="secondary">
                    选择最小化到托盘后，点击窗口关闭按钮会隐藏主窗口，可从系统托盘图标恢复或退出。
                  </Typography.Paragraph>
                </div>
              </div>
            )
          },
          {
            key: 'backup',
            label: '自动备份',
            children: (
              <div className="settings-field auto-backup-settings">
                <div className="settings-section-heading">
                  <div>
                    <Typography.Text strong>
                      备份位置 ·{' '}
                      {settings?.autoBackupRoot === settings?.defaultAutoBackupRoot ? '跟随工作区' : '自定义'}
                    </Typography.Text>
                    <Typography.Paragraph className="settings-help" type="secondary">
                      每次生成完整项目包，可在“数据安全”中查看记录或恢复副本。
                    </Typography.Paragraph>
                  </div>
                  <Switch
                    checked={settings?.autoBackupEnabled ?? false}
                    loading={settingsLoading}
                    disabled={!settings}
                    checkedChildren="开启"
                    unCheckedChildren="关闭"
                    onChange={(autoBackupEnabled) => void updateAutoBackupSettings({ autoBackupEnabled })}
                  />
                </div>

                <div className="settings-path-row">
                  <Input
                    value={settings?.autoBackupRoot ?? ''}
                    readOnly
                    placeholder={settingsLoading ? '正在读取设置...' : ''}
                  />
                  <Button loading={settingsLoading} onClick={() => void chooseAutoBackupRoot()}>
                    选择目录
                  </Button>
                </div>
                {settings && settings.autoBackupRoot !== settings.defaultAutoBackupRoot ? (
                  <Button size="small" onClick={() => void resetAutoBackupRoot()}>
                    恢复为工作区默认目录
                  </Button>
                ) : null}

                <div className="auto-backup-trigger-list">
                  <div className="auto-backup-trigger">
                    <div>
                      <Typography.Text>每天第一次保存正文后</Typography.Text>
                      <Typography.Text type="secondary">每天每本书最多触发一次</Typography.Text>
                    </div>
                    <Switch
                      checked={settings?.autoBackupOnDailyFirstSave ?? true}
                      disabled={settingsLoading || !settings?.autoBackupEnabled}
                      onChange={(autoBackupOnDailyFirstSave) =>
                        void updateAutoBackupSettings({ autoBackupOnDailyFirstSave })
                      }
                    />
                  </div>
                  <div className="auto-backup-trigger">
                    <div>
                      <Typography.Text>关闭程序前</Typography.Text>
                      <Typography.Text type="secondary">最小化到托盘不会触发</Typography.Text>
                    </div>
                    <Switch
                      checked={settings?.autoBackupOnClose ?? true}
                      disabled={settingsLoading || !settings?.autoBackupEnabled}
                      onChange={(autoBackupOnClose) => void updateAutoBackupSettings({ autoBackupOnClose })}
                    />
                  </div>
                  <div className="auto-backup-trigger">
                    <div>
                      <Typography.Text>固定间隔</Typography.Text>
                      <Typography.Text type="secondary">仅在书籍编辑页打开时计时</Typography.Text>
                    </div>
                    <div className="auto-backup-inline-control">
                      <Switch
                        checked={settings?.autoBackupIntervalEnabled ?? true}
                        disabled={settingsLoading || !settings?.autoBackupEnabled}
                        onChange={(autoBackupIntervalEnabled) =>
                          void updateAutoBackupSettings({ autoBackupIntervalEnabled })
                        }
                      />
                      <InputNumber
                        min={5}
                        max={1440}
                        step={5}
                        precision={0}
                        addonAfter="分钟"
                        value={settings?.autoBackupIntervalMinutes ?? 60}
                        disabled={
                          settingsLoading || !settings?.autoBackupEnabled || !settings.autoBackupIntervalEnabled
                        }
                        onChange={(value) => {
                          if (typeof value === 'number') {
                            void updateAutoBackupSettings({ autoBackupIntervalMinutes: value });
                          }
                        }}
                      />
                    </div>
                  </div>
                  <div className="auto-backup-trigger">
                    <div>
                      <Typography.Text>备份保留数量</Typography.Text>
                      <Typography.Text type="secondary">每本书分别保留最近的备份</Typography.Text>
                    </div>
                    <InputNumber
                      min={1}
                      max={100}
                      precision={0}
                      addonAfter="份"
                      value={settings?.autoBackupRetentionCount ?? 10}
                      disabled={settingsLoading || !settings?.autoBackupEnabled}
                      onChange={(value) => {
                        if (typeof value === 'number') {
                          void updateAutoBackupSettings({ autoBackupRetentionCount: value });
                        }
                      }}
                    />
                  </div>
                </div>
              </div>
            )
          }
        ]}
      />
    </Modal>
  );
}
