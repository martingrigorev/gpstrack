package com.lightweight.gpstracker.service

import android.Manifest
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.content.pm.ServiceInfo
import android.location.Location
import android.location.LocationListener
import android.location.LocationManager
import android.os.BatteryManager
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.HandlerThread
import android.os.IBinder
import android.os.PowerManager
import android.os.SystemClock
import androidx.core.app.NotificationCompat
import androidx.core.content.ContextCompat
import com.google.android.gms.location.FusedLocationProviderClient
import com.google.android.gms.location.LocationCallback
import com.google.android.gms.location.LocationRequest
import com.google.android.gms.location.LocationResult
import com.google.android.gms.location.LocationServices
import com.google.android.gms.location.Priority
import com.lightweight.gpstracker.MainActivity
import com.lightweight.gpstracker.R
import com.lightweight.gpstracker.local.PendingLocationEntity
import com.lightweight.gpstracker.local.SecureConfigStore
import com.lightweight.gpstracker.local.TrackerDatabase
import com.lightweight.gpstracker.network.TrackerApiClient
import com.lightweight.gpstracker.worker.LocationSyncWorker
import kotlinx.coroutines.CoroutineExceptionHandler
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import java.util.concurrent.atomic.AtomicBoolean
import kotlin.math.abs

class LocationTrackingService : Service() {
    private val exceptionHandler = CoroutineExceptionHandler { _, _ -> }
    private val serviceScope = CoroutineScope(SupervisorJob() + Dispatchers.IO + exceptionHandler)
    private val syncMutex = Mutex()
    private val apiClient = TrackerApiClient()

    private lateinit var fusedClient: FusedLocationProviderClient
    private var locationManager: LocationManager? = null
    private lateinit var locationThread: HandlerThread
    private lateinit var locationHandler: Handler
    private lateinit var db: TrackerDatabase
    private var store: SecureConfigStore? = null

    private lateinit var locationCallback: LocationCallback
    private var fallbackListener: LocationListener? = null
    private var usingFallbackManager = false

    private var isPersistentMode = false
    private var heartbeatJob: Job? = null

    @Volatile private var lastNotificationContent: String = ""
    @Volatile private var lastLocationReceivedAtMs: Long = 0L
    @Volatile private var activeIntervalSec: Int = 30
    @Volatile private var activeLang: String = "en"
    @Volatile private var activeServerUrl: String = ""
    @Volatile private var activeDeviceToken: String = ""
    @Volatile private var consecutiveNetFailures: Int = 0
    @Volatile private var nextRetryAllowedAtMs: Long = 0L
    @Volatile private var lastSentLat: Double? = null
    @Volatile private var lastSentLng: Double? = null
    @Volatile private var lastSentBearing: Float? = null
    @Volatile private var adaptiveBatchSize: Int = 50
    @Volatile private var lastHeartbeatAtMs: Long = 0L
    @Volatile private var lastConfigSyncAtMs: Long = 0L
    @Volatile private var lastMovementAtMs: Long = System.currentTimeMillis()
    @Volatile private var lastEnqueuedAtMs: Long = 0L
    @Volatile private var isPowerSaveIntervalActive: Boolean = false

    override fun onCreate() {
        super.onCreate()
        isPersistentMode = resources.getBoolean(R.bool.is_persistent_mode)
        db = TrackerDatabase.getInstance(this)
        db.resetInFlight()
        store = runCatching { SecureConfigStore(this) }.getOrNull()
        fusedClient = LocationServices.getFusedLocationProviderClient(this)
        locationManager = getSystemService(Context.LOCATION_SERVICE) as? LocationManager

        locationThread = HandlerThread("gpstrack-loc-thread").apply { start() }
        locationHandler = Handler(locationThread.looper)

        seedRuntimeConfigFromStorage()
        createNotificationChannel()

        locationCallback = object : LocationCallback() {
            override fun onLocationResult(result: LocationResult) {
                val loc = result.lastLocation ?: return
                handleNewLocation(loc)
            }
        }
    }

