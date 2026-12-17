package com.lightweight.gpstracker.network

import android.os.Build
import com.lightweight.gpstracker.local.PendingLocationEntity
import okhttp3.ConnectionPool
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONArray
import org.json.JSONObject
import java.util.concurrent.TimeUnit

data class RegistrationResponse(
    val deviceId: String,
    val deviceName: String,
    val deviceToken: String,
    val intervalSec: Int,
)

data class UploadResult(
    val ok: Boolean,
    val statusCode: Int,
    val serverIntervalSec: Int? = null,
    val serverStatus: String? = null,
    val errorMessage: String? = null,
)

class TrackerApiClient {
    private val jsonType = "application/json; charset=utf-8".toMediaType()

    private fun isHtmlAuthRedirect(finalUrl: String, contentType: String?, rawBody: String): Boolean {
        val ct = contentType.orEmpty().lowercase()
        val trimmed = rawBody.trimStart()
        return finalUrl.contains("__cookie_check") ||
            finalUrl.contains("accounts.google.com") ||
            ct.contains("text/html") ||
            trimmed.startsWith("<!doctype", ignoreCase = true) ||
            trimmed.startsWith("<html", ignoreCase = true)
    }

    fun registerDevice(
        serverUrl: String,
        registrationToken: String,
        deviceName: String,
    ): Result<RegistrationResponse> = runCatching {
        val cleanUrl = serverUrl.trim().trimEnd('/')
        val bodyJson = JSONObject().apply {
            put("registration_token", registrationToken.trim())
            if (deviceName.isNotBlank()) put("device_name", deviceName.trim())
            put("device_model", "${Build.MANUFACTURER} ${Build.MODEL}".trim())
            put("os_version", "Android ${Build.VERSION.RELEASE}")
            put("app_version", "2.1.0")
        }

        val req = Request.Builder()
            .url("$cleanUrl/api/register")
            .header("Accept", "application/json")
            .post(bodyJson.toString().toRequestBody(jsonType))
            .build()

        sharedClient.newCall(req).execute().use { resp ->
            val raw = resp.body?.string().orEmpty()
            val finalUrl = resp.request.url.toString()
            val contentType = resp.header("Content-Type")
            val obj = runCatching { JSONObject(raw) }.getOrNull()

            if (obj == null) {
                if (isHtmlAuthRedirect(finalUrl, contentType, raw)) {
                    throw IllegalStateException("Auth HTML returned (HTTP ${resp.code}). Use Synology / public URL.")
                }
                throw IllegalStateException("Invalid server response (HTTP ${resp.code})")
            }

            if (!resp.isSuccessful || !obj.has("device_token")) {
                val msg = obj.optString("error").takeIf { it.isNotBlank() }
                    ?: "Registration failed (HTTP ${resp.code})"
                throw IllegalStateException(msg)
            }

            RegistrationResponse(
                deviceId = obj.getString("device_id"),
                deviceName = obj.getString("device_name"),
                deviceToken = obj.getString("device_token"),
                intervalSec = obj.optInt("interval_sec", 30),
            )
        }
    }

    fun uploadBatch(
        serverUrl: String,
        deviceToken: String,
        points: List<PendingLocationEntity>,
    ): UploadResult {
        val cleanUrl = serverUrl.trim().trimEnd('/')
        val arr = JSONArray()
        for (pt in points) {
            val item = JSONObject().apply {
                put("lat", pt.lat)
                put("lng", pt.lng)
                if (pt.accuracy != null) put("accuracy", pt.accuracy.toDouble())
                if (pt.altitude != null) put("altitude", pt.altitude)
                if (pt.speed != null) put("speed", pt.speed.toDouble())
                if (pt.bearing != null) put("bearing", pt.bearing.toDouble())
                if (pt.battery != null) put("battery", pt.battery)
                if (pt.charging != null) put("charging", pt.charging)
                put("recorded_at", pt.recordedAt)
            }
            arr.put(item)
        }

        val payload = JSONObject().put("locations", arr).toString()
        val req = Request.Builder()
            .url("$cleanUrl/api/locations/batch")
            .header("Accept", "application/json")
            .header("Authorization", "Bearer $deviceToken")
            .post(payload.toRequestBody(jsonType))
            .build()

        return try {
            sharedClient.newCall(req).execute().use { resp ->
                val raw = resp.body?.string().orEmpty()
                val finalUrl = resp.request.url.toString()
                val contentType = resp.header("Content-Type")
                val obj = runCatching { JSONObject(raw) }.getOrNull()

                if (obj == null && isHtmlAuthRedirect(finalUrl, contentType, raw)) {
                    return UploadResult(
                        ok = false,
                        statusCode = 403,
                        errorMessage = "Auth required (HTML)",
                    )
                }

                if (resp.isSuccessful && obj != null) {
                    UploadResult(
                        ok = true,
                        statusCode = resp.code,
                        serverIntervalSec = obj.optInt("interval_sec").takeIf { it > 0 },
                        serverStatus = obj.optString("status"),
                    )
                } else {
                    UploadResult(
                        ok = false,
                        statusCode = resp.code,
                        errorMessage = obj?.optString("error") ?: "HTTP ${resp.code}",
                    )
                }
            }
        } catch (e: Exception) {
            UploadResult(ok = false, statusCode = 0, errorMessage = e.message ?: "Offline")
        }
    }

