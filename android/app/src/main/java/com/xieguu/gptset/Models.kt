package com.xieguu.gptset

import org.json.JSONArray
import org.json.JSONObject
import java.time.Instant
import java.util.UUID

data class CookieItem(
    val name: String,
    val value: String,
    val domain: String,
    val hostOnly: Boolean = false,
    val path: String = "/",
    val secure: Boolean = true,
    val httpOnly: Boolean = false,
    val session: Boolean = false,
    val expirationDate: Double? = null,
    val sameSite: String = "lax",
) {
    fun toJson(): JSONObject = JSONObject().apply {
        put("name", name)
        put("value", value)
        put("domain", domain)
        put("hostOnly", hostOnly)
        put("path", path)
        put("secure", secure)
        put("httpOnly", httpOnly)
        put("session", session)
        if (session || expirationDate == null) {
            put("expirationDate", JSONObject.NULL)
        } else {
            put("expirationDate", expirationDate)
        }
        put("sameSite", sameSite)
    }

    companion object {
        fun fromJson(obj: JSONObject): CookieItem? {
            val name = obj.optString("name", "").trim()
            val domain = obj.optString("domain", "").trim()
            if (name.isEmpty() || domain.isEmpty()) return null
            val rawPath = obj.optString("path", "/").ifBlank { "/" }
            val session = obj.optBoolean("session", false) || obj.isNull("expirationDate")
            val exp = if (session) null else obj.optDouble("expirationDate", Double.NaN).takeIf { it.isFinite() && it > 0 }
            val effectiveSession = session || exp == null
            val sameSite = obj.optString("sameSite", "lax").lowercase().let {
                if (it in setOf("unspecified", "no_restriction", "lax", "strict")) it else "lax"
            }
            val secure = obj.optBoolean("secure", true) || sameSite == "no_restriction"
            val hostOnly = obj.optBoolean("hostOnly", !domain.startsWith(".")) && !domain.startsWith(".")
            return CookieItem(
                name = name,
                value = obj.optString("value", ""),
                domain = domain,
                hostOnly = hostOnly,
                path = if (rawPath.startsWith("/")) rawPath else "/$rawPath",
                secure = secure,
                httpOnly = obj.optBoolean("httpOnly", false),
                session = effectiveSession,
                expirationDate = exp,
                sameSite = sameSite,
            )
        }
    }
}

data class LocalAccountRecord(
    val id: String = UUID.randomUUID().toString(),
    val name: String,
    val email: String = "",
    val baseUrl: String = "https://chatgpt.com/",
    val proxy: String = "",
    val locale: String = "zh-CN",
    val timezone: String = "Asia/Shanghai",
    val notes: String = "",
    val accountSource: String = "local",
    val remoteAccountId: String = "",
    val remoteVersion: Int = 1,
    val cookies: List<CookieItem> = emptyList(),
    val sessionToken: String = "",
    val createdAt: String = Instant.now().toString(),
    val updatedAt: String = Instant.now().toString(),
    val lastOpenedAt: String = "",
) {
    fun toJson(): JSONObject = JSONObject().apply {
        put("id", id)
        put("name", name)
        put("email", email)
        put("baseUrl", baseUrl)
        put("proxy", proxy)
        put("locale", locale)
        put("timezone", timezone)
        put("notes", notes)
        put("accountSource", accountSource)
        put("remoteAccountId", remoteAccountId)
        put("remoteVersion", remoteVersion)
        put("sessionToken", sessionToken)
        put("createdAt", createdAt)
        put("updatedAt", updatedAt)
        put("lastOpenedAt", lastOpenedAt)
        put("cookies", JSONArray().apply { cookies.forEach { put(it.toJson()) } })
    }

    companion object {
        fun fromJson(obj: JSONObject): LocalAccountRecord {
            val arr = obj.optJSONArray("cookies")
            val list = mutableListOf<CookieItem>()
            if (arr != null) {
                for (i in 0 until arr.length()) {
                    arr.optJSONObject(i)?.let { CookieItem.fromJson(it) }?.let { list.add(it) }
                }
            }
            return LocalAccountRecord(
                id = obj.optString("id", "").ifBlank { UUID.randomUUID().toString() },
                name = obj.optString("name", "未命名账号").ifBlank { "未命名账号" },
                email = obj.optString("email", ""),
                baseUrl = obj.optString("baseUrl", "https://chatgpt.com/").ifBlank { "https://chatgpt.com/" },
                proxy = obj.optString("proxy", ""),
                locale = obj.optString("locale", "zh-CN").ifBlank { "zh-CN" },
                timezone = obj.optString("timezone", "Asia/Shanghai").ifBlank { "Asia/Shanghai" },
                notes = obj.optString("notes", ""),
                accountSource = if (obj.optString("accountSource") == "remote") "remote" else "local",
                remoteAccountId = obj.optString("remoteAccountId", ""),
                remoteVersion = obj.optInt("remoteVersion", 1),
                cookies = list,
                sessionToken = obj.optString("sessionToken", ""),
                createdAt = obj.optString("createdAt", Instant.now().toString()),
                updatedAt = obj.optString("updatedAt", Instant.now().toString()),
                lastOpenedAt = obj.optString("lastOpenedAt", ""),
            )
        }
    }
}