    private fun seedRuntimeConfigFromStorage() {
        val state = db.getAllState()
        val s = store
        activeServerUrl = state["server_url"]?.takeIf { it.isNotBlank() } ?: s?.serverUrl.orEmpty()
        activeDeviceToken = state["device_token"]?.takeIf { it.isNotBlank() } ?: s?.deviceToken.orEmpty()
        activeIntervalSec = state["interval_sec"]?.toIntOrNull()?.coerceIn(5, 3600)
            ?: (s?.intervalSec ?: 30).coerceIn(5, 3600)
        activeLang = state["language"]?.takeIf { it == "en" || it == "ru" || it == "es" }
            ?: s?.language ?: "en"
        lastSentLat = state["last_sent_lat"]?.toDoubleOrNull()
        lastSentLng = state["last_sent_lng"]?.toDoubleOrNull()
        lastSentBearing = state["last_sent_bearing"]?.toFloatOrNull()
    }

    private fun isServiceRegistered(): Boolean =
        activeServerUrl.isNotBlank() && activeDeviceToken.isNotBlank()

    private fun trStopped(): String = when (activeLang) {
        "ru" -> "Остановлен"
        "es" -> "Detenido"
        else -> "Stopped"
    }

    private fun trPausedServer(): String = when (activeLang) {
        "ru" -> "На паузе"
        "es" -> "En pausa"
        else -> "Paused"
    }

    private fun trConnected(): String = when (activeLang) {
        "ru" -> "Подключено"
        "es" -> "Conectado"
        else -> "Connected"
    }

    private fun trStationary(sec: Int): String = when (activeLang) {
        "ru" -> "На месте (<5м) · ${sec}с"
        "es" -> "Quieto (<5m) · ${sec}s"
        else -> "Stationary (<5m) · ${sec}s"
    }

    private fun trActive(sec: Int, status: String): String = when (activeLang) {
        "ru" -> "${sec}с · $status"
        "es" -> "${sec}s · $status"
        else -> "${sec}s · $status"
    }

    private fun trOffline(queued: Int): String = when (activeLang) {
        "ru" -> "Офлайн ($queued)"
        "es" -> "Sin conexión ($queued)"
        else -> "Offline ($queued)"
    }

    private fun trDenied(code: Int): String = when (activeLang) {
        "ru" -> "Ошибка ($code)"
        "es" -> "Acceso denegado ($code)"
        else -> "Denied ($code)"
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        when (intent?.action) {
            ACTION_RESET -> {
                isServiceRunning.set(false)
                heartbeatJob?.cancel()
                WatchdogReceiver.cancel(this)
                stopLocationUpdates()
                db.clearAll()
                lastSentLat = null
                lastSentLng = null
                lastSentBearing = null
                store?.clearAll()
                stopForeground(STOP_FOREGROUND_REMOVE)
                stopSelf()
                return START_NOT_STICKY
            }
            ACTION_STOP -> {
                isServiceRunning.set(false)
                heartbeatJob?.cancel()
                val msg = trStopped()
                db.setStates(
                    mapOf(
                        "tracking_enabled" to "0",
                        "connection_status" to msg,
                    ),
                )
                WatchdogReceiver.cancel(this)
                stopLocationUpdates()
                stopForeground(STOP_FOREGROUND_REMOVE)
                stopSelf()
                return START_NOT_STICKY
            }
            ACTION_SYNC_NOW -> {
                intent.let { applyExtrasFromIntent(it) }
                if (!isServiceRegistered() || !hasLocationPermission()) {
                    stopSelf()
                    return START_NOT_STICKY
                }
                if (!isServiceRunning.get()) {
                    startTrackingInternal(forceInitialFix = false)
                }
                consecutiveNetFailures = 0
                nextRetryAllowedAtMs = 0L
                serviceScope.launch { flushQueueDirectly(force = true) }
                return START_STICKY
            }
            ACTION_WATCHDOG_PING -> {
                seedRuntimeConfigFromStorage()
                if (!isServiceRegistered() || !db.isTrackingEnabled(false) || !hasLocationPermission()) {
                    isServiceRunning.set(false)
                    WatchdogReceiver.cancel(this)
                    stopLocationUpdates()
                    stopForeground(STOP_FOREGROUND_REMOVE)
                    stopSelf()
                    return START_NOT_STICKY
                }
                if (!isServiceRunning.get()) {
                    startTrackingInternal(forceInitialFix = false)
                } else {
                    ensureLocationPipelineHealthy()
                    serviceScope.launch {
                        if (db.getCount() > 0) flushQueueDirectly(force = false)
                    }
                }
                return START_STICKY
            }
            ACTION_START, null -> {
                val forceInitial = intent?.getBooleanExtra(EXTRA_FORCE_INITIAL, false) == true
                intent?.let { applyExtrasFromIntent(it) }
                if (!isServiceRegistered()) {
                    seedRuntimeConfigFromStorage()
                }
                if (!isServiceRegistered() || !hasLocationPermission()) {
                    isServiceRunning.set(false)
                    stopSelf()
                    return START_NOT_STICKY
                }
                startTrackingInternal(forceInitialFix = forceInitial)
            }
        }
        return START_STICKY
    }

