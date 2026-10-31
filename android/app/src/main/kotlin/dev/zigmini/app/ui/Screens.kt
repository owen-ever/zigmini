package dev.zigmini.app.ui

import androidx.compose.foundation.ExperimentalFoundationApi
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
import dev.zigmini.core.SlashCommand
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
import androidx.compose.ui.platform.ClipEntry
import androidx.compose.ui.platform.LocalClipboard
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
import dev.zigmini.app.MAX_ATTACHMENTS
import dev.zigmini.app.Screen
import dev.zigmini.app.UiState
import dev.zigmini.core.ActionAnswer
import dev.zigmini.core.agentDisplayName
import dev.zigmini.core.ActionRequest
import dev.zigmini.core.ActivityState
import dev.zigmini.core.ChatItem
import dev.zigmini.core.MessageReference
import dev.zigmini.core.TurnStats
import dev.zigmini.core.turnStatsDescription
import dev.zigmini.core.turnStatsLine
import dev.zigmini.core.reference
import dev.zigmini.core.GatewaySocket
import dev.zigmini.core.Question
import dev.zigmini.core.QuestionAnswer
import dev.zigmini.core.QuestionOption
import dev.zigmini.core.optionLabel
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
import androidx.compose.ui.text.style.TextOverflow
import dev.zigmini.core.CardGate
import dev.zigmini.core.DecisionAnswerRequest
import dev.zigmini.core.DecisionDraft
import dev.zigmini.core.DecisionFailure
import dev.zigmini.core.DecisionInfo
import dev.zigmini.core.ContextMessage
import dev.zigmini.core.sourceContext
import dev.zigmini.core.DecisionResponse
import dev.zigmini.core.DecisionView
import dev.zigmini.core.InboxState
import dev.zigmini.core.MAIN_CONV
import dev.zigmini.core.accepts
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
    val selectGateway: (String) -> Unit = {},
    val removeGateway: (String) -> Unit = {},
    /** Shows the connection screen (gateway list) over the chat, or the chat again. */
    val setGatewaysOpen: (Boolean) -> Unit = {},
    val refresh: () -> Unit = {},
    val send: (String) -> Boolean = { true },
    val sendWithImages: (String, () -> Unit) -> Unit = { _, onSent -> onSent() },
    val pickImages: () -> Unit = {},
    val removeAttachment: (String) -> Unit = {},
    val interrupt: () -> Unit = {},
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
)

