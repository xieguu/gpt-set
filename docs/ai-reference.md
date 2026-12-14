# AI Subsystem Reference — GPT Set

本文档由 [`AGENTS.md`](../AGENTS.md) 按需指向，汇总各子系统的文件映射、数据契约、IPC 通道与跨端协议细节，减少代理重复通读源码的上下文开销。

---

## 1. Electron 桌面端 (`client/`)

### 1.1 模块职责地图

| 文件 | 职责与核心边界 |
| :--- | :--- |
| `client/src/main.js` | Electron 生命周期、窗口工厂、Chromium `partition` 会话隔离、全部 `ipcMain.handle` 注册、关闭远端关联窗口自动回传 Cookie |
| `client/src/preload.js` | `window.gptSet` 白名单桥接（唯一允许渲染进程访问主进程的通道） |
| `client/src/renderer.js` + `index.html` + `styles.css` | 多视图前端：本地账号 / 远端账号双标签、MCP 管理、插件市场工作台、KeepChatGPT 增强中心 |
| `client/src/image-plugin.js` | 11 个内置插件引擎与 `custom-script` 执行器（生图原图拦截下载、JS 控制台、AccessToken 静默提取、OpenAI OAuth2 PKCE Codex 导出、OAuth 回调拦截） |
| `client/src/plugin-store.js` | 在线插件商店聚合源（jsDelivr CDN + GitHub Raw 回退）、安装/热更新/卸载与本地 `plugins/*.plugin.json` 扫描 |
| `client/src/remote-auth.js` | 远端账号 API 客户端（Electron `net.fetch`、非本机强制 HTTPS）、双凭证注入、NextAuth `>3800B` 分片写入 |
| `client/src/keep-chatgpt.js` | KeepChatGPT 增强脚本注入、配置实时热同步到全部已打开窗口及无痕卸载 |
| `client/src/region-align.js` | 多 GeoIP API 竞速识别与 Chromium CDP `Emulation` 原生时区/语言对齐（默认超时 `2800ms` 自动回退） |
| `client/src/mcp-manager.js` | 本地多实例 MCP 子进程管理、`/health` 鉴权探活、Cloudflare Quick Tunnel 进程管理与扩展副本配置注入 |
| `client/src/cookie-transfer.js` | 登录态 Cookie 包导入导出、严格 Schema 校验与失败回滚清理 |

### 1.2 IPC 命名空间 (`client/src/preload.js`)

| 命名空间 | 通道前缀 | 推送事件（Main → Renderer） |
| :--- | :--- | :--- |
| 浏览器环境 | `environments:*` | — |
| MCP 多实例 | `mcp:*` | — |
| 插件与工作台 | `plugin:*` | `plugin:imageProgress`、`plugin:externalConsoleResult`、`plugin:oauthCallbackCaptured` |
| KeepChatGPT | `keep:*` | — |
| IP 时区对齐 | `region:*` | — |
| 远端账号同步 | `remoteAuth:*` | `remoteAuth:syncEvent` |

### 1.3 运行时持久化布局 (`%APPDATA%\gpt-set-client\`)

| 路径 | 内容 |
| :--- | :--- |
| `environments.json` | 浏览器环境元数据、代理与区域记录（不含 Cookie；含 `accountSource: 'local' \| 'remote'`） |
| `mcp-instances.json` | MCP 多实例端口、工作区路径与 Bearer Token |
| `plugin-config.json` | 默认下载目录、内置插件启用态与参数覆盖、商店源列表 |
| `plugins/*.plugin.json` | 用户自定义或从在线商店安装的插件包 |
| `keep-chatgpt-config.json` | KeepChatGPT 全局功能开关与脱敏正则规则 |
| `region-align-config.json` | 自定义 GeoIP API 列表、超时与缓存策略 |
| `remote-auth-config.json` | 远端服务器地址、访问令牌与窗口关闭自动回传策略 |
| `Partitions/` | Electron 自动管理的 Chromium 持久化会话数据（勿手动解析或跨分区复制底层 DB） |
| `extensions/` | 按环境复制并写入 `managed-config.js` 的图片桥接扩展副本 |

### 1.4 内置插件类型枚举 (`client/src/image-plugin.js`)

共 11 种内置引擎 + 1 种自定义脚本引擎：
`image-gen` | `image-bridge` | `region-align` | `js-console` | `token-export` | `oauth-callback` | `codex-auth-export` | `remote-auth` | `chat-broadcast` | `prompt-pipeline` | `session-inspect` | `custom-script`

---

## 2. 远端账号服务端 (`remote-account-server/`)

