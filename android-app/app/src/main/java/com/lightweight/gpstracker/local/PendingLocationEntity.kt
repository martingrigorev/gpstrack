package com.lightweight.gpstracker.local

data class PendingLocationEntity(
    val id: Long = 0L,
    val lat: Double,
    val lng: Double,
    val accuracy: Float?,
    val altitude: Double?,
    val speed: Float?,
    val bearing: Float?,
    val battery: Int?,
    val charging: Boolean?,
    val recordedAt: Long,
)