data class RemoteAccountSummary(
    val id: String,
    val name: String,
    val email: String,
    val notes: String,
    val baseUrl: String,
    val proxy: String,
    val locale: String,
    val timezone: String,
    val credentialType: String,
    val cookieCount: Int,
    val hasSessionToken: Boolean,
    val version: Int,
    val updatedAt: String,
) {
    companion object {
        fun fromJson(obj: JSONObject): RemoteAccountSummary = RemoteAccountSummary(
            id = obj.optString("id", ""),
            name = obj.optString("name", "远端账号"),
            email = obj.optString("email", ""),
            notes = obj.optString("notes", ""),
            baseUrl = obj.optString("baseUrl", "https://chatgpt.com/").ifBlank { "https://chatgpt.com/" },
            proxy = obj.optString("proxy", ""),
            locale = obj.optString("locale", "zh-CN"),
            timezone = obj.optString("timezone", "Asia/Shanghai"),
            credentialType = obj.optString("credentialType", "cookie-bundle"),
            cookieCount = obj.optInt("cookieCount", 0),
            hasSessionToken = obj.optBoolean("hasSessionToken", false),
            version = obj.optInt("version", 1),
            updatedAt = obj.optString("updatedAt", ""),
        )
    }
}

data class PulledCredentials(
    val summary: RemoteAccountSummary,
    val cookies: List<CookieItem>,
    val sessionToken: String,
)

data class RemoteServerConfig(
    val serverUrl: String = "",
    val apiToken: String = "",
    val authHeaderName: String = "Authorization",
    val allowInsecureHttp: Boolean = false,
    val autoPushOnExit: Boolean = true,
    val syncMetadataOnPull: Boolean = true,
) {
    val configured: Boolean get() = serverUrl.isNotBlank()

    fun toJson(): JSONObject = JSONObject().apply {
        put("serverUrl", serverUrl)
        put("apiToken", apiToken)
        put("authHeaderName", authHeaderName)
        put("allowInsecureHttp", allowInsecureHttp)
        put("autoPushOnExit", autoPushOnExit)
        put("syncMetadataOnPull", syncMetadataOnPull)
    }

    companion object {
        fun fromJson(obj: JSONObject): RemoteServerConfig = RemoteServerConfig(
            serverUrl = obj.optString("serverUrl", "").trim().trimEnd('/'),
            apiToken = obj.optString("apiToken", "").trim(),
            authHeaderName = obj.optString("authHeaderName", "Authorization").trim().ifBlank { "Authorization" },
            allowInsecureHttp = obj.optBoolean("allowInsecureHttp", false),
            autoPushOnExit = obj.optBoolean("autoPushOnExit", true),
            syncMetadataOnPull = obj.optBoolean("syncMetadataOnPull", true),
        )
    }
}

data class KeepChatGptConfig(
    val enabled: Boolean = true,
    val keepAlive: Boolean = true,
    val keepAliveIntervalSec: Int = 50,
    val cancelAudit: Boolean = true,
    val interceptTracking: Boolean = true,
    val speakCompletely: Boolean = true,
    val dataSecurity: Boolean = false,
    val purifyPage: Boolean = false,
) {
    fun toJson(): JSONObject = JSONObject().apply {
        put("enabled", enabled)
        put("keepAlive", keepAlive)
        put("keepAliveIntervalSec", keepAliveIntervalSec.coerceIn(10, 3600))
        put("cancelAudit", cancelAudit)
        put("interceptTracking", interceptTracking)
        put("speakCompletely", speakCompletely)
        put("dataSecurity", dataSecurity)
        put("purifyPage", purifyPage)
    }

    companion object {
        fun fromJson(obj: JSONObject): KeepChatGptConfig = KeepChatGptConfig(
            enabled = obj.optBoolean("enabled", true),
            keepAlive = obj.optBoolean("keepAlive", true),
            keepAliveIntervalSec = obj.optInt("keepAliveIntervalSec", 50).coerceIn(10, 3600),
            cancelAudit = obj.optBoolean("cancelAudit", true),
            interceptTracking = obj.optBoolean("interceptTracking", true),
            speakCompletely = obj.optBoolean("speakCompletely", true),
            dataSecurity = obj.optBoolean("dataSecurity", false),
            purifyPage = obj.optBoolean("purifyPage", false),
        )
    }
}