@Composable
fun ZigApp(state: UiState, actions: AppActions) {
    androidx.compose.runtime.CompositionLocalProvider(LocalProfile provides profileLook(state)) {
        Box(Modifier.fillMaxSize().background(Zig.bg).safeDrawingPadding()) {
            when (state.screen) {
                Screen.Loading -> Text("게이트웨이 확인 중…", color = Zig.muted, modifier = Modifier.align(Alignment.Center))
                Screen.Pairing -> PairingScreen(state, actions)
                Screen.Chat -> ChatSurface(state, actions)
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
    if (versionOpen) {
        BackHandler { versionOpen = false }
        Column(Modifier.fillMaxSize().testTag("app-version")) {
            Row(
                Modifier.fillMaxWidth().padding(12.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.SpaceBetween,
            ) {
                Text("앱 버전", color = Zig.text, fontSize = 20.sp, fontWeight = FontWeight.Bold, modifier = Modifier.semantics { heading() })
                PillButton("닫기", Zig.neutral, modifier = Modifier.testTag("app-version-close")) { versionOpen = false }
            }
            Box(Modifier.fillMaxWidth().height(1.dp).background(Zig.deep))
            Column(
                Modifier.padding(12.dp).fillMaxWidth().clip(RoundedCornerShape(6.dp)).background(Zig.card).padding(12.dp),
                verticalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                Text("버전 이름", color = Zig.muted, fontSize = 12.sp)
                Text(BuildConfig.VERSION_NAME, color = Zig.text, fontSize = 15.sp, modifier = Modifier.testTag("app-version-name"))
                Text("버전 코드", color = Zig.muted, fontSize = 12.sp)
                Text(BuildConfig.VERSION_CODE.toString(), color = Zig.text, fontSize = 15.sp, modifier = Modifier.testTag("app-version-code"))
            }
        }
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
                Text(description, fontSize = 12.sp, color = Color.White.copy(alpha = 0.85f))
            }
        }
        trailing?.invoke(this)
    }
}

/** The small outlined label beside a message name, also used for an inbox item's kind and state. */
@Composable
private fun OutlineTag(text: String, color: Color = Zig.muted, modifier: Modifier = Modifier) {
    Text(text, color = color, fontSize = 11.sp, modifier = modifier.border(1.dp, Zig.neutral, RoundedCornerShape(4.dp)).padding(horizontal = 4.dp))
}

/** A choice that can only be read: the option and its description in the tag outline, never a button. */
@Composable
private fun ChoiceTag(label: String, description: String? = null, modifier: Modifier = Modifier) {
    Column(modifier.border(1.dp, Zig.neutral, RoundedCornerShape(4.dp)).padding(horizontal = 8.dp, vertical = 2.dp)) {
        Text(label, color = Zig.muted, fontSize = 13.sp)
        if (!description.isNullOrBlank()) Text(description, color = Zig.muted, fontSize = 12.sp)
    }
}

@Composable
private fun fieldColors() = OutlinedTextFieldDefaults.colors(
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
        Text("앱 버전", color = Zig.muted, fontSize = 12.sp)
        Text(
            "${BuildConfig.VERSION_NAME} (${BuildConfig.VERSION_CODE})", color = Zig.text, fontSize = 15.sp,
            modifier = Modifier.testTag("gateways-app-version"),
        )
        Text("게이트웨이 버전", color = Zig.muted, fontSize = 12.sp)
        Text(gatewayVersion ?: "알 수 없음", color = Zig.text, fontSize = 15.sp, modifier = Modifier.testTag("gateways-gateway-version"))
    }
}

@Composable
fun PairingScreen(state: UiState, actions: AppActions) {
    var server by rememberSaveable(state.serverUrl) { mutableStateOf(state.serverUrl) }
    var token by rememberSaveable { mutableStateOf("") }
    var removing by rememberSaveable { mutableStateOf<String?>(null) }
    val pairing = state.pairing
    Column(
        Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(24.dp),
        verticalArrangement = Arrangement.Center,
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Box(Modifier.size(56.dp).clip(RoundedCornerShape(18.dp)).background(Zig.accent), contentAlignment = Alignment.Center) {
            Text("Z", color = Color.White, fontSize = 24.sp, fontWeight = FontWeight.ExtraBold)
        }
        Spacer(Modifier.height(16.dp))
        Text(if (state.gateways.isEmpty()) "이 기기를 등록해야 합니다" else "게이트웨이", color = Zig.text, fontSize = 20.sp, fontWeight = FontWeight.Bold)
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
                    agentDisplayName(entry.name), Modifier.testTag("gateway-avatar-${entry.gatewayId}"), size = 32,
                )
                Column(Modifier.weight(1f)) {
                    Text(entry.name ?: entry.baseUrl, color = Zig.text, fontSize = 15.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
                    Text(if (active) "사용 중 · ${entry.baseUrl}" else entry.baseUrl, color = Zig.muted, fontSize = 12.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
                }
                if (!active) PillButton("선택", Zig.accent, enabled = !state.busy, modifier = Modifier.testTag("select-${entry.gatewayId}")) { actions.selectGateway(entry.gatewayId) }
                if (removing == entry.gatewayId) {
                    PillButton("삭제 확인", Zig.danger, modifier = Modifier.testTag("confirm-remove-${entry.gatewayId}")) {
                        removing = null
                        actions.removeGateway(entry.gatewayId)
                    }
                } else PillButton("삭제", Zig.neutral, modifier = Modifier.testTag("remove-${entry.gatewayId}")) { removing = entry.gatewayId }
            }
        }
        Spacer(Modifier.height(16.dp))
        PillButton("QR로 등록", Zig.accent, enabled = !state.busy, modifier = Modifier.fillMaxWidth().testTag("scan")) { actions.scanQr() }
        Spacer(Modifier.height(16.dp))
        Text("또는 맥의 기기 등록 화면에 보이는 주소와 등록 토큰을 넣으세요.", color = Zig.muted, fontSize = 13.sp)
        Spacer(Modifier.height(8.dp))
        OutlinedTextField(
            value = server,
            onValueChange = { server = it },
            label = { Text("게이트웨이 주소") },
            singleLine = true,
            colors = fieldColors(),
            modifier = Modifier.fillMaxWidth().testTag("server"),
        )
        Spacer(Modifier.height(8.dp))
        OutlinedTextField(
            value = token,
            onValueChange = { token = it },
            label = { Text("등록 토큰 붙여 넣기") },
            singleLine = true,
            colors = fieldColors(),
            modifier = Modifier.fillMaxWidth().testTag("token"),
        )
        Spacer(Modifier.height(8.dp))
        PillButton(
            "등록",
            Zig.neutral,
            enabled = !state.busy && token.isNotBlank() && (server.isNotBlank() || token.trim().startsWith("zigmini://")),
            modifier = Modifier.fillMaxWidth().testTag("enroll"),
        ) { actions.addGateway(server, token) }
        if (pairing?.state == "pending") {
            Spacer(Modifier.height(16.dp))
            Text("맥의 웹 지그미니 화면에 뜬 요청을 30초 안에 승인해 주세요. 같은 번호인지 확인하세요.", color = Zig.muted, fontSize = 15.sp)
            Spacer(Modifier.height(16.dp))
            Text(pairing.code.orEmpty(), color = Zig.warn, fontSize = 44.sp, fontWeight = FontWeight.ExtraBold, letterSpacing = 8.sp, modifier = Modifier.testTag("code"))
            pairing.msLeft?.let { Text("남은 시간 약 ${(it + 999) / 1000}초 · ${pairing.name.orEmpty()}", color = Zig.muted, fontSize = 13.sp) }
        } else state.pairingMessage?.let {
            Spacer(Modifier.height(16.dp))
            Text(it, color = Zig.muted, fontSize = 15.sp)
        }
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
            PillButton("매뉴얼", Zig.accent, modifier = Modifier.fillMaxWidth().testTag("gateways-manual")) { actions.openManual(ManualLang.Ko) }
            Spacer(Modifier.height(16.dp))
            PillButton("보안 허용 값", Zig.neutral, modifier = Modifier.fillMaxWidth().testTag("gateways-security-allowed")) { actions.openAllowedValues() }
            Spacer(Modifier.height(16.dp))
            PillButton("닫기", Zig.neutral, modifier = Modifier.fillMaxWidth().testTag("close-gateways")) { actions.setGatewaysOpen(false) }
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
    val setDraft = { value: TextFieldValue ->
        if (value.text != draft.text) {
            menu.index = 0
            menu.dismissed = false
        }
        draft = value
    }
    val query = if (state.references.isEmpty()) slashQuery(draft.text) else null
    val menuOpen = query != null && !menu.dismissed
    val commands = remember(state.commands, query) { if (query == null) emptyList() else filterCommands(state.commands.orEmpty(), query) }
    val active = if (commands.isEmpty()) -1 else menu.index.coerceIn(0, commands.lastIndex)
    val pick = { command: SlashCommand ->
        val text = commandInsertText(command)
        setDraft(TextFieldValue(text, TextRange(text.length)))
    }
    val onKey = { event: KeyEvent ->
        if (!menuOpen) {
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
    // The message list keeps its scroll position while the work status screen stands in for it.
    val messages = rememberSaveableStateHolder()
    Column(Modifier.fillMaxSize()) {
        ChatHeader(state, actions, inboxButton, onVersion)
        if (state.statusOpen) {
            BackHandler { actions.setStatusOpen(false) }
            StatusGatewayList(state, actions.selectGateway)
            WorkStatusPanel(state.workStatus, Modifier.weight(1f), onDismiss = actions.dismissWorkSlot, userMessageSignal = state.userMessageSignal, userName = state.nickname)
            return@Column
        }
        Box(Modifier.weight(1f).fillMaxWidth()) {
            messages.SaveableStateProvider("messages") {
                MessageList(state.chat.items, state.hasOlder, state.serverUrl, actions, state.focusAction, state.inbox, state.security, online = state.connection == GatewaySocket.State.OPEN, referencesEnabled = !state.sendingImages)
            }
            if (state.memoOpen) {
                BackHandler { actions.setMemoOpen(false) }
                MemoPanel(state, actions, Modifier.matchParentSize())
            }
            if (menuOpen) {
                SlashMenu(state, commands, active, onHighlight = { menu.index = it }, onPick = pick, retry = actions.loadCommands, modifier = Modifier.align(Alignment.BottomCenter))
            }
        }
        state.versionNotice?.let {
            VersionNoticeBar(it, actions.dismissVersionNotice, state.updateBusy, actions.updateGateway, Modifier.padding(horizontal = 16.dp, vertical = 4.dp),
                waiting = state.confirmationBadge, openInbox = { actions.setInboxOpen(true) })
        }
        state.updateLine?.let { Text(it, color = Zig.text, fontSize = 13.sp, modifier = Modifier.padding(horizontal = 16.dp, vertical = 4.dp).fillMaxWidth().testTag("update-line")) }
        state.notice?.let { NoticeBar(it, state, actions.dismissNotice, Modifier.padding(horizontal = 16.dp, vertical = 4.dp)) }
        val bottom = chatBottomRowsOf(state.memoOpen, state.appUpdate != null)
        if (bottom.appUpdate) state.appUpdate?.let { AppUpdateBar(it.versionName, state.appDownloadBusy, actions.downloadApp, Modifier.padding(horizontal = 16.dp, vertical = 4.dp)) }
        if (bottom.composer) Composer(state, actions, draft, setDraft, onKey)
    }
}

private val SOURCE_LABELS = mapOf("skill" to "스킬", "extension" to "명령", "prompt" to "템플릿")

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
        modifier.fillMaxWidth().padding(horizontal = 12.dp).heightIn(max = 280.dp).clip(RoundedCornerShape(8.dp)).background(Zig.card)
            .border(1.dp, Zig.neutral, RoundedCornerShape(8.dp)).padding(4.dp).testTag("slash-menu"),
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
            failed != null -> "엔진 명령과 스킬을 불러오지 못했습니다. $failed"
            state.commands == null -> "엔진 명령과 스킬을 불러오는 중…"
            items.isEmpty() -> "맞는 명령이나 스킬이 없습니다."
            else -> return@Column
        }
        Row(Modifier.padding(horizontal = 10.dp, vertical = 7.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Text(note, color = Zig.muted, fontSize = 12.sp, lineHeight = 17.sp, modifier = Modifier.weight(1f).semantics { liveRegion = LiveRegionMode.Polite }.testTag("slash-note"))
            if (failed != null) PillButton("다시 시도", Zig.neutral, modifier = Modifier.testTag("slash-retry"), onClick = retry)
        }
    }
}

@Composable
private fun SlashRow(command: SlashCommand, active: Boolean, pick: () -> Unit) {
    Row(
        Modifier.fillMaxWidth().clip(RoundedCornerShape(6.dp)).background(if (active) Zig.highlight else Color.Transparent)
            .clickable(onClick = pick).padding(horizontal = 10.dp, vertical = 7.dp).semantics { selected = active }.testTag("slash-item"),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        Text(
            "/${command.name}",
            color = Zig.text,
            fontFamily = FontFamily.Monospace,
            fontSize = 13.sp,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
            modifier = Modifier.widthIn(max = 200.dp),
        )
        Text(command.description, color = Zig.muted, fontSize = 12.sp, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
        OutlineTag(SOURCE_LABELS[command.source] ?: command.source)
    }
}

@Composable
private fun ChatHeader(state: UiState, actions: AppActions, inboxButton: FocusRequester, onVersion: () -> Unit) {
    val connected = state.connection == GatewaySocket.State.OPEN && state.chat.omo == "ready"
    val status = when {
        state.connection != GatewaySocket.State.OPEN -> "게이트웨이 재연결 중"
        state.chat.omo != "ready" -> "엔진 끊김"
        else -> when (state.activity?.state) {
            ActivityState.Busy, ActivityState.Idle -> "엔진 연결됨"
            // The gateway has not said what this conversation is doing: no snapshot yet, a recovery in progress, or an older gateway.
            ActivityState.Unknown, null -> "작업 상태 확인 중"
        }
    }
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
                            onClick(label = "게이트웨이 연결 관리") { actions.setGatewaysOpen(true); true }
                            onLongClick(label = "앱 버전 보기") { onVersion(); true }
                        }
                        .testTag("connection-status").padding(horizontal = 8.dp, vertical = 2.dp),
                )
            }
        },
        inbox = { InboxButton(state.confirmationBadge, inboxButton) { actions.setInboxOpen(true) } },
        model = models?.let { info -> @Composable { ModelPicker(info, state.switchingModel, actions.setModel) } },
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
        if (enabled) "음성 답변 켜짐" else "음성 답변 꺼짐",
        modifier = Modifier.testTag("tts"),
        onClick = toggle,
    )
}