    private fun startTrackingInternal(forceInitialFix: Boolean) {
        val prevInterval = activeIntervalSec
        isServiceRunning.set(true)

        val updates = mutableMapOf(
            "tracking_enabled" to "1",
            "interval_sec" to activeIntervalSec.toString(),
            "language" to activeLang,
        )
        if (forceInitialFix) {
            lastSentLat = null
            lastSentLng = null
            lastSentBearing = null
            db.removeState("last_sent_lat", "last_sent_lng", "last_sent_bearing")
        }
        db.setStates(updates)

        startAsForeground()
        if (!isLocationActive || prevInterval != activeIntervalSec || forceInitialFix) {
            requestLocationUpdates()
        }
        startHeartbeatMonitor()

        if (isPersistentMode) {
            WatchdogReceiver.schedulePeriodic(this)
            serviceScope.launch { flushQueueDirectly(force = false) }
        } else {
            LocationSyncWorker.enqueue(this)
        }
    }

    override fun onTaskRemoved(rootIntent: Intent?) {
        if (isPersistentMode &&
            isServiceRegistered() &&
            db.isTrackingEnabled(false) &&
            hasLocationPermission()
        ) {
            WatchdogReceiver.scheduleImmediateRestart(applicationContext, 1200L)
        }
        super.onTaskRemoved(rootIntent)
    }

    private fun applyExtrasFromIntent(intent: Intent) {
        val stateUpdates = mutableMapOf<String, String>()
        intent.getStringExtra(EXTRA_SERVER_URL)?.takeIf { it.isNotBlank() }?.let {
            activeServerUrl = it.trimEnd('/')
            stateUpdates["server_url"] = activeServerUrl
        }
        intent.getStringExtra(EXTRA_DEVICE_ID)?.takeIf { it.isNotBlank() }?.let {
            stateUpdates["device_id"] = it
        }
        intent.getStringExtra(EXTRA_DEVICE_NAME)?.takeIf { it.isNotBlank() }?.let {
            stateUpdates["device_name"] = it
        }
        intent.getStringExtra(EXTRA_DEVICE_TOKEN)?.takeIf { it.isNotBlank() }?.let {
            activeDeviceToken = it
            stateUpdates["device_token"] = it
        }
        intent.getStringExtra(EXTRA_LANGUAGE)?.takeIf { it == "en" || it == "ru" || it == "es" }?.let {
            activeLang = it
            stateUpdates["language"] = it
        }
        if (intent.hasExtra(EXTRA_INTERVAL_SEC)) {
            val sec = intent.getIntExtra(EXTRA_INTERVAL_SEC, activeIntervalSec).coerceIn(5, 3600)
            activeIntervalSec = sec
            stateUpdates["interval_sec"] = sec.toString()
        }
        if (intent.getBooleanExtra(EXTRA_BG_CONSENT, false)) {
            stateUpdates["bg_consent_granted"] = "1"
        }
        if (stateUpdates.isNotEmpty()) {
            db.setStates(stateUpdates)
        }
    }

