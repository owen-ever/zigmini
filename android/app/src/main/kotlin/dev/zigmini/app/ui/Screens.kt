package dev.zigmini.app.ui

import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.focusGroup
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.gestures.scrollBy
import androidx.compose.foundation.lazy.LazyListState
import androidx.compose.runtime.ReadOnlyComposable
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.rememberCoroutineScope
import android.content.ClipData
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.produceState
import androidx.compose.animation.core.withInfiniteAnimationFrameNanos
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.MotionDurationScale
import androidx.compose.ui.input.key.KeyEvent
import androidx.compose.ui.text.TextRange
import androidx.compose.ui.text.input.TextFieldValue
import androidx.compose.ui.unit.IntOffset
import dev.zigmini.core.MEMO_MAX_IMAGES
import dev.zigmini.core.chatBottomRowsOf
import dev.zigmini.core.ManualLang
import dev.zigmini.core.SendMode
import dev.zigmini.core.SlashCommand
import dev.zigmini.core.offeredModes
import dev.zigmini.core.takesMode
import dev.zigmini.core.commandInsertText
import dev.zigmini.core.filterCommands
import dev.zigmini.core.resolveImageUrl
import dev.zigmini.core.slashQuery
import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.roundToInt
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.snap
import androidx.compose.animation.core.tween
import kotlin.math.sin
import dev.zigmini.app.BuildConfig
import dev.zigmini.app.EnrollWait
import androidx.compose.ui.platform.ClipEntry
import androidx.compose.ui.platform.LocalClipboard
import androidx.compose.ui.platform.LocalDensity
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.input.pointer.PointerEventPass
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.LinearProgressIndicator
import dev.zigmini.core.VoiceStatusView
import dev.zigmini.core.voiceStatusViewOf
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import dev.zigmini.core.ModelChoice
import dev.zigmini.core.ModelInfo
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.LocalTextStyle
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.input.pointer.positionChangeIgnoreConsumed
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.foundation.Image
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.layout.layout
import androidx.compose.ui.layout.onSizeChanged
import dev.zigmini.app.InboxNotice
import dev.zigmini.app.MAX_ATTACHMENTS
import dev.zigmini.app.inboxFocusDone
import dev.zigmini.app.inboxNoticeOf
import dev.zigmini.app.NewSessionRequest
import dev.zigmini.app.Screen
import dev.zigmini.app.UiState
import dev.zigmini.core.ActionAnswer
import dev.zigmini.core.agentDisplayName
import dev.zigmini.core.ActionRequest
import dev.zigmini.core.ActivityState
import dev.zigmini.core.ChatItem
import dev.zigmini.core.MessageReference
import dev.zigmini.core.OutboxEntry
import dev.zigmini.core.TurnStats
import dev.zigmini.core.turnStatsDescription
import dev.zigmini.core.turnStatsLine
import dev.zigmini.core.reference
import dev.zigmini.core.GatewaySocket
import dev.zigmini.core.Question
import dev.zigmini.core.QuestionAnswer
import dev.zigmini.core.QuestionOption
import dev.zigmini.core.optionLabel
import dev.zigmini.core.I18n
import dev.zigmini.core.UiLanguage
import dev.zigmini.core.manualLangOf
import dev.zigmini.core.strings.ScreensStrings
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.widthIn
import androidx.compose.material3.Icon
import androidx.compose.material3.TextButton
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.saveable.rememberSaveableStateHolder
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.graphics.vector.addPathNodes
import androidx.compose.ui.graphics.vector.path
import androidx.compose.ui.input.key.Key
import androidx.compose.ui.input.key.KeyEventType
import androidx.compose.ui.input.key.key
import androidx.compose.ui.input.key.onPreviewKeyEvent
import androidx.compose.ui.input.key.type
import androidx.compose.ui.input.key.isShiftPressed
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.layout.Layout
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.customActions
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.onClick
import androidx.compose.ui.semantics.onLongClick
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import dev.zigmini.core.CardGate
import dev.zigmini.core.DecisionAnswerRequest
import dev.zigmini.core.DecisionDraft
import dev.zigmini.core.DecisionFailure
import dev.zigmini.core.DecisionInfo
import dev.zigmini.core.DecisionKind
import dev.zigmini.core.ToolGrantLookup
import dev.zigmini.core.ToolGrantProposal
import dev.zigmini.core.ToolGrantRevokeResult
import dev.zigmini.core.ToolMigrationItem
import dev.zigmini.core.TOOL_MIGRATION_PURPOSE
import dev.zigmini.core.toolGrantProposal
import dev.zigmini.core.toolMigrationProposal
import dev.zigmini.core.toolDisplayName
import dev.zigmini.core.migrationItemLabel
import dev.zigmini.core.migrationSourceLabel
import dev.zigmini.core.closedReasonText
import dev.zigmini.core.toolErrorText
import dev.zigmini.core.displayLines
import dev.zigmini.core.cardCopy
import dev.zigmini.core.ContextMessage
import dev.zigmini.core.sourceContext
import dev.zigmini.core.DecisionResponse
import dev.zigmini.core.DecisionView
import dev.zigmini.core.InboxState
import dev.zigmini.core.MAIN_CONV
import dev.zigmini.core.accepts
import dev.zigmini.core.newSessionDialog
import dev.zigmini.core.newSessionLabel
import dev.zigmini.core.sessionForceLine
import dev.zigmini.core.asActionRequest
import dev.zigmini.core.responseOf
import dev.zigmini.core.view
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.util.UUID

class AppActions(
    /** Enrolls by hand: the gateway address and the pasted enrollment token (or the whole `zigmini://enroll` text). */
    val addGateway: (String, String) -> Unit = { _, _ -> },
    /** Opens the camera QR scanner; the scanned enrollment text goes to the model. */
    val scanQr: () -> Unit = {},
    val cancelEnrollment: () -> Unit = {},
    val selectGateway: (String) -> Unit = {},
    val removeGateway: (String) -> Unit = {},
    /** Shows the connection screen (gateway list) over the chat, or the chat again. */
    val setGatewaysOpen: (Boolean) -> Unit = {},
    val refresh: () -> Unit = {},
    val send: (String) -> Boolean = { true },
    val sendWithImages: (String, () -> Unit) -> Unit = { _, onSent -> onSent() },
    /** Improvement 696: sends the draft with a send mode, on the same ways out as [send] and [sendWithImages]. */
    val sendMode: (String, SendMode, () -> Unit) -> Unit = { _, _, onSent -> onSent() },
    /** Bug 717: a failed text's two actions, by its submission id (ui/OutboxRows.kt). */
    val resendText: (String) -> Unit = {},
    val discardText: (String) -> Unit = {},
    val pickImages: () -> Unit = {},
    val openHostFiles: (String) -> Unit = {},
    val closeHostFiles: () -> Unit = {},
    val browseHostFiles: (String, Boolean) -> Unit = { _, _ -> },
    val selectHostFile: (dev.zigmini.core.HostEntry, () -> Unit) -> Unit = { _, _ -> },
    val prepareHostDocument: (String, String) -> Unit = { _, _ -> },
    val removeHostDocument: (String) -> Unit = {},
    val retryHostSubmission: () -> Unit = {},
    val retryHostSelection: (String) -> Unit = {},
    val refreshHostDocuments: () -> Unit = {},
    val downloadHostDocument: (dev.zigmini.core.MessageDocument) -> Unit = {},
    val loadSentDocument: (dev.zigmini.core.MessageDocument) -> Unit = {},
    val revokeHostDocument: (dev.zigmini.core.MessageDocument) -> Unit = {},
    val removeAttachment: (String) -> Unit = {},
    val interrupt: () -> Unit = {},
    /** The model menu's "새 세션" and the two buttons of its dialog (plan force-rotate-6f7ef2d9, command 2). */
    val openNewSession: () -> Unit = {},
    val confirmNewSession: () -> Unit = {},
    val closeNewSession: () -> Unit = {},
    val answer: (ActionAnswer) -> Unit = {},
    val decideHeld: (String, Boolean) -> Unit = { _, _ -> },
    val reloadSecurity: () -> Unit = {},
    val hideSecurity: (String) -> Unit = {},
    val openAllowedValues: () -> Unit = {},
    val closeAllowedValues: () -> Unit = {},
    val reloadAllowedValues: () -> Unit = {},
    val removeAllowedValue: (String?) -> Unit = {},
    val reloadSecurityBaseline: () -> Unit = {},
    val removeSecurityBaselineTerm: (String) -> Unit = {},
    val setMemoOpen: (Boolean) -> Unit = {},
    val editMemo: (String) -> Unit = {},
    /** Opens the photo picker for the memo; the memo keeps at most MEMO_MAX_IMAGES photos. */
    val pickMemoImages: () -> Unit = {},
    val removeMemoImage: (String) -> Unit = {},
    /** Asks for omo's slash commands and skills; a no-op once they are loaded or while they load. */
    val loadCommands: () -> Unit = {},
    val setTts: (Boolean) -> Unit = {},
    val setModel: (ModelChoice) -> Unit = {},
    val setNotificationMode: (dev.zigmini.core.NotificationMode) -> Unit = {},
    val reloadNotifications: () -> Unit = {},
    val pttStart: () -> Unit = {},
    val pttStop: () -> Unit = {},
    val pttCancel: () -> Unit = {},
    val dismissNotice: () -> Unit = {},
    val dismissVersionNotice: () -> Unit = {},
    /** The version notice's "업데이트" button after its confirmation: `POST /api/update` (plan Todo 48). */
    val updateGateway: () -> Unit = {},
    /** The "새 앱 버전" notice's button: a download link opened in the browser (plan Todo 20). */
    val downloadApp: () -> Unit = {},
    val loadOlder: () -> Unit = {},
    val setInboxOpen: (Boolean) -> Unit = {},
    /** Shows the work status screen in place of the chat, or the chat again (the header's Zig toggles it). */
    val setStatusOpen: (Boolean) -> Unit = {},
    val dismissWorkSlot: (String) -> Unit = {},
    /** The connection screen's "매뉴얼" button and the manual's language switch: `GET /api/manual?lang=`. */
    val openManual: (ManualLang) -> Unit = {},
    val closeManual: () -> Unit = {},
    /** Sends an inbox answer: the decision id and the request built against the revision on screen. */
    val submitDecision: (String, DecisionAnswerRequest) -> Unit = { _, _ -> },
    val confirmLatest: (String) -> Unit = {},
    /** Deletes an inbox item (the decision id); the gateway cancels a question that still waits for its asker. */
    val dismissDecision: (String) -> Unit = {},
    /** Asks again for a chat card's decision after its detail request failed; the card stays inert until it is known. */
    val retryDecisionDetail: (String) -> Unit = {},
    val loadMoreDecisions: () -> Unit = {},
    val reloadDecisions: () -> Unit = {},
    val openOriginal: (DecisionInfo) -> Unit = {},
    val focusHandled: () -> Unit = {},
    val inboxFocusHandled: () -> Unit = {},
    val addReference: (Long) -> Unit = {},
    val removeReference: (Long) -> Unit = {},
    /** Saves the gateway-wide UI language (`PUT /api/settings/language`). */
    val setUiLanguage: (UiLanguage) -> Unit = {},
    /** Improvement 250: the engine-message check or the output check, by [SettingId]. */
    val setSecuritySetting: (String, Boolean) -> Unit = { _, _ -> },
    /** One formal tool's switch: whether checks use the tool once it is installed. */
    val setFormal: (String, Boolean) -> Unit = { _, _ -> },
    /** Bug 259: one formal tool's Install button. */
    val installFormal: (String) -> Unit = {},
    val reloadSecuritySettings: () -> Unit = {},
    /** Plan web-onboarding-login todo 9: the model accounts screen and this phone's sign-in (ui/AccountsSettings.kt). */
    val openAccounts: () -> Unit = {},
    val closeAccounts: () -> Unit = {},
    val reloadAccounts: () -> Unit = {},
    /** Starts a sign-in for a provider; the second value names an existing account to sign in again, null adds one. */
    val startAccountLogin: (String, String?) -> Unit = { _, _ -> },
    val openAccountLoginPage: () -> Unit = {},
    val answerAccountLogin: (String) -> Unit = {},
    val cancelAccountLogin: () -> Unit = {},
    /** Sends a provider's API key to the gateway; the app keeps none of it. */
    val saveAccountKey: (String, String) -> Unit = { _, _ -> },
    /** Work d682191c: pins an account of a provider (provider, account name); a null name clears the provider's pin. */
    val pinAccount: (String, String?) -> Unit = { _, _ -> },
    /** 294: a tool card's grant from every page of its agent's grant list (decision id, proposal); null hides access management. */
    val toolGrant: (suspend (String, ToolGrantProposal) -> ToolGrantLookup)? = null,
    /** 294: revokes one grant at the revision on screen: agent id, grant id, operation id, expected revision. */
    val revokeToolGrant: (suspend (String, String, String, Int) -> ToolGrantRevokeResult)? = null,
)

@Composable
@ReadOnlyComposable
private fun sx(key: String, vararg params: Pair<String, String>): String = tr(ScreensStrings, key, *params)

/** The same strings for helpers that run outside composition. */
private fun sl(lang: UiLanguage, key: String, vararg params: Pair<String, String>): String = I18n.t(ScreensStrings, key, lang, *params)

/** The label of a server code under `screens.<group>.<code>`, or null when the dictionary has no key for it. */
private fun codeLabel(group: String, code: String, lang: UiLanguage): String? =
    "screens.$group.$code".takeIf { it in ScreensStrings }?.let { sl(lang, it) }

@Composable
fun ZigApp(state: UiState, actions: AppActions) {
    androidx.compose.runtime.CompositionLocalProvider(LocalProfile provides profileLook(state), LocalUiLanguage provides state.uiLanguage) {
        Box(Modifier.fillMaxSize().background(Zig.bg).safeDrawingPadding()) {
            when (state.screen) {
                Screen.Loading -> Text(sx("screens.loading"), color = Zig.muted, modifier = Modifier.align(Alignment.Center))
                Screen.Pairing -> if (state.enrollWait != null) EnrollWaitScreen(state.enrollWait, actions.cancelEnrollment) else PairingScreen(state, actions)
                Screen.Chat, Screen.Unreachable -> ChatSurface(state, actions)
            }
        }
    }
}

/**
 * The chat, or the full-screen inbox in its place; the inbox opens only from its header button. The chat keeps its
 * own state (scroll position, draft) while the inbox is open, and focus goes back to the 확인함 button when it closes.
 */
