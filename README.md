# 小说工坊 · NovelEditor

面向 Windows 的本地长篇小说写作软件。使用 Electron、React、TypeScript、TipTap 和 SQLite 开发。

## 开始写作

安装 Node.js 和 npm 后，在项目根目录打开 PowerShell。首次启动前安装锁定版本的依赖，并为 Electron 重建 SQLite 原生模块。

```powershell
npm.cmd ci --no-audit --no-fund
npm.cmd run rebuild:native
npm.cmd run dev
```

以后可双击 [启动调试版.cmd](启动调试版.cmd)。首次使用请在书架设置中确认工作区、自动备份和导出目录。

## 常用功能

- **正文编辑**支持续写定位、专注模式、排版、拆章和按章查找替换。
- **创作管理**支持灵感收件箱、原文定位、星标、写作目标和近 7 天或 30 天的净增趋势。写作时按 Ctrl+J 速记，按 Ctrl+Enter 保存。
- **故事资料**支持大纲、角色、时间线、伏笔与章节关联。
- **数据安全**提供章节历史、异常草稿、书内回收、完整作品备份和迁移前恢复点。

工作区存放本地写作数据。单书 ZIP 包含本书灵感与目标，工作区收件箱和全局资料需要单独保管。备份和迁移前请阅读[数据保护说明](docs/05-保存备份与迁移.md)。

查看[设计文档目录](docs/README.md)、[写作工作台](docs/02-写作工作台.md)和[调试与打包](docs/08-调试与打包.md)。
