package com.lightweight.gpstracker.worker

import android.content.Context
import androidx.work.BackoffPolicy
import androidx.work.Constraints
import androidx.work.CoroutineWorker
import androidx.work.ExistingWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import com.lightweight.gpstracker.local.SecureConfigStore
import com.lightweight.gpstracker.local.TrackerDatabase
import com.lightweight.gpstracker.network.TrackerApiClient
import java.util.concurrent.TimeUnit

class LocationSyncWorker(
    appContext: Context,
    params: WorkerParameters,
) : CoroutineWorker(appContext, params) {

    override suspend fun doWork(): Result {
        val db = TrackerDatabase.getInstance(applicationContext)
        val state = db.getAllState()
        val store = runCatching { SecureConfigStore(applicationContext) }.getOrNull()

        val serverUrl = state["server_url"]?.takeIf { it.isNotBlank() } ?: store?.serverUrl.orEmpty()
        val deviceToken = state["device_token"]?.takeIf { it.isNotBlank() } ?: store?.deviceToken.orEmpty()
        val lang = state["language"]?.takeIf { it == "en" || it == "ru" || it == "es" }
            ?: store?.language ?: "en"

        if (serverUrl.isBlank() || deviceToken.isBlank()) {
            return Result.success()
        }

        val api = TrackerApiClient()

        while (true) {
            val batch = db.claimBatch(30)
            if (batch.isEmpty()) break
            val batchIds = batch.map { it.id }

            val res = try {
                api.uploadBatch(serverUrl, deviceToken, batch)
            } catch (e: Throwable) {
                db.releaseBatch(batchIds)
                throw e
            }

            if (res.ok) {
                db.deleteByIds(batchIds)
                val nextInterval = res.serverIntervalSec?.coerceIn(5, 3600)
                val statusMsg = if (res.serverStatus == "paused") {
                    when (lang) {
                        "ru" -> "На паузе"
                        "es" -> "En pausa"
                        else -> "Paused"
                    }
                } else {
                    when (lang) {
                        "ru" -> "Подключено"
                        "es" -> "Conectado"
                        else -> "Connected"
                    }
                }
                val updates = mutableMapOf(
                    "last_sync_at" to System.currentTimeMillis().toString(),
                    "connection_status" to statusMsg,
                )
                if (nextInterval != null) {
                    updates["interval_sec"] = nextInterval.toString()
                }
                db.setStates(updates)
            } else if (res.statusCode in 400..499 && res.statusCode != 429) {
                db.releaseBatch(batchIds)
                val err = res.errorMessage ?: when (lang) {
                    "ru" -> "Ошибка (${res.statusCode})"
                    "es" -> "Denegado (${res.statusCode})"
                    else -> "Denied (${res.statusCode})"
                }
                db.setState("connection_status", err)
                return Result.failure()
            } else {
                db.releaseBatch(batchIds)
                val count = db.getCount()
                val off = when (lang) {
                    "ru" -> "Офлайн ($count)"
                    "es" -> "Sin conexión ($count)"
                    else -> "Offline ($count)"
                }
                db.setState("connection_status", off)
                return Result.retry()
            }
        }

        return Result.success()
    }

    companion object {
        private const val UNIQUE_WORK_NAME = "location_batch_sync"

        fun enqueue(context: Context) {
            val constraints = Constraints.Builder()
                .setRequiredNetworkType(NetworkType.CONNECTED)
                .build()

            val request = OneTimeWorkRequestBuilder<LocationSyncWorker>()
                .setConstraints(constraints)
                .setBackoffCriteria(BackoffPolicy.EXPONENTIAL, 15, TimeUnit.SECONDS)
                .build()

            WorkManager.getInstance(context).enqueueUniqueWork(
                UNIQUE_WORK_NAME,
                ExistingWorkPolicy.KEEP,
                request,
            )
        }
    }
}
