package dev.zigmini.app

import android.Manifest
import android.app.UiModeManager
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.PowerManager
import android.provider.Settings
import android.util.Log
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.activity.viewModels
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.core.view.WindowCompat
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.journeyapps.barcodescanner.ScanContract
import com.journeyapps.barcodescanner.ScanOptions
import dev.zigmini.app.ui.AppActions
import dev.zigmini.app.ui.LocalImageLoader
import dev.zigmini.app.ui.PretendardFamily
import dev.zigmini.app.ui.ThemeChoice
import dev.zigmini.app.ui.ZigApp
import dev.zigmini.app.ui.ZigTheme
import dev.zigmini.app.ui.nightModeOf
import dev.zigmini.core.I18n
import dev.zigmini.core.MEMO_MAX_IMAGES
import dev.zigmini.core.strings.AppStrings

class MainActivity : ComponentActivity() {
    private val model: AppModel by viewModels()
    private val askMic = registerForActivityResult(ActivityResultContracts.RequestPermission()) {}
    private val askNotifications = registerForActivityResult(ActivityResultContracts.RequestPermission()) { askBatteryOnce() }
    private val pickImages = registerForActivityResult(ActivityResultContracts.PickMultipleVisualMedia(MAX_ATTACHMENTS)) { model.addImages(it) }
    private var documentDownload: dev.zigmini.core.MessageDocument? = null
    private var documentDownloadServer: String? = null
    private val saveDocument = registerForActivityResult(ActivityResultContracts.CreateDocument("application/octet-stream")) { uri ->
        val document = documentDownload
        documentDownload = null
        val sameServer = documentDownloadServer == model.ui.value.serverUrl
        documentDownloadServer = null
        if (uri != null && document != null && sameServer) model.saveHostDocument(document, uri)
    }
    private val pickMemoImages = registerForActivityResult(ActivityResultContracts.PickMultipleVisualMedia(MEMO_MAX_IMAGES)) { model.addMemoImages(it) }
    private val pickTalkPhotos = registerForActivityResult(ActivityResultContracts.PickMultipleVisualMedia(MAX_ATTACHMENTS)) { model.addTalkPhotos(it) }
    private val prefs by lazy { getSharedPreferences(PREFS, MODE_PRIVATE) }
    private val scanQr = registerForActivityResult(ScanContract()) { result -> result.contents?.let(model::enrollScanned) }
    private val askCamera = registerForActivityResult(ActivityResultContracts.RequestPermission()) { scanOrHelp() }
    private val cameraSettings = registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { scanOrHelp() }

    /** The system is about to start this activity again, upright. A screen drawn until then would lie on its side, so only the page's colour shows. */
    private var turning by mutableStateOf(false)

    private fun cameraHelp(): CameraHelp? = cameraHelpOf(
        packageManager.hasSystemFeature(PackageManager.FEATURE_CAMERA_ANY),
        checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED,
        shouldShowRequestPermissionRationale(Manifest.permission.CAMERA),
    )

    /** Asks for the camera where there is one to ask for. A phone that does not ask any more answers no by itself. */
    private fun scan() {
        when (cameraHelp()) {
            CameraHelp.Ask, CameraHelp.Settings -> askCamera.launch(Manifest.permission.CAMERA)
            CameraHelp.NoCamera, null -> scanOrHelp()
        }
    }

    /** Opens the scanner, or has the enrollment say what is in its way. */
    private fun scanOrHelp() {
        val help = cameraHelp()
        model.showCameraHelp(help)
        if (help != null) return
        scanQr.launch(
            ScanOptions().setDesiredBarcodeFormats(ScanOptions.QR_CODE).setPrompt(I18n.t(AppStrings, "app.scanPrompt", model.ui.value.uiLanguage))
                .setBeepEnabled(false).setOrientationLocked(false)
                .apply { if (onPlainPhone()) setCaptureActivity(PhoneScanActivity::class.java) },
        )
    }