/** 확인함 with the server's pending + needs_review count; it never opens by itself. */
@Composable
private fun InboxButton(count: Int, focus: FocusRequester, open: () -> Unit) {
    val description = if (count > 0) "확인함, 확인 필요 ${count}건" else "확인함"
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
private fun filledIcon(name: String, path: String): ImageVector =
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

private val PROVIDER_LABELS = mapOf("anthropic-subscription" to "Claude", "chatgpt-subscription" to "GPT")

/** The omo model in use; tapping lists what omo offers, grouped by provider, and switches on pick. */
@Composable
private fun ModelPicker(info: ModelInfo, switching: Boolean, pick: (ModelChoice) -> Unit) {
    var open by remember { mutableStateOf(false) }
    Box {
        PillButton(
            when {
                switching -> "바꾸는 중…"
                // Held until the next message compacts the context; the current model still answers.
                info.pending != null -> "${info.current?.name ?: "모델"} → ${info.pending?.name} (다음 메시지 때 압축 뒤)"
                else -> info.current?.name ?: "모델"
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
        Box(
            Modifier.matchParentSize()
                .clickable(role = Role.Button, onClick = onToggleStatus)
                .semantics {
                    contentDescription = if (statusOpen) "채팅으로 돌아가기" else "작업 상태 보기"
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
    hasOlder: Boolean,
    serverUrl: String,
    actions: AppActions,
    focusKey: String?,
    inbox: InboxState,
    security: dev.zigmini.core.SecurityHolds,
    online: Boolean,
    referencesEnabled: Boolean,
) {
    val list = rememberLazyListState()
    val scope = rememberCoroutineScope()
    val last = items.lastOrNull()
    val lastLength = (last as? ChatItem.Bot)?.text?.length ?: 0
    // Saved with the chat, so coming back from the inbox keeps the position unless something new arrived meanwhile.
    var shownSize by rememberSaveable { mutableIntStateOf(-1) }
    var shownLength by rememberSaveable { mutableIntStateOf(-1) }
    val focusing by rememberUpdatedState(focusKey != null)
    LaunchedEffect(items.size, lastLength) {
        if (items.isEmpty() || focusing || (items.size == shownSize && lastLength == shownLength)) return@LaunchedEffect
        val visible = list.layoutInfo.visibleItemsInfo.lastOrNull()?.index ?: -1
        if (shownSize < 0 || visible >= items.size - 3 || visible < 0) list.toBottom(items.size)
        shownSize = items.size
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
                is ChatItem.User -> MessageRow(profile.userName, user, clock(item.ts), if (item.voice) "음성" else null, reference = item.reference(), referencesEnabled = referencesEnabled, onReference = actions.addReference, messageKey = item.key, read = item.key == readKey) {
                    item.references.forEach { ReferenceTag(it, Modifier.testTag("sent-reference-${it.seq}")) }
                    if (item.images.isNotEmpty()) UserImages(item.images, serverUrl)
                    if (item.images.isEmpty() || item.text.isNotBlank()) CopyOnSelect { Text(item.text, color = Zig.text, fontSize = 15.sp, lineHeight = 22.sp) }
                }
                is ChatItem.Bot -> if (item.precomment) MessageRow(profile.agentName, agent, clock(item.ts), "안내", nameColor = Zig.botName, messageKey = item.key) {
                    Text(item.text, color = Zig.muted, fontSize = 13.sp, lineHeight = 19.sp, modifier = Modifier.testTag("precomment-${item.key}"))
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
                is ChatItem.Action -> MessageRow(profile.agentName, agent, clock(item.ts), if (item.request.permission) "권한 요청" else "질문", nameColor = Zig.botName) {
                    ActionCard(item, inbox, online, actions)
                }
            }
        }
    }
    Column(Modifier.align(Alignment.BottomEnd).padding(end = 12.dp, bottom = 12.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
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
                if (target != null) list.scrollToItem(target) else list.toBottom(items.size)
            }
        }, onDoubleClick = { scope.launch { list.toBottom(items.size) } })
    }
    }
}

/** Improvement 183: the completed answer's statistics, small and outside the selectable answer text; unknown values are left out. */
@Composable
private fun AnswerStats(key: String, stats: TurnStats) {
    val line = turnStatsLine(stats) ?: return
    val spoken = turnStatsDescription(stats) ?: line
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
private fun MessageRow(
    name: String, avatar: @Composable () -> Unit, time: String, tag: String?, nameColor: Color = Zig.text,
    reference: MessageReference? = null, referencesEnabled: Boolean = true, onReference: (Long) -> Unit = {},
    messageKey: String = "", read: Boolean = false, body: @Composable () -> Unit,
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
                if (read) Text("읽음", color = Zig.muted, fontSize = 11.sp, modifier = Modifier.testTag("read-$messageKey"))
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

private fun MessageReference.roleLabel(agentName: String) = if (role == "user") "나" else agentName

@Composable
private fun ReferenceTag(reference: MessageReference, modifier: Modifier = Modifier, enabled: Boolean = true, remove: (() -> Unit)? = null) {
    Row(modifier.fillMaxWidth().padding(vertical = 2.dp).border(1.dp, Zig.neutral, RoundedCornerShape(4.dp))
        .background(Zig.card, RoundedCornerShape(4.dp)).padding(8.dp),
        horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
        Text("${reference.roleLabel(LocalProfile.current.agentName)}: ${reference.preview}", color = Zig.text, fontSize = 13.sp, lineHeight = 19.sp,
            modifier = Modifier.weight(1f), maxLines = 1, overflow = TextOverflow.Ellipsis)
        if (remove != null) PillButton("제거", Zig.neutral, enabled = enabled,
            modifier = Modifier.testTag("reference-remove-${reference.seq}").semantics {
                contentDescription = "참조 제거: ${reference.preview}"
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
        Text(if (item.source == "answer") "보안검사 결과 (확인함 답)" else "보안검사 결과", color = Zig.text, fontSize = 14.sp)
        for (v in item.values) Text("${v.label}  ${v.value}  (${v.line}줄 ${v.column}칸)", color = Zig.text, fontSize = 13.sp)
        val resolved = item.resolved
        if (resolved != null) Text(resolved, color = Zig.muted, fontSize = 13.sp)
        else {
            Text("이 값들을 노출해도 되겠습니까? 보내기를 누르면 원래 메시지를 그대로 엔진에 보냅니다.", color = Zig.muted, fontSize = 13.sp)
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Text("게이트웨이 업데이트 후 상태를 확인하세요.", color = Zig.muted, fontSize = 13.sp)
                PillButton("상태 확인", Zig.neutral, enabled = online) { actions.reloadSecurity() }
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
            Text(req.title.ifBlank { "확인 요청" }, color = Zig.text, fontWeight = FontWeight.Bold)
            if (req.detail.isNotBlank()) {
                Text(req.detail, color = Zig.text, fontFamily = FontFamily.Monospace, fontSize = 13.sp, modifier = Modifier.fillMaxWidth().clip(RoundedCornerShape(4.dp)).background(Zig.deep).padding(8.dp))
            }
            val kind = if (req.permission) "권한" else if (req.method == "question") "질문" else req.method
            Text("${req.deadlineAt?.let { "기한 ${clock(it)}" } ?: "기한 없음"} · $kind", color = Zig.muted, fontSize = 12.sp)
            when {
                answering != null -> {
                    val decision = answering.decision
                    CardState(cardState(decision, inbox))
                    // A replaced question is answered on its replacement's own card, never here.
                    if (!decision.unresolved) decision.supersededBy?.let(inbox::decision)?.let { replacement ->
                        TextButton(onClick = { actions.openOriginal(replacement) }, modifier = Modifier.testTag("card-replacement")) {
                            Text("새 질문 보기", color = Zig.botName, fontSize = 14.sp, fontWeight = FontWeight.SemiBold)
                        }
                    }
                    DecisionBody(answering, actions, inChat = true)
                }
                // The gateway has not confirmed this decision yet (B5): the question reads as asked and nothing can be sent.
                decisionId != null -> {
                    val failed = decisionId in inbox.detailFailures
                    CardState(if (failed) "질문 상태를 불러오지 못했습니다. 다시 시도해 주세요." else "확인 중…", if (failed) Zig.errorText else Zig.muted)
                    if (failed) PillButton("다시 시도", Zig.neutral, enabled = online, modifier = Modifier.testTag("card-retry")) { actions.retryDecisionDetail(decisionId) }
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

private fun cardState(decision: DecisionInfo, inbox: InboxState): String = when {
    inbox.isSubmitting(decision) -> "보내는 중…"
    decision.unresolved -> waitReason(decision)
    decision.status == "delivered" -> "답변을 전달했습니다."
    decision.supersededBy != null -> "질문이 바뀌어 새 질문으로 대체됐습니다. 새 카드에서 답해 주세요."
    else -> "${decision.reason?.let { REASON_LABELS[it] ?: it } ?: "요청이 종료됐습니다"}. 더 이상 답할 수 없습니다."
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
                PillButton(optionLabel(option), color, enabled = enabled) { answer(ActionAnswer.Value(req.actionId, option)) }
            }
            PillButton("취소", Zig.neutral, enabled = enabled) { answer(ActionAnswer.Cancel(req.actionId)) }
        }
        "confirm" -> Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            PillButton("예", Zig.ok, enabled = enabled) { answer(ActionAnswer.Confirm(req.actionId, true)) }
            PillButton("아니오", Zig.danger, enabled = enabled) { answer(ActionAnswer.Confirm(req.actionId, false)) }
        }
        else -> {
            var value by rememberSaveable(req.actionId) { mutableStateOf("") }
            OutlinedTextField(value, { value = it }, enabled = enabled, colors = fieldColors(), minLines = if (req.method == "editor") 4 else 1, modifier = Modifier.fillMaxWidth())
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                PillButton("보내기", Zig.ok, enabled = enabled) { answer(ActionAnswer.Value(req.actionId, value)) }
                PillButton("취소", Zig.neutral, enabled = enabled) { answer(ActionAnswer.Cancel(req.actionId)) }
            }
        }
    }
    if (!enabled) Text("보내는 중…", color = Zig.muted, fontSize = 13.sp, modifier = Modifier.semantics { liveRegion = LiveRegionMode.Polite }.testTag("card-gate"))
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
            DecisionResponse.Deferred, null -> Unit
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
        PillButton("보내기", Zig.ok, enabled = enabled) {
            val answers = draft.answers(req)
            val comment = draft.comment.trim()
            if (answers.isNotEmpty() || comment.isNotBlank()) answer(ActionAnswer.Questions(req.actionId, answers, comment))
        }
        PillButton("취소", Zig.neutral, enabled = enabled) { answer(ActionAnswer.Cancel(req.actionId)) }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun QuestionFields(req: ActionRequest, draft: AnswerDraft, enabled: Boolean) {
    for (q in req.questions) {
        Text(questionHeader(q), color = Zig.text, fontSize = 14.sp, fontWeight = FontWeight.SemiBold, style = DecisionParagraphStyle)
        FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            for (option in q.options) {
                val chosen = draft.picked[q.id].orEmpty()
                val on = option.label in chosen
                PillButton(option.label, if (on) Zig.accent else Zig.neutral, enabled = enabled, description = option.description, modifier = Modifier.semantics { selected = on }.testTag("answer-choice")) {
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
            enabled = enabled,
            placeholder = { Text("직접 입력 (선택)") },
            singleLine = true,
            colors = fieldColors(),
            modifier = Modifier.fillMaxWidth().testTag("question-text"),
        )
    }
    OutlinedTextField(
        draft.comment,
        { draft.comment = it },
        enabled = enabled,
        placeholder = { Text("덧붙일 말 (선택)") },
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

private val PRIMARY_LABELS = mapOf("answer" to "답변 보내기", "resume" to "답변하고 이어가기", "request_permission" to "새 승인 요청", "recheck" to "현재 상황 확인")
private val BINDING_LABELS = mapOf("live" to "답 기다리는 중", "expired" to "기한 만료", "closed" to "요청 종료", "unknown" to "상태 불명")
private val WORK_STATUS_LABELS = mapOf(
    "submitted" to "접수됨", "running" to "실행 중", "waiting" to "대기 중", "waiting_input" to "답변 기다리는 중",
    "completed" to "완료", "failed" to "실패", "cancelled" to "취소됨", "unknown" to "상태 불명",
)
private val ROUTE_LABELS = mapOf("live_response" to "실행 중인 요청에 바로 전달합니다", "follow_up_command" to "후속 지시로 전달합니다")
private val REASON_LABELS = mapOf(
    "receipt_unknown" to "전달 확인을 받지 못했습니다",
    "user_deferred" to "나중에 답하기로 미뤘습니다",
    "user_cancelled" to "확인함에서 삭제해 질문을 취소했습니다",
    "user_dismissed" to "확인함에서 삭제했습니다",
    "source_changed" to "질문 내용이 바뀌었습니다",
    "recheck_incomplete" to "재확인 결과가 아직 오지 않았습니다",
    "engine_wait_closed" to "원래 요청이 답 없이 끝났습니다",
    "engine_wait_cancelled" to "원래 요청이 취소됐습니다",
    "request_missing" to "원래 요청을 찾을 수 없습니다",
    "owner_disconnected" to "담당 세션 연결이 끊겼습니다",
    "owner_unknown" to "지금 담당을 확인할 수 없습니다",
    "binding_unknown" to "원래 요청 상태를 알 수 없습니다",
    "timeout" to "기한이 지났습니다",
    "report_only" to "현재 담당이 다시 낸 질문입니다",
    "main_released" to "답을 기다리는 질문입니다",
    "context_changed" to "질문 이후 새 지시가 추가됐습니다",
    "recheck_requested" to "현재 상황 확인을 요청했습니다",
    "request_permission_requested" to "새 승인 요청을 보냈습니다",
    "command_pending" to "후속 지시를 보내는 중입니다",
)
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
            Box(
                Modifier.size(40.dp).clip(CircleShape).focusRequester(back)
                    .clickable(onClickLabel = "확인함 닫기", role = Role.Button, onClick = close)
                    .semantics { contentDescription = "뒤로" }.testTag("inbox-back"),
                contentAlignment = Alignment.Center,
            ) { Icon(ArrowLeft, contentDescription = null, tint = Zig.text, modifier = Modifier.size(22.dp)) }
            Column(Modifier.weight(1f)) {
                Text("확인함", color = Zig.text, fontSize = 20.sp, fontWeight = FontWeight.Bold, modifier = Modifier.semantics { heading() })
                inbox.counters?.let { Text("확인 필요 ${state.confirmationBadge} · 전달 중 ${it.submitted}", color = Zig.muted, fontSize = 12.sp) }
            }
        }
        Box(Modifier.fillMaxWidth().height(1.dp).background(Zig.deep))
        InboxStatus(state, online, actions)
        if (state.security.loading) Text("보안 확인 상태를 불러오는 중…", color = Zig.muted, fontSize = 13.sp)
        state.security.error?.let {
            Text(it, color = Zig.errorText, fontSize = 13.sp)
            PillButton("상태 확인", Zig.neutral, enabled = online, modifier = Modifier.testTag("security-inbox-retry")) { actions.reloadSecurity() }
        }
        val list = rememberLazyListState()
        val focus = state.inboxFocus
        LaunchedEffect(focus, inbox.sorted, inbox.loaded) {
            if (focus == null) return@LaunchedEffect
            val index = inbox.sorted.indexOfFirst { it.originalActionId == focus || it.id == focus }
            if (index >= 0) list.scrollToItem(index)
            // A question already answered elsewhere is no longer listed: the inbox just stays at its top.
            if (index >= 0 || inbox.loaded) actions.inboxFocusHandled()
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
                        if (state.inboxLoading) "불러오는 중…" else "더 보기",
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
    val (text, tag) = when {
        !online -> "게이트웨이 연결이 끊겼습니다. 목록은 마지막으로 받은 내용이고, 답변은 다시 연결된 뒤에 보낼 수 있습니다." to "inbox-offline"
        error != null -> "목록을 불러오지 못했습니다. $error" to "inbox-error"
        state.inboxLoading && !state.inbox.loaded -> "불러오는 중…" to "inbox-loading"
        else -> return
    }
    Row(
        Modifier.padding(start = 12.dp, end = 12.dp, top = 12.dp).fillMaxWidth().clip(RoundedCornerShape(6.dp)).background(Zig.deep).padding(10.dp).testTag(tag),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        Text(
            text,
            color = if (tag == "inbox-loading") Zig.muted else Zig.errorText,
            fontSize = 13.sp,
            lineHeight = 19.sp,
            modifier = Modifier.weight(1f).semantics { liveRegion = LiveRegionMode.Polite },
        )
        if (tag == "inbox-error") PillButton("다시 시도", Zig.neutral, modifier = Modifier.testTag("inbox-retry")) { actions.reloadDecisions() }
    }
}

@Composable
private fun InboxEmpty() {
    Column(
        Modifier.fillMaxWidth().padding(horizontal = 24.dp, vertical = 48.dp).testTag("inbox-empty"),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        Text("답을 기다리는 항목이 없습니다.", color = Zig.text, fontSize = 15.sp, fontWeight = FontWeight.SemiBold)
        Text("지난 답변은 원래 대화 기록에서 볼 수 있습니다.", color = Zig.muted, fontSize = 13.sp)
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
        Text(workLabel(decision), color = Zig.botName, fontSize = 13.sp, fontWeight = FontWeight.SemiBold)
        Text(req.title.ifBlank { if (decision.permission) "권한 요청" else "질문" }, color = Zig.text, fontSize = 16.sp, fontWeight = FontWeight.Bold)
        if (req.detail.isNotBlank()) DetailText(req.detail)
        SourceContext(decision.sourceContext())
        timesLabel(decision).takeIf { it.isNotEmpty() }?.let { Text(it, color = Zig.muted, fontSize = 12.sp) }
        Text(waitReason(decision), color = Zig.text, fontSize = 13.sp, lineHeight = 19.sp, style = DecisionParagraphStyle)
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
        PillButton(
            "삭제",
            Zig.neutral,
            enabled = online && !busy,
            modifier = Modifier.semantics { contentDescription = "확인함에서 삭제" }.testTag("decision-dismiss"),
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
            if (cancels) "아직 답을 기다리는 질문입니다. 지우면 질문을 낸 작업에 취소로 전달되고, 그 작업은 답 없이 진행하거나 멈출 수 있습니다."
            else "확인함에서 지웁니다. 질문과 답변 기록은 남습니다.",
            color = Zig.text,
            fontSize = 13.sp,
            lineHeight = 19.sp,
            style = DecisionParagraphStyle,
        )
        FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            PillButton(
                if (busy) "지우는 중…" else if (cancels) "질문 취소하고 삭제" else "삭제",
                Zig.danger,
                enabled = online && !busy,
                modifier = Modifier.testTag("decision-dismiss-yes"),
            ) { actions.dismissDecision(decision.id) }
            PillButton("그대로 두기", Zig.neutral, enabled = !busy, modifier = Modifier.testTag("decision-dismiss-no")) { confirming = false }
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun DecisionTags(decision: DecisionInfo, busy: Boolean) {
    val (label, fill, ink) = when {
        busy -> Triple("보내는 중", Zig.accent, Color.White)
        decision.status == "submitted" -> Triple("전달 중", Zig.accent, Color.White)
        else -> Triple("확인 필요", Zig.warn, Zig.deep)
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
        OutlineTag(kindLabel(decision))
        OutlineTag(bindingLabel(decision), if (decision.bindingState == "expired") Zig.errorText else Zig.muted)
        if (decision.required) OutlineTag("필수")
    }
}

private fun kindLabel(d: DecisionInfo): String = if (d.permission) "권한" else when (d.method) {
    "question" -> "질문"
    "select" -> "선택"
    "confirm" -> "확인"
    "input", "editor" -> "입력"
    else -> d.method
}

/** A closed question that still takes an answer (report_only, or main_released so main does not pause) waits for it. */
private fun bindingLabel(d: DecisionInfo): String =
    if (d.bindingState == "closed" && (d.reason == "report_only" || d.reason == "main_released")) "답변 대기" else BINDING_LABELS[d.bindingState] ?: d.bindingState

private fun workLabel(d: DecisionInfo): String {
    val work = d.work
    return when {
        work != null -> "작업 · ${work.title.ifBlank { work.id }}"
        d.ownerConv == MAIN_CONV -> "메인 대화"
        else -> "대화 · ${d.ownerConv}"
    }
}

private fun timesLabel(d: DecisionInfo): String {
    val created = runCatching { DATE_TIME.format(Instant.parse(d.createdAt)) }.getOrNull()?.let { "생성 $it" }
    val deadlineAt = d.deadlineAt
    val deadline = when {
        deadlineAt != null -> "기한 ${DATE_TIME.format(Instant.ofEpochMilli(deadlineAt))}${if (d.bindingState == "expired") " (지남)" else ""}"
        d.bindingState == "live" -> "기한 없음"
        else -> null
    }
    return listOfNotNull(created, deadline).joinToString(" · ")
}

/** Why the item still waits, in the user's words; an unmapped server code is shown as it is. */
private fun waitReason(d: DecisionInfo): String {
    val work = d.work
    if (work != null && work.finished) {
        return "작업이 ${WORK_STATUS_LABELS[work.status] ?: work.status} 상태라 더 실행할 수 없습니다. 원문과 이력만 볼 수 있습니다."
    }
    fun reason(fallback: String) = d.reason?.let { REASON_LABELS[it] ?: it } ?: fallback
    val why = when {
        d.status == "submitted" -> "답변을 전달하는 중입니다." + (d.answerRoute?.let { ROUTE_LABELS[it] }?.let { " $it." } ?: "")
        d.status == "needs_review" -> "${reason("다시 확인이 필요합니다")}. 현재 상황을 확인해 주세요."
        d.bindingState == "live" -> "지금 답을 기다리고 있습니다."
        d.bindingState == "expired" && d.permission ->
            "승인 요청 기한이 지났습니다. 이전 승인은 다시 쓰지 않고, 현재 실행 내용으로 새 승인 요청을 받아야 합니다."
        d.bindingState == "expired" -> "기한은 지났지만 결정은 아직 필요합니다. 답하면 현재 작업 상황에 맞춰 이어서 전달합니다."
        d.bindingState == "closed" && d.reason == "report_only" -> "현재 담당이 다시 낸 질문입니다. 답하면 그대로 전달합니다."
        d.bindingState == "closed" && d.reason == "main_released" -> "답을 기다리는 질문입니다. 그동안 대화는 멈추지 않습니다. 답하면 그대로 전달합니다."
        else -> "${reason("요청 상태를 확인할 수 없습니다")}. 현재 상황을 확인해 주세요."
    }
    if (work == null) return why
    return "$why 작업 상태: ${WORK_STATUS_LABELS[work.status] ?: work.status}${work.statusReason?.let { " ($it)" } ?: ""}."
}

private fun describe(response: DecisionResponse): String = when (response) {
    is DecisionResponse.Value -> optionLabel(response.value)
    is DecisionResponse.Confirmed -> if (response.confirmed) "예" else "아니오"
    is DecisionResponse.Answers -> (response.answers.values.map { (it.selected + listOfNotNull(it.text)).joinToString(", ") } + listOfNotNull(response.comment))
        .filter { it.isNotBlank() }
        .joinToString(" / ")
    DecisionResponse.Deferred -> "나중에"
}

/** Long details (a command, a diff) fold to a few lines; 전체 보기 unfolds them in place. */
@Composable
internal fun SourceContext(messages: List<ContextMessage>) {
    if (messages.isEmpty()) return
    var expanded by rememberSaveable(messages.map { it.seq }) { mutableStateOf(false) }
    TextButton(onClick = { expanded = !expanded }, modifier = Modifier.testTag("decision-context-toggle")) {
        Text("대화 맥락 (${messages.size}) " + if (expanded) "접기" else "보기", color = Zig.botName, fontSize = 13.sp, fontWeight = FontWeight.SemiBold)
    }
    if (!expanded) return
    for (m in messages) {
        Column(
            Modifier.fillMaxWidth().clip(RoundedCornerShape(4.dp)).background(Zig.deep).padding(8.dp).testTag("decision-context-${m.seq}"),
            verticalArrangement = Arrangement.spacedBy(2.dp),
        ) {
            Text(if (m.fromUser) "나" else "main", color = Zig.muted, fontSize = 12.sp)
            Text(m.text, color = Zig.text, fontSize = 13.sp, lineHeight = 19.sp)
        }
    }
}

@Composable
private fun DetailText(detail: String) {
    var expanded by rememberSaveable(detail) { mutableStateOf(false) }
    var clipped by remember(detail) { mutableStateOf(false) }
    Text(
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
            Text(if (expanded) "접기" else "전체 보기", color = Zig.botName, fontSize = 13.sp, fontWeight = FontWeight.SemiBold)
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
            "다른 곳에서 먼저 처리됐거나 질문이 바뀌어 보내지 못했습니다. 아래 답은 참고용이고, 최신 내용을 확인한 뒤 다시 골라야 보낼 수 있습니다.",
            color = Zig.errorText,
            fontSize = 13.sp,
            lineHeight = 19.sp,
            style = DecisionParagraphStyle,
            modifier = Modifier.semantics { liveRegion = LiveRegionMode.Polite },
        )
        Text(
            "보내려던 답: ${draft.response?.let(::describe) ?: PRIMARY_LABELS[draft.mode] ?: draft.mode}",
            color = Zig.text,
            fontSize = 13.sp,
            style = DecisionParagraphStyle,
        )
        PillButton("최신 내용으로 다시 답하기", Zig.accent, enabled = enabled, modifier = Modifier.testTag("decision-reconfirm"), onClick = reconfirm)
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
                PillButton(optionLabel(option), if (on) Zig.accent else Zig.neutral, enabled = enabled, modifier = Modifier.semantics { selected = on }.testTag("answer-choice")) {
                    draft.value = if (on) null else option
                }
            }
        }
        "confirm" -> Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            for ((label, value) in listOf("예" to true, "아니오" to false)) {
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
            placeholder = { Text("답변 입력") },
            colors = fieldColors(),
            minLines = if (req.method == "editor") 4 else 1,
            modifier = Modifier.fillMaxWidth().testTag("answer-text"),
        )
        else -> Unsupported()
    }
}

@Composable
private fun Unsupported() {
    Text("이 질문 형식은 앱에서 답할 수 없습니다. 현재 상황 확인을 이용해 주세요.", color = Zig.muted, fontSize = 13.sp)
}

/**
 * The original questions and choices, read-only, so the item itself tells what was asked: an expired permission shows
 * its options but never offers them as buttons again; a question card shows each question with its options and their
 * descriptions.
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun OriginalChoices(req: ActionRequest) {
    val groups: List<Pair<String?, List<QuestionOption>>> = when (req.method) {
        "select" -> listOf(null to req.options.map { QuestionOption(optionLabel(it)) })
        "confirm" -> listOf(null to listOf(QuestionOption("예"), QuestionOption("아니오")))
        "question" -> req.questions.map { questionHeader(it) to it.options }
        else -> emptyList()
    }.filter { (header, options) -> header != null || options.isNotEmpty() }
    if (groups.isEmpty()) return
    Text("원래 선택지", color = Zig.muted, fontSize = 12.sp, fontWeight = FontWeight.SemiBold)
    for ((header, options) in groups) {
        if (header != null) Text(header, color = Zig.text, fontSize = 14.sp, fontWeight = FontWeight.SemiBold, style = DecisionParagraphStyle)
        FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            for (option in options) ChoiceTag(option.label, option.description, Modifier.testTag("decision-choice"))
        }
    }
}

/** One question's line: its header, text and the multi-select / optional hints, the same on the form and read-only. */
private fun questionHeader(q: Question): String =
    listOfNotNull(q.header?.let { "[$it]" }, q.question, if (q.multiSelect) "(여러 개 선택 가능)" else null, if (!q.required) "(선택)" else null)
        .joinToString(" ")

@Composable
private fun FailureLine(failure: DecisionFailure) {
    val text = when (failure) {
        DecisionFailure.NoReply -> "게이트웨이 응답을 받지 못해 전달됐는지 알 수 없습니다. 같은 답을 다시 보내면 한 번만 처리됩니다."
        is DecisionFailure.Unavailable ->
            "게이트웨이 오류 (${failure.status}${failure.error?.let { " $it" } ?: ""}). 고른 답은 그대로 있으니 잠시 뒤 다시 보내 주세요."
        is DecisionFailure.Rejected -> "게이트웨이가 이 답을 받지 않았습니다 (${failure.error ?: "invalid"}). 선택지를 다시 확인해 주세요."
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
    // A question cancelled by deleting it from the inbox stores { cancelled: true }, which is not an answer the user gave.
    responseOf(a.decision.answer)?.takeIf { a.decision.reason != "user_cancelled" }?.let { Text("내 답변: ${describe(it)}", color = Zig.muted, fontSize = 13.sp) }
    a.reference?.let { ConflictReference(it, enabled = a.online && !a.busy, reconfirm = review) }
    if (a.view.form) AnswerFields(a.req, a.draft, enabled = !a.locked) else OriginalChoices(a.req)
    a.inbox.failures[id]?.let { FailureLine(it) }
    if (a.uncertain != null && a.reference == null) {
        PillButton("최신 내용으로 다시 답하기", Zig.accent, enabled = a.online && !a.busy, modifier = Modifier.testTag("decision-reconfirm"), onClick = review)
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
                if (a.busy) "보내는 중…" else PRIMARY_LABELS.getValue(mode),
                if (a.view.form) Zig.ok else Zig.accent,
                enabled = a.allows(mode, response),
                modifier = Modifier.testTag("decision-submit"),
            ) { send(mode, response) }
        }
        if (a.view.recheck) {
            PillButton(PRIMARY_LABELS.getValue("recheck"), Zig.neutral, enabled = a.allows("recheck", null), modifier = Modifier.testTag("decision-recheck")) { send("recheck", null) }
        }
        if (!inChat) {
            TextButton(onClick = { actions.openOriginal(a.decision) }, modifier = Modifier.testTag("decision-original")) {
                Text("원문 보기", color = Zig.botName, fontSize = 14.sp, fontWeight = FontWeight.SemiBold)
            }
        }
    }
    if (!a.view.form || a.locked) return
    val uncertain = a.uncertain
    val hint = when {
        !a.complete -> if (a.req.method == "question" && a.req.questions.isNotEmpty()) "필수 질문에 모두 답해야 보낼 수 있습니다." else null
        uncertain != null && uncertain.response != response -> "답이 전달됐는지 알 수 없어 같은 답만 다시 보낼 수 있습니다. 다른 답은 최신 내용으로 다시 답하기 뒤에 고르세요."
        else -> null
    }
    hint?.let {
        Text(it, color = Zig.muted, fontSize = 12.sp, style = DecisionParagraphStyle, modifier = Modifier.testTag("decision-hint"))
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
            Text("쪽지", color = Zig.muted, fontSize = 12.sp, fontWeight = FontWeight.Bold)
            Spacer(Modifier.weight(1f))
            Text("자동 저장", color = Zig.muted, fontSize = 11.sp)
            Spacer(Modifier.width(8.dp))
            PillButton("닫기", Zig.neutral, modifier = Modifier.testTag("memo-close")) { actions.setMemoOpen(false) }
            Spacer(Modifier.width(8.dp))
            PillButton(
                if (photos > 0) "📎 $photos/$MEMO_MAX_IMAGES" else "📎",
                Zig.neutral,
                enabled = !full && !state.memoImagesBusy,
                modifier = Modifier.semantics { contentDescription = if (full) "쪽지 사진 ${MEMO_MAX_IMAGES}장 모두 채움" else "쪽지 사진 추가" }.testTag("memo-attach"),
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
            PillButton(if (copied) "복사됨" else "복사", if (copied) Zig.ok else Zig.neutral, enabled = text.isNotEmpty(), modifier = Modifier.testTag("memo-copy")) {
                scope.launch {
                    clipboard.setClipEntry(ClipEntry(ClipData.newPlainText("쪽지", text)))
                    copied = true
                }
            }
        }
        if (photos > 0) {
            Spacer(Modifier.height(6.dp))
            Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                for (name in state.memoImages) MemoPhoto(name, state.serverUrl, enabled = !state.memoImagesBusy) { actions.removeMemoImage(name) }
                for (upload in state.memoUploads) PhotoTile(upload.thumb, "올리는 중인 쪽지 사진", pending = true, modifier = Modifier.testTag("memo-upload"))
            }
            if (full) {
                Text(
                    "사진은 ${MEMO_MAX_IMAGES}장까지입니다. 더 넣으려면 한 장을 지우세요.",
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
            placeholder = { Text("자주 쓰는 프롬프트나 메모를 적어 두세요.") },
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
    PhotoTile(image, "쪽지 사진", pending = false, removeEnabled = enabled, onRemove = remove, modifier = Modifier.testTag("memo-image"), removeTag = "memo-image-remove")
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
    Box(modifier.size(64.dp)) {
        if (image != null) Image(image, contentDescription = description, contentScale = ContentScale.Crop, modifier = Modifier.fillMaxSize().clip(shape))
        else Box(Modifier.fillMaxSize().clip(shape).background(Zig.deep).semantics { contentDescription = description })
        if (pending) {
            Box(Modifier.fillMaxSize().clip(shape).background(Color.Black.copy(alpha = 0.6f)), contentAlignment = Alignment.Center) {
                Text("올리는 중", color = Color.White, fontSize = 11.sp, fontWeight = FontWeight.SemiBold)
            }
        } else {
            Box(
                Modifier.align(Alignment.TopEnd).padding(2.dp).size(22.dp).clip(CircleShape).background(Color.Black.copy(alpha = 0.65f))
                    .clickable(enabled = removeEnabled, onClick = onRemove).semantics { contentDescription = "사진 지우기" }.testTag(removeTag),
                contentAlignment = Alignment.Center,
            ) { Text("✕", color = Color.White, fontSize = 12.sp) }
        }
    }
}

/**
 * The input. [draft] is the chat's, so the slash menu can replace it; [onKey] sees hardware keys first while that menu
 * is open. 전송 is the only thing that sends.
 */
@Composable
private fun Composer(state: UiState, actions: AppActions, draft: TextFieldValue, onDraft: (TextFieldValue) -> Unit, onKey: (KeyEvent) -> Boolean) {
    val memoOpen by rememberUpdatedState(state.memoOpen)
    val currentDraft by rememberUpdatedState(draft)
    val currentConv by rememberUpdatedState(state.chat.conv)
    val pttLabel = when {
        state.recording -> "녹음 중 · 눌러서 보내기"
        state.voiceBusy -> "인식 중"
        else -> "눌러서 말하기"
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
        if (state.references.isNotEmpty()) {
            Text("참조 ${state.references.size}/4", color = Zig.muted, fontSize = 12.sp,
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
                    PhotoTile(a.thumb, "첨부한 사진", pending = false, removeEnabled = !state.sendingImages, onRemove = { actions.removeAttachment(a.id) }, modifier = Modifier.testTag("attachment"))
                }
            }
        }
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            PillButton("쪽지", if (state.memoOpen) Zig.ok else Zig.neutral) { actions.setMemoOpen(!state.memoOpen) }
            OutlinedTextField(
                value = draft,
                onValueChange = onDraft,
                placeholder = { Text("메시지 보내기") },
                maxLines = 5,
                colors = fieldColors(),
                modifier = Modifier.weight(1f).testTag("input").onPreviewKeyEvent(onKey).pointerInput(Unit) {
                    awaitEachGesture {
                        awaitFirstDown(requireUnconsumed = false, pass = PointerEventPass.Initial)
                        if (memoOpen) actions.setMemoOpen(false)
                    }
                },
            )
            if (state.attachments.isEmpty()) PillButton("전송", Zig.accent) { if (actions.send(draft.text)) onDraft(TextFieldValue()) }
            else PillButton(if (state.sendingImages) "올리는 중" else "전송", Zig.accent, enabled = !state.sendingImages && !state.preparingImages, modifier = Modifier.testTag("send-images")) {
                val sentDraft = draft
                val sentConv = state.chat.conv
                actions.sendWithImages(sentDraft.text) {
                    if (currentConv == sentConv && currentDraft == sentDraft) onDraft(TextFieldValue())
                }
            }
        }
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            val canAttach = !state.sendingImages && !state.preparingImages && state.attachments.size < MAX_ATTACHMENTS
            PillButton(if (state.preparingImages) "…" else "📎", Zig.neutral, enabled = canAttach, modifier = Modifier.testTag("attach")) { actions.pickImages() }
            // Push-to-talk is left out while the gateway's voice setting is off; the spacer keeps 중단 on the right.
            if (state.voiceAvailable) Box(
                Modifier.weight(1f).clip(RoundedCornerShape(6.dp)).background(pttColor).clickable(enabled = !state.voiceBusy) {
                    if (state.recording) actions.pttStop() else actions.pttStart()
                }.padding(vertical = 10.dp).testTag("ptt"),
                contentAlignment = Alignment.Center,
            ) { Text(pttLabel, color = Color.White, fontSize = 14.sp, fontWeight = FontWeight.SemiBold) }
            else Spacer(Modifier.weight(1f))
            if (state.recording && state.voiceAvailable) PillButton("취소", Zig.neutral, modifier = Modifier.testTag("ptt-cancel")) { actions.pttCancel() }
            if (state.chat.running) PillButton("중단", Zig.danger, modifier = Modifier.testTag("interrupt")) { actions.interrupt() }
        }
    }
}

internal const val VOICE_STATUS_HINT = "음성 설치와 켜기·끄기는 맥의 웹 설정에서 합니다."

internal fun voiceStatusText(view: VoiceStatusView): String = when (view) {
    is VoiceStatusView.NotInstalled -> "설치 안 됨 · 약 ${view.sizeGb}GB"
    is VoiceStatusView.Installing -> "설치 중 ${view.percent}%"
    is VoiceStatusView.Installed -> if (view.on) "설치됨 · 켜짐" else "설치됨 · 꺼짐"
    is VoiceStatusView.HostManaged -> if (view.on) "켜짐 · 맥의 음성 구성" else "꺼짐 · 맥의 음성 구성"
}

/** The active gateway's voice status, read only (plan Todo 45): no control here changes the gateway's voice. */
@Composable
internal fun VoiceStatusCard(view: VoiceStatusView, modifier: Modifier = Modifier) {
    Column(
        modifier.fillMaxWidth().clip(RoundedCornerShape(6.dp)).background(Zig.card).padding(10.dp).testTag("voice-status"),
        verticalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        Text("음성", color = Zig.text, fontSize = 15.sp, fontWeight = FontWeight.SemiBold, modifier = Modifier.semantics { heading() })
        Text(voiceStatusText(view), color = Zig.text, fontSize = 13.sp, modifier = Modifier.testTag("voice-status-state"))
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
                Text("지난 설치 실패: $it", color = Zig.warn, fontSize = 12.sp, modifier = Modifier.testTag("voice-status-failure"))
            }
            else -> Unit
        }
        Text(VOICE_STATUS_HINT, color = Zig.muted, fontSize = 12.sp, modifier = Modifier.testTag("voice-status-hint"))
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
    val held = if (notice.updatable) dev.zigmini.core.pendingQuestionsText(waiting) else null
    var confirming by remember { mutableStateOf(false) }
    if (confirming) {
        AlertDialog(
            onDismissRequest = { confirming = false },
            title = { Text("게이트웨이 업데이트") },
            text = { Text(dev.zigmini.core.updateConfirmText(notice.current, notice.latest), modifier = Modifier.testTag("version-update-confirm-text")) },
            confirmButton = {
                TextButton(onClick = { confirming = false; update() }, modifier = Modifier.testTag("version-update-confirm")) { Text("업데이트") }
            },
            dismissButton = {
                TextButton(onClick = { confirming = false }, modifier = Modifier.testTag("version-update-cancel")) { Text("취소") }
            },
        )
    }
    Column(modifier.fillMaxWidth()) {
        Row(Modifier.fillMaxWidth().testTag("version-notice"), verticalAlignment = Alignment.CenterVertically) {
            Text(dev.zigmini.app.versionNoticeText(notice), color = Zig.text, fontSize = 13.sp, modifier = Modifier.weight(1f))
            if (notice.updatable) {
                TextButton(onClick = { confirming = true }, enabled = !busy && held == null, modifier = Modifier.testTag("version-update")) {
                    Text(if (busy) "업데이트 중" else "업데이트")
                }
            }
            Text("✕", color = Zig.text, fontSize = 15.sp, modifier = Modifier.padding(start = 8.dp).clickable { dismiss() }.semantics { contentDescription = "새 버전 알림 닫기" })
        }
        if (held != null) {
            Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                Text(held, color = Zig.muted, fontSize = 12.sp, modifier = Modifier.weight(1f).testTag("version-update-questions"))
                TextButton(onClick = openInbox, modifier = Modifier.testTag("version-update-open-inbox")) { Text("확인함 열기") }
            }
        }
    }
}

/** The "새 앱 버전" row: the served version, the unknown-sources hint and the download button. */
@Composable
internal fun AppUpdateBar(versionName: String, busy: Boolean, download: () -> Unit, modifier: Modifier = Modifier) {
    Row(modifier.fillMaxWidth().testTag("app-update"), verticalAlignment = Alignment.CenterVertically) {
        Column(Modifier.weight(1f)) {
            Text("새 앱 버전 $versionName", color = Zig.text, fontSize = 13.sp, modifier = Modifier.testTag("app-update-version"))
            Text("출처를 알 수 없는 앱 설치 허가가 필요합니다", color = Zig.muted, fontSize = 12.sp)
        }
        TextButton(onClick = download, enabled = !busy, modifier = Modifier.testTag("app-update-download")) { Text("내려받기") }
    }
}

/** A notice row with a close button; a failed-request notice also shows its time and repeat count (patch 50). */
@Composable
internal fun NoticeBar(text: String, state: UiState, dismiss: () -> Unit, modifier: Modifier = Modifier) {
    val meta = if (state.errorNotice == text && state.errorNoticeAt > 0) {
        val time = java.text.SimpleDateFormat("HH:mm:ss", java.util.Locale.KOREA).format(java.util.Date(state.errorNoticeAt))
        if (state.errorNoticeCount > 1) "$time · ${state.errorNoticeCount}회" else time
    } else null
    Row(modifier.fillMaxWidth().clickable { dismiss() }.testTag("notice"), verticalAlignment = Alignment.CenterVertically) {
        Text(if (meta == null) text else "$text ($meta)", color = Zig.errorText, fontSize = 13.sp, modifier = Modifier.weight(1f))
        Text("✕", color = Zig.errorText, fontSize = 15.sp, modifier = Modifier.padding(start = 8.dp).semantics { contentDescription = "안내 닫기" })
    }
}