@Composable
private fun ChatSurface(state: UiState, actions: AppActions) {
    val chat = rememberSaveableStateHolder()
    val inboxButton = remember { FocusRequester() }
    var versionOpen by rememberSaveable { mutableStateOf(false) }
    val openVersion = remember { { versionOpen = true } }
    var wasOpen by remember { mutableStateOf(state.inboxOpen) }
    val failure = state.gatewayFailure
    if (state.enrollWait != null) {
        EnrollWaitScreen(state.enrollWait, actions.cancelEnrollment)
    } else if (failure != null && !state.gatewaysOpen) {
        UnreachableGateway(state, actions, failure)
    } else if (versionOpen && failure == null) {
        BackHandler { versionOpen = false }
        Column(Modifier.fillMaxSize().testTag("app-version")) {
            Row(
                Modifier.fillMaxWidth().padding(12.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.SpaceBetween,
            ) {
                Text(sx("screens.appVersion"), color = Zig.text, fontSize = 20.sp, fontWeight = FontWeight.Bold, modifier = Modifier.semantics { heading() })
                PillButton(sx("screens.close"), Zig.neutral, modifier = Modifier.testTag("app-version-close")) { versionOpen = false }
            }
            Box(Modifier.fillMaxWidth().height(1.dp).background(Zig.deep))
            Column(
                Modifier.padding(12.dp).fillMaxWidth().clip(RoundedCornerShape(6.dp)).background(Zig.card).padding(12.dp),
                verticalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                Text(sx("screens.versionName"), color = Zig.muted, fontSize = 12.sp)
                Text(BuildConfig.VERSION_NAME, color = Zig.text, fontSize = 15.sp, modifier = Modifier.testTag("app-version-name"))
                Text(sx("screens.versionCode"), color = Zig.muted, fontSize = 12.sp)
                Text(BuildConfig.VERSION_CODE.toString(), color = Zig.text, fontSize = 15.sp, modifier = Modifier.testTag("app-version-code"))
            }
        }
    } else if (state.accounts.open) {
        // Over the chat (opened from the header notice) or over the connection screen (opened from its entry): closing shows what is below.
        BackHandler { actions.closeAccounts() }
        AccountsPanel(state, actions)
    } else if (state.gatewaysOpen && state.allowedValues.open) {
        BackHandler { actions.closeAllowedValues() }
        SecurityAllowedPanel(state.allowedValues, state.connection == GatewaySocket.State.OPEN, actions, state.securityBaseline)
    } else if (state.gatewaysOpen && state.manual != null) {
        BackHandler { actions.closeManual() }
        ManualPanel(state.manual, Modifier.fillMaxSize().padding(top = 8.dp), onLang = actions.openManual, onClose = actions.closeManual)
    } else if (state.gatewaysOpen) {
        BackHandler { actions.setGatewaysOpen(false) }
        PairingScreen(state, actions)
    } else if (state.inboxOpen) InboxPanel(state, actions)
    else chat.SaveableStateProvider("chat") { ChatScreen(state, actions, inboxButton, onVersion = openVersion) }
    LaunchedEffect(state.inboxOpen) {
        if (wasOpen && !state.inboxOpen) inboxButton.requestFocus()
        wasOpen = state.inboxOpen
    }
}

@Composable
internal fun PillButton(
    label: String,
    color: Color,
    enabled: Boolean = true,
    modifier: Modifier = Modifier,
    singleLine: Boolean = false,
    description: String? = null,
    trailing: (@Composable RowScope.() -> Unit)? = null,
    onClick: () -> Unit,
) {
    Button(
        onClick = onClick,
        enabled = enabled,
        modifier = modifier,
        shape = RoundedCornerShape(6.dp),
        contentPadding = PaddingValues(horizontal = 12.dp, vertical = 6.dp),
        colors = ButtonDefaults.buttonColors(containerColor = color, contentColor = Color.White, disabledContainerColor = color.copy(alpha = 0.4f)),
    ) {
        if (description.isNullOrBlank()) {
            Text(label, fontSize = 14.sp, fontWeight = FontWeight.SemiBold, maxLines = if (singleLine) 1 else Int.MAX_VALUE, overflow = TextOverflow.Ellipsis)
        } else {
            Column {
                Text(label, fontSize = 14.sp, fontWeight = FontWeight.SemiBold, maxLines = if (singleLine) 1 else Int.MAX_VALUE, overflow = TextOverflow.Ellipsis)
                // A link keeps the white of its text here: the link color is not readable on a filled button.
                OptionMarkdown(description, Color.White.copy(alpha = if (enabled) 0.85f else 0.38f), link = Color.Unspecified)
            }
        }
        trailing?.invoke(this)
    }
}

/** The small outlined label beside a message name, also used for an inbox item's kind and state. */
@Composable
internal fun OutlineTag(text: String, color: Color = Zig.muted, modifier: Modifier = Modifier) {
    Text(text, color = color, fontSize = 11.sp, modifier = modifier.border(1.dp, Zig.neutral, RoundedCornerShape(4.dp)).padding(horizontal = 4.dp))
}

/** A choice that can only be read: the option and its description in the tag outline, never a button. */
@Composable
private fun ChoiceTag(label: String, description: String? = null, modifier: Modifier = Modifier) {
    Column(modifier.border(1.dp, Zig.neutral, RoundedCornerShape(4.dp)).padding(horizontal = 8.dp, vertical = 2.dp)) {
        Text(label, color = Zig.muted, fontSize = 13.sp)
        if (!description.isNullOrBlank()) OptionMarkdown(description, Zig.muted)
    }
}

@Composable
internal fun fieldColors() = OutlinedTextFieldDefaults.colors(
    focusedTextColor = Zig.text,
    unfocusedTextColor = Zig.text,
    focusedContainerColor = Zig.input,
    unfocusedContainerColor = Zig.input,
    focusedBorderColor = Zig.accent,
    unfocusedBorderColor = Zig.neutral,
    cursorColor = Zig.text,
)

/**
 * The connection screen: the enrolled gateways (switch, remove), QR enrollment and enrollment by hand (address and a pasted
 * token). It is the whole screen while no gateway is usable, and opens over the chat from the connection status.
 */
/** Improvement 114: the connection screen opened by a tap on the connection status also shows the versions. */
@Composable
private fun VersionCard(gatewayVersion: String?) {
    Column(
        Modifier.fillMaxWidth().clip(RoundedCornerShape(6.dp)).background(Zig.card).padding(12.dp).testTag("gateways-version"),
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        Text(sx("screens.appVersion"), color = Zig.muted, fontSize = 12.sp)
        Text(
            "${BuildConfig.VERSION_NAME} (${BuildConfig.VERSION_CODE})", color = Zig.text, fontSize = 15.sp,
            modifier = Modifier.testTag("gateways-app-version"),
        )
        Text(sx("screens.gatewayVersion"), color = Zig.muted, fontSize = 12.sp)
        Text(gatewayVersion ?: sx("screens.unknown"), color = Zig.text, fontSize = 15.sp, modifier = Modifier.testTag("gateways-gateway-version"))
    }
}

/** The only thing on the screen while the computer has not answered; Cancel and Back lead to the screen from before the scan. */
@Composable
private fun EnrollWaitScreen(wait: EnrollWait, cancel: () -> Unit) {
    BackHandler(onBack = cancel)
    Column(
        Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(24.dp).testTag("enroll-wait"),
        verticalArrangement = Arrangement.Center,
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Text(sx("screens.pair.approveHint"), color = Zig.text, fontSize = 15.sp, textAlign = TextAlign.Center)
        Spacer(Modifier.height(16.dp))
        Text(wait.code, color = Zig.warn, fontSize = 44.sp, fontWeight = FontWeight.ExtraBold, letterSpacing = 8.sp, modifier = Modifier.testTag("code"))
        wait.msLeft?.let { Text(sx("screens.pair.timeLeft", "minutes" to ((it + 59_999) / 60_000).toString()), color = Zig.muted, fontSize = 13.sp) }
        wait.message?.let {
            Spacer(Modifier.height(8.dp))
            Text(it, color = Zig.text, fontSize = 15.sp, textAlign = TextAlign.Center, modifier = Modifier.testTag("enroll-wait-message"))
        }
        Spacer(Modifier.height(24.dp))
        PillButton(sx("screens.cancel"), Zig.neutral, modifier = Modifier.testTag("enroll-cancel"), onClick = cancel)
    }
}

@Composable
fun PairingScreen(state: UiState, actions: AppActions) {
    var server by rememberSaveable(state.serverUrl) { mutableStateOf(state.serverUrl) }
    var token by rememberSaveable { mutableStateOf("") }
    var removing by rememberSaveable { mutableStateOf<String?>(null) }
    val manualLang = manualLangOf(LocalUiLanguage.current)
    Column(
        Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(24.dp),
        verticalArrangement = Arrangement.Center,
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        // At the top, where the wait was: how an enrollment ended must be visible without scrolling.
        state.pairingMessage?.let {
            Text(it, color = Zig.text, fontSize = 15.sp, textAlign = TextAlign.Center, modifier = Modifier.testTag("pairing-message"))
            Spacer(Modifier.height(16.dp))
        }
        Box(Modifier.size(56.dp).clip(RoundedCornerShape(18.dp)).background(Zig.accent), contentAlignment = Alignment.Center) {
            Text("Z", color = Color.White, fontSize = 24.sp, fontWeight = FontWeight.ExtraBold)
        }
        Spacer(Modifier.height(16.dp))
        Text(if (state.gateways.isEmpty()) sx("screens.pair.title") else sx("screens.pair.gateways"), color = Zig.text, fontSize = 20.sp, fontWeight = FontWeight.Bold)
        Spacer(Modifier.height(16.dp))
        for (entry in state.gateways) {
            val active = entry.gatewayId == state.activeGateway
            Row(
                Modifier.fillMaxWidth().padding(vertical = 4.dp).clip(RoundedCornerShape(6.dp)).background(Zig.card).padding(10.dp)
                    .testTag("gateway-${entry.gatewayId}"),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                AgentAvatar(
                    (if (active) state.agentAvatar else null) ?: state.gatewayAvatars[entry.gatewayId],
                    agentDisplayName(entry.name, LocalUiLanguage.current), Modifier.testTag("gateway-avatar-${entry.gatewayId}"), size = 32,
                )
                Column(Modifier.weight(1f)) {
                    Text(entry.name ?: entry.baseUrl, color = Zig.text, fontSize = 15.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
                    Text(if (active) sx("screens.pair.active", "url" to entry.baseUrl) else entry.baseUrl, color = Zig.muted, fontSize = 12.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
                }
                if (!active) PillButton(sx("screens.pair.select"), Zig.accent, enabled = !state.busy, modifier = Modifier.testTag("select-${entry.gatewayId}")) { actions.selectGateway(entry.gatewayId) }
                if (removing == entry.gatewayId) {
                    PillButton(sx("screens.pair.confirmRemove"), Zig.danger, modifier = Modifier.testTag("confirm-remove-${entry.gatewayId}")) {
                        removing = null
                        actions.removeGateway(entry.gatewayId)
                    }
                } else PillButton(sx("screens.delete"), Zig.neutral, modifier = Modifier.testTag("remove-${entry.gatewayId}")) { removing = entry.gatewayId }
            }
        }
        Spacer(Modifier.height(16.dp))
        PillButton(sx("screens.pair.scan"), Zig.accent, enabled = !state.busy, modifier = Modifier.fillMaxWidth().testTag("scan")) { actions.scanQr() }
        Spacer(Modifier.height(16.dp))
        Text(sx("screens.pair.manualHint"), color = Zig.muted, fontSize = 13.sp)
        Spacer(Modifier.height(8.dp))
        OutlinedTextField(
            value = server,
            onValueChange = { server = it },
            label = { Text(sx("screens.pair.address")) },
            singleLine = true,
            colors = fieldColors(),
            modifier = Modifier.fillMaxWidth().testTag("server"),
        )
        Spacer(Modifier.height(8.dp))
        OutlinedTextField(
            value = token,
            onValueChange = { token = it },
            label = { Text(sx("screens.pair.token")) },
            singleLine = true,
            colors = fieldColors(),
            modifier = Modifier.fillMaxWidth().testTag("token"),
        )
        Spacer(Modifier.height(8.dp))
        PillButton(
            sx("screens.pair.enroll"),
            Zig.neutral,
            enabled = !state.busy && token.isNotBlank() && (server.isNotBlank() || token.trim().startsWith("zigmini://")),
            modifier = Modifier.fillMaxWidth().testTag("enroll"),
        ) { actions.addGateway(server, token) }
        if (state.gatewaysOpen) {
            Spacer(Modifier.height(16.dp))
            VersionCard(state.gatewayVersion)
            voiceStatusViewOf(state.voiceInstall, state.voiceAvailable)?.let {
                Spacer(Modifier.height(16.dp))
                VoiceStatusCard(it)
            }
            Spacer(Modifier.height(16.dp))
            NotificationSettingsControl(state, actions.setNotificationMode, actions.reloadNotifications)
            Spacer(Modifier.height(16.dp))
            PillButton(sx("screens.pair.manual"), Zig.accent, modifier = Modifier.fillMaxWidth().testTag("gateways-manual")) { actions.openManual(manualLang) }
            // An older gateway has no accounts routes (404): the entry is then left out.
            if (state.accounts.supported) {
                Spacer(Modifier.height(16.dp))
                AccountsEntry(state.accounts, actions.openAccounts)
            }
            Spacer(Modifier.height(16.dp))
            SecuritySettingsSection(state, actions)
            Spacer(Modifier.height(16.dp))
            PillButton(sx("screens.pair.allowedValues"), Zig.neutral, modifier = Modifier.fillMaxWidth().testTag("gateways-security-allowed")) { actions.openAllowedValues() }
            Spacer(Modifier.height(16.dp))
            PillButton(sx("screens.close"), Zig.neutral, modifier = Modifier.fillMaxWidth().testTag("close-gateways")) { actions.setGatewaysOpen(false) }
        }
        state.notice?.let {
            Spacer(Modifier.height(16.dp))
            NoticeBar(it, state, actions.dismissNotice)
        }
    }
}

/** The slash menu's highlight and dismissal, shared by the composer's keys and the menu's rows. */
private class SlashMenuState {
    var index by mutableIntStateOf(0)

    /** Escape closed the menu; it stays closed until the draft text changes. */
    var dismissed by mutableStateOf(false)
}

/**
 * The chat. The draft lives here so the slash menu over the chat and the composer share it: a draft that is one
 * `/word` opens the menu (web/app.js slashQuery), and picking an entry replaces the draft without sending anything.
 */
@Composable
fun ChatScreen(
    state: UiState,
    actions: AppActions,
    inboxButton: FocusRequester = remember { FocusRequester() },
    onVersion: () -> Unit = {},
) {
    var draft by rememberSaveable(state.chat.conv, stateSaver = TextFieldValue.Saver) { mutableStateOf(TextFieldValue()) }
    val menu = remember { SlashMenuState() }
    var hostDismissed by remember(state.chat.conv) { mutableStateOf(false) }
    var hostActive by remember(state.chat.conv) { mutableIntStateOf(0) }
    var hostFocus by remember(state.chat.conv) { mutableStateOf(false) }
    var hostFromQuery by remember(state.chat.conv) { mutableStateOf(false) }
    val setDraft = { value: TextFieldValue ->
        if (value.text != draft.text) {
            menu.index = 0
            menu.dismissed = false
            hostDismissed = false
            hostActive = 0
        }
        draft = value
    }
    val query = if (state.references.isEmpty()) slashQuery(draft.text) else null
    val menuOpen = query != null && !menu.dismissed
    val commands = remember(state.commands, query) { if (query == null) emptyList() else filterCommands(state.commands.orEmpty(), query) }
    val active = if (commands.isEmpty()) -1 else menu.index.coerceIn(0, commands.lastIndex)
    val hostSpan = dev.zigmini.core.hostQuery(draft.text, draft.selection.start, draft.composition != null)
        ?.takeIf { draft.selection.collapsed && !menuOpen }
    val currentDraft by rememberUpdatedState(draft)
    val currentConv by rememberUpdatedState(state.chat.conv)
    val hostEntries = state.hostDraft?.listing?.entries.orEmpty().filter { it.selectable }
    val hostPick = { entry: dev.zigmini.core.HostEntry ->
        if (entry.kind == "directory") {
            // The draft names the folder, so the menu follows it; a name the @ span cannot hold is browsed without rewriting the draft.
            val folder = hostSpan?.let { span ->
                val query = dev.zigmini.core.hostFolderQuery(span.query, entry.name)
                val text = dev.zigmini.core.replaceHostQuery(draft.text, span, query)
                val caret = span.start + 1 + query.length
                TextFieldValue(text, TextRange(caret)).takeIf { dev.zigmini.core.hostQuery(text, caret)?.start == span.start }
            }
            if (folder != null) setDraft(folder)
            else actions.browseHostFiles(dev.zigmini.core.hostFolderQuery(state.hostDraft?.query.orEmpty(), entry.name), false)
        } else {
            val before = draft
            val conv = state.chat.conv
            actions.selectHostFile(entry) {
                if (currentConv == conv && currentDraft == before && hostSpan != null) {
                    val text = dev.zigmini.core.removeHostQuery(before.text, hostSpan)
                    setDraft(TextFieldValue(text, TextRange(hostSpan.start)))
                }
            }
        }
    }
    LaunchedEffect(hostSpan?.query, hostDismissed, state.chat.conv) {
        if (hostSpan != null && !hostDismissed) {
            hostFromQuery = true
            actions.openHostFiles(hostSpan.query)
        } else if (hostSpan == null && hostFromQuery) {
            hostFromQuery = false
            actions.closeHostFiles()
        }
    }
    LaunchedEffect(state.hostDraft?.listing) { hostActive = 0 }
    val pick = { command: SlashCommand ->
        val text = commandInsertText(command)
        setDraft(TextFieldValue(text, TextRange(text.length)))
    }
    val onKey = { event: KeyEvent ->
        if (event.nativeKeyEvent.keyCode == 229) {
            true
        } else if (draft.composition != null) {
            event.key == Key.Enter || event.key == Key.NumPadEnter || event.key == Key.Tab
        } else if (state.hostDraft?.open == true) {
            when {
                event.isShiftPressed && event.key == Key.Enter -> false
                event.key == Key.Escape -> {
                    if (event.type == KeyEventType.KeyDown) { hostDismissed = true; actions.closeHostFiles() }
                    true
                }
                event.key == Key.DirectionDown || event.key == Key.DirectionUp -> {
                    if (event.type == KeyEventType.KeyDown && hostEntries.isNotEmpty())
                        hostActive = (hostActive + (if (event.key == Key.DirectionDown) 1 else -1) + hostEntries.size) % hostEntries.size
                    true
                }
                event.key == Key.Enter || event.key == Key.NumPadEnter || event.key == Key.Tab -> {
                    if (event.type == KeyEventType.KeyDown && state.hostDraft?.busy == false)
                        hostEntries.getOrNull(hostActive)?.let { hostPick(it) }
                    true
                }
                else -> false
            }
        } else if (!menuOpen) {
            false
        } else when (event.key) {
            Key.Escape -> {
                if (event.type == KeyEventType.KeyDown) menu.dismissed = true
                true
            }
            Key.DirectionDown, Key.DirectionUp -> {
                if (event.type == KeyEventType.KeyDown && active >= 0) {
                    menu.index = (active + (if (event.key == Key.DirectionDown) 1 else -1) + commands.size) % commands.size
                }
                true
            }
            Key.Enter, Key.NumPadEnter, Key.Tab -> {
                // With nothing to pick the key goes to the field as usual (a newline closes the menu).
                if (active < 0) {
                    false
                } else {
                    if (event.type == KeyEventType.KeyDown) pick(commands[active])
                    true
                }
            }
            else -> false
        }
    }
    LaunchedEffect(menuOpen, state.commands == null) {
        if (menuOpen && state.commands == null) actions.loadCommands()
    }
    // Improvement 696: Ultra send and Swarm send. A gateway that reads a mode is asked for the conversation's skills as soon
    // as the draft holds words; a list that could not be read is asked for again with the next draft.
    val wantsModes = state.sendModes && takesMode(draft.text)
    LaunchedEffect(wantsModes, state.commands == null) {
        if (wantsModes && state.commands == null) actions.loadCommands()
    }
    // A mode is offered by the contract's rule (core offeredModes) and only while the send button itself would send. The
    // open memo covers the message area, so nothing stands over it.
    val modes = if (state.memoOpen || !sendReady(state)) emptyList() else offeredModes(
        draft.text, state.commands, menuOpen || state.hostDraft?.open == true, state.chat.conv in state.sessionChanges, state.sendModes,
    )
    // The pills stand over the message area only. Where it is too short for them (the keyboard under a full composer) they
    // are left out, so they never reach the header above or the composer below.
    var chatHeight by remember { mutableIntStateOf(0) }
    val density = LocalDensity.current
    val modesFit by remember(modes.size, density) { derivedStateOf { chatHeight >= with(density) { sendModeStackDp(modes.size).dp.roundToPx() } } }
    val shownModes = if (modesFit) modes else emptyList()
    val currentModes by rememberUpdatedState(shownModes)
    // The send button's own send. A mode goes beside the same draft (input.text `mode`) on the same ways out. A send that
    // is not taken (offline, a failed upload) keeps the draft.
    val send: (SendMode?) -> Unit = { mode ->
        val sending = draft
        val conv = state.chat.conv
        val sent: () -> Unit = { if (currentConv == conv && currentDraft == sending) setDraft(TextFieldValue()) }
        if (mode != null) actions.sendMode(sending.text, mode, sent)
        else if (sendsText(state)) {
            if (sending.composition == null && actions.send(sending.text)) setDraft(TextFieldValue())
        } else actions.sendWithImages(sending.text, sent)
    }
    // A tap on a pill that is on its way out, or after another tap already sent the draft, sends nothing.
    val sendMode: (SendMode) -> Unit = { mode ->
        if (mode in currentModes && takesMode(draft.text) && draft.composition == null) send(mode)
    }
    // The message list keeps its scroll position while the work status screen stands in for it.
    val messages = rememberSaveableStateHolder()
    // Android 13 and newer: the glass of the send mode pills shows the messages behind it (ui/SendModeGlass.kt).
    val backdrop = rememberSendModeBackdrop()
    state.newSessionRequest?.let { NewSessionDialog(it, actions.confirmNewSession, actions.closeNewSession) }
    Column(Modifier.fillMaxSize()) {
        ChatHeader(state, actions, inboxButton, onVersion)
        if (state.statusOpen) {
            BackHandler { actions.setStatusOpen(false) }
            StatusGatewayList(state, actions.selectGateway)
            androidx.compose.runtime.key(state.activeGateway) {
                WorkStatusPanel(
                    state.workStatus, Modifier.weight(1f), onDismiss = actions.dismissWorkSlot,
                    userMessageSignal = state.userMessageSignal, userName = state.nickname,
                )
            }
            return@Column
        }
        Box(Modifier.weight(1f).fillMaxWidth().onSizeChanged { chatHeight = it.height }) {
            messages.SaveableStateProvider("messages") {
                Box(Modifier.fillMaxSize().sendModeBackdrop(backdrop, Zig.bg)) {
                    MessageList(state.chat.items, state.outbox.entries.filter { it.conv == state.chat.conv }, state.hasOlder, state.serverUrl, actions, state.focusAction, state.inbox, state.security, online = state.connection == GatewaySocket.State.OPEN, referencesEnabled = !state.sendingImages, sentDocuments = state.sentDocuments, hostSupported = state.hostSupported, navLiftDp = sendModeStackDp(shownModes.size))
                }
            }
            if (state.memoOpen) {
                BackHandler { actions.setMemoOpen(false) }
                MemoPanel(state, actions, Modifier.matchParentSize())
            }
            if (menuOpen) {
                SlashMenu(state, commands, active, onHighlight = { menu.index = it }, onPick = pick, retry = actions.loadCommands, modifier = Modifier.align(Alignment.BottomCenter))
            }
            SendModePills(shownModes, sendMode, Modifier.align(Alignment.BottomEnd), backdrop)
        }
        if (state.reenroll) ReenrollBar({ actions.setGatewaysOpen(true) }, Modifier.padding(horizontal = 16.dp, vertical = 4.dp))
        state.versionNotice?.let {
            VersionNoticeBar(it, actions.dismissVersionNotice, state.updateBusy, actions.updateGateway, Modifier.padding(horizontal = 16.dp, vertical = 4.dp),
                waiting = state.confirmationBadge, openInbox = { actions.setInboxOpen(true) })
        }
        state.updateLine?.let { Text(it, color = Zig.text, fontSize = 13.sp, modifier = Modifier.padding(horizontal = 16.dp, vertical = 4.dp).fillMaxWidth().testTag("update-line")) }
        sessionForceLine(state.forceStatus, LocalUiLanguage.current)?.let {
            Text(it, color = Zig.text, fontSize = 13.sp, modifier = Modifier.padding(horizontal = 16.dp, vertical = 4.dp).fillMaxWidth().testTag("force-session-status"))
        }
        state.notice?.let { NoticeBar(it, state, actions.dismissNotice, Modifier.padding(horizontal = 16.dp, vertical = 4.dp)) }
        val bottom = chatBottomRowsOf(state.memoOpen, state.appUpdate != null)
        if (bottom.appUpdate) state.appUpdate?.let { AppUpdateBar(it.versionName, state.appDownloadBusy, actions.downloadApp, Modifier.padding(horizontal = 16.dp, vertical = 4.dp)) }
        if (bottom.composer) Column(Modifier.onFocusChanged {
            if (hostFocus && !it.hasFocus && state.hostDraft?.open == true) {
                hostDismissed = true
                actions.closeHostFiles()
            }
            hostFocus = it.hasFocus
        }.focusGroup()) {
            if (state.hostDraft?.open == true) HostFileSheet(state, actions, hostEntries.getOrNull(hostActive)?.entryToken, hostPick,
                close = { hostDismissed = true; actions.closeHostFiles() }, modifier = Modifier.onPreviewKeyEvent(onKey).floatAbove())
            Composer(state, actions, draft, setDraft, onKey) { send(null) }
        }
    }
}

/**
 * omo's commands and skills matching the draft, over the chat right above the composer (the web's slash menu). A tap,
 * Enter or Tab puts the entry in the draft with a trailing space for its arguments; nothing is sent until 전송.
 */
@Composable
private fun SlashMenu(
    state: UiState,
    items: List<SlashCommand>,
    active: Int,
    onHighlight: (Int) -> Unit,
    onPick: (SlashCommand) -> Unit,
    retry: () -> Unit,
    modifier: Modifier,
) {
    val list = rememberLazyListState()
    // The highlighted row stays in view as the keys move it (the web's scrollIntoView nearest).
    LaunchedEffect(active, items) {
        if (active < 0) return@LaunchedEffect
        val info = list.layoutInfo
        val row = info.visibleItemsInfo.firstOrNull { it.index == active }
        val shown = row != null && row.offset >= info.viewportStartOffset && row.offset + row.size <= info.viewportEndOffset
        if (!shown) list.scrollToItem(active)
    }
    Column(
        modifier.zigMenuSurface().testTag("slash-menu"),
    ) {
        LazyColumn(Modifier.weight(1f, fill = false), state = list) {
            itemsIndexed(items) { i, command ->
                SlashRow(command, i == active) {
                    onHighlight(i)
                    onPick(command)
                }
            }
        }
        val failed = state.commandsError
        val note = when {
            failed != null -> sx("screens.slash.failed", "error" to failed)
            state.commands == null -> sx("screens.slash.loading")
            items.isEmpty() -> sx("screens.slash.empty")
            else -> return@Column
        }
        Row(Modifier.padding(horizontal = 10.dp, vertical = 7.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Text(note, color = Zig.muted, fontSize = 12.sp, lineHeight = 17.sp, modifier = Modifier.weight(1f).semantics { liveRegion = LiveRegionMode.Polite }.testTag("slash-note"))
            if (failed != null) PillButton(sx("screens.retry"), Zig.neutral, modifier = Modifier.testTag("slash-retry"), onClick = retry)
        }
    }
}

@Composable
private fun SlashRow(command: SlashCommand, active: Boolean, pick: () -> Unit) {
    MenuRow(active, "slash-item", pick = pick) {
        MenuRowLabels("/${command.name}", command.description, codeLabel("source", command.source, LocalUiLanguage.current) ?: command.source)
    }
}

/** The surface every list menu over the composer shares. */
internal fun Modifier.zigMenuSurface(): Modifier =
    fillMaxWidth().padding(horizontal = 12.dp).heightIn(max = 280.dp).clip(RoundedCornerShape(8.dp)).background(Zig.card)
        .border(1.dp, Zig.neutral, RoundedCornerShape(8.dp)).padding(4.dp)

/** Draws above its place in a column without taking height, so a menu covers the chat instead of shrinking it. */
internal fun Modifier.floatAbove(): Modifier = layout { measurable, constraints ->
    val placeable = measurable.measure(constraints)
    layout(placeable.width, 0) { placeable.place(0, -placeable.height) }
}

/**
 * Draws [liftDp] higher, on the way to [restDp], without changing its place in the layout. Where the room its parent gives it is too
 * short for [restDp] (the keyboard is up), it is left out until it comes back down: it never lies under what it made room for.
 */
private fun Modifier.liftedBy(restDp: Int, liftDp: () -> Float): Modifier = layout { measurable, constraints ->
    val placeable = measurable.measure(constraints)
    val room = (constraints.maxHeight - placeable.height).coerceAtLeast(0)
    layout(placeable.width, placeable.height) {
        if (restDp == 0 || restDp.dp.roundToPx() <= room) placeable.place(0, -liftDp().dp.roundToPx().coerceAtMost(room))
    }
}

@Composable
internal fun MenuRow(active: Boolean, tag: String, enabled: Boolean = true, role: Role? = null, touchTarget: Boolean = false, pick: () -> Unit, content: @Composable RowScope.() -> Unit) {
    Row(
        Modifier.fillMaxWidth().heightIn(min = menuRowMinHeightDp(touchTarget).dp).clip(RoundedCornerShape(6.dp)).background(if (active) Zig.highlight else Color.Transparent)
            .clickable(enabled = enabled, role = role, onClick = pick).padding(horizontal = 10.dp, vertical = 7.dp).semantics { selected = active }.testTag(tag),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(10.dp),
        content = content,
    )
}

@Composable
internal fun RowScope.MenuRowLabels(name: String, detail: String, tag: String?) {
    Text(
        name,
        color = Zig.text,
        fontFamily = FontFamily.Monospace,
        fontSize = 13.sp,
        maxLines = 1,
        overflow = TextOverflow.Ellipsis,
        modifier = Modifier.widthIn(max = 200.dp),
    )
    Text(detail, color = Zig.muted, fontSize = 12.sp, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
    tag?.let { OutlineTag(it) }
}

@Composable
private fun ChatHeader(state: UiState, actions: AppActions, inboxButton: FocusRequester, onVersion: () -> Unit) {
    val connected = state.connection == GatewaySocket.State.OPEN && state.chat.omo == "ready"
    val status = when {
        state.connection != GatewaySocket.State.OPEN -> sx("screens.status.reconnecting")
        state.chat.omo != "ready" -> sx("screens.status.engineDown")
        else -> when (state.activity?.state) {
            ActivityState.Busy, ActivityState.Idle -> sx("screens.status.engineUp")
            // The gateway has not said what this conversation is doing: no snapshot yet, a recovery in progress, or an older gateway.
            ActivityState.Unknown, null -> sx("screens.status.checking")
        }
    }
    val manageLabel = sx("screens.status.manage")
    val versionLabel = sx("screens.status.version")
    val models = state.models?.takeIf { it.options.isNotEmpty() }
    HeaderLayout(
        Modifier.fillMaxWidth().background(Zig.bg).padding(horizontal = 12.dp, vertical = 8.dp),
        lead = {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                // Zig works whenever the gateway says this conversation is busy: its own turn or a delegated worker. The 중단 button
                // in the composer still follows the chat's own running turn only.
                BouncingAvatar(
                    live = state.connection == GatewaySocket.State.OPEN,
                    busy = state.activity?.state == ActivityState.Busy,
                    statusOpen = state.statusOpen,
                ) { actions.setStatusOpen(!state.statusOpen) }
                Text(
                    status,
                    color = Color.White,
                    fontSize = 11.sp,
                    fontWeight = FontWeight.SemiBold,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.clip(RoundedCornerShape(10.dp)).background(if (connected) Zig.ok else Zig.danger)
                        .pointerInput(onVersion) { detectTapGestures(onTap = { actions.setGatewaysOpen(true) }, onLongPress = { onVersion() }) }
                        .semantics {
                            onClick(label = manageLabel) { actions.setGatewaysOpen(true); true }
                            onLongClick(label = versionLabel) { onVersion(); true }
                        }
                        .testTag("connection-status").padding(horizontal = 8.dp, vertical = 2.dp),
                )
            }
        },
        inbox = { InboxButton(state.confirmationBadge, inboxButton) { actions.setInboxOpen(true) } },
        model = models?.let { info ->
            @Composable { ModelPicker(info, state.switchingModel, actions.setModel, actions.openNewSession) }
        },
        voice = if (state.voiceAvailable) { { VoiceToggle(state.ttsEnabled) { actions.setTts(!state.ttsEnabled) } } } else null,
    )
    Box(Modifier.fillMaxWidth().height(1.dp).background(Zig.deep))
}

/**
 * Always one row: the status on the left, 확인함, the model and the voice toggle on the right. 확인함 and the voice toggle are
 * icons. Reserve their widths and the model's minimum before measuring the leading status; both text labels can use
 * ellipsis, but no control can disappear. The voice toggle is left out (null) while the gateway's voice setting is off.
 */
@Composable
private fun HeaderLayout(
    modifier: Modifier,
    lead: @Composable () -> Unit,
    inbox: @Composable () -> Unit,
    model: (@Composable () -> Unit)?,
    voice: (@Composable () -> Unit)?,
) {
    Layout(
        content = {
            Box { lead() }
            Box { inbox() }
            Box { voice?.invoke() }
            if (model != null) Box { model() }
        },
        modifier = modifier,
    ) { measurables, constraints ->
        val gap = 8.dp.roundToPx()
        val loose = constraints.copy(minWidth = 0, minHeight = 0)
        val inboxP = measurables[1].measure(loose)
        val voiceP = measurables[2].measure(loose).takeIf { voice != null }
        val width = constraints.maxWidth
        val leadMax = headerLeadMaxWidth(width, inboxP.width, voiceP?.width, model != null, gap, ButtonDefaults.MinWidth.roundToPx())
        val leadP = measurables[0].measure(loose.copy(maxWidth = leadMax))
        val left = width - leadP.width - inboxP.width - (voiceP?.let { it.width + gap } ?: 0) - 2 * gap
        val modelP = measurables.getOrNull(3)?.measure(loose.copy(maxWidth = left.coerceAtLeast(0)))
        val right = listOfNotNull(inboxP, modelP, voiceP)
        val height = maxOf(leadP.height, right.maxOf { it.height })
        layout(width, height) {
            leadP.placeRelative(0, (height - leadP.height) / 2)
            var x = width
            for (p in right.asReversed()) {
                x -= p.width
                p.placeRelative(x, (height - p.height) / 2)
                x -= gap
            }
        }
    }
}

/** Reserve actual controls/gaps and the Material model button's minimum before the status can consume the row. */
internal fun headerLeadMaxWidth(width: Int, inbox: Int, voice: Int?, model: Boolean, gap: Int, modelMin: Int): Int =
    (width - inbox - (voice?.let { it + gap } ?: 0) - gap - (if (model) modelMin + gap else 0)).coerceAtLeast(0)

/** A 40dp header control: an icon on the toggle's colour, with an optional count beside it. */
@Composable
private fun HeaderIconButton(
    icon: ImageVector,
    color: Color,
    description: String,
    modifier: Modifier = Modifier,
    trailing: (@Composable RowScope.() -> Unit)? = null,
    onClick: () -> Unit,
) {
    Row(
        modifier.heightIn(min = 40.dp).widthIn(min = 40.dp).clip(RoundedCornerShape(6.dp)).background(color)
            .clickable(role = Role.Button, onClick = onClick).semantics { contentDescription = description }.padding(horizontal = 10.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.Center,
    ) {
        Icon(icon, contentDescription = null, tint = Color.White, modifier = Modifier.size(20.dp))
        trailing?.invoke(this)
    }
}

/** 음성 답변: a speaker while answers are read aloud, a muted speaker while they are not. Tapping switches it. */
@Composable
private fun VoiceToggle(enabled: Boolean, toggle: () -> Unit) {
    HeaderIconButton(
        if (enabled) VolumeOn else VolumeOff,
        if (enabled) Zig.ok else Zig.input,
        if (enabled) sx("screens.voice.on") else sx("screens.voice.off"),
        modifier = Modifier.testTag("tts"),
        onClick = toggle,
    )
}

/** 확인함 with the server's pending + needs_review count; it never opens by itself. */
@Composable
private fun InboxButton(count: Int, focus: FocusRequester, open: () -> Unit) {
    val description = if (count > 0) sx("screens.inbox.withCount", "count" to count.toString()) else sx("screens.inbox")
    HeaderIconButton(
        InboxTray,
        Zig.input,
        description,
        modifier = Modifier.focusRequester(focus).testTag("inbox-open"),
        trailing = if (count > 0) ({ CountBadge(count) }) else null,
        onClick = open,
    )
}

// Material Symbols paths (Apache License 2.0): volume_up, volume_off and inbox.
internal fun filledIcon(name: String, path: String): ImageVector =
    ImageVector.Builder(name = name, defaultWidth = 24.dp, defaultHeight = 24.dp, viewportWidth = 24f, viewportHeight = 24f)
        .addPath(addPathNodes(path), fill = SolidColor(Color.White)).build()

private val VolumeOn = filledIcon(
    "volume-on",
    "M3,9v6h4l5,5V4L7,9H3zM16.5,12c0,-1.77 -1.02,-3.29 -2.5,-4.03v8.05c1.48,-0.73 2.5,-2.25 2.5,-4.02zM14,3.23v2.06c2.89,0.86 5,3.54 5,6.71s-2.11,5.85 -5,6.71v2.06c4.01,-0.91 7,-4.49 7,-8.77s-2.99,-7.86 -7,-8.77z",
)
private val VolumeOff = filledIcon(
    "volume-off",
    "M16.5,12c0,-1.77 -1.02,-3.29 -2.5,-4.03v2.21l2.45,2.45c0.03,-0.2 0.05,-0.41 0.05,-0.63zM19,12c0,0.94 -0.2,1.82 -0.54,2.64l1.51,1.51C20.63,14.91 21,13.5 21,12c0,-4.28 -2.99,-7.86 -7,-8.77v2.06c2.89,0.86 5,3.54 5,6.71zM4.27,3L3,4.27 7.73,9H3v6h4l5,5v-6.73l4.25,4.25c-0.67,0.52 -1.42,0.93 -2.25,1.18v2.06c1.38,-0.31 2.63,-0.95 3.69,-1.81L19.73,21 21,19.73l-9,-9L4.27,3zM12,4L9.91,6.09 12,8.18V4z",
)
private val InboxTray = filledIcon(
    "inbox",
    "M19,3H4.99c-1.11,0 -1.98,0.89 -1.98,2L3,19c0,1.1 0.88,2 1.99,2H19c1.1,0 2,-0.9 2,-2V5c0,-1.11 -0.9,-2 -2,-2zM19,15h-4c0,1.66 -1.35,3 -3,3s-3,-1.34 -3,-3H4.99V5H19v10z",
)

@Composable
private fun CountBadge(count: Int) {
    Spacer(Modifier.width(6.dp))
    Box(
        Modifier.heightIn(min = 20.dp).widthIn(min = 20.dp).clip(CircleShape).background(Zig.danger).padding(horizontal = 6.dp),
        contentAlignment = Alignment.Center,
    ) {
        Text(if (count > 99) "99+" else count.toString(), color = Color.White, fontSize = 12.sp, fontWeight = FontWeight.Bold, modifier = Modifier.testTag("inbox-badge"))
    }
}

internal val PROVIDER_LABELS = mapOf("anthropic-subscription" to "Claude", "chatgpt-subscription" to "GPT")

/**
 * The omo model in use; tapping lists what omo offers, grouped by provider, and switches on pick. The menu ends with
 * "새 세션" for every conversation (plan force-rotate-6f7ef2d9, command 2); [newSession] opens its dialog.
 */
@Composable
private fun ModelPicker(info: ModelInfo, switching: Boolean, pick: (ModelChoice) -> Unit, newSession: () -> Unit) {
    var open by remember { mutableStateOf(false) }
    Box {
        PillButton(
            when {
                switching -> sx("screens.model.switching")
                // Held until the next message compacts the context; the current model still answers.
                info.pending != null -> sx("screens.model.pending", "current" to (info.current?.name ?: sx("screens.model")), "pending" to info.pending?.name.orEmpty())
                else -> info.current?.name ?: sx("screens.model")
            },
            Zig.input,
            enabled = !switching,
            modifier = Modifier.widthIn(max = 200.dp).testTag("model-picker"),
            singleLine = true,
        ) { open = true }
        DropdownMenu(expanded = open, onDismissRequest = { open = false }) {
            for ((provider, models) in info.options.groupBy { it.provider }) {
                Text(PROVIDER_LABELS[provider] ?: provider, color = Zig.muted, fontSize = 12.sp, fontWeight = FontWeight.Bold, modifier = Modifier.padding(horizontal = 16.dp, vertical = 6.dp))
                for (m in models) {
                    val selected = info.current?.let { it.provider == m.provider && it.id == m.id } == true
                    DropdownMenuItem(
                        text = { Text(if (selected) "✓ ${m.name}" else m.name, fontWeight = if (selected) FontWeight.Bold else FontWeight.Normal) },
                        onClick = {
                            open = false
                            if (!selected) pick(m)
                        },
                        modifier = Modifier.testTag("model-option"),
                    )
                }
            }
            Box(Modifier.fillMaxWidth().height(1.dp).background(Zig.neutral))
            DropdownMenuItem(
                text = { Text(newSessionLabel(LocalUiLanguage.current)) },
                onClick = {
                    open = false
                    newSession()
                },
                modifier = Modifier.testTag("new-session"),
            )
        }
    }
}

private const val AVATAR_COLUMN_DP = 36f
private const val FACE_DP = 30f
internal const val SWAY_DP = (AVATAR_COLUMN_DP - FACE_DP) / 2
private const val HOP_DP = 8f
/** One full sway (edge to edge and back) while the gateway is connected and Zig is idle. */
internal const val IDLE_CYCLE_MS = 2000
/** Half the idle cycle: twice as fast while Zig is working on a turn. */
internal const val BUSY_CYCLE_MS = IDLE_CYCLE_MS / 2

/**
 * RunCat-style liveness: stays inside the message-avatar column below it (same 12dp row padding, [AVATAR_COLUMN_DP] wide),
 * swaying edge to edge (±[SWAY_DP]) with a small hop on each half swing while [live] (gateway connected): one sway per
 * [IDLE_CYCLE_MS], one per [BUSY_CYCLE_MS] while [busy] (Zig is working on a turn).
 *
 * The phase advances per frame at the speed in effect, so a busy change applies at once and keeps the mascot where it
 * is. An InfiniteTransition cannot do this: it re-reads its animation spec only when the initial/target values change,
 * so a spec built from [busy] stays at whatever speed the first frame had.
 */
@Composable
private fun BouncingAvatar(live: Boolean, busy: Boolean, statusOpen: Boolean = false, onToggleStatus: () -> Unit = {}) {
    var phase by remember { mutableFloatStateOf(0f) }
    val cycleMs by rememberUpdatedState(if (busy) BUSY_CYCLE_MS else IDLE_CYCLE_MS)
    LaunchedEffect(live) {
        if (!live) {
            phase = 0f
            return@LaunchedEffect
        }
        val durationScale = coroutineContext[MotionDurationScale]
        var last = withInfiniteAnimationFrameNanos { it }
        while (true) {
            withInfiniteAnimationFrameNanos { now ->
                val scale = durationScale?.scaleFactor ?: 1f
                phase = if (scale == 0f) 0f else (phase + (now - last) / 1_000_000f / cycleMs / scale) % 1f
                last = now
            }
        }
    }
    val profile = LocalProfile.current
    Box(Modifier.width(AVATAR_COLUMN_DP.dp)) {
        val face = Modifier
                .offset {
                    IntOffset(
                        (SWAY_DP + SWAY_DP * sin(2 * PI * phase).toFloat()).dp.roundToPx(),
                        (-HOP_DP * abs(sin(4 * PI * phase)).toFloat()).dp.roundToPx(),
                    )
                }
                .testTag("head-avatar")
        AgentAvatar(profile.agentAvatar, profile.agentName, face, size = FACE_DP.toInt())
        // A tap switches between the chat and the work status screen like a tab. A sibling over the column, so the moving
        // face keeps its own semantics and the motion is unchanged.
        val toggleLabel = if (statusOpen) sx("screens.toChat") else sx("screens.toStatus")
        Box(
            Modifier.matchParentSize()
                .clickable(role = Role.Button, onClick = onToggleStatus)
                .semantics {
                    contentDescription = toggleLabel
                    selected = statusOpen
                }
                .testTag("status-toggle"),
        )
    }
}

/**
 * [focusKey]: a card the inbox's 원문 보기 asked for; the list scrolls to it once it is loaded. [inbox] holds the decisions
 * the cards show and answer, and [online] whether an answer can go out at all.
 */
@Composable
private fun MessageList(
    items: List<ChatItem>,
    outbox: List<OutboxEntry>,
    hasOlder: Boolean,
    serverUrl: String,
    actions: AppActions,
    focusKey: String?,
    inbox: InboxState,
    security: dev.zigmini.core.SecurityHolds,
    online: Boolean,
    referencesEnabled: Boolean,
    sentDocuments: Map<String, dev.zigmini.core.SentDocumentState>,
    hostSupported: Boolean,
    navLiftDp: Int,
) {
    val list = rememberLazyListState()
    val scope = rememberCoroutineScope()
    val count = items.size + outbox.size
    val last = items.lastOrNull()
    val lastLength = (last as? ChatItem.Bot)?.text?.length ?: 0
    // Saved with the chat, so coming back from the inbox keeps the position unless something new arrived meanwhile.
    var shownSize by rememberSaveable { mutableIntStateOf(-1) }
    var shownLength by rememberSaveable { mutableIntStateOf(-1) }
    val focusing by rememberUpdatedState(focusKey != null)
    LaunchedEffect(count, lastLength) {
        if (items.isEmpty() || focusing || (count == shownSize && lastLength == shownLength)) return@LaunchedEffect
        val visible = list.layoutInfo.visibleItemsInfo.lastOrNull()?.index ?: -1
        if (shownSize < 0 || visible >= count - 3 || visible < 0) list.toBottom(count)
        shownSize = count
        shownLength = lastLength
    }
    LaunchedEffect(focusKey, items.size) {
        val index = focusKey?.let { key -> items.indexOfFirst { it.key == key } } ?: -1
        if (index < 0) return@LaunchedEffect
        list.scrollToItem(index)
        actions.focusHandled()
    }
    val shown = shownSize >= 0
    val nearTop by remember { derivedStateOf { list.firstVisibleItemIndex <= 2 } }
    LaunchedEffect(nearTop, hasOlder, items.size, shown) {
        if (nearTop && hasOlder && shown) actions.loadOlder()
    }
    val canUp by remember { derivedStateOf { list.canScrollBackward } }
    val canDown by remember { derivedStateOf { list.canScrollForward } }
    Box(Modifier.fillMaxSize()) {
    val readKey = items.lastOrNull { it is ChatItem.User }?.key
    val profile = LocalProfile.current
    val agent: @Composable () -> Unit = { AgentAvatar(profile.agentAvatar, profile.agentName, Modifier.testTag("bot-avatar")) }
    val user: @Composable () -> Unit = { LetterAvatar(profile.userName, Zig.ok) }
    LazyColumn(Modifier.fillMaxSize().testTag("messages"), state = list, contentPadding = PaddingValues(vertical = 8.dp)) {
        items(items, key = { it.key }) { item ->
            when (item) {
                is ChatItem.User -> MessageRow(profile.userName, user, clock(item.ts), if (item.voice) sx("screens.tag.voice") else null, reference = item.reference(), referencesEnabled = referencesEnabled, onReference = actions.addReference, messageKey = item.key, read = item.key == readKey, mode = item.mode) {
                    item.references.forEach { ReferenceTag(it, Modifier.testTag("sent-reference-${it.seq}")) }
                    if (item.images.isNotEmpty()) UserImages(item.images, serverUrl)
                    item.documents.forEach { document ->
                        SentHostDocument(document, sentDocuments[document.grantId], hostSupported, actions.downloadHostDocument, actions.loadSentDocument, actions.revokeHostDocument)
                    }
                    if ((item.images.isEmpty() && item.documents.isEmpty()) || item.text.isNotBlank()) CopyOnSelect { LinkedText(remember(item.text) { typedLite(item.text) }, color = Zig.text, fontSize = 15.sp, lineHeight = 22.sp) }
                }
                is ChatItem.Bot -> if (item.precomment) MessageRow(profile.agentName, agent, clock(item.ts), sx("screens.tag.note"), nameColor = Zig.botName, messageKey = item.key) {
                    LinkedText(remember(item.text) { typedLite(item.text) }, color = Zig.muted, fontSize = 13.sp, lineHeight = 19.sp, modifier = Modifier.testTag("precomment-${item.key}"))
                } else MessageRow(profile.agentName, agent, clock(item.ts), null, nameColor = Zig.botName, reference = item.reference(), referencesEnabled = referencesEnabled, onReference = actions.addReference, messageKey = item.key) {
                    CopyOnSelect {
                        AnswerDiagramText(item.text, serverUrl, item.streaming)
                    }
                    if (!item.streaming) item.stats?.let { AnswerStats(item.key, it) }
                }
                is ChatItem.System -> Text(
                    item.text,
                    color = if (item.error) Zig.errorText else Zig.muted,
                    fontSize = 13.sp,
                    modifier = Modifier.padding(start = 64.dp, end = 16.dp, top = 2.dp, bottom = 2.dp),
                )
                is ChatItem.Held -> {
                    val held = security.items[item.key]
                    if (held != null) SecurityHoldCard(held, security.rememberSupported, online, actions)
                    else HeldCard(item, online, actions)
                }
                is ChatItem.Action -> MessageRow(profile.agentName, agent, clock(item.ts), if (item.request.permission) sx("screens.permissionRequest") else sx("screens.question"), nameColor = Zig.botName) {
                    ActionCard(item, inbox, online, actions)
                }
            }
        }
        outboxRows(outbox, serverUrl, actions)
    }
    // Improvement 696: the two buttons move above the send mode pills that stand at this corner (240 ms as in the mockup; at
    // once with the system's animations off).
    val navLift by animateFloatAsState(navLiftDp.toFloat(), tween(240), label = "nav-lift")
    Column(Modifier.align(Alignment.BottomEnd).liftedBy(navLiftDp) { navLift }.padding(end = 12.dp, bottom = 12.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        NavButton("▲", "up", canUp, onClick = {
            scope.launch {
                val first = list.firstVisibleItemIndex
                val partly = list.firstVisibleItemScrollOffset > 0
                val target = items.indices.lastOrNull { items[it] is ChatItem.User && (it < first || (it == first && partly)) }
                list.scrollToItem(target ?: 0)
            }
        })
        NavButton("▼", "down", canDown, onClick = {
            scope.launch {
                val first = list.firstVisibleItemIndex
                val target = items.indices.firstOrNull { items[it] is ChatItem.User && it > first }
                if (target != null) list.scrollToItem(target) else list.toBottom(count)
            }
        }, onDoubleClick = { scope.launch { list.toBottom(count) } })
    }
    }
}

/** Improvement 183: the completed answer's statistics, small and outside the selectable answer text; unknown values are left out. */
@Composable
private fun AnswerStats(key: String, stats: TurnStats) {
    val lang = LocalUiLanguage.current
    val line = turnStatsLine(stats, lang) ?: return
    val spoken = turnStatsDescription(stats, lang) ?: line
    Text(
        line, color = Zig.muted, fontSize = 11.sp, lineHeight = 15.sp,
        modifier = Modifier.padding(top = 4.dp).semantics { contentDescription = spoken }.testTag("answer-stats-$key"),
    )
}

private suspend fun LazyListState.toBottom(count: Int) {
    if (count == 0) return
    scrollToItem(count - 1)
    scrollBy(1_000_000f)
}

@OptIn(ExperimentalFoundationApi::class)
@Composable
private fun NavButton(label: String, tag: String, enabled: Boolean, onClick: () -> Unit, onDoubleClick: (() -> Unit)? = null) {
    Box(
        Modifier.size(40.dp).clip(CircleShape).background(Zig.input.copy(alpha = 0.92f)).border(1.dp, Zig.neutral, CircleShape)
            .combinedClickable(enabled = enabled, onClick = onClick, onDoubleClick = onDoubleClick).testTag("nav-$tag"),
        contentAlignment = Alignment.Center,
    ) { Text(label, color = if (enabled) Zig.text else Zig.muted.copy(alpha = 0.4f), fontSize = 15.sp) }
}

@Composable
internal fun MessageRow(
    name: String, avatar: @Composable () -> Unit, time: String, tag: String?, nameColor: Color = Zig.text,
    reference: MessageReference? = null, referencesEnabled: Boolean = true, onReference: (Long) -> Unit = {},
    messageKey: String = "", read: Boolean = false, mode: SendMode? = null, body: @Composable () -> Unit,
) {
    // Patch 34: the row follows a left drag and springs back when the finger lifts or the gesture is cancelled.
    var dragX by remember { mutableFloatStateOf(0f) }
    var dragging by remember { mutableStateOf(false) }
    val shownX by animateFloatAsState(dragX, if (dragging) snap() else tween(180), label = "reference-swipe")
    val swipe = if (reference == null) Modifier else Modifier.testTag("reference-message-$messageKey")
        .referenceSwipe(reference.seq, referencesEnabled, onReference) { x, active -> dragX = x; dragging = active }
    // The gesture reads positions before this offset, so moving the row does not change the measured drag.
    Row(swipe.fillMaxWidth().offset { IntOffset(shownX.roundToInt(), 0) }.padding(horizontal = 12.dp, vertical = 6.dp)) {
        avatar()
        Spacer(Modifier.width(12.dp))
        Column(Modifier.weight(1f)) {
            // Improvement 33: no reference button; a left swipe adds the reference, and TalkBack reads the header with a "참조" action.
            val header = if (reference == null) Modifier else Modifier.testTag("reference-action-${reference.seq}")
                .semantics(mergeDescendants = true) { customActions = referenceSwipeActions(reference.seq, referencesEnabled, onReference) }
            Row(header, verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                Text(name, color = nameColor, fontWeight = FontWeight.SemiBold, fontSize = 15.sp)
                Text(time, color = Zig.muted, fontSize = 12.sp)
                tag?.let { OutlineTag(it) }
                mode?.let { SendModeTag(it) }
                if (read) Text(sx("screens.read"), color = Zig.muted, fontSize = 11.sp, modifier = Modifier.testTag("read-$messageKey"))
            }
            body()
        }
    }
}

/** Observe only after children: tables, selection and vertical scrolling own consumed gestures. */
private fun Modifier.referenceSwipe(seq: Long, enabled: Boolean, add: (Long) -> Unit, move: (Float, Boolean) -> Unit): Modifier =
    pointerInput(seq, enabled, add) {
        if (!enabled) return@pointerInput
        awaitEachGesture {
            val down = awaitFirstDown(requireUnconsumed = false, pass = PointerEventPass.Final)
            // A photo's tap handler consumes down. Only later consumption (scroll/selection) owns the drag.
            var cancelled = false
            var started = false
            var released = false
            // Bug 64: the sum of the finger's own moves. A list auto-scroll moves the row under the finger; that is not a drag.
            var distance = Offset.Zero
            try { while (!released) {
                val event = awaitPointerEvent(PointerEventPass.Final)
                val change = event.changes.firstOrNull { it.id == down.id } ?: break
                distance += change.positionChangeIgnoreConsumed()
                val elapsed = change.uptimeMillis - down.uptimeMillis
                val longPress = viewConfiguration.longPressTimeoutMillis
                started = referenceSwipeStarted(started, elapsed, longPress, distance.x, viewConfiguration.touchSlop)
                if (referenceSwipeCancels(change.isConsumed, event.changes.size, started, elapsed, longPress, distance.y,
                        viewConfiguration.touchSlop)) cancelled = true
                released = !change.pressed
                if (!released) move(referenceSwipeOffset(distance.x, cancelled, density), true)
                if (released && !cancelled && referenceSwipeAdds(distance.x, density)) add(seq)
            } } finally { move(0f, false) }
        }
    }

private fun MessageReference.roleLabel(agentName: String, me: String) = if (role == "user") me else agentName

@Composable
internal fun ReferenceTag(reference: MessageReference, modifier: Modifier = Modifier, enabled: Boolean = true, remove: (() -> Unit)? = null) {
    val removeLabel = sx("screens.reference.removeLabel", "preview" to reference.preview)
    Row(modifier.fillMaxWidth().padding(vertical = 2.dp).border(1.dp, Zig.neutral, RoundedCornerShape(4.dp))
        .background(Zig.card, RoundedCornerShape(4.dp)).padding(8.dp),
        horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
        Text("${reference.roleLabel(LocalProfile.current.agentName, sx("screens.me"))}: ${reference.preview}", color = Zig.text, fontSize = 13.sp, lineHeight = 19.sp,
            modifier = Modifier.weight(1f), maxLines = 1, overflow = TextOverflow.Ellipsis)
        if (remove != null) PillButton(sx("screens.reference.remove"), Zig.neutral, enabled = enabled,
            modifier = Modifier.testTag("reference-remove-${reference.seq}").semantics {
                contentDescription = removeLabel
            }, onClick = remove)
    }
}

/**
 * A permission/question card in the chat. A card the gateway bound to a durable decision (its id, or an exact current
 * alias) shows and answers that decision in place, through the same body and requests as its inbox item; until the
 * decision is known the card reads as asked and sends nothing. A truly legacy card keeps its one-tap socket controls.
 */
/** Improvement 165: the security check card; the values come from the gateway, never from the engine. */
@Composable
private fun HeldCard(item: ChatItem.Held, online: Boolean, actions: AppActions) {
    Column(Modifier.padding(start = 64.dp, end = 16.dp, top = 4.dp, bottom = 4.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
        Text(if (item.source == "answer") sx("screens.held.titleAnswer") else sx("screens.held.title"), color = Zig.text, fontSize = 14.sp)
        for (v in item.values) Text(sx("screens.held.position", "label" to v.label, "value" to v.value, "line" to v.line.toString(), "column" to v.column.toString()), color = Zig.text, fontSize = 13.sp)
        val resolved = item.resolved
        if (resolved != null) Text(resolved, color = Zig.muted, fontSize = 13.sp)
        else {
            Text(sx("screens.held.ask"), color = Zig.muted, fontSize = 13.sp)
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Text(sx("screens.held.update"), color = Zig.muted, fontSize = 13.sp)
                PillButton(sx("screens.checkState"), Zig.neutral, enabled = online) { actions.reloadSecurity() }
            }
        }
    }
}

@Composable
fun ActionCard(item: ChatItem.Action, inbox: InboxState, online: Boolean, actions: AppActions) {
    val card = item.request
    val resolved = item.resolved
    val answering = inbox.decisionForCard(card)?.let { rememberAnswering(it, inbox, online) }
    val decisionId = card.decisionId ?: inbox.boundDecisionIds[card.actionId] ?: answering?.decision?.id
    // The canonical decision is what the user answers: its title, detail and choices, not the card's possibly older copy.
    val req = answering?.req ?: card
    val open = answering?.decision?.unresolved ?: (decisionId != null || resolved == null)
    Row(
        Modifier.padding(top = 6.dp).fillMaxWidth().clip(RoundedCornerShape(6.dp)).background(Zig.card).border(1.dp, Zig.neutral, RoundedCornerShape(6.dp))
            .testTag("action-${card.actionId}"),
    ) {
        Box(Modifier.width(4.dp).heightIn(min = 40.dp).background(if (open) Zig.warn else Zig.neutral))
        Column(Modifier.padding(12.dp).weight(1f), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            Text(req.title.ifBlank { sx("screens.card.title") }, color = Zig.text, fontWeight = FontWeight.Bold)
            if (req.detail.isNotBlank()) {
                // A permission request's detail is the tool input (a command), shown literally; other details are prose.
                if (!req.permission) Box(Modifier.fillMaxWidth().clip(RoundedCornerShape(4.dp)).background(Zig.deep).padding(8.dp)) { QuestionMarkdown(req.detail) }
                else Text(req.detail, color = Zig.text, fontFamily = FontFamily.Monospace, fontSize = 13.sp, modifier = Modifier.fillMaxWidth().clip(RoundedCornerShape(4.dp)).background(Zig.deep).padding(8.dp))
            }
            val kind = if (req.permission) sx("screens.permission") else if (req.method == "question") sx("screens.question") else req.method
            val deadline = req.deadlineAt?.let { sx("screens.deadline", "time" to clock(it)) } ?: sx("screens.noDeadline")
            Text("$deadline · $kind", color = Zig.muted, fontSize = 12.sp)
            when {
                answering != null -> {
                    val decision = answering.decision
                    CardState(cardState(decision, inbox, LocalUiLanguage.current))
                    // A replaced question is answered on its replacement's own card, never here.
                    if (!decision.unresolved) decision.supersededBy?.let(inbox::decision)?.let { replacement ->
                        TextButton(onClick = { actions.openOriginal(replacement) }, modifier = Modifier.testTag("card-replacement")) {
                            Text(sx("screens.card.newQuestion"), color = Zig.botName, fontSize = 14.sp, fontWeight = FontWeight.SemiBold)
                        }
                    }
                    DecisionBody(answering, actions, inChat = true)
                }
                // The gateway has not confirmed this decision yet (B5): the question reads as asked and nothing can be sent.
                decisionId != null -> {
                    val failed = decisionId in inbox.detailFailures
                    CardState(if (failed) sx("screens.card.loadFailed") else sx("screens.card.checking"), if (failed) Zig.errorText else Zig.muted)
                    if (failed) PillButton(sx("screens.retry"), Zig.neutral, enabled = online, modifier = Modifier.testTag("card-retry")) { actions.retryDecisionDetail(decisionId) }
                    OriginalChoices(req)
                }
                resolved != null -> Text(resolved, color = Zig.muted, fontSize = 13.sp, modifier = Modifier.testTag("resolved"))
                else -> LegacyControls(req, actions.answer, inbox.cardGate(card.actionId))
            }
        }
    }
}

/** The line under a decision-backed card's meta line: what is happening to its decision now. */
@Composable
private fun CardState(text: String, color: Color = Zig.muted) {
    Text(
        text,
        color = color,
        fontSize = 13.sp,
        lineHeight = 19.sp,
        style = DecisionParagraphStyle,
        modifier = Modifier.semantics { liveRegion = LiveRegionMode.Polite }.testTag("card-state"),
    )
}

private fun cardState(decision: DecisionInfo, inbox: InboxState, lang: UiLanguage): String = when {
    inbox.isSubmitting(decision) -> sl(lang, "screens.sending")
    decision.unresolved -> waitReason(decision, lang)
    decision.status == "delivered" -> sl(lang, "screens.card.delivered")
    decision.supersededBy != null -> sl(lang, "screens.card.superseded")
    else -> sl(lang, "screens.card.closed", "reason" to closedReasonText(decision.reason, lang))
}

/**
 * A card the gateway never bound to a decision: the original one-tap controls, sent over the socket (input.action). While
 * that answer is on its way the controls stay visible but inert.
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun LegacyControls(req: ActionRequest, answer: (ActionAnswer) -> Unit, gate: CardGate) {
    val enabled = gate == CardGate.Open
    when (req.method) {
        "question" -> QuestionForm(req, answer, enabled)
        "select" -> FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            for (option in req.options) {
                val color = if (!req.permission) Zig.neutral else when (option) {
                    "Allow once" -> Zig.ok
                    "Deny", "Deny with feedback" -> Zig.danger
                    else -> Zig.neutral
                }
                PillButton(optionLabel(option, LocalUiLanguage.current), color, enabled = enabled) { answer(ActionAnswer.Value(req.actionId, option)) }
            }
            PillButton(sx("screens.cancel"), Zig.neutral, enabled = enabled) { answer(ActionAnswer.Cancel(req.actionId)) }
        }
        "confirm" -> Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            PillButton(sx("screens.yes"), Zig.ok, enabled = enabled) { answer(ActionAnswer.Confirm(req.actionId, true)) }
            PillButton(sx("screens.no"), Zig.danger, enabled = enabled) { answer(ActionAnswer.Confirm(req.actionId, false)) }
        }
        else -> {
            var value by rememberSaveable(req.actionId) { mutableStateOf("") }
            OutlinedTextField(value, { value = it }, enabled = enabled, colors = fieldColors(), minLines = if (req.method == "editor") 4 else 1, maxLines = ANSWER_MAX_LINES, modifier = Modifier.fillMaxWidth())
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                PillButton(sx("screens.send"), Zig.ok, enabled = enabled) { answer(ActionAnswer.Value(req.actionId, value)) }
                PillButton(sx("screens.cancel"), Zig.neutral, enabled = enabled) { answer(ActionAnswer.Cancel(req.actionId)) }
            }
        }
    }
    if (!enabled) Text(sx("screens.sending"), color = Zig.muted, fontSize = 13.sp, modifier = Modifier.semantics { liveRegion = LiveRegionMode.Polite }.testTag("card-gate"))
}

/** What the user has picked or typed on a card and not sent yet; the chat card's questions and the inbox share it. */
private class AnswerDraft {
    var value by mutableStateOf<String?>(null)
    var confirmed by mutableStateOf<Boolean?>(null)
    val picked = mutableStateMapOf<String, List<String>>()
    val texts = mutableStateMapOf<String, String>()
    var comment by mutableStateOf("")

    /** Shows an answer as picked again: the one a lost reply left uncertain, so the retry is the very same request. */
    fun seed(response: DecisionResponse?) {
        when (response) {
            is DecisionResponse.Value -> value = response.value
            is DecisionResponse.Confirmed -> confirmed = response.confirmed
            is DecisionResponse.Answers -> {
                for ((id, a) in response.answers) {
                    if (a.selected.isNotEmpty()) picked[id] = a.selected
                    a.text?.let { texts[id] = it }
                }
                comment = response.comment.orEmpty()
            }
            DecisionResponse.Deferred, is DecisionResponse.ToolGrant, is DecisionResponse.ToolMigration, null -> Unit
        }
    }

    /** The review drops what was picked: a new answer starts from the latest decision, never from a lost one. */
    fun clear() {
        value = null
        confirmed = null
        picked.clear()
        texts.clear()
        comment = ""
    }

    fun answers(req: ActionRequest): Map<String, QuestionAnswer> = req.questions.mapNotNull { q ->
        val selected = picked[q.id].orEmpty()
        val text = texts[q.id]?.trim().orEmpty()
        if (selected.isEmpty() && text.isEmpty()) null else q.id to QuestionAnswer(selected, text.ifEmpty { null })
    }.toMap()

    /** The answer this draft stands for in the card's method; null until something answerable is picked. */
    fun response(req: ActionRequest): DecisionResponse? = when (req.method) {
        "select" -> value?.let { DecisionResponse.Value(it) }
        "confirm" -> confirmed?.let { DecisionResponse.Confirmed(it) }
        "input", "editor" -> DecisionResponse.Value(value.orEmpty())
        "question" -> DecisionResponse.Answers(answers(req), comment.trim().ifEmpty { null })
        else -> null
    }
}

@Composable
private fun QuestionForm(req: ActionRequest, answer: (ActionAnswer) -> Unit, enabled: Boolean) {
    val draft = remember(req.actionId) { AnswerDraft() }
    QuestionFields(req, draft, enabled)
    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        PillButton(sx("screens.send"), Zig.ok, enabled = enabled) {
            val answers = draft.answers(req)
            val comment = draft.comment.trim()
            if (answers.isNotEmpty() || comment.isNotBlank()) answer(ActionAnswer.Questions(req.actionId, answers, comment))
        }
        PillButton(sx("screens.cancel"), Zig.neutral, enabled = enabled) { answer(ActionAnswer.Cancel(req.actionId)) }
    }
}

/** Improvement 506: a typed answer takes several lines (the keyboard's Enter makes a new line) and grows up to this many, then scrolls. */
private const val ANSWER_MAX_LINES = 8

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun QuestionFields(req: ActionRequest, draft: AnswerDraft, enabled: Boolean) {
    for (q in req.questions) {
        QuestionPrompt(q)
        val lock = questionInputLock(q.options.isNotEmpty(), draft.picked[q.id].orEmpty(), draft.texts[q.id])
        FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            for (option in q.options) {
                val chosen = draft.picked[q.id].orEmpty()
                val on = option.label in chosen
                PillButton(option.label, if (on) Zig.accent else Zig.neutral, enabled = enabled && !lock.choices, description = option.description, modifier = Modifier.semantics { selected = on }.testTag("answer-choice")) {
                    draft.picked[q.id] = when {
                        on -> chosen - option.label
                        q.multiSelect -> chosen + option.label
                        else -> listOf(option.label)
                    }
                }
            }
        }
        OutlinedTextField(
            draft.texts[q.id].orEmpty(),
            { draft.texts[q.id] = it },
            enabled = enabled && !lock.text,
            placeholder = { Text(sx("screens.answer.direct")) },
            maxLines = ANSWER_MAX_LINES,
            colors = fieldColors(),
            modifier = Modifier.fillMaxWidth().testTag("question-text"),
        )
        if (lock.choices || lock.text) {
            Text(
                sx(if (lock.text) "screens.answer.lockedByChoice" else "screens.answer.lockedByText"),
                color = Zig.muted, fontSize = 12.sp, lineHeight = 17.sp,
                modifier = Modifier.semantics { liveRegion = LiveRegionMode.Polite }.testTag("question-lock-hint"),
            )
        }
    }
    OutlinedTextField(
        draft.comment,
        { draft.comment = it },
        enabled = enabled,
        placeholder = { Text(sx("screens.answer.comment")) },
        maxLines = ANSWER_MAX_LINES,
        colors = fieldColors(),
        modifier = Modifier.fillMaxWidth().testTag("answer-comment"),
    )
}

private val ArrowLeft: ImageVector = ImageVector.Builder(name = "arrow-left", defaultWidth = 24.dp, defaultHeight = 24.dp, viewportWidth = 24f, viewportHeight = 24f).apply {
    path(stroke = SolidColor(Color.White), strokeLineWidth = 2f, strokeLineCap = StrokeCap.Round, strokeLineJoin = StrokeJoin.Round) {
        moveTo(12f, 19f)
        lineTo(5f, 12f)
        lineTo(12f, 5f)
        moveTo(19f, 12f)
        lineTo(5f, 12f)
    }
}.build()

/** A decision's request label (answer, resume, request_permission, recheck); an unknown mode is shown as it is. */
private fun primaryLabel(mode: String, lang: UiLanguage): String = codeLabel("primary", mode, lang) ?: mode

internal val DATE_TIME = DateTimeFormatter.ofPattern("M/d HH:mm").withZone(ZoneId.systemDefault())
private const val DETAIL_LINES = 6
/** The inherited text style (tracking, line height, paragraph defaults) with word-level Korean line breaking for decision prose. */
private val DecisionParagraphStyle: TextStyle
    @Composable @ReadOnlyComposable get() = LocalTextStyle.current.merge(ZigProse)

/**
 * The inbox: every unresolved decision in one list, newest first, full screen with a back button. Closing it changes
 * nothing on the gateway; the list scrolls on its own and stays usable above the keyboard.
 */
@Composable
private fun InboxPanel(state: UiState, actions: AppActions) {
    val inbox = state.inbox
    val online = state.connection == GatewaySocket.State.OPEN
    val close = { actions.setInboxOpen(false) }
    val back = remember { FocusRequester() }
    BackHandler(onBack = close)
    Column(
        Modifier.fillMaxSize().background(Zig.bg).testTag("inbox").onPreviewKeyEvent {
            if (it.key != Key.Escape) return@onPreviewKeyEvent false
            if (it.type == KeyEventType.KeyUp) close()
            true
        },
    ) {
        Row(
            Modifier.fillMaxWidth().padding(horizontal = 8.dp, vertical = 8.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            val backLabel = sx("screens.inbox.back")
            Box(
                Modifier.size(40.dp).clip(CircleShape).focusRequester(back)
                    .clickable(onClickLabel = sx("screens.inbox.close"), role = Role.Button, onClick = close)
                    .semantics { contentDescription = backLabel }.testTag("inbox-back"),
                contentAlignment = Alignment.Center,
            ) { Icon(ArrowLeft, contentDescription = null, tint = Zig.text, modifier = Modifier.size(22.dp)) }
            Column(Modifier.weight(1f)) {
                Text(sx("screens.inbox"), color = Zig.text, fontSize = 20.sp, fontWeight = FontWeight.Bold, modifier = Modifier.semantics { heading() })
                inbox.counters?.let { Text(sx("screens.inbox.counters", "badge" to state.confirmationBadge.toString(), "submitted" to it.submitted.toString()), color = Zig.muted, fontSize = 12.sp) }
            }
        }
        Box(Modifier.fillMaxWidth().height(1.dp).background(Zig.deep))
        InboxStatus(state, online, actions)
        if (state.security.loading) Text(sx("screens.inbox.securityLoading"), color = Zig.muted, fontSize = 13.sp)
        state.security.error?.let {
            Text(it, color = Zig.errorText, fontSize = 13.sp)
            PillButton(sx("screens.checkState"), Zig.neutral, enabled = online, modifier = Modifier.testTag("security-inbox-retry")) { actions.reloadSecurity() }
        }
        val list = rememberLazyListState()
        val focus = state.inboxFocus
        LaunchedEffect(focus, inbox.sorted, inbox.loaded, online, state.inboxLoading, state.inboxError) {
            if (focus == null) return@LaunchedEffect
            val index = inbox.sorted.indexOfFirst { it.originalActionId == focus || it.id == focus }
            if (index >= 0) list.scrollToItem(index)
            // A question already answered elsewhere is not in the current list: the inbox just stays at its top (bug 166).
            if (inboxFocusDone(index >= 0, online, inbox.loaded, state.inboxLoading, state.inboxError != null)) actions.inboxFocusHandled()
        }
        LazyColumn(
            Modifier.weight(1f).fillMaxWidth().testTag("inbox-list"),
            state = list,
            contentPadding = PaddingValues(12.dp),
            verticalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            val decisions = inbox.sorted.filterNot { it.securityCheck }
            items(state.security.sorted, key = { "security:${it.id}" }) {
                SecurityHoldCard(it, state.security.rememberSupported, online, actions)
            }
            if (decisions.isEmpty() && state.security.sorted.isEmpty() && inbox.loaded) item(key = "empty") { InboxEmpty() }
            items(decisions, key = { it.id }) { DecisionItem(it, inbox, online, actions) }
            if (inbox.nextCursor != null) {
                item(key = "more") {
                    PillButton(
                        if (state.inboxLoading) sx("screens.loadingList") else sx("screens.inbox.more"),
                        Zig.neutral,
                        enabled = online && !state.inboxLoading,
                        modifier = Modifier.fillMaxWidth().testTag("inbox-more"),
                    ) { actions.loadMoreDecisions() }
                }
            }
        }
        state.notice?.let {
            NoticeBar(it, state, actions.dismissNotice, Modifier.padding(horizontal = 16.dp, vertical = 8.dp).semantics { liveRegion = LiveRegionMode.Polite })
        }
    }
    LaunchedEffect(Unit) { back.requestFocus() }
}

@Composable
private fun InboxStatus(state: UiState, online: Boolean, actions: AppActions) {
    val error = state.inboxError
    val connecting = state.connection == GatewaySocket.State.CONNECTING
    val (text, tag) = when (inboxNoticeOf(online, connecting, state.inbox.loaded, state.inboxLoading, error != null)) {
        InboxNotice.Connecting -> sx("screens.inbox.connecting") to "inbox-connecting"
        InboxNotice.Offline -> sx("screens.inbox.offline") to "inbox-offline"
        InboxNotice.Error -> sx("screens.inbox.error", "error" to error.orEmpty()) to "inbox-error"
        InboxNotice.Loading -> sx("screens.loadingList") to "inbox-loading"
        InboxNotice.None -> return
    }
    Row(
        Modifier.padding(start = 12.dp, end = 12.dp, top = 12.dp).fillMaxWidth().clip(RoundedCornerShape(6.dp)).background(Zig.deep).padding(10.dp).testTag(tag),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        Text(
            text,
            color = if (tag == "inbox-loading" || tag == "inbox-connecting") Zig.muted else Zig.errorText,
            fontSize = 13.sp,
            lineHeight = 19.sp,
            modifier = Modifier.weight(1f).semantics { liveRegion = LiveRegionMode.Polite },
        )
        if (tag == "inbox-error") PillButton(sx("screens.retry"), Zig.neutral, modifier = Modifier.testTag("inbox-retry")) { actions.reloadDecisions() }
    }
}

@Composable
private fun InboxEmpty() {
    Column(
        Modifier.fillMaxWidth().padding(horizontal = 24.dp, vertical = 48.dp).testTag("inbox-empty"),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        Text(sx("screens.inbox.empty"), color = Zig.text, fontSize = 15.sp, fontWeight = FontWeight.SemiBold)
        Text(sx("screens.inbox.emptyHint"), color = Zig.muted, fontSize = 13.sp)
    }
}

@Composable
private fun DecisionItem(decision: DecisionInfo, inbox: InboxState, online: Boolean, actions: AppActions) {
    val answering = rememberAnswering(decision, inbox, online)
    val req = answering.req
    Column(
        Modifier.fillMaxWidth().clip(RoundedCornerShape(6.dp)).background(Zig.card).border(1.dp, Zig.neutral, RoundedCornerShape(6.dp))
            .padding(12.dp).testTag("decision-${decision.id}"),
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        DecisionTags(decision, answering.busy)
        val lang = LocalUiLanguage.current
        Text(workLabel(decision, lang), color = Zig.botName, fontSize = 13.sp, fontWeight = FontWeight.SemiBold)
        Text(req.title.ifBlank { if (decision.permission) sx("screens.permissionRequest") else sx("screens.question") }, color = Zig.text, fontSize = 16.sp, fontWeight = FontWeight.Bold)
        if (req.detail.isNotBlank()) {
            DetailText(req.detail, markdown = !req.permission)
        }
        SourceContext(decision.sourceContext())
        timesLabel(decision, lang).takeIf { it.isNotEmpty() }?.let { Text(it, color = Zig.muted, fontSize = 12.sp) }
        Text(waitReason(decision, lang), color = Zig.text, fontSize = 13.sp, lineHeight = 19.sp, style = DecisionParagraphStyle)
        DecisionBody(answering, actions, inChat = false)
        DismissControl(decision, answering.busy, online, actions)
    }
}

/**
 * 삭제 asks once, inline. An answered or ended item only leaves the inbox; a question that still waits is cancelled to
 * its asker, so that confirmation says what may follow and uses the danger colour.
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun DismissControl(decision: DecisionInfo, busy: Boolean, online: Boolean, actions: AppActions) {
    if (!decision.canDismiss) return
    var confirming by remember(decision.id) { mutableStateOf(false) }
    if (!confirming) {
        val dismissLabel = sx("screens.dismiss.label")
        PillButton(
            sx("screens.delete"),
            Zig.neutral,
            enabled = online && !busy,
            modifier = Modifier.semantics { contentDescription = dismissLabel }.testTag("decision-dismiss"),
        ) { confirming = true }
        return
    }
    val cancels = decision.dismissCancels
    Column(
        Modifier.fillMaxWidth().border(1.dp, if (cancels) Zig.danger else Zig.neutral, RoundedCornerShape(4.dp)).padding(8.dp)
            .testTag("decision-dismiss-confirm"),
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        Text(
            if (cancels) sx("screens.dismiss.cancels") else sx("screens.dismiss.plain"),
            color = Zig.text,
            fontSize = 13.sp,
            lineHeight = 19.sp,
            style = DecisionParagraphStyle,
        )
        FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            PillButton(
                if (busy) sx("screens.dismiss.deleting") else if (cancels) sx("screens.dismiss.cancelAndDelete") else sx("screens.delete"),
                Zig.danger,
                enabled = online && !busy,
                modifier = Modifier.testTag("decision-dismiss-yes"),
            ) { actions.dismissDecision(decision.id) }
            PillButton(sx("screens.dismiss.keep"), Zig.neutral, enabled = !busy, modifier = Modifier.testTag("decision-dismiss-no")) { confirming = false }
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun DecisionTags(decision: DecisionInfo, busy: Boolean) {
    val (label, fill, ink) = when {
        busy -> Triple(sx("screens.tag.sending"), Zig.accent, Color.White)
        decision.status == "submitted" -> Triple(sx("screens.tag.delivering"), Zig.accent, Color.White)
        else -> Triple(sx("screens.tag.needsCheck"), Zig.warn, Zig.deep)
    }
    FlowRow(
        horizontalArrangement = Arrangement.spacedBy(6.dp),
        verticalArrangement = Arrangement.spacedBy(4.dp),
        itemVerticalAlignment = Alignment.CenterVertically,
    ) {
        Text(
            label,
            color = ink,
            fontSize = 11.sp,
            fontWeight = FontWeight.SemiBold,
            modifier = Modifier.clip(RoundedCornerShape(10.dp)).background(fill).padding(horizontal = 8.dp, vertical = 2.dp)
                .semantics { liveRegion = LiveRegionMode.Polite }.testTag("decision-status"),
        )
        OutlineTag(kindLabel(decision, LocalUiLanguage.current))
        OutlineTag(bindingLabel(decision, LocalUiLanguage.current), if (decision.bindingState == "expired") Zig.errorText else Zig.muted)
        if (decision.required) OutlineTag(sx("screens.tag.required"))
    }
}

private fun kindLabel(d: DecisionInfo, lang: UiLanguage): String = if (d.permission) sl(lang, "screens.permission") else when (d.method) {
    "question" -> sl(lang, "screens.question")
    "select" -> sl(lang, "screens.kind.select")
    "confirm" -> sl(lang, "screens.kind.confirm")
    "input", "editor" -> sl(lang, "screens.kind.input")
    else -> d.method
}

/** A closed question that still takes an answer (report_only, or main_released so main does not pause) waits for it. */
private fun bindingLabel(d: DecisionInfo, lang: UiLanguage): String =
    if (d.bindingState == "closed" && (d.reason == "report_only" || d.reason == "main_released")) sl(lang, "screens.binding.waiting")
    else codeLabel("binding", d.bindingState, lang) ?: d.bindingState

private fun workLabel(d: DecisionInfo, lang: UiLanguage): String {
    val work = d.work
    return when {
        work != null -> sl(lang, "screens.work.label", "title" to work.title.ifBlank { work.id })
        d.ownerConv == MAIN_CONV -> sl(lang, "screens.work.main")
        else -> sl(lang, "screens.work.conversation", "conv" to d.ownerConv)
    }
}

private fun timesLabel(d: DecisionInfo, lang: UiLanguage): String {
    val created = runCatching { DATE_TIME.format(Instant.parse(d.createdAt)) }.getOrNull()?.let { sl(lang, "screens.times.created", "time" to it) }
    val deadlineAt = d.deadlineAt
    val deadline = when {
        deadlineAt != null -> sl(lang, "screens.deadline", "time" to DATE_TIME.format(Instant.ofEpochMilli(deadlineAt))) +
            if (d.bindingState == "expired") sl(lang, "screens.times.passed") else ""
        d.bindingState == "live" -> sl(lang, "screens.noDeadline")
        else -> null
    }
    return listOfNotNull(created, deadline).joinToString(" · ")
}

/** Why the item still waits, in the user's words; an unmapped server code is shown as it is. */
private fun waitReason(d: DecisionInfo, lang: UiLanguage): String {
    val work = d.work
    val workStatus = work?.let { codeLabel("workStatus", it.status, lang) ?: it.status }
    if (work != null && work.finished) {
        return sl(lang, "screens.wait.finished", "status" to workStatus.orEmpty())
    }
    fun reason(fallbackKey: String) = d.reason?.let { codeLabel("reason", it, lang) ?: it } ?: sl(lang, fallbackKey)
    val why = when {
        d.status == "submitted" && d.reason == "owner_unavailable" -> sl(lang, "screens.wait.ownerUnavailable")
        d.status == "submitted" -> sl(lang, "screens.wait.submitted") + (d.answerRoute?.let { codeLabel("route", it, lang) }?.let { " $it." } ?: "")
        d.status == "needs_review" -> sl(lang, "screens.wait.checkCurrent", "reason" to reason("screens.wait.needsReviewFallback"))
        d.bindingState == "live" -> sl(lang, "screens.wait.live")
        d.bindingState == "expired" && d.permission -> sl(lang, "screens.wait.permissionExpired")
        d.bindingState == "expired" -> sl(lang, "screens.wait.expired")
        d.bindingState == "closed" && d.reason == "report_only" && d.workBroken -> sl(lang, "screens.wait.workBroken")
        d.bindingState == "closed" && d.reason == "report_only" -> sl(lang, "screens.wait.reportOnly")
        d.bindingState == "closed" && d.reason == "main_released" -> sl(lang, "screens.wait.mainReleased")
        else -> sl(lang, "screens.wait.checkCurrent", "reason" to reason("screens.wait.unknownFallback"))
    }
    if (work == null) return why
    return sl(lang, "screens.wait.workState", "why" to why, "status" to workStatus.orEmpty(), "detail" to (work.statusReason?.let { " ($it)" } ?: ""))
}

private fun describe(response: DecisionResponse, lang: UiLanguage): String = when (response) {
    is DecisionResponse.Value -> optionLabel(response.value, lang)
    is DecisionResponse.Confirmed -> if (response.confirmed) sl(lang, "screens.yes") else sl(lang, "screens.no")
    is DecisionResponse.Answers -> (response.answers.values.map { (it.selected + listOfNotNull(it.text)).joinToString(", ") } + listOfNotNull(response.comment))
        .filter { it.isNotBlank() }
        .joinToString(" / ")
    DecisionResponse.Deferred -> sl(lang, "screens.answer.later")
    is DecisionResponse.ToolGrant -> if (response.allow) sl(lang, "screens.tool.allowed") else sl(lang, "screens.tool.denied")
    is DecisionResponse.ToolMigration ->
        sl(lang, "screens.tool.migration.answered", "allowed" to response.items.count { it.value }.toString(), "total" to response.items.size.toString())
}

/** Long details (a command, a diff) fold to a few lines; 전체 보기 unfolds them in place. */
@Composable
internal fun SourceContext(messages: List<ContextMessage>) {
    if (messages.isEmpty()) return
    var expanded by rememberSaveable(messages.map { it.seq }) { mutableStateOf(false) }
    TextButton(onClick = { expanded = !expanded }, modifier = Modifier.testTag("decision-context-toggle")) {
        Text(sx("screens.context.toggle", "count" to messages.size.toString(), "action" to if (expanded) sx("screens.collapse") else sx("screens.context.show")), color = Zig.botName, fontSize = 13.sp, fontWeight = FontWeight.SemiBold)
    }
    if (!expanded) return
    for (m in messages) {
        Column(
            Modifier.fillMaxWidth().clip(RoundedCornerShape(4.dp)).background(Zig.deep).padding(8.dp).testTag("decision-context-${m.seq}"),
            verticalArrangement = Arrangement.spacedBy(2.dp),
        ) {
            Text(if (m.fromUser) sx("screens.me") else "main", color = Zig.muted, fontSize = 12.sp)
            Text(m.text, color = Zig.text, fontSize = 13.sp, lineHeight = 19.sp)
        }
    }
}

@Composable
private fun DetailText(detail: String, markdown: Boolean = false) {
    var expanded by rememberSaveable(detail) { mutableStateOf(false) }
    var clipped by remember(detail) { mutableStateOf(false) }
    if (markdown) {
        Box(Modifier.fillMaxWidth().clip(RoundedCornerShape(4.dp)).background(Zig.deep).padding(8.dp)) {
            QuestionMarkdown(detail, maxLines = if (expanded) Int.MAX_VALUE else DETAIL_LINES,
                onTextLayout = { if (!expanded) clipped = it.hasVisualOverflow })
        }
    } else Text(
        detail,
        color = Zig.text,
        fontFamily = FontFamily.Monospace,
        fontSize = 13.sp,
        maxLines = if (expanded) Int.MAX_VALUE else DETAIL_LINES,
        overflow = TextOverflow.Ellipsis,
        onTextLayout = { if (!expanded) clipped = it.hasVisualOverflow },
        modifier = Modifier.fillMaxWidth().clip(RoundedCornerShape(4.dp)).background(Zig.deep).padding(8.dp),
    )
    if (clipped || expanded) {
        TextButton(onClick = { expanded = !expanded }, modifier = Modifier.testTag("decision-detail-toggle")) {
            Text(if (expanded) sx("screens.collapse") else sx("screens.detail.showAll"), color = Zig.botName, fontSize = 13.sp, fontWeight = FontWeight.SemiBold)
        }
    }
}

/** After a 409: the lost answer, for reference only; the form stays locked until the user turns to the latest decision. */
@Composable
private fun ConflictReference(draft: DecisionDraft, enabled: Boolean, reconfirm: () -> Unit) {
    Column(
        Modifier.fillMaxWidth().clip(RoundedCornerShape(6.dp)).background(Zig.deep).padding(10.dp).testTag("decision-reference"),
        verticalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        Text(
            sx("screens.conflict.notice"),
            color = Zig.errorText,
            fontSize = 13.sp,
            lineHeight = 19.sp,
            style = DecisionParagraphStyle,
            modifier = Modifier.semantics { liveRegion = LiveRegionMode.Polite },
        )
        Text(
            sx("screens.conflict.lost", "answer" to (draft.response?.let { describe(it, LocalUiLanguage.current) } ?: primaryLabel(draft.mode, LocalUiLanguage.current))),
            color = Zig.text,
            fontSize = 13.sp,
            style = DecisionParagraphStyle,
        )
        PillButton(sx("screens.reconfirm"), Zig.accent, enabled = enabled, modifier = Modifier.testTag("decision-reconfirm"), onClick = reconfirm)
    }
}

/** The inbox form: choices are picked first and sent with the primary button, never on the first tap. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun AnswerFields(req: ActionRequest, draft: AnswerDraft, enabled: Boolean) {
    when (req.method) {
        "question" -> if (req.questions.isEmpty()) Unsupported() else QuestionFields(req, draft, enabled)
        "select" -> FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            for (option in req.options) {
                val on = draft.value == option
                PillButton(optionLabel(option, LocalUiLanguage.current), if (on) Zig.accent else Zig.neutral, enabled = enabled, modifier = Modifier.semantics { selected = on }.testTag("answer-choice")) {
                    draft.value = if (on) null else option
                }
            }
        }
        "confirm" -> Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            for ((label, value) in listOf(sx("screens.yes") to true, sx("screens.no") to false)) {
                val on = draft.confirmed == value
                PillButton(label, if (on) Zig.accent else Zig.neutral, enabled = enabled, modifier = Modifier.semantics { selected = on }.testTag("answer-choice")) {
                    draft.confirmed = if (on) null else value
                }
            }
        }
        "input", "editor" -> OutlinedTextField(
            draft.value.orEmpty(),
            { draft.value = it },
            enabled = enabled,
            placeholder = { Text(sx("screens.answer.input")) },
            colors = fieldColors(),
            minLines = if (req.method == "editor") 4 else 1,
            maxLines = ANSWER_MAX_LINES,
            modifier = Modifier.fillMaxWidth().testTag("answer-text"),
        )
        else -> Unsupported()
    }
}

@Composable
private fun Unsupported() {
    Text(sx("screens.unsupported"), color = Zig.muted, fontSize = 13.sp)
}

/**
 * The original questions and choices, read-only, so the item itself tells what was asked: an expired permission shows
 * its options but never offers them as buttons again; a question card shows each question with its options and their
 * descriptions.
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun OriginalChoices(req: ActionRequest) {
    val lang = LocalUiLanguage.current
    val groups: List<Pair<Question?, List<QuestionOption>>> = when (req.method) {
        "select" -> listOf(null to req.options.map { QuestionOption(optionLabel(it, lang)) })
        "confirm" -> listOf(null to listOf(QuestionOption(sl(lang, "screens.yes")), QuestionOption(sl(lang, "screens.no"))))
        "question" -> req.questions.map { it to it.options }
        else -> emptyList()
    }.filter { (header, options) -> header != null || options.isNotEmpty() }
    if (groups.isEmpty()) return
    Text(sx("screens.originalChoices"), color = Zig.muted, fontSize = 12.sp, fontWeight = FontWeight.SemiBold)
    for ((question, options) in groups) {
        if (question != null) QuestionPrompt(question)
        FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            for (option in options) ChoiceTag(option.label, option.description, Modifier.testTag("decision-choice"))
        }
    }
}

/** Only the question body is Markdown; labels and answer hints remain literal on both card paths. */
@Composable
private fun QuestionPrompt(q: Question) {
    q.header?.let { OutlineTag("[$it]") }
    QuestionMarkdown(q.question)
    val hints = listOfNotNull(
        if (q.multiSelect) sx("screens.question.multi") else null,
        if (!q.required) sx("screens.question.optional") else null,
    ).joinToString(" ")
    if (hints.isNotEmpty()) Text(hints, color = Zig.muted, fontSize = 13.sp, style = DecisionParagraphStyle)
}

/** A tool card's refusal is said in plain words (core toolErrorText), as the web says it; other cards keep their answer wording. */
@Composable
private fun FailureLine(failure: DecisionFailure, tool: Boolean = false) {
    val lang = LocalUiLanguage.current
    val text = when (failure) {
        DecisionFailure.NoReply -> sx("screens.failure.noReply")
        is DecisionFailure.Unavailable -> if (tool) toolErrorText(failure.status, failure.error, lang) else
            sx("screens.failure.unavailable", "status" to failure.status.toString(), "error" to (failure.error?.let { " $it" } ?: ""))
        is DecisionFailure.Rejected -> if (tool) toolErrorText(400, failure.error, lang) else sx("screens.failure.rejected", "error" to (failure.error ?: "invalid"))
    }
    Text(
        text,
        color = Zig.errorText,
        fontSize = 13.sp,
        lineHeight = 19.sp,
        style = DecisionParagraphStyle,
        modifier = Modifier.semantics { liveRegion = LiveRegionMode.Polite }.testTag("decision-failure"),
    )
}

/**
 * One decision as either surface answers it: the current canonical copy, what the user has picked for it, and what the
 * model lets go out now. The chat card and the inbox item build the same requests from it.
 */
private class Answering(val decision: DecisionInfo, val req: ActionRequest, val inbox: InboxState, val online: Boolean, val draft: AnswerDraft) {
    val view: DecisionView = decision.view()
    val reference: DecisionDraft? = inbox.references[decision.id]
    val busy: Boolean = inbox.isSubmitting(decision)

    /** Nothing is sent offline, twice, or from a lost draft before the latest decision is reconfirmed. */
    val locked: Boolean = busy || !online || reference != null

    /** An answer the gateway may or may not have taken: only that same request may go out until it is reviewed. */
    val uncertain: DecisionDraft? = inbox.uncertainRequest(decision.id)
    val response: DecisionResponse? get() = if (view.form) draft.response(req) else null
    val complete: Boolean get() {
        val body = response
        return !view.form || (body != null && req.accepts(body))
    }

    /** Whether the model would send [mode] now: the slot, the review lock, completeness and an uncertain earlier request all count. */
    fun allows(mode: String, body: DecisionResponse?): Boolean = online && inbox.requestFor(decision, mode, body) { "" } != null

    fun request(mode: String, body: DecisionResponse?): DecisionAnswerRequest? = inbox.requestFor(decision, mode, body) { UUID.randomUUID().toString() }
}

@Composable
private fun rememberAnswering(decision: DecisionInfo, inbox: InboxState, online: Boolean): Answering {
    val req = remember(decision) { decision.asActionRequest() }
    val reference = inbox.references[decision.id]
    // A lost draft is not carried over: after a conflict or a changed question the form starts empty. An answer whose reply
    // was lost shows as picked again, so the retry is the very same request.
    val draft = remember(decision.id, reference, decision.payload) { AnswerDraft().also { it.seed(inbox.uncertainRequest(decision.id)?.response) } }
    return Answering(decision, req, inbox, online, draft)
}

/**
 * What both surfaces show for a decision under their own frame: the recorded answer, a lost answer kept for reference,
 * the form or the read-only choices, why the last request failed, the review that retires an uncertain answer, and the
 * requests the gateway takes now.
 */
@Composable
private fun DecisionBody(a: Answering, actions: AppActions, inChat: Boolean) {
    val id = a.decision.id
    val review = {
        a.draft.clear()
        actions.confirmLatest(id)
    }
    if (a.decision.toolPurpose != null) {
        if (a.decision.toolPurpose == TOOL_MIGRATION_PURPOSE) ToolMigrationBody(a, actions, inChat, review) else ToolGrantBody(a, actions, inChat, review)
        return
    }
    // A question cancelled by deleting it from the inbox stores { cancelled: true }, which is not an answer the user gave.
    responseOf(a.decision.answer)?.takeIf { a.decision.reason != "user_cancelled" }?.let { Text(sx("screens.myAnswer", "answer" to describe(it, LocalUiLanguage.current)), color = Zig.muted, fontSize = 13.sp) }
    a.reference?.let { ConflictReference(it, enabled = a.online && !a.busy, reconfirm = review) }
    if (a.view.form) AnswerFields(a.req, a.draft, enabled = !a.locked) else OriginalChoices(a.req)
    a.inbox.failures[id]?.let { FailureLine(it) }
    if (a.uncertain != null && a.reference == null) {
        PillButton(sx("screens.reconfirm"), Zig.accent, enabled = a.online && !a.busy, modifier = Modifier.testTag("decision-reconfirm"), onClick = review)
    }
    DecisionActions(a, actions, inChat)
}

/**
 * The decision's requests, from allowedActions only: answer / answer and continue / fresh approval / recheck, plus 원문 보기
 * in the inbox (the chat card is the original). A request is built against the revision on screen; an identical retry
 * keeps its submission id, and a different answer after a lost reply waits for the review.
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun DecisionActions(a: Answering, actions: AppActions, inChat: Boolean) {
    val response = a.response
    val send = { mode: String, body: DecisionResponse? -> a.request(mode, body)?.let { actions.submitDecision(a.decision.id, it) } }
    FlowRow(
        horizontalArrangement = Arrangement.spacedBy(8.dp),
        verticalArrangement = Arrangement.spacedBy(6.dp),
        itemVerticalAlignment = Alignment.CenterVertically,
    ) {
        a.view.mode?.let { mode ->
            PillButton(
                if (a.busy) sx("screens.sending") else primaryLabel(mode, LocalUiLanguage.current),
                if (a.view.form) Zig.ok else Zig.accent,
                enabled = a.allows(mode, response),
                modifier = Modifier.testTag("decision-submit"),
            ) { send(mode, response) }
        }
        if (a.view.recheck) {
            PillButton(primaryLabel("recheck", LocalUiLanguage.current), Zig.neutral, enabled = a.allows("recheck", null), modifier = Modifier.testTag("decision-recheck")) { send("recheck", null) }
        }
        if (!inChat) {
            TextButton(onClick = { actions.openOriginal(a.decision) }, modifier = Modifier.testTag("decision-original")) {
                Text(sx("screens.showOriginal"), color = Zig.botName, fontSize = 14.sp, fontWeight = FontWeight.SemiBold)
            }
        }
    }
    if (!a.view.form || a.locked) return
    val uncertain = a.uncertain
    val hint = when {
        !a.complete -> if (a.req.method == "question" && a.req.questions.isNotEmpty()) sx("screens.hint.required") else null
        uncertain != null && uncertain.response != response -> sx("screens.hint.uncertain")
        else -> null
    }
    hint?.let {
        Text(it, color = Zig.muted, fontSize = 12.sp, style = DecisionParagraphStyle, modifier = Modifier.testTag("decision-hint"))
    }
}

@Composable
private fun ToolRow(label: String, value: String) {
    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        Text(label, color = Zig.muted, fontSize = 13.sp, modifier = Modifier.width(96.dp))
        Text(value, color = Zig.text, fontSize = 13.sp, style = DecisionParagraphStyle)
    }
}

private fun scopeText(scope: kotlinx.serialization.json.JsonElement): String = when (scope) {
    is kotlinx.serialization.json.JsonNull -> "-"
    is kotlinx.serialization.json.JsonPrimitive -> scope.content
    is kotlinx.serialization.json.JsonObject -> scope.entries.joinToString(", ") { (k, v) -> "$k: ${scopeText(v)}" }
    is kotlinx.serialization.json.JsonArray -> scope.joinToString(", ") { scopeText(it) }
}

/**
 * A tool purpose decision (294 C8): the server's proposal, then Allow this tool / Do not allow as the structured
 * toolGrant answer for exactly that proposal digest. Cancelling is the inbox's Delete. A proposal this app cannot read
 * is reviewed on the web; a plain confirm is never offered.
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun ToolGrantBody(a: Answering, actions: AppActions, inChat: Boolean, review: () -> Unit) {
    val proposal = a.decision.toolGrantProposal()
    if (proposal == null) {
        Text(sx("screens.tool.webOnly"), color = Zig.text, fontSize = 13.sp, style = DecisionParagraphStyle, modifier = Modifier.testTag("tool-web-only"))
        return
    }
    val copy = proposal.cardCopy()
    val lang = LocalUiLanguage.current
    Column(Modifier.fillMaxWidth().testTag("tool-proposal"), verticalArrangement = Arrangement.spacedBy(4.dp)) {
        Text(sx(copy.title), color = Zig.text, fontSize = 14.sp, fontWeight = FontWeight.Bold)
        if ((a.decision.payload as? kotlinx.serialization.json.JsonObject)?.containsKey("oldGrant") == true) {
            Text(sx("screens.tool.addedScope"), color = Zig.warn, fontSize = 13.sp)
        }
        ToolRow(sx("screens.tool.agent"), proposal.agentId)
        ToolRow(sx("screens.tool.source"), if (proposal.originKind == "agent_collaboration") {
            sx("screens.tool.sourceCollaboration", "agent" to (proposal.originAgentId ?: "-"))
        } else sx("screens.tool.sourceDirect"))
        ToolRow(sx("screens.tool.tool"), toolDisplayName(proposal.tool, lang))
        ToolRow(sx("screens.tool.target"), scopeText(proposal.scope))
        ToolRow(sx("screens.tool.duration"), sx(copy.duration))
        Text(sx(copy.note), color = Zig.muted, fontSize = 12.sp, style = DecisionParagraphStyle)
        Text(sx(copy.restriction), color = Zig.muted, fontSize = 12.sp, style = DecisionParagraphStyle)
    }
    val recorded = responseOf(a.decision.answer) as? DecisionResponse.ToolGrant
    recorded?.let { Text(describe(it, lang), color = Zig.muted, fontSize = 13.sp, modifier = Modifier.testTag("tool-answer")) }
    a.reference?.let { ConflictReference(it, enabled = a.online && !a.busy, reconfirm = review) }
    a.inbox.failures[a.decision.id]?.let { FailureLine(it, tool = true) }
    if (a.uncertain != null && a.reference == null) {
        PillButton(sx("screens.reconfirm"), Zig.accent, enabled = a.online && !a.busy, modifier = Modifier.testTag("decision-reconfirm"), onClick = review)
    }
    val allow = DecisionResponse.ToolGrant(true, proposal.proposalDigest)
    val deny = DecisionResponse.ToolGrant(false, proposal.proposalDigest)
    val send = { body: DecisionResponse -> a.request("answer", body)?.let { actions.submitDecision(a.decision.id, it) } }
    FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
        if (a.view.kind == DecisionKind.Live) {
            PillButton(if (a.busy) sx("screens.sending") else sx("screens.tool.allow"), Zig.ok, enabled = a.allows("answer", allow),
                modifier = Modifier.testTag("tool-allow")) { send(allow) }
            PillButton(sx("screens.tool.deny"), Zig.neutral, enabled = a.allows("answer", deny), modifier = Modifier.testTag("tool-deny")) { send(deny) }
        }
        if (!inChat) {
            TextButton(onClick = { actions.openOriginal(a.decision) }, modifier = Modifier.testTag("decision-original")) {
                Text(sx("screens.showOriginal"), color = Zig.botName, fontSize = 14.sp, fontWeight = FontWeight.SemiBold)
            }
        }
    }
    if (recorded?.allow == true) ToolGrantManage(a.decision.id, proposal, a.online, actions)
}

/**
 * An agent_tool_migration decision (C9): every scope an existing agent had before access cards, each with its own Allow /
 * Do not allow, sent together as one toolMigration answer for exactly this proposal digest once every item has a choice.
 * Cancelling is the inbox's Delete. A proposal this app cannot read is reviewed on the web.
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun ToolMigrationBody(a: Answering, actions: AppActions, inChat: Boolean, review: () -> Unit) {
    val proposal = a.decision.toolMigrationProposal()
    if (proposal == null) {
        Text(sx("screens.tool.webOnly"), color = Zig.text, fontSize = 13.sp, style = DecisionParagraphStyle, modifier = Modifier.testTag("tool-web-only"))
        return
    }
    val lang = LocalUiLanguage.current
    val recorded = responseOf(a.decision.answer) as? DecisionResponse.ToolMigration
    // An answer whose reply was lost is picked again, so the retry is the very same request; after a conflict the choices start empty.
    val choices = remember(a.decision.id, a.decision.revision, a.reference) {
        mutableStateMapOf<String, Boolean>().apply { (a.uncertain?.response as? DecisionResponse.ToolMigration)?.let { putAll(it.items) } }
    }
    val live = a.view.kind == DecisionKind.Live
    Column(Modifier.fillMaxWidth().testTag("tool-migration"), verticalArrangement = Arrangement.spacedBy(6.dp)) {
        Text(sx("screens.tool.migration.title"), color = Zig.text, fontSize = 14.sp, fontWeight = FontWeight.Bold)
        ToolRow(sx("screens.tool.agent"), proposal.agentId)
        Text(sx("screens.tool.migration.intro"), color = Zig.muted, fontSize = 12.sp, style = DecisionParagraphStyle)
        for (item in proposal.items) {
            MigrationItemCard(item, choice = recorded?.items?.get(item.id) ?: choices[item.id], enabled = live && recorded == null && !a.locked) { choices[item.id] = it }
        }
    }
    recorded?.let { Text(describe(it, lang), color = Zig.muted, fontSize = 13.sp, modifier = Modifier.testTag("tool-answer")) }
    a.reference?.let { ConflictReference(it, enabled = a.online && !a.busy, reconfirm = review) }
    a.inbox.failures[a.decision.id]?.let { FailureLine(it, tool = true) }
    if (a.uncertain != null && a.reference == null) {
        PillButton(sx("screens.reconfirm"), Zig.accent, enabled = a.online && !a.busy, modifier = Modifier.testTag("decision-reconfirm"), onClick = review)
    }
    val body = if (proposal.items.all { it.id in choices }) {
        DecisionResponse.ToolMigration(proposal.proposalDigest, proposal.items.associate { it.id to choices.getValue(it.id) })
    } else null
    FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
        if (live) {
            PillButton(if (a.busy) sx("screens.sending") else sx("screens.tool.migration.send"), Zig.ok, enabled = body != null && a.allows("answer", body),
                modifier = Modifier.testTag("tool-migration-send")) { body?.let { b -> a.request("answer", b)?.let { actions.submitDecision(a.decision.id, it) } } }
        }
        if (!inChat) {
            TextButton(onClick = { actions.openOriginal(a.decision) }, modifier = Modifier.testTag("decision-original")) {
                Text(sx("screens.showOriginal"), color = Zig.botName, fontSize = 14.sp, fontWeight = FontWeight.SemiBold)
            }
        }
    }
    if (live && body == null) {
        Text(sx("screens.tool.migration.incomplete"), color = Zig.muted, fontSize = 12.sp, modifier = Modifier.testTag("tool-migration-incomplete"))
    }
}

/** One migration item: its readable label and source, the tools and targets it covers, and its own Allow / Do not allow. */
@Composable
private fun MigrationItemCard(item: ToolMigrationItem, choice: Boolean?, enabled: Boolean, choose: (Boolean) -> Unit) {
    val lang = LocalUiLanguage.current
    val lines = item.displayLines(lang)
    Column(
        Modifier.fillMaxWidth().clip(RoundedCornerShape(6.dp)).background(Zig.deep).padding(10.dp).testTag("tool-migration-${item.id}"),
        verticalArrangement = Arrangement.spacedBy(4.dp),
    ) {
        Text(migrationItemLabel(item.id, lang), color = Zig.text, fontSize = 13.sp, fontWeight = FontWeight.SemiBold)
        ToolRow(sx("screens.tool.migration.source"), migrationSourceLabel(item.source, lang))
        ToolRow(sx("screens.tool.tool"), lines.tools)
        if (lines.resources.isNotEmpty()) ToolRow(sx("screens.tool.target"), lines.resources)
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            for ((label, value) in listOf(sx("screens.tool.migration.allow") to true, sx("screens.tool.migration.deny") to false)) {
                val on = choice == value
                PillButton(label, if (on) Zig.accent else Zig.neutral, enabled = enabled, modifier = Modifier.semantics { selected = on }.testTag("tool-migration-choice")) {
                    choose(value)
                }
            }
        }
    }
}

/**
 * This card's grant, opened from its card (no agent editing screen) and found on any page of the agent's grant list: its
 * state and Revoke access at the revision shown. A 409 means another screen changed it; the current state is loaded again
 * and nothing is resent. A failed read shows the failure, never "no access" and never the grant read before.
 */
@Composable
private fun ToolGrantManage(decisionId: String, proposal: ToolGrantProposal, online: Boolean, actions: AppActions) {
    val load = actions.toolGrant ?: return
    val revoke = actions.revokeToolGrant ?: return
    var open by remember(decisionId) { mutableStateOf(false) }
    // null while loading and after a failed read: a grant the app could not read again is never shown as active, nor as absent.
    var lookup by remember(decisionId) { mutableStateOf<ToolGrantLookup?>(null) }
    var loaded by remember(decisionId) { mutableStateOf(false) }
    var busy by remember(decisionId) { mutableStateOf(false) }
    var message by remember(decisionId) { mutableStateOf<String?>(null) }
    var failure by remember(decisionId) { mutableStateOf<String?>(null) }
    var reload by remember(decisionId) { mutableStateOf(0) }
    val scope = rememberCoroutineScope()
    val lang = LocalUiLanguage.current
    if (!open) {
        TextButton(onClick = { open = true }, enabled = online, modifier = Modifier.testTag("tool-manage")) {
            Text(sx("screens.tool.manage"), color = Zig.botName, fontSize = 14.sp, fontWeight = FontWeight.SemiBold)
        }
        return
    }
    LaunchedEffect(decisionId, reload) {
        loaded = false
        lookup = null
        failure = null
        runCatching { kotlinx.coroutines.withContext(kotlinx.coroutines.Dispatchers.IO) { load(decisionId, proposal) } }
            .onSuccess { lookup = it }
            .onFailure { failure = sl(lang, "screens.tool.loadFailed", "error" to (it as? dev.zigmini.core.GatewayException).let { e -> toolErrorText(e?.status, e?.error, lang) }) }
        loaded = true
    }
    Column(
        Modifier.fillMaxWidth().clip(RoundedCornerShape(6.dp)).background(Zig.deep).padding(10.dp).testTag("tool-manage-sheet"),
        verticalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        message?.let { Text(it, color = Zig.text, fontSize = 13.sp, style = DecisionParagraphStyle, modifier = Modifier.semantics { liveRegion = LiveRegionMode.Polite }.testTag("tool-message")) }
        failure?.let { Text(it, color = Zig.text, fontSize = 13.sp, style = DecisionParagraphStyle, modifier = Modifier.semantics { liveRegion = LiveRegionMode.Polite }.testTag("tool-load-failed")) }
        when (val current = lookup) {
            null -> if (!loaded) Text(sx("screens.loadingList"), color = Zig.muted, fontSize = 13.sp)
            is ToolGrantLookup.NoGrant -> Text(sx("screens.tool.noGrant"), color = Zig.muted, fontSize = 13.sp, modifier = Modifier.testTag("tool-no-grant"))
            is ToolGrantLookup.Found -> {
                val grant = current.grant
                ToolRow(sx("screens.tool.tool"), toolDisplayName(grant.toolKey.originalName, lang))
                ToolRow(sx("screens.tool.target"), scopeText(grant.scope))
                PillButton(if (busy) sx("screens.tool.revoking") else sx("screens.tool.revoke"), Zig.danger, enabled = online && !busy,
                    modifier = Modifier.testTag("tool-revoke")) {
                    // A tap delivered before the button recomposes still reaches here: only the grant shown now, once.
                    if (busy || lookup !== current) return@PillButton
                    busy = true
                    val operationId = UUID.randomUUID().toString()
                    scope.launch {
                        val result = runCatching {
                            kotlinx.coroutines.withContext(kotlinx.coroutines.Dispatchers.IO) { revoke(proposal.agentId, grant.id, operationId, grant.revision) }
                        }.getOrNull()
                        message = when (result) {
                            is ToolGrantRevokeResult.Revoked -> sl(lang, if (result.running.isEmpty()) "screens.tool.revoked" else "screens.tool.revokedRunning")
                            is ToolGrantRevokeResult.Conflict, is ToolGrantRevokeResult.Gone -> sl(lang, "screens.tool.conflict")
                            is ToolGrantRevokeResult.Refused -> toolErrorText(result.status, result.error, lang)
                            null -> sl(lang, "screens.failure.noReply")
                        }
                        lookup = null
                        busy = false
                        reload++
                    }
                }
            }
        }
    }
}

/**
 * The memo over the chat: its text (saved as it is typed) and up to [MEMO_MAX_IMAGES] photos. The 📎 pill shows the
 * count and goes inert when the memo is full, so a third photo is refused in plain sight rather than swapped in.
 */
@Composable
private fun MemoPanel(state: UiState, actions: AppActions, modifier: Modifier) {
    val text = state.memoText
    val photos = state.memoImages.size + state.memoUploads.size
    val full = photos >= MEMO_MAX_IMAGES
    Column(
        modifier.fillMaxWidth().padding(12.dp).clip(RoundedCornerShape(8.dp)).background(Zig.card).border(1.dp, Zig.neutral, RoundedCornerShape(8.dp)).padding(10.dp),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            val memoTitle = sx("screens.memo.title")
            Text(memoTitle, color = Zig.muted, fontSize = 12.sp, fontWeight = FontWeight.Bold)
            Spacer(Modifier.weight(1f))
            Text(sx("screens.memo.autosave"), color = Zig.muted, fontSize = 11.sp)
            Spacer(Modifier.width(8.dp))
            PillButton(sx("screens.close"), Zig.neutral, modifier = Modifier.testTag("memo-close")) { actions.setMemoOpen(false) }
            Spacer(Modifier.width(8.dp))
            val attachLabel = if (full) sx("screens.memo.photosFull", "max" to MEMO_MAX_IMAGES.toString()) else sx("screens.memo.addPhoto")
            PillButton(
                if (photos > 0) "📎 $photos/$MEMO_MAX_IMAGES" else "📎",
                Zig.neutral,
                enabled = !full && !state.memoImagesBusy,
                modifier = Modifier.semantics { contentDescription = attachLabel }.testTag("memo-attach"),
            ) { actions.pickMemoImages() }
            Spacer(Modifier.width(6.dp))
            val clipboard = LocalClipboard.current
            val scope = rememberCoroutineScope()
            var copied by remember { mutableStateOf(false) }
            LaunchedEffect(copied) {
                if (copied) {
                    delay(1500)
                    copied = false
                }
            }
            PillButton(if (copied) sx("screens.memo.copied") else sx("screens.memo.copy"), if (copied) Zig.ok else Zig.neutral, enabled = text.isNotEmpty(), modifier = Modifier.testTag("memo-copy")) {
                scope.launch {
                    clipboard.setClipEntry(ClipEntry(ClipData.newPlainText(memoTitle, text)))
                    copied = true
                }
            }
        }
        if (photos > 0) {
            Spacer(Modifier.height(6.dp))
            Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                for (name in state.memoImages) MemoPhoto(name, state.serverUrl, enabled = !state.memoImagesBusy) { actions.removeMemoImage(name) }
                for (upload in state.memoUploads) PhotoTile(upload.thumb, sx("screens.memo.uploadingPhoto"), pending = true, modifier = Modifier.testTag("memo-upload"))
            }
            if (full) {
                Text(
                    sx("screens.memo.fullHint", "max" to MEMO_MAX_IMAGES.toString()),
                    color = Zig.muted,
                    fontSize = 12.sp,
                    modifier = Modifier.padding(top = 4.dp).semantics { liveRegion = LiveRegionMode.Polite }.testTag("memo-full"),
                )
            }
        }
        Spacer(Modifier.height(6.dp))
        OutlinedTextField(
            value = text,
            onValueChange = actions.editMemo,
            placeholder = { Text(sx("screens.memo.placeholder")) },
            colors = fieldColors(),
            modifier = Modifier.fillMaxWidth().weight(1f).testTag("memo"),
        )
    }
}

/** One memo photo from the gateway's media folder (`/api/media/<name>`), with its remove button. */
@Composable
private fun MemoPhoto(name: String, serverUrl: String, enabled: Boolean, remove: () -> Unit) {
    val loader = LocalImageLoader.current
    val url = resolveImageUrl("/api/media/$name", serverUrl)
    val image by produceState<ImageBitmap?>(null, url, loader) { value = url?.let { loader.load(it) } }
    PhotoTile(image, sx("screens.memo.photo"), pending = false, removeEnabled = enabled, onRemove = remove, modifier = Modifier.testTag("memo-image"), removeTag = "memo-image-remove")
}

/**
 * A 64dp thumbnail: a photo waiting in the composer or kept on the memo. A null [image] (still loading) is a deep
 * placeholder; while [pending] (being uploaded) it shows 올리는 중 instead of its ✕ button.
 */
@Composable
private fun PhotoTile(
    image: ImageBitmap?,
    description: String,
    pending: Boolean,
    modifier: Modifier = Modifier,
    removeEnabled: Boolean = true,
    onRemove: () -> Unit = {},
    removeTag: String = "attachment-remove",
) {
    val shape = RoundedCornerShape(6.dp)
    val removeLabel = sx("screens.photo.remove")
    Box(modifier.size(64.dp)) {
        if (image != null) Image(image, contentDescription = description, contentScale = ContentScale.Crop, modifier = Modifier.fillMaxSize().clip(shape))
        else Box(Modifier.fillMaxSize().clip(shape).background(Zig.deep).semantics { contentDescription = description })
        if (pending) {
            Box(Modifier.fillMaxSize().clip(shape).background(Color.Black.copy(alpha = 0.6f)), contentAlignment = Alignment.Center) {
                Text(sx("screens.photo.uploading"), color = Color.White, fontSize = 11.sp, fontWeight = FontWeight.SemiBold)
            }
        } else {
            Box(
                Modifier.align(Alignment.TopEnd).padding(2.dp).size(22.dp).clip(CircleShape).background(Color.Black.copy(alpha = 0.65f))
                    .clickable(enabled = removeEnabled, onClick = onRemove).semantics { contentDescription = removeLabel }.testTag(removeTag),
                contentAlignment = Alignment.Center,
            ) { Text("✕", color = Color.White, fontSize = 12.sp) }
        }
    }
}

/** Whether the draft goes out as text alone: no photo and no Mac document is attached or being attached. */
private fun sendsText(state: UiState): Boolean =
    state.attachments.isEmpty() && state.hostDraft?.documents.orEmpty().isEmpty() && state.hostDraft?.operations.orEmpty().isEmpty()

/** Whether a send with attachments would go out now: no upload runs and every attached document is ready. */
private fun sendReady(state: UiState): Boolean = !state.sendingImages && !state.preparingImages &&
    (state.hostDraft?.let { it.documents.isEmpty() || (it.canSend && it.submission == null && state.hostSupported) } != false)

/**
 * The input. [draft] is the chat's, so the slash menu can replace it; [onKey] sees hardware keys first while that menu
 * is open. 전송 sends through [onSend], the chat's one send of the draft, which Ultra send and Swarm send share.
 */
@Composable
private fun Composer(state: UiState, actions: AppActions, draft: TextFieldValue, onDraft: (TextFieldValue) -> Unit, onKey: (KeyEvent) -> Boolean, onSend: () -> Unit) {
    val memoOpen by rememberUpdatedState(state.memoOpen)
    val pttLabel = when {
        state.recording -> sx("screens.ptt.recording")
        state.voiceBusy -> sx("screens.ptt.recognizing")
        else -> sx("screens.ptt.idle")
    }
    val pttColor = when {
        state.recording -> Zig.danger
        state.voiceBusy -> Zig.warn
        else -> Zig.neutral
    }
    Column(
        Modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 10.dp).clip(RoundedCornerShape(8.dp)).background(Zig.input).padding(6.dp),
        verticalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        HostDocumentChips(state, actions)
        if (state.references.isNotEmpty()) {
            Text(sx("screens.composer.references", "count" to state.references.size.toString()), color = Zig.muted, fontSize = 12.sp,
                modifier = Modifier.testTag("reference-count").semantics { liveRegion = LiveRegionMode.Polite })
            Column(Modifier.heightIn(max = 144.dp).verticalScroll(rememberScrollState()).testTag("reference-list")) {
                state.references.forEach { reference ->
                    ReferenceTag(reference, Modifier.testTag("composer-reference-${reference.seq}"), enabled = !state.sendingImages,
                        remove = { actions.removeReference(reference.seq) })
                }
            }
        }
        if (state.attachments.isNotEmpty()) {
            Row(horizontalArrangement = Arrangement.spacedBy(6.dp), modifier = Modifier.padding(top = 4.dp)) {
                for (a in state.attachments) {
                    PhotoTile(a.thumb, sx("screens.photo.attached"), pending = false, removeEnabled = !state.sendingImages, onRemove = { actions.removeAttachment(a.id) }, modifier = Modifier.testTag("attachment"))
                }
            }
        }
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            PillButton(sx("screens.memo.title"), if (state.memoOpen) Zig.ok else Zig.neutral) { actions.setMemoOpen(!state.memoOpen) }
            OutlinedTextField(
                value = draft,
                onValueChange = onDraft,
                placeholder = { Text(sx("screens.composer.placeholder")) },
                maxLines = 5,
                colors = fieldColors(),
                modifier = Modifier.weight(1f).testTag("input").onPreviewKeyEvent(onKey).pointerInput(Unit) {
                    awaitEachGesture {
                        awaitFirstDown(requireUnconsumed = false, pass = PointerEventPass.Initial)
                        if (memoOpen) actions.setMemoOpen(false)
                    }
                },
            )
            if (sendsText(state)) PillButton(sx("screens.composer.send"), Zig.accent, modifier = Modifier.testTag("send"), onClick = onSend)
            else PillButton(if (state.sendingImages) sx("screens.photo.uploading") else sx("screens.composer.send"), Zig.accent, enabled = draft.composition == null && sendReady(state), modifier = Modifier.testTag("send-images"), onClick = onSend)
        }
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            val canAttach = !state.sendingImages && !state.preparingImages && state.hostDraft?.submission == null &&
                state.attachments.size + state.hostDraft?.documents.orEmpty().size < MAX_ATTACHMENTS
            PillButton(if (state.preparingImages) "…" else "📎", Zig.neutral, enabled = canAttach, modifier = Modifier.testTag("attach")) { actions.pickImages() }
            // Push-to-talk is left out while the gateway's voice setting is off; the spacer keeps 중단 on the right.
            if (state.voiceAvailable) Box(
                Modifier.weight(1f).clip(RoundedCornerShape(6.dp)).background(pttColor).clickable(enabled = !state.voiceBusy) {
                    if (state.recording) actions.pttStop() else actions.pttStart()
                }.padding(vertical = 10.dp).testTag("ptt"),
                contentAlignment = Alignment.Center,
            ) { Text(pttLabel, color = Color.White, fontSize = 14.sp, fontWeight = FontWeight.SemiBold) }
            else Spacer(Modifier.weight(1f))
            if (state.recording && state.voiceAvailable) PillButton(sx("screens.cancel"), Zig.neutral, modifier = Modifier.testTag("ptt-cancel")) { actions.pttCancel() }
            if (state.chat.running) PillButton(sx("screens.composer.interrupt"), Zig.danger, modifier = Modifier.testTag("interrupt")) { actions.interrupt() }
        }
        if (!state.hostSupported) Text(hostLabel("Mac documents are not supported by this gateway. Phone images are available.",
            "이 게이트웨이는 Mac 문서 첨부를 지원하지 않습니다. 폰 이미지는 첨부할 수 있습니다."),
            color = Zig.muted, fontSize = 12.sp, modifier = Modifier.testTag("host-unsupported"))
    }
}

