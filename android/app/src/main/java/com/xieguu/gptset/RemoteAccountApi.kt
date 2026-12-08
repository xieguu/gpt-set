package com.xieguu.gptset

import android.net.Uri
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONArray
import org.json.JSONObject
import java.io.IOException
import java.util.concurrent.TimeUnit

data class ConnectionTestResult(
    val ok: Boolean,
    val latencyMs: Long,
    val accountCount: Int,
    val encrypted: Boolean,
    val service: String,
)

object RemoteAccountApi {
    private val JSON_MEDIA = "application/json; charset=utf-8".toMediaType()
    private val client: OkHttpClient = OkHttpClient.Builder()
        .connectTimeout(12, TimeUnit.SECONDS)
        .readTimeout(25, TimeUnit.SECONDS)
        .writeTimeout(25, TimeUnit.SECONDS)
        .build()

    fun isLoopbackHost(host: String?): Boolean {
        val clean = host.orEmpty().trim().lowercase().trim('[', ']')
        return clean == "localhost" || clean == "127.0.0.1" || clean == "::1" || clean == "10.0.2.2"
    }

    fun normalizeServerUrl(rawUrl: String, allowInsecureHttp: Boolean): String {
        val trimmed = rawUrl.trim()
        if (trimmed.isEmpty()) return ""
        val uri = Uri.parse(trimmed)
        val scheme = uri.scheme?.lowercase().orEmpty()
        if (scheme != "https" && scheme != "http") {
            throw IllegalArgumentException("远端服务器地址必须以 https:// 或 http:// 开头。")
        }
        val host = uri.host.orEmpty()
        if (host.isBlank()) throw IllegalArgumentException("远端服务器地址缺少主机名。")
        if (scheme == "http" && !allowInsecureHttp && !isLoopbackHost(host)) {
            throw IllegalArgumentException("非本机地址请使用 HTTPS，或在配置中勾选「允许非本机 HTTP」。")
        }
        return trimmed.trimEnd('/')
    }

    private fun buildRequest(
        cfg: RemoteServerConfig,
        endpointPath: String,
        method: String = "GET",
        bodyJson: JSONObject? = null,
    ): Request {
        val base = normalizeServerUrl(cfg.serverUrl, cfg.allowInsecureHttp)
        if (base.isEmpty()) throw IllegalStateException("尚未配置远端账号 API 服务器地址。")
        val fullUrl = "$base${if (endpointPath.startsWith("/")) endpointPath else "/$endpointPath"}"
        val builder = Request.Builder()
            .url(fullUrl)
            .header("Accept", "application/json")

        if (cfg.apiToken.isNotBlank()) {
            val headerName = cfg.authHeaderName.ifBlank { "Authorization" }
            if (headerName.equals("Authorization", ignoreCase = true)) {
                val value = if (cfg.apiToken.startsWith("Bearer ", ignoreCase = true)) cfg.apiToken else "Bearer ${cfg.apiToken}"
                builder.header("Authorization", value)
            } else {
                builder.header(headerName, cfg.apiToken)
            }
        }

        val reqBody = bodyJson?.toString()?.toRequestBody(JSON_MEDIA)
        when (method.uppercase()) {
            "GET" -> builder.get()
            "DELETE" -> builder.delete(reqBody)
            "POST" -> builder.post(reqBody ?: "{}".toRequestBody(JSON_MEDIA))
            "PUT" -> builder.put(reqBody ?: "{}".toRequestBody(JSON_MEDIA))
            else -> builder.method(method.uppercase(), reqBody)
        }
        return builder.build()
    }

    private suspend fun executeJson(
        cfg: RemoteServerConfig,
        endpointPath: String,
        method: String = "GET",
        bodyJson: JSONObject? = null,
    ): Pair<Int, JSONObject> = withContext(Dispatchers.IO) {
        val req = buildRequest(cfg, endpointPath, method, bodyJson)
        try {
            client.newCall(req).execute().use { res ->
                val text = res.body?.string().orEmpty().removePrefix("\uFEFF").trim()
                val json = if (text.startsWith("{")) {
                    JSONObject(text)
                } else if (text.startsWith("[")) {
                    JSONObject().put("accounts", JSONArray(text))
                } else {
                    JSONObject().put("rawText", text)
                }
                if (!res.isSuccessful) {
                    val reason = json.optString("error").ifBlank { json.optString("message", "HTTP ${res.code}") }
                    throw ApiHttpException(res.code, "远端接口请求失败（${res.code}）：$reason")
                }
                res.code to json
            }
        } catch (e: ApiHttpException) {
            throw e
        } catch (e: IOException) {
            throw IOException("无法连接远端服务器 ${cfg.serverUrl}（${e.message ?: e.javaClass.simpleName}）", e)
        }
    }

    suspend fun testConnection(cfg: RemoteServerConfig): ConnectionTestResult {
        val started = System.currentTimeMillis()
        val (_, health) = executeJson(cfg, "/health", "GET")
        if (health.has("authenticated") && !health.optBoolean("authenticated", false)) {
            throw IllegalStateException("已连通服务器，但 API Token 鉴权未通过，请检查访问令牌。")
        }
        val (_, listJson) = executeJson(cfg, "/api/accounts", "GET")
        val accounts = listJson.optJSONArray("accounts")
        return ConnectionTestResult(
            ok = true,
            latencyMs = System.currentTimeMillis() - started,
            accountCount = accounts?.length() ?: 0,
            encrypted = health.optBoolean("encrypted", false),
            service = health.optString("service", "remote-account-api"),
        )
    }

