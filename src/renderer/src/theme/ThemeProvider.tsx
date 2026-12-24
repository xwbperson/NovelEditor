import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { DownOutlined, SkinOutlined, MoonOutlined, ReadOutlined, SunOutlined } from '@ant-design/icons';
import { App as AntApp, Button, ConfigProvider, Dropdown, theme } from 'antd';
import zhCN from 'antd/locale/zh_CN';
import { applyPalette, themes, resolveTheme } from './catalog';
import type { WorkshopTheme } from './palette';

const storageKey = 'novel-workshop-theme';
const icon = (t: WorkshopTheme) =>
  t.scheme === 'dark' ? <MoonOutlined /> : t.id === 'light' ? <SunOutlined /> : <ReadOutlined />;
const ThemeContext = createContext<{ mode: WorkshopTheme; setTheme: (value: WorkshopTheme) => void } | null>(null);

function storedMode(): WorkshopTheme {
  const mode = window.localStorage.getItem(storageKey);
  return resolveTheme(mode);
}

export function initializeTheme(): void {
  applyPalette(storedMode());
}

export function ThemeProvider({ children }: { children: ReactNode }): JSX.Element {
  const [mode, setMode] = useState(storedMode);
  const setTheme = useCallback((value: WorkshopTheme) => {
    applyPalette(value);
    setMode(value);
    window.novelWorkshop.app.savePreference(storageKey, value.id);
  }, []);

  useEffect(() => {
    const sync = (event: StorageEvent): void => {
      if (event.key !== storageKey) return;
      const next = storedMode();
      applyPalette(next);
      setMode(next);
    };
    window.addEventListener('storage', sync);
    return () => window.removeEventListener('storage', sync);
  }, []);

  const value = useMemo(() => ({ mode, setTheme }), [mode, setTheme]);
  const antdTheme = useMemo(() => {
    const { colors, components: ui } = mode;
    return {
      algorithm: mode.scheme === 'dark' ? theme.darkAlgorithm : theme.defaultAlgorithm,
      token: {
        colorPrimary: ui.button.primary,
        colorInfo: colors.accent,
        colorSuccess: colors.success,
        colorWarning: colors.warning,
        colorError: colors.danger,
        colorTextBase: colors.ink,
        colorBgBase: colors.bg,
        colorBgContainer: colors.surface,
        colorBgElevated: colors.surface,
        colorText: colors.ink,
        colorTextSecondary: colors.soft,
        colorTextTertiary: colors.muted,
        colorTextDisabled: 'color-mix(in srgb, ' + colors.soft + ' 65%, ' + colors.surface + ')',
        colorSplit: 'color-mix(in srgb, ' + colors.ink + ' 11%, transparent)',
        colorTextPlaceholder: ui.field.placeholder,
        colorBorder: ui.field.border,
        colorPrimaryText: colors.accent,
        borderRadius: 8,
        borderRadiusSM: 6,
        borderRadiusLG: 12,
        controlHeight: 34,
        controlHeightSM: 28,
        controlHeightLG: 40,
        fontFamily: '"Segoe UI", "Microsoft YaHei UI", "Microsoft YaHei", sans-serif'
      },
      components: {
        Button: {
          primaryColor: ui.button.text,
          defaultBg: ui.button.secondary,
          defaultHoverColor: colors.accent,
          defaultHoverBorderColor: ui.field.focus,
          paddingInline: 14,
          paddingInlineSM: 9,
          primaryShadow: 'none',
          defaultShadow: 'none'
        },
        Form: { itemMarginBottom: 16, labelColor: colors.soft, verticalLabelPadding: '0 0 6px' },
        Select: { optionSelectedColor: colors.accent, optionSelectedFontWeight: 600 },
        InputNumber: { colorBgContainer: ui.field.background, activeBorderColor: ui.field.focus },
        Input: { colorBgContainer: ui.field.background, activeBorderColor: ui.field.focus },
        Modal: { contentBg: ui.dialog.background, headerBg: ui.dialog.background, titleColor: ui.dialog.text },
        Table: { headerBg: ui.table.header, rowHoverBg: ui.table.hover, colorBgContainer: ui.table.row }
      }
    };
  }, [mode]);
  return (
    <ThemeContext.Provider value={value}>
      <ConfigProvider locale={zhCN} theme={antdTheme}>
        <AntApp>{children}</AntApp>
      </ConfigProvider>
    </ThemeContext.Provider>
  );
}

function useWorkshopTheme() {
  const value = useContext(ThemeContext);
  if (!value) throw new Error('主题组件需要 ThemeProvider');
  return value;
}

export function ThemePicker() {
  const { mode, setTheme } = useWorkshopTheme();
  const [open, setOpen] = useState(false);
  return (
    <Dropdown
      trigger={['click']}
      placement="topLeft"
      open={open}
      onOpenChange={setOpen}
      menu={{
        selectable: true,
        selectedKeys: [mode.id],
        items: themes.map((item) => ({
          key: item.id,
          label: item.name,
          icon: (
            <span
              className="theme-swatch"
              aria-hidden
              style={{ background: item.colors.bg, boxShadow: 'inset 0 0 0 4px ' + item.colors.accent }}
            />
          ),
          onClick: () => {
            setTheme(item);
            setOpen(false);
          }
        }))
      }}
    >
      <button
        type="button"
        className="theme-picker"
        aria-label={'切换主题，当前为' + mode.name}
        aria-expanded={open}
        aria-haspopup="menu"
      >
        <SkinOutlined />
        主题<span className="theme-current">{mode.name}</span>
        <DownOutlined />
      </button>
    </Dropdown>
  );
}

export function ThemeToggle({ className = '', iconOnly }: { className?: string; iconOnly?: boolean }) {
  const { mode, setTheme } = useWorkshopTheme();
  return (
    <Dropdown
      trigger={['click']}
      menu={{
        selectable: true,
        selectedKeys: [mode.id],
        items: themes.map((item) => ({
          key: item.id,
          label: item.name,
          icon: icon(item),
          onClick: () => setTheme(item)
        }))
      }}
    >
      <Button className={'theme-toggle-button ' + className} aria-label="切换主题" icon={icon(mode)}>
        {iconOnly ? null : mode.name}
      </Button>
    </Dropdown>
  );
}