/** The English hint; the card shows it in the UI language. */
internal val VOICE_STATUS_HINT: String = sl(UiLanguage.EN, "screens.voiceStatus.hint")

internal fun voiceStatusText(view: VoiceStatusView, lang: UiLanguage): String = when (view) {
    is VoiceStatusView.NotInstalled -> sl(lang, "screens.voiceStatus.notInstalled", "size" to view.sizeGb.toString())
    is VoiceStatusView.Installing -> sl(lang, "screens.voiceStatus.installing", "percent" to view.percent.toString())
    is VoiceStatusView.Installed -> sl(lang, if (view.on) "screens.voiceStatus.installedOn" else "screens.voiceStatus.installedOff")
    is VoiceStatusView.HostManaged -> sl(lang, if (view.on) "screens.voiceStatus.hostOn" else "screens.voiceStatus.hostOff")
}

/** The active gateway's voice status, read only (plan Todo 45): no control here changes the gateway's voice. */
@Composable
internal fun VoiceStatusCard(view: VoiceStatusView, modifier: Modifier = Modifier) {
    Column(
        modifier.fillMaxWidth().clip(RoundedCornerShape(6.dp)).background(Zig.card).padding(10.dp).testTag("voice-status"),
        verticalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        Text(sx("screens.voiceStatus.title"), color = Zig.text, fontSize = 15.sp, fontWeight = FontWeight.SemiBold, modifier = Modifier.semantics { heading() })
        Text(voiceStatusText(view, LocalUiLanguage.current), color = Zig.text, fontSize = 13.sp, modifier = Modifier.testTag("voice-status-state"))
        when (view) {
            is VoiceStatusView.Installing -> {
                LinearProgressIndicator(
                    progress = { view.percent / 100f },
                    modifier = Modifier.fillMaxWidth().testTag("voice-install-progress"),
                    color = Zig.accent,
                    trackColor = Zig.neutral,
                )
                Text(view.stage, color = Zig.muted, fontSize = 12.sp, modifier = Modifier.testTag("voice-status-stage"))
            }
            is VoiceStatusView.NotInstalled -> view.failure?.let {
                Text(sx("screens.voiceStatus.lastFailure", "error" to it), color = Zig.warn, fontSize = 12.sp, modifier = Modifier.testTag("voice-status-failure"))
            }
            else -> Unit
        }
        Text(sx("screens.voiceStatus.hint"), color = Zig.muted, fontSize = 12.sp, modifier = Modifier.testTag("voice-status-hint"))
    }
}

