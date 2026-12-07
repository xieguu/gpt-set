package com.xieguu.gptset

import android.annotation.SuppressLint
import android.app.DownloadManager
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.net.Uri
import android.os.Bundle
import android.os.Environment
import android.os.Message
import android.view.View
import android.webkit.CookieManager
import android.webkit.JavascriptInterface
import android.webkit.URLUtil
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.ProgressBar
import android.widget.TextView
import android.widget.Toast
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.lifecycle.lifecycleScope
import androidx.webkit.ProxyConfig
import androidx.webkit.ProxyController
import androidx.webkit.WebViewFeature
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch
import org.json.JSONObject
import java.time.Instant

class ChatWebViewActivity : AppCompatActivity() {

    private lateinit var store: SecureLocalStore
    private lateinit var webView: WebView
    private lateinit var progressBar: ProgressBar
    private lateinit var tvTitle: TextView
    private lateinit var tvStatus: TextView

    private var account: LocalAccountRecord? = null
    private var remoteConfig: RemoteServerConfig = RemoteServerConfig()
    private var keepConfig: KeepChatGptConfig = KeepChatGptConfig()
    private var filePathCallback: ValueCallback<Array<Uri>>? = null
    private var proxyApplied: Boolean = false
    private var exitingAndSyncing: Boolean = false
    private var lastAuthState: AuthState = AuthState.UNKNOWN

    private enum class AuthState { UNKNOWN, LOGGED_IN, EXPIRED, LOGGED_OUT }

