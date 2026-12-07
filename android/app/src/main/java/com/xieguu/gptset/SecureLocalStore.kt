package com.xieguu.gptset

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.security.KeyStore
import java.util.UUID
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

class SecureLocalStore(context: Context) {
    private val appDir: File = File(context.filesDir, "gpt-set-vault").apply { mkdirs() }
    private val remoteConfigFile = File(appDir, "remote_config.enc")
    private val localAccountsFile = File(appDir, "local_accounts.enc")
    private val keepConfigFile = File(appDir, "keep_config.enc")

    private fun getOrCreateKey(): SecretKey {
        val keyStore = KeyStore.getInstance(ANDROID_KEYSTORE).apply { load(null) }
        val existing = keyStore.getKey(KEY_ALIAS, null) as? SecretKey
        if (existing != null) return existing

        val generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, ANDROID_KEYSTORE)
        val spec = KeyGenParameterSpec.Builder(
            KEY_ALIAS,
            KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT,
        )
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
            .setKeySize(256)
            .build()
        generator.init(spec)
        return generator.generateKey()
    }

    private fun encrypt(plaintext: String): String {
        val cipher = Cipher.getInstance(TRANSFORMATION)
        cipher.init(Cipher.ENCRYPT_MODE, getOrCreateKey())
        val iv = cipher.iv
        val ciphertext = cipher.doFinal(plaintext.toByteArray(Charsets.UTF_8))
        return JSONObject().apply {
            put("v", 1)
            put("iv", Base64.encodeToString(iv, Base64.NO_WRAP))
            put("data", Base64.encodeToString(ciphertext, Base64.NO_WRAP))
        }.toString()
    }

    private fun decrypt(raw: String): String {
        val envelope = JSONObject(raw)
        val iv = Base64.decode(envelope.getString("iv"), Base64.NO_WRAP)
        val ciphertext = Base64.decode(envelope.getString("data"), Base64.NO_WRAP)
        val cipher = Cipher.getInstance(TRANSFORMATION)
        cipher.init(Cipher.DECRYPT_MODE, getOrCreateKey(), GCMParameterSpec(128, iv))
        return String(cipher.doFinal(ciphertext), Charsets.UTF_8)
    }

    private fun atomicWriteEncrypted(file: File, plaintext: String) {
        synchronized(LOCK) {
            appDir.mkdirs()
            val encoded = encrypt(plaintext)
            val tmp = File(appDir, "${file.name}.${UUID.randomUUID()}.tmp")
            tmp.writeText(encoded, Charsets.UTF_8)
            val bak = File(appDir, "${file.name}.bak")
            if (file.exists()) {
                runCatching { file.copyTo(bak, overwrite = true) }
            }
            if (!tmp.renameTo(file)) {
                file.delete()
                if (!tmp.renameTo(file)) {
                    file.writeText(encoded, Charsets.UTF_8)
                    tmp.delete()
                }
            }
        }
    }

    private fun readEncrypted(file: File): String? {
        synchronized(LOCK) {
            val candidates = listOf(file, File(appDir, "${file.name}.bak"))
            for (candidate in candidates) {
                if (!candidate.exists()) continue
                val decoded = runCatching { decrypt(candidate.readText(Charsets.UTF_8)) }.getOrNull()
                if (decoded != null) return decoded
            }
            return null
        }
    }

    fun loadRemoteConfig(): RemoteServerConfig {
        val raw = readEncrypted(remoteConfigFile) ?: return RemoteServerConfig()
        return runCatching { RemoteServerConfig.fromJson(JSONObject(raw)) }.getOrDefault(RemoteServerConfig())
    }

    fun saveRemoteConfig(config: RemoteServerConfig) {
        atomicWriteEncrypted(remoteConfigFile, config.toJson().toString())
    }

    fun loadKeepConfig(): KeepChatGptConfig {
        val raw = readEncrypted(keepConfigFile) ?: return KeepChatGptConfig()
        return runCatching { KeepChatGptConfig.fromJson(JSONObject(raw)) }.getOrDefault(KeepChatGptConfig())
    }

    fun saveKeepConfig(config: KeepChatGptConfig) {
        atomicWriteEncrypted(keepConfigFile, config.toJson().toString())
    }

    fun loadAccounts(): List<LocalAccountRecord> {
        val raw = readEncrypted(localAccountsFile) ?: return emptyList()
        return runCatching {
            val arr = JSONArray(raw)
            buildList {
                for (i in 0 until arr.length()) {
                    arr.optJSONObject(i)?.let { add(LocalAccountRecord.fromJson(it)) }
                }
            }
        }.getOrDefault(emptyList())
    }

    fun saveAccounts(accounts: List<LocalAccountRecord>) {
        val arr = JSONArray().apply { accounts.forEach { put(it.toJson()) } }
        atomicWriteEncrypted(localAccountsFile, arr.toString())
    }

    fun findAccountById(id: String): LocalAccountRecord? = loadAccounts().firstOrNull { it.id == id }

    fun findAccountByRemoteId(remoteId: String): LocalAccountRecord? =
        loadAccounts().firstOrNull { it.remoteAccountId.isNotBlank() && it.remoteAccountId == remoteId }

    fun upsertAccount(account: LocalAccountRecord): LocalAccountRecord {
        val current = loadAccounts().toMutableList()
        val idx = current.indexOfFirst { it.id == account.id }
        if (idx >= 0) current[idx] = account else current.add(0, account)
        saveAccounts(current)
        return account
    }

    fun deleteAccount(id: String) {
        val next = loadAccounts().filterNot { it.id == id }
        saveAccounts(next)
    }

    companion object {
        private const val ANDROID_KEYSTORE = "AndroidKeyStore"
        private const val KEY_ALIAS = "gpt_set_vault_aes256_gcm_v1"
        private const val TRANSFORMATION = "AES/GCM/NoPadding"
        private val LOCK = Any()
    }
}