    private fun startAsForeground() {
        val sec = db.getIntervalSec(activeIntervalSec)
        activeIntervalSec = sec
        val label = trActive(sec, trConnected())
        lastNotificationContent = label
        val notification = buildNotification(label)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            startForeground(
                NOTIFICATION_ID,
                notification,
                ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION,
            )
        } else {
            startForeground(NOTIFICATION_ID, notification)
        }
    }

    @Volatile private var isLocationActive = false

    private fun requestLocationUpdates() {
        stopLocationUpdates()
        if (!hasLocationPermission()) return

        val baseIntervalSec = db.getIntervalSec(activeIntervalSec).coerceIn(5, 3600)
        activeIntervalSec = baseIntervalSec

        val (batteryPct, isCharging) = readBatteryState()
        val lowBattery = batteryPct != null && batteryPct < 15 && isCharging != true
        val usePowerSave = isPowerSaveIntervalActive || lowBattery
        val effectiveIntervalSec = if (usePowerSave) {
            (baseIntervalSec * 4).coerceIn(60, 180)
        } else {
            baseIntervalSec
        }
        val intervalMs = effectiveIntervalSec * 1000L
        val priority = if (!usePowerSave && (isPersistentMode || baseIntervalSec <= 15)) {
            Priority.PRIORITY_HIGH_ACCURACY
        } else {
            Priority.PRIORITY_BALANCED_POWER_ACCURACY
        }
        val minUpdateMs = if (usePowerSave) {
            (intervalMs / 2).coerceAtLeast(15_000L)
        } else if (isPersistentMode) {
            (intervalMs / 3).coerceIn(2_000L, 10_000L)
        } else {
            (intervalMs / 2).coerceAtLeast(3_000L)
        }

        val req = LocationRequest.Builder(priority, intervalMs)
            .setMinUpdateIntervalMillis(minUpdateMs)
            .setMaxUpdateDelayMillis(intervalMs)
            .setMinUpdateDistanceMeters(0f)
            .setWaitForAccurateLocation(false)
            .build()

        var fusedOk = false
        try {
            fusedClient.requestLocationUpdates(req, locationCallback, locationThread.looper)
            fusedOk = true
            usingFallbackManager = false
            isLocationActive = true
            lastLocationReceivedAtMs = System.currentTimeMillis()
        } catch (_: SecurityException) {
            stopSelf()
            return
        } catch (_: Exception) {
            fusedOk = false
        }

        if (!fusedOk) {
            startLocationManagerFallback(intervalMs)
        }
    }

    private fun startLocationManagerFallback(intervalMs: Long) {
        val lm = locationManager ?: return
        if (!hasLocationPermission()) return

        val listener = object : LocationListener {
            override fun onLocationChanged(location: Location) {
                handleNewLocation(location)
            }

            @Deprecated("Deprecated in Android API 29")
            override fun onStatusChanged(provider: String?, status: Int, extras: Bundle?) = Unit
            override fun onProviderEnabled(provider: String) = Unit
            override fun onProviderDisabled(provider: String) = Unit
        }
        fallbackListener = listener

        runCatching {
            if (lm.isProviderEnabled(LocationManager.GPS_PROVIDER)) {
                lm.requestLocationUpdates(
                    LocationManager.GPS_PROVIDER,
                    intervalMs,
                    0f,
                    listener,
                    locationThread.looper,
                )
            }
            if (lm.isProviderEnabled(LocationManager.NETWORK_PROVIDER)) {
                lm.requestLocationUpdates(
                    LocationManager.NETWORK_PROVIDER,
                    intervalMs,
                    0f,
                    listener,
                    locationThread.looper,
                )
            }
            usingFallbackManager = true
            isLocationActive = true
            lastLocationReceivedAtMs = System.currentTimeMillis()
        }
    }

    private fun stopLocationUpdates() {
        isLocationActive = false
        runCatching { fusedClient.removeLocationUpdates(locationCallback) }
        fallbackListener?.let { listener ->
            runCatching { locationManager?.removeUpdates(listener) }
        }
        fallbackListener = null
    }

    private fun ensureLocationPipelineHealthy() {
        val now = System.currentTimeMillis()
        val staleThresholdMs = (activeIntervalSec * 3000L).coerceIn(60_000L, 180_000L)
        if (!isLocationActive || (lastLocationReceivedAtMs > 0L && now - lastLocationReceivedAtMs > staleThresholdMs)) {
            locationHandler.post {
                requestLocationUpdates()
            }
        }
    }

    private fun startHeartbeatMonitor() {
        heartbeatJob?.cancel()
        heartbeatJob = serviceScope.launch {
            while (isActive && isServiceRunning.get()) {
                delay(45_000L)
                if (!isServiceRunning.get()) break
                ensureLocationPipelineHealthy()
                val now = System.currentTimeMillis()
                if (isPersistentMode && db.getCount() > 0) {
                    flushQueueDirectly(force = false)
                }
                if (now - lastHeartbeatAtMs >= HEARTBEAT_INTERVAL_MS) {
                    maybeSendHeartbeat(now)
                }
                if (now - lastConfigSyncAtMs >= CONFIG_SYNC_INTERVAL_MS) {
                    maybeSyncDeviceConfig(now)
                }
            }
        }
    }

    private fun computeRecordedAtMs(loc: Location): Long {
        val wallNow = System.currentTimeMillis()
        val elapsedNanos = loc.elapsedRealtimeNanos
        val monotonicWallMs = if (elapsedNanos > 0L) {
            val ageMs = ((SystemClock.elapsedRealtimeNanos() - elapsedNanos) / 1_000_000L).coerceIn(0L, 86_400_000L)
            wallNow - ageMs
        } else {
            wallNow
        }
        return if (loc.time > 946684800000L && abs(loc.time - monotonicWallMs) <= 60_000L) {
            loc.time
        } else {
            monotonicWallMs
        }
    }

    private fun bearingDeltaDeg(a: Float, b: Float): Float {
        val diff = abs(a - b) % 360f
        return if (diff > 180f) 360f - diff else diff
    }

    private fun handleNewLocation(loc: Location) {
        val now = System.currentTimeMillis()
        lastLocationReceivedAtMs = now
        if (!loc.latitude.isFinite() || !loc.longitude.isFinite()) return

        val acc = if (loc.hasAccuracy()) loc.accuracy else null
        val anchorLat = lastSentLat
        val anchorLng = lastSentLng

        // Protect stationary anchor against coarse indoor Cell/Wi-Fi jumps once an anchor exists
        if (acc != null && acc > MAX_CLIENT_ACCURACY_M && anchorLat != null && anchorLng != null) {
            if (now - lastHeartbeatAtMs >= HEARTBEAT_INTERVAL_MS) {
                serviceScope.launch { maybeSendHeartbeat(now) }
            }
            return
        }

        // 5-meter stationary circle (12m escape hysteresis in power-save) + 20-deg bearing-change trigger
        if (anchorLat != null && anchorLng != null) {
            val distanceResult = FloatArray(1)
            Location.distanceBetween(anchorLat, anchorLng, loc.latitude, loc.longitude, distanceResult)
            val distMeters = distanceResult[0]
            val isMoving = loc.hasSpeed() && loc.speed >= BEARING_TRIGGER_MIN_SPEED_MPS
            val bearingTriggered = isMoving &&
                loc.hasBearing() &&
                lastSentBearing != null &&
                bearingDeltaDeg(loc.bearing, lastSentBearing!!) >= MIN_BEARING_CHANGE_DEG &&
                (now - lastEnqueuedAtMs) >= BEARING_TRIGGER_COOLDOWN_MS

            val wakeDistance = if (isPowerSaveIntervalActive) {
                STATIONARY_WAKE_DISTANCE_METERS
            } else {
                MIN_MOVE_DISTANCE_METERS
            }
            val confirmedMovingOut = isMoving && acc != null && acc <= 35.0f

            if ((distMeters < wakeDistance && !bearingTriggered && !confirmedMovingOut)) {
                val stationaryLabel = trStationary(activeIntervalSec)
                if (lastNotificationContent != stationaryLabel) {
                    db.setState("connection_status", stationaryLabel)
                    updateNotificationText(stationaryLabel)
                }
                val (_, isCharging) = readBatteryState()
                if (!isPowerSaveIntervalActive && (now - lastMovementAtMs) >= STATIONARY_POWER_SAVE_MS && isCharging != true) {
                    isPowerSaveIntervalActive = true
                    locationHandler.post { requestLocationUpdates() }
                }
                if (now - lastHeartbeatAtMs >= HEARTBEAT_INTERVAL_MS) {
                    serviceScope.launch { maybeSendHeartbeat(now) }
                }
                if (isPersistentMode && db.getCount() > 0) {
                    serviceScope.launch { flushQueueDirectly(force = false) }
                }
                return
            }

            // Straight-line interval gate: allow early fixes only on significant turns or fast displacement
            val minRegularGapMs = (activeIntervalSec * 1000L - 1_000L).coerceAtLeast(3_000L)
            if (lastEnqueuedAtMs > 0L &&
                (now - lastEnqueuedAtMs) < minRegularGapMs &&
                !bearingTriggered &&
                distMeters < 80.0f
            ) {
                return
            }
        }

        lastMovementAtMs = now
        lastEnqueuedAtMs = now
        if (loc.hasBearing()) {
            lastSentBearing = loc.bearing
        }
        if (isPowerSaveIntervalActive) {
            isPowerSaveIntervalActive = false
            locationHandler.post { requestLocationUpdates() }
        }

        val (batteryPct, isCharging) = readBatteryState()
        lastSentLat = loc.latitude
        lastSentLng = loc.longitude

        val statePatch = mutableMapOf(
            "last_lat" to loc.latitude.toString(),
            "last_lng" to loc.longitude.toString(),
            "last_sent_lat" to loc.latitude.toString(),
            "last_sent_lng" to loc.longitude.toString(),
        )
        if (loc.hasBearing()) {
            statePatch["last_sent_bearing"] = loc.bearing.toString()
        }
        db.setStates(statePatch)

        val entity = PendingLocationEntity(
            lat = loc.latitude,
            lng = loc.longitude,
            accuracy = acc,
            altitude = if (loc.hasAltitude()) loc.altitude else null,
            speed = if (loc.hasSpeed()) loc.speed else null,
            bearing = if (loc.hasBearing()) loc.bearing else null,
            battery = batteryPct,
            charging = isCharging,
            recordedAt = computeRecordedAtMs(loc),
        )

        serviceScope.launch {
            db.insert(entity)
            if (isPersistentMode) {
                flushQueueDirectly(force = false)
            } else {
                LocationSyncWorker.enqueue(applicationContext)
            }
        }
    }

    private suspend fun maybeSendHeartbeat(now: Long) {
        if (!isServiceRegistered() || now - lastHeartbeatAtMs < HEARTBEAT_INTERVAL_MS) return
        syncMutex.withLock {
            val checkNow = System.currentTimeMillis()
            if (checkNow - lastHeartbeatAtMs < HEARTBEAT_INTERVAL_MS) return
            lastHeartbeatAtMs = checkNow
            val (batteryPct, isCharging) = readBatteryState()
            val res = apiClient.sendHeartbeat(activeServerUrl, activeDeviceToken, batteryPct, isCharging)
            if (res.ok) {
                if (res.statusCode != 404) {
                    val sentAt = System.currentTimeMillis()
                    db.setState("last_sync_at", sentAt.toString())
                }
                val nextInterval = res.serverIntervalSec?.coerceIn(5, 3600)
                if (nextInterval != null && nextInterval != activeIntervalSec) {
                    activeIntervalSec = nextInterval
                    db.setState("interval_sec", nextInterval.toString())
                    locationHandler.post { requestLocationUpdates() }
                }
            }
        }
    }

    private suspend fun maybeSyncDeviceConfig(now: Long) {
        if (!isServiceRegistered() || now - lastConfigSyncAtMs < CONFIG_SYNC_INTERVAL_MS) return
        lastConfigSyncAtMs = now
        val res = apiClient.fetchDeviceConfig(activeServerUrl, activeDeviceToken)
        if (res.ok) {
            val nextInterval = res.serverIntervalSec?.coerceIn(5, 3600)
            if (nextInterval != null && nextInterval != activeIntervalSec) {
                activeIntervalSec = nextInterval
                db.setState("interval_sec", nextInterval.toString())
                locationHandler.post { requestLocationUpdates() }
            }
            if (res.serverStatus == "paused") {
                val pausedMsg = trPausedServer()
                db.setState("connection_status", pausedMsg)
                updateNotificationText(pausedMsg)
            }
        }
    }

    private suspend fun flushQueueDirectly(force: Boolean) {
        if (!isServiceRegistered()) return
        val now = System.currentTimeMillis()
        if (!force && now < nextRetryAllowedAtMs) return

        syncMutex.withLock {
            val pm = getSystemService(Context.POWER_SERVICE) as? PowerManager
            val wakeLock = runCatching {
                pm?.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "gpstrack:sync")?.apply {
                    setReferenceCounted(false)
                    acquire(15_000L)
                }
            }.getOrNull()

            var claimedIds: List<Long> = emptyList()
            try {
                while (true) {
                    val batch = db.claimBatch(adaptiveBatchSize)
                    if (batch.isEmpty()) break
                    claimedIds = batch.map { it.id }

                    val res = apiClient.uploadBatch(activeServerUrl, activeDeviceToken, batch)
                    if (res.ok) {
                        db.deleteByIds(claimedIds)
                        claimedIds = emptyList()
                        consecutiveNetFailures = 0
                        nextRetryAllowedAtMs = 0L
                        adaptiveBatchSize = 50
                        lastHeartbeatAtMs = System.currentTimeMillis()

                        val nextInterval = res.serverIntervalSec?.coerceIn(5, 3600)
                        if (nextInterval != null && nextInterval != activeIntervalSec) {
                            activeIntervalSec = nextInterval
                            db.setState("interval_sec", nextInterval.toString())
                            locationHandler.post { requestLocationUpdates() }
                        }

                        val sentAt = System.currentTimeMillis()
                        val status = if (res.serverStatus == "paused") trPausedServer() else trConnected()
                        db.setStates(
                            mapOf(
                                "last_sync_at" to sentAt.toString(),
                                "connection_status" to status,
                            ),
                        )
                        updateNotificationText(trActive(activeIntervalSec, status))
                    } else if (res.statusCode in 400..499 && res.statusCode != 429) {
                        db.releaseBatch(claimedIds)
                        claimedIds = emptyList()
                        consecutiveNetFailures = 0
                        nextRetryAllowedAtMs = System.currentTimeMillis() + 60_000L
                        val err = res.errorMessage ?: trDenied(res.statusCode)
                        db.setState("connection_status", err)
                        updateNotificationText(err)
                        break
                    } else {
                        db.releaseBatch(claimedIds)
                        claimedIds = emptyList()
                        adaptiveBatchSize = 15
                        consecutiveNetFailures = (consecutiveNetFailures + 1).coerceAtMost(6)
                        val backoffMs = (5_000L shl (consecutiveNetFailures - 1)).coerceAtMost(60_000L)
                        nextRetryAllowedAtMs = System.currentTimeMillis() + backoffMs
                        val queued = db.getCount()
                        val offlineMsg = trOffline(queued)
                        db.setState("connection_status", offlineMsg)
                        updateNotificationText(offlineMsg)
                        LocationSyncWorker.enqueue(applicationContext)
                        break
                    }
                }
            } finally {
                if (claimedIds.isNotEmpty()) {
                    db.releaseBatch(claimedIds)
                }
                if (wakeLock?.isHeld == true) {
                    runCatching { wakeLock.release() }
                }
            }
        }
    }

    private fun updateNotificationText(content: String) {
        if (content == lastNotificationContent) return
        lastNotificationContent = content
        val nm = getSystemService(NotificationManager::class.java) ?: return
        runCatching { nm.notify(NOTIFICATION_ID, buildNotification(content)) }
    }

    private fun readBatteryState(): Pair<Int?, Boolean?> {
        val statusIntent = runCatching {
            registerReceiver(null, IntentFilter(Intent.ACTION_BATTERY_CHANGED))
        }.getOrNull() ?: return null to null
        val level = statusIntent.getIntExtra(BatteryManager.EXTRA_LEVEL, -1)
        val scale = statusIntent.getIntExtra(BatteryManager.EXTRA_SCALE, -1)
        val status = statusIntent.getIntExtra(BatteryManager.EXTRA_STATUS, -1)
        val pct = if (level >= 0 && scale > 0) (level * 100) / scale else null
        val charging = status == BatteryManager.BATTERY_STATUS_CHARGING ||
            status == BatteryManager.BATTERY_STATUS_FULL
        return pct to charging
    }

    private fun hasLocationPermission(): Boolean {
        val fine = ContextCompat.checkSelfPermission(this, Manifest.permission.ACCESS_FINE_LOCATION) ==
            PackageManager.PERMISSION_GRANTED
        val coarse = ContextCompat.checkSelfPermission(this, Manifest.permission.ACCESS_COARSE_LOCATION) ==
            PackageManager.PERMISSION_GRANTED
        return fine || coarse
    }

    private fun createNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val chName = when (activeLang) {
                "ru" -> "GpsTrack — геолокация"
                "es" -> "GpsTrack — ubicación"
                else -> "GpsTrack Location"
            }
            val channel = NotificationChannel(
                CHANNEL_ID,
                chName,
                NotificationManager.IMPORTANCE_LOW,
            ).apply {
                setShowBadge(false)
            }
            val nm = getSystemService(NotificationManager::class.java)
            nm?.createNotificationChannel(channel)
        }
    }

    private fun buildNotification(content: String): Notification {
        val openIntent = PendingIntent.getActivity(
            this,
            0,
            Intent(this, MainActivity::class.java),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
        )
        val stopIntent = PendingIntent.getService(
            this,
            1,
            Intent(this, LocationTrackingService::class.java).apply { action = ACTION_STOP },
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
        )

        val stopLabel = when (activeLang) {
            "ru" -> "Стоп"
            "es" -> "Parar"
            else -> "Stop"
        }
        return NotificationCompat.Builder(this, CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_launcher_fg)
            .setContentTitle("GpsTrack")
            .setContentText(content)
            .setOnlyAlertOnce(true)
            .setOngoing(true)
            .setContentIntent(openIntent)
            .addAction(0, stopLabel, stopIntent)
            .build()
    }

    override fun onDestroy() {
        isServiceRunning.set(false)
        heartbeatJob?.cancel()
        stopLocationUpdates()
        runCatching { locationThread.quitSafely() }
        serviceScope.cancel()
        super.onDestroy()
    }

    override fun onBind(intent: Intent?): IBinder? = null

    companion object {
        const val CHANNEL_ID = "gps_tracking_channel"
        const val NOTIFICATION_ID = 1001
        const val MIN_MOVE_DISTANCE_METERS = 5.0f
        const val STATIONARY_WAKE_DISTANCE_METERS = 12.0f
        const val MAX_CLIENT_ACCURACY_M = 120.0f
        const val MIN_BEARING_CHANGE_DEG = 20.0f
        const val BEARING_TRIGGER_MIN_SPEED_MPS = 1.2f
        const val BEARING_TRIGGER_COOLDOWN_MS = 3_000L
        const val HEARTBEAT_INTERVAL_MS = 150_000L
        const val CONFIG_SYNC_INTERVAL_MS = 180_000L
        const val STATIONARY_POWER_SAVE_MS = 120_000L

        const val ACTION_START = "com.lightweight.gpstracker.ACTION_START"
        const val ACTION_STOP = "com.lightweight.gpstracker.ACTION_STOP"
        const val ACTION_RESET = "com.lightweight.gpstracker.ACTION_RESET"
        const val ACTION_SYNC_NOW = "com.lightweight.gpstracker.ACTION_SYNC_NOW"
        const val ACTION_WATCHDOG_PING = "com.lightweight.gpstracker.ACTION_WATCHDOG_PING"

        const val EXTRA_SERVER_URL = "extra_server_url"
        const val EXTRA_DEVICE_ID = "extra_device_id"
        const val EXTRA_DEVICE_NAME = "extra_device_name"
        const val EXTRA_DEVICE_TOKEN = "extra_device_token"
        const val EXTRA_INTERVAL_SEC = "extra_interval_sec"
        const val EXTRA_BG_CONSENT = "extra_bg_consent"
        const val EXTRA_LANGUAGE = "extra_language"
        const val EXTRA_FORCE_INITIAL = "extra_force_initial"

        private val isServiceRunning = AtomicBoolean(false)

        fun isRunningInProcess(): Boolean = isServiceRunning.get()

        fun start(context: Context, store: SecureConfigStore? = null, forceInitial: Boolean = false) {
            val intent = Intent(context, LocationTrackingService::class.java).apply {
                action = ACTION_START
                putExtra(EXTRA_FORCE_INITIAL, forceInitial)
                if (store != null) {
                    putExtra(EXTRA_SERVER_URL, store.serverUrl)
                    putExtra(EXTRA_DEVICE_ID, store.deviceId)
                    putExtra(EXTRA_DEVICE_NAME, store.deviceName)
                    putExtra(EXTRA_DEVICE_TOKEN, store.deviceToken)
                    putExtra(EXTRA_INTERVAL_SEC, store.intervalSec)
                    putExtra(EXTRA_BG_CONSENT, store.backgroundConsentGranted)
                    putExtra(EXTRA_LANGUAGE, store.language)
                }
            }
            ContextCompat.startForegroundService(context, intent)
        }

        fun syncNow(context: Context, store: SecureConfigStore? = null) {
            val intent = Intent(context, LocationTrackingService::class.java).apply {
                action = ACTION_SYNC_NOW
                if (store != null) {
                    putExtra(EXTRA_SERVER_URL, store.serverUrl)
                    putExtra(EXTRA_DEVICE_TOKEN, store.deviceToken)
                    putExtra(EXTRA_INTERVAL_SEC, store.intervalSec)
                    putExtra(EXTRA_LANGUAGE, store.language)
                }
            }
            ContextCompat.startForegroundService(context, intent)
        }

        fun watchdogPing(context: Context) {
            val intent = Intent(context, LocationTrackingService::class.java).apply {
                action = ACTION_WATCHDOG_PING
            }
            if (isServiceRunning.get()) {
                runCatching { context.startService(intent) }
                    .onFailure { ContextCompat.startForegroundService(context, intent) }
            } else {
                ContextCompat.startForegroundService(context, intent)
            }
        }

        fun stop(context: Context) {
            val intent = Intent(context, LocationTrackingService::class.java).apply { action = ACTION_STOP }
            runCatching { context.startService(intent) }
        }

        fun reset(context: Context) {
            val intent = Intent(context, LocationTrackingService::class.java).apply { action = ACTION_RESET }
            runCatching { context.startService(intent) }
        }
    }
}
