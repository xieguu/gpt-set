package com.xieguu.gptset

import android.net.Uri
import android.webkit.CookieManager
import android.webkit.WebStorage
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject
import kotlin.coroutines.resume

object CookieEngine {
    const val SESSION_TOKEN_COOKIE_NAME = "__Secure-next-auth.session-token"
    private const val CHUNK_SIZE = 3800
    private const val TTL_SECONDS = 30L * 24L * 60L * 60L

    fun cleanRawSessionToken(raw: String): String {
        var token = raw.trim()
        if (token.isEmpty()) return ""
        val prefixRegex = Regex("^__Secure-next-auth\\.session-token(?:\\.\\d+)?=(.+)$", RegexOption.IGNORE_CASE)
        prefixRegex.matchEntire(token)?.let { token = it.groupValues[1].trim() }
        if (token.contains(";")) token = token.substringBefore(";").trim()
        return token
    }

    fun extractSessionToken(cookies: List<CookieItem>): String {
        cookies.firstOrNull { it.name == SESSION_TOKEN_COOKIE_NAME && it.value.isNotBlank() }?.let {
            return it.value.trim()
        }
        val chunkRegex = Regex("^__Secure-next-auth\\.session-token\\.(\\d+)$")
        val chunks = cookies.mapNotNull { cookie ->
            val m = chunkRegex.matchEntire(cookie.name) ?: return@mapNotNull null
            val idx = m.groupValues[1].toIntOrNull() ?: return@mapNotNull null
            idx to cookie.value
        }.sortedBy { it.first }
        if (chunks.isNotEmpty()) {
            return chunks.joinToString("") { it.second }.trim()
        }
        return ""
    }

    fun buildSessionTokenCookies(rawToken: String, baseUrl: String = "https://chatgpt.com/"): List<CookieItem> {
        val token = cleanRawSessionToken(rawToken)
        if (token.isEmpty()) return emptyList()
        val host = Uri.parse(baseUrl.ifBlank { "https://chatgpt.com/" }).host?.lowercase().orEmpty().ifBlank { "chatgpt.com" }
        val exp = (System.currentTimeMillis() / 1000L + TTL_SECONDS).toDouble()

        if (token.length <= CHUNK_SIZE) {
            return listOf(
                CookieItem(
                    name = SESSION_TOKEN_COOKIE_NAME,
                    value = token,
                    domain = host,
                    hostOnly = true,
                    path = "/",
                    secure = true,
                    httpOnly = true,
                    session = false,
                    expirationDate = exp,
                    sameSite = "lax",
                )
            )
        }

        val out = mutableListOf<CookieItem>()
        var offset = 0
        var index = 0
        while (offset < token.length) {
            val end = minOf(offset + CHUNK_SIZE, token.length)
            out.add(
                CookieItem(
                    name = "$SESSION_TOKEN_COOKIE_NAME.$index",
                    value = token.substring(offset, end),
                    domain = host,
                    hostOnly = true,
                    path = "/",
                    secure = true,
                    httpOnly = true,
                    session = false,
                    expirationDate = exp,
                    sameSite = "lax",
                )
            )
            offset = end
            index += 1
        }
        return out
    }

    fun hasSessionTokenCookie(cookies: List<CookieItem>): Boolean =
        cookies.any {
            it.name == SESSION_TOKEN_COOKIE_NAME ||
                Regex("^__Secure-next-auth\\.session-token\\.\\d+$").matches(it.name)
        }

    fun mergeCredentials(rawCookies: List<CookieItem>, rawToken: String, baseUrl: String): Pair<List<CookieItem>, String> {
        val token = cleanRawSessionToken(rawToken)
        val merged = rawCookies.toMutableList()
        if (token.isNotEmpty() && !hasSessionTokenCookie(merged)) {
            merged.addAll(buildSessionTokenCookies(token, baseUrl))
        }
        val effectiveToken = token.ifEmpty { extractSessionToken(merged) }
        return merged to effectiveToken
    }

    fun parseCookiesFromFlexibleJson(rawText: String): List<CookieItem> {
        val trimmed = rawText.trim().removePrefix("\uFEFF")
        if (trimmed.isEmpty()) return emptyList()
        return if (trimmed.startsWith("[")) {
            parseCookieArray(JSONArray(trimmed))
        } else {
            val obj = JSONObject(trimmed)
            when {
                obj.optString("format") == "gpt-set-cookie-sessions" -> {
                    val envs = obj.optJSONArray("environments")
                    val first = envs?.optJSONObject(0)
                    parseCookieArray(first?.optJSONArray("cookies"))
                }
                obj.has("cookies") -> parseCookieArray(obj.optJSONArray("cookies"))
                else -> throw IllegalArgumentException("Cookie JSON 必须是数组或导出的 gpt-set-cookie-sessions JSON。")
            }
        }
    }

    fun parseCookieArray(array: JSONArray?): List<CookieItem> {
        if (array == null) return emptyList()
        val list = mutableListOf<CookieItem>()
        for (i in 0 until array.length()) {
            array.optJSONObject(i)?.let { CookieItem.fromJson(it) }?.let { list.add(it) }
        }
        return list
    }

