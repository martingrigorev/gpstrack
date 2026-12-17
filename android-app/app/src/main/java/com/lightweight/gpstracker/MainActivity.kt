package com.lightweight.gpstracker

import android.Manifest
import android.annotation.SuppressLint
import android.app.AlertDialog
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.PowerManager
import android.provider.Settings
import android.text.InputType
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.webkit.CookieManager
import android.webkit.GeolocationPermissions
import android.webkit.JavascriptInterface
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Button
import android.widget.EditText
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.ProgressBar
import android.widget.TextView
import android.widget.Toast
import androidx.activity.ComponentActivity
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.core.content.ContextCompat
import androidx.core.view.WindowCompat
import androidx.lifecycle.lifecycleScope
import com.lightweight.gpstracker.local.SecureConfigStore
import com.lightweight.gpstracker.local.TrackerDatabase
import com.lightweight.gpstracker.network.TrackerApiClient
import com.lightweight.gpstracker.service.LocationTrackingService
import com.lightweight.gpstracker.ui.QrScannerView
import com.lightweight.gpstracker.worker.LocationSyncWorker
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.json.JSONObject

class MainActivity : ComponentActivity() {
    private lateinit var store: SecureConfigStore
    private lateinit var db: TrackerDatabase
    private val apiClient = TrackerApiClient()

    private lateinit var rootFrame: FrameLayout
    private lateinit var webView: WebView
    private lateinit var progressBar: ProgressBar

    private lateinit var setupOverlay: LinearLayout
    private lateinit var setupCard: LinearLayout
    private lateinit var setupTitle: TextView
    private lateinit var setupHint: TextView
    private lateinit var setupUrlInput: EditText
    private lateinit var setupTokenInput: EditText
    private lateinit var setupErrText: TextView
    private lateinit var setupScanBtn: Button
    private lateinit var setupConnectBtn: Button
    private val setupLangButtons = mutableMapOf<String, Button>()

    private lateinit var errorOverlay: LinearLayout
    private lateinit var errorCard: LinearLayout
    private lateinit var errorTitleText: TextView
    private lateinit var errorDetailText: TextView
    private lateinit var errorRetryBtn: Button
    private lateinit var errorChangeUrlBtn: Button
    private val errorLangButtons = mutableMapOf<String, Button>()

    private var qrScannerView: QrScannerView? = null
    private var loadedUrl: String? = null
    @Volatile private var queueCount = 0
    @Volatile private var registering = false
    @Volatile private var lastErrorDesc: String = ""
    @Volatile private var cachedStatusJson: String = "{}"
    @Volatile private var lastPushedStatusJson: String = ""

    private data class NativeStrings(
        val appTitle: String,
        val setupHint: String,
        val scanQr: String,
        val serverUrlHint: String,
        val tokenHint: String,
        val openMap: String,
        val connecting: String,
        val invalidUrl: String,
        val errTitle: String,
        val errDetailDesc: (String) -> String,
        val errNoConnection: String,
        val retry: String,
        val changeServer: String,
        val dialogServerTitle: String,
        val dialogServerMsg: String,
        val dialogOpen: String,
        val dialogCancel: String,
        val badServerToast: String,
        val needLocationPerm: String,
        val cameraToast: String,
        val cameraDenied: String,
        val pairFirst: String,
        val bgDialogTitle: String,
        val bgDialogMsg: (String) -> String,
        val bgDialogAllow: String,
        val connectedStatus: String,
        val deviceConnected: (String) -> String,
        val deviceConnectErr: String,
    )

    private fun stringsFor(lang: String): NativeStrings = when (lang) {
        "ru" -> NativeStrings(
            appTitle = "GpsTrack",
            setupHint = "Сканируйте QR или введите URL сервера",
            scanQr = "Сканировать QR",
            serverUrlHint = "URL сервера (https://...)",
            tokenHint = "Токен устройства (опционально)",
            openMap = "Открыть",
            connecting = "Подключение...",
            invalidUrl = "Нужен URL с http:// или https://",
            errTitle = "Нет подключения",
            errDetailDesc = { d -> d },
            errNoConnection = "Сервер недоступен",
            retry = "Повторить",
            changeServer = "Адрес сервера",
            dialogServerTitle = "Адрес сервера",
            dialogServerMsg = "URL сервера (http:// или https://):",
            dialogOpen = "Открыть",
            dialogCancel = "Отмена",
            badServerToast = "Некорректный URL",
            needLocationPerm = "Требуется разрешение на геолокацию",
            cameraToast = "Разрешите доступ к камере",
            cameraDenied = "Нет доступа к камере",
            pairFirst = "Сначала привяжите устройство",
            bgDialogTitle = "Фоновая геолокация",
            bgDialogMsg = { url -> "Передача GPS на $url в фоне." },
            bgDialogAllow = "Разрешить",
            connectedStatus = "Подключено",
            deviceConnected = { name -> "Подключено: $name" },
            deviceConnectErr = "Ошибка подключения",
        )
        "es" -> NativeStrings(
            appTitle = "GpsTrack",
            setupHint = "Escanea QR o introduce la URL",
            scanQr = "Escanear QR",
            serverUrlHint = "URL del servidor (https://...)",
            tokenHint = "Token (opcional)",
            openMap = "Abrir",
            connecting = "Conectando...",
            invalidUrl = "URL debe iniciar con http:// o https://",
            errTitle = "Sin conexión",
            errDetailDesc = { d -> d },
            errNoConnection = "Servidor no disponible",
            retry = "Reintentar",
            changeServer = "Cambiar URL",
            dialogServerTitle = "URL del servidor",
            dialogServerMsg = "Dirección http:// o https://:",
            dialogOpen = "Abrir",
            dialogCancel = "Cancelar",
            badServerToast = "URL no válida",
            needLocationPerm = "Se requiere permiso de ubicación",
            cameraToast = "Concede acceso a la cámara",
            cameraDenied = "Cámara denegada",
            pairFirst = "Vincula el dispositivo primero",
            bgDialogTitle = "Ubicación en segundo plano",
            bgDialogMsg = { url -> "Envío GPS a $url en segundo plano." },
            bgDialogAllow = "Permitir",
            connectedStatus = "Conectado",
            deviceConnected = { name -> "Conectado: $name" },
            deviceConnectErr = "Error de conexión",
        )
        else -> NativeStrings(
            appTitle = "GpsTrack",
            setupHint = "Scan QR or enter server URL",
            scanQr = "Scan QR",
            serverUrlHint = "Server URL (https://...)",
            tokenHint = "Device token (optional)",
            openMap = "Open",
            connecting = "Connecting...",
            invalidUrl = "Enter http:// or https:// URL",
            errTitle = "Connection failed",
            errDetailDesc = { d -> d },
            errNoConnection = "Server unreachable",
            retry = "Retry",
            changeServer = "Server URL",
            dialogServerTitle = "Server URL",
            dialogServerMsg = "Enter http:// or https:// URL:",
            dialogOpen = "Open",
            dialogCancel = "Cancel",
            badServerToast = "Invalid URL",
            needLocationPerm = "Location permission required",
            cameraToast = "Allow camera access",
            cameraDenied = "Camera denied",
            pairFirst = "Pair device first",
            bgDialogTitle = "Background location",
            bgDialogMsg = { url -> "Send GPS to $url in background." },
            bgDialogAllow = "Allow",
            connectedStatus = "Connected",
            deviceConnected = { name -> "Connected: $name" },
            deviceConnectErr = "Connection failed",
        )
    }

