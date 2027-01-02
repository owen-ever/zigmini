package dev.zigmini.app

import android.app.Application
import android.content.Context
import android.content.Intent
import android.net.ConnectivityManager
import android.net.Uri
import android.os.Build
import android.util.Log
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import androidx.compose.ui.graphics.ImageBitmap
import dev.zigmini.core.ActionAnswer
import dev.zigmini.core.AgentProfile
import dev.zigmini.core.Bookmark
import dev.zigmini.core.MAIN_CONV
import dev.zigmini.core.bookmarkOf
import dev.zigmini.core.rowInFocus
import dev.zigmini.core.snapshotBookmark
import dev.zigmini.core.mergeProfile
import dev.zigmini.core.CardGate
import dev.zigmini.core.ChatItem
import dev.zigmini.core.isDecisionCommand
import dev.zigmini.core.ChatState
import dev.zigmini.core.HostDraft
import dev.zigmini.core.HostEntry
import dev.zigmini.core.HostOperation
import dev.zigmini.core.HostPreparationOperation
import dev.zigmini.core.HostSubmission
import dev.zigmini.core.HostDocument
import dev.zigmini.core.GatewayLanguage
import dev.zigmini.core.hostDocumentsSupported
import dev.zigmini.core.SendMode
import dev.zigmini.core.sendModesSupported
import dev.zigmini.core.sessionChangesAfter
import dev.zigmini.core.Outbox
import dev.zigmini.core.OutboxEntry
import dev.zigmini.core.after
import dev.zigmini.core.encoded
import dev.zigmini.core.frameOf
import dev.zigmini.core.nextToSend
import dev.zigmini.core.offline
import dev.zigmini.core.opened
import dev.zigmini.core.queues
import dev.zigmini.core.removed
import dev.zigmini.core.retried
import dev.zigmini.core.sent
import dev.zigmini.core.MessageReference
import dev.zigmini.core.MAX_REFERENCES
import dev.zigmini.core.reference
import dev.zigmini.core.DecisionAnswerRequest
import dev.zigmini.core.DecisionAnswerResult
import dev.zigmini.core.DecisionInfo
import dev.zigmini.core.INBOX_PAGE
import dev.zigmini.core.InboxState
import dev.zigmini.core.SubmitVia
import dev.zigmini.core.activityUpdate
import dev.zigmini.core.decisionUpdate
import dev.zigmini.core.errorDecision
import dev.zigmini.core.reportEventSeq
import dev.zigmini.core.snapshotActivity
import dev.zigmini.core.snapshotWorkStatus
import dev.zigmini.core.workStatusUpdate
import dev.zigmini.core.WorkStatus
import dev.zigmini.core.ResourceRead
import dev.zigmini.core.Resources
import dev.zigmini.core.Usage
import dev.zigmini.core.UsageFailure
import dev.zigmini.core.UsageSide
import dev.zigmini.core.WorkDetail
import dev.zigmini.core.WorkMark
import dev.zigmini.core.usageDue
import dev.zigmini.core.usageFailureOf
import dev.zigmini.core.usageRenewalOf
import dev.zigmini.core.usageSideOf
import dev.zigmini.core.workDetailMissing
import dev.zigmini.core.workMarkOf
import dev.zigmini.core.speechTextForTurn
import dev.zigmini.core.toDecisionResponse
import dev.zigmini.core.view
import dev.zigmini.app.ui.AppFont
import dev.zigmini.app.ui.FontSample
import dev.zigmini.app.ui.PretendardFamily
import dev.zigmini.app.ui.openFontFamily
import dev.zigmini.app.ui.HttpImageLoader
import dev.zigmini.app.ui.ImageAccess
import dev.zigmini.app.ui.ImageLoader
import dev.zigmini.core.ClientMessages
import dev.zigmini.core.ConversationActivity
import dev.zigmini.core.ForcePreview
import dev.zigmini.core.NewSessionStep
import dev.zigmini.core.SessionForce
import dev.zigmini.core.canForceSession
import dev.zigmini.core.forcePreviewOf
import dev.zigmini.core.isRotationHeld
import dev.zigmini.core.newSessionFrame
import dev.zigmini.core.newSessionStep
import dev.zigmini.core.sessionForceOf
import dev.zigmini.core.GatewayEntry
import dev.zigmini.core.GatewayFont
import dev.zigmini.core.GatewayFonts
import dev.zigmini.core.gatewayFontsOf
import dev.zigmini.core.GatewayList
import dev.zigmini.core.ITEM_QUESTION
import dev.zigmini.core.NotifyTarget
import dev.zigmini.core.isAllowedGatewayUrl
import dev.zigmini.core.isEnrollToken
import dev.zigmini.core.decodeEnrollValue
import dev.zigmini.core.isHomeWifiEnrollPayload
import dev.zigmini.core.isNewerEnrollPayload
import dev.zigmini.core.isPinMismatch
import dev.zigmini.core.isServerUrl
import dev.zigmini.core.parseEnrollPayload
import dev.zigmini.core.Envelope
import dev.zigmini.core.DeltaBuffer
import dev.zigmini.core.StreamFrame
import dev.zigmini.core.streamFrameOf
import dev.zigmini.core.EnrollPending
import dev.zigmini.core.EnrollProgress
import dev.zigmini.core.EnrollResult
import dev.zigmini.core.GatewayApi
import dev.zigmini.core.GatewayException
import dev.zigmini.core.SecurityHolds
import dev.zigmini.core.SecurityHoldResult
import dev.zigmini.core.SecurityHold
import dev.zigmini.core.SecurityHoldRequest
import dev.zigmini.core.SecurityHoldsPage
import dev.zigmini.core.SecurityAllowedPage
import dev.zigmini.core.SecurityAllowedValues
import dev.zigmini.core.SecurityBaseline
import dev.zigmini.core.SecurityBaselinePage
import dev.zigmini.core.securityHoldOf
import dev.zigmini.core.securityResponseCurrent
import dev.zigmini.core.NotificationMode
import dev.zigmini.core.notificationModeOf
import dev.zigmini.core.UiLanguage
import dev.zigmini.core.I18n
import dev.zigmini.core.strings.AccountsStrings
import dev.zigmini.core.strings.AppStrings
import dev.zigmini.core.strings.GatewayFailureStrings
import dev.zigmini.core.strings.SettingsStrings
import dev.zigmini.app.ui.AccountAttention
import dev.zigmini.app.ui.AccountCheck
import dev.zigmini.app.ui.AccountLogin
import dev.zigmini.app.ui.AccountRemoval
import dev.zigmini.app.ui.AccountRemovalStep
import dev.zigmini.app.ui.AccountTest
import dev.zigmini.app.ui.AccountsListing
import dev.zigmini.app.ui.AccountsState
import dev.zigmini.app.ui.AccountsStatus
import dev.zigmini.app.ui.accountErrorText
import dev.zigmini.app.ui.accountLogin
import dev.zigmini.app.ui.accountLoginAfter
import dev.zigmini.app.ui.accountLoginRunning
import dev.zigmini.app.ui.accountLoginWithout
import dev.zigmini.app.ui.accountRemovalAfter
import dev.zigmini.app.ui.accountSigningIn
import dev.zigmini.app.ui.accountsAttentionOf
import dev.zigmini.app.ui.accountsStatus
import dev.zigmini.app.ui.answerAccountLogin
import dev.zigmini.app.ui.appAccounts
import dev.zigmini.app.ui.cancelAccountLogin
import dev.zigmini.app.ui.pinAccount
import dev.zigmini.app.ui.removeAccount
import dev.zigmini.app.ui.saveAccountKey
import dev.zigmini.app.ui.signInOnceMore
import dev.zigmini.app.ui.startAccountLogin
import dev.zigmini.app.ui.testAccount
import dev.zigmini.app.ui.ENGINE_CHECK_PATH
import dev.zigmini.app.ui.FormalSettings
import dev.zigmini.app.ui.Hand
import dev.zigmini.app.ui.OUTPUT_CHECK_PATH
import dev.zigmini.app.ui.SecuritySettingsState
import dev.zigmini.app.ui.SettingId
import dev.zigmini.app.ui.ThemeChoice
import dev.zigmini.app.ui.UsageView
import dev.zigmini.app.ui.WorkDetailView
import dev.zigmini.app.ui.TalkActions
import dev.zigmini.core.WorkMessage
import dev.zigmini.core.WorkStop
import dev.zigmini.core.workChatOffered
import dev.zigmini.core.workChatOlder
import dev.zigmini.core.sendWorkMessage
import dev.zigmini.core.stopWorkChat
import dev.zigmini.core.strings.WorkChatStrings
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.distinctUntilChanged
import dev.zigmini.app.ui.afterAnswer
import dev.zigmini.app.ui.afterChange
import dev.zigmini.app.ui.afterFailure
import dev.zigmini.app.ui.askedFor
import dev.zigmini.app.ui.formalSettings
import dev.zigmini.app.ui.formalSettingsOf
import dev.zigmini.app.ui.handOf
import dev.zigmini.app.ui.newerFormal
import dev.zigmini.app.ui.installFormal
import dev.zigmini.app.ui.saveFormal
import dev.zigmini.app.ui.saveSettingEnabled
import dev.zigmini.app.ui.settingEnabled
import dev.zigmini.app.ui.settingEnabledOf
import dev.zigmini.app.ui.settingRefusalKey
import dev.zigmini.app.ui.sl
import dev.zigmini.app.ui.themeChoiceOf
import dev.zigmini.app.ui.thinkingLevelLabel
import dev.zigmini.app.ui.withEnabled
import dev.zigmini.core.saveUiLanguage
import dev.zigmini.core.uiLanguage
import dev.zigmini.core.uiLanguageOf
import dev.zigmini.core.UpdateAnswer
import dev.zigmini.core.updateRefusalText
import dev.zigmini.core.updateSettledOf
import dev.zigmini.core.GatewaySocket
import dev.zigmini.core.PairingStatus
import dev.zigmini.core.HistoryPage
import dev.zigmini.core.GatewayJson
import dev.zigmini.core.MEMO_MAX_IMAGES
import dev.zigmini.core.MANUAL_MISSING_TEXT
import dev.zigmini.core.ManualLang
import dev.zigmini.core.ManualResult
import dev.zigmini.core.ManualView
import dev.zigmini.core.manualLangOf
import dev.zigmini.core.Memo
import dev.zigmini.core.ModelChoice
import dev.zigmini.core.ModelInfo
import dev.zigmini.core.SlashCommand
import dev.zigmini.core.historyPage
import dev.zigmini.core.offersAppUpdate
import dev.zigmini.core.ServedApp
import dev.zigmini.core.VoiceInstallProgress
import dev.zigmini.core.VoiceInstallStatus
import dev.zigmini.core.voiceInstallProgressOf
import dev.zigmini.core.withVoiceProgress
import kotlinx.coroutines.CancellationException
import kotlinx.serialization.json.JsonElement
import kotlinx.coroutines.CoroutineDispatcher
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.JsonObject
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull
import okhttp3.OkHttpClient
import java.io.IOException
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap

const val DEFAULT_SERVER = ""
internal const val PREFS = "zigmini"

/** The gateway only accepts app devices that send this User-Agent. */
internal fun userAgent() = "zigmini-android/${BuildConfig.VERSION_NAME} (Android ${Build.VERSION.RELEASE}; ${Build.MODEL})"

/** The address the app starts with: the active gateway's saved address, or none on a fresh install. */
internal fun defaultServer(stored: String?): String = stored ?: DEFAULT_SERVER

/** The name this phone enrolls under; the gateway keeps at most 64 characters. */
internal fun enrollDeviceName(lang: UiLanguage = UiLanguage.EN) = I18n.t(AppStrings, "app.deviceName", lang, "model" to Build.MODEL.orEmpty()).take(64)

/**
 * One gateway's connection: requests made through a session's [GatewayApi] carry only that gateway's credential, and a
 * switch to another gateway starts a new session, so nothing of one gateway reaches another.
 */
private class Session(@Volatile var entry: GatewayEntry?, @Volatile var credential: String?)

enum class Screen { Loading, Pairing, Chat, Unreachable }

/**
 * The open New session dialog (plan force-rotate-6f7ef2d9, command 2): the conversation it is for and, for the main
 * conversation, the gateway's preview, null until the gateway answers. An agent conversation never gets one.
 */
data class NewSessionRequest(val conv: String, val preview: ForcePreview? = null)

/** An enrollment that waits until someone allows this phone on the computer, which shows the same [code]; [message]: why the time left is unknown. */
data class EnrollWait(val code: String, val msLeft: Long?, val message: String? = null)

data class UiState(
    val serverUrl: String = DEFAULT_SERVER,
    val screen: Screen = Screen.Loading,
    val gatewayFailure: GatewayFailure? = null,
    val pairingMessage: String? = null,
    /** What was in the way of the camera when somebody wanted to scan the QR code; null while nothing is known to be. */
    val cameraHelp: CameraHelp? = null,
    /** Shown alone while it waits; the state below it stays as it was, and so does the connection to the active gateway. */
    val enrollWait: EnrollWait? = null,
    val busy: Boolean = false,
    val connection: GatewaySocket.State = GatewaySocket.State.CLOSED,
    val chat: ChatState = ChatState(),
    val ttsEnabled: Boolean = false,
    /** The gateway's voice setting, by its last answer (`/api/settings/voice`, `voice.updated`); false hides the voice controls. True before the first answer. */
    val voiceAvailable: Boolean = true,
    val notificationMode: NotificationMode? = null,
    /** The language of the screens: the gateway's, by its last answer, and the phone's before the first one. */
    val uiLanguage: UiLanguage = UiLanguage.EN,
    /** The gateway runs on a Windows PC, by its last language answer. */
    val onWindows: Boolean = false,
    /** Improvement 250: the gateway's security and verification switches, as the gateway answers and broadcasts them. */
    val securitySettings: SecuritySettingsState = SecuritySettingsState(),
    val notificationsLoading: Boolean = false,
    val notificationsSaving: Boolean = false,
    val notificationsError: String? = null,
    /** The active gateway's new version notice (`version.available`, `/api/update/status`); null hides the notice bar. */
    val versionNotice: VersionNotice? = null,
    /** Improvement 114: the active gateway's running version (`current` of `/api/update/status`, `version.available`); null when unknown. */
    val gatewayVersion: String? = null,
    /** What the active gateway's update does now, why it failed, or why this phone's request for one did not start; null shows nothing. */
    val updateLine: String? = null,
    /** [updateLine] tells how something ended and has a close button; the line of an update that runs goes by itself (bug 961). */
    val updateEnded: Boolean = false,
    /** The notice's update button sent `POST /api/update` and waits for its answer or the `update.result` (plan Todo 48). */
    val updateBusy: Boolean = false,
    val speaking: Boolean = false,
    val memoOpen: Boolean = false,
    val memoText: String = "",
    /** The memo's photos (upload names served at `/api/media/<name>`), at most [MEMO_MAX_IMAGES]. */
    val memoImages: List<String> = emptyList(),
    /** Memo photos picked and on their way to the gateway, shown as pending tiles until they are saved. */
    val memoUploads: List<Attachment> = emptyList(),
    /** A memo photo change (add or remove) is being saved; the photo controls wait for it. */
    val memoImagesBusy: Boolean = false,
    /** omo's slash commands and skills for this session; null until the composer asks for them (its first "/"). */
    val commands: List<SlashCommand>? = null,
    val commandsLoading: Boolean = false,
    val commandsError: String? = null,
    /**
     * Improvement 696: the gateway's `capabilities.sendModes` answer in this connection's `state.snapshot`: it reads `mode`
     * on `input.text`. An older gateway would drop the field and send a plain message, so without the answer Ultra send
     * and Swarm send are not offered.
     */
    val sendModes: Boolean = false,
    /** The conversations whose session change runs now on this connection (`sessionTransitions`, `session.transition`). */
    val sessionChanges: Set<String> = emptySet(),
    /** Bug 717: the active gateway's texts that left the composer and are not confirmed yet, shown after the stored messages. */
    val outbox: Outbox = Outbox(),
    /** omo's current model and the ones it offers; null until omo is ready and the gateway answered. */
    val models: ModelInfo? = null,
    val switchingModel: Boolean = false,
    /** [models] is being read again, or a picked thinking level is on its way: nothing is picked from them until the answer is here. */
    val loadingModels: Boolean = false,
    val savingThinking: Boolean = false,
    /** The open New session dialog; null shows none. */
    val newSessionRequest: NewSessionRequest? = null,
    /** This conversation's `session.force` status on the current socket connection: live only, so a lost connection clears it. */
    val forceStatus: SessionForce? = null,
    val recording: Boolean = false,
    val voiceBusy: Boolean = false,
    val notice: String? = null,
    /** The text of the last failed-request notice, its time (epoch ms) and how often it repeated (patch 50). */
    val errorNotice: String? = null,
    val errorNoticeAt: Long = 0,
    val errorNoticeCount: Int = 0,
    val hasOlder: Boolean = false,
    val loadingOlder: Boolean = false,
    val attachments: List<Attachment> = emptyList(),
    val hostSupported: Boolean = false,
    val hostDrafts: Map<String, HostDraft> = emptyMap(),
    /** What this device knows about each sent document, by grant. */
    val sentDocuments: Map<String, dev.zigmini.core.SentDocumentState> = emptyMap(),
    val preparingImages: Boolean = false,
    val sendingImages: Boolean = false,
    /** The confirmation inbox: the gateway's unresolved decisions, independent of the loaded chat page. */
    val inbox: InboxState = InboxState(),
    val security: SecurityHolds = SecurityHolds(),
    val allowedValues: SecurityAllowedValues = SecurityAllowedValues(),
    val securityBaseline: SecurityBaseline = SecurityBaseline(),
    /** The page that shows (work 52664c6d, Pages.kt): the bar and the rail choose it, and Back leaves it for the chat. */
    val page: AppPage = AppPage.Chat,
    /** The screen of the More page that is open; null is its list, and also what stands here while another page shows ([pageShown]). */
    val morePage: MorePage? = null,
    val inboxLoading: Boolean = false,
    val inboxError: String? = null,
    /** The chat card to bring into view after the inbox's 원문 보기. */
    val focusAction: String? = null,
    /** The other thing the chat can be asked to bring into view: the message with this stored seq, after a press on the bookmark button. */
    val focusBookmark: Long? = null,
    /** The bookmark of the main chat as the gateway tells it (`state.snapshot`, `bookmark.updated`). Null: it is older and has none to offer. */
    val bookmark: Bookmark? = null,
    /** The action id of the question a tapped notification asked for: the inbox scrolls it into view (improvement 88). */
    val inboxFocus: String? = null,
    /**
     * The gateway's activity projection for this conversation on the current socket connection, kept apart from
     * [chat]: null until the connection's `state.snapshot` arrives, and on an older gateway that sends none.
     */
    val activity: ConversationActivity? = null,
    /** The gateway's sessions and works on the current socket connection: null until its `state.snapshot`, and while offline. */
    val workStatus: WorkStatus? = null,
    /** Accepted live main messages only; history and snapshots never increment this signal. */
    val userMessageSignal: Long = 0,
    /** The profile nickname the gateway keeps (`/api/profile`, `profile.updated`); null shows "나". */
    val nickname: String? = null,
    /** The active gateway's agent name (improvement 87); null shows "지그". */
    val agentName: String? = null,
    /** The active gateway's agent icon version; null means no custom icon. */
    val agentIcon: String? = null,
    /** The agent icon of [agentIcon] once loaded; null shows the built-in `zigmini_profile` picture. */
    val agentAvatar: ImageBitmap? = null,
    /** The cached agent icons of the enrolled gateways by gateway id, for the gateway list. */
    val gatewayAvatars: Map<String, ImageBitmap> = emptyMap(),
    /** What the computer of each gateway uses, by gateway id, while the work page shows; none for a gateway that has not answered yet. */
    val resources: Map<String, ResourceRead> = emptyMap(),
    /** The active gateway's fonts and pick; null while unknown and on an older gateway, and hides the font setting. */
    val fonts: GatewayFonts? = null,
    /** The picked font once it is on this phone; null shows the default font. */
    val font: AppFont? = null,
    /** The font chosen in the settings to look at, which is not picked yet. */
    val fontSample: FontSample? = null,
    val referenceConv: String? = null,
    val draftReferences: List<MessageReference> = emptyList(),
    /** The enrolled gateways and the active one's id (improvement 88). */
    val gateways: List<GatewayEntry> = emptyList(),
    val activeGateway: String? = null,
    /** The active gateway's app when its version code is higher than this app's (plan Todo 20); null hides the notice. */
    val appUpdate: ServedApp? = null,
    val appDownloadBusy: Boolean = false,
    /** The active gateway's voice install status (plan Todo 45), shown read only on the gateway screen of More; null hides it. */
    val voiceInstall: VoiceInstallStatus? = null,
    /** The user manual, read for the manual screen of More; null while that screen is closed. */
    val manual: ManualView? = null,
    /** Plan web-onboarding-login todo 9: the active gateway's model accounts and this phone's sign-in (ui/AccountsSettings.kt). */
    val accounts: AccountsState = AccountsState(),
    /** The look this device chose (work 52664c6d, ui/Look.kt): its theme, and the low-spec switch. A gateway switch keeps both. */
    val themeChoice: ThemeChoice = ThemeChoice.System,
    val lowSpec: Boolean = false,
    /** The hand that holds this device (improvement 900, ui/Hand.kt), kept like [themeChoice]. */
    val hand: Hand = Hand.Right,
    /** The AI subscription usage of the active gateway (ui/Usage.kt). It is read only while its panel is seen. */
    val usage: UsageView = UsageView(),
    /** Whether the usage says what is used or what is left: a choice of this device, kept like [themeChoice]. */
    val usageSide: UsageSide = UsageSide.Left,
    /** Whether the side column of a wide screen is folded to its strip: a choice of this device, kept like [usageSide]. */
    val sideFolded: Boolean = false,
    /** The work whose detail covers the work page (ui/WorkDetail.kt); null shows the page, and also stands here while another page shows ([pageShown]). */
    val workDetail: WorkDetailView? = null,
    /** The gateway shows the conversations of its works (`workChat` of this connection's `state.snapshot`): a press on a card opens one. */
    val workTalks: Boolean = false,
    /** The conversation of a work over the work page (ui/WorkTalkPage.kt), and what was written to each work. While one is open, [workDetail] is that of the same work. */
    val talk: WorkTalk = WorkTalk(),
) {
    val references: List<MessageReference> get() = draftReferences.takeIf { referenceConv == chat.conv }.orEmpty()
    val hostDraft: HostDraft? get() = hostDrafts[chat.conv]
    /**
     * Why the row that attaches a file of the computer is dimmed, as the key of the sentence in ChatPageStrings that a press on it says; null
     * when it opens the files. A Windows PC has no file attachments yet. Any other gateway says it in the `state.snapshot` of each connection
     * ([Outbox.waiting]): until then nobody knows, and that is no refusal (bug 1067).
     */
    val filesRefusal: String? get() = when {
        hostSupported -> null
        onWindows -> "chatPage.clip.file.windows"
        connection != GatewaySocket.State.OPEN || outbox.waiting -> "chatPage.clip.file.waiting"
        else -> "chatPage.clip.file.unsupported"
    }
    /** The bookmark for the conversation that shows: only the main one has it. */
    val chatBookmark: Bookmark? get() = bookmark.takeIf { chat.conv == MAIN_CONV }
    /** Current gateways include opaque security rows in their generic counters; render each held identity only once. */
    val confirmationBadge: Int get() {
        val listed = inbox.items.values.filter { it.securityCheck && it.status in setOf("pending", "needs_review") }.map { it.id }
        val genericSecurity = (listed + if (security.rememberSupported) security.items.values.filter {
            dev.zigmini.core.securityBadge(it.status)
        }.map { it.id } else emptyList()).toSet().size
        return (inbox.badge - genericSecurity).coerceAtLeast(0) + security.badge
    }
}

/**
 * Test-only I/O boundary for AppModel regressions. Production keeps using GatewayApi/GatewaySocket/ReplyPlayer;
 * tests replace only those external effects while exercising the actual AppModel state and event wiring.
 */