    private val fileChooserLauncher = registerForActivityResult(
        ActivityResultContracts.StartActivityForResult()
    ) { result ->
        val uris = WebChromeClient.FileChooserParams.parseResult(result.resultCode, result.data)
        filePathCallback?.onReceiveValue(uris)
        filePathCallback = null
    }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_chat_webview)

        store = SecureLocalStore(this)
        webView = findViewById(R.id.webView)
        progressBar = findViewById(R.id.progressBar)
        tvTitle = findViewById(R.id.tvChatTitle)
        tvStatus = findViewById(R.id.tvChatStatus)

        val accountId = intent.getStringExtra(EXTRA_ACCOUNT_ID).orEmpty()
        account = store.findAccountById(accountId)
        remoteConfig = store.loadRemoteConfig()
        keepConfig = store.loadKeepConfig()

        val currentAccount = account
        if (currentAccount == null) {
            Toast.makeText(this, "账号记录不存在。", Toast.LENGTH_SHORT).show()
            finish()
            return
        }

        val prefix = if (currentAccount.accountSource == "remote" || currentAccount.remoteAccountId.isNotBlank()) "☁️" else "💻"
        tvTitle.text = "$prefix ${currentAccount.name}"
        tvStatus.text = if (keepConfig.enabled) "🛡️ KeepChatGPT 已开启 · 加载中…" else "加载中…"

        findViewById<View>(R.id.btnBack).setOnClickListener { saveAndExit() }
        findViewById<View>(R.id.btnReload).setOnClickListener { webView.reload() }
        findViewById<View>(R.id.btnSyncNow).setOnClickListener { manualSaveAndPush() }
        findViewById<View>(R.id.btnCopyToken).setOnClickListener { extractAndCopyAccessToken() }

        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                if (webView.canGoBack()) {
                    webView.goBack()
                } else {
                    saveAndExit()
                }
            }
        })

        configureWebView(currentAccount)
        applyOptionalProxyAndLoad(currentAccount)
    }

    @SuppressLint("SetJavaScriptEnabled")
    private fun configureWebView(acc: LocalAccountRecord) {
        val cm = CookieManager.getInstance()
        cm.setAcceptCookie(true)
        cm.setAcceptThirdPartyCookies(webView, true)

        val settings = webView.settings
        settings.javaScriptEnabled = true
        settings.domStorageEnabled = true
        settings.databaseEnabled = true
        settings.allowFileAccess = true
        settings.javaScriptCanOpenWindowsAutomatically = true
        settings.setSupportMultipleWindows(true)
        settings.loadWithOverviewMode = true
        settings.useWideViewPort = true
        settings.mixedContentMode = WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE

        // Remove "; wv)" from UA so OAuth & ChatGPT treat it like standard Chrome Mobile
        val rawUa = settings.userAgentString.orEmpty()
        settings.userAgentString = rawUa
            .replace("; wv)", ")")
            .replace(Regex("Version/\\d+\\.\\d+\\s*"), "")

        webView.addJavascriptInterface(TokenBridge(), "GptSetAndroid")

        webView.webChromeClient = object : WebChromeClient() {
            override fun onProgressChanged(view: WebView?, newProgress: Int) {
                progressBar.visibility = if (newProgress in 1..99) View.VISIBLE else View.GONE
                progressBar.progress = newProgress
            }

            override fun onShowFileChooser(
                webView: WebView?,
                callback: ValueCallback<Array<Uri>>?,
                fileChooserParams: FileChooserParams?,
            ): Boolean {
                filePathCallback?.onReceiveValue(null)
                filePathCallback = callback
                return try {
                    val intent = fileChooserParams?.createIntent() ?: Intent(Intent.ACTION_GET_CONTENT).apply {
                        addCategory(Intent.CATEGORY_OPENABLE)
                        type = "*/*"
                    }
                    fileChooserLauncher.launch(intent)
                    true
                } catch (e: Exception) {
                    filePathCallback = null
                    Toast.makeText(this@ChatWebViewActivity, "无法打开文件选择器：${e.message}", Toast.LENGTH_SHORT).show()
                    false
                }
            }

            override fun onCreateWindow(view: WebView?, isDialog: Boolean, isUserGesture: Boolean, resultMsg: Message?): Boolean {
                val transport = resultMsg?.obj as? WebView.WebViewTransport ?: return false
                val tempWebView = WebView(this@ChatWebViewActivity)
                tempWebView.webViewClient = object : WebViewClient() {
                    override fun shouldOverrideUrlLoading(v: WebView?, request: WebResourceRequest?): Boolean {
                        val target = request?.url?.toString().orEmpty()
                        if (target.startsWith("https://") || target.startsWith("http://")) {
                            webView.loadUrl(target)
                        }
                        tempWebView.destroy()
                        return true
                    }
                }
                transport.webView = tempWebView
                resultMsg.sendToTarget()
                return true
            }
        }

        webView.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(view: WebView?, request: WebResourceRequest?): Boolean {
                val url = request?.url?.toString().orEmpty()
                if (url.startsWith("https://") || url.startsWith("http://")) {
                    return false
                }
                return runCatching {
                    startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url)))
                    true
                }.getOrDefault(true)
            }

            override fun onPageFinished(view: WebView?, url: String?) {
                super.onPageFinished(view, url)
                val host = runCatching { Uri.parse(url.orEmpty()).host.orEmpty() }.getOrDefault("")
                if (keepConfig.enabled && KeepChatGptInjector.isSupportedChatGptUrl(url)) {
                    view?.evaluateJavascript(KeepChatGptInjector.buildInjectionScript(keepConfig), null)
                }
                if (KeepChatGptInjector.isSupportedChatGptUrl(url)) {
                    tvStatus.setTextColor(Color.parseColor("#8EA5C9"))
                    tvStatus.text = "正在检测登录状态 · $host"
                    probeLiveAuthSession()
                } else {
                    tvStatus.setTextColor(Color.parseColor("#8EA5C9"))
                    tvStatus.text = host.ifBlank { acc.baseUrl }
                }
            }
        }

        webView.setDownloadListener { url, userAgent, contentDisposition, mimeType, _ ->
            runCatching {
                val req = DownloadManager.Request(Uri.parse(url)).apply {
                    setMimeType(mimeType)
                    val cookies = CookieManager.getInstance().getCookie(url)
                    if (!cookies.isNullOrBlank()) addRequestHeader("Cookie", cookies)
                    addRequestHeader("User-Agent", userAgent)
                    val filename = URLUtil.guessFileName(url, contentDisposition, mimeType)
                    setTitle(filename)
                    setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED)
                    setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, filename)
                }
                val dm = getSystemService(Context.DOWNLOAD_SERVICE) as DownloadManager
                dm.enqueue(req)
                Toast.makeText(this, "⬇️ 已开始下载文件到系统 Downloads 目录", Toast.LENGTH_SHORT).show()
            }.onFailure { err ->
                Toast.makeText(this, "下载失败：${err.message}", Toast.LENGTH_SHORT).show()
            }
        }
    }

    private fun applyOptionalProxyAndLoad(acc: LocalAccountRecord) {
        val proxy = acc.proxy.trim()
        if (proxy.isNotEmpty() && WebViewFeature.isFeatureSupported(WebViewFeature.PROXY_OVERRIDE)) {
            runCatching {
                val config = ProxyConfig.Builder().addProxyRule(proxy).build()
                ProxyController.getInstance().setProxyOverride(config, mainExecutor) {
                    proxyApplied = true
                    webView.loadUrl(acc.baseUrl)
                }
                return
            }
        }
        webView.loadUrl(acc.baseUrl)
    }

    private fun clearOptionalProxy() {
        if (proxyApplied && WebViewFeature.isFeatureSupported(WebViewFeature.PROXY_OVERRIDE)) {
            runCatching {
                ProxyController.getInstance().clearProxyOverride(mainExecutor) {}
            }
            proxyApplied = false
        }
    }

    private fun snapshotLocallySilently() {
        val current = account ?: return
        lifecycleScope.launch {
            runCatching {
                val (cookies, token) = CookieEngine.snapshotFromWebView(current.baseUrl, current.cookies)
                // Only overwrite local snapshot if we have a valid session token (never wipe good cookies on logged-out page)
                if (token.isNotBlank() && lastAuthState != AuthState.EXPIRED && lastAuthState != AuthState.LOGGED_OUT) {
                    val updated = current.copy(
                        cookies = cookies,
                        sessionToken = token,
                        updatedAt = Instant.now().toString(),
                    )
                    account = updated
                    store.upsertAccount(updated)
                }
            }
        }
    }

    private fun probeLiveAuthSession() {
        val js = """
            (async function() {
              try {
                const res = await fetch('/api/auth/session', { credentials: 'include', cache: 'no-store' });
                const data = await res.json().catch(() => ({}));
                const hasToken = Boolean(data && data.accessToken);
                const err = data && data.error ? String(data.error) : '';
                const email = data && data.user && data.user.email ? String(data.user.email) : '';
                window.GptSetAndroid.onSessionProbe(JSON.stringify({ ok: res.ok, hasToken, err, email }));
              } catch (e) {
                window.GptSetAndroid.onSessionProbe(JSON.stringify({ ok: false, hasToken: false, err: '', email: '' }));
              }
            })();
        """.trimIndent()
        webView.evaluateJavascript(js, null)
    }

    private fun manualSaveAndPush() {
        val current = account ?: return
        tvStatus.setTextColor(Color.parseColor("#86CBFF"))
        tvStatus.text = "☁️ 正在采集并同步 Cookie…"
        lifecycleScope.launch {
            try {
                val (cookies, token) = CookieEngine.snapshotFromWebView(current.baseUrl, current.cookies)
                val tokenChanged = token.isNotBlank() && token != current.sessionToken
                if (token.isBlank() || (!tokenChanged && (lastAuthState == AuthState.EXPIRED || lastAuthState == AuthState.LOGGED_OUT))) {
                    probeLiveAuthSession()
                    tvStatus.setTextColor(Color.parseColor("#FCA5A5"))
                    tvStatus.text = "⚠️ 当前未处于有效登录态，未覆盖远端"
                    Toast.makeText(
                        this@ChatWebViewActivity,
                        "当前页面尚未有效登录（或会话已过期），请先登录成功后再点击同步，避免覆盖远端凭证。",
                        Toast.LENGTH_LONG,
                    ).show()
                    return@launch
                }
                val updated = current.copy(
                    cookies = cookies,
                    sessionToken = token,
                    updatedAt = Instant.now().toString(),
                )
                account = updated
                store.upsertAccount(updated)

                if (!remoteConfig.configured) {
                    tvStatus.setTextColor(Color.parseColor("#4ADE80"))
                    tvStatus.text = "✅ 已本地加密保存 (${cookies.size} 条 Cookie)"
                    Toast.makeText(this@ChatWebViewActivity, "已本地加密保存（尚未配置远端服务器）", Toast.LENGTH_SHORT).show()
                    return@launch
                }
                val pushed = RemoteAccountApi.pushAccount(remoteConfig, updated)
                val linked = updated.copy(remoteAccountId = pushed.id, remoteVersion = pushed.version)
                account = linked
                store.upsertAccount(linked)
                tvStatus.setTextColor(Color.parseColor("#4ADE80"))
                tvStatus.text = "☁️ 已同步远端 v${pushed.version} (${pushed.cookieCount} 条 Cookie)"
                Toast.makeText(this@ChatWebViewActivity, "✅ 已同步最新登录态到远端服务器！", Toast.LENGTH_SHORT).show()
            } catch (e: Exception) {
                tvStatus.setTextColor(Color.parseColor("#F87171"))
                tvStatus.text = "❌ 同步失败"
                Toast.makeText(this@ChatWebViewActivity, "同步失败：${e.message}", Toast.LENGTH_LONG).show()
            }
        }
    }

    private fun extractAndCopyAccessToken() {
        val js = """
            (async function() {
              try {
                const res = await fetch('/api/auth/session', { credentials: 'include', cache: 'no-store' });
                const data = await res.json();
                const token = data && data.accessToken ? String(data.accessToken) : '';
                const email = data && data.user && data.user.email ? String(data.user.email) : '';
                window.GptSetAndroid.onTokenResult(JSON.stringify({ ok: Boolean(token), token, email }));
              } catch (e) {
                window.GptSetAndroid.onTokenResult(JSON.stringify({ ok: false, error: String(e && e.message ? e.message : e) }));
              }
            })();
        """.trimIndent()
        webView.evaluateJavascript(js, null)
    }

    private inner class TokenBridge {
        @JavascriptInterface
        fun onSessionProbe(rawJson: String) {
            runOnUiThread {
                val obj = runCatching { JSONObject(rawJson) }.getOrNull()
                val hasToken = obj?.optBoolean("hasToken", false) == true
                val err = obj?.optString("err").orEmpty()
                val email = obj?.optString("email").orEmpty()
                val keepTag = if (keepConfig.enabled) " · 🛡️" else ""
                when {
                    hasToken && err.isEmpty() -> {
                        lastAuthState = AuthState.LOGGED_IN
                        tvStatus.setTextColor(Color.parseColor("#4ADE80"))
                        tvStatus.text = "✅ 已登录${if (email.isNotBlank()) " · $email" else ""}$keepTag"
                        snapshotLocallySilently()
                    }
                    err.isNotEmpty() -> {
                        lastAuthState = AuthState.EXPIRED
                        tvStatus.setTextColor(Color.parseColor("#FCA5A5"))
                        tvStatus.text = "⚠️ 会话已过期($err)，请重新登录"
                    }
                    else -> {
                        lastAuthState = AuthState.LOGGED_OUT
                        tvStatus.setTextColor(Color.parseColor("#FCD34D"))
                        tvStatus.text = "⚠️ 未登录 · 登录后点「☁️ 同步」更新云端"
                    }
                }
            }
        }

        @JavascriptInterface
        fun onTokenResult(rawJson: String) {
            runOnUiThread {
                val obj = runCatching { JSONObject(rawJson) }.getOrNull()
                val token = obj?.optString("token").orEmpty()
                val email = obj?.optString("email").orEmpty()
                if (obj?.optBoolean("ok", false) == true && token.isNotBlank()) {
                    val cb = getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
                    cb.setPrimaryClip(ClipData.newPlainText("ChatGPT AccessToken", token))
                    Toast.makeText(
                        this@ChatWebViewActivity,
                        "🔑 已复制 accessToken${if (email.isNotBlank()) "（$email）" else ""}",
                        Toast.LENGTH_SHORT,
                    ).show()
                } else {
                    val err = obj?.optString("error").orEmpty().ifBlank { "当前页面未登录或尚未获取到会话" }
                    Toast.makeText(this@ChatWebViewActivity, "提取失败：$err", Toast.LENGTH_SHORT).show()
                }
            }
        }
    }

    private fun saveAndExit() {
        if (exitingAndSyncing) return
        exitingAndSyncing = true
        val current: LocalAccountRecord = account ?: run {
            clearOptionalProxy()
            finish()
            return
        }
        lifecycleScope.launch {
            var updated: LocalAccountRecord = current
            var hasFreshValidSession = false
            runCatching {
                val (cookies, token) = CookieEngine.snapshotFromWebView(current.baseUrl, current.cookies)
                val sessionLooksValid = token.isNotBlank() && lastAuthState != AuthState.EXPIRED && lastAuthState != AuthState.LOGGED_OUT
                if (sessionLooksValid) {
                    updated = current.copy(
                        cookies = cookies,
                        sessionToken = token,
                        updatedAt = Instant.now().toString(),
                    )
                    store.upsertAccount(updated)
                    hasFreshValidSession = true
                }
            }
            if (hasFreshValidSession && remoteConfig.configured && remoteConfig.autoPushOnExit && updated.remoteAccountId.isNotBlank()) {
                val appStore = SecureLocalStore(applicationContext)
                val cfgSnapshot = remoteConfig
                val accountSnapshot = updated
                BACKGROUND_SYNC_SCOPE.launch {
                    runCatching {
                        val pushed = RemoteAccountApi.pushAccount(cfgSnapshot, accountSnapshot)
                        appStore.upsertAccount(
                            accountSnapshot.copy(
                                remoteAccountId = pushed.id,
                                remoteVersion = pushed.version,
                                updatedAt = Instant.now().toString(),
                            )
                        )
                    }
                }
            }
            clearOptionalProxy()
            finish()
        }
    }

    override fun onDestroy() {
        clearOptionalProxy()
        webView.destroy()
        super.onDestroy()
    }

    companion object {
        const val EXTRA_ACCOUNT_ID = "extra_account_id"
        private val BACKGROUND_SYNC_SCOPE = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    }
}