    fun sendHeartbeat(
        serverUrl: String,
        deviceToken: String,
        battery: Int?,
        charging: Boolean?,
    ): UploadResult {
        val cleanUrl = serverUrl.trim().trimEnd('/')
        val bodyJson = JSONObject().apply {
            if (battery != null) put("battery", battery)
            if (charging != null) put("charging", charging)
            put("recorded_at", System.currentTimeMillis())
        }.toString()

        val req = Request.Builder()
            .url("$cleanUrl/api/device/heartbeat")
            .header("Accept", "application/json")
            .header("Authorization", "Bearer $deviceToken")
            .post(bodyJson.toRequestBody(jsonType))
            .build()

        return try {
            sharedClient.newCall(req).execute().use { resp ->
                if (resp.code == 404) {
                    // Graceful compatibility for older Synology servers without /api/device/heartbeat
                    return UploadResult(ok = true, statusCode = 404)
                }
                val raw = resp.body?.string().orEmpty()
                val obj = runCatching { JSONObject(raw) }.getOrNull()
                if (resp.isSuccessful && obj != null) {
                    UploadResult(
                        ok = true,
                        statusCode = resp.code,
                        serverIntervalSec = obj.optInt("interval_sec").takeIf { it > 0 },
                        serverStatus = obj.optString("status"),
                    )
                } else {
                    UploadResult(
                        ok = false,
                        statusCode = resp.code,
                        errorMessage = obj?.optString("error") ?: "HTTP ${resp.code}",
                    )
                }
            }
        } catch (e: Exception) {
            UploadResult(ok = false, statusCode = 0, errorMessage = e.message ?: "Offline")
        }
    }

    fun fetchDeviceConfig(
        serverUrl: String,
        deviceToken: String,
    ): UploadResult {
        val cleanUrl = serverUrl.trim().trimEnd('/')
        val req = Request.Builder()
            .url("$cleanUrl/api/device/config")
            .header("Accept", "application/json")
            .header("Authorization", "Bearer $deviceToken")
            .get()
            .build()

        return try {
            sharedClient.newCall(req).execute().use { resp ->
                val raw = resp.body?.string().orEmpty()
                val obj = runCatching { JSONObject(raw) }.getOrNull()
                if (resp.isSuccessful && obj != null) {
                    UploadResult(
                        ok = true,
                        statusCode = resp.code,
                        serverIntervalSec = obj.optInt("interval_sec").takeIf { it > 0 },
                        serverStatus = obj.optString("status"),
                    )
                } else {
                    UploadResult(
                        ok = false,
                        statusCode = resp.code,
                        errorMessage = obj?.optString("error") ?: "HTTP ${resp.code}",
                    )
                }
            }
        } catch (e: Exception) {
            UploadResult(ok = false, statusCode = 0, errorMessage = e.message ?: "Offline")
        }
    }

    companion object {
        private val sharedClient: OkHttpClient by lazy {
            OkHttpClient.Builder()
                .connectionPool(ConnectionPool(4, 2, TimeUnit.MINUTES))
                .connectTimeout(12, TimeUnit.SECONDS)
                .readTimeout(15, TimeUnit.SECONDS)
                .writeTimeout(15, TimeUnit.SECONDS)
                .callTimeout(25, TimeUnit.SECONDS)
                .retryOnConnectionFailure(true)
                .build()
        }
    }
}
