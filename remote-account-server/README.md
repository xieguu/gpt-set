# GPT Set Remote Account Server

零外部依赖的远端账号登录态存储与分发 API 服务，用于配合 **GPT Set** 的 **「☁️ 远端账号云登录与同步」** 插件使用。

## 特性

- **零第三方依赖**：仅使用 Node.js 20+ 内置模块，解压即跑，无需 `npm install`。
- **双凭证格式兼容**：同时支持存储与下发完整 **Cookie 会话包** 及单条 **SessionToken**（`__Secure-next-auth.session-token`）。
- **静态加密存储**：账号 Cookie 与 SessionToken 使用 `AES-256-GCM` + `scrypt` 加密落盘，列表接口绝不暴露凭证内容；写入采用原子替换与 `.bak` 自动备份。
- **鉴权防护**：采用 `timingSafeEqual` 校验 `Authorization: Bearer <API_TOKEN>` 或 `X-API-Key: <API_TOKEN>`。
- **内置 Web 管理控制台**：直接访问根路径 `/` 或反代子路径（如 `/gpt-accounts/`）即可在浏览器中输入 `API_TOKEN` 管理远端账号、导入 `gpt-set-cookie-sessions.json` 登录态包及查看/复制凭证。

## 快速启动

### 1. 直接使用 Node.js 启动

```bash
cd remote-account-server
cp .env.example .env
# 编辑 .env 设置 HOST、PORT、API_TOKEN、ENCRYPTION_KEY
node src/server.js
```

> 若未配置 `API_TOKEN` 或 `ENCRYPTION_KEY`，首次启动会在 `data/` 下自动生成高熵随机密钥（`0600` 权限）并在控制台打印 `API_TOKEN`。

### 2. Docker 部署（建议前置 Caddy / Nginx 配置 HTTPS）

```bash
docker build -t gpt-set-remote-accounts ./remote-account-server
docker run -d \
  --name gpt-set-remote-accounts \
  -p 127.0.0.1:8790:8790 \
  -e API_TOKEN="你的强随机访问令牌" \
  -e ENCRYPTION_KEY="你的强随机加密密钥" \
  -v $(pwd)/remote-data:/app/data \
  --restart unless-stopped \
  gpt-set-remote-accounts
```

### 3. Linux `systemd` 常驻部署与 Caddy HTTPS 反代

如果直接部署在 Linux 服务器（需 Node.js 20+）：

```bash
mkdir -p /opt/gpt-set-remote-accounts/data && chmod 700 /opt/gpt-set-remote-accounts/data
# 上传代码后创建 /opt/gpt-set-remote-accounts/.env（chmod 600）
```

`/etc/systemd/system/gpt-set-remote-accounts.service` 示例：

```ini
[Unit]
Description=GPT Set Encrypted Remote Account API Server
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
WorkingDirectory=/opt/gpt-set-remote-accounts
ExecStart=/usr/local/bin/node /opt/gpt-set-remote-accounts/src/server.js
Restart=on-failure
RestartSec=3
NoNewPrivileges=true
PrivateTmp=true
ProtectSystem=full
ReadWritePaths=/opt/gpt-set-remote-accounts/data

[Install]
WantedBy=multi-user.target
```

公网部署时**强烈建议**前置 HTTPS（例如 Caddy 自动签发 Let's Encrypt 证书），支持独立域名或复用现有域名子路径（如 `/gpt-accounts`）：

```caddyfile
# 方式 A：独立域名
accounts.example.com {
    reverse_proxy 127.0.0.1:8790
}

# 方式 B：复用现有域名子路径（Web 管理台会自动适配子路径）
your-domain.example.com {
    @gptset_exact path /gpt-accounts
    redir @gptset_exact /gpt-accounts/ 302

    @gptset_prefix path /gpt-accounts/*
    handle @gptset_prefix {
        uri strip_prefix /gpt-accounts
        reverse_proxy 127.0.0.1:8790 {
            header_up Host {host}
            header_up X-Real-IP {remote_host}
        }
    }
}
```

## REST API 接口

所有 `/api/*` 接口均需携带 `Authorization: Bearer <API_TOKEN>` 或 `X-API-Key: <API_TOKEN>`。

| 方法与路径 | 说明 |
| :--- | :--- |
| `GET /` | 内置 Web 账号管理控制台（浏览器打开后输入 `API_TOKEN` 即可管理远端账号） |
| `GET /health` | 健康检查；携带有效 Token 时额外返回 `authenticated: true` 与 `accountCount` |
| `GET /api/accounts?q=` | 获取远端账号元数据列表（不包含 Cookie/SessionToken） |
| `POST /api/accounts` | 新建远端账号（传入 `name` 及 `cookies` 和/或 `sessionToken`，支持 `upsert: true`） |
| `GET /api/accounts/:id` | 获取单个账号元数据 |
| `GET /api/accounts/:id/credentials` | 获取解密后的账号凭证（`cookies` 与 `sessionToken`）用于本地注入登录 |
| `PUT /api/accounts/:id` | 更新账号元数据及/或凭证（版本号自增） |
| `PUT /api/accounts/:id/credentials` | 回传更新账号最新凭证 |
| `DELETE /api/accounts/:id` | 删除远端账号 |

## 在 GPT Set 客户端中连接

1. 打开 GPT Set → 切换到 **「已归档 · 插件市场」** → 选中 **「☁️ 远端账号云登录与同步」**（或直接点击 **「☁️ 远端账号 → ⚙️ 服务器配置」**）。
2. 填入服务端地址（如 `https://accounts.example.com`、`https://your-domain.example.com/gpt-accounts` 或本机测试 `http://127.0.0.1:8790`）与 `API_TOKEN`。
3. 点击 **「🔌 测试连接」** 与 **「💾 保存配置」**。
4. 即可在主界面 **「☁️ 远端账号」** 标签页中一键 **「🚀 连接并打开」** 服务器账号，或在 **「💻 本地账号」** 卡片点 **「☁️ 上传远端」** 将已有账号加密同步上云；关闭关联窗口时也会自动回传刷新后的最新 Cookie。