    private val bgPermissionLauncher = registerForActivityResult(
        ActivityResultContracts.RequestPermission(),
    ) { _ ->
        store.backgroundConsentGranted = true
        store.trackingEnabled = true
        lifecycleScope.launch(Dispatchers.IO) {
            store.syncConfigToDb(db)
            withContext(Dispatchers.Main) {
                LocationTrackingService.start(this@MainActivity, store, forceInitial = true)
            }
            refreshStatusSnapshot(forcePush = true)
        }
    }

    private val fgPermissionsLauncher = registerForActivityResult(
        ActivityResultContracts.RequestMultiplePermissions(),
    ) { grants ->
        val locOk = grants[Manifest.permission.ACCESS_FINE_LOCATION] == true ||
            grants[Manifest.permission.ACCESS_COARSE_LOCATION] == true
        val s = stringsFor(store.language)
        if (!locOk) {
            pushMessageToWeb(false, s.needLocationPerm)
            refreshStatusAsync(forcePush = true)
            return@registerForActivityResult
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q &&
            ContextCompat.checkSelfPermission(this, Manifest.permission.ACCESS_BACKGROUND_LOCATION) !=
            PackageManager.PERMISSION_GRANTED
        ) {
            bgPermissionLauncher.launch(Manifest.permission.ACCESS_BACKGROUND_LOCATION)
        } else {
            store.backgroundConsentGranted = true
            store.trackingEnabled = true
            lifecycleScope.launch(Dispatchers.IO) {
                store.syncConfigToDb(db)
                withContext(Dispatchers.Main) {
                    LocationTrackingService.start(this@MainActivity, store, forceInitial = true)
                }
                refreshStatusSnapshot(forcePush = true)
            }
        }
    }