/**
 * Plan Todo 22: the active gateway's new version line; the close button hides it until the next connection. An npm
 * install ([VersionNotice.updatable]) also gets the "업데이트" button, which asks for a confirmation first (plan Todo 48).
 * [waiting] inbox questions (the inbox badge) hold that button and show a line with a button to the inbox (2026-10-18).
 */
@Composable
internal fun VersionNoticeBar(
    notice: dev.zigmini.app.VersionNotice,
    dismiss: () -> Unit,
    busy: Boolean = false,
    update: () -> Unit = {},
    modifier: Modifier = Modifier,
    waiting: Int = 0,
    openInbox: () -> Unit = {},
) {
    val lang = LocalUiLanguage.current
    val held = if (notice.updatable) dev.zigmini.core.pendingQuestionsText(waiting, lang) else null
    val dismissLabel = sx("screens.update.dismiss")
    var confirming by remember { mutableStateOf(false) }
    if (confirming) {
        AlertDialog(
            onDismissRequest = { confirming = false },
            title = { Text(sx("screens.update.title")) },
            text = { Text(dev.zigmini.core.updateConfirmText(notice.current, notice.latest, lang), modifier = Modifier.testTag("version-update-confirm-text")) },
            confirmButton = {
                TextButton(onClick = { confirming = false; update() }, modifier = Modifier.testTag("version-update-confirm")) { Text(sx("screens.update.button")) }
            },
            dismissButton = {
                TextButton(onClick = { confirming = false }, modifier = Modifier.testTag("version-update-cancel")) { Text(sx("screens.cancel")) }
            },
        )
    }
    Column(modifier.fillMaxWidth()) {
        Row(Modifier.fillMaxWidth().testTag("version-notice"), verticalAlignment = Alignment.CenterVertically) {
            Text(dev.zigmini.app.versionNoticeText(notice), color = Zig.text, fontSize = 13.sp, modifier = Modifier.weight(1f))
            if (notice.updatable) {
                TextButton(onClick = { confirming = true }, enabled = !busy && held == null, modifier = Modifier.testTag("version-update")) {
                    Text(if (busy) sx("screens.update.busy") else sx("screens.update.button"))
                }
            }
            Text("✕", color = Zig.text, fontSize = 15.sp, modifier = Modifier.padding(start = 8.dp).clickable { dismiss() }.semantics { contentDescription = dismissLabel })
        }
        if (held != null) {
            Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                Text(held, color = Zig.muted, fontSize = 12.sp, modifier = Modifier.weight(1f).testTag("version-update-questions"))
                TextButton(onClick = openInbox, modifier = Modifier.testTag("version-update-open-inbox")) { Text(sx("screens.update.openInbox")) }
            }
        }
    }
}

