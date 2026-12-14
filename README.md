<div align="center">

# GPT Set

### Windows 多账号 ChatGPT 客户端 · 本地/远端云账号 · 插件工作台 · 本地 MCP 管理器

用独立 Chromium 环境隔离多账号登录会话；支持 **本地账号 / 远端服务器账号双标签管理**、配套 AES-256-GCM 加密远端账号 API 与 Web 控制台、可扩展插件市场、IP 自动时区对齐、JS 控制台、KeepChatGPT 增强中心与本地多实例 MCP 工作区。

[![Release](https://img.shields.io/github/v/release/xieguu/gpt-set?display_name=tag&label=release)](https://github.com/xieguu/gpt-set/releases)
[![Platform](https://img.shields.io/badge/platform-Windows%2010%20%7C%2011-0078D4?logo=windows&logoColor=white)](https://github.com/xieguu/gpt-set/releases)
[![Node.js](https://img.shields.io/badge/Node.js-20%2B-339933?logo=node.js&logoColor=white)](https://nodejs.org/)
[![License](https://img.shields.io/github/license/xieguu/gpt-set)](LICENSE)

[下载发布版](https://github.com/xieguu/gpt-set/releases) · [问题反馈](https://github.com/xieguu/gpt-set/issues) · [插件开发规范](docs/插件开发规范与接口文档.md) · [AI 代理指南](AGENTS.md) · [早期设计稿](设计说明.md)

</div>

## 界面预览 🖥️

![GPT Set 主界面预览](docs/images/mcp-management.png)

## 核心能力 🎯

- [x] **多账号环境隔离**：每个环境拥有独立 Chromium `partition`（Cookie、LocalStorage、IndexedDB、缓存和 Service Worker 互不干扰）。
- [x] **本地 / 远端账号双标签与云端 API 登录**：主界面分为 **「💻 本地账号」** 与 **「☁️ 远端账号」** 独立标签页；配套零依赖 `remote-account-server/`（AES-256-GCM 静态加密 + 内置 Web 管理控制台），兼容拉取完整 Cookie 会话包或单条 `SessionToken` 自动注入登录，并支持手动及关闭窗口时自动回传最新 Cookie。
- [x] **代理与自动时区对齐**：环境支持系统代理或独立 `HTTP / HTTPS / SOCKS4 / SOCKS5` 代理；内置可配置 **IP 自动时区与区域对齐插件**，通过 Chromium 原生协议按真实出口 IP 自动匹配城市级时区与语言。
- [x] **可扩展插件市场与批量工作台**：支持按窗口编号（如 `#1, #3`）单选或批量执行生图无损下载、AccessToken 静默提取、图片桥接扩展管理、群发提问及自定义 `.plugin.json` 插件导入导出。
- [x] **网页端风格 JS 控制台插件**：支持在任意环境窗口上下文运行表达式、顶层 `await` 与异步自执行脚本，内置 `$` / `$$` / `$x` / `$_` / `copy()` / `clear()` 与 `console` 分级日志捕获。
- [x] **KeepChatGPT 独立功能中心**：将自动保活、敏感数据正则脱敏、取消审计、拦截遥测追踪、宽屏阅读、双侧头像气泡、自动续写等能力整合为原生可视化控制页，支持实时热同步与无痕卸载。
- [x] **登录态安全迁移**：支持批量导入、导出环境 Cookie；文件格式严格校验，失败时自动清理并回滚新建环境。
- [x] **本地 MCP 多实例与安全文件沙箱**：每个实例独立管理工作目录、端口、Bearer Token、进程和 Cloudflare Quick Tunnel；严格拦截越界路径与符号链接。
- [x] **可靠存储与免安装发布**：配置采用原子写入、BOM 兼容与 `.bak` 损坏自动恢复；发布为无需安装 Node.js 的 Windows x64 免安装 ZIP 压缩包，解压即用、秒级启动。

## 快速开始 🚀

### 使用 Android APK 客户端

从 [Releases](https://github.com/xieguu/gpt-set/releases) 下载 `GPT-Set-*-android.apk` 安装到 Android 8.0+ 手机，配置远端账号服务器地址与 `API_TOKEN` 即可在移动端免密连接服务器账号并支持退出自动回传最新 Cookie。源码与本机构建说明见 [android/README.md](android/README.md)。

> [!WARNING]
> **注意**：APK 使用云端账号时容易被风控，几小时后会被官方退出账号，需要重新登录。

### 使用 Windows 免安装 ZIP 版

从 [Releases](https://github.com/xieguu/gpt-set/releases) 下载 `GPT-Set-*-win-x64.zip`，解压到一个长期保留的普通目录（例如 `D:\Apps\GPT-Set`），双击运行目录内的 `GPT Set.exe`。

无需安装 Node.js 或 npm，相比单文件自解压壳启动更快。升级时先完全退出 GPT Set，再用新版解压文件覆盖旧目录。

> 便携版仅指程序无需安装。会话与配置仍保存在 `%APPDATA%\gpt-set-client`；备份时请在程序退出后复制该目录。

### 从源码运行

前提：Windows 10/11、Node.js 20+、npm。公网访问 MCP 时另需可选的 `cloudflared`。

```powershell
git clone https://github.com/xieguu/gpt-set.git
cd gpt-set\client
npm install
npm start
```

依赖安装完成后，也可直接双击项目根目录的 `start-gpt-set.bat` 一键启动桌面客户端。首次启动会迁移已有的 `local-mcp-server\.env` 默认配置，并创建 MCP 多实例配置；已有浏览器 `partition` 和登录状态会保留。

## 插件市场与多窗口工作台 🧩

在顶部切换至 **「已归档 · 插件市场」**，即可使用 **CPA 风格在线插件商店（`store-sources`）** 一键下载、在线热更新、卸载后重装插件，或导入/自建 `.plugin.json` 插件并勾选任意环境编号批量运行：
- **多插件源聚合与镜像容灾**：点击 **「🔗 插件源」** 可配置多个 `registry.json` 源（默认内置 `jsDelivr CDN` + `GitHub Raw` 官方双通道自动回退），也支持粘贴任意单个 `.plugin.json` 直链一键安装。
- **卸载重装与版本热更新**：卸载来自在线源的插件会清理本地 `plugins\*.plugin.json`，同时自动保留在 **「☁️ 商店/未装」** 列表供随时重新下载；当远端 `registry.json` 版本号更新时自动提示一键热升级。

| 内置插件 | 类型标识 | 功能说明 |
| --- | --- | --- |
| **🎨 多窗口 AI 批量生图与无损下载** | `image-gen` | 向所选窗口发送生图提示词，支持简短词防风控扩展，生成后自动下载无损原图至自定义目录并回传预览 |
| **🌐 IP 自动时区与区域对齐** | `region-align` | 通过可自由配置的 IP 判断 API 并发识别各环境代理出口的国家、城市与精确 IANA 时区，在打开窗口及跨站跳转（如结账页）时通过 Chromium CDP `Emulation` 与 `Accept-Language` 原生对齐时区和语言 |
| **💻 JS 控制台运行器** | `js-console` | 仿 DevTools Console 交互面板，支持表达式自动求值、顶层 `await`、异步 IIFE、剪贴板 `copy()`、快捷代码片段、日志导出及一键弹出原生 DevTools |
| **🔗 OAuth 认证链接跳转与回调获取** | `oauth-callback` | 粘贴外部 OAuth 认证链接（支持多行批量），在所选账号隔离窗口完成登录授权后自动拦截输出完整 `localhost` 回调返回网址并一键复制 |
| **🌉 MCP 图片桥接扩展** | `image-bridge` | 统一管理各环境的 `GPT Set Image Bridge` 浏览器扩展启停，自动捕获生成图片投递至绑定 MCP 收件箱并支持同步归档 |
| **🔑 账号 AccessToken 一键批量导出** | `token-export` | 优先通过后台会话静默读取 `/api/auth/session`，批量提取各账号 `accessToken`、邮箱与过期时间，自动生成 JSON 与 TXT |
| **🔐 Codex 认证配置一键批量导出** | `codex-auth-export` | 基于 Codex Auth Helper 规范，后台静默读取所选账号会话与 Cookie（免弹窗），按账号独立生成不覆盖的 `codex-auth-*.json` 到导出目录 |
| **☁️ 远端账号云登录与同步** | `remote-auth` | 连接远端账号 API 服务器（配套 `remote-account-server/`），兼容拉取完整 Cookie 会话包与单条 `SessionToken` 一键写入隔离环境并打开登录；支持主界面顶部 **「☁️ 远端登录」** 快捷弹窗及关闭窗口时自动回传最新 Cookie |
| **💬 多窗口群发提问与回答采集** | `chat-broadcast` | 向多个环境同步下发同一提问，等待回答完成后采集文本与窗口快照进行横向对比 |
| **📝 多步提示词接力生图工作流** | `prompt-pipeline` | 使用 `---` 分隔多步提示词按序接力执行，最后一步自动触发无损原图下载 |
| **🔍 多窗口会话巡检与状态快照** | `session-inspect` | 批量检测选定窗口页面连通性与登录态，采集实时画面快照归档 |

### 自定义 IP 判断 API 配置说明

选中 **「🌐 IP 自动时区与区域对齐」** 插件后，可在工作台直接修改并保存策略（无需改动代码）：
- **API 列表自定义**：默认内置 `api.ip.sb`、`ipwho.is`、`ipapi.co` 并发竞速及 `chatgpt.com/cdn-cgi/trace` 兜底；可随时增删或替换为自有/带 Token 的 GeoIP 接口（兼容主流 JSON 字段与 `key=value` 文本格式）。
- **超时与缓存保护**：可设置超时上限（默认 `2800ms`，超时自动回退环境原有时区，不阻塞窗口打开）与同代理缓存分钟数（设为 `0` 则每次打开均实时请求）。
- **一键启停**：在左侧插件列表点击「卸载」即可全局关闭自动时区对齐并恢复系统默认。

## 远端账号云登录与同步 ☁️

GPT Set 在主界面顶部提供 **「💻 本地账号」** 与 **「☁️ 远端账号」** 两个独立标签页，并在插件市场内置 **「☁️ 远端账号云登录与同步」**（`remote-auth`），配合仓库内置的零依赖加密服务端 [`remote-account-server/`](remote-account-server/README.md) 实现跨设备账号登录态同步：

- **双标签清晰隔离**：
  - **「💻 本地账号」**：管理本地独立隔离环境，卡片提供 **「☁️ 上传远端 / 同步远端」** 与 **「⬇ 拉取远端」** 按钮。
  - **「☁️ 远端账号」**：直接以卡片网格列出服务器提供的全部账号，支持搜索过滤、**「🚀 连接并打开」**（自动拉取最新登录态并建立专属隔离通道 `accountSource: 'remote'`，不混入本地账号列表）、**「🔄 刷新登录态」**、**「☁️ 回传最新」**、**「⬆️ 批量上传本地账号」** 与 **「🎯 拉取到指定环境」**。
- **双凭证格式兼容**：同时支持完整 **Cookie 会话包**（含 `gpt-set-cookie-sessions` 与 `HttpOnly` Cookie）及单条 **`SessionToken`**（`__Secure-next-auth.session-token`，超过 3800 字节自动按 NextAuth 规范分片写入）。
- **安全与自动同步**：
  - 服务端采用 `AES-256-GCM` + `scrypt` 加密落盘，列表接口绝不暴露凭证；采用 `timingSafeEqual` 校验 `Authorization: Bearer <API_TOKEN>` / `X-API-Key`；内置 Web 管理控制台（浏览器访问服务端根路径 `/` 或子路径 `/gpt-accounts/` 即可管理账号和导入登录态包）。
  - 客户端通过 Electron 原生 `net.fetch` 请求远端（自动兼容系统代理与证书），非本机地址默认强制 HTTPS；关闭已关联远端账号的最后一个窗口时可自动回传刷新后的最新 Cookie。
- **快速部署服务端**：详见 [remote-account-server/README.md](remote-account-server/README.md)（支持 Node.js 20+ 直接启动、Docker、`systemd` 守护进程以及 Caddy/Nginx HTTPS 子路径反代）。

> **⚠️ 注意**：APK 使用云端账号时容易被风控，几小时后会被官方退出账号，需要重新登录。

## KeepChatGPT 增强中心 🛡️

点击顶部独立导航页 **「🛡️ KeepChatGPT 增强」**，可通过可视化卡片统一管理所有 ChatGPT 窗口的安全与效率增强项（基于 v35.0 能力重构适配新版 ChatGPT DOM）：

- **连接保活与自动续写**：定时静默请求会话接口保持登录活跃（支持 `10 ~ 3600` 秒自定义间隔），长回复中断时自动点击「继续生成」（言无不尽）。
- **隐私脱敏与防追踪**：支持多行正则表达式实时扫描输入框并自动剔除手机号、邮箱、密钥等敏感内容；支持关闭 `moderations` 审计请求与拦截第三方遥测追踪脚本/信标。
- **阅读与界面增强**：支持宽屏对话布局（展示大屏，覆盖 `--thread-content-max-width`）、双侧用户/助手头像与亮暗自适应气泡（明察秋毫）、首页净化、点击头像克隆历史提问及侧边栏会话摘要（日新月异）。
- **实时热同步**：切换任意开关立即推送至所有已打开的 ChatGPT 环境窗口，关闭总开关或单窗口卸载时无痕移除全部样式与挂载节点。

## MCP 工作流 🔌

1. 在主界面打开 **MCP 地址**，新增实例并选择允许访问的本地目录。
2. 指定 `1024–65535` 端口，或使用 **自动端口**。
3. 保存后启动实例；启动结果会通过带鉴权的 `/health` 进行校验。
4. 需要让 ChatGPT 网页端访问时，启动 Tunnel 并复制生成的 MCP 地址。
5. 在新建或编辑浏览器环境时绑定该 MCP 实例；在 **「已归档 · 插件市场 → 🌉 MCP 图片桥接扩展」** 中可按需控制图片捕获扩展的启停与收件箱同步。

本地实例可并行运行：

```text
http://127.0.0.1:8787/mcp
http://127.0.0.1:8788/mcp
```

Quick Tunnel 地址会在进程重启后变化；需要固定域名请使用 Cloudflare Named Tunnel。

## MCP 工具 🧰

| 工具 | 用途 |
| --- | --- |
| `list_directory` / `get_file_info` | 查看目录与文件元数据 |
| `read_file` / `write_text` | 读取、创建或覆盖 UTF-8 文本 |
| `write_image` / `save_image_from_url` | 写入 Base64 图片或保存公开 HTTPS 图片 |
| `create_directory` / `move_path` / `delete_path` | 创建、移动、重命名或确认删除路径 |
| `list_captured_images` / `save_captured_image` | 查看并保存扩展捕获的 ChatGPT 图片 |

支持读取或写入 PNG、JPEG、WebP、GIF；图片捕获包含队列、并发限制、可恢复错误重试和有界去重。单图上限为 10 MiB，JSON 请求大小已计入 Base64 编码膨胀；鉴权在请求体解析前完成。

## 构建发布包 📦

```powershell
cd client
npm ci
npm run check
npm test
npm run dist:win
```

产物位于 `client\dist\GPT-Set-0.4.2-win-x64.zip`。发布前可生成校验值：

```powershell
Get-FileHash .\client\dist\GPT-Set-0.4.2-win-x64.zip -Algorithm SHA256
```

## 项目结构 📁

```text
client/                          Electron 桌面客户端主程序
  src/main.js                    主进程入口、环境会话隔离与 IPC 调度
  src/image-plugin.js            插件市场、批量工作台与 JS 控制台执行引擎
  src/keep-chatgpt.js            KeepChatGPT 增强管理与页面热注入引擎
  src/region-align.js            IP 判断 API 竞速识别与 Chromium 原生时区/语言对齐模块
  src/remote-auth.js             远端账号云登录 API 客户端、双凭证注入与窗口关闭自动回传模块
  src/mcp-manager.js             本地 MCP 多实例与 Cloudflare Tunnel 进程管理
  src/cookie-transfer.js         环境登录态 Cookie 导入导出校验与打包
  src/renderer.js / index.html   多视图工作台前端界面与交互逻辑
local-mcp-server/                Streamable HTTP 本地文件 MCP 服务
remote-account-server/           零依赖 AES-256-GCM 加密远端账号 API 服务（支持直接运行或 Docker 部署）
android/                         原生 Kotlin Android 客户端（本地/远端双标签、Cookie 免密登录、KeepChatGPT 增强）
chatgpt-image-bridge-extension/  ChatGPT 生成图片自动捕获浏览器扩展
docs/插件开发规范与接口文档.md   插件包 Schema、内置引擎与 IPC/HTTP 接口规范
docs/ai-reference.md             面向 AI 代理的深度子系统参考手册
AGENTS.md                        面向 AI 代理的项目总控入口文档
设计说明.md                       早期架构设计稿（历史参考）
```

## 数据与安全 🔐

```text
%APPDATA%\gpt-set-client\environments.json         浏览器环境元数据与区域记录
%APPDATA%\gpt-set-client\mcp-instances.json        MCP 多实例配置
%APPDATA%\gpt-set-client\plugin-config.json        内置插件启停状态与下载目录配置
%APPDATA%\gpt-set-client\plugins\                  用户自定义插件包 (.plugin.json)
%APPDATA%\gpt-set-client\keep-chatgpt-config.json  KeepChatGPT 增强中心全局配置
%APPDATA%\gpt-set-client\region-align-config.json  IP 自动时区对齐 API 与策略配置
%APPDATA%\gpt-set-client\remote-auth-config.json   远端账号云登录 API 地址、令牌与自动回传策略配置
%APPDATA%\gpt-set-client\Partitions\               各环境独立 Chromium 登录会话数据
%APPDATA%\gpt-set-client\extensions\               环境专属桥接扩展副本
```

“导入配置 / 导出配置”只处理环境元数据，不包含登录状态。“导入登录态 / 导出登录态”会迁移 Cookie，并为每条导入记录创建新的独立环境。登录态文件与导出的 AccessToken 文件等同账号凭据，请只保存在可信位置，不要提交到 Git 或发送给他人。

- MCP 默认只监听 `127.0.0.1`，对外暴露必须显式启动 Tunnel。
- 每个 MCP 实例默认使用独立高熵 Bearer Token。
- 删除操作必须显式传入 `confirm=true`。
- 不要提交 `mcp-instances.json`、`remote-auth-config.json`、`remote-account-server/.env`、`remote-account-server/data/`、`.env`、公网 Token 或 `%APPDATA%` 会话目录；查询 Token 泄露后应立即轮换。

## 开发验证

```powershell
npm ci --prefix local-mcp-server
npm run check --prefix client
npm test --prefix client
npm run check --prefix remote-account-server
npm test --prefix remote-account-server
npm test --prefix local-mcp-server
npm run test:integration --prefix client
```

单元测试（客户端 63 项 + 远端服务 1 项）覆盖 Cookie 会话包严格校验、MCP 并发状态刷新与进程清理、图片上传下载重试边界、Token 批量导出、图片桥接插件同步、JS 控制台求值、KeepChatGPT 注入与选择器回归守卫、多格式 IP 地理接口解析与 CDP 原生时区/语言对齐，以及远端账号 API 静态加密存储、双凭证（完整 Cookie / SessionToken）拉取登录与关闭窗口自动回传。集成测试使用临时目录与独立本地端口，结束后自动清理，不修改已有账号或实例配置。

## License

[MIT](LICENSE)