internal sealed interface HostStep {
    data class Root(val name: String) : HostStep
    data object Up : HostStep
    data class Into(val name: String) : HostStep
}

/** Picker tokens die with their picker, so the place the user browsed to is remembered as steps a fresh picker can repeat. */
internal object HostLocationTrail {
    fun after(trail: List<HostStep>, token: String, roots: List<HostEntry>, listing: dev.zigmini.core.HostListing): List<HostStep> {
        roots.firstOrNull { it.entryToken == token }?.let { return listOf(HostStep.Root(it.name)) }
        if (token == listing.parentToken) return if (trail.lastOrNull() is HostStep.Into) trail.dropLast(1) else trail + HostStep.Up
        val entered = listing.entries.firstOrNull { it.entryToken == token && it.kind == "directory" } ?: return trail
        return trail + HostStep.Into(entered.name)
    }

    fun dead(error: String): Boolean = error == "invalid_token" || error == "picker_expired"
}

/** Pages read while looking for one folder name before the walk gives up. */
private const val HOST_FOLDER_PAGES = 20

/** Remembers which exact selections the user cancelled, so a later reopen of the picker cannot revive them. */
internal class HostSelectionCancels {
    private val cancelled = mutableSetOf<String>()

    fun cancel(operations: List<HostOperation>) {
        for (operation in operations) if (operation.attachmentId == null) cancelled += operation.operationId
    }

    fun reselect(operationId: String) {
        cancelled -= operationId
    }

    /** A reconnect keeps its exact receipt; otherwise a cancelled operation or a sheet closed since the request is discarded. */
    fun shouldDiscard(operationId: String, open: Boolean, requestChanged: Boolean, sameConnection: Boolean): Boolean {
        val wasCancelled = cancelled.remove(operationId)
        return (wasCancelled || (!open && requestChanged)) && sameConnection
    }
}

internal data class AppModelTestHooks(
    val initialState: UiState,
    val initialHistory: List<Envelope> = emptyList(),
    val sendFrame: (String) -> Boolean = { true },
    val decisions: suspend (Int, String?) -> dev.zigmini.core.DecisionsPage,
    val decision: suspend (String) -> DecisionInfo = { error("decision detail is not configured") },
    val answerDecision: suspend (String, DecisionAnswerRequest) -> DecisionAnswerResult?,
    val securityHolds: suspend () -> SecurityHoldsPage = { SecurityHoldsPage() },
    val securityRememberSupported: suspend () -> Boolean = { false },
    val securityHold: suspend (String) -> SecurityHold? = { null },
    val decideSecurityHold: suspend (String, SecurityHoldRequest) -> SecurityHoldResult = { _, _ -> error("security hold unavailable") },
    val securityAllowedValues: suspend () -> SecurityAllowedPage = { SecurityAllowedPage(0, emptyList()) },
    val removeSecurityAllowedValue: suspend (String?, Int) -> Unit = { _, _ -> error("allowed values unavailable") },
    val securityBaseline: suspend () -> SecurityBaselinePage = { SecurityBaselinePage(0, emptyList()) },
    val removeSecurityBaselineTerm: suspend (String, Int) -> Unit = { _, _ -> error("baseline unavailable") },
    val dismissDecision: suspend (String, Int) -> DecisionAnswerResult? = { _, _ -> error("dismissDecision is not configured") },
    /** 294: `GET /api/agents/:id/tool-permissions` and the single grant revoke, as [GatewayApi] answers them. */
    val toolPermissions: (String, String?) -> dev.zigmini.core.AgentToolPermissions = { _, _ -> error("toolPermissions is not configured") },
    val revokeToolGrant: suspend (String, String, String, Int) -> dev.zigmini.core.ToolGrantRevokeResult = { _, _, _, _ -> error("revokeToolGrant is not configured") },
    val speak: (String) -> Unit = {},
    val commands: suspend (String) -> List<SlashCommand> = { emptyList() },
    /** `GET /api/model` and `PUT /api/model/thinking` as [GatewayApi] answers them. */
    val models: suspend () -> ModelInfo = { error("models are not configured") },
    val setThinkingLevel: suspend (String) -> ModelInfo = { error("setThinkingLevel is not configured") },
    val memo: suspend () -> Memo = { Memo() },
    /** `PUT /api/memo` as the model sends it: the text or the photo list, never both in one request. */
    val saveMemo: suspend (String?, List<String>?) -> Memo = { text, images -> Memo(text = text.orEmpty(), images = images.orEmpty()) },
    /** `PUT /api/bookmark` with the seq to mark, or null. */
    val saveBookmark: suspend (Long?) -> Unit = {},
    val dismissWork: suspend (String) -> WorkStatus = { error("dismissWork is not used") },
    val upload: suspend (Attachment) -> String = { it.filename },
    val hostCreate: suspend (String, String) -> dev.zigmini.core.HostPicker = { _, _ -> error("host picker unavailable") },
    val hostList: suspend (String, String, String, Boolean, String?) -> dev.zigmini.core.HostListing = { _, _, _, _, _ -> error("host list unavailable") },
    val hostSelect: suspend (String, String, String) -> dev.zigmini.core.HostSelection = { _, _, _ -> error("host selection unavailable") },
    val hostStatus: suspend (String) -> HostDocument = { error("host status unavailable") },
    val hostPrepare: suspend (String, Long, String, String) -> Unit = { _, _, _, _ -> error("host preparation unavailable") },
    val hostDiscard: suspend (String, Long) -> Unit = { _, _ -> error("host discard unavailable") },
    val hostRevoke: suspend (String, String, Long) -> dev.zigmini.core.HostRevocation = { _, _, _ -> error("host revoke unavailable") },
    /** Replaces the content-resolver decode of a picked memo photo (production reads it off the main thread). */
    val prepare: ((Uri) -> Attachment)? = null,
    /** `GET /api/settings/voice` as [GatewayApi.voiceEnabled] answers it: null when unknown. */
    val voiceSetting: suspend () -> Boolean? = { null },
    val notificationSettings: suspend () -> NotificationMode = { error("notification settings unavailable") },
    val saveNotificationSettings: suspend (NotificationMode) -> NotificationMode = { error("notification settings unavailable") },
    /** `GET /api/settings/language`: null when unknown; and the `PUT` that saves one. */
    val uiLanguage: suspend () -> GatewayLanguage? = { null },
    val saveUiLanguage: suspend (UiLanguage) -> UiLanguage = { it },
    /** `GET /api/settings/fonts` as [GatewayApi.fonts] answers it; the default is an older gateway without fonts. */
    val fonts: suspend () -> GatewayFonts? = { null },
    /** `GET` of an `{enabled}` setting by path ([ENGINE_CHECK_PATH], [OUTPUT_CHECK_PATH]): null when unknown; and its `PUT`. */
    val settingEnabled: suspend (String) -> Boolean? = { null },
    val saveSettingEnabled: suspend (String, Boolean) -> Boolean = { _, enabled -> enabled },
    /** `GET /api/settings/formal-verification`, the `PUT` of one tool's switch, and the `POST` of one tool's Install action. */
    val formalSettings: suspend () -> FormalSettings? = { null },
    val saveFormal: suspend (String, Boolean) -> FormalSettings = { _, _ -> error("formal verification is not configured") },
    val installFormal: suspend (String) -> FormalSettings = { error("formal verification is not configured") },
    /** `GET /api/update/status` as [GatewayApi.updateStatus] answers it: null when unknown. */
    val updateStatus: suspend () -> JsonElement? = { null },
    /** `POST /api/update` with the version asked for, as [GatewayApi.requestUpdate] answers it. */
    val requestUpdate: suspend (String) -> UpdateAnswer = { error("requestUpdate is not configured") },
    /** `GET /api/update/state` as [GatewayApi.updateState] answers it (JSON null when no update ran). */
    val updateState: suspend () -> JsonElement = { error("updateState is not configured") },
    /** Replace the push-to-talk recorder: [startRecorder] begins, [stopRecorder] returns the recording. */
    val startRecorder: (() -> Unit)? = null,
    val stopRecorder: (() -> ByteArray?)? = null,
    /** `POST /api/voice` with a finished recording. */
    val voice: suspend (ByteArray) -> Unit = { error("voice is not configured") },
    /** `GET /api/profile`; null leaves the profile as it is. */
    val profile: suspend () -> AgentProfile? = { null },
    /** `GET /api/profile/icon?v=` with the version asked for. */
    val profileIcon: suspend (String) -> ByteArray = { error("profile icon is not configured") },
    /** `GET /api/app/version` as [GatewayApi.appVersion] answers it, `POST /api/app/download-link`, and the browser intent. */
    val appVersion: suspend () -> ServedApp? = { null },
    /** `GET /api/settings/voice/install` as [GatewayApi.voiceInstall] answers it. */
    val voiceInstall: suspend () -> VoiceInstallStatus? = { null },
    val appDownloadLink: suspend () -> String = { error("appDownloadLink is not configured") },
    /** `GET /api/manual?lang=` as [GatewayApi.manual] answers it. */
    val manual: suspend (ManualLang) -> ManualResult = { ManualResult.Missing },
    /** The phone accounts routes as ui/AccountsSettings.kt answers them; the default is a gateway without them (404). */
    val accounts: suspend () -> AccountsListing? = { null },
    val accountsStatus: suspend () -> AccountsStatus? = { null },
    val startAccountLogin: suspend (String, String?) -> AccountLogin? = { _, _ -> error("accounts are not configured") },
    val signInOnceMore: suspend (String, String) -> AccountLogin? = { _, _ -> error("accounts are not configured") },
    val accountLogin: suspend () -> AccountLogin? = { error("accounts are not configured") },
    val answerAccountLogin: suspend (String, String) -> AccountLogin? = { _, _ -> error("accounts are not configured") },
    val cancelAccountLogin: suspend () -> AccountLogin? = { error("accounts are not configured") },
    val saveAccountKey: suspend (String, String) -> String? = { _, _ -> error("accounts are not configured") },
    val pinAccount: suspend (String, String?) -> Unit = { _, _ -> error("accounts are not configured") },
    val testAccount: suspend (String, String) -> AccountCheck = { _, _ -> error("accounts are not configured") },
    val removeAccount: suspend (String, String) -> Unit = { _, _ -> error("accounts are not configured") },
    val openUrl: (String) -> Unit = {},
    /** `GET /api/usage` as [GatewayApi.usage] answers it; the default is a gateway without it (404). */
    val usage: suspend () -> Usage? = { null },
    /** `GET /api/resources` of the gateway with this id as [GatewayApi.resources] answers it; the default is a gateway without it (404). */
    val resources: suspend (String) -> Resources? = { null },
    /** `GET /api/works/<id>` as [GatewayApi.workDetail] answers it; the default is a gateway without it (404). */
    val workDetail: suspend (String) -> WorkDetail = { throw GatewayException(404, "http_404") },
    /** The requests of a work's conversation; null: nothing opens one. */
    val talk: WorkTalkCalls? = null,
)

