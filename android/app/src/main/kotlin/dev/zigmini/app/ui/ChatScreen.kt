package dev.zigmini.app.ui

import androidx.activity.compose.BackHandler
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.snap
import androidx.compose.animation.core.tween
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.focusGroup
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsFocusedAsState
import androidx.compose.foundation.interaction.collectIsPressedAsState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawing
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.sizeIn
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.selection.DisableSelection
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.Icon
import androidx.compose.material3.LocalContentColor
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.ExperimentalComposeUiApi
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.draw.drawWithCache
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.input.key.Key
import androidx.compose.ui.input.key.KeyEvent
import androidx.compose.ui.input.key.KeyEventType
import androidx.compose.ui.input.key.isShiftPressed
import androidx.compose.ui.input.key.key
import androidx.compose.ui.input.key.onPreInterceptKeyBeforeSoftKeyboard
import androidx.compose.ui.input.key.onPreviewKeyEvent
import androidx.compose.ui.input.key.type
import androidx.compose.ui.input.nestedscroll.nestedScroll
import androidx.compose.ui.input.pointer.PointerEventPass
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.input.pointer.positionChangeIgnoreConsumed
import androidx.compose.ui.layout.Layout
import androidx.compose.ui.layout.layout
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.customActions
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.onClick
import androidx.compose.ui.semantics.onLongClick
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.text
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.TextRange
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.TextFieldValue
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Constraints
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.zIndex
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.compose.currentStateAsState
import dev.zigmini.app.AppPage
import dev.zigmini.app.MorePage
import dev.zigmini.app.NewSessionRequest
import dev.zigmini.app.UiState
import dev.zigmini.app.offeredThinkingLevels
import dev.zigmini.core.ActivityState
import dev.zigmini.core.ChatItem
import dev.zigmini.core.GatewaySocket
import dev.zigmini.core.I18n
import dev.zigmini.core.InboxState
import dev.zigmini.core.MessageReference
import dev.zigmini.core.ModelChoice
import dev.zigmini.core.ModelInfo
import dev.zigmini.core.OutboxEntry
import dev.zigmini.core.SendMode
import dev.zigmini.core.SlashCommand
import dev.zigmini.core.TurnStats
import dev.zigmini.core.UiLanguage
import dev.zigmini.core.chatBottomRowsOf
import dev.zigmini.core.commandInsertText
import dev.zigmini.core.filterCommands
import dev.zigmini.core.newSessionDialog
import dev.zigmini.core.newSessionLabel
import dev.zigmini.core.offeredModes
import dev.zigmini.core.offeredOn
import dev.zigmini.core.Bookmark
import dev.zigmini.core.reference
import dev.zigmini.core.rowInFocus
import dev.zigmini.core.sessionForceLine
import dev.zigmini.core.slashQuery
import dev.zigmini.core.strings.ChatPageStrings
import dev.zigmini.core.strings.ReferenceSwipeStrings
import dev.zigmini.core.takesMode
import dev.zigmini.core.turnStatsDescription
import dev.zigmini.core.turnStatsLine
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.util.Locale
import kotlin.math.roundToInt
import kotlinx.coroutines.launch

/** The slash menu's highlight and dismissal, shared by the composer's keys and the menu's rows. */
private class SlashMenuState {
    var index by mutableIntStateOf(0)

    /** Escape closed the menu; it stays closed until the draft text changes. */
    var dismissed by mutableStateOf(false)
}

/** A list menu over the composer stands this far above its card. */
private val MENU_GAP = 6.dp

/**
 * The chat page. The draft lives here so the slash menu over the chat and the composer share it: a draft that is one
 * `/word` opens the menu (web/app.js slashQuery), and picking an entry replaces the draft without sending anything.
 * [railed]: the page stands beside the rail of a wide screen, where a line divides its head from the messages. Without it the
 * messages fade under the head.
 */
