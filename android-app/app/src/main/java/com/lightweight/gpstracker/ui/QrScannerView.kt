package com.lightweight.gpstracker.ui

import android.content.Context
import android.graphics.Color
import android.graphics.drawable.GradientDrawable
import android.view.Gravity
import android.widget.Button
import android.widget.FrameLayout
import com.google.zxing.BarcodeFormat
import com.google.zxing.ResultPoint
import com.journeyapps.barcodescanner.BarcodeCallback
import com.journeyapps.barcodescanner.BarcodeResult
import com.journeyapps.barcodescanner.DecoratedBarcodeView
import com.journeyapps.barcodescanner.DefaultDecoderFactory
import java.util.concurrent.atomic.AtomicBoolean

class QrScannerView(
    context: Context,
    lang: String = "en",
    private val onScanned: (String) -> Unit,
    private val onCancel: () -> Unit,
) : FrameLayout(context) {

    private val detected = AtomicBoolean(false)
    private val barcodeView: DecoratedBarcodeView

    init {
        setBackgroundColor(Color.BLACK)

        val statusPrompt = when (lang) {
            "ru" -> "Наведите камеру на QR-код регистрации"
            "es" -> "Apunta la cámara al código QR de registro"
            else -> "Point camera at registration QR code"
        }
        val cancelLabel = when (lang) {
            "ru" -> "Отмена"
            "es" -> "Cancelar"
            else -> "Cancel"
        }

        barcodeView = DecoratedBarcodeView(context).apply {
            setStatusText(statusPrompt)
            barcodeView.decoderFactory = DefaultDecoderFactory(listOf(BarcodeFormat.QR_CODE))
            decodeSingle(object : BarcodeCallback {
                override fun barcodeResult(result: BarcodeResult) {
                    val code = result.text?.trim()
                    if (!code.isNullOrBlank() && detected.compareAndSet(false, true)) {
                        pause()
                        post { onScanned(code) }
                    }
                }

                override fun possibleResultPoints(resultPoints: List<ResultPoint>) = Unit
            })
        }

        addView(
            barcodeView,
            LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT),
        )

        val density = resources.displayMetrics.density
        val padH = (24 * density).toInt()
        val padV = (12 * density).toInt()
        val marginBottom = (28 * density).toInt()

        val cancelButton = Button(context).apply {
            text = cancelLabel
            setTextColor(Color.WHITE)
            isAllCaps = false
            textSize = 16f
            setPadding(padH, padV, padH, padV)
            background = GradientDrawable().apply {
                setColor(0xFF1E293B.toInt())
                cornerRadius = 12 * density
            }
            setOnClickListener {
                stopScan()
                onCancel()
            }
        }

        val btnParams = LayoutParams(
            LayoutParams.WRAP_CONTENT,
            LayoutParams.WRAP_CONTENT,
            Gravity.BOTTOM or Gravity.CENTER_HORIZONTAL,
        ).apply {
            bottomMargin = marginBottom
        }
        addView(cancelButton, btnParams)
    }

    fun startScan() {
        detected.set(false)
        barcodeView.resume()
    }

    fun stopScan() {
        barcodeView.pause()
    }
}
