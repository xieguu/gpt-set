# GPT Set Android 客户端

原生 Kotlin + Android WebView 多账号隔离与远端云登录客户端，与桌面端 GPT Set 及 `remote-account-server` 协议 100% 互通。

> [!WARNING]
> **注意**：APK 使用云端账号时容易被风控，几小时后会被官方退出账号，需要重新登录。

## 核心能力

- **💻 本地账号 / ☁️ 远端账号双标签页**：切换账号时自动执行「加密保存/回传上一账号 Cookie → 清空 WebView Cookie 与站点存储 → 通过 `CookieManager` 注入目标账号完整 Cookie（含 `HttpOnly`）→ 加载 ChatGPT」。
- **远端 API 双向同步**：支持完整 Cookie 会话包与单条 `SessionToken`（超过 3800 字节自动按 NextAuth `.0/.1` 分片），支持手机端直接录入、手动同步及退出聊天页面自动回传最新 Cookie。
- **Android Keystore 加密存储**：本地账号 Cookie、SessionToken 与服务器访问令牌全部通过 `AndroidKeyStore` AES-256-GCM 加密保存。
- **KeepChatGPT 移动端增强**：支持自动保活、取消审计、拦截第三方遥测、言无不尽（自动点击继续生成）、输入敏感词脱敏及页面净化。
- **实用增强**：一键复制当前会话 `accessToken`、可选账号级代理（`ProxyController`）、图片上传与生成图下载。

## 本机编译 Release APK

前置条件：JDK 17+（或 JDK 25 + Gradle 9.x）、Android SDK（已在 `local.properties` 配置 `sdk.dir`）。

1. 如首次构建正式签名包，在 `android/` 下生成密钥库（`keystore.jks` 与 `keystore.properties` 已写入 `.gitignore`，请勿提交）：
   ```powershell
   keytool -genkeypair -v -keystore keystore.jks -storetype PKCS12 -keyalg RSA -keysize 2048 -validity 10000 -alias gptset
   ```
2. 执行编译：
   ```powershell
   gradle -p D:\AGY\gpt-set\android assembleRelease --no-daemon
   ```
3. 产物位于 `android\app\build\outputs\apk\release\app-release.apk`。