/** This phone still uses the unencrypted home Wi-Fi port. No close button: the line stays until the phone is enrolled again. */
@Composable
private fun ReenrollBar(open: () -> Unit, modifier: Modifier) {
    Row(modifier.fillMaxWidth().testTag("reenroll"), verticalAlignment = Alignment.CenterVertically) {
        Text(sx("screens.reenroll"), color = Zig.text, fontSize = 13.sp, modifier = Modifier.weight(1f))
        TextButton(onClick = open, modifier = Modifier.testTag("reenroll-open")) { Text(sx("screens.reenroll.button")) }
    }
}

/** A line under a heading of the dialog shows at most this many rows: a goal or a list of names can be long. */
private const val FORCE_LINE_ROWS = 4

/** A hairline at one edge of a scrolling list, drawn only while more of the list lies beyond that edge. */
@Composable
private fun ScrollEdge(more: Boolean) {
    Box(Modifier.fillMaxWidth().height(1.dp).background(if (more) Zig.neutral else Color.Transparent))
}

/**
 * The New session dialog (plan force-rotate-6f7ef2d9, command 2), a Material dialog like the update confirm of
 * [VersionNoticeBar]: the plain confirm, or for a change the gateway holds why it is held and what a forced change moves
 * and stops. The lines scroll and the buttons stay. The dialog's own words before its first heading show in full; the
 * confirm of a held change forces it and shows in the error text color. Until the gateway answers, and for a refusal,
 * only 취소 is offered.
 */