    suspend fun listAccounts(cfg: RemoteServerConfig): List<RemoteAccountSummary> {
        val (_, json) = executeJson(cfg, "/api/accounts", "GET")
        val arr = json.optJSONArray("accounts") ?: return emptyList()
        return buildList {
            for (i in 0 until arr.length()) {
                arr.optJSONObject(i)?.let { add(RemoteAccountSummary.fromJson(it)) }
            }
        }
    }

    suspend fun fetchCredentials(cfg: RemoteServerConfig, remoteAccountId: String): PulledCredentials {
        val encodedId = Uri.encode(remoteAccountId)
        val (_, json) = executeJson(cfg, "/api/accounts/$encodedId/credentials", "GET")

        // Support direct gpt-set-cookie-sessions format as well as standard server response
        if (json.optString("format") == "gpt-set-cookie-sessions") {
            val first = json.optJSONArray("environments")?.optJSONObject(0)
                ?: throw IllegalStateException("远端登录态包中不包含任何环境。")
            val cookies = CookieEngine.parseCookieArray(first.optJSONArray("cookies"))
            val token = CookieEngine.extractSessionToken(cookies)
            val summary = RemoteAccountSummary(
                id = remoteAccountId,
                name = first.optString("name", "远端账号"),
                email = "",
                notes = "",
                baseUrl = first.optString("baseUrl", "https://chatgpt.com/"),
                proxy = first.optString("proxy", ""),
                locale = first.optString("locale", "zh-CN"),
                timezone = first.optString("timezone", "Asia/Shanghai"),
                credentialType = "cookie-bundle",
                cookieCount = cookies.size,
                hasSessionToken = token.isNotEmpty(),
                version = 1,
                updatedAt = json.optString("exportedAt", ""),
            )
            return PulledCredentials(summary, cookies, token)
        }

        val accObj = json.optJSONObject("account") ?: json
        val credObj = json.optJSONObject("credentials") ?: json
        val summary = RemoteAccountSummary.fromJson(accObj).let {
            if (it.id.isBlank()) it.copy(id = remoteAccountId) else it
        }
        val rawCookies = CookieEngine.parseCookieArray(credObj.optJSONArray("cookies"))
        val rawToken = credObj.optString("sessionToken")
            .ifBlank { credObj.optString("session_token") }
            .ifBlank { credObj.optString("token") }
        val (mergedCookies, finalToken) = CookieEngine.mergeCredentials(rawCookies, rawToken, summary.baseUrl)
        if (mergedCookies.isEmpty()) {
            throw IllegalStateException("远端账号未返回有效的 Cookie 或 SessionToken。")
        }
        return PulledCredentials(summary, mergedCookies, finalToken)
    }

    suspend fun pushAccount(cfg: RemoteServerConfig, account: LocalAccountRecord): RemoteAccountSummary {
        val (mergedCookies, finalToken) = CookieEngine.mergeCredentials(
            account.cookies,
            account.sessionToken,
            account.baseUrl,
        )
        if (mergedCookies.isEmpty() && finalToken.isEmpty()) {
            throw IllegalStateException("账号「${account.name}」当前没有任何登录 Cookie，请先打开窗口完成登录后再上传。")
        }
        val body = JSONObject().apply {
            put("name", account.name)
            put("email", account.email)
            put("notes", account.notes)
            put("provider", "chatgpt")
            put("baseUrl", account.baseUrl.ifBlank { "https://chatgpt.com/" })
            if (account.proxy.isNotBlank() || account.remoteAccountId.isBlank()) {
                put("proxy", account.proxy)
            }
            put("source", "android-sync")
            put("locale", account.locale.ifBlank { "zh-CN" })
            put("timezone", account.timezone.ifBlank { "Asia/Shanghai" })
            put("cookies", JSONArray().apply { mergedCookies.forEach { put(it.toJson()) } })
            if (finalToken.isNotEmpty()) put("sessionToken", finalToken)
        }

        val responseJson = if (account.remoteAccountId.isNotBlank()) {
            try {
                executeJson(cfg, "/api/accounts/${Uri.encode(account.remoteAccountId)}", "PUT", body).second
            } catch (e: ApiHttpException) {
                if (e.statusCode == 404) {
                    executeJson(cfg, "/api/accounts", "POST", body).second
                } else {
                    throw e
                }
            }
        } else {
            executeJson(cfg, "/api/accounts", "POST", body).second
        }
        return RemoteAccountSummary.fromJson(responseJson.optJSONObject("account") ?: responseJson)
    }

    suspend fun createDirectAccount(
        cfg: RemoteServerConfig,
        name: String,
        email: String,
        baseUrl: String,
        proxy: String,
        notes: String,
        sessionToken: String,
        cookies: List<CookieItem>,
    ): RemoteAccountSummary {
        val cleanToken = CookieEngine.cleanRawSessionToken(sessionToken)
        if (cookies.isEmpty() && cleanToken.isEmpty()) {
            throw IllegalArgumentException("请至少填写 SessionToken 或完整 Cookie JSON。")
        }
        val body = JSONObject().apply {
            put("name", name.trim())
            put("email", email.trim())
            put("notes", notes.trim())
            put("provider", "chatgpt")
            put("baseUrl", baseUrl.trim().ifBlank { "https://chatgpt.com/" })
            put("proxy", proxy.trim())
            put("cookies", JSONArray().apply { cookies.forEach { put(it.toJson()) } })
            if (cleanToken.isNotEmpty()) put("sessionToken", cleanToken)
        }
        val (_, json) = executeJson(cfg, "/api/accounts", "POST", body)
        return RemoteAccountSummary.fromJson(json.optJSONObject("account") ?: json)
    }

    suspend fun deleteAccount(cfg: RemoteServerConfig, remoteAccountId: String) {
        executeJson(cfg, "/api/accounts/${Uri.encode(remoteAccountId)}", "DELETE")
    }
}

class ApiHttpException(val statusCode: Int, message: String) : IOException(message)