    fun cookieToTargetUrl(cookie: CookieItem): String {
        val scheme = if (cookie.secure) "https" else "http"
        val host = cookie.domain.trimStart('.')
        return "$scheme://$host${cookie.path}"
    }

    fun cookieToSetHeader(cookie: CookieItem): String {
        val sb = StringBuilder()
        sb.append(cookie.name).append("=").append(cookie.value)
        sb.append("; Path=").append(cookie.path.ifBlank { "/" })
        if (!cookie.hostOnly && cookie.domain.isNotBlank()) {
            sb.append("; Domain=").append(cookie.domain)
        }
        if (cookie.secure) sb.append("; Secure")
        if (cookie.httpOnly) sb.append("; HttpOnly")
        when (cookie.sameSite.lowercase()) {
            "strict" -> sb.append("; SameSite=Strict")
            "lax" -> sb.append("; SameSite=Lax")
            "no_restriction" -> sb.append("; SameSite=None")
        }
        if (!cookie.session && cookie.expirationDate != null) {
            val nowSec = System.currentTimeMillis() / 1000L
            val maxAge = (cookie.expirationDate.toLong() - nowSec).coerceAtLeast(60L)
            sb.append("; Max-Age=").append(maxAge)
        }
        return sb.toString()
    }

    suspend fun clearWebViewSession() = withContext(Dispatchers.Main) {
        val cm = CookieManager.getInstance()
        suspendCancellableCoroutine<Unit> { cont ->
            cm.removeAllCookies {
                cm.flush()
                runCatching { WebStorage.getInstance().deleteAllData() }
                if (cont.isActive) cont.resume(Unit)
            }
        }
    }

    suspend fun injectIntoWebView(
        cookies: List<CookieItem>,
        sessionToken: String,
        baseUrl: String,
        clearExisting: Boolean = true,
    ): Int = withContext(Dispatchers.Main) {
        val (effectiveCookies, _) = mergeCredentials(cookies, sessionToken, baseUrl)
        val cm = CookieManager.getInstance()
        cm.setAcceptCookie(true)
        if (clearExisting) {
            clearWebViewSession()
        }
        var count = 0
        for (cookie in effectiveCookies) {
            val url = cookieToTargetUrl(cookie)
            val header = cookieToSetHeader(cookie)
            suspendCancellableCoroutine<Unit> { cont ->
                cm.setCookie(url, header) {
                    if (cont.isActive) cont.resume(Unit)
                }
            }
            count += 1
        }
        cm.flush()
        count
    }

    suspend fun snapshotFromWebView(
        baseUrl: String,
        existingCookies: List<CookieItem> = emptyList(),
    ): Pair<List<CookieItem>, String> = withContext(Dispatchers.Main) {
        val cm = CookieManager.getInstance()
        cm.flush()

        val priorByName = existingCookies.associateBy { it.name }
        val normalizedBase = baseUrl.ifBlank { "https://chatgpt.com/" }
        val baseHost = Uri.parse(normalizedBase).host?.lowercase().orEmpty().ifBlank { "chatgpt.com" }

        val urlsToInspect = linkedSetOf(
            normalizedBase,
            "https://$baseHost/",
            "https://chatgpt.com/",
        )
        val captured = linkedMapOf<String, CookieItem>()
        val defaultExp = (System.currentTimeMillis() / 1000L + TTL_SECONDS).toDouble()

        for (probeUrl in urlsToInspect) {
            val rawHeader = cm.getCookie(probeUrl).orEmpty()
            if (rawHeader.isBlank()) continue
            val host = Uri.parse(probeUrl).host?.lowercase().orEmpty().ifBlank { baseHost }
            for (part in rawHeader.split(";")) {
                val trimmed = part.trim()
                val eq = trimmed.indexOf('=')
                if (eq <= 0) continue
                val name = trimmed.substring(0, eq).trim()
                val value = trimmed.substring(eq + 1).trim()
                if (name.isEmpty()) continue

                val prior = priorByName[name]
                val isSecurePrefix = name.startsWith("__Secure-") || name.startsWith("__Host-")
                val isAuthCookie = isSecurePrefix || name.contains("session", ignoreCase = true) || name == "cf_clearance"
                captured[name] = CookieItem(
                    name = name,
                    value = value,
                    domain = prior?.domain ?: host,
                    hostOnly = prior?.hostOnly ?: true,
                    path = prior?.path ?: "/",
                    secure = prior?.secure ?: (probeUrl.startsWith("https://") || isSecurePrefix),
                    httpOnly = prior?.httpOnly ?: isAuthCookie,
                    session = prior?.session ?: false,
                    expirationDate = prior?.expirationDate ?: defaultExp,
                    sameSite = prior?.sameSite ?: "lax",
                )
            }
        }

        // Preserve any non-conflicting secondary domain cookies (e.g., auth.openai.com) from existing snapshot
        for (old in existingCookies) {
            if (!captured.containsKey(old.name) && old.domain.contains("openai.com", ignoreCase = true)) {
                captured[old.name] = old
            }
        }

        val list = captured.values.toList()
        val token = extractSessionToken(list)
        list to token
    }
}
