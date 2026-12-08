package com.xieguu.gptset

import android.app.AlertDialog
import android.content.Intent
import android.graphics.Color
import android.graphics.Typeface
import android.os.Bundle
import android.text.Editable
import android.text.InputType
import android.text.TextWatcher
import android.view.Gravity
import android.view.View
import android.widget.CheckBox
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import androidx.appcompat.app.AppCompatActivity
import androidx.lifecycle.lifecycleScope
import kotlinx.coroutines.launch
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter

class MainActivity : AppCompatActivity() {

    private lateinit var store: SecureLocalStore
    private lateinit var tabLocal: TextView
    private lateinit var tabRemote: TextView
    private lateinit var etSearch: EditText
    private lateinit var btnPrimaryAdd: TextView
    private lateinit var tvNotice: TextView
    private lateinit var remoteInfoBar: LinearLayout
    private lateinit var tvRemoteStatus: TextView
    private lateinit var listContainer: LinearLayout

    private var activeTab: String = TAB_LOCAL
    private var localAccounts: List<LocalAccountRecord> = emptyList()
    private var remoteAccounts: List<RemoteAccountSummary> = emptyList()
    private var remoteConfig: RemoteServerConfig = RemoteServerConfig()
    private var keepConfig: KeepChatGptConfig = KeepChatGptConfig()
    private var remoteStatusSummary: String = "尚未配置远端服务器"
    private var busy: Boolean = false

