package com.lightweight.gpstracker.service

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import com.lightweight.gpstracker.R
import com.lightweight.gpstracker.local.SecureConfigStore
import com.lightweight.gpstracker.local.TrackerDatabase

class BootReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action == Intent.ACTION_BOOT_COMPLETED) {
            val db = TrackerDatabase.getInstance(context)
            val state = db.getAllState()
            val hasDbCreds = !state["server_url"].isNullOrBlank() && !state["device_token"].isNullOrBlank()
            val store = runCatching { SecureConfigStore(context) }.getOrNull()

            val registered = hasDbCreds || (store?.isRegistered() == true)
            val tracking = db.isTrackingEnabled(store?.trackingEnabled == true)
            val consent = (state["bg_consent_granted"] == "1") || (store?.backgroundConsentGranted == true)

            if (registered && tracking && consent) {
                runCatching {
                    LocationTrackingService.start(context, store, forceInitial = false)
                    if (context.resources.getBoolean(R.bool.is_persistent_mode)) {
                        WatchdogReceiver.schedulePeriodic(context)
                    }
                }
            }
        }
    }
}
