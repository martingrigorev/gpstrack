package com.lightweight.gpstracker.service

import android.app.AlarmManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.os.Build
import android.os.SystemClock
import com.lightweight.gpstracker.R
import com.lightweight.gpstracker.local.SecureConfigStore
import com.lightweight.gpstracker.local.TrackerDatabase

class WatchdogReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent?) {
        if (!context.resources.getBoolean(R.bool.is_persistent_mode)) return

        val db = TrackerDatabase.getInstance(context)
        val state = db.getAllState()
        val hasDbCreds = !state["server_url"].isNullOrBlank() && !state["device_token"].isNullOrBlank()

        val registered: Boolean
        val tracking: Boolean
        val consent: Boolean

        if (hasDbCreds) {
            registered = true
            tracking = state["tracking_enabled"] == "1"
            consent = state["bg_consent_granted"] != "0"
        } else {
            val store = runCatching { SecureConfigStore(context) }.getOrNull()
            registered = store?.isRegistered() == true
            tracking = db.isTrackingEnabled(store?.trackingEnabled == true)
            consent = store?.backgroundConsentGranted == true
        }

        if (!registered || !tracking || !consent) {
            cancel(context)
            return
        }

        runCatching {
            LocationTrackingService.watchdogPing(context)
        }
        schedulePeriodic(context)
    }

    companion object {
        private const val REQUEST_PERIODIC = 4001
        private const val REQUEST_RESTART = 4002
        private const val PERIODIC_INTERVAL_MS = 60_000L

        private fun createPendingIntent(context: Context, requestCode: Int): PendingIntent {
            val intent = Intent(context, WatchdogReceiver::class.java)
            return PendingIntent.getBroadcast(
                context,
                requestCode,
                intent,
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
            )
        }

        fun schedulePeriodic(context: Context) {
            scheduleAt(context, SystemClock.elapsedRealtime() + PERIODIC_INTERVAL_MS, REQUEST_PERIODIC)
        }

        fun scheduleImmediateRestart(context: Context, delayMs: Long = 1200L) {
            scheduleAt(context, SystemClock.elapsedRealtime() + delayMs, REQUEST_RESTART)
        }

        private fun scheduleAt(context: Context, triggerAtElapsedMs: Long, requestCode: Int) {
            val am = context.getSystemService(Context.ALARM_SERVICE) as? AlarmManager ?: return
            val pi = createPendingIntent(context, requestCode)
            runCatching {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                    if (am.canScheduleExactAlarms()) {
                        am.setExactAndAllowWhileIdle(AlarmManager.ELAPSED_REALTIME_WAKEUP, triggerAtElapsedMs, pi)
                    } else {
                        am.setAndAllowWhileIdle(AlarmManager.ELAPSED_REALTIME_WAKEUP, triggerAtElapsedMs, pi)
                    }
                } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                    am.setExactAndAllowWhileIdle(AlarmManager.ELAPSED_REALTIME_WAKEUP, triggerAtElapsedMs, pi)
                } else {
                    am.set(AlarmManager.ELAPSED_REALTIME_WAKEUP, triggerAtElapsedMs, pi)
                }
            }
        }

        fun cancel(context: Context) {
            val am = context.getSystemService(Context.ALARM_SERVICE) as? AlarmManager ?: return
            runCatching {
                am.cancel(createPendingIntent(context, REQUEST_PERIODIC))
                am.cancel(createPendingIntent(context, REQUEST_RESTART))
            }
        }
    }
}