    private val cameraPermissionLauncher = registerForActivityResult(
        ActivityResultContracts.RequestPermission(),
    ) { granted ->
        val s = stringsFor(store.language)
        if (granted) {
            openQrScannerInternal()
        } else {
            Toast.makeText(this, s.cameraToast, Toast.LENGTH_LONG).show()
            pushMessageToWeb(false, s.cameraDenied)
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        store = SecureConfigStore(this)
        db = TrackerDatabase.getInstance(this)
        cachedStatusJson = buildStatusJsonSyncFromStoreOnly()

        buildUnifiedUi()
        applyNativeLanguage(store.language)
        applyNativeTypography(store.fontFamily, store.fontSize)
        applyNativeTheme(store.themeId, store.themeIsDark, store.themeColorHex)
        handleIncomingUri(intent?.data)
        refreshScreenState(forceReload = false)

        onBackPressedDispatcher.addCallback(
            this,
            object : OnBackPressedCallback(true) {
                override fun handleOnBackPressed() {
                    if (qrScannerView != null) {
                        closeQrScanner()
                        return
                    }
                    if (webView.canGoBack()) {
                        webView.goBack()
                        return
                    }
                    isEnabled = false
                    onBackPressedDispatcher.onBackPressed()
                }
            },
        )

        lifecycleScope.launch(Dispatchers.IO) {
            store.syncConfigToDb(db)
            refreshStatusSnapshot(forcePush = true)
        }

        lifecycleScope.launch {
            db.observeCount().collect { count ->
                queueCount = count
                refreshStatusAsync(forcePush = false)
            }
        }

        lifecycleScope.launch {
            while (isActive) {
                if (store.isRegistered() && qrScannerView == null) {
                    refreshStatusSnapshot(forcePush = false)
                }
                delay(4000L)
            }
        }
    }

    override fun onResume() {
        super.onResume()
        qrScannerView?.startScan()
        webView.onResume()
        refreshStatusAsync(forcePush = true)
    }

    override fun onPause() {
        qrScannerView?.stopScan()
        webView.onPause()
        runCatching { CookieManager.getInstance().flush() }
        super.onPause()
    }

    override fun onDestroy() {
        runCatching { CookieManager.getInstance().flush() }
        runCatching { webView.removeJavascriptInterface("AndroidTracker") }
        webView.webChromeClient = null
        webView.webViewClient = WebViewClient()
        webView.stopLoading()
        (webView.parent as? ViewGroup)?.removeView(webView)
        webView.destroy()
        super.onDestroy()
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        handleIncomingUri(intent.data)
    }

    private fun dp(value: Int): Int = (value * resources.displayMetrics.density).toInt()

    private fun roundedBg(fillColor: Int, strokeColor: Int? = null, radiusDp: Int = 12): GradientDrawable {
        return GradientDrawable().apply {
            setColor(fillColor)
            cornerRadius = dp(radiusDp).toFloat()
            if (strokeColor != null) {
                setStroke(dp(1), strokeColor)
            }
        }
    }

    private fun buildLanguageBar(targetMap: MutableMap<String, Button>): LinearLayout {
        val bar = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.END
            layoutParams = marginBottom(dp(10))
        }
        listOf("en" to "ENG", "ru" to "RUS", "es" to "ESP").forEachIndexed { idx, (langId, label) ->
            val btn = Button(this).apply {
                text = label
                isAllCaps = false
                textSize = 12f
                setTypeface(Typeface.SANS_SERIF, Typeface.BOLD)
                setPadding(dp(10), dp(4), dp(10), dp(4))
                minimumHeight = 0
                minHeight = dp(32)
                minimumWidth = 0
                minWidth = dp(48)
                setOnClickListener {
                    applyNativeLanguage(langId)
                    applyNativeTheme(store.themeId, store.themeIsDark, store.themeColorHex)
                    refreshStatusAsync(forcePush = true)
                }
            }
            val lp = LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT,
                ViewGroup.LayoutParams.WRAP_CONTENT,
            ).apply {
                if (idx > 0) marginStart = dp(6)
            }
            targetMap[langId] = btn
            bar.addView(btn, lp)
        }
        return bar
    }

    @SuppressLint("SetJavaScriptEnabled")
    private fun buildUnifiedUi() {
        rootFrame = FrameLayout(this).apply {
            layoutParams = ViewGroup.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT,
            )
        }

        webView = WebView(this).apply {
            layoutParams = FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT,
            )
            setLayerType(View.LAYER_TYPE_HARDWARE, null)

            CookieManager.getInstance().setAcceptCookie(true)
            CookieManager.getInstance().setAcceptThirdPartyCookies(this, true)

            settings.apply {
                javaScriptEnabled = true
                domStorageEnabled = true
                databaseEnabled = true
                cacheMode = WebSettings.LOAD_DEFAULT
                useWideViewPort = true
                loadWithOverviewMode = true
                setSupportZoom(true)
                builtInZoomControls = true
                displayZoomControls = false
                mixedContentMode = WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE
                mediaPlaybackRequiresUserGesture = false
                textZoom = resolveTextZoom(store.fontSize)
            }

            addJavascriptInterface(AndroidTrackerBridge(), "AndroidTracker")

            webChromeClient = object : WebChromeClient() {
                override fun onProgressChanged(view: WebView?, newProgress: Int) {
                    progressBar.progress = newProgress
                    progressBar.visibility = if (newProgress in 1..99) View.VISIBLE else View.GONE
                }

                override fun onGeolocationPermissionsShowPrompt(
                    origin: String?,
                    callback: GeolocationPermissions.Callback?,
                ) {
                    callback?.invoke(origin, hasFineOrCoarseLocation(), false)
                }
            }

            webViewClient = object : WebViewClient() {
                override fun shouldOverrideUrlLoading(view: WebView?, request: WebResourceRequest?): Boolean {
                    val uri = request?.url ?: return false
                    val scheme = uri.scheme?.lowercase().orEmpty()
                    if (scheme == "gpstracker" && uri.host == "register") {
                        handleIncomingUri(uri)
                        return true
                    }
                    if (scheme == "http" || scheme == "https") {
                        return false
                    }
                    runCatching { startActivity(Intent(Intent.ACTION_VIEW, uri)) }
                    return true
                }

                override fun onPageFinished(view: WebView?, url: String?) {
                    progressBar.visibility = View.GONE
                    errorOverlay.visibility = View.GONE
                    runCatching { CookieManager.getInstance().flush() }
                    refreshStatusAsync(forcePush = true)
                    super.onPageFinished(view, url)
                }

                override fun onReceivedError(
                    view: WebView?,
                    request: WebResourceRequest?,
                    error: WebResourceError?,
                ) {
                    if (request?.isForMainFrame == true) {
                        val desc = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                            error?.description?.toString().orEmpty()
                        } else {
                            ""
                        }
                        lastErrorDesc = desc
                        val s = stringsFor(store.language)
                        errorDetailText.text = if (desc.isNotBlank()) s.errDetailDesc(desc) else s.errNoConnection
                        errorOverlay.visibility = View.VISIBLE
                    }
                }
            }

            setDownloadListener { url, _, _, _, _ ->
                val uri = runCatching { Uri.parse(url) }.getOrNull() ?: return@setDownloadListener
                if (uri.scheme?.lowercase() in listOf("http", "https")) {
                    runCatching { startActivity(Intent(Intent.ACTION_VIEW, uri)) }
                }
            }
        }
        rootFrame.addView(webView)

        progressBar = ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal).apply {
            max = 100
            visibility = View.GONE
            layoutParams = FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(3))
        }
        rootFrame.addView(progressBar)

        setupOverlay = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER
            setPadding(dp(20), dp(20), dp(20), dp(20))
            visibility = View.GONE
        }
        setupCard = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(20), dp(20), dp(20), dp(20))
        }
        val setupLangRow = buildLanguageBar(setupLangButtons)
        setupTitle = TextView(this).apply {
            textSize = 20f
            setTypeface(Typeface.SANS_SERIF, Typeface.BOLD)
        }
        setupHint = TextView(this).apply {
            textSize = 13.5f
            setTypeface(Typeface.SANS_SERIF, Typeface.NORMAL)
        }
        setupScanBtn = Button(this).apply {
            isAllCaps = false
            textSize = 14f
            setTypeface(Typeface.SANS_SERIF, Typeface.BOLD)
            setPadding(dp(14), dp(11), dp(14), dp(11))
            setOnClickListener { requestQrScanner() }
        }
        setupUrlInput = EditText(this).apply {
            inputType = InputType.TYPE_TEXT_VARIATION_URI
            isSingleLine = true
            textSize = 14f
            setTypeface(Typeface.SANS_SERIF, Typeface.NORMAL)
            setPadding(dp(12), dp(10), dp(12), dp(10))
        }
        setupTokenInput = EditText(this).apply {
            inputType = InputType.TYPE_CLASS_TEXT
            isSingleLine = true
            textSize = 14f
            setTypeface(Typeface.SANS_SERIF, Typeface.NORMAL)
            setPadding(dp(12), dp(10), dp(12), dp(10))
        }
        setupErrText = TextView(this).apply {
            textSize = 12.5f
            setTextColor(0xFFDC2626.toInt())
            visibility = View.GONE
        }
        setupConnectBtn = Button(this).apply {
            isAllCaps = false
            textSize = 14f
            setTypeface(Typeface.SANS_SERIF, Typeface.BOLD)
            setPadding(dp(14), dp(11), dp(14), dp(11))
            setOnClickListener { submitFirstRunSetup() }
        }

        setupCard.addView(setupLangRow)
        setupCard.addView(setupTitle, marginBottom(dp(4)))
        setupCard.addView(setupHint, marginBottom(dp(14)))
        setupCard.addView(setupScanBtn, marginBottom(dp(12)))
        setupCard.addView(setupUrlInput, marginBottom(dp(8)))
        setupCard.addView(setupTokenInput, marginBottom(dp(8)))
        setupCard.addView(setupErrText, marginBottom(dp(8)))
        setupCard.addView(setupConnectBtn)
        setupOverlay.addView(
            setupCard,
            LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT),
        )
        rootFrame.addView(
            setupOverlay,
            FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT),
        )

        errorOverlay = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER
            setPadding(dp(20), dp(20), dp(20), dp(20))
            visibility = View.GONE
        }
        errorCard = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(20), dp(20), dp(20), dp(20))
        }
        val errLangRow = buildLanguageBar(errorLangButtons)
        errorTitleText = TextView(this).apply {
            textSize = 19f
            setTypeface(Typeface.SANS_SERIF, Typeface.BOLD)
        }
        errorDetailText = TextView(this).apply {
            textSize = 13.5f
            setTypeface(Typeface.SANS_SERIF, Typeface.NORMAL)
        }
        errorRetryBtn = Button(this).apply {
            isAllCaps = false
            textSize = 14f
            setTypeface(Typeface.SANS_SERIF, Typeface.BOLD)
            setPadding(dp(14), dp(11), dp(14), dp(11))
            setOnClickListener {
                errorOverlay.visibility = View.GONE
                refreshScreenState(forceReload = true)
            }
        }
        errorChangeUrlBtn = Button(this).apply {
            isAllCaps = false
            textSize = 14f
            setTypeface(Typeface.SANS_SERIF, Typeface.BOLD)
            setPadding(dp(14), dp(11), dp(14), dp(11))
            setOnClickListener { showEditServerDialog() }
        }
        errorCard.addView(errLangRow)
        errorCard.addView(errorTitleText, marginBottom(dp(6)))
        errorCard.addView(errorDetailText, marginBottom(dp(14)))
        errorCard.addView(errorRetryBtn, marginBottom(dp(8)))
        errorCard.addView(errorChangeUrlBtn)
        errorOverlay.addView(
            errorCard,
            LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT),
        )
        rootFrame.addView(
            errorOverlay,
            FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT),
        )

        setContentView(rootFrame)
    }

    private fun resolveTextZoom(sizeId: String): Int = when (sizeId) {
        "medium" -> 108
        "large" -> 118
        "xlarge" -> 128
        else -> 95
    }

    private fun resolveNativeScale(sizeId: String): Float = when (sizeId) {
        "medium" -> 1.06f
        "large" -> 1.14f
        "xlarge" -> 1.24f
        else -> 0.94f
    }

    private fun applyNativeLanguage(langId: String) {
        store.language = langId
        lifecycleScope.launch(Dispatchers.IO) {
            db.setState("language", store.language)
        }
        val s = stringsFor(store.language)
        runOnUiThread {
            setupTitle.text = s.appTitle
            setupHint.text = s.setupHint
            setupScanBtn.text = s.scanQr
            setupUrlInput.hint = s.serverUrlHint
            setupTokenInput.hint = s.tokenHint
            setupConnectBtn.text = if (registering) s.connecting else s.openMap
            errorTitleText.text = s.errTitle
            errorDetailText.text = if (lastErrorDesc.isNotBlank()) s.errDetailDesc(lastErrorDesc) else s.errNoConnection
            errorRetryBtn.text = s.retry
            errorChangeUrlBtn.text = s.changeServer
        }
    }

    private fun applyNativeTypography(fontFamily: String, fontSize: String) {
        store.fontFamily = fontFamily
        store.fontSize = fontSize
        val scale = resolveNativeScale(store.fontSize)
        val zoom = resolveTextZoom(store.fontSize)

        runOnUiThread {
            runCatching { webView.settings.textZoom = zoom }
            setupTitle.textSize = 20f * scale
            setupHint.textSize = 13.5f * scale
            setupScanBtn.textSize = 14f * scale
            setupUrlInput.textSize = 14f * scale
            setupTokenInput.textSize = 14f * scale
            setupErrText.textSize = 12.5f * scale
            setupConnectBtn.textSize = 14f * scale
            errorTitleText.textSize = 19f * scale
            errorDetailText.textSize = 13.5f * scale
            errorRetryBtn.textSize = 14f * scale
            errorChangeUrlBtn.textSize = 14f * scale
        }
    }

    private fun marginBottom(px: Int): LinearLayout.LayoutParams {
        return LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            ViewGroup.LayoutParams.WRAP_CONTENT,
        ).apply { bottomMargin = px }
    }

    private fun normalizeHttpUrl(raw: String): String? {
        val trimmed = raw.trim().trimEnd('/')
        if (trimmed.isBlank()) return null
        val uri = runCatching { Uri.parse(trimmed) }.getOrNull() ?: return null
        val scheme = uri.scheme?.lowercase()
        if (scheme != "http" && scheme != "https") return null
        if (uri.host.isNullOrBlank()) return null
        return trimmed
    }

    private fun submitFirstRunSetup() {
        val url = normalizeHttpUrl(setupUrlInput.text?.toString().orEmpty())
        val s = stringsFor(store.language)
        if (url == null) {
            setupErrText.text = s.invalidUrl
            setupErrText.visibility = View.VISIBLE
            return
        }
        setupErrText.visibility = View.GONE
        store.webPanelUrl = url
        val token = setupTokenInput.text?.toString()?.trim().orEmpty()
        if (token.isNotBlank()) {
            registerDeviceAsync(url, token, "")
        } else {
            refreshScreenState(forceReload = true)
        }
    }

    private fun refreshScreenState(forceReload: Boolean) {
        val panelUrl = normalizeHttpUrl(store.effectivePanelUrl())
        if (panelUrl == null) {
            setupOverlay.visibility = View.VISIBLE
            errorOverlay.visibility = View.GONE
            return
        }
        setupOverlay.visibility = View.GONE
        errorOverlay.visibility = View.GONE
        if (forceReload || loadedUrl != panelUrl || webView.url.isNullOrBlank()) {
            loadedUrl = panelUrl
            webView.loadUrl(panelUrl)
        }
    }

    private fun showEditServerDialog() {
        val s = stringsFor(store.language)
        val input = EditText(this).apply {
            hint = "https://gps.example.com"
            inputType = InputType.TYPE_TEXT_VARIATION_URI
            isSingleLine = true
            setText(store.effectivePanelUrl())
        }
        val box = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(20), dp(10), dp(20), dp(4))
            addView(input)
        }
        AlertDialog.Builder(this)
            .setTitle(s.dialogServerTitle)
            .setMessage(s.dialogServerMsg)
            .setView(box)
            .setPositiveButton(s.dialogOpen) { _, _ ->
                val normalized = normalizeHttpUrl(input.text?.toString().orEmpty())
                if (normalized == null) {
                    Toast.makeText(this, s.badServerToast, Toast.LENGTH_SHORT).show()
                } else {
                    store.webPanelUrl = normalized
                    refreshScreenState(forceReload = true)
                }
            }
            .setNegativeButton(s.dialogCancel, null)
            .show()
    }

    private fun handleIncomingUri(uri: Uri?) {
        if (uri == null || uri.scheme != "gpstracker") return
        val srv = uri.getQueryParameter("server")?.trim().orEmpty()
        val tok = uri.getQueryParameter("token")?.trim().orEmpty()
        val label = uri.getQueryParameter("label")?.trim().orEmpty()

        val normSrv = normalizeHttpUrl(srv)
        if (normSrv != null) {
            store.webPanelUrl = normSrv
            setupUrlInput.setText(normSrv)
        }
        if (tok.isNotBlank()) {
            setupTokenInput.setText(tok)
        }
        if (normSrv != null && tok.isNotBlank()) {
            registerDeviceAsync(normSrv, tok, label)
        } else {
            refreshScreenState(forceReload = false)
        }
    }

    private fun handleScannedQr(raw: String) {
        val uri = runCatching { Uri.parse(raw.trim()) }.getOrNull()
        if (uri != null && uri.scheme == "gpstracker") {
            val srv = uri.getQueryParameter("server")?.trim().orEmpty()
            val tok = uri.getQueryParameter("token")?.trim().orEmpty()
            val label = uri.getQueryParameter("label")?.trim().orEmpty()
            val normSrv = normalizeHttpUrl(srv)
            if (normSrv != null) {
                store.webPanelUrl = normSrv
                setupUrlInput.setText(normSrv)
            }
            if (tok.isNotBlank()) {
                setupTokenInput.setText(tok)
            }
            val qrJson = JSONObject().apply {
                put("serverUrl", normSrv ?: srv)
                put("token", tok)
                put("label", label)
                put("raw", raw.trim())
            }.toString()
            evalJs("window.__onAndroidTrackerQr && window.__onAndroidTrackerQr($qrJson);")

            val targetServer = normSrv ?: normalizeHttpUrl(store.effectivePanelUrl())
            if (targetServer != null && tok.isNotBlank()) {
                registerDeviceAsync(targetServer, tok, label)
            }
        } else {
            val clean = raw.trim()
            setupTokenInput.setText(clean)
            val qrJson = JSONObject().apply {
                put("token", clean)
                put("raw", clean)
            }.toString()
            evalJs("window.__onAndroidTrackerQr && window.__onAndroidTrackerQr($qrJson);")
            val targetServer = normalizeHttpUrl(store.effectivePanelUrl())
            if (targetServer != null && clean.length >= 16) {
                registerDeviceAsync(targetServer, clean, "")
            }
        }
    }

    private fun registerDeviceAsync(serverUrl: String, token: String, deviceName: String) {
        if (registering) return
        val s = stringsFor(store.language)
        val cleanServer = normalizeHttpUrl(serverUrl) ?: run {
            setupErrText.text = s.badServerToast
            setupErrText.visibility = View.VISIBLE
            pushMessageToWeb(false, s.badServerToast)
            return
        }

        registering = true
        setupConnectBtn.isEnabled = false
        setupConnectBtn.text = s.connecting

        lifecycleScope.launch {
            val res = withContext(Dispatchers.IO) {
                apiClient.registerDevice(cleanServer, token, deviceName)
            }
            val sAfter = stringsFor(store.language)
            registering = false
            setupConnectBtn.isEnabled = true
            setupConnectBtn.text = sAfter.openMap

            res.onSuccess { info ->
                store.serverUrl = cleanServer
                if (store.webPanelUrl.isBlank()) {
                    store.webPanelUrl = cleanServer
                }
                store.deviceId = info.deviceId
                store.deviceName = info.deviceName
                store.deviceToken = info.deviceToken
                store.intervalSec = info.intervalSec
                store.connectionStatus = sAfter.connectedStatus

                withContext(Dispatchers.IO) {
                    store.syncConfigToDb(db)
                    db.setState("connection_status", sAfter.connectedStatus)
                }

                setupErrText.visibility = View.GONE
                refreshScreenState(forceReload = false)
                pushMessageToWeb(true, sAfter.deviceConnected(info.deviceName))
                refreshStatusSnapshot(forcePush = true)
            }.onFailure { err ->
                val msg = err.message ?: sAfter.deviceConnectErr
                setupErrText.text = msg
                setupErrText.visibility = View.VISIBLE
                pushMessageToWeb(false, msg)
                refreshStatusSnapshot(forcePush = true)
            }
        }
    }

    private fun requestQrScanner() {
        if (ContextCompat.checkSelfPermission(this, Manifest.permission.CAMERA) ==
            PackageManager.PERMISSION_GRANTED
        ) {
            openQrScannerInternal()
        } else {
            cameraPermissionLauncher.launch(Manifest.permission.CAMERA)
        }
    }

    private fun openQrScannerInternal() {
        val scanner = QrScannerView(
            context = this,
            lang = store.language,
            onScanned = { code ->
                closeQrScanner()
                handleScannedQr(code)
            },
            onCancel = {
                closeQrScanner()
            },
        )
        qrScannerView = scanner
        setContentView(scanner)
        scanner.startScan()
    }

    private fun closeQrScanner() {
        qrScannerView?.stopScan()
        qrScannerView = null
        setContentView(rootFrame)
        refreshStatusAsync(forcePush = true)
    }

    private fun startTrackingFlow() {
        val s = stringsFor(store.language)
        if (!store.isRegistered()) {
            pushMessageToWeb(false, s.pairFirst)
            return
        }
        if (!store.backgroundConsentGranted) {
            AlertDialog.Builder(this)
                .setTitle(s.bgDialogTitle)
                .setMessage(s.bgDialogMsg(store.serverUrl))
                .setPositiveButton(s.bgDialogAllow) { _, _ ->
                    store.backgroundConsentGranted = true
                    startTrackingFlow()
                }
                .setNegativeButton(s.dialogCancel, null)
                .show()
            return
        }

        val perms = mutableListOf(
            Manifest.permission.ACCESS_FINE_LOCATION,
            Manifest.permission.ACCESS_COARSE_LOCATION,
        )
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            perms.add(Manifest.permission.POST_NOTIFICATIONS)
        }
        fgPermissionsLauncher.launch(perms.toTypedArray())
    }

    private fun requestPermissionsFlow() {
        val perms = mutableListOf(
            Manifest.permission.ACCESS_FINE_LOCATION,
            Manifest.permission.ACCESS_COARSE_LOCATION,
        )
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            perms.add(Manifest.permission.POST_NOTIFICATIONS)
        }
        fgPermissionsLauncher.launch(perms.toTypedArray())
    }

    private fun requestIgnoreBatteryOptimizations() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) return
        val pm = getSystemService(Context.POWER_SERVICE) as? PowerManager
        val alreadyIgnoring = pm?.isIgnoringBatteryOptimizations(packageName) == true
        val intent = if (!alreadyIgnoring) {
            Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS).apply {
                data = Uri.parse("package:$packageName")
            }
        } else {
            Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS)
        }
        runCatching { startActivity(intent) }.onFailure {
            runCatching { startActivity(Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS)) }
        }
    }

    private fun openVendorAutostartSettings() {
        val mfg = Build.MANUFACTURER.lowercase()
        val candidates = mutableListOf<Intent>()
        when {
            mfg.contains("xiaomi") || mfg.contains("redmi") || mfg.contains("poco") -> {
                candidates.add(
                    Intent().setComponent(
                        ComponentName(
                            "com.miui.securitycenter",
                            "com.miui.permcenter.autostart.AutoStartManagementActivity",
                        ),
                    ),
                )
            }
            mfg.contains("huawei") || mfg.contains("honor") -> {
                candidates.add(
                    Intent().setComponent(
                        ComponentName(
                            "com.huawei.systemmanager",
                            "com.huawei.systemmanager.startupmgr.ui.StartupNormalAppListActivity",
                        ),
                    ),
                )
                candidates.add(
                    Intent().setComponent(
                        ComponentName(
                            "com.huawei.systemmanager",
                            "com.huawei.systemmanager.appcontrol.activity.StartupAppControlActivity",
                        ),
                    ),
                )
            }
            mfg.contains("oppo") || mfg.contains("realme") || mfg.contains("oneplus") -> {
                candidates.add(
                    Intent().setComponent(
                        ComponentName(
                            "com.coloros.safecenter",
                            "com.coloros.safecenter.permission.startup.StartupAppListActivity",
                        ),
                    ),
                )
                candidates.add(
                    Intent().setComponent(
                        ComponentName(
                            "com.oplus.battery",
                            "com.oplus.powermanager.fuelgaue.PowerConsumptionActivity",
                        ),
                    ),
                )
            }
            mfg.contains("vivo") -> {
                candidates.add(
                    Intent().setComponent(
                        ComponentName(
                            "com.iqoo.secure",
                            "com.iqoo.secure.ui.phoneoptimize.AddWhiteListActivity",
                        ),
                    ),
                )
            }
            mfg.contains("samsung") -> {
                candidates.add(
                    Intent().setComponent(
                        ComponentName(
                            "com.samsung.android.lool",
                            "com.samsung.android.sm.battery.ui.BatteryActivity",
                        ),
                    ),
                )
            }
        }
        candidates.add(
            Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS).apply {
                data = Uri.parse("package:$packageName")
            },
        )
        for (intent in candidates) {
            val started = runCatching {
                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                startActivity(intent)
                true
            }.getOrDefault(false)
            if (started) return
        }
    }

    private fun hasFineOrCoarseLocation(): Boolean {
        val fine = ContextCompat.checkSelfPermission(this, Manifest.permission.ACCESS_FINE_LOCATION) ==
            PackageManager.PERMISSION_GRANTED
        val coarse = ContextCompat.checkSelfPermission(this, Manifest.permission.ACCESS_COARSE_LOCATION) ==
            PackageManager.PERMISSION_GRANTED
        return fine || coarse
    }

    private fun hasBackgroundLocation(): Boolean {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) return true
        return ContextCompat.checkSelfPermission(this, Manifest.permission.ACCESS_BACKGROUND_LOCATION) ==
            PackageManager.PERMISSION_GRANTED
    }

    private fun isBatteryOptimizationIgnored(): Boolean {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) return true
        val pm = getSystemService(Context.POWER_SERVICE) as? PowerManager ?: return true
        return pm.isIgnoringBatteryOptimizations(packageName)
    }

    private fun buildStatusJsonSyncFromStoreOnly(): String {
        return JSONObject().apply {
            put("isAndroidApp", true)
            put("isConfigured", store.isRegistered())
            put("isTracking", store.trackingEnabled)
            put("serverUrl", store.effectivePanelUrl())
            put("deviceId", store.deviceId)
            put("deviceName", store.deviceName)
            put("intervalSec", store.intervalSec)
            put("pendingCount", queueCount)
            put("lastSendAt", store.lastSyncAt)
            put("lastStatusMessage", store.connectionStatus)
            put("batteryOptimized", isBatteryOptimizationIgnored())
            put("hasLocationPermission", hasFineOrCoarseLocation())
            put("hasBackgroundPermission", hasBackgroundLocation())
            put("deviceManufacturer", Build.MANUFACTURER)
            put("themeId", store.themeId)
            put("language", store.language)
            put("fontFamily", store.fontFamily)
            put("fontSize", store.fontSize)
        }.toString()
    }

    private fun buildStatusJsonFromDb(): String {
        val state = db.getAllState()
        val count = db.getCount()
        queueCount = count

        val lastSync = state["last_sync_at"]?.toLongOrNull() ?: store.lastSyncAt
        val statusMsg = state["connection_status"] ?: store.connectionStatus
        val tracking = when (state["tracking_enabled"]) {
            "1" -> true
            "0" -> false
            else -> store.trackingEnabled
        }
        val interval = state["interval_sec"]?.toIntOrNull()?.coerceIn(5, 3600) ?: store.intervalSec

        return JSONObject().apply {
            put("isAndroidApp", true as Any)
            put("isConfigured", store.isRegistered() as Any)
            put("isTracking", tracking as Any)
            put("serverUrl", store.effectivePanelUrl() as Any)
            put("deviceId", store.deviceId as Any)
            put("deviceName", store.deviceName as Any)
            put("intervalSec", interval as Any)
            put("pendingCount", count as Any)
            put("lastSendAt", lastSync as Any)
            put("lastStatusMessage", statusMsg as Any)
            put("batteryOptimized", isBatteryOptimizationIgnored() as Any)
            put("hasLocationPermission", hasFineOrCoarseLocation() as Any)
            put("hasBackgroundPermission", hasBackgroundLocation() as Any)
            put("deviceManufacturer", Build.MANUFACTURER as Any)
            put("themeId", store.themeId as Any)
            put("language", store.language as Any)
            put("fontFamily", store.fontFamily as Any)
            put("fontSize", store.fontSize as Any)
        }.toString()
    }

    private suspend fun refreshStatusSnapshot(forcePush: Boolean) {
        val json = withContext(Dispatchers.IO) { buildStatusJsonFromDb() }
        cachedStatusJson = json
        if (forcePush || json != lastPushedStatusJson) {
            lastPushedStatusJson = json
            evalJs("window.__onAndroidTrackerUpdate && window.__onAndroidTrackerUpdate($json);")
        }
    }

    private fun refreshStatusAsync(forcePush: Boolean) {
        lifecycleScope.launch(Dispatchers.IO) {
            refreshStatusSnapshot(forcePush)
        }
    }

    private fun pushMessageToWeb(ok: Boolean, message: String) {
        val json = JSONObject().apply {
            put("ok", ok)
            put("message", message)
        }.toString()
        evalJs("window.__onAndroidTrackerMessage && window.__onAndroidTrackerMessage($json);")
    }

    private fun evalJs(script: String) {
        runOnUiThread {
            runCatching { webView.evaluateJavascript(script, null) }
        }
    }

    private fun applyNativeTheme(themeId: String, isDark: Boolean, bgColorHex: String) {
        store.themeId = themeId
        store.themeIsDark = isDark
        store.themeColorHex = bgColorHex

        val palette = resolveNativePalette(themeId, isDark, bgColorHex)
        val currLang = store.language

        runOnUiThread {
            window.statusBarColor = palette.bg
            window.navigationBarColor = palette.bg
            val controller = WindowCompat.getInsetsController(window, window.decorView)
            controller.isAppearanceLightStatusBars = !isDark
            controller.isAppearanceLightNavigationBars = !isDark

            rootFrame.setBackgroundColor(palette.bg)
            webView.setBackgroundColor(palette.bg)

            setupOverlay.setBackgroundColor(palette.bg)
            setupCard.background = roundedBg(palette.cardBg, palette.border, 14)
            setupTitle.setTextColor(palette.textPrimary)
            setupHint.setTextColor(palette.textSecondary)
            setupUrlInput.setTextColor(palette.textPrimary)
            setupUrlInput.setHintTextColor(palette.textMuted)
            setupUrlInput.background = roundedBg(palette.inputBg, palette.border, 10)
            setupTokenInput.setTextColor(palette.textPrimary)
            setupTokenInput.setHintTextColor(palette.textMuted)
            setupTokenInput.background = roundedBg(palette.inputBg, palette.border, 10)
            setupScanBtn.background = roundedBg(palette.secondaryBtnBg, palette.border, 10)
            setupScanBtn.setTextColor(palette.textPrimary)
            setupConnectBtn.background = roundedBg(palette.accent, null, 10)
            setupConnectBtn.setTextColor(Color.WHITE)

            errorOverlay.setBackgroundColor(palette.bg)
            errorCard.background = roundedBg(palette.cardBg, palette.border, 14)
            errorTitleText.setTextColor(palette.textPrimary)
            errorDetailText.setTextColor(palette.textSecondary)
            errorRetryBtn.background = roundedBg(palette.accent, null, 10)
            errorRetryBtn.setTextColor(Color.WHITE)
            errorChangeUrlBtn.background = roundedBg(palette.secondaryBtnBg, palette.border, 10)
            errorChangeUrlBtn.setTextColor(palette.textPrimary)

            (setupLangButtons + errorLangButtons).forEach { (id, btn) ->
                val active = id == currLang
                btn.background = roundedBg(
                    if (active) palette.accent else palette.secondaryBtnBg,
                    if (active) null else palette.border,
                    8,
                )
                btn.setTextColor(if (active) Color.WHITE else palette.textPrimary)
            }
        }
    }

    private data class NativePalette(
        val bg: Int,
        val cardBg: Int,
        val inputBg: Int,
        val border: Int,
        val textPrimary: Int,
        val textSecondary: Int,
        val textMuted: Int,
        val secondaryBtnBg: Int,
        val accent: Int,
    )

    private fun resolveNativePalette(themeId: String, isDark: Boolean, bgColorHex: String): NativePalette {
        val parsedBg = runCatching { Color.parseColor(bgColorHex) }.getOrNull()
        return when (themeId) {
            "monokai" -> NativePalette(
                bg = parsedBg ?: 0xFF1E1F1C.toInt(),
                cardBg = 0xFF272822.toInt(),
                inputBg = 0xFF1E1F1C.toInt(),
                border = 0xFF49483E.toInt(),
                textPrimary = 0xFFF8F8F2.toInt(),
                textSecondary = 0xFFCFCFC2.toInt(),
                textMuted = 0xFF908C77.toInt(),
                secondaryBtnBg = 0xFF383930.toInt(),
                accent = 0xFF60941B.toInt(),
            )
            "nord" -> NativePalette(
                bg = parsedBg ?: 0xFF242933.toInt(),
                cardBg = 0xFF2E3440.toInt(),
                inputBg = 0xFF242933.toInt(),
                border = 0xFF4C566A.toInt(),
                textPrimary = 0xFFECEFF4.toInt(),
                textSecondary = 0xFFD8DEE9.toInt(),
                textMuted = 0xFF8290A8.toInt(),
                secondaryBtnBg = 0xFF3B4252.toInt(),
                accent = 0xFF5E81AC.toInt(),
            )
            "dracula" -> NativePalette(
                bg = parsedBg ?: 0xFF1E1F29.toInt(),
                cardBg = 0xFF282A36.toInt(),
                inputBg = 0xFF1E1F29.toInt(),
                border = 0xFF44475A.toInt(),
                textPrimary = 0xFFF8F8F2.toInt(),
                textSecondary = 0xFFD5D8E6.toInt(),
                textMuted = 0xFF7B88B8.toInt(),
                secondaryBtnBg = 0xFF343746.toInt(),
                accent = 0xFF7C52DB.toInt(),
            )
            "midnight" -> NativePalette(
                bg = parsedBg ?: 0xFF02040A.toInt(),
                cardBg = 0xFF070B18.toInt(),
                inputBg = 0xFF02040A.toInt(),
                border = 0xFF1C2745.toInt(),
                textPrimary = 0xFFF1F5F9.toInt(),
                textSecondary = 0xFFCBD5E1.toInt(),
                textMuted = 0xFF64769E.toInt(),
                secondaryBtnBg = 0xFF10172B.toInt(),
                accent = 0xFF2563EB.toInt(),
            )
            "dark" -> NativePalette(
                bg = parsedBg ?: 0xFF020617.toInt(),
                cardBg = 0xFF0F172A.toInt(),
                inputBg = 0xFF020617.toInt(),
                border = 0xFF1E293B.toInt(),
                textPrimary = 0xFFF1F5F9.toInt(),
                textSecondary = 0xFF94A3B8.toInt(),
                textMuted = 0xFF64748B.toInt(),
                secondaryBtnBg = 0xFF1E293B.toInt(),
                accent = 0xFF059669.toInt(),
            )
            else -> if (isDark) {
                NativePalette(
                    bg = parsedBg ?: 0xFF020617.toInt(),
                    cardBg = 0xFF0F172A.toInt(),
                    inputBg = 0xFF020617.toInt(),
                    border = 0xFF1E293B.toInt(),
                    textPrimary = 0xFFF1F5F9.toInt(),
                    textSecondary = 0xFF94A3B8.toInt(),
                    textMuted = 0xFF64748B.toInt(),
                    secondaryBtnBg = 0xFF1E293B.toInt(),
                    accent = 0xFF059669.toInt(),
                )
            } else {
                NativePalette(
                    bg = parsedBg ?: 0xFFF8FAFC.toInt(),
                    cardBg = Color.WHITE,
                    inputBg = 0xFFF8FAFC.toInt(),
                    border = 0xFFE2E8F0.toInt(),
                    textPrimary = 0xFF0F172A.toInt(),
                    textSecondary = 0xFF475569.toInt(),
                    textMuted = 0xFF94A3B8.toInt(),
                    secondaryBtnBg = 0xFFF1F5F9.toInt(),
                    accent = 0xFF059669.toInt(),
                )
            }
        }
    }

    inner class AndroidTrackerBridge {
        @JavascriptInterface
        fun getStatusJson(): String = cachedStatusJson

        @JavascriptInterface
        fun startTracking(): Boolean {
            runOnUiThread { startTrackingFlow() }
            return true
        }

        @JavascriptInterface
        fun stopTracking(): Boolean {
            runOnUiThread {
                store.trackingEnabled = false
                LocationTrackingService.stop(this@MainActivity)
                lifecycleScope.launch(Dispatchers.IO) {
                    db.setState("tracking_enabled", "0")
                    refreshStatusSnapshot(forcePush = true)
                }
            }
            return true
        }

        @JavascriptInterface
        fun setIntervalSec(sec: Int): Boolean {
            val clamped = sec.coerceIn(5, 3600)
            runOnUiThread {
                store.intervalSec = clamped
                lifecycleScope.launch(Dispatchers.IO) {
                    db.setState("interval_sec", clamped.toString())
                    val tracking = db.isTrackingEnabled(store.trackingEnabled)
                    withContext(Dispatchers.Main) {
                        if (tracking) {
                            LocationTrackingService.start(this@MainActivity, store, forceInitial = false)
                        }
                    }
                    refreshStatusSnapshot(forcePush = true)
                }
            }
            return true
        }

        @JavascriptInterface
        fun syncNow(): Boolean {
            runOnUiThread {
                lifecycleScope.launch(Dispatchers.IO) {
                    val tracking = db.isTrackingEnabled(store.trackingEnabled)
                    withContext(Dispatchers.Main) {
                        if (tracking) {
                            LocationTrackingService.syncNow(this@MainActivity, store)
                        } else {
                            LocationSyncWorker.enqueue(this@MainActivity)
                        }
                    }
                    refreshStatusSnapshot(forcePush = true)
                }
            }
            return true
        }

        @JavascriptInterface
        fun openQrScanner() {
            runOnUiThread { requestQrScanner() }
        }

        @JavascriptInterface
        fun registerDevice(serverUrl: String, token: String, deviceName: String) {
            runOnUiThread { registerDeviceAsync(serverUrl, token, deviceName) }
        }

        @JavascriptInterface
        fun updateServerUrl(serverUrl: String): Boolean {
            val clean = normalizeHttpUrl(serverUrl) ?: return false
            runOnUiThread {
                store.webPanelUrl = clean
                refreshScreenState(forceReload = true)
            }
            return true
        }

        @JavascriptInterface
        fun resetDeviceBinding() {
            runOnUiThread {
                LocationTrackingService.stop(this@MainActivity)
                store.clearDeviceBinding()
                lifecycleScope.launch(Dispatchers.IO) {
                    db.clearAll()
                    refreshStatusSnapshot(forcePush = true)
                }
            }
        }

        @JavascriptInterface
        fun requestBatteryOptimization() {
            runOnUiThread { requestIgnoreBatteryOptimizations() }
        }

        @JavascriptInterface
        fun openAutostartSettings() {
            runOnUiThread { openVendorAutostartSettings() }
        }

        @JavascriptInterface
        fun requestPermissions() {
            runOnUiThread { requestPermissionsFlow() }
        }

        @JavascriptInterface
        fun setTheme(themeId: String, isDark: Boolean, bgColorHex: String) {
            applyNativeTheme(themeId, isDark, bgColorHex)
        }

        @JavascriptInterface
        fun setLanguage(langId: String) {
            applyNativeLanguage(langId)
            applyNativeTheme(store.themeId, store.themeIsDark, store.themeColorHex)
            refreshStatusAsync(forcePush = true)
        }

        @JavascriptInterface
        fun setTypography(fontFamily: String, fontSize: String) {
            applyNativeTypography(fontFamily, fontSize)
            refreshStatusAsync(forcePush = false)
        }
    }
}