    private fun openCameraSettings() {
        runCatching { cameraSettings.launch(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:$packageName"))) }
            .onFailure { Log.w("MainActivity", "the app's page in the settings is unavailable", it) }
    }

    /** Somebody may have allowed the camera in the phone's settings meanwhile. */
    override fun onResume() {
        super.onResume()
        if (model.ui.value.cameraHelp != null) model.showCameraHelp(cameraHelp())
    }

    private fun askNotificationsOnce() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
            !prefs.getBoolean(ASKED_NOTIFICATIONS, false) &&
            checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
        ) {
            prefs.edit().putBoolean(ASKED_NOTIFICATIONS, true).apply()
            askNotifications.launch(Manifest.permission.POST_NOTIFICATIONS)
        } else {
            askBatteryOnce()
        }
    }

    private fun askBatteryOnce() {
        if (prefs.getBoolean(ASKED_BATTERY, false)) return
        if (getSystemService(PowerManager::class.java).isIgnoringBatteryOptimizations(packageName)) return
        prefs.edit().putBoolean(ASKED_BATTERY, true).apply()
        runCatching { startActivity(Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, Uri.parse("package:$packageName"))) }
            .onFailure { Log.w("MainActivity", "battery optimization prompt unavailable", it) }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        model.followPhoneLanguage()
        val plainPhone = onPlainPhone()
        turning = waitsForTurn(plainPhone, resources.configuration.orientation, isInMultiWindowMode)
        requestedOrientation = orientationOf(plainPhone)
        // From Android 15 the system draws an app under its bars and tells it where the keyboard is. An older one shrinks the window instead
        // and says nothing of the keyboard, so the menu stayed above it. This way every version tells, and ZigApp keeps the room (safeDrawing).
        WindowCompat.setDecorFitsSystemWindows(window, false)
        if (savedInstanceState == null) askNotificationsOnce()
        val actions = AppActions(
            addGateway = model::addGateway,
            scanQr = ::scan,
            openCameraSettings = ::openCameraSettings,
            selectGateway = model::selectGateway,
            removeGateway = model::removeGateway,
            openPage = model::openPage,
            openMore = model::openMore,
            cancelEnrollment = model::cancelEnrollment,
            refresh = model::retryGateway,
            send = model::sendText,
            sendWithImages = model::sendWithImages,
            sendMode = model::sendWithMode,
            resendText = model::resendText,
            discardText = model::discardText,
            addReference = model::addReference,
            removeReference = model::removeReference,
            setBookmark = model::setBookmark,
            openBookmark = model::openBookmark,
            pickImages = { pickImages.launch(PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly)) },
            openHostFiles = model::openHostFiles,
            closeHostFiles = model::closeHostFiles,
            browseHostFiles = model::browseHostFiles,
            selectHostFile = model::selectHostFile,
            prepareHostDocument = model::prepareHostDocument,
            removeHostDocument = model::removeHostDocument,
            retryHostSubmission = model::retryHostSubmission,
            retryHostSelection = model::retryHostSelection,
            refreshHostDocuments = { model.refreshHostDocuments() },
            downloadHostDocument = { document ->
                documentDownload = document
                documentDownloadServer = model.ui.value.serverUrl
                saveDocument.launch(document.name)
            },
            loadSentDocument = model::loadSentDocument,
            revokeHostDocument = model::revokeHostDocument,
            removeAttachment = model::removeAttachment,
            interrupt = model::interrupt,
            openNewSession = model::openNewSession,
            confirmNewSession = model::confirmNewSession,
            closeNewSession = model::closeNewSession,
            answer = model::answer,
            setMemoOpen = model::setMemoOpen,
            editMemo = model::editMemo,
            pickMemoImages = { pickMemoImages.launch(PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly)) },
            removeMemoImage = model::removeMemoImage,
            loadCommands = model::loadCommands,
            setTts = model::setTts,
            setThemeChoice = model::setThemeChoice,
            setLowSpec = model::setLowSpec,
            setHand = model::setHand,
            setModel = { model.setModel(it) },
            setThinkingLevel = model::setThinkingLevel,
            setNotificationMode = model::setNotificationMode,
            reloadNotifications = { model.loadNotificationSettings() },
            pttStart = {
                if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) model.startRecording()
                else askMic.launch(Manifest.permission.RECORD_AUDIO)
            },
            pttStop = model::stopRecording,
            pttCancel = model::cancelRecording,
            dismissNotice = model::dismissNotice,
            dismissVersionNotice = model::dismissVersionNotice,
            updateGateway = model::updateGateway,
            closeUpdateLine = model::closeUpdateLine,
            downloadApp = model::downloadApp,
            loadOlder = model::loadOlder,
            dismissWorkSlot = model::dismissWorkSlot,
            readUsage = model::readUsage,
            readResources = model::readResources,
            forgetResources = model::forgetResources,
            setUsageSide = model::setUsageSide,
            setSideFolded = model::setSideFolded,
            openWorkDetail = model::openWorkDetail,
            retryWorkDetail = model::retryWorkDetail,
            talk = model.talkActions { pickTalkPhotos.launch(PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly)) },
            openInboxAt = model::openInboxAt,
            openManual = model::openManual,
            closeManual = model::closeManual,
            submitDecision = model::submitDecision,
            decideHeld = model::decideHeld,
            reloadSecurity = model::reloadSecurity,
            hideSecurity = model::hideSecurity,
            openAllowedValues = model::openAllowedValues,
            closeAllowedValues = model::closeAllowedValues,
            reloadAllowedValues = model::reloadAllowedValues,
            removeAllowedValue = model::removeAllowedValue,
            reloadSecurityBaseline = model::reloadSecurityBaseline,
            removeSecurityBaselineTerm = model::removeSecurityBaselineTerm,
            confirmLatest = model::confirmLatest,
            dismissDecision = model::dismissDecision,
            retryDecisionDetail = model::retryDecisionDetail,
            loadMoreDecisions = model::loadMoreDecisions,
            reloadDecisions = model::reloadDecisions,
            openOriginal = model::openOriginal,
            focusHandled = model::focusHandled,
            inboxFocusHandled = model::inboxFocusHandled,
            setUiLanguage = model::setUiLanguage,
            sampleFont = model::sampleFont,
            useFont = model::useFont,
            setSecuritySetting = model::setSecuritySetting,
            setFormal = model::setFormal,
            installFormal = model::installFormal,
            reloadSecuritySettings = model::loadSecuritySettings,
            openAccounts = model::openAccounts,
            closeAccounts = model::closeAccounts,
            reloadAccounts = model::loadAccounts,
            startAccountLogin = model::startAccountLogin,
            signInOnceMore = model::signInOnceMore,
            openAccountLoginPage = model::openAccountLoginPage,
            answerAccountLogin = model::answerAccountLogin,
            cancelAccountLogin = model::cancelAccountLogin,
            saveAccountKey = model::saveAccountKey,
            pinAccount = model::pinAccount,
            testAccount = model::testAccount,
            askAccountRemoval = model::askAccountRemoval,
            removeAccount = model::removeAccount,
            keepAccount = model::keepAccount,
            toolGrant = model::toolGrant,
            revokeToolGrant = model::revokeToolGrant,
        )
        setContent {
            if (turning) return@setContent
            val state by model.ui.collectAsStateWithLifecycle()
            LaunchedEffect(state.themeChoice) { tellSystemTheme(state.themeChoice) }
            ZigTheme(state.themeChoice, state.lowSpec, state.font?.family ?: PretendardFamily) {
                CompositionLocalProvider(LocalImageLoader provides model.images) { ZigApp(state, actions) }
            }
        }
        if (savedInstanceState == null) openTapped(intent)
    }

    override fun onWindowFocusChanged(hasFocus: Boolean) {
        super.onWindowFocusChanged(hasFocus)
        // In use and still on its side: some phones can be set to turn every app, whatever it asks for. Then the screen shows as it is.
        if (hasFocus) turning = false
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        openTapped(intent)
    }

    /**
     * Tells the system the theme the user picked, so the splash screen of the next start has its colour too. The activity
     * keeps running (the manifest takes uiMode). Android 11 and older cannot be told: their start screen follows the device.
     */
    private fun tellSystemTheme(choice: ThemeChoice) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) getSystemService(UiModeManager::class.java).setApplicationNightMode(nightModeOf(choice))
    }

    private fun openTapped(intent: Intent?) {
        intent?.let(ReminderNotifier::notifyTargetOf)?.let(model::openNotification)
    }

    private companion object {
        const val ASKED_NOTIFICATIONS = "asked_notifications"
        const val ASKED_BATTERY = "asked_battery"
    }
}
