package com.lightweight.gpstracker.local

import android.content.ContentValues
import android.content.Context
import android.database.sqlite.SQLiteDatabase
import android.database.sqlite.SQLiteOpenHelper
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow

class TrackerDatabase private constructor(context: Context) :
    SQLiteOpenHelper(context.applicationContext, "tracker_offline_queue.db", null, 3) {

    private val countFlow = MutableStateFlow(0)

    init {
        setWriteAheadLoggingEnabled(true)
        countFlow.value = runCatching { queryCount() }.getOrDefault(0)
    }

    override fun onConfigure(db: SQLiteDatabase) {
        super.onConfigure(db)
        db.enableWriteAheadLogging()
        runCatching {
            db.rawQuery("PRAGMA busy_timeout = 5000", null).use { it.moveToFirst() }
            db.rawQuery("PRAGMA synchronous = NORMAL", null).use { it.moveToFirst() }
        }
    }

    override fun onCreate(db: SQLiteDatabase) {
        db.execSQL(
            """
            CREATE TABLE IF NOT EXISTS pending_locations (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                lat REAL NOT NULL,
                lng REAL NOT NULL,
                accuracy REAL,
                altitude REAL,
                speed REAL,
                bearing REAL,
                battery INTEGER,
                charging INTEGER,
                recorded_at INTEGER NOT NULL,
                in_flight INTEGER NOT NULL DEFAULT 0
            )
            """.trimIndent(),
        )
        db.execSQL("CREATE INDEX IF NOT EXISTS idx_pending_recorded ON pending_locations(recorded_at ASC)")
        db.execSQL("CREATE INDEX IF NOT EXISTS idx_pending_inflight ON pending_locations(in_flight, recorded_at ASC)")
        db.execSQL(
            """
            CREATE TABLE IF NOT EXISTS service_state (
                k TEXT PRIMARY KEY,
                v TEXT NOT NULL
            )
            """.trimIndent(),
        )
    }

    override fun onUpgrade(db: SQLiteDatabase, oldVersion: Int, newVersion: Int) {
        if (oldVersion < 2) {
            db.execSQL(
                """
                CREATE TABLE IF NOT EXISTS service_state (
                    k TEXT PRIMARY KEY,
                    v TEXT NOT NULL
                )
                """.trimIndent(),
            )
        }
        if (oldVersion < 3) {
            runCatching {
                db.execSQL("ALTER TABLE pending_locations ADD COLUMN in_flight INTEGER NOT NULL DEFAULT 0")
            }
            db.execSQL("CREATE INDEX IF NOT EXISTS idx_pending_inflight ON pending_locations(in_flight, recorded_at ASC)")
        }
    }

    fun observeCount(): Flow<Int> = countFlow.asStateFlow()

    @Synchronized
    fun getCount(): Int {
        val c = runCatching { queryCount() }.getOrDefault(countFlow.value)
        countFlow.value = c
        return c
    }

    @Synchronized
    fun insert(entity: PendingLocationEntity): Long {
        val db = writableDatabase
        val currentCount = queryCount()
        if (currentCount >= MAX_QUEUE_SIZE) {
            val overflow = currentCount - MAX_QUEUE_SIZE + 1
            db.execSQL(
                "DELETE FROM pending_locations WHERE id IN (SELECT id FROM pending_locations ORDER BY recorded_at ASC LIMIT ?)",
                arrayOf(overflow.toString()),
            )
        }

        val values = ContentValues().apply {
            put("lat", entity.lat)
            put("lng", entity.lng)
            if (entity.accuracy != null) put("accuracy", entity.accuracy.toDouble()) else putNull("accuracy")
            if (entity.altitude != null) put("altitude", entity.altitude) else putNull("altitude")
            if (entity.speed != null) put("speed", entity.speed.toDouble()) else putNull("speed")
            if (entity.bearing != null) put("bearing", entity.bearing.toDouble()) else putNull("bearing")
            if (entity.battery != null) put("battery", entity.battery) else putNull("battery")
            if (entity.charging != null) put("charging", if (entity.charging) 1 else 0) else putNull("charging")
            put("recorded_at", entity.recordedAt)
            put("in_flight", 0)
        }
        val rowId = db.insert("pending_locations", null, values)
        countFlow.value = queryCount()
        return rowId
    }

    @Synchronized
    fun claimBatch(limit: Int = 50): List<PendingLocationEntity> {
        val list = mutableListOf<PendingLocationEntity>()
        val db = writableDatabase
        db.beginTransactionNonExclusive()
        try {
            db.rawQuery(
                "SELECT id, lat, lng, accuracy, altitude, speed, bearing, battery, charging, recorded_at FROM pending_locations WHERE in_flight = 0 ORDER BY recorded_at ASC LIMIT ?",
                arrayOf(limit.toString()),
            ).use { cursor ->
                while (cursor.moveToNext()) {
                    list.add(
                        PendingLocationEntity(
                            id = cursor.getLong(0),
                            lat = cursor.getDouble(1),
                            lng = cursor.getDouble(2),
                            accuracy = if (cursor.isNull(3)) null else cursor.getFloat(3),
                            altitude = if (cursor.isNull(4)) null else cursor.getDouble(4),
                            speed = if (cursor.isNull(5)) null else cursor.getFloat(5),
                            bearing = if (cursor.isNull(6)) null else cursor.getFloat(6),
                            battery = if (cursor.isNull(7)) null else cursor.getInt(7),
                            charging = if (cursor.isNull(8)) null else cursor.getInt(8) != 0,
                            recordedAt = cursor.getLong(9),
                        ),
                    )
                }
            }
            if (list.isNotEmpty()) {
                val placeholders = list.joinToString(",") { "?" }
                val args = list.map { it.id.toString() }.toTypedArray()
                val cv = ContentValues().apply { put("in_flight", 1) }
                db.update("pending_locations", cv, "id IN ($placeholders)", args)
            }
            db.setTransactionSuccessful()
        } finally {
            db.endTransaction()
        }
        return list
    }

    @Synchronized
    fun releaseBatch(ids: List<Long>) {
        if (ids.isEmpty()) return
        val placeholders = ids.joinToString(",") { "?" }
        val args = ids.map { it.toString() }.toTypedArray()
        val cv = ContentValues().apply { put("in_flight", 0) }
        writableDatabase.update("pending_locations", cv, "id IN ($placeholders)", args)
    }

    @Synchronized
    fun resetInFlight() {
        runCatching {
            writableDatabase.execSQL("UPDATE pending_locations SET in_flight = 0 WHERE in_flight != 0")
        }
    }

    @Synchronized
    fun getBatch(limit: Int = 100): List<PendingLocationEntity> {
        val list = mutableListOf<PendingLocationEntity>()
        readableDatabase.rawQuery(
            "SELECT id, lat, lng, accuracy, altitude, speed, bearing, battery, charging, recorded_at FROM pending_locations WHERE in_flight = 0 ORDER BY recorded_at ASC LIMIT ?",
            arrayOf(limit.toString()),
        ).use { cursor ->
            while (cursor.moveToNext()) {
                list.add(
                    PendingLocationEntity(
                        id = cursor.getLong(0),
                        lat = cursor.getDouble(1),
                        lng = cursor.getDouble(2),
                        accuracy = if (cursor.isNull(3)) null else cursor.getFloat(3),
                        altitude = if (cursor.isNull(4)) null else cursor.getDouble(4),
                        speed = if (cursor.isNull(5)) null else cursor.getFloat(5),
                        bearing = if (cursor.isNull(6)) null else cursor.getFloat(6),
                        battery = if (cursor.isNull(7)) null else cursor.getInt(7),
                        charging = if (cursor.isNull(8)) null else cursor.getInt(8) != 0,
                        recordedAt = cursor.getLong(9),
                    ),
                )
            }
        }
        return list
    }

    @Synchronized
    fun deleteByIds(ids: List<Long>) {
        if (ids.isEmpty()) return
        val placeholders = ids.joinToString(",") { "?" }
        val args = ids.map { it.toString() }.toTypedArray()
        writableDatabase.delete("pending_locations", "id IN ($placeholders)", args)
        countFlow.value = queryCount()
    }

    @Synchronized
    fun clearAll() {
        writableDatabase.delete("pending_locations", null, null)
        writableDatabase.delete("service_state", null, null)
        countFlow.value = 0
    }

    @Synchronized
    fun setState(key: String, value: String) {
        val cv = ContentValues().apply {
            put("k", key)
            put("v", value)
        }
        writableDatabase.insertWithOnConflict("service_state", null, cv, SQLiteDatabase.CONFLICT_REPLACE)
    }

    @Synchronized
    fun setStates(entries: Map<String, String>) {
        if (entries.isEmpty()) return
        val db = writableDatabase
        db.beginTransactionNonExclusive()
        try {
            val cv = ContentValues()
            for ((k, v) in entries) {
                cv.clear()
                cv.put("k", k)
                cv.put("v", v)
                db.insertWithOnConflict("service_state", null, cv, SQLiteDatabase.CONFLICT_REPLACE)
            }
            db.setTransactionSuccessful()
        } finally {
            db.endTransaction()
        }
    }

    @Synchronized
    fun removeState(vararg keys: String) {
        if (keys.isEmpty()) return
        val placeholders = keys.joinToString(",") { "?" }
        writableDatabase.delete("service_state", "k IN ($placeholders)", keys)
    }

    @Synchronized
    fun getState(key: String): String? {
        readableDatabase.rawQuery("SELECT v FROM service_state WHERE k = ?", arrayOf(key)).use { c ->
            return if (c.moveToFirst()) c.getString(0) else null
        }
    }

    @Synchronized
    fun getAllState(): Map<String, String> {
        val map = mutableMapOf<String, String>()
        readableDatabase.rawQuery("SELECT k, v FROM service_state", null).use { c ->
            while (c.moveToNext()) {
                map[c.getString(0)] = c.getString(1)
            }
        }
        return map
    }

    fun isTrackingEnabled(fallback: Boolean): Boolean {
        return when (getState("tracking_enabled")) {
            "1" -> true
            "0" -> false
            else -> fallback
        }
    }

    fun getIntervalSec(fallback: Int): Int {
        return getState("interval_sec")?.toIntOrNull()?.coerceIn(5, 3600) ?: fallback.coerceIn(5, 3600)
    }

    private fun queryCount(): Int {
        readableDatabase.rawQuery("SELECT COUNT(*) FROM pending_locations", null).use { c ->
            return if (c.moveToFirst()) c.getInt(0) else 0
        }
    }

    companion object {
        private const val MAX_QUEUE_SIZE = 15_000

        @Volatile
        private var INSTANCE: TrackerDatabase? = null

        fun getInstance(context: Context): TrackerDatabase {
            return INSTANCE ?: synchronized(this) {
                INSTANCE ?: TrackerDatabase(context).also { INSTANCE = it }
            }
        }
    }
}
