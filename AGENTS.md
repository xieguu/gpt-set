# AGENTS.md — GPT Set

面向 AI 代理的项目总控入口。本项目为多子系统仓库，**桌面端与服务端均直接使用原生 Node.js / JavaScript，无 TypeScript 编译步骤**（`设计说明.md` 为早期设想，不代表当前实现）。

## 仓库模块与运行时

| 目录 | 模块格式 / 运行时 | 职责 |
| :--- | :--- | :--- |
| `client/` | CommonJS · Electron 37 + Vanilla JS | Windows 多账号隔离桌面端（主进程 `src/main.js`、渲染进程 `src/renderer.js`、桥接 `src/preload.js`） |
| `local-mcp-server/` | ESM (`"type": "module"`) · Node 20+ | 固定目录文件读写与图片捕获的 Streamable HTTP MCP 服务 |
| `remote-account-server/` | CommonJS · Node 20+ **零第三方依赖** | AES-256-GCM 加密远端账号 API 与内置 Web 管理台 |
| `chatgpt-image-bridge-extension/` | Chrome Extension MV3 | 捕获 ChatGPT 生成图片并投递到本地 MCP `/bridge/capture` |
| `android/` | Kotlin · Android WebView + Gradle | 移动端多账号隔离与远端同步客户端 |
| `marketplace/` | JSON 静态注册表 | 官方在线插件商店 `registry.json` 与 `.plugin.json` |

## 必守不变量与关键约束

- **零依赖边界**：`remote-account-server/` 保持仅使用 Node.js 20+ 内置模块；改动该目录时严禁引入 `dependencies`。
- **IPC 锁步**：`client/src/preload.js` 通过 `contextBridge.exposeInMainWorld('gptSet', ...)` 白名单暴露接口。增删改 IPC 通道时，同步更新 `preload.js`、`main.js`（`ipcMain.handle`）及 `renderer.js` 调用方。
- **跨端协议一致**：远端账号 REST API、双凭证格式（完整 Cookie 包 / 单条 `SessionToken`）以及 NextAuth `> 3800` 字节 `.0/.1` 分片规则由三端共享——修改协议字段时必须同步核对：
  - `remote-account-server/src/server.js` + `src/store.js`
  - `client/src/remote-auth.js`
  - `android/app/src/main/java/com/xieguu/gptset/RemoteAccountApi.kt` + `CookieEngine.kt`
- **原子持久化**：`client/` 与 `remote-account-server/` 的 JSON 配置均采用原子替换写入、BOM 容错读取与 `.bak` 损坏恢复；新增持久化文件时沿用同一模式。
- **隔离与安全红线**：
  - 每个浏览器环境绑定独立 `persist:gpt-env-<id>` 分区；远端临时环境标记 `accountSource: 'remote'`，与本地账号列表隔离。
  - `local-mcp-server` 仅监听 `127.0.0.1`，请求体解析前先鉴权，严格校验 `WORKSPACE_ROOT` 路径边界（拒绝绝对路径、越界、符号链接），删除操作必须显式传 `confirm=true`。
  - `remote-account-server` 列表接口绝不返回 Cookie/SessionToken；鉴权使用 `crypto.timingSafeEqual`。
  - 导出的 Token / 登录态文件使用 `0o600` 权限，切勿提交 `.env`、`data/`、`*-config.json` 或 `%APPDATA%\gpt-set-client` 内的会话数据。
- **Windows 本地启动注意**：
  - 桌面端从 `client/` 执行 `npm start`（确保未设置 `ELECTRON_RUN_AS_NODE`）；直接调用 `electron.exe` 在自动化终端中会因 GUI 子系统立即返回而被回收。
  - 运行 MCP 自动启动或集成测试前，先安装服务依赖：`npm ci --prefix local-mcp-server`。

## 按需查阅指针（Context Pointers）

- 修改 IPC 通道、`%APPDATA%` 存储文件、内置插件引擎、OAuth/Codex/远端同步、MCP 桥接或 Android 对齐逻辑 → 读取 [`docs/ai-reference.md`](docs/ai-reference.md)。
- 新增或修改 `.plugin.json` 插件、商店源或 `window.__gptSetPlugin` 页面 SDK → 读取 [`docs/插件开发规范与接口文档.md`](docs/插件开发规范与接口文档.md)。

## 验证命令

改动对应子系统后运行以下检查（全部通过视为验证完成）：

```powershell
# 桌面端语法检查 + 单元测试
npm run check --prefix client
npm test --prefix client

# 远端账号服务端语法检查 + 单元测试
npm run check --prefix remote-account-server
npm test --prefix remote-account-server

# 本地 MCP 语法检查 + 真实进程集成测试（需先 npm ci --prefix local-mcp-server）
npm test --prefix local-mcp-server
npm run test:integration --prefix client

# Android Release 构建（改动 android/ 时）
gradle -p android assembleRelease --no-daemon
```