- **核心文件**：`src/env.js`（环境变量加载与自动密钥生成）、`src/store.js`（`AES-256-GCM` + `scrypt` 静态加密与原子 `.bak` 存储）、`src/server.js`（HTTP 路由与 `timingSafeEqual` 鉴权）、`src/web-ui.js`（支持根路径 `/` 与反代子路径的内置管理台）。
- **鉴权头**：`Authorization: Bearer <API_TOKEN>` 或 `X-API-Key: <API_TOKEN>`。
- **核心路由**：
  - `GET /` — Web 管理台
  - `GET /health` — 健康检查（携带有效 Token 时返回 `authenticated: true` 与 `accountCount`）
  - `GET /api/accounts?q=` — 元数据列表（绝不含凭证）
  - `POST /api/accounts` — 新建或 `upsert: true` 更新
  - `GET /api/accounts/:id` / `PUT /api/accounts/:id` / `DELETE /api/accounts/:id`
  - `GET /api/accounts/:id/credentials` / `PUT /api/accounts/:id/credentials` — 拉取/回传解密凭证（`cookies` 与/或 `sessionToken`）

---

## 3. 本地 MCP 服务与图片桥接 (`local-mcp-server/` + `chatgpt-image-bridge-extension/`)

### 3.1 `local-mcp-server/src/server.js`
- **注入环境变量**（由 `mcp-manager.js` 按实例传入）：`INSTANCE_ID`、`WORKSPACE_ROOT`、`PORT`、`MCP_TOKEN`、`AUTH_MODE`。
- **端点**：
  - `GET /health`（需鉴权，返回 `service`、`version`、`instanceId`、`port`，不暴露 `WORKSPACE_ROOT`）
  - `POST /bridge/capture`（接收扩展上传的 Base64 图片，写入 `.chatgpt-image-inbox/`；单图上限 10 MiB）
  - `POST /mcp`（Streamable HTTP MCP，支持 11 个工具：`list_directory`、`read_file`、`write_text`、`write_image`、`save_image_from_url`、`list_captured_images`、`save_captured_image`、`create_directory`、`move_path`、`delete_path`、`get_file_info`）
- **网页端无鉴权头兼容**：支持 URL 查询参数 `?token=<MCP_TOKEN>`。

### 3.2 `chatgpt-image-bridge-extension/`
- 捕获助手消息中 `>= 512 × 512` 的图片（跳过用户消息图片），最大并发 2，可恢复错误（网络/超时/408/429/5xx）最多重试 3 次，后台请求 20s 超时（早于内容脚本 25s 等待），去重集合上限 256。
- `managed-config.js` 在 `managed: true` 时锁定托管配置，弹窗只读，防止多环境串写错误工作区。

---

## 4. Android 客户端 (`android/`)

- **核心类**（`android/app/src/main/java/com/xieguu/gptset/`）：
  - `MainActivity.kt`：本地/远端双标签管理 UI
  - `ChatWebViewActivity.kt`：WebView 会话隔离切换（退出时回传最新 Cookie）
  - `CookieEngine.kt`：清空 WebView 存储、注入完整 Cookie（含 `HttpOnly`）及 `>3800B` `SessionToken` 分片
  - `RemoteAccountApi.kt`：与 `remote-account-server` 100% 互通的 REST 客户端
  - `SecureLocalStore.kt`：`AndroidKeyStore` AES-256-GCM 本地加密存储
  - `KeepChatGptInjector.kt`：移动端 KeepChatGPT 注入逻辑
  - `Models.kt`：本地/远端账号数据模型

---

## 5. 测试覆盖索引

| 测试位置 | 覆盖范围 |
| :--- | :--- |
| `client/test/cookie-transfer.test.js` | Cookie 会话包格式校验、导入导出与回滚 |
| `client/test/image-bridge.test.js` | 图片捕获队列、大小边界与重试策略 |
| `client/test/keep-chatgpt.test.js` | KeepChatGPT 注入脚本与 DOM 选择器回归守卫 |
| `client/test/mcp-manager.test.js` | MCP 并发状态刷新与子进程清理 |
| `client/test/plugin-store.test.js` | 插件商店源回退、安装/更新/卸载 |
| `client/test/region-align.test.js` | 多格式 GeoIP 解析与 CDP 时区/语言对齐 |
| `client/test/remote-auth.test.js` | 远端双凭证注入、分片与关闭自动回传 |
| `client/test/token-plugin.test.js` | AccessToken / Codex 导出与 JS 控制台求值 |
| `client/test/integration/mcp-server.test.js` | 真实 MCP 子进程启动、鉴权、读写与边界集成测试 |
| `remote-account-server/test/server.test.js` | 加密存储、鉴权、CRUD 与 Web 管理台路由测试 |