@Composable
internal fun NewSessionDialog(request: NewSessionRequest, confirm: () -> Unit, close: () -> Unit) {
    val lang = LocalUiLanguage.current
    val dialog = remember(request, lang) { newSessionDialog(request.conv, request.preview, lang) }
    val listed = dialog.lines.indexOfFirst { it.heading }
    AlertDialog(
        onDismissRequest = close,
        title = { Text(dialog.title) },
        text = {
            val scroll = rememberScrollState()
            Column {
                ScrollEdge(more = scroll.canScrollBackward)
                Column(
                    Modifier.weight(1f, fill = false).verticalScroll(scroll).testTag("new-session-text"),
                    verticalArrangement = Arrangement.spacedBy(4.dp),
                ) {
                    dialog.lines.forEachIndexed { index, line ->
                        if (line.heading) {
                            Text(line.text, color = Zig.text, fontWeight = FontWeight.SemiBold, modifier = Modifier.padding(top = 8.dp).semantics { heading() })
                        } else {
                            Text(line.text, maxLines = if (listed in 0..index) FORCE_LINE_ROWS else Int.MAX_VALUE, overflow = TextOverflow.Ellipsis)
                        }
                    }
                }
                ScrollEdge(more = scroll.canScrollForward)
            }
        },
        confirmButton = {
            dialog.confirm?.let { label ->
                TextButton(onClick = confirm, modifier = Modifier.testTag("new-session-confirm")) {
                    Text(label, color = if (dialog.danger) Zig.errorText else Color.Unspecified)
                }
            }
        },
        dismissButton = { TextButton(onClick = close, modifier = Modifier.testTag("new-session-cancel")) { Text(dialog.cancel) } },
    )
}

