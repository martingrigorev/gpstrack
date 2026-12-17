package com.lightweight.gpstracker.local

import android.content.Context
import android.content.SharedPreferences
import androidx.security.crypto.EncryptedSharedPreferences
import androidx.security.crypto.MasterKey
import java.io.File
import java.util.Locale

class SecureConfigStore(context: Context) {
    private val appContext = context.applicationContext

    private val prefs: SharedPreferences = createSafePrefs(appContext)

    private fun createSafePrefs(ctx: Context): SharedPreferences {
        return try {
            createEncryptedPrefs(ctx)
        } catch (_: Exception) {
            // Recover gracefully if Android Keystore keyset became invalid across OS/restore
            runCatching {
                val prefsFile = File(ctx.filesDir.parentFile, "shared_prefs/tracker_secure_prefs.xml")
                if (prefsFile.exists()) prefsFile.delete()
                ctx.deleteSharedPreferences("tracker_secure_prefs")
            }
            try {
                createEncryptedPrefs(ctx)
            } catch (_: Exception) {
                ctx.getSharedPreferences("tracker_fallback_prefs", Context.MODE_PRIVATE)
            }
        }
    }

    private fun createEncryptedPrefs(ctx: Context): SharedPreferences {
        val masterKey = MasterKey.Builder(ctx)
            .setKeyScheme(MasterKey.KeyScheme.AES256_GCM)
            .build()
        return EncryptedSharedPreferences.create(
            ctx,
            "tracker_secure_prefs",
            masterKey,
            EncryptedSharedPreferences.PrefKeyEncryptionScheme.AES256_SIV,
            EncryptedSharedPreferences.PrefValueEncryptionScheme.AES256_GCM,
        )
    }

    var serverUrl: String
        get() = prefs.getString("server_url", "") ?: ""
        set(value) { prefs.edit().putString("server_url", value.trimEnd('/')).apply() }

    var deviceId: String
        get() = prefs.getString("device_id", "") ?: ""
        set(value) { prefs.edit().putString("device_id", value).apply() }

    var deviceName: String
        get() = prefs.getString("device_name", "") ?: ""
        set(value) { prefs.edit().putString("device_name", value).apply() }

    var deviceToken: String
        get() = prefs.getString("device_token", "") ?: ""
        set(value) { prefs.edit().putString("device_token", value).apply() }

    var intervalSec: Int
        get() = prefs.getInt("interval_sec", 30)
        set(value) { prefs.edit().putInt("interval_sec", value.coerceIn(5, 3600)).apply() }

    var trackingEnabled: Boolean
        get() = prefs.getBoolean("tracking_enabled", false)
        set(value) { prefs.edit().putBoolean("tracking_enabled", value).apply() }

    var backgroundConsentGranted: Boolean
        get() = prefs.getBoolean("bg_consent_granted", false)
        set(value) { prefs.edit().putBoolean("bg_consent_granted", value).apply() }

    var lastLat: Double?
        get() = if (prefs.contains("last_lat")) Double.fromBits(prefs.getLong("last_lat", 0L)) else null
        set(value) {
            if (value == null) prefs.edit().remove("last_lat").apply()
            else prefs.edit().putLong("last_lat", value.toBits()).apply()
        }

    var lastLng: Double?
        get() = if (prefs.contains("last_lng")) Double.fromBits(prefs.getLong("last_lng", 0L)) else null
        set(value) {
            if (value == null) prefs.edit().remove("last_lng").apply()
            else prefs.edit().putLong("last_lng", value.toBits()).apply()
        }

    var lastSyncAt: Long
        get() = prefs.getLong("last_sync_at", 0L)
        set(value) { prefs.edit().putLong("last_sync_at", value).apply() }

    var connectionStatus: String
        get() = prefs.getString("conn_status", "Idle") ?: "Idle"
        set(value) { prefs.edit().putString("conn_status", value).apply() }

    var webPanelUrl: String
        get() = prefs.getString("web_panel_url", "") ?: ""
        set(value) { prefs.edit().putString("web_panel_url", value.trimEnd('/')).apply() }

    var themeId: String
        get() = prefs.getString("theme_id", "light") ?: "light"
        set(value) { prefs.edit().putString("theme_id", value).apply() }

    var themeIsDark: Boolean
        get() = prefs.getBoolean("theme_is_dark", false)
        set(value) { prefs.edit().putBoolean("theme_is_dark", value).apply() }

    var themeColorHex: String
        get() = prefs.getString("theme_color_hex", "#f8fafc") ?: "#f8fafc"
        set(value) { prefs.edit().putString("theme_color_hex", value).apply() }

    var language: String
        get() {
            val saved = prefs.getString("app_language", null)
            if (saved == "en" || saved == "ru" || saved == "es") return saved
            val sys = Locale.getDefault().language.lowercase()
            return when {
                sys.startsWith("ru") -> "ru"
                sys.startsWith("es") -> "es"
                else -> "en"
            }
        }
        set(value) {
            val clean = when (value.lowercase()) {
                "ru", "es", "en" -> value.lowercase()
                else -> "en"
            }
            prefs.edit().putString("app_language", clean).apply()
        }

    var fontFamily: String
        get() = prefs.getString("app_font_family", "open-sans") ?: "open-sans"
        set(value) { prefs.edit().putString("app_font_family", value.ifBlank { "open-sans" }).apply() }

    var fontSize: String
        get() = prefs.getString("app_font_size", "small") ?: "small"
        set(value) {
            val clean = when (value.lowercase()) {
                "small", "medium", "large", "xlarge" -> value.lowercase()
                else -> "small"
            }
            prefs.edit().putString("app_font_size", clean).apply()
        }

    fun isRegistered(): Boolean = serverUrl.isNotBlank() && deviceToken.isNotBlank()

    fun effectivePanelUrl(): String = webPanelUrl.ifBlank { serverUrl }.trimEnd('/')

    fun syncConfigToDb(db: TrackerDatabase) {
        db.setStates(
            mapOf(
                "server_url" to serverUrl,
                "device_id" to deviceId,
                "device_name" to deviceName,
                "device_token" to deviceToken,
                "interval_sec" to intervalSec.coerceIn(5, 3600).toString(),
                "tracking_enabled" to if (trackingEnabled) "1" else "0",
                "bg_consent_granted" to if (backgroundConsentGranted) "1" else "0",
                "language" to language,
            ),
        )
    }

    fun clearDeviceBinding() {
        prefs.edit()
            .remove("device_id")
            .remove("device_name")
            .remove("device_token")
            .remove("tracking_enabled")
            .remove("last_lat")
            .remove("last_lng")
            .remove("last_sync_at")
            .remove("conn_status")
            .apply()
    }

    fun clearAll() {
        prefs.edit().clear().apply()
    }
}
