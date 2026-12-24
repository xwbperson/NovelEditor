# 小说工坊 · NovelEditor 1.1.0

面向 Windows 的本地长篇小说写作软件。使用 Electron、React、TypeScript、TipTap 和 SQLite 开发。

1.1.0 完善大纲、世界观、角色和剧情线的连续录入体验，详见[专项验收](docs/07-验收与回归.md)。后续根据实际写作体验微调界面和功能，文档中的候选功能暂不实施。

## 开始写作

从 [GitHub Release](https://github.com/xwbperson/NovelEditor/releases/tag/v1.1.0) 下载 Windows x64 安装版或便携版。升级前建议备份工作区。便携版不包含个人作品，换电脑时需要单独迁移工作区。

## 从源码启动

安装 Node.js 和 npm 后，在项目根目录打开 PowerShell。首次启动前安装锁定版本的依赖，并为 Electron 重建 SQLite 原生模块。

```powershell
npm.cmd ci --no-audit --no-fund
npm.cmd run rebuild:native
npm.cmd run dev
```

以后可双击 [启动调试版.cmd](启动调试版.cmd)。首次使用请在书架设置中确认工作区、自动备份和导出目录。

## 常用功能

- **书架**左下角可展开主题菜单。设置顶部提供数据安全、工作区保护和回收站三个入口。
- **正文编辑**支持多章切换、双栏对照、段落批注、章节拆分与合并，以及全书替换和按批次撤销。
- **创作管理**支持灵感整理、任务跟踪和写作统计。按 Ctrl+J 速记，按 Ctrl+Enter 保存。
- **故事资料**支持剧情线、大纲、角色、时间线、伏笔与章节关联。
- **数据安全**提供版本固定、逐段对照、异常草稿、书内回收、空间清理以及升级前恢复点。

工作区存放本地写作数据。单书 ZIP 包含本书灵感与目标，工作区收件箱和偏好设置需要单独保管。备份和迁移前请阅读[数据保护说明](docs/05-保存备份与迁移.md)。

查看[设计文档目录](docs/README.md)、[写作工作台](docs/02-写作工作台.md)和[调试与打包](docs/08-调试与打包.md)。