class AppModel internal constructor(
    app: Application,
    private val testHooks: AppModelTestHooks?,
    private val gateways: GatewayStore = GatewayStore(app),
    private val http: OkHttpClient = GatewayApi.defaultHttpClient(),
    /** Where gateway calls run; tests run them in place so the main looper alone orders the work. */
    private val ioDispatcher: CoroutineDispatcher = Dispatchers.IO,
) : AndroidViewModel(app) {
    constructor(app: Application) : this(app, null)

    private val prefs = app.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
    private val recorder = PushToTalk(app)
    private val player = ReplyPlayer(app)
    private var loaded: List<Envelope> = testHooks?.initialHistory.orEmpty()
    private var newest = loaded.maxOfOrNull { it.seq ?: 0 } ?: 0L
    private val deltas = DeltaBuffer()
    private var deltaFlush: Job? = null

    /** Bug 119 counters for tests: chat frames applied, and of those the ones that also rebound the inbox cards. */
    internal var chatApplies = 0
        private set
    internal var cardBinds = 0
        private set
    private val pendingReportSpeech = mutableSetOf<Long>()
    private val spokenReportSpeech = mutableSetOf<Long>()
    private val memoClientId = "android-${UUID.randomUUID()}"
    private val userAgent = userAgent()

    private val _ui = MutableStateFlow((testHooks?.initialState ?: gatewayState(gateways.list())).withSavedTexts())
    private val hostSent = mutableMapOf<String, () -> Unit>()
    val ui: StateFlow<UiState> = _ui

    private var session = if (testHooks != null) Session(null, null) else gateways.list().activeEntry.let { entry ->
        Session(entry, entry?.let { gateways.secrets(it.gatewayId).load() })
    }
    private var api = newApi(_ui.value.serverUrl, session)
    /** Every job of the current session; a gateway switch cancels it so a late answer of the old gateway lands nowhere. */
    private var sessionJob = SupervisorJob(viewModelScope.coroutineContext[Job])
    private val scope: CoroutineScope get() = CoroutineScope(viewModelScope.coroutineContext + sessionJob)
    private var socket: GatewaySocket? = null
    /**
     * Whether the current socket connection has delivered its `state.snapshot`, the only activity baseline it gets: before
     * it an `activity.updated` frame has nothing to compare its revision against, after it a second snapshot is ignored.
     */
    private var activitySnapshotSeen = false
    /** Same handshake for the work status list: this connection's snapshot is its baseline for `work.status` revisions. */
    private var workStatusSnapshotSeen = false

    /**
     * The conversation whose preview was asked again because the gateway held its plain New session (plan
     * force-rotate-6f7ef2d9, command 2). That answer opens the dialog only when something holds or refuses the change.
     */
    private var heldRotate: String? = null
    private val dismissingWork = mutableSetOf<String>()
    val images: ImageLoader = HttpImageLoader(userAgent, saver = { bytes, mime, name -> saveToGallery(app.contentResolver, bytes, mime, name) }) { url ->
        val a = api
        if (isServerUrl(url, a.base.toString())) ImageAccess(a.http, a.authHeaders()) else ImageAccess(http)
    }
    private var statusCheck: Job? = null
    /** The enrollment in progress; it may wait minutes for the computer. */
    private var enrollment: Job? = null
    /** Takes the request that [enrollment] waits for back on the computer; null while there is none. */
    private var withdraw: (() -> Unit)? = null
    private var inboxLoad: Job? = null
    /**
     * Bug 166: the connection generation whose failed first list is asked for again on its next socket frame (null: none),
     * and the last generation that used its one automatic retry.
     */
    private var inboxRetry: Long? = null
    private var inboxRetried = -1L
    private var connectionGeneration = 0L
    private var notificationGeneration = 0L
    private var securityLoad: Job? = null
    private var allowedLoad: Job? = null
    private var baselineLoad: Job? = null
    private var accountsLoad: Job? = null
    private var accountLoginWatch: Job? = null
    /** Counts this phone's own sign-in requests, so a read that started before one of them never overwrites its answer. */
    private var accountLoginRequests = 0
    /** When the usage was last asked for; null makes the next look of its panel ask at once (core [usageDue]). */
    private var usageAskedAt: Long? = null
    private var usageLoad: Job? = null
    /** The gateway in use has no `GET /api/works/<id>` (an older one): a detail shows what the board knows, and nothing is asked. */
    private var workDetailsMissing = false
    private var workDetailLoad: Job? = null
    private val talks = WorkTalks(
        _ui, { scope },
        testHooks?.talk ?: object : WorkTalkCalls {
            override suspend fun older(workId: String, before: String) = remote { workChatOlder(workId, before) }
            override suspend fun send(message: WorkMessage<Attachment>, images: List<String>) = remote { sendWorkMessage(message, images) }
            override suspend fun stop(workId: String, stop: WorkStop) = remote { stopWorkChat(workId, stop) }
            override suspend fun upload(photo: Attachment) = this@AppModel.upload(photo)
        },
        transmit = ::transmit,
        held = { card -> securityHoldOf(card)?.let { hold -> updateSecurity { it.apply(hold) } } },
        stopFailed = { _ui.update { it.copy(notice = I18n.t(WorkChatStrings, "workchat.stop.failed", it.uiLanguage)) } },
    )
    private val memos = MemoSync(
        object : MemoCalls {
            override suspend fun read() = if (testHooks != null) testHooks.memo() else remote { memo() }
            override suspend fun save(text: String?, images: List<String>?) =
                if (testHooks != null) testHooks.saveMemo(text, images) else remote { saveMemo(text, memoClientId, images) }
        },
        connection = { _ui.value.run { if (connection == GatewaySocket.State.OPEN) outbox.connection else null } },
        scope = { scope },
        io = { requests -> io { requests() } },
        changed = { memo ->
            _ui.update { it.copy(memoText = memo.text, memoImages = memo.images) }
            _ui.value.activeGateway?.let { gateways.saveMemoDraft(it, memo.draft) }
        },
        pause = { delay(MEMO_DEBOUNCE_MS) },
    )

    init {
        startMemo()
        // Whatever closes the conversation in the state, the gateway hears of it.
        viewModelScope.launch { _ui.map { it.talk.workId }.distinctUntilChanged().collect { talks.tell() } }
        if (testHooks == null) {
            if (_ui.value.serverUrl.isBlank()) _ui.update { it.copy(screen = Screen.Pairing) } else refresh()
            loadGatewayAvatars()
        } else syncDecisionDetails()
    }

    private fun newApi(url: String, s: Session) =
        GatewayApi(url.ifBlank { "http://127.0.0.1" }, { s.credential }, userAgent, http, legacyCookie = { s.entry?.legacyCookie == true }, pin = s.entry?.pin)

    /** Runs [call] off the main thread on the API of the session current now, so a gateway switch cannot redirect it. */
    private suspend fun <T> remote(call: GatewayApi.() -> T): T {
        val a = api
        return withContext(ioDispatcher) { a.call() }
    }

    private fun gatewayState(list: GatewayList): UiState {
        val entry = list.activeEntry
        val settings = entry?.let { gateways.settings(it.gatewayId) }
        val fonts = settings?.getString(GatewayStore.KEY_FONTS, null)?.let { text -> gatewayFontsOf(runCatching { GatewayJson.parseToJsonElement(text) }.getOrNull()) }
        return UiState(
            fonts = fonts,
            font = entry?.let { fonts?.current?.let { font -> keptFont(it.gatewayId, font) } },
            serverUrl = defaultServer(entry?.baseUrl),
            ttsEnabled = settings?.getBoolean(KEY_TTS, false) ?: false,
            uiLanguage = languageWith(entry?.gatewayId),
            voiceAvailable = settings?.getBoolean(GatewayStore.KEY_VOICE, true) ?: true,
            onWindows = settings?.getBoolean(GatewayStore.KEY_WINDOWS, false) ?: false,
            gateways = list.entries,
            activeGateway = list.active,
            // The device's own choices are read here, so the fresh state of a gateway switch has them too.
            themeChoice = themeChoiceOf(prefs.getString(GatewayStore.KEY_THEME, null)),
            lowSpec = prefs.getBoolean(GatewayStore.KEY_LOW_SPEC, false),
            hand = handOf(prefs.getString(GatewayStore.KEY_HAND, null)),
            usageSide = usageSideOf(prefs.getString(KEY_USAGE_SIDE, null)),
            sideFolded = prefs.getBoolean(KEY_SIDE_FOLDED, false),
        )
    }

    private fun languageWith(id: String?): UiLanguage = gateways.languageWith(id)

    /** The phone may have another language now: the system builds the activity anew for that, but this model stays. */
    fun followPhoneLanguage() = _ui.update { it.copy(uiLanguage = languageWith(it.activeGateway)) }

    /** Bug 717: the active gateway's unconfirmed texts, from its own settings: another gateway never gets them. */
    private fun UiState.withSavedTexts() = copy(outbox = activeGateway?.let { this@AppModel.gateways.outbox(it) } ?: Outbox())

    /** Bug 979: the same for the words that the active gateway's memo has not got yet. */
    private fun startMemo() = memos.start(_ui.value.activeGateway?.let(gateways::memoDraft))

    /** [refusals]: the [AppStrings] group whose sentences replace the gateway's refusal codes of this action. */
    private fun io(action: () -> String? = { null }, refusals: String? = null, block: suspend () -> Unit) = scope.launch {
        try {
            block()
            clearErrorNotice()
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            val sentence = (e as? GatewayException)?.let { "$refusals.${it.error}" }?.takeIf { it in AppStrings }
            showErrorNotice(sentence?.let { tx(it) } ?: describe(e, action()))
        }
    }

    private fun showErrorNotice(text: String) = _ui.update {
        it.copy(busy = false, notice = text, errorNotice = text, errorNoticeAt = System.currentTimeMillis(),
            errorNoticeCount = noticeRepeatCount(it.errorNotice.takeIf { _ -> it.notice == it.errorNotice }, it.errorNoticeCount, text))
    }

    private fun clearErrorNotice() = _ui.update {
        if (noticeClearsOnRecovery(it.notice, it.errorNotice)) it.copy(notice = null, errorNotice = null, errorNoticeCount = 0) else it
    }

    private fun describe(e: Exception, action: String? = null): String = when {
        e is GatewayException -> noticeHttpText(action, e.status, e.error, _ui.value.uiLanguage)
        isPinMismatch(e) -> I18n.t(GatewayFailureStrings, "gateway.failure.OtherComputer", _ui.value.uiLanguage)
        e is IllegalArgumentException -> tx("app.badAddress")
        else -> (action?.let { tx("app.failed", "action" to it) } ?: "") + tx("app.unreachable", "detail" to (e.message ?: e::class.simpleName.orEmpty()))
    }

    fun dismissNotice() = _ui.update { it.copy(notice = null, errorNotice = null, errorNoticeCount = 0) }

    /**
     * Enrolls by hand, without the camera. [code] is the `zigmini://enroll` text that "Copy the enrollment text" on the Mac's
     * device enrollment page copies; its own address wins, so [url] can be empty. A bare token still works with a [url].
     */
    fun addGateway(url: String, code: String) {
        val text = code.trim()
        if (text.startsWith("zigmini://")) return enrollScanned(text)
        val trimmed = url.trim().trimEnd('/')
        val notice = when {
            trimmed.toHttpUrlOrNull() == null -> tx("app.badAddress")
            !isAllowedGatewayUrl(trimmed) -> tx("app.externalHttp")
            !isEnrollToken(text) -> tx("app.badToken")
            else -> {
                enroll(trimmed, text, null, null, null)
                return
            }
        }
        _ui.update { it.copy(notice = notice) }
    }

    fun showCameraHelp(help: CameraHelp?) = _ui.update { it.copy(cameraHelp = help) }

    /** A scanned (or pasted) `zigmini://enroll` text: enrolls with the gateway it names. */
    fun enrollScanned(text: String) {
        val payload = parseEnrollPayload(text)
        if (payload == null) {
            val address = Regex("[?&]u=([^&]*)").find(text)?.groupValues?.get(1)
                ?.let(::decodeEnrollValue)
            val external = address?.toHttpUrlOrNull() != null && !isAllowedGatewayUrl(address)
            val notice = when {
                isNewerEnrollPayload(text) -> "app.newerEnrollQr"
                isHomeWifiEnrollPayload(text) -> "app.homeWifiQr"
                external -> "app.externalHttp"
                else -> "app.notEnrollQr"
            }
            _ui.update { it.copy(notice = tx(notice)) }
            return
        }
        enroll(payload.baseUrl, payload.token, payload.gatewayId, payload.agentName, payload.pin)
    }

    /**
     * The credential a new enrollment with gateway [id] replaces. It leaves the phone only over a connection checked with [pin],
     * and not for a computer with another fingerprint than the one the credential was saved with.
     */
    private fun replacedCredential(id: String?, pin: String?): String? {
        if (id == null || pin == null) return null
        val entry = gateways.list().entries.firstOrNull { it.gatewayId == id } ?: return null
        return if (entry.pin == null || entry.pin == pin) gateways.secrets(id).load() else null
    }

    /** Ends the wait for the computer: the user's Cancel, a new enrollment, a switch to another gateway or a removal. */
    fun cancelEnrollment() {
        enrollment?.cancel()
        withdraw?.invoke()
        withdraw = null
        _ui.update { it.copy(enrollWait = null, pairingMessage = null) }
    }

    /** Not a child of the waiting job or of the session, which end now. When it fails, the request ends by its own time limit. */
    private fun withdrawEnrollment(gateway: GatewayApi, claim: String) {
        viewModelScope.launch {
            try {
                withContext(ioDispatcher) { gateway.withdrawEnrollment(claim) }
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                Log.w("AppModel", "could not take the enrollment request back", e)
            }
        }
    }

    private fun enroll(url: String, token: String, expectedId: String?, name: String?, pin: String?) {
        cancelEnrollment()
        enrollment = io({ tx("app.action.enroll") }, refusals = "app.enroll") { exchange(url, token, expectedId, name, pin) }
    }

    private suspend fun exchange(url: String, token: String, expectedId: String?, name: String?, pin: String?) {
        _ui.update { it.copy(busy = true) }
        val gateway = GatewayApi(url, { null }, userAgent, http, pin = pin)
        val answer = try {
            withContext(ioDispatcher) {
                gateway.exchange(token, enrollDeviceName(_ui.value.uiLanguage), Build.MODEL ?: "Android", replacedCredential(expectedId, pin))
            }
        } catch (e: IOException) {
            if (!isPinMismatch(e)) throw e
            _ui.update { it.copy(notice = tx("app.gatewayMismatch")) }
            return
        } finally {
            _ui.update { it.copy(busy = false) }
        }
        if (expectedId != null && answer.gatewayId != expectedId) {
            _ui.update { it.copy(notice = tx("app.gatewayMismatch")) }
            return
        }
        val result = when (answer) {
            is EnrollResult -> answer
            is EnrollPending -> awaitApproval(gateway, answer) ?: return
        }
        gateways.secrets(result.gatewayId).save(result.credential)
        val known = gateways.list()
        val entry = GatewayEntry(result.gatewayId, url, System.currentTimeMillis(), name = name ?: known.entries.firstOrNull { it.gatewayId == result.gatewayId }?.name, pin = pin)
        activate(known.with(entry))
    }

    /**
     * Shows the number of [request] and asks for its outcome every [POLL_MS] until someone answers on the computer. Null: it
     * was denied or has ended, and the screen says so. A computer that cannot be reached for a while does not end the wait.
     */
    private suspend fun awaitApproval(gateway: GatewayApi, request: EnrollPending): EnrollResult? {
        withdraw = { withdrawEnrollment(gateway, request.claim) }
        var wait = EnrollWait(request.code, request.msLeft)
        while (true) {
            _ui.update { it.copy(enrollWait = wait) }
            delay(POLL_MS)
            try {
                // An answer that arrives after a cancel ends here: withContext throws instead of returning it.
                when (val progress = withContext(ioDispatcher) { gateway.enrollProgress(request.claim) }) {
                    is EnrollProgress.Allowed -> {
                        withdraw = null
                        return progress.result
                    }
                    is EnrollProgress.Waiting -> wait = EnrollWait(progress.code, progress.msLeft)
                    EnrollProgress.Denied -> return enrollmentOver(tx("app.enroll.denied"))
                }
            } catch (e: IOException) {
                if ((e as? GatewayException)?.error == "request_ended") return enrollmentOver(tx("app.enroll.request_ended"))
                if (isPinMismatch(e) || (e is GatewayException && e.status < 500 && e.status != 429)) {
                    enrollmentOver(null)
                    throw e
                }
                // The time left is not known any more: the gateway counts it.
                wait = EnrollWait(wait.code, null, tx("app.enroll.offline"))
            }
        }
    }

    private fun enrollmentOver(message: String?): EnrollResult? {
        withdraw = null
        _ui.update { it.copy(enrollWait = null, pairingMessage = message) }
        return null
    }

    fun selectGateway(id: String) {
        val list = gateways.list()
        // The gateway in use, picked again: its screen of More closes for the chat, as the connection screen did.
        if (list.active == id || list.entries.none { it.gatewayId == id }) return _ui.update { it.at(withoutGatewayScreen(it.page, it.morePage)) }
        activate(list.select(id))
    }

    /** Removes gateway [id] and its credential and settings from this phone; the gateway still lists the device until revoked there. */
    fun removeGateway(id: String) {
        val list = gateways.list()
        val next = list.without(id)
        cancelEnrollment()
        gateways.forget(id)
        ReminderNotifier(getApplication()).forgetGateway(id)
        if (list.active == id) activate(next) else {
            gateways.save(next)
            _ui.update { it.copy(gateways = next.entries, gatewayAvatars = it.gatewayAvatars - id) }
            ConnectionService.start(getApplication())
        }
    }

    private fun UiState.at(place: PagePlace) = copy(page = place.page, morePage = place.more)

    /** Goes to the page that [shown] makes of the state ([pageShown], [moreShown]). A detail of a work that closes on the way takes its read with it. */
    private fun goTo(shown: (UiState) -> UiState) {
        _ui.update(shown)
        if (_ui.value.workDetail == null) workDetailLoad?.cancel()
    }

    /** Shows [page] (work 52664c6d): the bar and the rail, and Back, which leads to the chat. The inbox reads its list again when it opens. */
    fun openPage(page: AppPage) {
        goTo { pageShown(it, page) }
        if (page == AppPage.Inbox && _ui.value.connection == GatewaySocket.State.OPEN) {
            loadInbox(reset = true)
            reloadSecurity()
        }
    }

    /**
     * Shows a screen of the More page, or its list for null. The screen that was open closes. The accounts, the security
     * lists and the manual open through the functions that also read them; the gateway screen needs an enrolled gateway,
     * as the connection screen did.
     */
    fun openMore(sub: MorePage?) {
        when (sub) {
            MorePage.Accounts -> openAccounts()
            MorePage.Security -> openAllowedValues()
            MorePage.Manual -> openManual(manualLangOf(_ui.value.uiLanguage))
            MorePage.Gateway, MorePage.Language, MorePage.Version, null -> goTo {
                if (sub == MorePage.Gateway && it.activeGateway == null) it else moreShown(it, sub)
            }
        }
    }

    /**
     * A tapped notification (improvement 88): switches to the gateway it came from and opens its item, the inbox for a
     * work question and the chat otherwise. A notification of a gateway since removed from this phone only opens the app.
     */
    fun openNotification(target: NotifyTarget) {
        val list = gateways.list()
        if (list.entries.none { it.gatewayId == target.gatewayId }) return
        if (list.active != target.gatewayId) activate(list.select(target.gatewayId))
        val question = target.itemType == ITEM_QUESTION
        _ui.update { it.copy(inboxFocus = if (question) target.itemId else null) }
        openPage(if (question) AppPage.Inbox else AppPage.Chat)
    }

    fun inboxFocusHandled() = _ui.update { it.copy(inboxFocus = null) }

    /** Opens the inbox at the question [id] (a decision id), as a tapped notification does: the button of a work's detail, and the link of a chat card. */
    fun openInboxAt(id: String) {
        _ui.update { it.copy(inboxFocus = id) }
        openPage(AppPage.Inbox)
    }

    /** Saves [list] and switches to its active gateway with a fresh session and a fresh screen state. */
    private fun activate(list: GatewayList) {
        cancelEnrollment()
        gateways.save(list)
        stopChat()
        statusCheck?.cancel()
        // The service serves every gateway: it only picks up the changed list, the other gateways' sockets stay open.
        ConnectionService.start(getApplication())
        sessionJob.cancel()
        sessionJob = SupervisorJob(viewModelScope.coroutineContext[Job])
        val entry = list.activeEntry
        session = Session(entry, entry?.let { gateways.secrets(it.gatewayId).load() })
        api = newApi(entry?.baseUrl.orEmpty(), session)
        shownIcon = null
        _ui.value = gatewayState(list).copy(screen = if (entry == null) Screen.Pairing else Screen.Loading).withSavedTexts()
        startMemo()
        wantedFont = _ui.value.font?.id
        refresh()
        loadGatewayAvatars()
    }

    /** Drops the active gateway's credential (the gateway no longer knows this device); the entry stays for a new enrollment. */
    private fun dropCredential() {
        session.credential = null
        session.entry?.let { gateways.secrets(it.gatewayId).clear() }
        ConnectionService.start(getApplication())
    }

    fun retryGateway() {
        val currentSocket = socket
        if (currentSocket == null) refresh() else currentSocket.reconnectNow()
    }

    fun refresh() = checkStatus()

    private fun checkStatus(firstDelay: Boolean = false) {
        statusCheck?.cancel()
        statusCheck = io {
            if (_ui.value.serverUrl.isBlank() || (testHooks == null && session.credential == null)) {
                _ui.update { it.copy(screen = Screen.Pairing, busy = false, gatewayFailure = null) }
                return@io
            }
            if (!firstDelay) _ui.update { it.copy(busy = it.screen != Screen.Unreachable) }
            onPairingStatus(statusRetrying(firstDelay))
        }
    }

    /**
     * An entry moved from the single-gateway setup has a provisional id and also sends the cookie. Once its gateway answers
     * `GET /api/gateway`, the entry takes the real id and stops sending the cookie; a 404 (an older gateway) or a failure
     * leaves it as it is until the next check.
     */
    private suspend fun confirmGatewayId() {
        val s = session
        val entry = s.entry?.takeIf { it.legacyCookie } ?: return
        val a = api
        val info = withContext(ioDispatcher) { a.gateway() } ?: return
        if (s !== session) return
        val list = gateways.list().confirm(entry.gatewayId, info.gatewayId)
        val confirmed = list.entries.first { it.baseUrl == entry.baseUrl && !it.legacyCookie && (it.gatewayId == info.gatewayId || it.gatewayId == entry.gatewayId) }
        gateways.rename(entry.gatewayId, confirmed.gatewayId)
        gateways.save(list)
        s.entry = confirmed
        _ui.update { it.copy(gateways = list.entries, activeGateway = list.active) }
    }

    /**
     * Only a valid pairing reply reaches [onPairingStatus]. Failed checks release the loading screen
     * and are retried without dropping the device credential (bug 51).
     */
    private suspend fun statusRetrying(firstDelay: Boolean): PairingStatus {
        if (firstDelay) delay(POLL_MS)
        while (true) {
            try {
                confirmGatewayId()
                return remote { status() }
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                _ui.update {
                    // A failure that is new closes the gateway screen of More, so the failure shows; one opened from the failure screen stays.
                    (if (it.screen == Screen.Unreachable) it else it.at(withoutGatewayScreen(it.page, it.morePage)))
                        .copy(screen = Screen.Unreachable, busy = false, gatewayFailure = transportFailure(e))
                }
            }
            delay(POLL_MS)
        }
    }

    private fun onPairingStatus(status: PairingStatus) {
        when (status.state) {
            "approved" -> startChat()
            "pending" -> {
                _ui.update { it.copy(screen = Screen.Pairing, busy = false, gatewayFailure = null, pairingMessage = null) }
                checkStatus(firstDelay = true)
            }
            else -> {
                if (clearsCredential(status.state, session.credential != null)) dropCredential()
                val message = if (status.state == "denied") tx("app.enroll.denied") else null
                _ui.update { it.copy(screen = Screen.Pairing, busy = false, gatewayFailure = null, pairingMessage = message) }
            }
        }
    }

    private fun startChat() {
        _ui.update {
            it.copy(screen = if (it.gatewayFailure == null) Screen.Chat else Screen.Unreachable,
                busy = false, pairingMessage = null)
        }
        if (socket != null) return
        ConnectionService.start(getApplication())
        val socketScope = scope
        socket = GatewaySocket(api, BuildConfig.VERSION_NAME, object : GatewaySocket.Listener {
            override fun onState(state: GatewaySocket.State) {
                socketScope.launch { onSocketState(state) }
            }

            override fun onFailure(state: GatewaySocket.State, failure: GatewaySocket.Failure) {
                socketScope.launch {
                    val reason = when (failure) {
                        GatewaySocket.Failure.Closed -> GatewayFailure.Reason.Disconnected
                        GatewaySocket.Failure.Rejected -> GatewayFailure.Reason.Rejected
                        is GatewaySocket.Failure.Transport -> {
                            val status = failure.httpStatus
                            when (status) {
                                null, 101 -> transportFailure(failure.cause)
                                in 200..299 -> GatewayFailure.Reason.Handshake
                                else -> gatewayHttpFailure(status)
                            }
                        }
                    }
                    onSocketState(state, reason)
                }
            }

            override fun onEnvelope(envelope: Envelope) {
                socketScope.launch { receive(envelope) }
            }
        }).also { it.start() }
        memos.load()
    }

    private fun stopChat() {
        hostSent.clear()
        socket?.stop()
        socket = null
        deltaFlush?.cancel()
        deltaFlush = null
        deltas.drain()
        loaded = emptyList()
        newest = 0
        pendingReportSpeech.clear()
        spokenReportSpeech.clear()
        player.stop()
        inboxLoad?.cancel()
        securityLoad?.cancel()
        allowedLoad?.cancel()
        baselineLoad?.cancel()
        commandsLoad?.cancel()
        accountsLoad?.cancel()
        accountLoginWatch?.cancel()
        usageLoad?.cancel()
        workDetailLoad?.cancel()
        updateLoad?.cancel()
        talks.lost()
        usageAskedAt = null
        workDetailsMissing = false
        activitySnapshotSeen = false
        workStatusSnapshotSeen = false
        connectionGeneration++
        _ui.update {
            // The gateway's own pages and screens close with its data. This runs for a switch, a removal and a refused device, never for a connection that is only lost.
            it.at(withoutGatewayData(it.page, it.morePage)).copy(
                hostSupported = false, hostDrafts = emptyMap(), sentDocuments = emptyMap(),
                sendModes = false, sessionChanges = emptySet(),
                inbox = InboxState(), inboxLoading = false, inboxError = null, focusAction = null, focusBookmark = null, bookmark = null,
                security = SecurityHolds(), allowedValues = SecurityAllowedValues(), securityBaseline = SecurityBaseline(),
                commands = null, commandsLoading = false, commandsError = null, activity = null,
                workStatus = null, manual = null, referenceConv = null, draftReferences = emptyList(),
                appUpdate = null, appDownloadBusy = false, voiceInstall = null, updateBusy = false, updateLine = null, updateEnded = false, accounts = AccountsState(),
                newSessionRequest = null, forceStatus = null, usage = UsageView(), workDetail = null, workTalks = false, talk = WorkTalk(),
            )
        }
    }

    private fun transportFailure(error: Throwable): GatewayFailure =
        gatewayTransportFailure(error, getApplication<Application>().getSystemService(ConnectivityManager::class.java).activeNetwork != null)

    internal fun onSocketState(state: GatewaySocket.State, failure: GatewayFailure? = null) {
        // Anything but OPEN starts a new connection generation: the activity shown belongs to the connection that reported
        // it, and the next connection's snapshot is the new baseline (a restarted gateway may count revisions from 1 again).
        if (state != GatewaySocket.State.OPEN) {
            activitySnapshotSeen = false
            // The preview asked again after a refusal answers one socket: a lost connection ends that wait.
            heldRotate = null
            talks.lost()
            updateLoad?.cancel()
            connectionGeneration++
            notificationGeneration++
        }
        _ui.update {
            // A failure that is new closes the gateway screen of More, so the failure screen shows. Every other page stays as it is.
            (if (failure != null && it.screen != Screen.Unreachable) it.at(withoutGatewayScreen(it.page, it.morePage)) else it).copy(
                screen = when (state) {
                    GatewaySocket.State.OPEN -> if (it.screen == Screen.Unreachable) Screen.Chat else it.screen
                    GatewaySocket.State.CONNECTING -> it.screen
                    GatewaySocket.State.CLOSED, GatewaySocket.State.UNAUTHORIZED -> if (failure != null) Screen.Unreachable else it.screen
                },
                gatewayFailure = when (state) {
                    GatewaySocket.State.OPEN -> null
                    GatewaySocket.State.CONNECTING -> it.gatewayFailure
                    GatewaySocket.State.CLOSED, GatewaySocket.State.UNAUTHORIZED -> failure
                },
                busy = if (failure != null) false else it.busy,
                connection = state,
                hostSupported = if (state == GatewaySocket.State.OPEN) it.hostSupported else false,
                // Both belong to the connection that reported them; the next connection's snapshot carries the current ones.
                sendModes = if (state == GatewaySocket.State.OPEN) it.sendModes else false,
                sessionChanges = if (state == GatewaySocket.State.OPEN) it.sessionChanges else emptySet(),
                outbox = if (state == GatewaySocket.State.OPEN) it.outbox.opened() else it.outbox.offline(),
                hostDrafts = if (state == GatewaySocket.State.OPEN) it.hostDrafts else it.hostDrafts.mapValues { (_, d) ->
                    d.copy(open = false, picker = null, directory = null, listing = dev.zigmini.core.HostListing(emptyList()), busy = false, request = d.request + 1)
                },
                activity = if (state == GatewaySocket.State.OPEN) it.activity else null,
                inbox = if (state == GatewaySocket.State.OPEN) it.inbox else it.inbox.dropDetailRequests(),
                security = if (state == GatewaySocket.State.OPEN) it.security else it.security.disconnected(),
                allowedValues = if (state == GatewaySocket.State.OPEN) it.allowedValues else it.allowedValues.copy(loading = false, busy = false),
                securityBaseline = if (state == GatewaySocket.State.OPEN) it.securityBaseline else it.securityBaseline.copy(loading = false, busy = false),
                // The attention notice belongs to the connection that reported it; the next snapshot carries the current one.
                accounts = if (state == GatewaySocket.State.OPEN) it.accounts else it.accounts.copy(attention = emptyList(), loading = false),
                // The preview answers one socket and the status is never stored: neither outlives the connection.
                newSessionRequest = if (state == GatewaySocket.State.OPEN) it.newSessionRequest else null,
                forceStatus = if (state == GatewaySocket.State.OPEN) it.forceStatus else null,
            )
        }
        if (state != GatewaySocket.State.OPEN) {
            workStatusSnapshotSeen = false
            _ui.update { it.copy(workStatus = null) }
        }
        when (state) {
            GatewaySocket.State.OPEN -> {
                clearErrorNotice()
                // What the last connection said about the usage and the work details no longer holds: the usage is read at the
                // next look of its panel, and a gateway that had neither may have them now.
                usageAskedAt = null
                workDetailsMissing = false
                _ui.update { if (it.usage.supported == false) it.copy(usage = UsageView()) else it }
                // A socket answer sent before the drop shows its outcome in the fresh inbox snapshot below.
                _ui.update { it.copy(loadingOlder = false, inbox = it.inbox.dropSocketSubmissions()) }
                val conv = _ui.value.chat.conv
                socket?.send(if (newest > 0) ClientMessages.historyGet(conv, after = newest) else ClientMessages.historyGet(conv, limit = HISTORY_PAGE))
                pendingReportSpeech.forEach(::requestReportHistory)
                loadInbox(reset = true)
                reloadSecurity()
                if (_ui.value.allowedValues.open) reloadAllowedValues()
                if (_ui.value.allowedValues.open) reloadSecurityBaseline()
                syncDecisionDetails()
                // A model.changed frame missed while offline.
                if (_ui.value.models != null) loadModels(again = true)
                // memo.updated frames missed while offline: the open panel shows the gateway's memo again. What was written meanwhile is saved.
                if (_ui.value.memoOpen || memos.state.draft != null) memos.load()
                loadProfile()
                loadVoiceSetting()
                val computer = loadUiLanguage()
                loadFonts()
                loadSecuritySettings()
                loadNotificationSettings()
                loadVoiceInstall(computer)
                loadUpdateStatus()
                loadUpdateState()
                loadAppVersion()
                loadAccounts()
            }
            GatewaySocket.State.UNAUTHORIZED -> {
                stopChat()
            }
            GatewaySocket.State.CONNECTING, GatewaySocket.State.CLOSED -> Unit
        }
    }

    /**
     * Bug 119: a live frame from the socket. `thinking.delta` is dropped; live `message.delta` frames are held for
     * [DELTA_BATCH_MS] and applied as one frame per answer; any other frame first applies the held deltas, so order stays.
     */
    internal fun receive(e: Envelope) {
        if (e.type.startsWith("work.chat.")) return talks.receive(e)
        changeOutbox { it.after(e) }
        if (e.type == "state.snapshot") {
            talks.connected(workChatOffered(e.data))
            val supported = hostDocumentsSupported(e.data)
            _ui.update { it.copy(hostSupported = supported, hostDrafts = if (supported) it.hostDrafts else it.hostDrafts.mapValues { (_, d) ->
                d.copy(open = false, busy = false, request = d.request + 1)
            }, bookmark = snapshotBookmark(e.data), sendModes = sendModesSupported(e.data), sessionChanges = sessionChangesAfter(it.sessionChanges, e)) }
            if (_ui.value.hostSupported) refreshHostDocuments()
            accountsAttentionOf(e.obj["accountsAttention"])?.let(::applyAccountsAttention)
            flushOutbox()
        }
        if (e.type == "attachment.updated" && e.str("state") == "revoked") {
            val id = e.str("attachmentId")
            _ui.update { state -> state.copy(sentDocuments = state.sentDocuments.mapValues { (_, sent) ->
                if (sent.attachmentId == id && sent.status != dev.zigmini.core.SENT_REVOKED) sent.copy(status = dev.zigmini.core.SENT_REVOKED, error = null) else sent
            }) }
        }
        if (e.type == "attachment.updated") {
            val draft = _ui.value.hostDrafts[e.conv] ?: return
            if (e.str("draftId") != draft.draftId) return
            changeHost(e.conv) { it.apply(e) }
            refreshHostDocuments(e.conv)
            return
        }
        // An input is settled only by the server's matching stored message, never WebSocket.send's enqueue result.
        if (e.type == "message.user") {
            val draft = _ui.value.hostDrafts[e.conv]
            val pending = draft?.submission
            val documents = dev.zigmini.core.messageDocuments(e.obj)
            if (draft != null && pending != null && e.seq != null && e.str("submissionId") == pending.id &&
                e.str("origin") == "owner-attachment" && documents.map { it.id } == draft.documents.map { it.id } &&
                documents.zip(draft.documents).all { (accepted, selected) ->
                    accepted.sha256 == selected.sha256 && accepted.bytes == selected.bytes && accepted.name == selected.name && accepted.format == selected.format
                }) {
                changeHost(e.conv) { HostDraft(e.conv) }
                hostSent.remove(pending.id)?.invoke()
            }
        }
        if (e.type == "error") {
            val pending = _ui.value.hostDrafts[e.conv]?.submission
            if (pending != null && e.str("submissionId") == pending.id) {
                changeHost(e.conv) { it.copy(submission = null, error = e.str("message") ?: "submission_rejected") }
                hostSent.remove(pending.id)
            }
        }
        if (inboxRetry == connectionGeneration) {
            inboxRetry = null
            loadInbox(reset = true)
        }
        when (streamFrameOf(e)) {
            StreamFrame.Drop -> Unit
            StreamFrame.Coalesce -> if (deltas.add(e)) deltaFlush = scope.launch {
                delay(DELTA_BATCH_MS)
                deltaFlush = null
                flushDeltas()
            }
            StreamFrame.Apply -> {
                flushDeltas()
                handleEnvelope(e)
            }
        }
    }

    private fun flushDeltas() {
        deltaFlush?.cancel()
        deltaFlush = null
        deltas.drain().forEach(::handleEnvelope)
    }

    internal fun handleEnvelope(e: Envelope) {
        when (e.type) {
            // Bug 203: global security frames must precede ChatState's conversation filter.
            "security-check.held", "security-check.state" -> (e.data as? JsonObject)?.let(::securityHoldOf)?.let { held ->
                updateSecurity { it.apply(held) }
                loadInbox(reset = true)
            }
            "security-check.resolved" -> reloadSecurity()
            "security-check.allowed-values.updated" -> if (_ui.value.allowedValues.open) {
                if (!_ui.value.allowedValues.busy) reloadAllowedValues()
                if (!_ui.value.securityBaseline.busy) reloadSecurityBaseline()
            }
            "thinking.delta" -> Unit
            "history" -> if (e.str("conv") == _ui.value.chat.conv) applyHistory(e.historyPage())
            "memo.updated" -> if (e.str("clientId") != memoClientId) {
                runCatching { GatewayJson.decodeFromJsonElement(Memo.serializer(), e.data) }.onSuccess(memos::noticed)
            }
            "bookmark.updated" -> bookmarkOf(e.data)?.let { mark -> _ui.update { it.copy(bookmark = mark) } }
            "profile.updated" -> (e.data as? JsonObject)?.let { data ->
                profileEvents++
                applyProfile(mergeProfile(currentProfile(), data))
            }
            "voice.updated" -> voiceUpdateOf(e.data)?.let { enabled ->
                voiceEvents++
                applyVoiceAvailable(enabled)
            }
            "security-check.updated" -> settingEnabledOf(e.data)?.let { enabled -> applySettingEvent(SettingId.ENGINE) { it.withEnabled(SettingId.ENGINE, enabled) } }
            "repo-security-check.updated" -> settingEnabledOf(e.data)?.let { enabled -> applySettingEvent(SettingId.OUTPUT) { it.withEnabled(SettingId.OUTPUT, enabled) } }
            "formal-verification.updated" -> formalSettingsOf(e.data)?.let { formal -> applySettingEvent(SettingId.FORMAL) { it.copy(formal = newerFormal(it.formal, formal)) } }
            "ui-language.updated" -> uiLanguageOf(e.data)?.let { lang ->
                languageEvents++
                applyUiLanguage(lang)
            }
            "fonts.updated" -> gatewayFontsOf(e.data)?.let { fonts ->
                fontEvents++
                applyFonts(fonts)
            }
            "notifications.updated" -> notificationModeOf(e.data)?.let { mode ->
                notificationGeneration++
                _ui.update { it.copy(notificationMode = mode, notificationsLoading = false, notificationsError = null) }
            }
            "voice.install.progress" -> voiceInstallProgressOf(e.data)?.let { progress ->
                installEvents++
                lastInstallProgress = progress
                _ui.update { s -> s.copy(voiceInstall = s.voiceInstall?.let { withVoiceProgress(it, progress) }) }
                // A finished install can turn voice on without a voice.updated frame (setting on AND installed.json).
                if (progress.state == "done") loadVoiceSetting()
            }
            "update.progress" -> updateLineOf(e.type, e.data, _ui.value.uiLanguage)?.let { line ->
                updateEvents++
                showRunningUpdate(line)
            }
            "update.result" -> {
                updateEvents++
                settleUpdate(e.data)
            }
            "version.available" -> versionNoticeOf(e.data)?.let { notice ->
                versionEvents++
                _ui.update { it.copy(versionNotice = notice, gatewayVersion = notice.current) }
            }
            "accounts.attention" -> accountsAttentionOf(e.data)?.let(::applyAccountsAttention)
            "accounts.updated" -> {
                // Bug 966: an account came, went or changed its place, and its number with it. The seen usage panel asks at once.
                usageLoad?.cancel()
                usageAskedAt = null
                _ui.update { it.copy(usage = it.usage.afterChange()) }
                if (_ui.value.accounts.open) loadAccounts()
            }
            "conversation.force.preview" -> {
                val preview = forcePreviewOf(e.data)
                val afterRefusal = heldRotate == e.conv
                if (afterRefusal) heldRotate = null
                _ui.update { state ->
                    val open = state.newSessionRequest
                    when {
                        // Only the answer for the conversation asked about fills the open dialog.
                        open != null -> if (open.conv == e.conv) state.copy(newSessionRequest = open.copy(preview = preview)) else state
                        // After a refusal the chat's error line already answered the press, so the plain confirm is not asked a
                        // second time (the web page does the same): the dialog opens only to say what holds or refuses the change.
                        afterRefusal && e.conv == state.chat.conv && newSessionStep(e.conv, preview) != NewSessionStep.Plain ->
                            state.copy(newSessionRequest = NewSessionRequest(e.conv, preview))
                        else -> state
                    }
                }
            }
            "session.force" -> sessionForceOf(e.data)?.let { status ->
                _ui.update { if (e.conv == it.chat.conv) it.copy(forceStatus = status) else it }
            }
            // Improvement 696: live only, like session.force. A running session change holds Ultra send and Swarm send.
            "session.transition" -> _ui.update { it.copy(sessionChanges = sessionChangesAfter(it.sessionChanges, e)) }
            "model.changed" -> runCatching { GatewayJson.decodeFromJsonElement(ModelInfo.serializer(), e.data) }
                .onSuccess(::showModels)
            // Every conversation's decisions: the inbox and its badge are global.
            "decision.updated" -> e.decisionUpdate()?.let { update ->
                update.decision.security?.let { hold -> updateSecurity { it.apply(hold) } }
                _ui.update { it.copy(inbox = it.inbox.applyUpdate(update).bindDisplayedCards(it.chat.actionRequests())) }
            }
            // This conversation's activity, only once this connection's snapshot gave it a baseline and only when newer.
            "activity.updated" -> e.activityUpdate()?.let { next ->
                if (!activitySnapshotSeen || e.conv != _ui.value.chat.conv) return
                _ui.update { if (it.activity == null || next.rev > it.activity.rev) it.copy(activity = next) else it }
            }
            // Every conversation's sessions and works, once this connection's snapshot gave the list a baseline and only when newer.
            "work.status" -> e.workStatusUpdate()?.let { next ->
                if (!workStatusSnapshotSeen) return
                _ui.update { if (it.workStatus == null || next.rev > it.workStatus.rev) it.copy(workStatus = next) else it }
                syncWorkDetail()
            }
            else -> {
                if (!workStatusSnapshotSeen) e.snapshotWorkStatus()?.let { snapshot ->
                    workStatusSnapshotSeen = true
                    _ui.update { it.copy(workStatus = snapshot) }
                    syncWorkDetail()
                }
                if (e.type == "state.snapshot" && !activitySnapshotSeen) {
                    e.snapshotActivity(_ui.value.chat.conv)?.let { snapshot ->
                        // Only a valid snapshot consumes this connection's handshake. An older gateway may validly omit
                        // activity; malformed data or entries leave the first valid snapshot available as the baseline.
                        activitySnapshotSeen = true
                        _ui.update { it.copy(activity = snapshot.activity) }
                    }
                }
                val seq = e.seq
                // Bug 119: a live delta only grows the streaming answer; the cards and the inbox cannot change.
                if (seq == null && e.type == "message.delta") {
                    chatApplies++
                    _ui.update { it.copy(chat = it.chat.apply(e)) }
                    return
                }
                if (seq != null && e.conv == _ui.value.chat.conv) {
                    // Bug 82: a frame older than [newest] is a duplicate only when it is already loaded.
                    if (seq > newest) {
                        newest = seq
                        loaded = loaded + e
                    } else if (loaded.any { it.seq == seq }) return
                    else loaded = (loaded + e).sortedBy { it.seq ?: 0 }
                }
                if (e.type == "message.user" && e.conv == "main" && !e.isDecisionCommand) {
                    _ui.update { it.copy(userMessageSignal = it.userMessageSignal + 1) }
                }
                // A plain New session of main that the gateway held after its preview named no blocker: ask again what holds it.
                if (e.type == "error" && e.conv == _ui.value.chat.conv && isRotationHeld(e.conv, e.str("code")) && sendFrame(ClientMessages.forcePreview(e.conv))) {
                    heldRotate = e.conv
                }
                if (e.type == "error" || e.type == "action.resolved") {
                    e.str("actionId")?.let { id ->
                        val latest = e.errorDecision()
                        val conflict = e.type == "error" && e.str("message") in setOf("decision_conflict", "submission_conflict")
                        _ui.update {
                            val inbox = if (conflict) it.inbox.conflictAction(id, latest) else it.inbox.releaseAction(id, latest)
                            it.copy(inbox = inbox)
                        }
                        if (conflict) loadInbox(reset = true)
                    }
                }
                val before = _ui.value.chat
                val after = before.apply(e)
                chatApplies++
                cardBinds++
                _ui.update {
                    it.copy(chat = after, inbox = it.inbox.bindDisplayedCards(after.actionRequests()))
                }
                syncDecisionDetails()
                if (after.omo == "ready" && (before.omo != "ready" || _ui.value.models == null)) loadModels()
                // A fresh omo may offer other commands and skills; the next "/" asks again.
                if (after.omo == "ready" && before.omo != "ready") {
                    commandsLoad?.cancel()
                    _ui.update { it.copy(commands = null, commandsLoading = false, commandsError = null) }
                    // The gateway cannot list accounts while its engine is away, and re-reads its own notice at engine ready.
                    loadAccounts()
                }
                // No event tells a phone that the Mac signed in meanwhile; a finished turn is the sign to ask a gateway that was not ready.
                if (e.type == "turn.completed" && _ui.value.accounts.let { it.supported && it.ready != true }) loadAccounts()
                if (e.type == "turn.completed" && e.conv == before.conv && speaksReplies(_ui.value.ttsEnabled, _ui.value.voiceAvailable)) {
                    speakTurn(e, after.lastAnswer)
                }
            }
        }
    }

    private fun speakTurn(turn: Envelope, lastAnswer: String?) {
        val reportSeq = turn.reportEventSeq()
        val selected = speechTextForTurn(turn, lastAnswer, ::publishedText)
        if (reportSeq == null) {
            selected?.let(::speakSummary)
            return
        }
        if (selected != null) {
            if (spokenReportSpeech.add(reportSeq)) speakSummary(selected)
            return
        }
        if (!pendingReportSpeech.add(reportSeq)) return
        requestReportHistory(reportSeq)
    }

    private fun requestReportHistory(reportSeq: Long) {
        if (!sendFrame(ClientMessages.historyGet(_ui.value.chat.conv, after = (reportSeq - 1).coerceAtLeast(0), limit = HISTORY_PAGE))) {
            _ui.update { it.copy(notice = tx("app.reportSpeechFailed")) }
        }
    }

    /** The stored final message at [seq] in the loaded conversation: a report-only turn's published report. */
    private fun publishedText(seq: Long): String? = loaded.lastOrNull { it.seq == seq && it.type == "message.final" }?.str("text")

    private fun applyHistory(page: HistoryPage) {
        when (page.mode) {
            "before" -> {
                loaded = page.events + loaded
                _ui.update {
                    val chat = it.security.syncChat(it.chat.rebuiltFrom(loaded))
                    it.copy(
                        chat = chat,
                        inbox = it.inbox.bindDisplayedCards(chat.actionRequests()),
                        hasOlder = page.hasMore == true,
                        loadingOlder = false,
                    )
                }
            }
            "after" -> {
                // Bug 82: a live frame may have raised [newest] before this page came; keep every event not loaded yet.
                val known = loaded.mapNotNullTo(HashSet()) { it.seq }
                val missed = page.events.filter { ev -> ev.seq.let { it != null && it !in known } }
                loaded = (loaded + missed).sortedBy { it.seq ?: 0 }
                newest = maxOf(newest, missed.maxOfOrNull { it.seq ?: 0 } ?: 0)
                _ui.update {
                    val chat = missed.fold(it.chat) { current, ev -> current.apply(ev, fromHistory = true) }.writing(page.live, it.chat)
                    it.copy(chat = chat, inbox = it.inbox.bindDisplayedCards(chat.actionRequests()))
                }
            }
            else -> {
                loaded = page.events
                newest = page.events.maxOfOrNull { it.seq ?: 0 } ?: 0
                _ui.update {
                    val chat = it.security.syncChat(it.chat.withHistory(page.events)).writing(page.live, it.chat)
                    it.copy(
                        chat = chat,
                        inbox = it.inbox.bindDisplayedCards(chat.actionRequests()),
                        hasOlder = page.hasMore == true,
                        loadingOlder = false,
                    )
                }
            }
        }
        syncDecisionDetails()
        resolveReportSpeech(page.events)
        seekFocus()
    }

    /** Resolves report audio from the requested history page itself, even when its event is older than [newest]. */
    private fun resolveReportSpeech(events: List<Envelope>) {
        if (pendingReportSpeech.isEmpty()) return
        if (!speaksReplies(_ui.value.ttsEnabled, _ui.value.voiceAvailable)) {
            pendingReportSpeech.clear()
            return
        }
        val bySeq = events.filter { it.type == "message.final" }.associateBy { it.seq }
        for (seq in pendingReportSpeech.toList()) {
            val text = bySeq[seq]?.str("text") ?: publishedText(seq)
            if (text != null) {
                pendingReportSpeech.remove(seq)
                if (spokenReportSpeech.add(seq)) speakSummary(text)
            } else if (events.any { (it.seq ?: Long.MIN_VALUE) >= seq }) {
                pendingReportSpeech.remove(seq)
                _ui.update { it.copy(notice = tx("app.reportMissing")) }
            }
        }
    }

    fun loadOlder() {
        requestOlder()
    }

    /**
     * Asks for the page before the oldest loaded event; false when there is none, one is on its way or the socket is down. The bookmark may
     * be far back, so the way to it takes the largest pages the gateway gives.
     */
    private fun requestOlder(): Boolean {
        val state = _ui.value
        val oldest = loaded.firstOrNull()?.seq ?: return false
        if (!state.hasOlder || state.loadingOlder) return false
        val sent = transmit(ClientMessages.historyGet(state.chat.conv, before = oldest, limit = if (state.focusBookmark != null) BOOKMARK_PAGE else HISTORY_PAGE))
        if (sent) _ui.update { it.copy(loadingOlder = true) }
        return sent
    }

    /** The manual row of the More page and the manual's language switch: opens the manual screen and loads [lang] from the active gateway. */
    fun openManual(lang: ManualLang) {
        val gateway = _ui.value.activeGateway
        val loading = ManualView(lang)
        goTo { moreShown(it, MorePage.Manual).copy(manual = loading) }
        scope.launch {
            val view = try {
                when (val result = if (testHooks != null) testHooks.manual(lang) else remote { manual(lang) }) {
                    is ManualResult.Loaded -> ManualView(lang, text = result.text)
                    ManualResult.Missing -> ManualView(lang, message = MANUAL_MISSING_TEXT)
                    is ManualResult.Failed -> ManualView(lang, message = result.message)
                }
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                ManualView(lang, message = describe(e, tx("app.action.manual")))
            }
            _ui.update { if (it.activeGateway == gateway && it.manual === loading) it.copy(manual = view) else it }
        }
    }

    fun closeManual() = _ui.update { it.copy(manual = null, morePage = it.morePage.takeUnless { open -> open == MorePage.Manual }) }

    fun reloadDecisions() = loadInbox(reset = true)

    fun loadMoreDecisions() = loadInbox(reset = false)

    /** [reset]: the first page, replacing the list (on open and every (re)connect); otherwise the next page. */
    private fun loadInbox(reset: Boolean) {
        val cursor = _ui.value.inbox.nextCursor
        if (!reset && (cursor == null || inboxLoad?.isActive == true)) return
        inboxLoad?.cancel()
        _ui.update { it.copy(inboxLoading = true, inboxError = null, inbox = if (reset) it.inbox.snapshotRequested() else it.inbox) }
        val generation = connectionGeneration
        val server = _ui.value.serverUrl
        inboxLoad = scope.launch {
            try {
                val page = if (testHooks != null) {
                    testHooks.decisions(INBOX_PAGE, if (reset) null else cursor)
                } else {
                    remote { decisions(INBOX_PAGE, if (reset) null else cursor) }
                }
                if (!securityResponseCurrent(generation, connectionGeneration, server, _ui.value.serverUrl)) return@launch
                _ui.update {
                    val inbox = it.inbox.withPage(page, reset).bindDisplayedCards(it.chat.actionRequests())
                    it.copy(inbox = inbox, inboxLoading = false)
                }
                page.decisions.mapNotNull { it.security }.forEach { hold -> updateSecurity { it.apply(hold) } }
                if (reset) _ui.value.inbox.staleMountedDetails().forEach { loadDecisionDetail(it, refresh = true) }
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                if (securityResponseCurrent(generation, connectionGeneration, server, _ui.value.serverUrl)) {
                    _ui.update { it.copy(inboxLoading = false, inboxError = describe(e)) }
                    if (reset) retryInboxOnNextFrame(generation)
                }
            }
        }
    }

    /**
     * Bug 166: a first list that failed on an open connection is asked for once more, without reopening the inbox, when the
     * gateway next answers on the socket. The history request sent here makes sure such an answer comes.
     */
    private fun retryInboxOnNextFrame(generation: Long) {
        if (inboxRetried == generation || _ui.value.connection != GatewaySocket.State.OPEN) return
        inboxRetried = generation
        inboxRetry = generation
        val conv = _ui.value.chat.conv
        val probe = if (newest > 0) ClientMessages.historyGet(conv, after = newest) else ClientMessages.historyGet(conv, limit = HISTORY_PAGE)
        testHooks?.sendFrame?.invoke(probe) ?: socket?.send(probe)
    }

    /**
     * An inbox answer over HTTP. The decision's one submission slot (shared with its chat card) is held until the gateway
     * replies; offline nothing is sent, and a conflict keeps the draft only as a reference until the user reconfirms.
     */
    fun submitDecision(id: String, request: DecisionAnswerRequest) {
        val state = _ui.value
        val decision = state.inbox.decision(id) ?: return
        if (state.connection != GatewaySocket.State.OPEN) {
            _ui.update { it.copy(notice = tx("app.offlineSend")) }
            return
        }
        val eligible = state.inbox.requestFor(decision, request.mode, request.response) { request.submissionId } ?: return
        if (eligible != request) return
        val started = state.inbox.begin(decision, decision.originalActionId, SubmitVia.Http) ?: return
        _ui.update { it.copy(inbox = started.remember(id, request)) }
        val generation = connectionGeneration
        val server = state.serverUrl
        scope.launch {
            val result = try {
                if (testHooks != null) testHooks.answerDecision(id, request)
                else remote { answerDecision(id, request) }
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                null
            }
            if (!securityResponseCurrent(generation, connectionGeneration, server, _ui.value.serverUrl)) return@launch
            if (result is DecisionAnswerResult.Blocked) updateSecurity { it.apply(result.held) }
            _ui.update { it.copy(inbox = it.inbox.settle(id, result).bindDisplayedCards(it.chat.actionRequests())) }
            if (result is DecisionAnswerResult.Conflict || result is DecisionAnswerResult.Gone) loadInbox(reset = true)
        }
    }

    /** Deletes an inbox item over HTTP at the revision on screen, holding the decision's one submission slot meanwhile. */
    fun dismissDecision(id: String) {
        val state = _ui.value
        val decision = state.inbox.decision(id)?.takeIf { it.canDismiss } ?: return
        if (state.connection != GatewaySocket.State.OPEN) {
            _ui.update { it.copy(notice = tx("app.offlineClear")) }
            return
        }
        val started = state.inbox.begin(decision, decision.originalActionId, SubmitVia.Http) ?: return
        _ui.update { it.copy(inbox = started) }
        scope.launch {
            val result = try {
                if (testHooks != null) testHooks.dismissDecision(id, decision.revision)
                else remote { dismissDecision(id, decision.revision) }
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                Log.w("AppModel", "no reply to deleting decision $id", e)
                null
            }
            _ui.update { it.copy(inbox = it.inbox.settle(id, result).bindDisplayedCards(it.chat.actionRequests())) }
            if (result is DecisionAnswerResult.Conflict || result is DecisionAnswerResult.Gone) loadInbox(reset = true)
        }
    }

    /**
     * 294 Manage access on a tool card: the card's grant from every page of the agent's grant list, all read from the
     * gateway of the current session (a gateway switch cannot mix lists). A refusal or transport failure throws.
     */
    suspend fun toolGrant(decisionId: String, proposal: dev.zigmini.core.ToolGrantProposal): dev.zigmini.core.ToolGrantLookup =
        if (testHooks != null) withContext(ioDispatcher) { dev.zigmini.core.findToolGrant(decisionId, proposal) { testHooks.toolPermissions(proposal.agentId, it) } }
        else remote { dev.zigmini.core.findToolGrant(decisionId, proposal) { toolPermissions(proposal.agentId, it) } }

    /** 294 Revoke access at the revision on screen; gateway refusals come back as results, a transport failure throws. */
    suspend fun revokeToolGrant(agentId: String, grantId: String, operationId: String, expectedRevision: Int): dev.zigmini.core.ToolGrantRevokeResult =
        if (testHooks != null) testHooks.revokeToolGrant(agentId, grantId, operationId, expectedRevision)
        else remote { revokeToolGrant(agentId, grantId, operationId, expectedRevision) }

    fun confirmLatest(id: String) = _ui.update { it.copy(inbox = it.inbox.confirmLatest(id)) }

    fun retryDecisionDetail(id: String) {
        _ui.update { it.copy(inbox = it.inbox.retryDetail(id)) }
        loadDecisionDetail(id)
    }

    private fun syncDecisionDetails() {
        val cards = _ui.value.chat.actionRequests()
        _ui.update { it.copy(inbox = it.inbox.bindDisplayedCards(cards)) }
        _ui.value.inbox.mountedDecisionIds.forEach(::loadDecisionDetail)
    }

    private fun loadDecisionDetail(id: String, refresh: Boolean = false) {
        if (_ui.value.connection != GatewaySocket.State.OPEN) return
        val started = _ui.value.inbox.startDetail(id, refresh) ?: return
        val generation = connectionGeneration
        val server = _ui.value.serverUrl
        _ui.update { it.copy(inbox = started) }
        scope.launch {
            val detail = try {
                if (testHooks != null) testHooks.decision(id)
                else remote { decision(id) }
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                Log.w("AppModel", "could not load decision detail $id", e)
                if (generation == connectionGeneration && server == _ui.value.serverUrl) {
                    _ui.update { it.copy(inbox = it.inbox.failDetail(id)) }
                }
                return@launch
            }
            if (generation != connectionGeneration || server != _ui.value.serverUrl) return@launch
            _ui.update {
                val inbox = if (detail.id == id) it.inbox.applyDetail(detail) else it.inbox.failDetail(id)
                it.copy(inbox = inbox.bindDisplayedCards(it.chat.actionRequests()))
            }
        }
    }

    /** Closes the inbox and brings the decision's original chat card into view, paging back through history if needed. */
    fun openOriginal(decision: DecisionInfo) {
        if (decision.ownerConv != _ui.value.chat.conv) {
            _ui.update { it.copy(notice = tx("app.originalElsewhere", "conv" to decision.ownerConv)) }
            return
        }
        goTo { pageShown(it, AppPage.Chat).copy(focusAction = decision.originalActionId, focusBookmark = null) }
        seekFocus()
    }

    /** Marks the message with the stored [seq], or removes the mark. The answer only says whether it went well: what shows comes with `bookmark.updated`, so an answer that is late never brings an old mark back. */
    fun setBookmark(seq: Long?) {
        io({ tx("app.action.bookmark") }) { if (testHooks != null) testHooks.saveBookmark(seq) else remote { saveBookmark(seq) } }
    }

    /** Brings the message with the bookmark into view, as [openOriginal] does with a card. */
    fun openBookmark() {
        val seq = _ui.value.bookmark?.seq ?: return
        _ui.update { it.copy(focusAction = null, focusBookmark = seq) }
        seekFocus()
    }

    fun focusHandled() = _ui.update { it.copy(focusAction = null, focusBookmark = null) }

    /** While a card or the bookmark is asked for and not loaded, pages back; when history has no more, says so. The list scrolls once it is loaded. */
    private fun seekFocus() {
        val state = _ui.value
        if (state.focusAction == null && state.focusBookmark == null) return
        if (state.chat.items.rowInFocus(state.focusAction, state.focusBookmark) >= 0 || state.loadingOlder) return
        val missing = if (state.focusBookmark != null) "app.bookmarkMissing" else "app.originalMissing"
        if (!requestOlder()) _ui.update { it.copy(focusAction = null, focusBookmark = null, notice = tx(missing)) }
    }

    fun addReference(seq: Long) {
        _ui.update { s ->
            if (s.sendingImages || s.hostDraft?.submission != null) return@update s
            val reference = s.chat.items.firstNotNullOfOrNull { it.reference()?.takeIf { ref -> ref.seq == seq } } ?: return@update s
            if (s.references.any { it.seq == seq }) return@update s
            if (s.references.size >= MAX_REFERENCES) return@update s.copy(notice = tx("app.referenceLimit", "max" to MAX_REFERENCES.toString()))
            s.copy(referenceConv = s.chat.conv, draftReferences = s.references + reference)
        }
    }

    fun removeReference(seq: Long) = _ui.update { s ->
        if (s.sendingImages || s.hostDraft?.submission != null) s else s.copy(referenceConv = s.chat.conv, draftReferences = s.references.filterNot { it.seq == seq })
    }

    fun sendText(text: String): Boolean = sendText(text, null)

    /** [mode] (improvement 696) goes beside the text: main starts a new work with it. A plain send has none. */
    private fun sendText(text: String, mode: SendMode?): Boolean {
        val state = _ui.value
        if (state.hostDraft?.let { it.documents.isNotEmpty() || it.operations.isNotEmpty() || it.submission != null } == true) return false
        if (state.references.any { it.documents.isNotEmpty() } && !state.hostSupported) return false
        if (state.sendingImages) return false
        val body = text.trim()
        if (body.isEmpty() && state.references.isEmpty()) return false
        if (state.references.flatMap { it.images }.distinct().size +
            state.references.flatMap { it.documents }.map { it.id }.distinct().size > MAX_ATTACHMENTS) {
            _ui.update { it.copy(notice = tx("app.referenceImageLimit", "max" to MAX_ATTACHMENTS.toString())) }
            return false
        }
        val sent = submitText(state.chat.conv, body, emptyList(), state.references, mode)
        if (sent) _ui.update { s ->
            if (s.referenceConv != state.chat.conv) s
            else s.copy(draftReferences = s.draftReferences.filterNot { it in state.references })
        }
        return sent
    }

    /**
     * Bug 717: the one way out of a text without Mac documents; true when the composer may let go of it. A gateway that
     * confirms texts, or whose snapshot is still on its way, gets it through the outbox. A connection known to be gone or
     * still being made takes nothing: OkHttp would accept the text and drop it when the attempt fails.
     */
    private fun submitText(conv: String, text: String, images: List<String>, references: List<MessageReference>, mode: SendMode?): Boolean {
        val state = _ui.value
        if (!state.outbox.queues()) return sendFrame(ClientMessages.text(conv, text, images, references.map { it.seq }, mode = mode))
        if (state.connection != GatewaySocket.State.OPEN) {
            _ui.update { it.copy(notice = tx("app.offlineSendShort")) }
            return false
        }
        val entry = OutboxEntry(UUID.randomUUID().toString(), conv, text, images, references, mode, System.currentTimeMillis())
        changeOutbox { it.copy(entries = it.entries + entry) }
        flushOutbox()
        return true
    }

    /**
     * The one way the outbox's texts change. A changed list is on disk before this returns, so a text is saved before it is
     * first sent; the write is a small commit in place, like the gateway list's, which also keeps the order of sends. A
     * phone that cannot write loses only the copy, never the send.
     */
    private fun changeOutbox(change: (Outbox) -> Outbox) {
        val state = _ui.value
        val next = change(state.outbox)
        if (next === state.outbox) return
        _ui.update { it.copy(outbox = next) }
        if (state.activeGateway == null || next.encoded() == state.outbox.encoded()) return
        if (!gateways.saveOutbox(state.activeGateway, next)) Log.w("AppModel", "could not save the unconfirmed texts")
    }

    /** Sends, in order, what has not gone out on this connection; a socket that takes no more leaves the rest for the next one. */
    private fun flushOutbox() {
        while (true) {
            val outbox = _ui.value.outbox
            val entry = outbox.nextToSend() ?: return
            if (!transmit(outbox.frameOf(entry))) return
            changeOutbox { it.sent(entry.id) }
        }
    }

    /** A failed text's "send again": the same id, after the texts already waiting. */
    fun resendText(id: String) {
        changeOutbox { it.retried(id) }
        flushOutbox()
    }

    fun discardText(id: String) = changeOutbox { it.removed(id) }

    fun addImages(uris: List<Uri>) {
        if (_ui.value.hostDraft?.submission != null) return
        if (uris.isEmpty()) return
        val room = MAX_ATTACHMENTS - _ui.value.attachments.size - _ui.value.hostDraft?.documents.orEmpty().size
        if (uris.size > room) _ui.update { it.copy(notice = tx("app.photoLimit", "max" to MAX_ATTACHMENTS.toString())) }
        if (room <= 0) return
        io {
            _ui.update { it.copy(preparingImages = true) }
            try {
                val ready = readPhotos(uris.take(room), "photo")
                _ui.update { it.copy(attachments = (it.attachments + ready).take(MAX_ATTACHMENTS)) }
            } finally {
                _ui.update { it.copy(preparingImages = false) }
            }
        }
    }

    /** The picked photos made ready to be sent, each with a name that begins with [name]. One that cannot be read is left out, and the notice says so. */
    private suspend fun readPhotos(uris: List<Uri>, name: String): List<Attachment> {
        val resolver = getApplication<Application>().contentResolver
        val prepare = testHooks?.prepare
        val results = if (prepare != null) uris.map { uri -> runCatching { prepare(uri) } }
        else withContext(Dispatchers.Default) { uris.map { uri -> runCatching { prepareAttachment(resolver, uri, "$name-${UUID.randomUUID().toString().take(8)}") } } }
        results.forEach { r -> r.exceptionOrNull()?.let { Log.w("AppModel", "could not read a picked photo", it) } }
        val ready = results.mapNotNull { it.getOrNull() }
        if (ready.size < results.size) _ui.update { it.copy(notice = tx("app.photosUnreadable", "count" to (results.size - ready.size).toString())) }
        return ready
    }

    fun removeAttachment(id: String) = _ui.update { s ->
        if (s.hostDraft?.submission != null) s else s.copy(attachments = s.attachments.filterNot { it.id == id })
    }

    /** Uploads the pending photos, then sends them with [text]; on any failure the draft and photos stay. */
    fun sendWithImages(text: String, onSent: () -> Unit) = sendWithMode(text, null, onSent)

    /**
     * [sendWithImages] with a send mode (improvement 696; null is the plain send). The mode goes beside the text on each
     * way out: with Mac documents, as text alone and after the photo upload.
     */
    fun sendWithMode(text: String, mode: SendMode?, onSent: () -> Unit) {
        val state = _ui.value
        if (state.hostDraft?.let { it.documents.isNotEmpty() || it.operations.isNotEmpty() || it.submission != null } == true) {
            sendWithHostDocuments(text, mode, onSent)
            return
        }
        val photos = state.attachments
        if (photos.isEmpty()) {
            if (sendText(text, mode)) onSent()
            return
        }
        if (state.sendingImages || state.preparingImages) return
        if (state.references.flatMap { it.images }.distinct().size + photos.size +
            state.references.flatMap { it.documents }.map { it.id }.distinct().size > MAX_ATTACHMENTS) {
            _ui.update { it.copy(notice = tx("app.imageLimit", "max" to MAX_ATTACHMENTS.toString())) }
            return
        }
        if ((socket == null && testHooks == null) || state.connection != GatewaySocket.State.OPEN) {
            _ui.update { it.copy(notice = tx("app.offlineSendShort")) }
            return
        }
        io {
            _ui.update { it.copy(sendingImages = true) }
            try {
                val names = try {
                    photos.map { upload(it) }
                } catch (e: GatewayException) {
                    if (e.status != 413) throw e
                    val notice = if (e.error == "prepared_image_too_large") {
                        tx("app.imageTooLarge")
                    } else {
                        tx("app.uploadRefused")
                    }
                    _ui.update { it.copy(busy = false, notice = notice) }
                    return@io
                }
                if (_ui.value.chat.conv != state.chat.conv) return@io
                if (submitText(state.chat.conv, text.trim(), names, state.references, mode)) {
                    _ui.update { s -> s.copy(
                        attachments = s.attachments.filterNot { it in photos },
                        draftReferences = if (s.referenceConv == state.chat.conv) s.draftReferences.filterNot { it in state.references } else s.draftReferences,
                    ) }
                    onSent()
                }
            } finally {
                _ui.update { it.copy(sendingImages = false) }
            }
        }
    }

    private fun changeHost(conv: String, change: (HostDraft) -> HostDraft) = _ui.update { state ->
        val draft = state.hostDrafts[conv] ?: return@update state
        state.copy(hostDrafts = state.hostDrafts + (conv to change(draft)))
    }

    fun openHostFiles(query: String = "") {
        val state = _ui.value
        // A typed @ comes here too. While no file can be attached it is only text: the row of the clip's menu says why.
        if (state.filesRefusal != null) return
        val conv = state.chat.conv
        if (state.hostDraft == null) _ui.update { it.copy(hostDrafts = it.hostDrafts + (conv to HostDraft(conv))) }
        if (_ui.value.hostDraft?.submission != null) return
        changeHost(conv) { it.copy(open = true) }
        browseHostFiles(query)
    }

    private val hostSelectionCancels = HostSelectionCancels()

    fun closeHostFiles() {
        val conv = _ui.value.chat.conv
        _ui.value.hostDrafts[conv]?.let { hostSelectionCancels.cancel(it.operations) }
        changeHost(conv) { it.copy(open = false, request = it.request + 1, busy = false) }
    }

    fun retryHostSelection(entryToken: String) {
        val draft = _ui.value.hostDraft ?: return
        if (draft.operations.none { it.entryToken == entryToken && it.attachmentId == null }) return
        selectHostFile(HostEntry(entryToken, "file", "", "", true))
    }

    fun loadHostFiles(directory: String? = null, query: String = "", hidden: Boolean? = null, more: Boolean = false) {
        val state = _ui.value
        val draft = state.hostDraft ?: return
        if (!state.hostSupported || !draft.open || draft.submission != null) return
        if (query.codePointCount(0, query.length) > 200) {
            changeHost(draft.conv) { it.copy(error = "query_too_long") }
            return
        }
        val owner = session
        val request = draft.request + 1
        changeHost(draft.conv) { it.copy(busy = true, request = request, query = query, showHidden = hidden ?: it.showHidden, error = null) }
        scope.launch {
            try {
                val picker = draft.picker ?: if (testHooks != null) testHooks.hostCreate(draft.conv, draft.draftId) else remote { createHostPicker(draft.conv, draft.draftId) }
                val token = if (draft.picker == null) reopenHostLocation(draft.draftId, picker, hidden ?: draft.showHidden)
                    else directory ?: draft.directory ?: picker.currentDirectoryToken
                val cursor = if (more) draft.listing.nextCursor else null
                val listing = hostListing(picker.pickerId, token, query, hidden ?: draft.showHidden, cursor)
                if (draft.picker != null && directory != null && _ui.value.hostDrafts[draft.conv]?.request == request) {
                    hostTrails[draft.draftId] = HostLocationTrail.after(hostTrails[draft.draftId].orEmpty(), directory, picker.rootEntries, draft.listing)
                }
                if (session !== owner) return@launch
                changeHost(draft.conv) {
                    if (it.draftId != draft.draftId || it.request != request || !it.open) it
                    else it.copy(picker = picker, directory = token, listing = if (more) listing.copy(entries = it.listing.entries + listing.entries) else listing, busy = false)
                }
            } catch (e: CancellationException) { throw e
            } catch (e: Exception) {
                if (session === owner) changeHost(draft.conv) {
                    if (it.draftId != draft.draftId || it.request != request) it
                    else if (HostLocationTrail.dead(hostError(e))) it.copy(picker = null, directory = null, listing = dev.zigmini.core.HostListing(emptyList()), busy = false, error = hostError(e))
                    else it.copy(busy = false, error = hostError(e))
                }
            }
        }
    }

    private val hostTrails = mutableMapOf<String, List<HostStep>>()

    private suspend fun hostListing(pickerId: String, token: String, query: String, hidden: Boolean, cursor: String?): dev.zigmini.core.HostListing =
        if (testHooks != null) testHooks.hostList(pickerId, token, query, hidden, cursor)
        else remote { listHostFiles(pickerId, token, query, hidden, cursor) }

    /** Walks a fresh picker back to the remembered place and stops at the deepest folder that still exists. It only lists; it never selects. */
    private suspend fun reopenHostLocation(draftId: String, picker: dev.zigmini.core.HostPicker, hidden: Boolean): String {
        val trail = hostTrails[draftId].orEmpty()
        var token = picker.currentDirectoryToken
        trail.forEachIndexed { index, step ->
            val next = when (step) {
                is HostStep.Root -> picker.rootEntries.firstOrNull { it.name == step.name }?.entryToken
                HostStep.Up -> hostListing(picker.pickerId, token, "", hidden, null).parentToken
                is HostStep.Into -> findHostFolder(picker.pickerId, token, step.name, hidden)
            }
            if (next == null) {
                hostTrails[draftId] = trail.take(index)
                return token
            }
            token = next
        }
        return token
    }

    private suspend fun findHostFolder(pickerId: String, token: String, name: String, hidden: Boolean): String? {
        var cursor: String? = null
        repeat(HOST_FOLDER_PAGES) {
            val page = hostListing(pickerId, token, name, hidden, cursor)
            page.entries.firstOrNull { it.kind == "directory" && it.name == name }?.let { return it.entryToken }
            cursor = page.nextCursor ?: return null
        }
        return null
    }

    private class HostFolderMissing(val path: String) : Exception()

    /** Folder tokens already walked, per picker and path; a fresh picker has a fresh id and starts empty. */
    private val hostFolders = mutableMapOf<String, String>()

    private suspend fun resolveHostFolder(picker: dev.zigmini.core.HostPicker, segments: List<String>): String {
        var token = picker.rootEntries.firstOrNull { it.name == "Home" }?.entryToken ?: picker.currentDirectoryToken
        segments.forEachIndexed { index, name ->
            val path = segments.take(index + 1).joinToString("/")
            val key = "${picker.pickerId}\u0000$path"
            token = hostFolders[key] ?: (findHostFolder(picker.pickerId, token, name, name.startsWith('.'))
                ?: throw HostFolderMissing("~/$path")).also { hostFolders[key] = it }
        }
        return token
    }

    private fun hostFolderMissing(path: String): String =
        if (_ui.value.uiLanguage == UiLanguage.KO) "폴더를 찾을 수 없습니다: $path" else "Folder not found: $path"

    /** The '@' menu: [path] names a folder under home plus a name prefix; [more] continues the same listing. */
    fun browseHostFiles(path: String, more: Boolean = false) {
        val state = _ui.value
        val draft = state.hostDraft ?: return
        if (!state.hostSupported || !draft.open || draft.submission != null) return
        if (path.codePointCount(0, path.length) > 200) {
            changeHost(draft.conv) { it.copy(error = "query_too_long") }
            return
        }
        val target = dev.zigmini.core.hostPath(path)
        val cursor = if (more && draft.picker != null && draft.query == path) draft.listing.nextCursor else null
        val owner = session
        val request = draft.request + 1
        changeHost(draft.conv) { it.copy(busy = true, request = request, query = path, showHidden = target.showHidden, error = null) }
        scope.launch {
            try {
                val picker = draft.picker ?: if (testHooks != null) testHooks.hostCreate(draft.conv, draft.draftId) else remote { createHostPicker(draft.conv, draft.draftId) }
                val token = try {
                    draft.directory?.takeIf { cursor != null } ?: resolveHostFolder(picker, target.segments)
                } catch (e: HostFolderMissing) {
                    if (session === owner) changeHost(draft.conv) {
                        if (it.draftId != draft.draftId || it.request != request || !it.open) it
                        else it.copy(picker = picker, directory = null, listing = dev.zigmini.core.HostListing(emptyList()), busy = false, error = hostFolderMissing(e.path))
                    }
                    return@launch
                }
                val page = hostListing(picker.pickerId, token, target.prefix, target.showHidden, cursor)
                val listing = page.copy(entries = dev.zigmini.core.hostPrefixFilter(page.entries, target.prefix))
                if (session !== owner) return@launch
                changeHost(draft.conv) {
                    if (it.draftId != draft.draftId || it.request != request || !it.open) it
                    else it.copy(picker = picker, directory = token, listing = if (cursor != null) listing.copy(entries = it.listing.entries + listing.entries) else listing, busy = false)
                }
            } catch (e: CancellationException) { throw e
            } catch (e: Exception) {
                if (session === owner) changeHost(draft.conv) {
                    if (it.draftId != draft.draftId || it.request != request) it
                    else if (HostLocationTrail.dead(hostError(e))) it.copy(picker = null, directory = null, listing = dev.zigmini.core.HostListing(emptyList()), busy = false, error = hostError(e))
                    else it.copy(busy = false, error = hostError(e))
                }
            }
        }
    }

    /** Retrying an uncertain selection uses the exact original entry and operation UUID, never another file. */
    fun selectHostFile(entry: HostEntry, selected: () -> Unit = {}) {
        val state = _ui.value
        val draft = state.hostDraft ?: return
        val previous = draft.operations.firstOrNull { it.entryToken == entry.entryToken && it.attachmentId == null }
        val pickerId = previous?.pickerId?.takeIf { it.isNotBlank() } ?: draft.picker?.pickerId ?: return
        if (!state.hostSupported || draft.busy || draft.submission != null || !entry.selectable || entry.kind != "file") return
        if (draft.documents.size + state.attachments.size + draft.operations.count { it.attachmentId == null } >= MAX_ATTACHMENTS &&
            previous == null) return
        val operation = previous ?: HostOperation(entry.entryToken, pickerId = pickerId)
        hostSelectionCancels.reselect(operation.operationId)
        val owner = session
        val generation = connectionGeneration
        val request = draft.request
        changeHost(draft.conv) { it.copy(busy = true, error = null, operations = (it.operations.filterNot { op -> op.entryToken == entry.entryToken } + operation)) }
        scope.launch {
            try {
                val receipt = if (testHooks != null) testHooks.hostSelect(pickerId, operation.entryToken, operation.operationId)
                    else remote { selectHostFile(pickerId, operation.entryToken, operation.operationId) }
                val document = if (testHooks != null) testHooks.hostStatus(receipt.attachmentId) else remote { hostDocument(receipt.attachmentId) }
                if (document.id != receipt.attachmentId || document.revision < receipt.revision)
                    throw GatewayException(409, "attachment_receipt_mismatch")
                if (session !== owner) return@launch
                val current = _ui.value.hostDrafts[draft.conv]
                if (current?.draftId != draft.draftId) return@launch
                // A cancelled sheet must not resurrect a selection. A reconnect instead retains its exact receipt.
                if (hostSelectionCancels.shouldDiscard(operation.operationId, current.open, current.request != request, generation == connectionGeneration)) {
                    if (testHooks != null) testHooks.hostDiscard(document.id, document.revision) else remote { discardHostDocument(document.id, document.revision) }
                    changeHost(draft.conv) { it.copy(operations = it.operations.filterNot { op -> op.operationId == operation.operationId }) }
                    return@launch
                }
                changeHost(draft.conv) { it.copy(
                    busy = false, open = false,
                    operations = it.operations.map { op -> if (op.operationId == operation.operationId) op.copy(attachmentId = document.id) else op },
                    documents = if (it.documents.any { d -> d.id == document.id }) it.documents else it.documents + document,
                ) }
                if (_ui.value.chat.conv == draft.conv && generation == connectionGeneration) selected()
            } catch (e: CancellationException) { throw e
            } catch (e: Exception) {
                if (session === owner) changeHost(draft.conv) {
                    if (it.draftId == draft.draftId) it.copy(busy = false, error = hostError(e)) else it
                }
            }
        }
    }

    private fun hostError(e: Exception): String = if (e is GatewayException) e.error else "connection_failed"

    fun refreshHostDocuments(conv: String = _ui.value.chat.conv) {
        val draft = _ui.value.hostDrafts[conv] ?: return
        if (!_ui.value.hostSupported) return
        val owner = session
        scope.launch {
            var failed = false
            for (document in draft.documents) try {
                val next = if (testHooks != null) testHooks.hostStatus(document.id) else remote { hostDocument(document.id) }
                if (next.id != document.id) throw GatewayException(409, "attachment_receipt_mismatch")
                if (session !== owner) return@launch
                changeHost(conv) { if (it.draftId == draft.draftId) it.withStatus(next) else it }
            } catch (e: CancellationException) { throw e
            } catch (e: Exception) {
                failed = true
                if (session === owner) changeHost(conv) { if (it.draftId == draft.draftId) it.copy(error = hostError(e)) else it }
            }
            if (!failed && session === owner) changeHost(conv) {
                if (it.draftId == draft.draftId && it.error == draft.error) it.copy(error = null) else it
            }
        }
    }

    fun prepareHostDocument(id: String, encoding: String) {
        val draft = _ui.value.hostDraft ?: return
        val document = draft.documents.firstOrNull { it.id == id } ?: return
        if (!_ui.value.hostSupported || draft.busy || draft.submission != null || document.state == "bound") return
        val previous = draft.preparationOperation
        if (previous != null && (previous.id != id || previous.encoding != encoding)) return
        val op = previous ?: HostPreparationOperation(id, document.revision, encoding)
        val owner = session
        changeHost(draft.conv) { it.copy(busy = true, error = null, preparationOperation = op) }
        scope.launch {
            try {
                if (testHooks != null) testHooks.hostPrepare(id, op.revision, op.operationId, op.encoding) else remote { prepareHostDocument(id, op.revision, op.operationId, op.encoding) }
                val next = if (testHooks != null) testHooks.hostStatus(id) else remote { hostDocument(id) }
                if (next.id != id || next.revision < op.revision) throw GatewayException(409, "attachment_receipt_mismatch")
                if (session !== owner) return@launch
                changeHost(draft.conv) {
                    if (it.draftId == draft.draftId) it.withStatus(next).copy(busy = false, preparationOperation = null) else it
                }
            } catch (e: CancellationException) { throw e
            } catch (e: Exception) {
                if (session === owner) changeHost(draft.conv) { if (it.draftId == draft.draftId) it.copy(busy = false, error = hostError(e)) else it }
            }
        }
    }

    fun removeHostDocument(id: String) {
        val draft = _ui.value.hostDraft ?: return
        val document = draft.documents.firstOrNull { it.id == id } ?: return
        if (!_ui.value.hostSupported || draft.busy || draft.submission != null) return
        val operation = draft.discardOperation ?: dev.zigmini.core.HostDiscardOperation(id, document.revision)
        if (operation.id != id) return
        val owner = session
        changeHost(draft.conv) { it.copy(busy = true, discardOperation = operation) }
        scope.launch {
            try {
                if (testHooks != null) testHooks.hostDiscard(id, operation.revision) else remote { discardHostDocument(id, operation.revision) }
                if (session !== owner) return@launch
                changeHost(draft.conv) {
                    if (it.draftId != draft.draftId) it else it.copy(busy = false, discardOperation = null, error = null, documents = it.documents.filterNot { d -> d.id == id },
                        operations = it.operations.filterNot { op -> op.attachmentId == id })
                }
            } catch (e: CancellationException) { throw e
            } catch (e: Exception) {
                if (session === owner) changeHost(draft.conv) { if (it.draftId == draft.draftId) it.copy(busy = false, error = hostError(e)) else it }
            }
        }
    }

    private fun setSent(grantId: String, sent: dev.zigmini.core.SentDocumentState?) = _ui.update {
        it.copy(sentDocuments = if (sent == null) it.sentDocuments - grantId else it.sentDocuments + (grantId to sent))
    }

    /** Asks the gateway once per grant. A connection failure stays unknown, so the next connection can ask again. */
    fun loadSentDocument(document: dev.zigmini.core.MessageDocument) {
        val state = _ui.value
        if (!dev.zigmini.core.sentGrantIsLive(document) || !state.hostSupported || state.connection != GatewaySocket.State.OPEN || state.sentDocuments.containsKey(document.grantId)) return
        val owner = session
        setSent(document.grantId, dev.zigmini.core.SentDocumentState(document.id, dev.zigmini.core.SENT_CHECKING))
        scope.launch {
            try {
                val status = if (testHooks != null) testHooks.hostStatus(document.id) else remote { hostDocument(document.id) }
                if (session === owner) setSent(document.grantId, dev.zigmini.core.SentDocumentState(document.id, dev.zigmini.core.sentDocumentStatus(status.state)))
            } catch (e: CancellationException) { throw e
            } catch (e: GatewayException) {
                if (session !== owner) return@launch
                val kind = dev.zigmini.core.hostRevokeFailure(e.error)
                val status = when {
                    e.error == "attachment_not_found" || kind == dev.zigmini.core.HostRevokeFailure.Blocked -> dev.zigmini.core.SENT_NOT_OWNED
                    kind == dev.zigmini.core.HostRevokeFailure.Gone -> dev.zigmini.core.SENT_UNAVAILABLE
                    kind == dev.zigmini.core.HostRevokeFailure.Already -> dev.zigmini.core.SENT_REVOKED
                    else -> null
                }
                setSent(document.grantId, status?.let { dev.zigmini.core.SentDocumentState(document.id, it) })
            } catch (e: Exception) {
                if (session === owner) setSent(document.grantId, null)
            }
        }
    }

    fun revokeHostDocument(document: dev.zigmini.core.MessageDocument) {
        val state = _ui.value
        if (!dev.zigmini.core.sentGrantIsLive(document) || !state.hostSupported || state.connection != GatewaySocket.State.OPEN || state.sentDocuments[document.grantId]?.status != dev.zigmini.core.SENT_ACTIVE) return
        val owner = session
        setSent(document.grantId, dev.zigmini.core.SentDocumentState(document.id, dev.zigmini.core.SENT_REVOKING))
        scope.launch {
            try {
                val receipt = if (testHooks != null) testHooks.hostRevoke(document.id, document.grantId, dev.zigmini.core.HOST_GRANT_FIRST_REVISION)
                    else remote { revokeHostDocument(document.id, document.grantId, dev.zigmini.core.HOST_GRANT_FIRST_REVISION) }
                if (receipt.grantId != document.grantId) throw GatewayException(409, "attachment_receipt_mismatch")
                if (session === owner) setSent(document.grantId, dev.zigmini.core.SentDocumentState(document.id, dev.zigmini.core.SENT_REVOKED, receipt.pendingDelivery))
            } catch (e: CancellationException) { throw e
            } catch (e: Exception) {
                if (session !== owner) return@launch
                val code = hostError(e)
                setSent(document.grantId, dev.zigmini.core.SentDocumentState(document.id, when (dev.zigmini.core.hostRevokeFailure(code)) {
                    dev.zigmini.core.HostRevokeFailure.Already -> dev.zigmini.core.SENT_REVOKED
                    dev.zigmini.core.HostRevokeFailure.Gone -> dev.zigmini.core.SENT_UNAVAILABLE
                    else -> dev.zigmini.core.SENT_ACTIVE
                }, error = code.takeIf { dev.zigmini.core.hostRevokeFailure(it) != dev.zigmini.core.HostRevokeFailure.Already }))
            }
        }
    }

    fun retryHostSubmission() {
        val draft = _ui.value.hostDraft ?: return
        if (!_ui.value.hostSupported) return
        draft.submission?.let { sendFrame(it.frame) }
    }

    private fun sendWithHostDocuments(text: String, mode: SendMode?, onSent: () -> Unit) {
        val state = _ui.value
        val draft = state.hostDraft ?: return
        if (!state.hostSupported || state.connection != GatewaySocket.State.OPEN || !draft.canSend ||
            draft.submission != null || state.sendingImages || state.preparingImages) return
        val referenced = state.references.flatMap { it.documents }.map { it.id }
        if ((referenced + draft.documents.map { it.id }).distinct().size +
            state.references.flatMap { it.images }.distinct().size + state.attachments.size > MAX_ATTACHMENTS) return
        val owner = session
        changeHost(draft.conv) { it.copy(busy = true) }
        _ui.update { it.copy(sendingImages = true) }
        scope.launch {
            try {
                val images = state.attachments.map { upload(it) }
                if (session !== owner) return@launch
                val current = _ui.value.hostDrafts[draft.conv] ?: return@launch
                if (current.draftId != draft.draftId || _ui.value.chat.conv != draft.conv ||
                    current.documents != draft.documents || !_ui.value.hostSupported) return@launch
                val id = UUID.randomUUID().toString()
                val frame = ClientMessages.text(draft.conv, text, images, state.references.map { it.seq }, draft.documents.map { it.id }, id, mode)
                hostSent[id] = {
                    _ui.update { s -> s.copy(
                        attachments = s.attachments.filterNot { it in state.attachments },
                        draftReferences = if (s.referenceConv == draft.conv) s.draftReferences.filterNot { it in state.references } else s.draftReferences,
                    ) }
                    onSent()
                }
                changeHost(draft.conv) { it.copy(submission = HostSubmission(id, frame)) }
                sendFrame(frame)
            } catch (e: CancellationException) { throw e
            } catch (e: Exception) {
                if (session === owner) changeHost(draft.conv) { if (it.draftId == draft.draftId) it.copy(error = hostError(e)) else it }
            } finally {
                if (session === owner) {
                    changeHost(draft.conv) { if (it.draftId == draft.draftId) it.copy(busy = false) else it }
                    _ui.update { it.copy(sendingImages = false) }
                }
            }
        }
    }

    fun saveHostDocument(document: dev.zigmini.core.MessageDocument, uri: Uri) = io {
        val bytes = remote { downloadHostDocument(document.id, document.sha256) }
        withContext(ioDispatcher) {
            getApplication<Application>().contentResolver.openOutputStream(uri)?.use { it.write(bytes) }
                ?: throw IOException("download_destination_unavailable")
        }
    }

    fun interrupt() {
        sendFrame(ClientMessages.interrupt(_ui.value.chat.conv))
    }

    /**
     * The model menu's "새 세션" (plan force-rotate-6f7ef2d9, command 2). An agent conversation opens the plain confirm at
     * once. The main conversation first asks the gateway what holds a plain change and what a forced one would move and
     * stop: its dialog opens at once and waits for the answer, and nothing opens when the request was not sent.
     */
    fun openNewSession() {
        heldRotate = null
        val conv = _ui.value.chat.conv
        if (!canForceSession(conv) || sendFrame(ClientMessages.forcePreview(conv))) _ui.update { it.copy(newSessionRequest = NewSessionRequest(conv)) }
    }

    /**
     * The dialog's confirm button: the plain rotate, or the forced one when the gateway said the plain one is held. The
     * dialog closes. A refusal arrives as an `error` frame; when the gateway held a plain rotate, the app asks the preview
     * again and that answer opens the dialog if something holds the change.
     */
    fun confirmNewSession() {
        val request = _ui.value.newSessionRequest ?: return
        val frame = newSessionFrame(request.conv, request.preview) ?: return
        _ui.update { it.copy(newSessionRequest = null) }
        sendFrame(frame)
    }

    fun closeNewSession() = _ui.update { it.copy(newSessionRequest = null) }

    /**
     * Explicit IDs and bound aliases share the inbox's HTTP contract. Only genuinely unbound legacy cards use socket.
     */
    private fun updateSecurity(change: (SecurityHolds) -> SecurityHolds) = _ui.update {
        val next = change(it.security)
        it.copy(security = next, chat = next.syncChat(it.chat))
    }

    /** Refresh only: never replay the original message or the user's approval. */
    fun reloadSecurity() {
        if (_ui.value.connection != GatewaySocket.State.OPEN) return
        securityLoad?.cancel()
        val generation = connectionGeneration
        val server = _ui.value.serverUrl
        val baseline = _ui.value.security.items.mapValues { it.value.revision }
        updateSecurity { it.copy(loading = true, error = null) }
        securityLoad = scope.launch {
            val supported = try {
                if (testHooks != null) testHooks.securityRememberSupported() else remote { securityRememberSupported() }
            } catch (e: CancellationException) { throw e } catch (_: Exception) { false }
            try {
                val page = if (testHooks != null) testHooks.securityHolds() else remote { securityHolds() }
                if (!securityResponseCurrent(generation, connectionGeneration, server, _ui.value.serverUrl)) return@launch
                updateSecurity { it.withPage(page, baseline).copy(rememberSupported = supported) }
                // The list contains live payloads only. Recover lost terminal events from durable detail by known ID.
                for ((id, revision) in baseline) {
                    if (page.held.any { it.id == id } || _ui.value.security.items[id]?.revision != revision) continue
                    val detail = try {
                        if (testHooks != null) testHooks.securityHold(id) else remote { securityHold(id) }
                    } catch (e: CancellationException) { throw e } catch (_: Exception) { null }
                    if (!securityResponseCurrent(generation, connectionGeneration, server, _ui.value.serverUrl)) return@launch
                    updateSecurity { if (detail?.id == id) it.apply(detail, reconcile = true) else it.unknown(id) }
                }
            } catch (e: CancellationException) {
                throw e
            } catch (_: Exception) {
                if (securityResponseCurrent(generation, connectionGeneration, server, _ui.value.serverUrl)) {
                    updateSecurity { it.copy(loading = false, rememberSupported = supported, error = tx("app.securityLoadFailed")) }
                }
            }
        }
    }

    /** One synchronous slot for chat and inbox; only this disclosed action requests remembering. */
    fun decideHeld(id: String, send: Boolean) {
        val state = _ui.value
        val started = state.security.begin(id, send, state.connection == GatewaySocket.State.OPEN) ?: return
        updateSecurity { started }
        val generation = connectionGeneration
        val server = state.serverUrl
        val request = SecurityHoldRequest(send, if (send) true else null, state.security.items.getValue(id).revision, UUID.randomUUID().toString())
        scope.launch {
            val result = try {
                if (testHooks != null) testHooks.decideSecurityHold(id, request)
                else remote { decideSecurityHold(id, request.send, request.remember, request.expectedRevision, request.submissionId) }
            } catch (e: CancellationException) {
                throw e
            } catch (_: Exception) {
                null
            }
            if (!securityResponseCurrent(generation, connectionGeneration, server, _ui.value.serverUrl)) return@launch
            updateSecurity { it.settle(id, result) }
            loadInbox(reset = true)
            if (_ui.value.allowedValues.open) reloadAllowedValues()
        }
    }

    fun hideSecurity(id: String) = updateSecurity { it.hide(id) }

    fun openAllowedValues() {
        goTo { moreShown(it, MorePage.Security).let { more -> more.copy(allowedValues = more.allowedValues.copy(open = true)) } }
        reloadAllowedValues()
        reloadSecurityBaseline()
    }

    fun closeAllowedValues() = _ui.update {
        it.copy(allowedValues = it.allowedValues.copy(open = false), morePage = it.morePage.takeUnless { open -> open == MorePage.Security })
    }

    fun reloadSecurityBaseline() {
        if (_ui.value.connection != GatewaySocket.State.OPEN || _ui.value.securityBaseline.busy) return
        baselineLoad?.cancel()
        val generation = connectionGeneration
        val server = _ui.value.serverUrl
        _ui.update { it.copy(securityBaseline = it.securityBaseline.copy(loading = true, error = null)) }
        baselineLoad = scope.launch {
            try {
                val page = if (testHooks != null) testHooks.securityBaseline() else remote { securityBaseline() }
                if (securityResponseCurrent(generation, connectionGeneration, server, _ui.value.serverUrl)) {
                    _ui.update { it.copy(securityBaseline = it.securityBaseline.apply(page)) }
                }
            } catch (e: CancellationException) {
                throw e
            } catch (_: Exception) {
                if (securityResponseCurrent(generation, connectionGeneration, server, _ui.value.serverUrl)) {
                    _ui.update { it.copy(securityBaseline = it.securityBaseline.copy(
                        loading = false, error = tx("app.baselineLoadFailed"),
                    )) }
                }
            }
        }
    }

    fun removeSecurityBaselineTerm(id: String) {
        val state = _ui.value
        val baseline = state.securityBaseline
        if (state.connection != GatewaySocket.State.OPEN || baseline.busy || baseline.loading || baseline.error != null ||
            baseline.terms.none { it.id == id }) return
        baselineLoad?.cancel()
        val generation = connectionGeneration
        val server = state.serverUrl
        _ui.update { it.copy(securityBaseline = it.securityBaseline.copy(busy = true, error = null)) }
        scope.launch {
            try {
                if (testHooks != null) testHooks.removeSecurityBaselineTerm(id, baseline.revision)
                else remote { removeSecurityBaselineTerm(id, baseline.revision) }
            } catch (e: CancellationException) {
                throw e
            } catch (_: Exception) {
                if (securityResponseCurrent(generation, connectionGeneration, server, _ui.value.serverUrl)) {
                    _ui.update { it.copy(securityBaseline = it.securityBaseline.copy(
                        busy = false, error = tx("app.deleteUnconfirmed"),
                    )) }
                }
                return@launch
            }
            if (!securityResponseCurrent(generation, connectionGeneration, server, _ui.value.serverUrl)) return@launch
            _ui.update { it.copy(securityBaseline = it.securityBaseline.copy(busy = false)) }
            reloadSecurityBaseline()
            reloadAllowedValues()
        }
    }

    fun reloadAllowedValues() {
        if (_ui.value.connection != GatewaySocket.State.OPEN || _ui.value.allowedValues.busy) return
        allowedLoad?.cancel()
        val generation = connectionGeneration
        val server = _ui.value.serverUrl
        _ui.update { it.copy(allowedValues = it.allowedValues.copy(loading = true, error = null)) }
        allowedLoad = scope.launch {
            try {
                val page = if (testHooks != null) testHooks.securityAllowedValues() else remote { securityAllowedValues() }
                if (securityResponseCurrent(generation, connectionGeneration, server, _ui.value.serverUrl)) {
                    _ui.update { it.copy(allowedValues = it.allowedValues.apply(page)) }
                }
            } catch (e: CancellationException) {
                throw e
            } catch (_: Exception) {
                if (securityResponseCurrent(generation, connectionGeneration, server, _ui.value.serverUrl)) {
                    _ui.update { it.copy(allowedValues = it.allowedValues.copy(loading = false, error = tx("app.allowedLoadFailed"))) }
                }
            }
        }
    }

    /** null clears the values at the displayed revision. Never retry a destructive request automatically. */
    fun removeAllowedValue(id: String?) {
        val state = _ui.value
        if (state.connection != GatewaySocket.State.OPEN || state.allowedValues.busy || state.allowedValues.loading || state.allowedValues.error != null) return
        allowedLoad?.cancel()
        val generation = connectionGeneration
        val server = state.serverUrl
        _ui.update { it.copy(allowedValues = it.allowedValues.copy(busy = true, error = null)) }
        scope.launch {
            var deletionFailed = false
            try {
                if (testHooks != null) testHooks.removeSecurityAllowedValue(id, state.allowedValues.revision)
                else remote { removeSecurityAllowedValue(id, state.allowedValues.revision) }
            } catch (e: CancellationException) {
                throw e
            } catch (_: Exception) {
                // A GET below reconciles conflict or lost responses; DELETE is issued exactly once.
                deletionFailed = true
            }
            if (!securityResponseCurrent(generation, connectionGeneration, server, _ui.value.serverUrl)) return@launch
            _ui.update { it.copy(allowedValues = it.allowedValues.copy(busy = false)) }
            reloadAllowedValues()
            if (deletionFailed) {
                _ui.update { it.copy(notice = tx("app.allowedDeleteUnconfirmed")) }
            }
        }
    }

    fun answer(answer: ActionAnswer) {
        val state = _ui.value
        val card = state.chat.actionRequests().firstOrNull { it.actionId == answer.actionId }
        val decision = if (card != null) state.inbox.decisionForCard(card) else state.inbox.decisionForAction(answer.actionId)
        if (decision != null) {
            if (card?.decisionId == null && state.inbox.displayedRevisions[answer.actionId] != decision.revision &&
                state.inbox.uncertainRequest(decision.id) == null) return
            val mode = decision.view().mode ?: return
            val response = answer.toDecisionResponse()
            val request = state.inbox.requestFor(decision, mode, response) { UUID.randomUUID().toString() } ?: return
            submitDecision(decision.id, request)
            return
        }
        if (card?.decisionId != null || state.inbox.cardGate(answer.actionId) != CardGate.Open) return
        val started = state.inbox.begin(null, answer.actionId, SubmitVia.Socket) ?: return
        val frame = ClientMessages.action(state.chat.conv, answer)
        if (sendFrame(frame)) {
            _ui.update { it.copy(inbox = started) }
        }
    }

    private fun transmit(frame: String): Boolean = testHooks?.sendFrame?.invoke(frame) ?: (socket?.send(frame) == true)

    private fun sendFrame(frame: String): Boolean {
        val sent = transmit(frame)
        if (!sent) _ui.update { it.copy(notice = tx("app.offlineSendShort")) }
        return sent
    }

    private fun ChatState.actionRequests(): List<dev.zigmini.core.ActionRequest> =
        items.filterIsInstance<ChatItem.Action>().map { it.request }

    fun setMemoOpen(open: Boolean) {
        _ui.update { it.copy(memoOpen = open) }
        if (open) memos.load()
    }

    /** Counts `profile.updated` frames so a slower `GET /api/profile` never overwrites a newer profile. */
    private var profileEvents = 0
    /** The icon version [UiState.agentAvatar] shows or is loading; null when the built-in picture is shown. */
    private var shownIcon: String? = null
    private var iconLoad: Job? = null

    private fun currentProfile() = _ui.value.let { AgentProfile(it.nickname, it.agentName, it.agentIcon) }

    private fun loadProfile() = scope.launch {
        val before = profileEvents
        val read = try {
            if (testHooks != null) testHooks.profile() else remote { profile() }
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            Log.w("AppModel", "could not read the profile", e)
            null
        }
        if (read != null && profileEvents == before) applyProfile(read)
    }

    /** Shows [profile] everywhere the app names Zig or the user, loads its icon and keeps name and icon in the gateway list. */
    private fun applyProfile(profile: AgentProfile) {
        _ui.update { it.copy(nickname = profile.nickname, agentName = profile.agentName, agentIcon = profile.agentIcon) }
        loadAgentIcon(profile.agentIcon)
        val entry = session.entry ?: return
        val name = profile.agentName ?: entry.name
        if (entry.name == name && entry.icon == profile.agentIcon) return
        val list = gateways.list().withProfile(entry.gatewayId, name, profile.agentIcon)
        gateways.save(list)
        session.entry = list.entries.firstOrNull { it.gatewayId == entry.gatewayId } ?: entry
        _ui.update { it.copy(gateways = list.entries) }
        if (socket != null) ConnectionService.start(getApplication())
    }

    /**
     * Loads icon [version] of the active gateway from its cache or the gateway. Until it arrives the previous picture stays;
     * a failure (or no icon) shows the built-in one. Only the version still current when the load ends is shown.
     */
    private fun loadAgentIcon(version: String?) {
        if (version == shownIcon) return
        iconLoad?.cancel()
        shownIcon = version
        val gatewayId = session.entry?.gatewayId
        if (version == null) {
            _ui.update { state -> state.copy(agentAvatar = null, gatewayAvatars = gatewayId?.let { state.gatewayAvatars - it } ?: state.gatewayAvatars) }
            return
        }
        iconLoad = scope.launch {
            val bitmap = try {
                agentIcon(gatewayId, version)
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                Log.w("AppModel", "could not load the agent icon", e)
                null
            }
            if (shownIcon != version) return@launch
            if (bitmap == null) shownIcon = null
            _ui.update { state ->
                state.copy(
                    agentAvatar = bitmap,
                    gatewayAvatars = gatewayId?.let { id -> if (bitmap == null) state.gatewayAvatars - id else state.gatewayAvatars + (id to bitmap) }
                        ?: state.gatewayAvatars,
                )
            }
        }
    }

    private suspend fun agentIcon(gatewayId: String?, version: String): ImageBitmap? {
        gatewayId?.let { id -> withContext(ioDispatcher) { gateways.icons.read(id, version) } }?.let(::decodeIcon)?.let { return it }
        val bytes = if (testHooks != null) testHooks.profileIcon(version) else remote { profileIcon(version) }
        val bitmap = decodeIcon(bytes) ?: return null
        if (gatewayId != null) withContext(ioDispatcher) { gateways.icons.write(gatewayId, version, bytes) }
        return bitmap
    }

    /** The gateway list's icons: each enrolled gateway's cached agent icon of the version its entry names. */
    private fun loadGatewayAvatars() = scope.launch {
        val entries = _ui.value.gateways
        val avatars = withContext(ioDispatcher) {
            entries.mapNotNull { entry -> entry.icon?.let { gateways.icons.read(entry.gatewayId, it) }?.let(::decodeIcon)?.let { entry.gatewayId to it } }.toMap()
        }
        _ui.update { it.copy(gatewayAvatars = avatars + it.gatewayAvatars) }
    }

    /** Counts `voice.updated` frames so a slower `GET /api/settings/voice` never overwrites a newer setting. */
    private var voiceEvents = 0

    /** Every read, write and event invalidates earlier requests, including requests from another connection. */
    fun loadNotificationSettings() = scope.launch {
        val s = session
        val a = api
        val generation = ++notificationGeneration
        _ui.update { it.copy(notificationsLoading = true, notificationsError = null) }
        try {
            val mode = if (testHooks != null) testHooks.notificationSettings() else withContext(ioDispatcher) { a.notificationSettings() }
            if (s === session && generation == notificationGeneration) {
                _ui.update { it.copy(notificationMode = mode, notificationsLoading = false) }
            }
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            if (s === session && generation == notificationGeneration) {
                _ui.update { it.copy(notificationsLoading = false, notificationsError = describe(e, tx("app.action.notificationsRead"))) }
            }
        }
    }

    /** One local write at a time; keep the confirmed mode until the gateway answers. */
    fun setNotificationMode(mode: NotificationMode) {
        val state = _ui.value
        if (state.notificationsSaving || state.notificationsLoading || state.notificationMode == null || state.notificationMode == mode) return
        val s = session
        val a = api
        val generation = ++notificationGeneration
        _ui.update { it.copy(notificationsSaving = true, notificationsError = null) }
        scope.launch {
            try {
                val saved = if (testHooks != null) testHooks.saveNotificationSettings(mode) else withContext(ioDispatcher) { a.saveNotificationSettings(mode) }
                if (s !== session) return@launch
                if (generation == notificationGeneration) {
                    _ui.update { it.copy(notificationMode = saved) }
                } else {
                    // A broadcast may precede or follow this write. Ask for the current persisted value.
                    loadNotificationSettings()
                }
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                if (s === session) _ui.update { it.copy(notificationsError = describe(e, tx("app.action.notificationsSave"))) }
            } finally {
                if (s === session) _ui.update { it.copy(notificationsSaving = false) }
            }
        }
    }

    /** Counts `ui-language.updated` frames and saves so a slower `GET /api/settings/language` never overwrites a newer language. */
    private var languageEvents = 0

    private fun languageAuth(): Map<String, String> = api.authHeaders()

    private fun loadUiLanguage() = scope.launch {
        val s = session
        val before = languageEvents
        val auth = languageAuth()
        val answer = try {
            if (testHooks != null) testHooks.uiLanguage() else remote { uiLanguage(auth) }
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            Log.w("AppModel", "could not read the UI language", e)
            null
        }
        // The answer describes the computer of the gateway that was asked, not of one chosen meanwhile.
        if (answer == null || s !== session) return@launch
        applyWindows(answer.windows)
        if (before == languageEvents) applyUiLanguage(answer.language)
    }

    private fun applyWindows(windows: Boolean) {
        session.entry?.let { gateways.settings(it.gatewayId).edit().putBoolean(GatewayStore.KEY_WINDOWS, windows).apply() }
        _ui.update { it.copy(onWindows = windows) }
    }

    private fun applyUiLanguage(lang: UiLanguage) {
        session.entry?.let { gateways.settings(it.gatewayId).edit().putString(GatewayStore.KEY_UI_LANGUAGE, lang.wire).apply() }
        val changed = _ui.value.uiLanguage != lang
        _ui.update { it.copy(uiLanguage = lang) }
        // The connection notification and the names of the channels have the language of the screens (bug 1063).
        if (changed && session.credential != null) ConnectionService.start(getApplication())
        // The gateway words an update's step and failure in the saved language, so they are read again in the new one.
        if (changed && _ui.value.updateLine != null) loadUpdateState()
    }

    /** Counts `fonts.updated` frames and saves so a slower `GET /api/settings/fonts` never overwrites a newer pick. */
    private var fontEvents = 0
    /** The id of the font [UiState.font] shows or is loading; null for the default font. */
    private var wantedFont: String? = _ui.value.font?.id
    private var fontLoad: Job? = null
    private var sampleLoad: Job? = null

    private fun loadFonts() = scope.launch {
        val before = fontEvents
        val fonts = try {
            if (testHooks != null) testHooks.fonts() else remote { fonts() }
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            Log.w("AppModel", "could not read the fonts", e)
            return@launch
        }
        if (before == fontEvents) applyFonts(fonts)
    }

    /** Shows the pick of [fonts] and keeps it, and only the files it names, for the next start; null is an older gateway without fonts. */
    private fun applyFonts(fonts: GatewayFonts?) {
        val ids = fonts?.fonts.orEmpty().map { it.id }.toSet()
        session.entry?.gatewayId?.let { id ->
            gateways.settings(id).edit().putString(GatewayStore.KEY_FONTS, fonts?.encode()).apply()
            scope.launch { withContext(ioDispatcher) { gateways.fonts.keep(id, ids) } }
        }
        _ui.update { it.copy(fonts = fonts, fontSample = it.fontSample?.takeIf { sample -> fonts != null && (sample.id == null || sample.id in ids) }) }
        val font = fonts?.current
        if (font?.id == wantedFont) return
        fontLoad?.cancel()
        wantedFont = font?.id
        if (font == null) {
            _ui.update { it.copy(font = null) }
            return
        }
        // Until the file is here the text stays in the font before it; a font this phone cannot show leaves the default.
        fontLoad = scope.launch {
            val shown = loadFont(font, fonts.limits.maxBytes)
            if (shown == null) wantedFont = null
            _ui.update { it.copy(font = shown) }
        }
    }

    private fun keptFont(gatewayId: String, font: GatewayFont): AppFont? =
        gateways.fonts.file(gatewayId, font.id)?.let { openFontFamily(getApplication(), it, font.weights) }?.let { AppFont(font.id, it) }

    /** [font] from this phone, or from the gateway the first time; null when it cannot be loaded or opened. */
    private suspend fun loadFont(font: GatewayFont, maxBytes: Long): AppFont? {
        val gatewayId = session.entry?.gatewayId ?: return null
        return try {
            if (withContext(ioDispatcher) { gateways.fonts.file(gatewayId, font.id) } == null) {
                val bytes = remote { fontFile(font.id, maxBytes) }
                withContext(ioDispatcher) { gateways.fonts.write(gatewayId, font.id, bytes) }
            }
            withContext(ioDispatcher) { keptFont(gatewayId, font) }
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            Log.w("AppModel", "could not load a font", e)
            null
        }
    }

    /** Shows font [id] (null: the default font) as a sample in the settings. It is not picked until [useFont]. */
    fun sampleFont(id: String?) {
        val fonts = _ui.value.fonts ?: return
        sampleLoad?.cancel()
        if (id == null) {
            _ui.update { it.copy(fontSample = FontSample(null, PretendardFamily)) }
            return
        }
        val font = fonts.fonts.firstOrNull { it.id == id } ?: return
        _ui.update { it.copy(fontSample = FontSample(id)) }
        sampleLoad = scope.launch {
            val family = loadFont(font, fonts.limits.maxBytes)?.family
            _ui.update { if (it.fontSample?.id == id) it.copy(fontSample = FontSample(id, family, failed = family == null)) else it }
        }
    }

    /** Picks font [id] (null: the default font) for the gateway's web screen and every app. */
    fun useFont(id: String?) {
        val fonts = _ui.value.fonts ?: return
        if (fonts.selected == id) return
        val s = session
        io({ tx("app.action.fontSave") }, refusals = "app.font") {
            val before = fontEvents
            val saved = remote { selectFont(id) }
            if (s !== session) return@io
            // An event during the save may be older or newer than this answer; the gateway knows the current pick.
            if (before != fontEvents) {
                loadFonts()
                return@io
            }
            fontEvents++
            applyFonts(saved)
        }
    }

    /** A string of the app model in the language of the screens. */
    private fun tx(key: String, vararg params: Pair<String, String>): String = I18n.t(AppStrings, key, _ui.value.uiLanguage, *params)

    /** Counts events and saves per [SettingId], so a slower `GET` never overwrites a newer value (the same rule as the language). */
    private val settingEvents = mutableMapOf<String, Int>()

    private fun settingEvent(id: String): Int = settingEvents[id] ?: 0

    private fun updateSettings(change: (SecuritySettingsState) -> SecuritySettingsState) =
        _ui.update { it.copy(securitySettings = change(it.securitySettings)) }

    private fun applySettingEvent(id: String, change: (SecuritySettingsState) -> SecuritySettingsState) {
        settingEvents[id] = settingEvent(id) + 1
        updateSettings(change)
    }

    private fun settingsText(key: String, vararg params: Pair<String, String>): String = I18n.t(SettingsStrings, key, _ui.value.uiLanguage, *params)

    /** The line a refused or failed change leaves: a 403 or 409 has its own words, anything else names the setting. */
    private fun settingSaveError(e: Exception, name: String): String =
        (e as? GatewayException)?.let { settingRefusalKey(it.status) }?.let { settingsText(it) }
            ?: settingsText("settings.error.save", "name" to name, "detail" to describe(e))

    /** Reads every switch again: on each socket open, and from the retry button after a failure. */
    fun loadSecuritySettings() {
        updateSettings { it.copy(error = null) }
        loadSettingEnabled(SettingId.ENGINE, ENGINE_CHECK_PATH)
        loadSettingEnabled(SettingId.OUTPUT, OUTPUT_CHECK_PATH)
        loadFormalSettings()
    }

    private suspend fun <T> readSetting(id: String, read: suspend () -> T?, apply: (SecuritySettingsState, T) -> SecuritySettingsState) {
        val s = session
        val before = settingEvent(id)
        val value = try {
            read()
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            Log.w("AppModel", "could not read the setting $id", e)
            if (s === session) updateSettings { it.copy(error = settingsText("settings.error.read", "detail" to describe(e))) }
            null
        }
        if (value != null && s === session && before == settingEvent(id)) updateSettings { apply(it, value) }
    }

    private fun loadSettingEnabled(id: String, path: String) = scope.launch {
        val auth = languageAuth()
        readSetting<Boolean>(id, { if (testHooks != null) testHooks.settingEnabled(path) else remote { settingEnabled(path, auth) } }) { state, enabled ->
            state.withEnabled(id, enabled)
        }
    }

    private fun loadFormalSettings() = scope.launch {
        val auth = languageAuth()
        readSetting<FormalSettings>(SettingId.FORMAL, { if (testHooks != null) testHooks.formalSettings() else remote { formalSettings(auth) } }) { state, formal ->
            state.copy(formal = newerFormal(state.formal, formal))
        }
    }

    /** One change per switch at a time; the switch keeps the gateway's value until the gateway answers. */
    private fun saveSetting(
        id: String,
        name: String,
        failure: (Exception) -> String = { settingSaveError(it, name) },
        save: suspend () -> (SecuritySettingsState) -> SecuritySettingsState,
    ) {
        if (id in _ui.value.securitySettings.saving) return
        val s = session
        updateSettings { it.copy(saving = it.saving + id, error = null) }
        scope.launch {
            try {
                val change = save()
                if (s !== session) return@launch
                applySettingEvent(if (id.startsWith(SettingId.FORMAL)) SettingId.FORMAL else id, change)
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                if (s !== session) return@launch
                updateSettings { it.copy(error = failure(e)) }
                // A refused formal change (an install still runs) shows the gateway's current state again.
                if (id.startsWith(SettingId.FORMAL)) loadFormalSettings()
            } finally {
                if (s === session) updateSettings { it.copy(saving = it.saving - id) }
            }
        }
    }

    /** The engine-message check ([SettingId.ENGINE]) or the output check ([SettingId.OUTPUT]). */
    fun setSecuritySetting(id: String, enabled: Boolean) {
        val (path, name) = when (id) {
            SettingId.ENGINE -> ENGINE_CHECK_PATH to settingsText("settings.engineCheck.title")
            SettingId.OUTPUT -> OUTPUT_CHECK_PATH to settingsText("settings.outputCheck.title")
            else -> return
        }
        val auth = languageAuth()
        saveSetting(id, name) {
            val saved = if (testHooks != null) testHooks.saveSettingEnabled(path, enabled) else remote { saveSettingEnabled(path, enabled, auth) }
            val change: (SecuritySettingsState) -> SecuritySettingsState = { state -> state.withEnabled(id, saved) }
            change
        }
    }

    private fun formalToolName(toolId: String): String =
        _ui.value.securitySettings.formal?.tools?.firstOrNull { it.id == toolId }?.label ?: toolId

    /** One formal tool's switch: whether checks use the tool once it is installed. It never installs. */
    fun setFormal(toolId: String, enabled: Boolean) {
        val auth = languageAuth()
        saveSetting(SettingId.tool(toolId), formalToolName(toolId)) {
            val saved = if (testHooks != null) testHooks.saveFormal(toolId, enabled) else remote { saveFormal(toolId, enabled, auth) }
            val change: (SecuritySettingsState) -> SecuritySettingsState = { state -> state.copy(formal = newerFormal(state.formal, saved)) }
            change
        }
    }

    /** Bug 259: one formal tool's Install button; progress and the result arrive as `formal-verification.updated`. */
    fun installFormal(toolId: String) {
        val name = formalToolName(toolId)
        val auth = languageAuth()
        val failure: (Exception) -> String = { e ->
            (e as? GatewayException)?.let { settingRefusalKey(it.status) }?.let { settingsText(it) }
                ?: settingsText("settings.formal.installFailed", "name" to name, "detail" to describe(e))
        }
        saveSetting(SettingId.install(toolId), name, failure) {
            val saved = if (testHooks != null) testHooks.installFormal(toolId) else remote { installFormal(toolId, auth) }
            val change: (SecuritySettingsState) -> SecuritySettingsState = { state -> state.copy(formal = newerFormal(state.formal, saved)) }
            change
        }
    }

    fun setUiLanguage(lang: UiLanguage) {
        if (_ui.value.uiLanguage == lang) return
        val s = session
        val auth = languageAuth()
        io({ tx("app.action.languageSave") }) {
            val saved = if (testHooks != null) testHooks.saveUiLanguage(lang) else remote { saveUiLanguage(lang, auth) }
            if (s !== session) return@io
            languageEvents++
            applyUiLanguage(saved)
        }
    }

    private fun updateAccounts(change: (AccountsState) -> AccountsState) = _ui.update { it.copy(accounts = change(it.accounts)) }

    /** Work d682191c: the gateway's reason (for `engine_error` the engine's own words) goes with the code's line. */
    private fun accountFailure(e: Exception): String =
        if (e is GatewayException) accountErrorText(e.error, e.detail, _ui.value.uiLanguage) else describe(e)

    private fun accountsReadFailure(e: Exception): String =
        if (e is GatewayException) accountErrorText(e.error, e.detail, _ui.value.uiLanguage)
        else I18n.t(AccountsStrings, "accounts.failed.read", _ui.value.uiLanguage, "detail" to describe(e))

    fun openAccounts() {
        goTo { moreShown(it, MorePage.Accounts).let { more -> more.copy(accounts = more.accounts.copy(open = true)) } }
        loadAccounts()
    }

    fun closeAccounts() = _ui.update {
        it.copy(accounts = it.accounts.closed(), morePage = it.morePage.takeUnless { open -> open == MorePage.Accounts })
    }

    /**
     * Reads the listing and the ready state: on every socket open, when the engine comes back, on the gateway's attention
     * notice, after a sign-in or a key of this phone, after a turn while the gateway was not ready, and from the screen.
     * A gateway without the routes (404) leaves nothing to show.
     */
    fun loadAccounts() {
        if (_ui.value.connection != GatewaySocket.State.OPEN) return
        accountsLoad?.cancel()
        val s = session
        val auth = languageAuth()
        if (_ui.value.accounts.open) updateAccounts { it.copy(loading = true) }
        accountsLoad = scope.launch {
            var failure: Exception? = null
            val listing = try {
                if (testHooks != null) testHooks.accounts() else remote { appAccounts(auth) }
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                failure = e
                null
            }
            if (s !== session) return@launch
            if (listing == null && failure == null) {
                accountLoginWatch?.cancel()
                updateAccounts { AccountsState(attention = it.attention) }
                return@launch
            }
            if (listing != null) {
                updateAccounts {
                    it.copy(
                        supported = true, listing = listing, login = accountLoginAfter(it.login, listing.login),
                        removal = accountRemovalAfter(it.removal, listing.providers),
                    )
                }
            }
            val status = try {
                if (testHooks != null) testHooks.accountsStatus() else remote { accountsStatus(auth) }
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                if (failure == null) failure = e
                null
            }
            if (s !== session) return@launch
            val unread = failure
            updateAccounts {
                val known = if (status == null) it else it.copy(supported = true, ready = status.ready, engineUnsupported = status.unsupported, states = status.states)
                // An engine that cannot list says so in its status; the listing's own error would only repeat that.
                known.copy(loading = false, readError = if (unread == null || known.engineUnsupported) null else accountsReadFailure(unread))
            }
            watchAccountLogin()
        }
    }

    /**
     * A sign-in step (the page address, the paste prompt, the end) is never published as an event: the gateway shows it only
     * to the surface that started the sign-in, when that surface asks (plan web-onboarding-login, "Must have"). So the app
     * asks every [ACCOUNT_LOGIN_POLL_MS] while its sign-in runs, and stops with it.
     */
    private fun watchAccountLogin() {
        if (accountLoginWatch?.isActive == true || !accountLoginRunning(_ui.value.accounts.login)) return
        val s = session
        val auth = languageAuth()
        accountLoginWatch = scope.launch {
            while (accountLoginRunning(_ui.value.accounts.login)) {
                delay(ACCOUNT_LOGIN_POLL_MS)
                val state = _ui.value
                if (!accountLoginRunning(state.accounts.login)) break
                if (state.connection != GatewaySocket.State.OPEN || state.accounts.busy) continue
                val asked = accountLoginRequests
                val login = try {
                    if (testHooks != null) testHooks.accountLogin() else remote { accountLogin(auth) }
                } catch (e: CancellationException) {
                    throw e
                } catch (e: Exception) {
                    Log.w("AppModel", "could not read the sign-in: ${e.javaClass.simpleName}")
                    continue
                }
                if (s !== session) return@launch
                if (asked == accountLoginRequests) applyAccountLogin(login)
            }
        }
    }

    private fun applyAccountLogin(incoming: AccountLogin?) {
        val before = _ui.value.accounts.login
        updateAccounts { it.copy(login = accountLoginAfter(it.login, incoming)) }
        val after = _ui.value.accounts.login
        if (after?.phase == "done" && before?.phase != "done") loadAccounts()
    }

    /**
     * One request of this phone at a time: a sign-in start, an answer, a cancel, a key, a pin, a [test] or a [removal]. A refusal leaves
     * its reason, never what was sent: on the account for a test and a removal (nothing once the user left the screen), else at the head
     * of the screen. [then] follows what the gateway did, and a refused removal too: the account may be gone or have another name.
     */
    private fun accountRequest(
        call: suspend (Map<String, String>) -> (AccountsState) -> AccountsState, test: AccountTest? = null, removal: AccountRemoval? = null, then: () -> Unit,
    ) {
        val state = _ui.value
        if (state.connection != GatewaySocket.State.OPEN || state.accounts.busy) return
        val s = session
        val auth = languageAuth()
        updateAccounts { it.copy(busy = true, error = null, savedKey = null, test = test, removal = removal) }
        scope.launch {
            try {
                val change = call(auth)
                if (s !== session) return@launch
                accountLoginRequests++
                updateAccounts(change)
                then()
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                if (s !== session) return@launch
                val reason = accountFailure(e)
                updateAccounts {
                    when {
                        removal != null -> it.copy(removal = it.removal?.copy(step = AccountRemovalStep.REFUSED, error = reason))
                        test != null -> it.copy(test = it.test?.copy(error = reason))
                        else -> it.copy(error = reason)
                    }
                }
                if (removal != null) then()
            } finally {
                if (s === session) updateAccounts { it.copy(busy = false) }
            }
        }
    }

    /** [account] names an existing account to sign in again; null adds one. */
    fun startAccountLogin(provider: String, account: String?) = accountRequest({ auth ->
        val login = if (testHooks != null) testHooks.startAccountLogin(provider, account) else remote { startAccountLogin(provider, account, auth) }
        val change: (AccountsState) -> AccountsState = { it.copy(login = login) }
        change
    }) { watchAccountLogin() }

    /** Improvement 1061: the one more sign-in of [account], which the gateway offers in its listing. */
    fun signInOnceMore(provider: String, account: String) = accountRequest({ auth ->
        val login = if (testHooks != null) testHooks.signInOnceMore(provider, account) else remote { signInOnceMore(provider, account, auth) }
        val change: (AccountsState) -> AccountsState = { it.copy(login = login) }
        change
    }) { watchAccountLogin() }

    /** Opens the sign-in page of the running sign-in in the browser; the user comes back to paste what the page gives. */
    fun openAccountLoginPage() {
        val url = _ui.value.accounts.login?.url ?: return
        try {
            if (testHooks != null) testHooks.openUrl(url) else openInBrowser(url)
        } catch (e: Exception) {
            // The message of a missing browser repeats the sign-in address, so only the kind of failure is logged.
            Log.w("AppModel", "could not open the sign-in page: ${e.javaClass.simpleName}")
            updateAccounts { it.copy(error = I18n.t(AccountsStrings, "accounts.failed.browser", _ui.value.uiLanguage)) }
        }
    }

    fun answerAccountLogin(value: String) {
        val dialogId = _ui.value.accounts.login?.prompt?.dialogId ?: return
        accountRequest({ auth ->
            val login = if (testHooks != null) testHooks.answerAccountLogin(dialogId, value) else remote { answerAccountLogin(dialogId, value, auth) }
            val change: (AccountsState) -> AccountsState = { it.copy(login = accountLoginAfter(it.login, login)) }
            change
        }) {
            if (_ui.value.accounts.login?.phase == "done") loadAccounts()
            watchAccountLogin()
        }
    }

    /** The phone's own cancel ends the sign-in here at once; the gateway ends it on its side. */
    fun cancelAccountLogin() {
        if (!accountLoginRunning(_ui.value.accounts.login)) return
        accountRequest({ auth ->
            if (testHooks != null) testHooks.cancelAccountLogin() else remote { cancelAccountLogin(auth) }
            val change: (AccountsState) -> AccountsState = { it.copy(login = null) }
            change
        }) { accountLoginWatch?.cancel() }
    }

    /** The key goes to the gateway and is then gone from the app; only the provider id stays, for the "saved" line. */
    fun saveAccountKey(provider: String, key: String) = accountRequest({ auth ->
        if (testHooks != null) testHooks.saveAccountKey(provider, key) else remote { saveAccountKey(provider, key, auth) }
        val change: (AccountsState) -> AccountsState = { it.copy(savedKey = provider) }
        change
    }) { loadAccounts() }

    /** Work d682191c: [name] pins that account; null clears the provider's pin. The listing is read again to show the engine's pin. */
    fun pinAccount(provider: String, name: String?) = accountRequest({ auth ->
        if (testHooks != null) testHooks.pinAccount(provider, name) else remote { pinAccount(provider, name, auth) }
        val change: (AccountsState) -> AccountsState = { it }
        change
    }) { loadAccounts() }

    /** Improvement 903: one short request with that account, only on the user's press. The listing is read again: a test can end or start the engine's block. */
    fun testAccount(provider: String, name: String) = accountRequest({ auth ->
        val check = if (testHooks != null) testHooks.testAccount(provider, name) else remote { testAccount(provider, name, auth) }
        val change: (AccountsState) -> AccountsState = { it.copy(test = it.test?.copy(check = check)) }
        change
    }, AccountTest(provider, name)) { loadAccounts() }

    /** Improvement 913: opens the question under that account; nothing is sent before its answer. */
    fun askAccountRemoval(provider: String, name: String) = updateAccounts { if (it.busy) it else it.copy(removal = AccountRemoval(provider, name)) }

    fun keepAccount() = updateAccounts { if (it.removal?.step == AccountRemovalStep.ASKING) it.copy(removal = null) else it }

    /** Removes the account the question is about. This phone's own running sign-in of that account ends first: nobody needs it any more. */
    fun removeAccount() {
        val asked = _ui.value.accounts.removal ?: return
        if (asked.step != AccountRemovalStep.ASKING) return
        val (provider, name) = asked
        val signingIn = accountSigningIn(_ui.value.accounts.login, provider, name)
        accountRequest({ auth ->
            if (signingIn) {
                if (testHooks != null) testHooks.cancelAccountLogin() else remote { cancelAccountLogin(auth) }
            }
            if (testHooks != null) testHooks.removeAccount(provider, name) else remote { removeAccount(provider, name, auth) }
            val change: (AccountsState) -> AccountsState = {
                it.copy(removal = it.removal?.copy(step = AccountRemovalStep.REMOVED), login = accountLoginWithout(it.login, provider, name))
            }
            change
        }, removal = asked.copy(step = AccountRemovalStep.RUNNING)) { loadAccounts() }
    }

    private fun applyAccountsAttention(attention: List<AccountAttention>) {
        if (attention == _ui.value.accounts.attention) return
        updateAccounts { it.copy(attention = attention) }
        loadAccounts()
    }

    private fun loadVoiceSetting() = scope.launch {
        val s = session
        val before = voiceEvents
        val enabled = try {
            if (testHooks != null) testHooks.voiceSetting() else remote { voiceEnabled() }
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            Log.w("AppModel", "could not read the voice setting", e)
            null
        }
        // The answer is that of the gateway that was asked, not of one chosen meanwhile.
        if (s !== session) return@launch
        if (appliesVoiceRead(before, voiceEvents)) applyVoiceAvailable(voiceAvailableOf(enabled, _ui.value.voiceAvailable))
    }

    /** Counts `version.available` frames so a slower `GET /api/update/status` never overwrites a newer notice. */
    private var versionEvents = 0

    private fun loadUpdateStatus() = scope.launch {
        _ui.update { it.copy(gatewayVersion = null) }
        val before = versionEvents
        val status = try {
            if (testHooks != null) testHooks.updateStatus() else remote { updateStatus() }
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            Log.w("AppModel", "could not read the update status", e)
            return@launch
        }
        if (status != null && appliesUpdateRead(before, versionEvents)) {
            _ui.update { it.copy(versionNotice = versionNoticeOf(status), gatewayVersion = gatewayVersionOf(status)) }
        }
    }

    fun dismissVersionNotice() = _ui.update { it.copy(versionNotice = null) }

    /** Counts the update's frames and this phone's requests, so a slower `GET /api/update/state` never overwrites newer news. */
    private var updateEvents = 0
    private var updateLoad: Job? = null
    /** This phone's `POST /api/update` on its way: its answer says whether an update runs, not a state read before the update was written. */
    private var updateRequest: Job? = null
    /** The failed update [UiState.updateLine] tells about. */
    private var failedUpdate: String? = null
    /** [UiState.updateLine] answers this phone's own press and tells about no update, so a state that is read leaves it to its close button. */
    private var updateRefused = false

    /**
     * The gateway sends each step and the result of an update once, to the phones connected at that moment, and the update itself
     * cuts their connection. So every connection reads the state, whoever asked for the update. Bug 961: only a phone whose own
     * button had asked did, and the row of an update asked for on the web stayed after its end. While the phone still shows or
     * awaits a running update, a read that failed is asked again.
     */
    private fun loadUpdateState() {
        updateLoad?.cancel()
        updateLoad = scope.launch {
            val before = updateEvents
            var state = readUpdateState()
            while (state == null && before == updateEvents && (_ui.value.updateBusy || (_ui.value.updateLine != null && !_ui.value.updateEnded))) {
                delay(POLL_MS)
                state = readUpdateState()
            }
            if (state == null || before != updateEvents || updateRequest?.isActive == true) return@launch
            val settled = updateSettledOf(state, System.currentTimeMillis())
            if (settled == null) updateLineOf("update.progress", state, _ui.value.uiLanguage)?.let(::showRunningUpdate)
            else if (!updateRefused) settleUpdate(settled.result)
        }
    }

    /** Null when the gateway did not answer. */
    private suspend fun readUpdateState(): JsonElement? = try {
        if (testHooks != null) testHooks.updateState() else remote { updateState() }
    } catch (e: CancellationException) {
        throw e
    } catch (e: Exception) {
        Log.w("AppModel", "could not read the update state", e)
        null
    }

    private fun showRunningUpdate(line: String) {
        failedUpdate = null
        updateRefused = false
        _ui.update { it.copy(updateLine = line, updateEnded = false) }
    }

    /** An update ended ([result]: its `update.result` payload), or none runs. Only a failed one leaves a row, until it is closed. */
    private fun settleUpdate(result: JsonElement?) {
        val id = updateIdOf(result)
        val closed = id != null && id == session.entry?.let { gateways.settings(it.gatewayId).getString(KEY_CLOSED_UPDATE, null) }
        val line = if (closed) null else updateLineOf("update.result", result, _ui.value.uiLanguage)
        failedUpdate = id
        updateRefused = false
        _ui.update { it.copy(updateBusy = false, updateLine = line, updateEnded = line != null) }
    }

    /** The close of a row that tells how something ended. The gateway keeps its last result, so a failed update stays closed by its id. */
    fun closeUpdateLine() {
        failedUpdate?.let { id -> session.entry?.let { gateways.settings(it.gatewayId).edit().putString(KEY_CLOSED_UPDATE, id).apply() } }
        updateRefused = false
        _ui.update { it.copy(updateLine = null, updateEnded = false) }
    }

    /**
     * The notice's "업데이트" button after its confirmation (plan Todo 48): asks the active gateway to update itself to the
     * notice's version. A started update keeps the button busy until `update.result`; a refusal shows why and is not retried.
     */
    fun updateGateway() {
        val state = _ui.value
        val notice = state.versionNotice ?: return
        if (!notice.updatable || state.updateBusy || state.inbox.badge > 0) return
        val gateway = state.activeGateway
        updateEvents++
        showRunningUpdate(tx("app.updateRequesting", "current" to notice.current, "latest" to notice.latest))
        _ui.update { it.copy(updateBusy = true) }
        updateRequest = scope.launch {
            // An update that is under way refuses another one; that line goes with that update.
            var underWay = false
            val refusal = try {
                val answer = if (testHooks != null) testHooks.requestUpdate(notice.latest) else remote { requestUpdate(notice.latest) }
                underWay = answer.code == "in_progress"
                updateRefusalText(answer, _ui.value.uiLanguage)
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                describe(e, tx("app.action.update"))
            }
            if (refusal != null && _ui.value.activeGateway == gateway) {
                failedUpdate = null
                updateRefused = !underWay
                _ui.update { it.copy(updateBusy = false, updateLine = refusal, updateEnded = true) }
            }
        }
    }

    /**
     * Off stops a reply being played and discards a recording without sending it; the user's voice-reply choice
     * ([UiState.ttsEnabled], [KEY_TTS]) is kept, so turning voice on again restores it. The setting is stored with its
     * gateway, so the next start and the next switch begin with it (bug 1074).
     */
    private fun applyVoiceAvailable(available: Boolean) {
        session.entry?.let { gateways.settings(it.gatewayId).edit().putBoolean(GatewayStore.KEY_VOICE, available).apply() }
        if (!available) {
            player.stop()
            pendingReportSpeech.clear()
            if (_ui.value.recording) stopRecorder()
        }
        _ui.update {
            if (available) it.copy(voiceAvailable = true)
            else it.copy(voiceAvailable = false, speaking = false, recording = false)
        }
    }

    /** Counts `voice.install.progress` frames; a frame that arrives during the read below is applied on top of it. */
    private var installEvents = 0
    private var lastInstallProgress: VoiceInstallProgress? = null

    /** [computer]: the read that tells whether the gateway runs on Windows, where the same answer means no voice. It ends first, so no row shows and goes. */
    private fun loadVoiceInstall(computer: Job) = scope.launch {
        val before = installEvents
        val status = try {
            if (testHooks != null) testHooks.voiceInstall() else remote { voiceInstall() }
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            Log.w("AppModel", "could not read the voice install status", e)
            null
        }
        computer.join()
        val newer = lastInstallProgress.takeIf { !appliesVoiceRead(before, installEvents) }
        _ui.update { it.copy(voiceInstall = status?.let { s -> if (newer != null) withVoiceProgress(s, newer) else s }) }
    }

    private fun loadAppVersion() = scope.launch {
        val served = try {
            if (testHooks != null) testHooks.appVersion() else remote { appVersion() }
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            Log.w("AppModel", "could not read the served app version", e)
            null
        }
        _ui.update { it.copy(appUpdate = served.takeIf { offersAppUpdate(BuildConfig.VERSION_CODE, it) }) }
    }

    /** The "내려받기" button: a fresh link token, opened in the browser, which hands the APK to the system installer. */
    fun downloadApp() {
        if (_ui.value.appDownloadBusy || _ui.value.appUpdate == null) return
        _ui.update { it.copy(appDownloadBusy = true) }
        io({ tx("app.action.appDownload") }, refusals = "app.download") {
            try {
                val url = if (testHooks != null) testHooks.appDownloadLink() else remote { appDownloadLink() }
                if (testHooks != null) testHooks.openUrl(url) else openInBrowser(url)
            } finally {
                _ui.update { it.copy(appDownloadBusy = false) }
            }
        }
    }

    private fun openInBrowser(url: String) {
        getApplication<Application>().startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
    }

    fun dismissWorkSlot(id: String) {
        val slot = _ui.value.workStatus?.slots?.filterNotNull()?.firstOrNull { it.id == id } ?: return
        // Bugs 597 and 624: the gateway refuses to clear a broken or failed card (409 broken, 409 failed), so the app never asks.
        if (slot.state !in setOf(dev.zigmini.core.WorkItemState.Completed, dev.zigmini.core.WorkItemState.Cancelled)) return
        if (!dismissingWork.add(id)) return
        scope.launch {
            try {
                val reply = if (testHooks != null) testHooks.dismissWork(id) else remote { dismissWork(id) }
                _ui.update { current ->
                    if (current.workStatus != null && reply.rev > current.workStatus.rev) current.copy(workStatus = reply) else current
                }
                syncWorkDetail()
            } catch (cancelled: kotlinx.coroutines.CancellationException) {
                throw cancelled
            } catch (_: Exception) {
                _ui.update { it.copy(notice = tx("app.slotClearFailed")) }
            } finally {
                dismissingWork.remove(id)
            }
        }
    }

    /**
     * The usage panel is seen (ui/Usage.kt). The usage is read when a read is due ([usageDue]) and none runs, so a panel
     * nobody looks at never asks. [now]: the last answer no longer holds (Retry), so the ten minutes do not count. A gateway
     * without the usage (404) is not asked again on this connection.
     */
    fun readUsage(now: Boolean) {
        if (_ui.value.connection != GatewaySocket.State.OPEN || _ui.value.usage.supported == false || usageLoad?.isActive == true) return
        val at = System.currentTimeMillis()
        if (!now && !usageDue(usageAskedAt, at, usageRenewalOf(_ui.value.usage.usage))) return
        usageAskedAt = at
        val s = session
        _ui.update { it.copy(usage = it.usage.copy(loading = true)) }
        usageLoad = scope.launch {
            val failure = try {
                val answer = if (testHooks != null) testHooks.usage() else remote { usage() }
                if (s === session) _ui.update { it.copy(usage = it.usage.afterAnswer(answer)) }
                return@launch
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                usageFailureOf(e)
            }
            if (s !== session) return@launch
            // A refusal that passes by itself is asked again at the next look of the panel, not after ten minutes.
            if (failure == UsageFailure.Held) usageAskedAt = null
            _ui.update { it.copy(usage = it.usage.afterFailure(failure)) }
        }
    }

    /** The reads of [readResources] that run, by gateway id. */
    private val resourceReads = mutableMapOf<String, Job>()

    /** The client of each gateway for its resources with the key it was made for: a new one would connect and check its fingerprint anew each time. */
    private val resourceApis = ConcurrentHashMap<String, Pair<String, GatewayApi>>()

    /**
     * The gateways of the work page are seen (ui/ResourceMeters.kt). Each is asked by itself what its computer uses, so one that does not
     * answer holds no other up, and it is not asked again while its last question runs. A refusal counts as no answer: there is no value to show.
     */
    fun readResources() {
        for (entry in _ui.value.gateways) {
            val id = entry.gatewayId
            if (resourceReads[id]?.isActive == true) continue
            resourceReads[id] = scope.launch {
                val read = try {
                    val answer = if (testHooks != null) testHooks.resources(id) else withContext(ioDispatcher) { resourceApi(entry).resources() }
                    answer?.let { ResourceRead.Known(it) } ?: ResourceRead.Old
                } catch (e: CancellationException) {
                    throw e
                } catch (e: Exception) {
                    ResourceRead.Lost
                }
                _ui.update { it.copy(resources = it.resources + (id to read)) }
            }
        }
    }

    private fun resourceApi(entry: GatewayEntry): GatewayApi {
        val target = GatewayTarget(entry, gateways.secrets(entry.gatewayId).load() ?: throw IOException("no credential"))
        return resourceApis.compute(entry.gatewayId) { _, made -> made?.takeIf { it.first == target.key } ?: (target.key to target.api(userAgent, http)) }!!.second
    }

    /** The gateways of the work page are no longer seen: nothing more is asked, and no value stays to be shown old on the way back. */
    fun forgetResources() {
        resourceReads.values.forEach { it.cancel() }
        resourceReads.clear()
        _ui.update { it.copy(resources = emptyMap()) }
    }

    /** Whether the usage says what is used or what is left. It is the same for every gateway, so it is kept like [setThemeChoice]. */
    fun setUsageSide(side: UsageSide) {
        prefs.edit().putString(KEY_USAGE_SIDE, side.wire).apply()
        _ui.update { it.copy(usageSide = side) }
    }

    /** Folds the side column to its strip, or puts it back. It is the same for every gateway, and stays through a restart. */
    fun setSideFolded(folded: Boolean) {
        prefs.edit().putBoolean(KEY_SIDE_FOLDED, folded).apply()
        _ui.update { it.copy(sideFolded = folded) }
    }

    /**
     * A press on a work's card: opens the detail of work [id] over the work page, also from the side column, whose drawing
     * stands beside the chat. Null closes the detail, and a work that is not on the board opens none.
     */
    fun openWorkDetail(id: String?) {
        val work = id?.let { wanted -> _ui.value.workStatus?.slots?.firstOrNull { it?.id == wanted } }
        workDetailLoad?.cancel()
        _ui.update { state ->
            if (work == null) state.copy(workDetail = null)
            else pageShown(state, AppPage.Work).copy(workDetail = WorkDetailView(work.id, supported = !workDetailsMissing))
        }
        syncWorkDetail()
    }

    /** A press on a work's card where the gateway shows conversations: opens the one of work [id]. The detail of that work is read with it, for its place beside it or over it. */
    fun openWorkTalk(id: String) {
        openWorkDetail(id)
        if (_ui.value.workDetail?.id == id) talks.open(id)
    }

    fun closeWorkTalk() {
        talks.close()
        openWorkDetail(null)
    }

    /** What the conversation of a work asks for; the photos come from the picker of the activity ([addTalkPhotos]). */
    fun talkActions(pickPhotos: () -> Unit) = TalkActions(
        open = ::openWorkTalk, close = ::closeWorkTalk, showDetail = talks::showDetail, write = talks::write, pickPhotos = pickPhotos,
        removePhoto = talks::removePhoto, send = talks::send, retry = talks::retry, discard = talks::discard, stop = talks::stop, older = talks::older,
    )

    fun addTalkPhotos(uris: List<Uri>) {
        val room = MAX_ATTACHMENTS - _ui.value.talk.chat.draft.photos.size
        if (uris.size > room) _ui.update { it.copy(notice = tx("app.photoLimit", "max" to MAX_ATTACHMENTS.toString())) }
        if (uris.isEmpty() || room <= 0) return
        io {
            _ui.update { it.copy(talk = it.talk.copy(readingPhotos = true)) }
            try {
                talks.addPhotos(readPhotos(uris.take(room), "photo"))
            } finally {
                _ui.update { it.copy(talk = it.talk.copy(readingPhotos = false)) }
            }
        }
    }

    /**
     * Keeps the open detail with the board: a work that left the board closes it, and a work that moved on since the last
     * read ([workMarkOf]) is read again while the old answer stays on screen. Without a board (no connection) it waits.
     */
    private fun syncWorkDetail() {
        val open = _ui.value.workDetail ?: return
        val board = _ui.value.workStatus ?: return
        val work = board.slots.firstOrNull { it?.id == open.id }
        if (work == null) {
            workDetailLoad?.cancel()
            _ui.update { it.copy(workDetail = null, talk = it.talk.closed()) }
            return
        }
        val mark = workMarkOf(work)
        if (open.supported && open.mark != mark) readWorkDetail(mark)
    }

    private fun readWorkDetail(mark: WorkMark) {
        workDetailLoad?.cancel()
        val s = session
        _ui.update { state -> state.copy(workDetail = state.workDetail?.takeIf { it.id == mark.id }?.askedFor(mark)) }
        workDetailLoad = scope.launch {
            val failure = try {
                val answer = if (testHooks != null) testHooks.workDetail(mark.id) else remote { workDetail(mark.id) }
                // An answer counts only while its mark is still the last one asked for.
                if (s === session) _ui.update { state ->
                    val open = state.workDetail
                    if (open != null && open.mark == mark) state.copy(workDetail = open.afterAnswer(answer)) else state
                }
                return@launch
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                e
            }
            if (s !== session) return@launch
            val missing = workDetailMissing(failure)
            if (missing) workDetailsMissing = true
            _ui.update { state ->
                val open = state.workDetail
                if (open != null && open.mark == mark) state.copy(workDetail = open.afterFailure(missing)) else state
            }
        }
    }

    /** Retry of a detail that could not be read: asks again for the work as the board has it now. */
    fun retryWorkDetail() {
        val open = _ui.value.workDetail ?: return
        val work = _ui.value.workStatus?.slots?.firstOrNull { it?.id == open.id } ?: return
        readWorkDetail(workMarkOf(work))
    }

    fun editMemo(text: String) = memos.write(text)

    /**
     * Uploads picked photos and adds them to the memo. The memo keeps at most [MEMO_MAX_IMAGES]: extra picks are refused
     * with a notice, never swapped in for an existing photo. A failed upload or save changes nothing on the memo.
     */
    fun addMemoImages(uris: List<Uri>) {
        if (uris.isEmpty()) return
        val state = _ui.value
        if (state.memoImagesBusy) return
        val room = MEMO_MAX_IMAGES - state.memoImages.size
        if (room <= 0) return refuseMemoPhotos()
        if (uris.size > room) _ui.update { it.copy(notice = tx("app.memoPhotosFirst", "max" to MEMO_MAX_IMAGES.toString(), "room" to room.toString())) }
        val picked = uris.take(room)
        io {
            _ui.update { it.copy(memoImagesBusy = true) }
            try {
                val ready = readPhotos(picked, "memo")
                if (ready.isEmpty()) return@io
                _ui.update { it.copy(memoUploads = it.memoUploads + ready) }
                try {
                    val names = ready.map { upload(it) }
                    // Another device can have filled the memo during the upload.
                    if (!memos.savePhotos { images -> (images + names).takeIf { it.size <= MEMO_MAX_IMAGES } }) refuseMemoPhotos()
                } catch (e: CancellationException) {
                    throw e
                } catch (e: Exception) {
                    _ui.update { it.copy(notice = tx("app.memoUploadFailed", "detail" to describe(e))) }
                } finally {
                    _ui.update { s -> s.copy(memoUploads = s.memoUploads.filterNot { it in ready }) }
                }
            } finally {
                _ui.update { it.copy(memoImagesBusy = false) }
            }
        }
    }

    private fun refuseMemoPhotos() = _ui.update { it.copy(notice = tx("app.memoPhotosFull", "max" to MEMO_MAX_IMAGES.toString())) }

    private suspend fun upload(photo: Attachment): String =
        if (testHooks != null) testHooks.upload(photo) else remote { uploadImage(photo.bytes, photo.mime, photo.filename) }

    /** Drops one photo from the memo; the gateway's answer is the list shown, and a failure keeps the photo. */
    fun removeMemoImage(name: String) {
        val state = _ui.value
        if (state.memoImagesBusy || name !in state.memoImages) return
        io {
            _ui.update { it.copy(memoImagesBusy = true) }
            try {
                memos.savePhotos { it - name }
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                _ui.update { it.copy(notice = tx("app.memoDeleteFailed", "detail" to describe(e))) }
            } finally {
                _ui.update { it.copy(memoImagesBusy = false) }
            }
        }
    }

    private var commandsLoad: Job? = null

    /** Fetches omo's slash commands and skills once per session; a failure is shown in the menu and the next call retries. */
    fun loadCommands() {
        if (_ui.value.commands != null || commandsLoad?.isActive == true) return
        val conv = _ui.value.chat.conv
        commandsLoad = scope.launch {
            _ui.update { it.copy(commandsLoading = true, commandsError = null) }
            try {
                val list = if (testHooks != null) testHooks.commands(conv) else remote { commands(conv) }
                _ui.update { it.copy(commands = list, commandsLoading = false) }
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                _ui.update { it.copy(commandsLoading = false, commandsError = describe(e)) }
            }
        }
    }

    private var modelLoad: Job? = null

    /** How often [showModels] ran: an answer whose request is older than the newest snapshot would put an old one back. */
    private var modelsShown = 0

    private fun showModels(info: ModelInfo) {
        modelsShown++
        val before = _ui.value
        val replaced = if (before.chat.conv == MAIN_CONV) replacedThinkingLevel(before.models, info) else null
        val notice = replaced?.let { sl(before.uiLanguage, "screens.thinking.changed", "level" to thinkingLevelLabel(it, before.uiLanguage)) }
        _ui.update { it.copy(models = info, notice = notice ?: it.notice) }
    }

    /** [again]: what a read still under way would answer is too old already. */
    private fun loadModels(again: Boolean = false) {
        if (modelLoad?.isActive == true) {
            if (!again) return
            modelLoad?.cancel()
        }
        val shown = modelsShown
        _ui.update { it.copy(loadingModels = true) }
        modelLoad = scope.launch {
            val info = try {
                if (testHooks != null) testHooks.models() else remote { models() }
            } catch (e: CancellationException) {
                throw e
            } catch (_: Exception) {
                null
            }
            _ui.update { it.copy(loadingModels = false) }
            if (info != null && shown == modelsShown) showModels(info)
        }
    }

    fun setModel(choice: ModelChoice) = io {
        _ui.update { it.copy(switchingModel = true) }
        try {
            val shown = modelsShown
            val info = remote { setModel(choice.provider, choice.id) }
            if (shown == modelsShown) showModels(info)
        } finally {
            _ui.update { it.copy(switchingModel = false) }
        }
    }

    /**
     * The main chat thinks at [level] from its next message on. The screen keeps the level in use until the gateway answers. A
     * failure does not tell whether the engine took the level, so the one in use is read again.
     */
    fun setThinkingLevel(level: String) {
        _ui.update { it.copy(savingThinking = true) }
        scope.launch {
            try {
                val shown = modelsShown
                val info = if (testHooks != null) testHooks.setThinkingLevel(level) else remote { setThinkingLevel(level) }
                if (shown == modelsShown) showModels(info)
                clearErrorNotice()
            } catch (e: CancellationException) {
                throw e
            } catch (_: Exception) {
                loadModels(again = true)
                showErrorNotice(tx("app.thinkingFailed"))
            } finally {
                _ui.update { it.copy(savingThinking = false) }
            }
        }
    }

    fun setTts(enabled: Boolean) {
        (session.entry?.let { gateways.settings(it.gatewayId) } ?: prefs).edit().putBoolean(KEY_TTS, enabled).apply()
        if (!enabled) {
            player.stop()
            pendingReportSpeech.clear()
        }
        _ui.update { it.copy(ttsEnabled = enabled, speaking = false) }
    }

    /** The theme of this device. It is the same for every gateway, so it is kept in the app's own preferences. */
    fun setThemeChoice(choice: ThemeChoice) {
        prefs.edit().putString(GatewayStore.KEY_THEME, choice.wire).apply()
        _ui.update { it.copy(themeChoice = choice) }
    }

    /** The low-spec switch of this device, kept like [setThemeChoice]: plain buttons, and nothing that moves on its own. */
    fun setLowSpec(on: Boolean) {
        prefs.edit().putBoolean(GatewayStore.KEY_LOW_SPEC, on).apply()
        _ui.update { it.copy(lowSpec = on) }
    }

    /** The hand that holds this device, kept like [setThemeChoice]: the buttons of the chat stand on its side (ui/Hand.kt). */
    fun setHand(hand: Hand) {
        prefs.edit().putString(GatewayStore.KEY_HAND, hand.wire).apply()
        _ui.update { it.copy(hand = hand) }
    }

    private fun speakSummary(answer: String) {
        var stage = tx("app.action.speechSummary")
        io({ stage }) {
            if (!speaksReplies(_ui.value.ttsEnabled, _ui.value.voiceAvailable)) return@io
            testHooks?.let {
                it.speak(answer)
                return@io
            }
            _ui.update { it.copy(speaking = true) }
            try {
                val wav = remote {
                    val summary = ttsSummary(answer)
                    stage = tx("app.action.speechSynthesis")
                    tts(summary.ifBlank { answer.take(200) })
                }
                if (speaksReplies(_ui.value.ttsEnabled, _ui.value.voiceAvailable)) player.play(wav)
            } finally {
                _ui.update { it.copy(speaking = false) }
            }
        }
    }

    fun startRecording() {
        if (!_ui.value.voiceAvailable) return
        runCatching { testHooks?.startRecorder?.invoke() ?: recorder.start() }
            .onSuccess { _ui.update { it.copy(recording = true) } }
            .onFailure { e -> _ui.update { it.copy(notice = tx("app.recordFailed", "detail" to e.message.orEmpty())) } }
    }

    private fun stopRecorder(): ByteArray? = testHooks?.stopRecorder.let { if (it != null) it() else recorder.stop() }

    fun stopRecording() {
        val audio = stopRecorder()
        _ui.update { it.copy(recording = false) }
        if (audio == null || !_ui.value.voiceAvailable) return
        io {
            _ui.update { it.copy(voiceBusy = true) }
            try {
                if (testHooks != null) testHooks.voice(audio)
                else remote { voice(_ui.value.chat.conv, audio, "voice.m4a", "audio/mp4") }
            } finally {
                _ui.update { it.copy(voiceBusy = false) }
            }
        }
    }

    fun cancelRecording() {
        stopRecorder()
        _ui.update { it.copy(recording = false) }
    }

    override fun onCleared() {
        stopChat()
        recorder.stop()
    }

    private companion object {
        const val KEY_TTS = GatewayStore.KEY_TTS

        /** The side of the usage this device shows: one value for every gateway, so it stays in the app's own preferences. */
        const val KEY_USAGE_SIDE = "usage_side"
        const val KEY_SIDE_FOLDED = "side_folded"

        /** The failed update whose row the user closed, in each gateway's own settings. */
        const val KEY_CLOSED_UPDATE = "closed_update"
        const val POLL_MS = 2_000L
        const val HISTORY_PAGE = 100

        /** The most the gateway gives in one page. */
        const val BOOKMARK_PAGE = 500

        /** Bug 119: how long live answer deltas are held before they are applied together (about four 60 Hz frames). */
        const val DELTA_BATCH_MS = 64L
        const val MEMO_DEBOUNCE_MS = 600L

        /**
         * How often the app asks for its running sign-in. Each step (the gateway's own method pick, the page address, the
         * paste prompt) shows only on a later read, so at one second the paste field follows the tap after about three.
         */
        const val ACCOUNT_LOGIN_POLL_MS = 1_000L
    }
}