/** The "새 앱 버전" row: the served version, the unknown-sources hint and the download button. */
@Composable
internal fun AppUpdateBar(versionName: String, busy: Boolean, download: () -> Unit, modifier: Modifier = Modifier) {
    Row(modifier.fillMaxWidth().testTag("app-update"), verticalAlignment = Alignment.CenterVertically) {
        Column(Modifier.weight(1f)) {
            Text(sx("screens.appUpdate.version", "version" to versionName), color = Zig.text, fontSize = 13.sp, modifier = Modifier.testTag("app-update-version"))
            Text(sx("screens.appUpdate.permission"), color = Zig.muted, fontSize = 12.sp)
        }
        TextButton(onClick = download, enabled = !busy, modifier = Modifier.testTag("app-update-download")) { Text(sx("screens.appUpdate.download")) }
    }
}

/** A notice row with a close button; a failed-request notice also shows its time and repeat count (patch 50). */
@Composable
internal fun NoticeBar(text: String, state: UiState, dismiss: () -> Unit, modifier: Modifier = Modifier) {
    val meta = if (state.errorNotice == text && state.errorNoticeAt > 0) {
        val time = java.text.SimpleDateFormat("HH:mm:ss", java.util.Locale.KOREA).format(java.util.Date(state.errorNoticeAt))
        if (state.errorNoticeCount > 1) sx("screens.notice.repeat", "time" to time, "count" to state.errorNoticeCount.toString()) else time
    } else null
    val dismissLabel = sx("screens.notice.dismiss")
    Row(modifier.fillMaxWidth().clickable { dismiss() }.testTag("notice"), verticalAlignment = Alignment.CenterVertically) {
        Text(if (meta == null) text else "$text ($meta)", color = Zig.errorText, fontSize = 13.sp, modifier = Modifier.weight(1f))
        Text("✕", color = Zig.errorText, fontSize = 15.sp, modifier = Modifier.padding(start = 8.dp).semantics { contentDescription = dismissLabel })
    }
}