    private val timeFormatter = DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm").withZone(ZoneId.systemDefault())

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_main)

        store = SecureLocalStore(this)
        tabLocal = findViewById(R.id.tabLocal)
        tabRemote = findViewById(R.id.tabRemote)
        etSearch = findViewById(R.id.etSearch)
        btnPrimaryAdd = findViewById(R.id.btnPrimaryAdd)
        tvNotice = findViewById(R.id.tvNotice)
        remoteInfoBar = findViewById(R.id.remoteInfoBar)
        tvRemoteStatus = findViewById(R.id.tvRemoteStatus)
        listContainer = findViewById(R.id.listContainer)

        tabLocal.setOnClickListener { switchTab(TAB_LOCAL) }
        tabRemote.setOnClickListener { switchTab(TAB_REMOTE) }
        findViewById<View>(R.id.btnServerSettings).setOnClickListener { showRemoteConfigDialog() }
        findViewById<View>(R.id.btnQuickConfig).setOnClickListener { showRemoteConfigDialog() }
        findViewById<View>(R.id.btnKeepSettings).setOnClickListener { showKeepConfigDialog() }
        findViewById<View>(R.id.btnRefresh).setOnClickListener { refreshAll(showToast = true) }
        btnPrimaryAdd.setOnClickListener {
            if (activeTab == TAB_LOCAL) showLocalAccountDialog(null) else showCreateRemoteAccountDialog()
        }

        etSearch.addTextChangedListener(object : TextWatcher {
            override fun beforeTextChanged(s: CharSequence?, start: Int, count: Int, after: Int) = Unit
            override fun onTextChanged(s: CharSequence?, start: Int, before: Int, count: Int) = Unit
            override fun afterTextChanged(s: Editable?) {
                renderActiveList()
            }
        })

        reloadLocalState()
        renderTabs()
        renderActiveList()
        if (remoteConfig.configured) {
            refreshRemoteList(quiet = true)
        }
    }

    override fun onResume() {
        super.onResume()
        reloadLocalState()
        renderTabs()
        renderActiveList()
        if (activeTab == TAB_REMOTE && remoteConfig.configured) {
            refreshRemoteList(quiet = true)
        }
    }

    private fun reloadLocalState() {
        remoteConfig = store.loadRemoteConfig()
        keepConfig = store.loadKeepConfig()
        localAccounts = store.loadAccounts()
        if (!remoteConfig.configured) {
            remoteAccounts = emptyList()
            remoteStatusSummary = "尚未配置远端账号 API 服务器"
        }
    }

    private fun switchTab(tab: String) {
        activeTab = tab
        renderTabs()
        renderActiveList()
        if (tab == TAB_REMOTE && remoteConfig.configured) {
            refreshRemoteList(quiet = true)
        }
    }

    private fun visibleLocalAccounts(): List<LocalAccountRecord> =
        localAccounts.filter { it.accountSource != "remote" }

    private fun renderTabs() {
        val localCount = visibleLocalAccounts().size
        val remoteCount = remoteAccounts.size
        tabLocal.text = "💻 本地账号 ($localCount)"
        tabRemote.text = "☁️ 远端账号 ($remoteCount)"

        val isLocal = activeTab == TAB_LOCAL
        tabLocal.setBackgroundResource(if (isLocal) R.drawable.bg_btn_primary else R.drawable.bg_btn_secondary)
        tabLocal.setTextColor(if (isLocal) Color.WHITE else Color.parseColor("#EAF2FF"))
        tabRemote.setBackgroundResource(if (!isLocal) R.drawable.bg_btn_primary else R.drawable.bg_btn_secondary)
        tabRemote.setTextColor(if (!isLocal) Color.WHITE else Color.parseColor("#EAF2FF"))

        btnPrimaryAdd.text = if (isLocal) "+ 本地账号" else "+ 录入远端"
        remoteInfoBar.visibility = if (isLocal) View.GONE else View.VISIBLE
        tvRemoteStatus.text = if (remoteConfig.configured) {
            "${remoteConfig.serverUrl}\n$remoteStatusSummary"
        } else {
            "尚未配置远端服务器地址与 API Token"
        }
    }

    private fun showNotice(text: String, isError: Boolean = false) {
        tvNotice.text = text
        tvNotice.setBackgroundColor(Color.parseColor(if (isError) "#35141D" else "#0D253F"))
        tvNotice.setTextColor(Color.parseColor(if (isError) "#FECACA" else "#A7D8FF"))
        tvNotice.visibility = View.VISIBLE
    }

    private fun refreshAll(showToast: Boolean) {
        reloadLocalState()
        renderTabs()
        renderActiveList()
        if (remoteConfig.configured) {
            refreshRemoteList(quiet = !showToast)
        } else if (showToast) {
            showNotice("已刷新本地账号列表（尚未配置远端服务器）。")
        }
    }

    private fun refreshRemoteList(quiet: Boolean) {
        if (!remoteConfig.configured) return
        lifecycleScope.launch {
            try {
                if (!quiet) showNotice("正在从远端服务器拉取账号列表…")
                remoteAccounts = RemoteAccountApi.listAccounts(remoteConfig)
                remoteStatusSummary = "已连接 · 共 ${remoteAccounts.size} 个远端账号"
                renderTabs()
                renderActiveList()
                if (!quiet) showNotice("✅ 已同步远端账号列表（共 ${remoteAccounts.size} 个）。")
            } catch (e: Exception) {
                remoteStatusSummary = "连接失败：${e.message}"
                renderTabs()
                renderActiveList()
                if (!quiet) showNotice(e.message ?: "刷新远端账号失败。", isError = true)
            }
        }
    }

    private fun formatTime(iso: String): String {
        if (iso.isBlank()) return "尚未打开"
        return runCatching { timeFormatter.format(Instant.parse(iso)) }.getOrDefault(iso.take(19).replace('T', ' '))
    }

    private fun dp(value: Int): Int = (value * resources.displayMetrics.density).toInt()

    private fun renderActiveList() {
        listContainer.removeAllViews()
        val query = etSearch.text?.toString().orEmpty().trim().lowercase()
        if (activeTab == TAB_LOCAL) {
            renderLocalCards(query)
        } else {
            renderRemoteCards(query)
        }
    }

    private fun renderEmptyCard(title: String, desc: String, btnText: String, onClick: () -> Unit) {
        val card = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setBackgroundResource(R.drawable.bg_card)
            setPadding(dp(18), dp(22), dp(18), dp(22))
            gravity = Gravity.CENTER_HORIZONTAL
        }
        card.addView(TextView(this).apply {
            text = title
            setTextColor(Color.parseColor("#EAF2FF"))
            textSize = 15.5f
            setTypeface(null, Typeface.BOLD)
            gravity = Gravity.CENTER
        })
        card.addView(TextView(this).apply {
            text = desc
            setTextColor(Color.parseColor("#8EA5C9"))
            textSize = 12.5f
            gravity = Gravity.CENTER
            setPadding(0, dp(8), 0, dp(14))
        })
        card.addView(makeActionButton(btnText, R.drawable.bg_btn_primary, Color.WHITE, onClick))
        listContainer.addView(card)
    }

    private fun renderLocalCards(query: String) {
        val items = visibleLocalAccounts().filter { acc ->
            query.isEmpty() || listOf(acc.name, acc.email, acc.baseUrl, acc.notes)
                .any { it.lowercase().contains(query) }
        }
        if (items.isEmpty()) {
            renderEmptyCard(
                title = if (query.isNotEmpty()) "没有匹配的本地账号" else "还没有本地账号",
                desc = "点击新建一个本地账号环境，打开窗口手动登录 ChatGPT，或导入 SessionToken / Cookie；也可随时上传同步到远端服务器。",
                btnText = "+ 新建本地账号",
                onClick = { showLocalAccountDialog(null) },
            )
            return
        }

        items.forEachIndexed { index, acc ->
            val card = LinearLayout(this).apply {
                orientation = LinearLayout.VERTICAL
                setBackgroundResource(R.drawable.bg_card)
                setPadding(dp(14), dp(13), dp(14), dp(13))
                layoutParams = LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT,
                    LinearLayout.LayoutParams.WRAP_CONTENT,
                ).apply { bottomMargin = dp(10) }
            }

            val head = LinearLayout(this).apply {
                orientation = LinearLayout.HORIZONTAL
                gravity = Gravity.CENTER_VERTICAL
            }
            head.addView(TextView(this).apply {
                text = "#${index + 1}"
                setBackgroundResource(R.drawable.bg_badge_cloud)
                setTextColor(Color.parseColor("#86CBFF"))
                textSize = 11f
                setTypeface(null, Typeface.BOLD)
                setPadding(dp(8), dp(2), dp(8), dp(2))
            })
            head.addView(TextView(this).apply {
                text = acc.name
                setTextColor(Color.parseColor("#EAF2FF"))
                textSize = 15.5f
                setTypeface(null, Typeface.BOLD)
                setPadding(dp(8), 0, 0, 0)
            })
            card.addView(head)

            val credDesc = when {
                acc.cookies.isNotEmpty() && acc.sessionToken.isNotBlank() -> "🍪 Cookie (${acc.cookies.size}) + SessionToken"
                acc.cookies.isNotEmpty() -> "🍪 Cookie (${acc.cookies.size})"
                acc.sessionToken.isNotBlank() -> "🔑 SessionToken"
                else -> "⚪ 尚未保存登录态（打开后登录自动记录）"
            }
            val metaText = buildString {
                append(acc.baseUrl)
                if (acc.email.isNotBlank()) append("\n邮箱：${acc.email}")
                append("\n凭证：$credDesc")
                append("\n最后打开：${formatTime(acc.lastOpenedAt)}")
                if (acc.remoteAccountId.isNotBlank()) append("\n☁️ 已关联远端账号 (v${acc.remoteVersion})")
                if (acc.notes.isNotBlank()) append("\n备注：${acc.notes}")
            }
            card.addView(TextView(this).apply {
                text = metaText
                setTextColor(Color.parseColor("#97AECB"))
                textSize = 12f
                setLineSpacing(dp(2).toFloat(), 1.0f)
                setPadding(0, dp(6), 0, dp(10))
            })

            val actions = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL }
            actions.addView(makeActionButton("打开", R.drawable.bg_btn_primary, Color.WHITE) {
                openLocalAccount(acc)
            })
            actions.addView(makeActionButton(
                if (acc.remoteAccountId.isNotBlank()) "☁️ 同步远端" else "☁️ 上传远端",
                R.drawable.bg_btn_secondary,
                Color.parseColor("#EAF2FF"),
            ) {
                pushLocalAccountToRemote(acc)
            }.withLeftMargin(dp(6)))
            actions.addView(makeActionButton("编辑", R.drawable.bg_btn_secondary, Color.parseColor("#EAF2FF")) {
                showLocalAccountDialog(acc)
            }.withLeftMargin(dp(6)))
            actions.addView(makeActionButton("删除", R.drawable.bg_btn_danger, Color.parseColor("#FCA5A5")) {
                confirmDeleteLocal(acc)
            }.withLeftMargin(dp(6)))
            card.addView(actions)

            listContainer.addView(card)
        }
    }

    private fun renderRemoteCards(query: String) {
        listContainer.addView(TextView(this).apply {
            text = "⚠️ 注意：APK 使用云端账号时容易被风控，几小时后会被官方退出账号，需要重新登录。"
            setTextColor(Color.parseColor("#FDE68A"))
            setBackgroundResource(R.drawable.bg_card_remote)
            textSize = 12f
            setPadding(dp(12), dp(10), dp(12), dp(10))
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT,
            ).apply { bottomMargin = dp(10) }
        })
        if (!remoteConfig.configured) {
            renderEmptyCard(
                title = "尚未连接远端账号服务器",
                desc = "配置你的远端服务器地址（如 https://your-domain/gpt-accounts）与 API Token 后，即可直接在这里免密连接服务器提供的所有账号。",
                btnText = "⚙️ 立即配置服务器",
                onClick = { showRemoteConfigDialog() },
            )
            return
        }

        val items = remoteAccounts.filter { acc ->
            query.isEmpty() || listOf(acc.name, acc.email, acc.notes, acc.baseUrl, acc.id)
                .any { it.lowercase().contains(query) }
        }
        if (items.isEmpty()) {
            renderEmptyCard(
                title = if (query.isNotEmpty()) "没有匹配的远端账号" else "远端服务器当前有 0 个账号",
                desc = "你可以在电脑端 GPT Set 或本机「💻 本地账号」点击「☁️ 上传远端」，或点击下方直接粘贴 SessionToken / Cookie 录入到服务器。",
                btnText = "+ 录入远端账号",
                onClick = { showCreateRemoteAccountDialog() },
            )
            return
        }

        items.forEachIndexed { index, acc ->
            val linkedLocal = localAccounts.firstOrNull { it.remoteAccountId == acc.id }
            val card = LinearLayout(this).apply {
                orientation = LinearLayout.VERTICAL
                setBackgroundResource(R.drawable.bg_card_remote)
                setPadding(dp(14), dp(13), dp(14), dp(13))
                layoutParams = LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT,
                    LinearLayout.LayoutParams.WRAP_CONTENT,
                ).apply { bottomMargin = dp(10) }
            }

            val head = LinearLayout(this).apply {
                orientation = LinearLayout.HORIZONTAL
                gravity = Gravity.CENTER_VERTICAL
            }
            head.addView(TextView(this).apply {
                text = "☁️ #${index + 1}"
                setBackgroundResource(R.drawable.bg_badge_cloud)
                setTextColor(Color.parseColor("#86CBFF"))
                textSize = 11f
                setTypeface(null, Typeface.BOLD)
                setPadding(dp(8), dp(2), dp(8), dp(2))
            })
            head.addView(TextView(this).apply {
                text = "${acc.name}  v${acc.version}"
                setTextColor(Color.parseColor("#EAF2FF"))
                textSize = 15.5f
                setTypeface(null, Typeface.BOLD)
                setPadding(dp(8), 0, 0, 0)
            })
            card.addView(head)

            val credText = when {
                acc.credentialType == "session-token" -> "🔑 SessionToken"
                acc.hasSessionToken -> "🍪 Cookie (${acc.cookieCount}) + SessionToken"
                else -> "🍪 Cookie (${acc.cookieCount})"
            }
            val metaText = buildString {
                append(acc.baseUrl)
                if (acc.email.isNotBlank()) append("\n邮箱：${acc.email}")
                append("\n凭证：$credText · 更新：${formatTime(acc.updatedAt)}")
                if (acc.proxy.isNotBlank()) append("\n代理：${acc.proxy}")
                if (linkedLocal != null) append("\n🔗 已缓存本地通道 · 最后打开：${formatTime(linkedLocal.lastOpenedAt)}")
                if (acc.notes.isNotBlank()) append("\n备注：${acc.notes}")
            }
            card.addView(TextView(this).apply {
                text = metaText
                setTextColor(Color.parseColor("#A5BCD9"))
                textSize = 12f
                setLineSpacing(dp(2).toFloat(), 1.0f)
                setPadding(0, dp(6), 0, dp(10))
            })

            val actions = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL }
            actions.addView(makeActionButton("🚀 连接并打开", R.drawable.bg_btn_primary, Color.WHITE) {
                pullRemoteAndOpen(acc)
            })
            if (linkedLocal != null && (linkedLocal.cookies.isNotEmpty() || linkedLocal.sessionToken.isNotBlank())) {
                actions.addView(makeActionButton("☁️ 回传最新", R.drawable.bg_btn_secondary, Color.parseColor("#EAF2FF")) {
                    pushLocalAccountToRemote(linkedLocal)
                }.withLeftMargin(dp(6)))
            }
            actions.addView(makeActionButton("删除远端", R.drawable.bg_btn_danger, Color.parseColor("#FCA5A5")) {
                confirmDeleteRemote(acc)
            }.withLeftMargin(dp(6)))
            card.addView(actions)

            listContainer.addView(card)
        }
    }

    private fun makeActionButton(label: String, bgRes: Int, textColor: Int, onClick: () -> Unit): TextView =
        TextView(this).apply {
            text = label
            setBackgroundResource(bgRes)
            setTextColor(textColor)
            textSize = 12.5f
            setTypeface(null, Typeface.BOLD)
            setPadding(dp(11), dp(7), dp(11), dp(7))
            isClickable = true
            isFocusable = true
            setOnClickListener { onClick() }
        }

    private fun View.withLeftMargin(px: Int): View {
        layoutParams = LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.WRAP_CONTENT,
            LinearLayout.LayoutParams.WRAP_CONTENT,
        ).apply { leftMargin = px }
        return this
    }

    private fun openLocalAccount(account: LocalAccountRecord) {
        if (busy) return
        busy = true
        showNotice("正在准备「${account.name}」的隔离 Cookie 环境…")
        lifecycleScope.launch {
            try {
                val injected = CookieEngine.injectIntoWebView(
                    cookies = account.cookies,
                    sessionToken = account.sessionToken,
                    baseUrl = account.baseUrl,
                    clearExisting = true,
                )
                val updated = account.copy(lastOpenedAt = Instant.now().toString())
                store.upsertAccount(updated)
                val intent = Intent(this@MainActivity, ChatWebViewActivity::class.java).apply {
                    putExtra(ChatWebViewActivity.EXTRA_ACCOUNT_ID, updated.id)
                }
                startActivity(intent)
                showNotice("已打开本地账号「${account.name}」（注入 $injected 条 Cookie）。")
            } catch (e: Exception) {
                showNotice("打开失败：${e.message}", isError = true)
            } finally {
                busy = false
            }
        }
    }

    private fun pullRemoteAndOpen(summary: RemoteAccountSummary) {
        if (busy) return
        busy = true
        showNotice("正在从远端 API 拉取「${summary.name}」最新登录态…")
        lifecycleScope.launch {
            try {
                val pulled = RemoteAccountApi.fetchCredentials(remoteConfig, summary.id)
                val existing = store.findAccountByRemoteId(summary.id)
                val now = Instant.now().toString()
                val target = if (existing != null) {
                    existing.copy(
                        name = if (remoteConfig.syncMetadataOnPull) pulled.summary.name else existing.name,
                        email = pulled.summary.email.ifBlank { existing.email },
                        baseUrl = if (remoteConfig.syncMetadataOnPull) pulled.summary.baseUrl else existing.baseUrl,
                        proxy = if (remoteConfig.syncMetadataOnPull) pulled.summary.proxy else existing.proxy,
                        notes = pulled.summary.notes.ifBlank { existing.notes },
                        remoteAccountId = summary.id,
                        remoteVersion = pulled.summary.version,
                        cookies = pulled.cookies,
                        sessionToken = pulled.sessionToken,
                        updatedAt = now,
                        lastOpenedAt = now,
                    )
                } else {
                    LocalAccountRecord(
                        name = pulled.summary.name,
                        email = pulled.summary.email,
                        baseUrl = pulled.summary.baseUrl,
                        proxy = pulled.summary.proxy,
                        locale = pulled.summary.locale,
                        timezone = pulled.summary.timezone,
                        notes = pulled.summary.notes,
                        accountSource = "remote",
                        remoteAccountId = summary.id,
                        remoteVersion = pulled.summary.version,
                        cookies = pulled.cookies,
                        sessionToken = pulled.sessionToken,
                        createdAt = now,
                        updatedAt = now,
                        lastOpenedAt = now,
                    )
                }
                store.upsertAccount(target)
                val injected = CookieEngine.injectIntoWebView(
                    cookies = pulled.cookies,
                    sessionToken = pulled.sessionToken,
                    baseUrl = target.baseUrl,
                    clearExisting = true,
                )
                val intent = Intent(this@MainActivity, ChatWebViewActivity::class.java).apply {
                    putExtra(ChatWebViewActivity.EXTRA_ACCOUNT_ID, target.id)
                }
                startActivity(intent)
                showNotice("✅ 已拉取写入 $injected 条 Cookie 并打开「${target.name}」！")
            } catch (e: Exception) {
                showNotice("拉取登录失败：${e.message}", isError = true)
            } finally {
                busy = false
            }
        }
    }

    private fun pushLocalAccountToRemote(account: LocalAccountRecord) {
        if (!remoteConfig.configured) {
            showNotice("请先配置远端账号 API 服务器地址与令牌。", isError = true)
            showRemoteConfigDialog()
            return
        }
        if (busy) return
        busy = true
        showNotice("正在加密上传「${account.name}」的 Cookie 至远端服务器…")
        lifecycleScope.launch {
            try {
                val remote = RemoteAccountApi.pushAccount(remoteConfig, account)
                store.upsertAccount(
                    account.copy(
                        remoteAccountId = remote.id,
                        remoteVersion = remote.version,
                        updatedAt = Instant.now().toString(),
                    )
                )
                reloadLocalState()
                remoteAccounts = RemoteAccountApi.listAccounts(remoteConfig)
                remoteStatusSummary = "已连接 · 共 ${remoteAccounts.size} 个远端账号"
                renderTabs()
                renderActiveList()
                showNotice("☁️ 已将「${account.name}」同步到远端服务器（v${remote.version}，${remote.cookieCount} 条 Cookie）！")
            } catch (e: Exception) {
                showNotice("上传远端失败：${e.message}", isError = true)
            } finally {
                busy = false
            }
        }
    }

    private fun confirmDeleteLocal(account: LocalAccountRecord) {
        AlertDialog.Builder(this)
            .setTitle("删除本地账号")
            .setMessage("确定删除本地账号「${account.name}」及其保存在手机上的加密 Cookie 吗？（不会删除远端服务器记录）")
            .setPositiveButton("删除") { _, _ ->
                store.deleteAccount(account.id)
                reloadLocalState()
                renderTabs()
                renderActiveList()
                showNotice("已删除本地账号「${account.name}」。")
            }
            .setNegativeButton("取消", null)
            .show()
    }

    private fun confirmDeleteRemote(summary: RemoteAccountSummary) {
        AlertDialog.Builder(this)
            .setTitle("删除远端账号")
            .setMessage("确定从远端服务器永久删除「${summary.name}」吗？")
            .setPositiveButton("删除") { _, _ ->
                lifecycleScope.launch {
                    try {
                        RemoteAccountApi.deleteAccount(remoteConfig, summary.id)
                        store.findAccountByRemoteId(summary.id)?.let { linked ->
                            if (linked.accountSource == "remote") {
                                store.deleteAccount(linked.id)
                            } else {
                                store.upsertAccount(linked.copy(remoteAccountId = ""))
                            }
                        }
                        reloadLocalState()
                        remoteAccounts = RemoteAccountApi.listAccounts(remoteConfig)
                        remoteStatusSummary = "已连接 · 共 ${remoteAccounts.size} 个远端账号"
                        renderTabs()
                        renderActiveList()
                        showNotice("已从远端服务器删除「${summary.name}」。")
                    } catch (e: Exception) {
                        showNotice("删除远端账号失败：${e.message}", isError = true)
                    }
                }
            }
            .setNegativeButton("取消", null)
            .show()
    }

    private fun buildField(label: String, initial: String = "", hint: String = "", multiLine: Boolean = false, password: Boolean = false): Pair<LinearLayout, EditText> {
        val wrap = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(0, dp(6), 0, dp(6))
        }
        wrap.addView(TextView(this).apply {
            text = label
            setTextColor(Color.parseColor("#C4D6F4"))
            textSize = 12f
            setPadding(0, 0, 0, dp(4))
        })
        val edit = EditText(this).apply {
            setText(initial)
            setHint(hint)
            setBackgroundResource(R.drawable.bg_input)
            setTextColor(Color.parseColor("#EAF2FF"))
            setHintTextColor(Color.parseColor("#6E83A6"))
            textSize = 13f
            setPadding(dp(10), dp(8), dp(10), dp(8))
            inputType = when {
                password -> InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_PASSWORD
                multiLine -> InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_FLAG_MULTI_LINE
                else -> InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_URI
            }
            if (multiLine) {
                minLines = 3
                maxLines = 6
                gravity = Gravity.TOP or Gravity.START
            }
        }
        wrap.addView(edit)
        return wrap to edit
    }

    private fun showRemoteConfigDialog() {
        val form = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(18), dp(12), dp(18), dp(8))
            setBackgroundColor(Color.parseColor("#0F1A2E"))
        }
        val (wUrl, etUrl) = buildField("远端服务器 API 地址", remoteConfig.serverUrl, "https://your-domain/gpt-accounts")
        val (wToken, etToken) = buildField("访问令牌 (API Token)", remoteConfig.apiToken, "填写服务器 API_TOKEN", password = true)
        val (wHeader, etHeader) = buildField("鉴权请求头名称", remoteConfig.authHeaderName, "Authorization")
        val cbAutoPush = CheckBox(this).apply {
            text = "退出聊天窗口时自动回传最新 Cookie 到服务器"
            isChecked = remoteConfig.autoPushOnExit
            setTextColor(Color.parseColor("#EAF2FF"))
            textSize = 12.5f
        }
        val cbSyncMeta = CheckBox(this).apply {
            text = "拉取登录时同步远端名称、站点与代理配置"
            isChecked = remoteConfig.syncMetadataOnPull
            setTextColor(Color.parseColor("#EAF2FF"))
            textSize = 12.5f
        }
        val cbAllowHttp = CheckBox(this).apply {
            text = "允许非本机 HTTP 明文地址（仅内网调试）"
            isChecked = remoteConfig.allowInsecureHttp
            setTextColor(Color.parseColor("#9EB5D8"))
            textSize = 12f
        }
        val tvTestResult = TextView(this).apply {
            setTextColor(Color.parseColor("#86CBFF"))
            textSize = 12f
            setPadding(0, dp(6), 0, dp(4))
        }
        listOf(wUrl, wToken, wHeader, cbAutoPush, cbSyncMeta, cbAllowHttp, tvTestResult).forEach { form.addView(it) }

        val readDraft = {
            RemoteServerConfig(
                serverUrl = etUrl.text.toString().trim().trimEnd('/'),
                apiToken = etToken.text.toString().trim(),
                authHeaderName = etHeader.text.toString().trim().ifBlank { "Authorization" },
                allowInsecureHttp = cbAllowHttp.isChecked,
                autoPushOnExit = cbAutoPush.isChecked,
                syncMetadataOnPull = cbSyncMeta.isChecked,
            )
        }

        val dialog = AlertDialog.Builder(this)
            .setTitle("☁️ 远端账号服务器配置")
            .setView(ScrollView(this).apply { addView(form) })
            .setPositiveButton("💾 保存配置", null)
            .setNeutralButton("🔌 测试连接", null)
            .setNegativeButton("取消", null)
            .create()

        dialog.setOnShowListener {
            dialog.getButton(AlertDialog.BUTTON_NEUTRAL).setOnClickListener {
                val draft = readDraft()
                tvTestResult.text = "正在测试连接…"
                lifecycleScope.launch {
                    try {
                        val res = RemoteAccountApi.testConnection(draft)
                        tvTestResult.setTextColor(Color.parseColor("#4ADE80"))
                        tvTestResult.text = "✅ 连接成功！共 ${res.accountCount} 个账号 · ${res.latencyMs}ms${if (res.encrypted) " · AES-256-GCM" else ""}"
                    } catch (e: Exception) {
                        tvTestResult.setTextColor(Color.parseColor("#F87171"))
                        tvTestResult.text = "❌ ${e.message}"
                    }
                }
            }
            dialog.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener {
                try {
                    val draft = readDraft()
                    if (draft.serverUrl.isNotEmpty()) {
                        RemoteAccountApi.normalizeServerUrl(draft.serverUrl, draft.allowInsecureHttp)
                    }
                    store.saveRemoteConfig(draft)
                    remoteConfig = draft
                    dialog.dismiss()
                    renderTabs()
                    if (draft.configured) {
                        refreshRemoteList(quiet = false)
                    } else {
                        renderActiveList()
                        showNotice("已清空远端服务器配置。")
                    }
                } catch (e: Exception) {
                    tvTestResult.setTextColor(Color.parseColor("#F87171"))
                    tvTestResult.text = "❌ ${e.message}"
                }
            }
        }
        dialog.show()
    }

    private fun showKeepConfigDialog() {
        val form = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(18), dp(12), dp(18), dp(8))
            setBackgroundColor(Color.parseColor("#0F1A2E"))
        }
        fun makeCheck(title: String, checked: Boolean): CheckBox = CheckBox(this).apply {
            text = title
            isChecked = checked
            setTextColor(Color.parseColor("#EAF2FF"))
            textSize = 13f
            setPadding(0, dp(4), 0, dp(4))
        }
        val cbEnabled = makeCheck("启用 KeepChatGPT 移动端增强总开关", keepConfig.enabled)
        val cbKeepAlive = makeCheck("自动保活（定时静默刷新 /api/auth/session）", keepConfig.keepAlive)
        val (wInterval, etInterval) = buildField("保活间隔（秒，10–3600）", keepConfig.keepAliveIntervalSec.toString(), "50")
        etInterval.inputType = InputType.TYPE_CLASS_NUMBER
        val cbAudit = makeCheck("取消内容审计（拦截 moderations）", keepConfig.cancelAudit)
        val cbTrack = makeCheck("拦截第三方遥测与隐私追踪", keepConfig.interceptTracking)
        val cbContinue = makeCheck("言无不尽（长回复自动点击继续生成）", keepConfig.speakCompletely)
        val cbSecurity = makeCheck("敏感数据脱敏（自动替换手机号与 API Key）", keepConfig.dataSecurity)
        val cbPurify = makeCheck("净化聊天页面底部提示", keepConfig.purifyPage)

        listOf(cbEnabled, cbKeepAlive, wInterval, cbAudit, cbTrack, cbContinue, cbSecurity, cbPurify)
            .forEach { form.addView(it) }

        AlertDialog.Builder(this)
            .setTitle("🛡️ KeepChatGPT 增强配置")
            .setView(ScrollView(this).apply { addView(form) })
            .setPositiveButton("保存") { _, _ ->
                val next = KeepChatGptConfig(
                    enabled = cbEnabled.isChecked,
                    keepAlive = cbKeepAlive.isChecked,
                    keepAliveIntervalSec = etInterval.text.toString().toIntOrNull()?.coerceIn(10, 3600) ?: 50,
                    cancelAudit = cbAudit.isChecked,
                    interceptTracking = cbTrack.isChecked,
                    speakCompletely = cbContinue.isChecked,
                    dataSecurity = cbSecurity.isChecked,
                    purifyPage = cbPurify.isChecked,
                )
                store.saveKeepConfig(next)
                keepConfig = next
                showNotice("🛡️ KeepChatGPT 增强配置已保存，下次打开聊天窗口自动生效。")
            }
            .setNegativeButton("取消", null)
            .show()
    }

    private fun showLocalAccountDialog(existing: LocalAccountRecord?) {
        val form = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(18), dp(12), dp(18), dp(8))
            setBackgroundColor(Color.parseColor("#0F1A2E"))
        }
        val (wName, etName) = buildField("账号名称（必填）", existing?.name.orEmpty(), "例如：个人 Plus 账号")
        val (wEmail, etEmail) = buildField("邮箱 / 标签（可选）", existing?.email.orEmpty(), "user@example.com")
        val (wUrl, etUrl) = buildField("站点地址", existing?.baseUrl ?: "https://chatgpt.com/", "https://chatgpt.com/")
        val (wProxy, etProxy) = buildField("代理（可选，支持 http://host:port）", existing?.proxy.orEmpty(), "留空跟随系统网络")
        val (wNotes, etNotes) = buildField("备注（可选）", existing?.notes.orEmpty(), "")
        val (wToken, etToken) = buildField("SessionToken（可选，留空保留原值或打开后手动登录）", "", "粘贴 __Secure-next-auth.session-token", multiLine = true)
        val (wCookies, etCookies) = buildField("Cookie JSON（可选）", "", "Cookie 数组或导出的 gpt-set-cookie-sessions JSON", multiLine = true)
        listOf(wName, wEmail, wUrl, wProxy, wNotes, wToken, wCookies).forEach { form.addView(it) }

        AlertDialog.Builder(this)
            .setTitle(if (existing == null) "💻 新建本地账号" else "编辑本地账号")
            .setView(ScrollView(this).apply { addView(form) })
            .setPositiveButton("保存") { _, _ ->
                try {
                    val name = etName.text.toString().trim()
                    if (name.isEmpty()) throw IllegalArgumentException("请填写账号名称。")
                    val baseUrl = etUrl.text.toString().trim().ifBlank { "https://chatgpt.com/" }
                    val rawCookies = etCookies.text.toString().trim()
                    val rawToken = etToken.text.toString().trim()

                    val parsedCookies = if (rawCookies.isNotEmpty()) {
                        CookieEngine.parseCookiesFromFlexibleJson(rawCookies)
                    } else {
                        existing?.cookies ?: emptyList()
                    }
                    val effectiveRawToken = rawToken.ifEmpty { existing?.sessionToken.orEmpty() }
                    val (mergedCookies, finalToken) = if (rawCookies.isNotEmpty() || rawToken.isNotEmpty()) {
                        CookieEngine.mergeCredentials(parsedCookies, effectiveRawToken, baseUrl)
                    } else {
                        (existing?.cookies ?: emptyList()) to (existing?.sessionToken.orEmpty())
                    }

                    val now = Instant.now().toString()
                    val record = (existing ?: LocalAccountRecord(name = name)).copy(
                        name = name,
                        email = etEmail.text.toString().trim(),
                        baseUrl = baseUrl,
                        proxy = etProxy.text.toString().trim(),
                        notes = etNotes.text.toString().trim(),
                        accountSource = "local",
                        cookies = mergedCookies,
                        sessionToken = finalToken,
                        updatedAt = now,
                    )
                    store.upsertAccount(record)
                    reloadLocalState()
                    renderTabs()
                    renderActiveList()
                    showNotice(if (existing == null) "✅ 已创建本地账号「$name」。" else "✅ 已更新本地账号「$name」。")
                } catch (e: Exception) {
                    showNotice("保存失败：${e.message}", isError = true)
                }
            }
            .setNegativeButton("取消", null)
            .show()
    }

    private fun showCreateRemoteAccountDialog() {
        if (!remoteConfig.configured) {
            showNotice("请先配置远端服务器地址与 API Token。", isError = true)
            showRemoteConfigDialog()
            return
        }
        val form = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(18), dp(12), dp(18), dp(8))
            setBackgroundColor(Color.parseColor("#0F1A2E"))
        }
        val (wName, etName) = buildField("远端账号名称（必填）", "", "例如：团队共享账号 #1")
        val (wEmail, etEmail) = buildField("邮箱 / 标签（可选）", "", "team@example.com")
        val (wUrl, etUrl) = buildField("站点地址", "https://chatgpt.com/", "https://chatgpt.com/")
        val (wProxy, etProxy) = buildField("代理（可选）", "", "留空跟随本机")
        val (wNotes, etNotes) = buildField("备注（可选）", "", "")
        val (wToken, etToken) = buildField("SessionToken（与下方 Cookie 至少填一项）", "", "粘贴 __Secure-next-auth.session-token 值", multiLine = true)
        val (wCookies, etCookies) = buildField("完整 Cookie JSON（可选）", "", "支持 Cookie 数组或 gpt-set-cookie-sessions JSON", multiLine = true)
        listOf(wName, wEmail, wUrl, wProxy, wNotes, wToken, wCookies).forEach { form.addView(it) }

        AlertDialog.Builder(this)
            .setTitle("☁️ 直接录入账号到远端服务器")
            .setView(ScrollView(this).apply { addView(form) })
            .setPositiveButton("☁️ 加密上传") { _, _ ->
                lifecycleScope.launch {
                    try {
                        val name = etName.text.toString().trim()
                        if (name.isEmpty()) throw IllegalArgumentException("请填写账号名称。")
                        val cookiesText = etCookies.text.toString().trim()
                        val cookies = if (cookiesText.isNotEmpty()) CookieEngine.parseCookiesFromFlexibleJson(cookiesText) else emptyList()
                        val created = RemoteAccountApi.createDirectAccount(
                            cfg = remoteConfig,
                            name = name,
                            email = etEmail.text.toString().trim(),
                            baseUrl = etUrl.text.toString().trim(),
                            proxy = etProxy.text.toString().trim(),
                            notes = etNotes.text.toString().trim(),
                            sessionToken = etToken.text.toString().trim(),
                            cookies = cookies,
                        )
                        remoteAccounts = RemoteAccountApi.listAccounts(remoteConfig)
                        remoteStatusSummary = "已连接 · 共 ${remoteAccounts.size} 个远端账号"
                        renderTabs()
                        renderActiveList()
                        showNotice("☁️ 已将远端账号「${created.name}」加密上传至服务器！")
                    } catch (e: Exception) {
                        showNotice("录入失败：${e.message}", isError = true)
                    }
                }
            }
            .setNegativeButton("取消", null)
            .show()
    }

    companion object {
        private const val TAB_LOCAL = "local"
        private const val TAB_REMOTE = "remote"
    }
}