@OptIn(ExperimentalComposeUiApi::class)
@Composable
fun ChatScreen(state: UiState, actions: AppActions, railed: Boolean = false) {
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
    val lowSpec = LocalLowSpec.current
    val density = LocalDensity.current
    val top = WindowInsets.safeDrawing.getTop(density)
    val radial = remember(state.chat.conv, lowSpec, density, top) { RadialSkills(lowSpec, density, top) }
    val onKey = { event: KeyEvent ->
        if (event.nativeKeyEvent.keyCode == 229) {
            true
        } else if (radial.open && event.key == Key.Tab) {
            // The field keeps the keys while the radial skill buttons are open; Tab goes on to them and not to what lies under them.
            if (event.type == KeyEventType.KeyDown) radial.plainFocus.requestFocus()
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
    // The send button's own send. A mode goes beside the same draft (input.text `mode`) on the same ways out. A send that
    // is not taken (offline, a failed upload) keeps the draft.
    // Bug 890: the keyboard keeps the last word underlined while it may still change it, as the last syllable of a Korean text always
    // is. A press ends that word first, so the text goes out as it is seen; the field then starts the keyboard anew, and nothing of the
    // word comes back into it.
    val send: (SendMode?) -> Unit = { mode ->
        val sending = draft.copy(composition = null)
        setDraft(sending)
        val conv = state.chat.conv
        val sent: () -> Unit = { if (currentConv == conv && currentDraft.text == sending.text) setDraft(TextFieldValue()) }
        if (mode != null) actions.sendMode(sending.text, mode, sent)
        else if (sendsText(state)) {
            if (actions.send(sending.text)) setDraft(TextFieldValue())
        } else actions.sendWithImages(sending.text, sent)
    }
    SideEffect { radial.tell(modes, state.hand, if (state.chat.running) actions.interrupt else null, send) }
    // Android 13 and newer: the glass of the skill buttons shows the chat behind it (ui/SendModeGlass.kt).
    val backdrop = rememberSendModeBackdrop()
    ShowOverApp(radial, backdrop)
    state.newSessionRequest?.let { NewSessionDialog(it, actions.confirmNewSession, actions.closeNewSession) }
    val bottom = chatBottomRowsOf(state.memoOpen, state.appUpdate != null)
    Column(Modifier.fillMaxSize().sendModeBackdrop(backdrop, Zig.bg)) {
        ChatHeader(state, actions, railed)
        ChatNotices(state, actions, bottom.appUpdate, Modifier.padding(start = 16.dp, end = 16.dp, top = if (railed) 12.dp else 0.dp))
        Box(Modifier.weight(1f).fillMaxWidth()) {
            MessageList(state.chat.items, state.outbox.entries.filter { it.conv == state.chat.conv }, state.hasOlder, state.serverUrl, actions, state.focusAction, state.focusBookmark, state.chatBookmark, state.inbox, state.security, online = state.connection == GatewaySocket.State.OPEN, referencesEnabled = !state.sendingImages, sentDocuments = state.sentDocuments, hostSupported = state.hostSupported, radial = radial, corner = handCorner(state.hand), fades = !railed)
            if (state.memoOpen) BackHandler { actions.setMemoOpen(false) }
            Floating(state.memoOpen, Modifier.matchParentSize()) { MemoPanel(state, actions, Modifier.fillMaxSize()) }
            val listed = lastWhile(menuOpen, commands)
            Floating(menuOpen, Modifier.align(Alignment.BottomCenter).padding(bottom = MENU_GAP)) {
                SlashMenu(state, listed, active, onHighlight = { menu.index = it }, onPick = pick, retry = actions.loadCommands, modifier = Modifier)
            }
        }
        state.notice?.let { NoticeBar(it, state, actions.dismissNotice, Modifier.padding(horizontal = 16.dp, vertical = 4.dp)) }
        if (bottom.composer) Column(Modifier.onFocusChanged {
            if (hostFocus && !it.hasFocus && state.hostDraft?.open == true) {
                hostDismissed = true
                actions.closeHostFiles()
            }
            hostFocus = it.hasFocus
        }.onPreInterceptKeyBeforeSoftKeyboard { event ->
            // Back closes the radial skill buttons and leaves the keyboard open, which would take the key first.
            val closes = radial.open && event.key == Key.Back
            if (closes && event.type == KeyEventType.KeyUp) radial.close()
            closes
        }.focusGroup()) {
            val files = state.hostDraft?.open == true
            val sheet = lastWhile(files, state)
            Floating(files, Modifier.floatAbove().padding(bottom = MENU_GAP)) {
                HostFileSheet(sheet, actions, hostEntries.getOrNull(hostActive)?.entryToken, hostPick,
                    close = { hostDismissed = true; actions.closeHostFiles() }, modifier = Modifier.onPreviewKeyEvent(onKey))
            }
            Composer(state, actions, draft, setDraft, onKey, radial, radial::press)
        }
    }
}

/** Draws above its place in a column without taking height, so a menu covers the chat instead of shrinking it. */
internal fun Modifier.floatAbove(): Modifier = layout { measurable, constraints ->
    val placeable = measurable.measure(constraints)
    layout(placeable.width, 0) { placeable.place(0, -placeable.height) }
}

/** The head is at least this high: the mockup's row, with room for its 44dp presses. */
private val HEADER_HEIGHT = 56.dp

/** The gap at each side of the thin line between the model and New session. */
private val HEADER_GAP = 14.dp

/** The connection keeps at least this gap to what stands before it. */
private val CONNECTION_GAP = 8.dp

/** The model keeps at least this much of the head: its dot, its arrow and the first letters of its name. */
private val MODEL_MIN_WIDTH = 64.dp

/** Between the model and its thinking level, and the least the level keeps: what a finger needs. */
private val LEVEL_GAP = 4.dp
private val LEVEL_MIN_WIDTH = 44.dp

/** Beside a thinking level the connection keeps its dot and the first letters of its word. */
private val CONNECTION_MIN_WIDTH = 40.dp

/** The corners of the ground that a press shows behind a word of the head. */
internal val HEADER_PRESS_CORNER = 8.dp

/**
 * The head of the chat, one row without boxes (work 52664c6d): the model with its dot and its arrow, its thinking level, a
 * thin line, New session, and at the end the connection with its dot. A tap on the connection opens the gateway screen of
 * More and a long press the app version, as its tag did. The inbox and the work status are pages now, and the voice switch is
 * on the More page. Where the level leaves too little room for the model's name ([headerIsTight]), New session keeps its
 * icon and a good connection its dot, as in the web; a screen reader still says their words.
 */
@Composable
private fun ChatHeader(state: UiState, actions: AppActions, railed: Boolean) {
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
    val models = state.models?.takeIf { it.options.isNotEmpty() }
    val levels = offeredThinkingLevels(models, state.chat.conv)
    val pickable = connected && !state.switchingModel && !state.loadingModels && !state.savingThinking
    BoxWithConstraints(Modifier.fillMaxWidth()) {
        val tight = headerIsTight(levels.isNotEmpty(), maxWidth.value, LocalDensity.current.fontScale)
        HeaderLayout(
            Modifier.fillMaxWidth().background(Zig.bg).heightIn(min = HEADER_HEIGHT).padding(horizontal = 16.dp),
            model = models?.let { info ->
                @Composable { ModelPicker(info, state.switchingModel, pickable, actions.setModel) }
            },
            level = if (levels.isEmpty()) null else {
                @Composable { ThinkingLevelPicker(models?.thinkingLevel?.takeIf { it in levels }, levels, pickable, actions.setThinkingLevel) }
            },
            session = { NewSessionButton(tight, actions.openNewSession) },
            connection = {
                ConnectionStatus(status, connected, tight && connected, open = { actions.openMore(MorePage.Gateway) }, version = { actions.openMore(MorePage.Version) })
            },
        )
    }
    if (railed) Box(Modifier.fillMaxWidth().height(1.dp).background(Zig.line))
}

/**
 * Always one row: the model, its thinking level, its line and New session from the left, the connection at the right. New
 * session keeps its width, and so do the dot and the arrow of the model. In a narrow width the model's name gets shorter
 * first, down to [MODEL_MIN_WIDTH], then the word of the connection, and the word of the level last. The model and its line
 * are left out (null) until the gateway has said which models it offers, and the level where there is none to choose.
 */
@Composable
private fun HeaderLayout(
    modifier: Modifier,
    model: (@Composable () -> Unit)?,
    level: (@Composable () -> Unit)?,
    session: @Composable () -> Unit,
    connection: @Composable () -> Unit,
) {
    Layout(
        content = {
            Box { session() }
            Box { connection() }
            if (model != null) {
                Box { model() }
                Box(Modifier.size(1.dp, 18.dp).background(Zig.neutral))
                if (level != null) Box { level() }
            }
        },
        modifier = modifier,
    ) { measurables, constraints ->
        val gap = HEADER_GAP.roundToPx()
        val edge = CONNECTION_GAP.roundToPx()
        val loose = constraints.copy(minWidth = 0, minHeight = 0)
        val width = constraints.maxWidth
        val sessionP = measurables[0].measure(loose)
        val lineP = measurables.getOrNull(3)?.measure(loose)
        // The line stands between two gaps; all three belong to the model.
        val divider = lineP?.let { it.width + 2 * gap } ?: 0
        val modelMin = MODEL_MIN_WIDTH.roundToPx()
        val levelGap = LEVEL_GAP.roundToPx()
        val levelP = measurables.getOrNull(4)?.let {
            val kept = sessionP.width + edge + divider + modelMin + levelGap + CONNECTION_MIN_WIDTH.roundToPx()
            it.measure(loose.copy(maxWidth = headerLevelMaxWidth(width, kept, LEVEL_MIN_WIDTH.roundToPx())))
        }
        val levelWidth = levelP?.let { it.width + levelGap } ?: 0
        val connectionMax = headerConnectionMaxWidth(width, sessionP.width, model != null, edge, modelMin + levelWidth, divider)
        val connectionP = measurables[1].measure(loose.copy(maxWidth = connectionMax))
        val modelMax = (width - sessionP.width - connectionP.width - edge - divider - levelWidth).coerceAtLeast(0)
        val modelP = measurables.getOrNull(2)?.measure(loose.copy(maxWidth = modelMax))
        val height = maxOf(constraints.minHeight, sessionP.height, connectionP.height, modelP?.height ?: 0)
        layout(width, height) {
            var x = 0
            if (modelP != null && lineP != null) {
                modelP.placeRelative(x, (height - modelP.height) / 2)
                x += modelP.width
                if (levelP != null) {
                    levelP.placeRelative(x + levelGap, (height - levelP.height) / 2)
                    x += levelWidth
                }
                x += gap
                lineP.placeRelative(x, (height - lineP.height) / 2)
                x += lineP.width + gap
            }
            sessionP.placeRelative(x, (height - sessionP.height) / 2)
            connectionP.placeRelative(width - connectionP.width, (height - connectionP.height) / 2)
        }
    }
}

/**
 * How wide the connection may be. New session, the gap before the connection and, with a model, the model's minimum and
 * its line with the two gaps are reserved first. Never below zero.
 */
internal fun headerConnectionMaxWidth(width: Int, session: Int, model: Boolean, gap: Int, modelMin: Int, divider: Int): Int =
    (width - session - gap - (if (model) modelMin + divider else 0)).coerceAtLeast(0)

/** How wide the thinking level may be: what the others, which keep [kept] together, leave of [width], and never less than [levelMin]. */
internal fun headerLevelMaxWidth(width: Int, kept: Int, levelMin: Int): Int = (width - kept).coerceAtLeast(levelMin)

/** Whether a head of [width] dp is short of room: with a thinking level ([level]) up to 480dp, as in the web, and more with larger text. */
internal fun headerIsTight(level: Boolean, width: Float, fontScale: Float): Boolean = level && width <= 480f * fontScale

/**
 * The omo model in use, with its dot (grey while a switch runs) and its arrow; tapping lists what omo offers, grouped by
 * provider, and switches on pick. New session stands beside it in the head.
 */
@Composable
private fun ModelPicker(info: ModelInfo, switching: Boolean, enabled: Boolean, pick: (ModelChoice) -> Unit) {
    Picker(
        when {
            switching -> sx("screens.model.switching")
            // Held until the next message compacts the context; the current model still answers.
            info.pending != null -> sx("screens.model.pending", "current" to (info.current?.name ?: sx("screens.model")), "pending" to info.pending?.name.orEmpty())
            else -> info.current?.name ?: sx("screens.model")
        },
        dot = if (switching) Zig.icon else Zig.ok,
        tag = "model-picker",
        modifier = Modifier.widthIn(max = 200.dp),
        enabled = enabled,
    ) { close ->
        for ((provider, models) in info.options.groupBy { it.provider }) {
            Text(PROVIDER_LABELS[provider] ?: provider, color = Zig.muted, fontSize = 12.sp, fontWeight = FontWeight.Bold, modifier = Modifier.padding(horizontal = 16.dp, vertical = 6.dp))
            for (m in models) {
                val selected = info.current?.let { it.provider == m.provider && it.id == m.id } == true
                DropdownMenuItem(
                    text = { Text(if (selected) "✓ ${m.name}" else m.name, fontWeight = if (selected) FontWeight.Bold else FontWeight.Normal) },
                    onClick = {
                        close()
                        if (!selected) pick(m)
                    },
                    modifier = Modifier.testTag("model-option"),
                )
            }
        }
    }
}

/** A thinking level in the words of the web; one that the app does not know is shown in the engine's word. */
internal fun thinkingLevelLabel(level: String, lang: UiLanguage): String = codeLabel("thinkingLevel", level, lang) ?: level

/** How much the main chat thinks before it answers: [current], and the [levels] its model can use in the engine's order. The next message uses the pick. */
@Composable
private fun ThinkingLevelPicker(current: String?, levels: List<String>, enabled: Boolean, pick: (String) -> Unit) {
    val lang = LocalUiLanguage.current
    val title = sx("screens.thinking")
    val name = current?.let { thinkingLevelLabel(it, lang) }
    Picker(
        name ?: title,
        dot = null,
        tag = "thinking-picker",
        spoken = name?.let { sx("screens.thinking.now", "level" to it) },
        enabled = enabled,
    ) { close ->
        Text(title, color = Zig.muted, fontSize = 12.sp, fontWeight = FontWeight.Bold, modifier = Modifier.padding(horizontal = 16.dp, vertical = 6.dp))
        for (level in levels) {
            val selected = level == current
            val label = thinkingLevelLabel(level, lang)
            DropdownMenuItem(
                text = { Text(if (selected) "✓ $label" else label, fontWeight = if (selected) FontWeight.Bold else FontWeight.Normal) },
                onClick = {
                    close()
                    if (!selected) pick(level)
                },
                modifier = Modifier.testTag("thinking-option"),
            )
        }
    }
}

/** New session for every conversation (plan force-rotate-6f7ef2d9, command 2): [open] opens its dialog. [iconOnly] leaves its words to a screen reader. */
@Composable
private fun NewSessionButton(iconOnly: Boolean, open: () -> Unit) {
    val label = newSessionLabel(LocalUiLanguage.current)
    DisableSelection {
        Row(
            Modifier.sizeIn(minWidth = 44.dp, minHeight = 44.dp).pressable(HEADER_PRESS_CORNER, onClick = open).testTag("new-session"),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(7.dp, Alignment.CenterHorizontally),
        ) {
            Icon(ZigIcons.RotateCcw, contentDescription = label.takeIf { iconOnly }, tint = Zig.icon, modifier = Modifier.size(15.dp))
            if (!iconOnly) Text(label, color = Zig.text, fontSize = 13.sp, lineHeight = 19.sp, fontWeight = FontWeight.SemiBold, maxLines = 1)
        }
    }
}

/**
 * The connection and the engine as a dot with its word, green or in the danger colour. A tap manages the gateways and a
 * long press shows the app version; TalkBack offers both as actions with their names. [dotOnly] leaves the word to TalkBack.
 */
@Composable
private fun ConnectionStatus(status: String, connected: Boolean, dotOnly: Boolean, open: () -> Unit, version: () -> Unit) {
    val manageLabel = sx("screens.status.manage")
    val versionLabel = sx("screens.status.version")
    // The newest callbacks without a new gesture: the head is drawn again while an answer is written.
    val onOpen by rememberUpdatedState(open)
    val onVersion by rememberUpdatedState(version)
    DisableSelection {
        Row(
            Modifier.sizeIn(minWidth = if (dotOnly) 44.dp else 0.dp, minHeight = 44.dp)
                .pointerInput(Unit) { detectTapGestures(onTap = { onOpen() }, onLongPress = { onVersion() }) }
                .semantics(mergeDescendants = true) {
                    if (dotOnly) contentDescription = status
                    onClick(label = manageLabel) { onOpen(); true }
                    onLongClick(label = versionLabel) { onVersion(); true }
                }
                .testTag("connection-status"),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(6.dp, Alignment.End),
        ) {
            Box(Modifier.size(7.dp).clip(CircleShape).background(if (connected) Zig.ok else Zig.danger))
            if (!dotOnly) Text(
                status, color = if (connected) Zig.okInk else Zig.dangerInk, fontSize = 12.sp, lineHeight = 17.sp, fontWeight = FontWeight.SemiBold,
                maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f, fill = false),
            )
        }
    }
}

/** The messages keep this much of the page at each side. */
private val PAGE_EDGE = 18.dp

/** Between two messages, and between a reply and the message before it. */
private val ROW_GAP = 16.dp

/** Under a head without a line the messages fade into the page over this height (improvement 914), as the photos of the composer do at a side. */
private val HEAD_FADE = 24.dp

/**
 * The chat begins this far under that head, and a message it goes to stops there. Every row leaves 8dp or more above what it shows
 * (the least is ChatCardPlace), so nothing the chat stops at stands in the fade.
 */
private val HEAD_ROOM = 16.dp


/** Between two rows of one reply. */
private val FOLLOW_GAP = 10.dp

/** The same behind a message that is one of its own, and there without the thin line: each such message has a piece of the line. */
private val APART_GAP = 18.dp

/** Under the head of a reply. */
private val HEAD_GAP = 5.dp

/** The mark of the message with the bookmark, and the room a finger has on it. */
private val MARK_SIZE = 14.dp
private val MARK_PRESS = 44.dp

/** How far the mark of a later notice reaches into its box, beside its words: there the box has 14dp of its own. */
private val NOTICE_MARK_DROP = 9.dp

/**
 * The thin line at the left of a reply, and how far its words stand from the edge of the row, the line included: 32dp from
 * the edge of the page, where the cards of the chat begin too (ChatCardPlace in ui/Cards.kt).
 */
private val THREAD_LINE = 2.dp
private val THREAD_INDENT = 14.dp

private val BUBBLE_SHAPE = RoundedCornerShape(14.dp)
private val BUBBLE_MAX_WIDTH = 560.dp

/** The room between the line of my bubble and its words. */
private val BUBBLE_ROOM = 16.dp

/** The same on the side of the scroll buttons, whose middle that line goes to: the words keep beside a button, 2dp under its rim. */
private val BUBBLE_NAV_ROOM = 20.dp

internal val STEP_SHAPE = RoundedCornerShape(10.dp)

/** The agent's picture in the head of a reply, in dp: the mouth of Zig shows on a phone, and the head is hardly higher than its words. */
internal const val HEAD_PICTURE = 26

/** A scroll button is a round 44dp press in the lower corner of the messages on the side of the hand (ui/Hand.kt), [NAV_EDGE] from their edge. */
private val NAV_SIZE = 44.dp
private val NAV_EDGE = 16.dp

/**
 * The ground under the glass of a scroll button: the field colour, thin on purpose, so the message shows through the button and is
 * not cut off by it. The words of my bubble keep beside the button ([BUBBLE_NAV_ROOM]); an answer still runs under it.
 */
private const val NAV_UNDER = 0.4f

/**
 * Where a row of the chat stands among the others: [day] is its day (days since 1970) where it is the first message of that
 * day, and null else; [follows] says that it goes on in the reply above it, and [apart] that it does so behind a message that is one of
 * its own, where the line at the left breaks. [head] is the time in its head, or null for a row that goes on without one.
 */
internal data class RowPlace(val day: Int?, val follows: Boolean, val apart: Boolean, val head: String?)

/** Which rows go on in the reply of the row before them: those the agent wrote behind another row of its own. Written plainly for ChatRowsMutationTest, like [rowPlaces]. */
internal fun repliesOn(agent: List<Boolean>): List<Boolean> {
    val joins = ArrayList<Boolean>()
    var before = false
    var i = 0
    while (i < agent.size) {
        joins.add(agent[i] && before)
        before = agent[i]
        i++
    }
    return joins
}

/**
 * The place of every row. [days] holds the day of each row, or null for a row without a time; [joins] says which rows go on in the
 * reply of the row before them. A row starts a day when its day is not the day of the timed row before it, and with it a reply, as on
 * the web (groupReplies). [whole] says which rows are a message of their own: an answer that can be
 * referred to, and a card. The row behind one stands apart; a notice is none, so it belongs to the message behind it.
 *
 * [times] holds the time of each row as the reader sees it, or "" for none. A reply starts with a head, and a row inside it has one again
 * when its time is not the time in the head above (improvement 936). A step ([steps]) has none for its own time, only at the start of a
 * reply. This function is written without inline helpers or default arguments on purpose: ChatRowsMutationTest mutates its bytecode.
 */
internal fun rowPlaces(days: List<Int?>, joins: List<Boolean>, whole: List<Boolean>, steps: List<Boolean>, times: List<String>): List<RowPlace> {
    val places = ArrayList<RowPlace>()
    var last: Int? = null
    var shown: String? = null
    var i = 0
    while (i < days.size) {
        val day = days[i]
        val starts = day != null && day != last
        if (day != null) last = day
        val time = times[i]
        val follows = joins[i] && !starts
        val heads = !follows || (!steps[i] && time != "" && time != shown)
        if (heads) shown = time
        places.add(RowPlace(if (starts) day else null, follows, follows && whole[i - 1], if (heads) time else null))
        i++
    }
    return places
}

/**
 * The days of the texts that wait to be sent, under [stored] rows. A waiting text can be older than the row above it, and does
 * not bring that day back: one day has one line. Written plainly for ChatRowsMutationTest, like [rowPlaces].
 */
internal fun waitingDays(stored: List<Int?>, waiting: List<Int>): List<Int> {
    val days = ArrayList<Int>()
    var newest = Int.MIN_VALUE
    var i = 0
    while (i < stored.size) {
        newest = maxOf(newest, stored[i] ?: newest)
        i++
    }
    i = 0
    while (i < waiting.size) {
        newest = maxOf(newest, waiting[i])
        days.add(newest)
        i++
    }
    return days
}

/**
 * Whether a list of [count] rows stands at its end: [last] is the last row in view, and it ends [below] pixels under the edge of
 * the screen, at most [slack]. Written plainly for ChatRowsMutationTest, like [rowPlaces].
 */
internal fun standsAtEnd(last: Int, count: Int, below: Int, slack: Int): Boolean {
    if (last < count - 1) return false
    return below <= slack
}

/** How far a list went from [fromRow] at [fromOffset] to [row] at [offset]: under 0 towards its start, 0 when it stood still. Written plainly, like [rowPlaces]. */
internal fun listMoved(fromRow: Int, fromOffset: Int, row: Int, offset: Int): Int {
    if (row != fromRow) return row - fromRow
    return offset - fromOffset
}

/**
 * Whether the chat follows its end after the user's hand [moved] the list, with [left] of the pull not used by it (under 0
 * towards the end). Bug 895: the way up lets go at once. Near the end alone was not enough: a slow pull is still within the slack
 * when the next piece of an answer comes, and was pulled back. The way down follows again as soon as it is [atEnd]. A list that
 * stood still keeps what was decided. Written plainly, like [rowPlaces].
 */
internal fun followsAfterHand(follows: Boolean, moved: Int, left: Float, atEnd: Boolean): Boolean {
    if (moved < 0) return false
    if (atEnd && (moved > 0 || left < 0f)) return true
    return follows
}

/** How near a day is to today: the day line says "Today" and "Yesterday" in words. */
internal enum class DayNear { Today, Yesterday, Other }

/** [day] seen from [today], both in days since 1970. Written plainly for ChatRowsMutationTest, like [rowPlaces]. */
internal fun dayNear(day: Int, today: Int): DayNear {
    if (day == today) return DayNear.Today
    if (day == today - 1) return DayNear.Yesterday
    return DayNear.Other
}

/**
 * The words of the line above the first message of a day (the web's dayLabel): today and yesterday by their word with the
 * date, any other day with its weekday, and with its year where that is not this year.
 */
internal fun dayLabel(day: Int, today: Int, lang: UiLanguage): String {
    val date = LocalDate.ofEpochDay(day.toLong())
    val locale = if (lang == UiLanguage.KO) Locale.KOREAN else Locale.ENGLISH
    fun words(key: String): String = DateTimeFormatter.ofPattern(I18n.t(ChatPageStrings, key, lang), locale).format(date)
    val word = when (dayNear(day, today)) {
        DayNear.Today -> "chatPage.day.today"
        DayNear.Yesterday -> "chatPage.day.yesterday"
        DayNear.Other -> return words(if (date.year == LocalDate.ofEpochDay(today.toLong()).year) "chatPage.day.weekday" else "chatPage.day.year")
    }
    return I18n.t(ChatPageStrings, "chatPage.day.near", lang, "word" to I18n.t(ChatPageStrings, word, lang), "date" to words("chatPage.day.date"))
}

/** No day: a time stamp that cannot be read. */
private const val NO_DAY = Int.MIN_VALUE

/** The time stamp of a row, or null for a row without one. */
private fun rowTime(item: ChatItem): String? = when (item) {
    is ChatItem.User -> item.ts
    is ChatItem.Bot -> item.ts
    is ChatItem.Action -> item.ts
    is ChatItem.System -> item.ts
    is ChatItem.Held -> null
}

/**
 * The day of a time stamp in [zone], in days since 1970, or null for one that cannot be read. [seen] keeps the day of every time
 * stamp it has read: a conversation is read again with every part of a streaming answer (bug 119).
 */
internal fun dayOf(ts: String, seen: HashMap<String, Int>, zone: ZoneId): Int? =
    seen.getOrPut(ts) { runCatching { Instant.parse(ts).atZone(zone).toLocalDate().toEpochDay().toInt() }.getOrDefault(NO_DAY) }.takeIf { it != NO_DAY }

/**
 * [focusKey]: a card the inbox's 원문 보기 asked for; [focusBookmark]: the message the bookmark button asked for. The list scrolls to it
 * once it is loaded. [bookmark] is null where none is offered. [inbox] holds the decisions the cards show and answer, and [online]
 * whether an answer can go out at all.
 */
@Composable
private fun MessageList(
    items: List<ChatItem>,
    outbox: List<OutboxEntry>,
    hasOlder: Boolean,
    serverUrl: String,
    actions: AppActions,
    focusKey: String?,
    focusBookmark: Long?,
    bookmark: Bookmark?,
    inbox: InboxState,
    security: dev.zigmini.core.SecurityHolds,
    online: Boolean,
    referencesEnabled: Boolean,
    sentDocuments: Map<String, dev.zigmini.core.SentDocumentState>,
    hostSupported: Boolean,
    radial: RadialSkills,
    corner: Alignment,
    fades: Boolean,
) {
    val list = rememberLazyListState()
    val scope = rememberCoroutineScope()
    val count = items.size + outbox.size
    val last = items.lastOrNull()
    val lastLength = (last as? ChatItem.Bot)?.text?.length ?: 0
    // Saved with the chat, so coming back from the inbox keeps the position unless something new arrived meanwhile.
    var shownSize by rememberSaveable { mutableIntStateOf(-1) }
    var shownLength by rememberSaveable { mutableIntStateOf(-1) }
    val focusing by rememberUpdatedState(focusKey != null || focusBookmark != null)
    val follow = rememberListFollow(list)
    var follows by follow::on
    var waiting by rememberSaveable { mutableIntStateOf(outbox.size) }
    LaunchedEffect(count, lastLength) {
        // The user's own text, or fewer messages than before: another chat has begun.
        if (outbox.size > waiting || count - outbox.size < shownSize - waiting) follows = true
        waiting = outbox.size
        if (items.isEmpty() || focusing || (count == shownSize && lastLength == shownLength)) return@LaunchedEffect
        if (shownSize < 0 || follows) list.toBottom(count)
        shownSize = count
        shownLength = lastLength
    }
    LaunchedEffect(focusKey, focusBookmark, items.size) {
        val index = items.rowInFocus(focusKey, focusBookmark)
        if (index < 0) return@LaunchedEffect
        list.scrollToItem(index)
        // Who goes back to the bookmark reads there: what comes in does not take that away, however near the end it is.
        follows = focusBookmark == null && follow.atEnd()
        actions.focusHandled()
    }
    val shown = shownSize >= 0
    val nearTop by remember { derivedStateOf { list.firstVisibleItemIndex <= 2 } }
    LaunchedEffect(nearTop, hasOlder, items.size, shown) {
        if (nearTop && hasOlder && shown) actions.loadOlder()
    }
    val canUp by remember { derivedStateOf { list.canScrollBackward } }
    val canDown by remember { derivedStateOf { list.canScrollForward } }
    val zone = remember { ZoneId.systemDefault() }
    val seenDays = remember(zone) { HashMap<String, Int>() }
    val seenTimes = remember { HashMap<String, String>() }
    val places = remember(items, outbox, zone) {
        val stored = items.map { item -> rowTime(item)?.let { dayOf(it, seenDays, zone) } }
        val waits = waitingDays(stored, outbox.map { Instant.ofEpochMilli(it.createdAt).atZone(zone).toLocalDate().toEpochDay().toInt() })
        val none = waits.map { false }
        rowPlaces(
            stored + waits, repliesOn(items.map { it is ChatItem.Bot || it is ChatItem.Action } + none), items.map { it is ChatItem.Action || it.reference() != null } + none,
            items.map { false } + none,
            items.map { item -> rowTime(item)?.let { ts -> seenTimes.getOrPut(ts) { clock(ts) } }.orEmpty() } + waits.map { "" },
        )
    }
    // Asked again with every new row and when the user comes back to the app: "Today" may be yesterday by then.
    val lifecycle by LocalLifecycleOwner.current.lifecycle.currentStateAsState()
    val today = remember(items, outbox, zone, lifecycle) { LocalDate.now(zone).toEpochDay().toInt() }
    Box(Modifier.fillMaxSize()) {
    val readKey = items.lastOrNull { it is ChatItem.User }?.key
    val profile = LocalProfile.current
    val lang = LocalUiLanguage.current
    LazyColumn(
        Modifier.fillMaxSize().then(if (fades) Modifier.fadesUnderHead(Zig.bg) else Modifier).keepsPlace(list, count) { follows }.nestedScroll(follow.hand).testTag("messages"),
        state = list, contentPadding = PaddingValues(top = if (fades) HEAD_ROOM else 0.dp, bottom = ROW_GAP),
    ) {
        itemsIndexed(items, key = { _, item -> item.key }) { index, item ->
            val place = places.getOrNull(index)
            val follows = place?.follows == true
            val apart = place?.apart == true
            val head = place?.head
            val markable = bookmark?.offeredOn(item)
            val marked = markable?.let { it == bookmark?.seq }
            // The press of the mark reaches over the messages beside this one, and takes a finger there before they do.
            Column(Modifier.zIndex(if (marked == true) 1f else 0f)) {
                place?.day?.let { day -> DayLine(remember(day, today, lang) { dayLabel(day, today, lang) }) }
                when (item) {
                    is ChatItem.User -> MineRow(profile.userName, clock(item.ts), if (item.voice) sx("screens.tag.voice") else null, messageKey = item.key, reference = item.reference(), referencesEnabled = referencesEnabled, onReference = actions.addReference, marked = marked, onBookmark = actions.setBookmark, read = item.key == readKey, mode = item.mode) {
                        item.references.forEach { ReferenceTag(it, Modifier.testTag("sent-reference-${it.seq}")) }
                        if (item.images.isNotEmpty()) UserImages(item.images, serverUrl)
                        item.documents.forEach { document ->
                            SentHostDocument(document, sentDocuments[document.grantId], hostSupported, actions.downloadHostDocument, actions.loadSentDocument, actions.revokeHostDocument)
                        }
                        if ((item.images.isEmpty() && item.documents.isEmpty()) || item.text.isNotBlank()) Bubble(item.text, serverUrl)
                    }
                    is ChatItem.Bot -> if (item.precomment) ReplyRow(profile, head, null, follows, apart, messageKey = item.key, noticeSeq = markable, marked = marked, onBookmark = actions.setBookmark) {
                        StepRow(ZigIcons.Info, sx("screens.tag.note"), rememberTyped(item.text), "precomment-${item.key}")
                    } else ReplyRow(profile, head, null, follows, apart, messageKey = item.key, reference = item.reference(), referencesEnabled = referencesEnabled, onReference = actions.addReference, marked = marked, onBookmark = actions.setBookmark) {
                        CopyOnSelect {
                            AnswerDiagramText(item.text, serverUrl, item.streaming)
                        }
                        if (!item.streaming) item.stats?.let { AnswerStats(item.key, it) }
                    }
                    is ChatItem.System -> SystemRow(item.text, item.error)
                    is ChatItem.Held -> {
                        val held = security.items[item.key]
                        if (held != null) SecurityHoldCard(held, security.rememberSupported, online, actions)
                        else HeldCard(item, online, actions)
                    }
                    is ChatItem.Action -> ReplyRow(profile, head, if (item.request.permission) sx("screens.permissionRequest") else sx("screens.question"), follows, apart) {
                        ActionCard(item, inbox, online, actions)
                    }
                }
            }
        }
        outboxRows(outbox, serverUrl, actions) { index ->
            places.getOrNull(items.size + index)?.day?.let { day -> DayLine(remember(day, today, lang) { dayLabel(day, today, lang) }) }
        }
    }
    Column(Modifier.align(corner).then(radial.scrollButtons(under = 8.dp)).padding(start = NAV_EDGE, end = NAV_EDGE, bottom = 8.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
        // On top of the other two, which stand from the bottom up: they stay where they are when it comes and goes.
        Floating(bookmark?.seq != null) {
            NavButton(sx("screens.bookmark.open"), "bookmark", items.isNotEmpty(), onClick = actions.openBookmark, icon = ZigIcons.BookmarkFilled)
        }
        NavButton("▲", "up", canUp, onClick = {
            scope.launch {
                val first = list.firstVisibleItemIndex
                val partly = list.firstVisibleItemScrollOffset > 0
                val target = items.indices.lastOrNull { items[it] is ChatItem.User && (it < first || (it == first && partly)) }
                follows = false
                list.scrollToItem(target ?: 0)
            }
        })
        NavButton("▼", "down", canDown, onClick = {
            scope.launch {
                val first = list.firstVisibleItemIndex
                val target = items.indices.firstOrNull { items[it] is ChatItem.User && it > first }
                if (target != null) list.scrollToItem(target) else list.toBottom(count)
                follows = target == null || follow.atEnd()
            }
        }, onDoubleClick = {
            scope.launch {
                list.toBottom(count)
                follows = true
            }
        })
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

/** How much of the page covers the messages [at] this part of the way down the fade. It eases at both ends, so neither shows as a line. */
internal fun fadeCover(at: Float): Float = 1f - at * at * (3f - 2f * at)

/** [fadeCover] from the head to the end of the fade, in [steps] equal steps. */
internal fun fadeSteps(steps: Int): List<Float> = List(steps + 1) { fadeCover(it / steps.toFloat()) }

/**
 * Paints the [page] over the upper edge of the messages, dense at the head and clear at the end of the fade. It reads nothing of the
 * list, so a scroll neither draws it again nor composes anything, and it takes no press and no word of TalkBack.
 */
private fun Modifier.fadesUnderHead(page: Color): Modifier = drawWithCache {
    val fade = size.copy(height = HEAD_FADE.toPx())
    val brush = Brush.verticalGradient(fadeSteps(8).map { page.copy(alpha = it) }, endY = fade.height)
    onDrawWithContent {
        drawContent()
        drawRect(brush, size = fade)
    }
}

/**
 * A scroll button over the messages: the plain button material on a ground of its own, because the messages lie behind it.
 * It is no [GlassButton], which has no double press. With an [icon] the [label] is only its name for TalkBack.
 */
@OptIn(ExperimentalFoundationApi::class)
@Composable
private fun NavButton(label: String, tag: String, enabled: Boolean, onClick: () -> Unit, onDoubleClick: (() -> Unit)? = null, icon: ImageVector? = null) {
    val source = remember { MutableInteractionSource() }
    val pressed by source.collectIsPressedAsState()
    val focused by source.collectIsFocusedAsState()
    val look = zigButtonLook(ButtonKind.Plain, pressed, enabled)
    // The low-spec material is opaque and needs no ground.
    val under = if (LocalLowSpec.current) Color.Transparent else Zig.input.copy(alpha = NAV_UNDER)
    Box(
        Modifier.size(NAV_SIZE).then(if (focused) Modifier.focusRing(Zig.focus, NAV_SIZE / 2) else Modifier)
            .background(under, CircleShape).zigGlass(look, NAV_SIZE / 2)
            .combinedClickable(interactionSource = source, indication = null, enabled = enabled, role = Role.Button, onDoubleClick = onDoubleClick, onClick = onClick)
            .testTag("nav-$tag"),
        contentAlignment = Alignment.Center,
    ) {
        // The colour of the mark on the message: in the ink of ▲ the picture looks like a letter of the words behind it.
        if (icon != null) Icon(icon, contentDescription = label, tint = if (enabled) Zig.accentInk else look.ink, modifier = Modifier.size(MARK_SIZE))
        else DisableSelection { Text(label, color = look.ink, fontSize = 13.sp, lineHeight = 19.sp) }
    }
}

/** The line above the first message of a day: the date in the middle of a thin line, as on the web. */
@Composable
internal fun DayLine(label: String) {
    Row(
        Modifier.fillMaxWidth().padding(start = PAGE_EDGE, end = PAGE_EDGE, top = ROW_GAP),
        horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.CenterVertically,
    ) {
        Box(Modifier.weight(1f).height(1.dp).background(Zig.neutral))
        Text(
            label, color = Zig.muted, fontSize = 12.sp, lineHeight = 17.sp, fontWeight = FontWeight.SemiBold, textAlign = TextAlign.Center,
            modifier = Modifier.semantics { heading() }.testTag("day-line"),
        )
        Box(Modifier.weight(1f).height(1.dp).background(Zig.neutral))
    }
}

/**
 * What the two swipes of the stored message [seq] do: to the left [onReference], while [references] can be added, and to the right
 * [onBookmark], which gets null to remove the mark. [marked]: the message has the bookmark; null where none is offered.
 */
private data class MessageSwipes(
    val seq: Long, val references: Boolean, val onReference: (Long) -> Unit, val marked: Boolean?, val onBookmark: (Long?) -> Unit,
) {
    /** The same two for TalkBack, which cannot swipe. */
    fun actions(lang: UiLanguage) = referenceSwipeActions(seq, references, onReference, lang) + messageSwipeMarks(seq, marked, onBookmark, lang)
}

/**
 * The mark of the message with the bookmark; a press removes it. Its place is no higher for it, so no word moves when a message is
 * marked: the rest of the press lies over the room around it, as with an inline [CardLink].
 */
@Composable
private fun BookmarkMark(swipes: MessageSwipes, modifier: Modifier = Modifier) {
    val label = tr(ReferenceSwipeStrings, "swipe.bookmark.remove")
    Box(
        modifier.layout { measurable, _ ->
            val placeable = measurable.measure(Constraints())
            val size = MARK_SIZE.roundToPx()
            layout(size, size) { placeable.place((size - placeable.width) / 2, (size - placeable.height) / 2) }
        }.size(MARK_PRESS).testTag("bookmark-${swipes.seq}").pressable(HEADER_PRESS_CORNER) { swipes.onBookmark(null) }.semantics { contentDescription = label },
        contentAlignment = Alignment.Center,
    ) { Icon(ZigIcons.BookmarkFilled, contentDescription = null, tint = Zig.accentInk, modifier = Modifier.size(MARK_SIZE)) }
}

/**
 * The frame of a message across the chat. With [swipes] it follows a drag to a side that does something and springs back when the finger
 * lifts or the gesture is cancelled (patch 34). [inside]: what scrolls sideways in the message, which its body finds as [LocalSideScroll].
 */
@Composable
private fun swipeFrame(messageKey: String, swipes: MessageSwipes?, inside: SideScroll): Modifier {
    var dragX by remember { mutableFloatStateOf(0f) }
    var dragging by remember { mutableStateOf(false) }
    val shownX by animateFloatAsState(dragX, if (dragging) snap() else tween(180), label = "message-swipe")
    val swipe = if (swipes == null) Modifier else Modifier.testTag("reference-message-$messageKey")
        .messageSwipe(swipes, inside) { x, active -> dragX = x; dragging = active }
    // The gesture reads positions before this offset, so moving the row does not change the measured drag.
    return swipe.fillMaxWidth().offset { IntOffset(shownX.roundToInt(), 0) }
}

/** The thin line at the left of a reply. It runs [from] there to the end of its row, so rows without that gap join into one line. */
private fun Modifier.threadLine(color: Color, from: Dp): Modifier =
    drawBehind { drawRect(color, Offset(0f, from.toPx()), Size(THREAD_LINE.toPx(), size.height - from.toPx())) }

/**
 * A tag beside the time of a message: voice, the kind of a card, the state of a text that is not confirmed. [attention]: that
 * text did not arrive, so the tag has the attention colours.
 */
@Composable
private fun MessageTag(text: String, attention: Boolean = false) {
    val shape = RoundedCornerShape(6.dp)
    Text(
        text, color = if (attention) Zig.warnInk else Zig.text, fontSize = 12.sp, lineHeight = 17.sp, maxLines = 1,
        modifier = Modifier.clip(shape).background(if (attention) Zig.warnWash else Zig.chip)
            .then(if (attention) Modifier.border(1.dp, Zig.warnLine, shape) else Modifier).padding(horizontal = 6.dp),
    )
}

/**
 * The words of my message in their bubble, with the Markdown the user typed ([AnswerMarkdown]). [serverUrl] is for its pictures.
 * [waiting]: the gateway has not confirmed them yet, so they show fainter. [scrolls] as in [MineRow].
 */
@Composable
internal fun Bubble(text: String, serverUrl: String, waiting: Boolean = false, scrolls: Boolean = true) {
    val hand = LocalHand.current
    fun room(side: Hand) = if (scrolls && hand == side) BUBBLE_NAV_ROOM else BUBBLE_ROOM
    Box(
        Modifier.testTag("my-bubble").widthIn(max = BUBBLE_MAX_WIDTH).alpha(if (waiting) 0.72f else 1f).clip(BUBBLE_SHAPE).background(Zig.bubble)
            .border(1.dp, Zig.bubbleLine, BUBBLE_SHAPE).padding(start = room(Hand.Left), top = 11.dp, end = room(Hand.Right), bottom = 11.dp),
    ) {
        val style = AnswerTextStyle(15.sp, 21.sp, color = Zig.strong, weight = FontWeight.Medium)
        CopyTyped(text) { AnswerMarkdown(text, style = style, copyable = true, typed = true, serverUrl = serverUrl) }
    }
}

/**
 * My message, at the right (work 52664c6d): what [body] draws (the references, the photos, the documents, the bubble), and
 * under it one line with the time, the tags and "Read". On the side of the hand all of it keeps [mineRoom] from the edge, and the line
 * under it keeps with the words of the bubble, so neither the words nor the time lie under a scroll button (improvement 919). No name
 * shows; TalkBack still hears [name] with that line, and its reference action (improvement 33: a left swipe adds the reference, and no
 * button does). [marked] and [onBookmark] as in [MessageSwipes]: the mark stands beside the time.
 * [attention] as in [MessageTag]. [scrolls]: the list has the scroll buttons. The conversation of a work has none, so nothing leaves them room.
 */
@Composable
internal fun MineRow(
    name: String, time: String, tag: String?, messageKey: String = "", reference: MessageReference? = null, referencesEnabled: Boolean = true,
    onReference: (Long) -> Unit = {}, marked: Boolean? = null, onBookmark: (Long?) -> Unit = {}, read: Boolean = false, mode: SendMode? = null, attention: Boolean = false, scrolls: Boolean = true, body: @Composable ColumnScope.() -> Unit,
) {
    val hand = LocalHand.current
    fun edge(side: Hand) = if (scrolls) mineRoom(hand, side, PAGE_EDGE.value, NAV_EDGE.value, NAV_SIZE.value).dp else PAGE_EDGE
    fun beside(side: Hand) = if (scrolls && hand == side) BUBBLE_NAV_ROOM else 0.dp
    val swipes = reference?.let { MessageSwipes(it.seq, referencesEnabled, onReference, marked, onBookmark) }
    val lang = LocalUiLanguage.current
    val inside = remember { SideScroll() }
    Column(
        swipeFrame(messageKey, swipes, inside).padding(start = edge(Hand.Left), end = edge(Hand.Right), top = ROW_GAP),
        horizontalAlignment = Alignment.End,
        verticalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        CompositionLocalProvider(LocalSideScroll provides inside) { body() }
        val meta = if (reference == null) Modifier else Modifier.testTag("reference-action-${reference.seq}")
        Row(
            Modifier.padding(start = beside(Hand.Left), end = beside(Hand.Right)).then(meta).semantics(mergeDescendants = true) {
                text = AnnotatedString(name)
                if (swipes != null) customActions = swipes.actions(lang)
            },
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            if (time.isNotEmpty()) Text(time, color = Zig.muted, fontSize = 12.sp, lineHeight = 17.sp, maxLines = 1)
            if (swipes != null && marked == true) BookmarkMark(swipes)
            tag?.let { MessageTag(it, attention) }
            mode?.let { SendModeTag(it) }
            if (read) {
                // The dot only divides the time from the word for the eye.
                Text("·", color = Zig.muted, fontSize = 12.sp, lineHeight = 17.sp, modifier = Modifier.clearAndSetSemantics { })
                Text(sx("screens.read"), color = Zig.muted, fontSize = 12.sp, lineHeight = 17.sp, modifier = Modifier.testTag("read-$messageKey"))
            }
        }
    }
}

/**
 * A row of the agent's reply (work 52664c6d), on the thin line at the left. The first row of a reply has a head: the agent's
 * picture, the name, the [time] and a tag. So has a later row whose time has changed ([rowPlaces]). Any other later row has no [time] and
 * no head: TalkBack still finds the agent's name and the reference action in the gap above it. The line runs on through the gap above a
 * row that [follows], and beside its head. Behind a message that is one of its own ([apart]) the gap is wider and has no line.
 * [marked] and [onBookmark] as in [MessageSwipes]: the mark stands at the end of the head, or of that gap in a row without one.
 * [noticeSeq]: the stored seq of a notice, which has no [reference] and takes only the bookmark.
 */
@Composable
internal fun ReplyRow(
    profile: ProfileLook, time: String?, tag: String?, follows: Boolean, apart: Boolean = false, messageKey: String = "",
    reference: MessageReference? = null, referencesEnabled: Boolean = true, onReference: (Long) -> Unit = {},
    noticeSeq: Long? = null, marked: Boolean? = null, onBookmark: (Long?) -> Unit = {}, body: @Composable () -> Unit,
) {
    val name = profile.agentName
    val swipes = (reference?.seq ?: noticeSeq)?.let { MessageSwipes(it, reference != null && referencesEnabled, onReference, marked, onBookmark) }
    val lang = LocalUiLanguage.current
    val inside = remember { SideScroll() }
    Column(
        swipeFrame(messageKey, swipes, inside)
            .padding(start = PAGE_EDGE, end = PAGE_EDGE, top = if (follows) 0.dp else ROW_GAP)
            .threadLine(Zig.neutral, from = if (apart) APART_GAP else 0.dp)
            .padding(start = THREAD_INDENT, top = if (follows) 0.dp else 2.dp, bottom = 2.dp),
    ) {
        if (follows) {
            val named = if (swipes == null || time != null) Modifier else Modifier.testTag("reference-action-${swipes.seq}").semantics(mergeDescendants = true) {
                text = AnnotatedString(name)
                customActions = swipes.actions(lang)
            }
            // The press of the mark reaches over the words under it, and takes a finger there before they do. So it does in the head.
            Box(Modifier.zIndex(if (marked == true) 1f else 0f).then(named).fillMaxWidth().height(if (apart) APART_GAP else FOLLOW_GAP), contentAlignment = Alignment.CenterEnd) {
                // The box of a notice stands close under another one: over its own edge the mark can't be taken for that one's.
                if (swipes != null && marked == true && time == null) BookmarkMark(swipes, if (reference != null) Modifier else Modifier.align(Alignment.BottomEnd).offset(y = NOTICE_MARK_DROP))
            }
        }
        if (time != null) {
            val head = if (swipes == null) Modifier else Modifier.testTag("reference-action-${swipes.seq}")
                .semantics(mergeDescendants = true) { customActions = swipes.actions(lang) }
            Box(Modifier.zIndex(if (marked == true) 1f else 0f).fillMaxWidth().padding(bottom = HEAD_GAP)) {
                Row(head.padding(end = if (marked == true) MARK_SIZE + 8.dp else 0.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    AgentAvatar(profile.agentAvatar, name, Modifier.testTag("bot-avatar"), size = HEAD_PICTURE)
                    Text(
                        name, color = Zig.strong, fontSize = 13.sp, lineHeight = 19.sp, fontWeight = FontWeight.Bold, maxLines = 1, overflow = TextOverflow.Ellipsis,
                        modifier = Modifier.weight(1f, fill = false),
                    )
                    if (time.isNotEmpty()) Text(time, color = Zig.muted, fontSize = 12.sp, lineHeight = 17.sp, maxLines = 1)
                    tag?.let { MessageTag(it) }
                }
                if (swipes != null && marked == true) BookmarkMark(swipes, Modifier.align(Alignment.CenterEnd))
            }
        }
        CompositionLocalProvider(LocalSideScroll provides inside) { body() }
    }
}

/** A step of the work as one row: its icon, its state in a [word], and what it says. */
@Composable
private fun StepRow(icon: ImageVector, word: String, words: AnnotatedString, tag: String) {
    Row(
        Modifier.fillMaxWidth().clip(STEP_SHAPE).background(Zig.deep).padding(horizontal = 14.dp, vertical = 10.dp),
        horizontalArrangement = Arrangement.spacedBy(9.dp),
    ) {
        // The icon stands in the middle of the first line.
        Icon(icon, contentDescription = null, tint = Zig.icon, modifier = Modifier.padding(top = 2.dp).size(15.dp))
        Text(word, color = Zig.text, fontSize = 12.sp, lineHeight = 19.sp, fontWeight = FontWeight.Bold, modifier = Modifier.alignByBaseline())
        LinkedText(words, color = Zig.muted, fontSize = 13.sp, lineHeight = 19.sp, modifier = Modifier.weight(1f).alignByBaseline().testTag(tag))
    }
}

/** A line of the gateway between the messages: its icon and what it says. An error has the danger ink, and its words say that it is one. */
@Composable
internal fun SystemRow(words: String, error: Boolean) {
    Row(
        Modifier.fillMaxWidth().padding(start = PAGE_EDGE + THREAD_INDENT, end = PAGE_EDGE, top = FOLLOW_GAP),
        horizontalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        Icon(ZigIcons.Info, contentDescription = null, tint = if (error) Zig.dangerInk else Zig.icon, modifier = Modifier.padding(top = 2.dp).size(13.dp))
        Text(words, color = if (error) Zig.dangerInk else Zig.muted, fontSize = 12.sp, lineHeight = 17.sp, fontWeight = FontWeight.Medium, modifier = Modifier.weight(1f))
    }
}

/**
 * It looks at a finger after what is inside the message and before the list. What a table or a selection in there took is no swipe, but for
 * a pull that moves no table ([messageSwipeKeeps]). Once the swipe has started it takes the finger until that lifts (bug 1120): a thumb
 * swipes in an arc, which the list would take for a scroll on the way, and a list that still moves takes any finger that stops it.
 */
private fun Modifier.messageSwipe(swipes: MessageSwipes, inside: SideScroll, move: (Float, Boolean) -> Unit): Modifier =
    pointerInput(swipes, inside) {
        val left = swipes.references
        val right = swipes.marked != null
        if (!left && !right) return@pointerInput
        awaitEachGesture {
            val down = awaitFirstDown(requireUnconsumed = false, pass = PointerEventPass.Final)
            val atStart = inside.atStart()
            // A photo's tap handler consumes down. Only later consumption (scroll/selection) owns the drag.
            var cancelled = false
            var started = false
            var released = false
            // Bug 64: the sum of the finger's own moves. A list auto-scroll moves the row under the finger; that is not a drag.
            var distance = Offset.Zero
            try { while (!released) {
                val event = awaitPointerEvent()
                val change = event.changes.firstOrNull { it.id == down.id } ?: break
                distance += change.positionChangeIgnoreConsumed()
                val elapsed = change.uptimeMillis - down.uptimeMillis
                val longPress = viewConfiguration.longPressTimeoutMillis
                val taken = change.isConsumed && !messageSwipeKeeps(distance.x, atStart, right)
                val offered = if (distance.x < 0f) left else right
                if (offered) started = referenceSwipeStarted(started, elapsed, longPress, distance.x, distance.y, viewConfiguration.touchSlop)
                if (referenceSwipeCancels(taken, event.changes.size, started, elapsed, longPress, distance.y, viewConfiguration.touchSlop)) cancelled = true
                if (started && !cancelled) change.consume()
                released = !change.pressed
                if (!released) move(messageSwipeOffset(distance.x, cancelled, density, left, right), true)
                if (released && !cancelled) when (messageSwipeEnd(distance.x, density, left, right)) {
                    SwipeEnd.Reference -> swipes.onReference(swipes.seq)
                    SwipeEnd.Bookmark -> swipes.onBookmark(if (swipes.marked == true) null else swipes.seq)
                    SwipeEnd.None -> Unit
                }
            } } finally { move(0f, false) }
        }
    }

private fun MessageReference.roleLabel(agentName: String, me: String) = if (role == "user") me else agentName

@Composable
internal fun ReferenceTag(reference: MessageReference, modifier: Modifier = Modifier, enabled: Boolean = true, remove: (() -> Unit)? = null) {
    val removeLabel = sx("screens.reference.removeLabel", "preview" to reference.preview)
    Row(modifier.fillMaxWidth().padding(vertical = 2.dp).border(1.dp, Zig.neutral, RoundedCornerShape(8.dp))
        .background(Zig.card, RoundedCornerShape(8.dp)).padding(8.dp),
        horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
        Text("${reference.roleLabel(LocalProfile.current.agentName, sx("screens.me"))}: ${reference.preview}", color = Zig.text, fontSize = 13.sp, lineHeight = 19.sp,
            modifier = Modifier.weight(1f), maxLines = 1, overflow = TextOverflow.Ellipsis)
        if (remove != null) PillButton(sx("screens.reference.remove"), ButtonKind.Plain, enabled = enabled,
            modifier = Modifier.testTag("reference-remove-${reference.seq}").semantics {
                contentDescription = removeLabel
            }, onClick = remove)
    }
}

private val NOTICE_SHAPE = RoundedCornerShape(12.dp)

/** A notice is at least this high: room for the 44dp press of its button. */
private val NOTICE_HEIGHT = 44.dp

/**
 * What needs the user before anything else, above the messages, in one box in the attention colours (work 52664c6d):
 * a new version of the gateway, an update that runs, a new session that is held, a new version of the app.
 * Each is a row with its icon, its words and at most one button; two rows stand under each other with a line between them.
 * [appUpdate]: the open memo leaves the new app version out (core chatBottomRowsOf).
 */
@Composable
private fun ChatNotices(state: UiState, actions: AppActions, appUpdate: Boolean, modifier: Modifier) {
    val version = state.versionNotice
    val update = state.updateLine
    val force = sessionForceLine(state.forceStatus, LocalUiLanguage.current)
    val app = state.appUpdate?.takeIf { appUpdate }
    if (version == null && update == null && force == null && app == null) return
    Column(modifier.fillMaxWidth().clip(NOTICE_SHAPE).background(Zig.warnWash).border(1.dp, Zig.warnLine, NOTICE_SHAPE).testTag("notices")) {
        // A line stands above every row but the first.
        var rows = 0
        if (version != null) {
            NoticeDivider(rows++ > 0)
            VersionNoticeBar(version, actions.dismissVersionNotice, state.updateBusy, actions.updateGateway, state.confirmationBadge) { actions.openPage(AppPage.Inbox) }
        }
        if (update != null) {
            NoticeDivider(rows++ > 0)
            NoticeRow(
                ZigIcons.Download, update, textModifier = Modifier.testTag("update-line"),
                action = if (state.updateEnded) ({ NoticeClose(sx("screens.update.close"), "update-line-close", actions.closeUpdateLine) }) else null,
            )
        }
        if (force != null) {
            NoticeDivider(rows++ > 0)
            NoticeRow(ZigIcons.RotateCcw, force, textModifier = Modifier.testTag("force-session-status"))
        }
        if (app != null) {
            NoticeDivider(rows++ > 0)
            NoticeRow(
                ZigIcons.Smartphone, sx("screens.appUpdate.version", "version" to app.versionName), Modifier.testTag("app-update"),
                textModifier = Modifier.testTag("app-update-version"), note = sx("screens.appUpdate.permission"),
            ) { NoticeButton(sx("screens.appUpdate.download"), "app-update-download", enabled = !state.appDownloadBusy, onClick = actions.downloadApp) }
        }
    }
}

@Composable
private fun NoticeDivider(shown: Boolean) {
    if (shown) Box(Modifier.fillMaxWidth().height(1.dp).background(Zig.warnLine))
}

/** One notice: its icon, its words, a quieter [note] under them, and its one [action]. */
@Composable
private fun NoticeRow(
    icon: ImageVector, words: String, modifier: Modifier = Modifier, textModifier: Modifier = Modifier, note: String? = null,
    action: (@Composable RowScope.() -> Unit)? = null,
) {
    Row(
        modifier.fillMaxWidth().heightIn(min = NOTICE_HEIGHT).padding(start = 14.dp, end = 7.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(9.dp),
    ) {
        Icon(icon, contentDescription = null, tint = Zig.warn, modifier = Modifier.size(16.dp))
        Column(Modifier.weight(1f).padding(vertical = 6.dp)) {
            Text(words, color = Zig.warnInk, fontSize = 13.sp, lineHeight = 17.sp, fontWeight = FontWeight.SemiBold, modifier = textModifier)
            note?.let { Text(it, color = Zig.warnInk, fontSize = 12.sp, lineHeight = 17.sp) }
        }
        action?.invoke(this)
    }
}

/** The one button of a notice: a small plain button with its word in the accent ink, in a 44dp press. */
@Composable
private fun NoticeButton(label: String, tag: String, enabled: Boolean = true, onClick: () -> Unit) {
    GlassButton(ButtonKind.Plain, onClick, Modifier.testTag(tag), enabled, padding = PaddingValues(horizontal = 10.dp), height = 30.dp) {
        // Switched off, the word fades with the ink of the button.
        Text(label, color = if (enabled) Zig.accentInk else LocalContentColor.current, fontSize = 13.sp, lineHeight = 19.sp, fontWeight = FontWeight.Bold, maxLines = 1)
    }
}

/** The quiet close at the end of a notice, in a 44dp press. */
@Composable
private fun NoticeClose(label: String, tag: String, onClick: () -> Unit) {
    Box(Modifier.size(44.dp).testTag(tag).pressable(HEADER_PRESS_CORNER, onClick = onClick).semantics { contentDescription = label }, contentAlignment = Alignment.Center) {
        Icon(ZigIcons.X, contentDescription = null, tint = Zig.warnInk, modifier = Modifier.size(16.dp))
    }
}

/**
 * Plan Todo 22: the active gateway's new version; the close at its end hides it until the next connection. An npm install
 * ([dev.zigmini.app.VersionNotice.updatable]) also gets the "업데이트" button, which asks for a confirmation first (plan Todo 48).
 * [waiting] inbox questions (the inbox badge) hold that button and show a row with a button to the inbox (2026-10-18).
 */
@Composable
private fun VersionNoticeBar(notice: dev.zigmini.app.VersionNotice, dismiss: () -> Unit, busy: Boolean, update: () -> Unit, waiting: Int, openInbox: () -> Unit) {
    val lang = LocalUiLanguage.current
    val held = if (notice.updatable) dev.zigmini.core.pendingQuestionsText(waiting, lang) else null
    var confirming by remember { mutableStateOf(false) }
    if (confirming) {
        ZigDialog(
            close = { confirming = false },
            title = sx("screens.update.title"),
            text = { Text(dev.zigmini.core.updateConfirmText(notice.current, notice.latest, lang), modifier = Modifier.testTag("version-update-confirm-text")) },
            confirmButton = {
                TextButton(onClick = { confirming = false; update() }, modifier = Modifier.testTag("version-update-confirm")) { Text(sx("screens.update.button")) }
            },
            dismissButton = {
                TextButton(onClick = { confirming = false }, modifier = Modifier.testTag("version-update-cancel")) { Text(sx("screens.cancel")) }
            },
        )
    }
    NoticeRow(ZigIcons.Download, dev.zigmini.app.versionNoticeText(notice, lang), Modifier.testTag("version-notice")) {
        if (notice.updatable) NoticeButton(if (busy) sx("screens.update.busy") else sx("screens.update.button"), "version-update", enabled = !busy && held == null) { confirming = true }
        NoticeClose(sx("screens.update.dismiss"), "version-notice-close", dismiss)
    }
    if (held != null) NoticeRow(ZigIcons.Inbox, held, textModifier = Modifier.testTag("version-update-questions")) {
        NoticeButton(sx("screens.update.openInbox"), "version-update-open-inbox", onClick = openInbox)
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
    ZigDialog(
        close = close,
        title = dialog.title,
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
                    Text(label, color = if (dialog.danger) Zig.dangerInk else Color.Unspecified)
                }
            }
        },
        dismissButton = { TextButton(onClick = close, modifier = Modifier.testTag("new-session-cancel")) { Text(dialog.cancel) } },
    )
}
