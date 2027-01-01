package dev.zigmini.app.ui

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.gestures.Orientation
import androidx.compose.foundation.interaction.InteractionSource
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsFocusedAsState
import androidx.compose.foundation.interaction.collectIsPressedAsState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.asPaddingValues
import androidx.compose.foundation.layout.displayCutout
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.ime
import androidx.compose.foundation.layout.imeAnimationTarget
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.systemBars
import androidx.compose.foundation.layout.union
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.layout.wrapContentHeight
import androidx.compose.foundation.layout.wrapContentWidth
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicText
import androidx.compose.foundation.text.selection.DisableSelection
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Icon
import androidx.compose.material3.LocalTextStyle
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveableStateHolder
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusProperties
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.lerp
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.graphics.vector.rememberVectorPainter
import androidx.compose.ui.layout.Layout
import androidx.compose.ui.layout.layout
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Constraints
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.coerceAtLeast
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.zigmini.app.AppPage
import dev.zigmini.app.FrameScreen
import dev.zigmini.app.MorePage
import dev.zigmini.app.Screen
import dev.zigmini.app.UiState
import dev.zigmini.app.backClosesDetail
import dev.zigmini.app.backFrom
import dev.zigmini.app.badgeText
import dev.zigmini.app.barShown
import dev.zigmini.app.detailBeside
import dev.zigmini.app.frameScreenOf
import dev.zigmini.app.railShown
import dev.zigmini.app.sideLookOf
import dev.zigmini.core.ActionAnswer
import dev.zigmini.core.DecisionAnswerRequest
import dev.zigmini.core.DecisionInfo
import dev.zigmini.core.GatewaySocket
import dev.zigmini.core.MEMO_MAX_IMAGES
import dev.zigmini.core.ManualLang
import dev.zigmini.core.ModelChoice
import dev.zigmini.core.SendMode
import dev.zigmini.core.ToolGrantLookup
import dev.zigmini.core.ToolGrantProposal
import dev.zigmini.core.ToolGrantRevokeResult
import dev.zigmini.core.UiLanguage
import dev.zigmini.core.UsageSide
import dev.zigmini.core.WorkStatus
import dev.zigmini.core.strings.WorkDetailStrings
import dev.zigmini.core.strings.WorkStatusUiStrings
import dev.zigmini.core.workToneOf
import dev.zigmini.core.workTroubleCounts

class AppActions(
    /** Enrolls by hand: the gateway address and the pasted enrollment token (or the whole `zigmini://enroll` text). */
    val addGateway: (String, String) -> Unit = { _, _ -> },
    /** Opens the camera QR scanner, after the phone's question for the camera; the scanned enrollment text goes to the model. */
    val scanQr: () -> Unit = {},
    /** Opens the page of this app in the phone's settings, where the camera can be allowed. */
    val openCameraSettings: () -> Unit = {},
    val cancelEnrollment: () -> Unit = {},
    val selectGateway: (String) -> Unit = {},
    val removeGateway: (String) -> Unit = {},
    /** Shows a page (work 52664c6d): the bar and the rail, Back, and what leads to the inbox. */
    val openPage: (AppPage) -> Unit = {},
    /** Shows a screen of the More page, or its list for null: the gateway screen, the language screen and the app version. */
    val openMore: (MorePage?) -> Unit = {},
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
    /** New session in the chat's head and the two buttons of its dialog (plan force-rotate-6f7ef2d9, command 2). */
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
    /** The look of this device (ui/Look.kt): its theme and its low-spec switch. */
    val setThemeChoice: (ThemeChoice) -> Unit = {},
    val setLowSpec: (Boolean) -> Unit = {},
    /** The hand that holds this device (ui/Hand.kt). */
    val setHand: (Hand) -> Unit = {},
    val setModel: (ModelChoice) -> Unit = {},
    val setThinkingLevel: (String) -> Unit = {},
    val setNotificationMode: (dev.zigmini.core.NotificationMode) -> Unit = {},
    val reloadNotifications: () -> Unit = {},
    val pttStart: () -> Unit = {},
    val pttStop: () -> Unit = {},
    val pttCancel: () -> Unit = {},
    val dismissNotice: () -> Unit = {},
    val dismissVersionNotice: () -> Unit = {},
    /** The version notice's "업데이트" button after its confirmation: `POST /api/update` (plan Todo 48). */
    val updateGateway: () -> Unit = {},
    /** The close of the row that tells how an update ended (bug 961). */
    val closeUpdateLine: () -> Unit = {},
    /** The "새 앱 버전" notice's button: a download link opened in the browser (plan Todo 20). */
    val downloadApp: () -> Unit = {},
    val loadOlder: () -> Unit = {},
    val dismissWorkSlot: (String) -> Unit = {},
    /** The usage panel is seen (ui/Usage.kt): the model reads the usage when a read is due. True reads now, for Retry. */
    val readUsage: (Boolean) -> Unit = {},
    /** The gateways of the work page are seen (ui/ResourceMeters.kt): the model asks each of them what its computer uses. */
    val readResources: () -> Unit = {},
    /** They are no longer seen: the model drops the values and what it still asks for. */
    val forgetResources: () -> Unit = {},
    /** Whether the usage says what is used or what is left; the choice is kept on this device. */
    val setUsageSide: (UsageSide) -> Unit = {},
    /** Folds the side column of a wide screen to its strip (true) or puts it back; the choice is kept on this device. */
    val setSideFolded: (Boolean) -> Unit = {},
    /** A press on a work's card: opens the detail of that work over the work page (the work's id), or closes it for null. */
    val openWorkDetail: (String?) -> Unit = {},
    /** The conversation of a work (ui/WorkTalkPage.kt), where the gateway shows them. */
    val talk: TalkActions = TalkActions(),
    /** Reads the open detail of a work again after a read that failed. */
    val retryWorkDetail: () -> Unit = {},
    /** Opens the inbox at one question (the decision id): the button of a work's detail, and the link of a chat card. */
    val openInboxAt: (String) -> Unit = {},
    /** The manual row of the More page and the manual's language switch: `GET /api/manual?lang=`. */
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
    /** Puts the bookmark on the message with this stored seq, or takes it away (null). */
    val setBookmark: (Long?) -> Unit = {},
    val openBookmark: () -> Unit = {},
    /** Saves the gateway-wide UI language (`PUT /api/settings/language`). */
    val setUiLanguage: (UiLanguage) -> Unit = {},
    /** Shows a font in the settings, and picks one for the web and every app; null is the default font. */
    val sampleFont: (String?) -> Unit = {},
    val useFont: (String?) -> Unit = {},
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
    /** Improvement 1061: the one more sign-in of an account that the gateway offers it to (provider, account name). */
    val signInOnceMore: (String, String) -> Unit = { _, _ -> },
    val openAccountLoginPage: () -> Unit = {},
    val answerAccountLogin: (String) -> Unit = {},
    val cancelAccountLogin: () -> Unit = {},
    /** Sends a provider's API key to the gateway; the app keeps none of it. */
    val saveAccountKey: (String, String) -> Unit = { _, _ -> },
    /** Work d682191c: pins an account of a provider (provider, account name); a null name clears the provider's pin. */
    val pinAccount: (String, String?) -> Unit = { _, _ -> },
    /** Improvement 903: tests an account of a provider (provider, account name) with one short request. */
    val testAccount: (String, String) -> Unit = { _, _ -> },
    /** Improvement 913: asks whether to remove an account (provider, account name); [removeAccount] does it, [keepAccount] closes the question. */
    val askAccountRemoval: (String, String) -> Unit = { _, _ -> },
    val removeAccount: () -> Unit = {},
    val keepAccount: () -> Unit = {},
    /** 294: a tool card's grant from every page of its agent's grant list (decision id, proposal); null hides access management. */
    val toolGrant: (suspend (String, ToolGrantProposal) -> ToolGrantLookup)? = null,
    /** 294: revokes one grant at the revision on screen: agent id, grant id, operation id, expected revision. */
    val revokeToolGrant: (suspend (String, String, String, Int) -> ToolGrantRevokeResult)? = null,
)

/**
 * The app. [keyboardOpen] takes the bar from under the page, so the composer keeps its room. The window knows it; a test
 * that draws the short screen an open keyboard leaves says so itself, because its device shows no keyboard.
 */
@Composable
fun ZigApp(state: UiState, actions: AppActions, keyboardOpen: Boolean = keyboardOpens()) {
    val over = remember { OverApp() }
    CompositionLocalProvider(LocalProfile provides profileLook(state), LocalUiLanguage provides state.uiLanguage, LocalHand provides state.hand, LocalOverApp provides over) {
        CopyOnSelectWindow {
            Box(Modifier.fillMaxSize().background(Zig.bg).safeDrawingPadding()) {
                when (state.screen) {
                    Screen.Loading -> Text(sx("screens.loading"), color = Zig.muted, modifier = Modifier.align(Alignment.Center))
                    Screen.Pairing -> if (state.enrollWait != null) EnrollWaitScreen(state.enrollWait, actions.cancelEnrollment) else PairingScreen(state, actions)
                    Screen.Chat, Screen.Unreachable -> AppFrame(state, actions, keyboardOpen)
                }
            }
            OverAppPlace(over)
        }
    }
}

/**
 * The screen of an enrolled gateway. A wait for the computer and a gateway that cannot be reached take the whole screen,
 * as before; else the pages show in their frame.
 */
@Composable
private fun AppFrame(state: UiState, actions: AppActions, keyboardOpen: Boolean) {
    val failure = state.gatewayFailure
    when (frameScreenOf(state.enrollWait != null, failure != null, state.page, state.morePage)) {
        FrameScreen.EnrollWait -> state.enrollWait?.let { EnrollWaitScreen(it, actions.cancelEnrollment) }
        FrameScreen.Unreachable -> failure?.let { UnreachableGateway(state, actions, it) }
        FrameScreen.Pages -> PagesFrame(state, actions, keyboardOpen)
    }
}

/**
 * Whether the keyboard is open or on its way there. The place it goes to changes as soon as it turns, so on its way out it counts as shut from the
 * first frame. A keyboard that floats takes no room at the bottom, and nothing makes way for it.
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun keyboardOpens(): Boolean {
    val density = LocalDensity.current
    return WindowInsets.imeAnimationTarget.getBottom(density) > WindowInsets.withoutKeyboard.getBottom(density)
}

/** What the system keeps free at the edges of the screen without the keyboard: it stays as it is while that comes and goes. */
private val WindowInsets.Companion.withoutKeyboard: WindowInsets
    @Composable get() = systemBars.union(displayCutout)

/** The rail is this wide, with its line. */
private val RAIL_WIDTH = 76.dp

/** The bar keeps this much room under it where the screen itself leaves less (the web's `max(14px, safe area)`). */
private val BAR_BOTTOM = 14.dp

/**
 * The frame of the four pages (work 52664c6d): the bar under the page on a phone, the rail at its left from 600dp, and from
 * 800dp the side column beside the chat and the inbox. A page keeps its own state (the scroll position, a draft) while another
 * one shows, as the chat did under the inbox; only an open screen of More and an open detail of a work close. Back closes that detail for the
 * work page, leaves a screen of More for its list and any other page for the chat; on the chat it is the system's.
 */
@Composable
private fun PagesFrame(state: UiState, actions: AppActions, keyboardOpen: Boolean) {
    val pages = rememberSaveableStateHolder()
    val inboxItem = remember { FocusRequester() }
    var wasInbox by remember { mutableStateOf(state.page == AppPage.Inbox) }
    val back = backFrom(state.page, state.morePage, state.gatewayFailure != null)
    val talking = state.talk.workId != null
    val closesDetail = backClosesDetail(state.page, if (talking) state.talk.detail else state.workDetail != null)
    val closesTalk = backClosesDetail(state.page, talking)
    val goBack: () -> Unit = {
        if (closesDetail) {
            if (talking) actions.talk.showDetail(false) else actions.openWorkDetail(null)
        } else if (closesTalk) {
            actions.talk.close()
        } else if (back != null) {
            if (back.page != state.page) actions.openPage(back.page) else state.morePage?.let { closeMoreScreen(it, actions) }
        }
    }
    // Before the page: what a page adds for itself (the memo, the Mac file sheet) comes later and so goes first.
    BackHandler(enabled = closesDetail || closesTalk || back != null, onBack = goBack)
    BoxWithConstraints(Modifier.fillMaxSize()) {
        val width = maxWidth.value.toInt()
        val rail = railShown(width)
        val bar = barShown(width, keyboardOpen)
        val side = sideLookOf(width, state.page, state.sideFolded)
        Row(Modifier.fillMaxSize()) {
            if (rail) PageRail(state.page, state.confirmationBadge, inboxItem, actions.openPage)
            Column(Modifier.weight(1f).fillMaxHeight()) {
                Box(Modifier.weight(1f).fillMaxWidth()) {
                    pages.SaveableStateProvider(state.page.name) { PageBody(state, actions, rail, detailBeside(width), goBack) }
                }
                if (!rail) {
                    Box(Modifier.makesWay(keyboardOpen).leaving(!bar).focusProperties { noFocusWhen(!bar) }) {
                        PageBar(state.page, state.confirmationBadge, inboxItem, actions.openPage)
                    }
                }
            }
            PageSide(side, state, actions)
        }
        // Focus goes back to the inbox's item when the inbox closes, as it went to its button; without the bar there is none.
        LaunchedEffect(state.page) {
            if (wasInbox && state.page != AppPage.Inbox && (rail || bar)) inboxItem.requestFocus()
            wasInbox = state.page == AppPage.Inbox
        }
    }
}

/**
 * The bar makes way for the keyboard. Its room follows the height of the keyboard itself ([barRoom]), so the composer over it stands still until the
 * keyboard reaches it and then goes with it, one way only: by a clock of its own the room would close first, and the composer would go down before it
 * goes up. The bar in that room glides by the rule of ui/Motion.kt: down below the screen as soon as the keyboard sets out, and up again once the
 * keyboard has left its place, for behind the keyboard nobody would see it. A frame of the way composes nothing.
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun Modifier.makesWay(keyboardOpen: Boolean): Modifier {
    val density = LocalDensity.current
    val keyboard = WindowInsets.ime
    val opened = WindowInsets.imeAnimationTarget
    val system = WindowInsets.withoutKeyboard
    val high = remember { mutableIntStateOf(0) }
    val uncovered by remember(keyboard, system, density) { derivedStateOf { keyboard.getBottom(density) - system.getBottom(density) <= high.intValue } }
    val glide = rememberGlide(open = !keyboardOpen && uncovered)
    // On its way out the keyboard no longer says how tall it was.
    val tall = remember { IntArray(1) }
    return layout { measurable, constraints ->
        val bar = measurable.measure(constraints)
        high.intValue = bar.height
        val free = system.getBottom(this)
        val most = opened.getBottom(this) - free
        if (most > 0) tall[0] = most
        // Only a test says that the keyboard is open without one.
        val room = if (keyboardOpen && most <= 0) 0 else barRoom(bar.height, keyboard.getBottom(this) - free, tall[0])
        layout(bar.width, room) {
            if (room > 0) bar.placeWithLayer(0, 0) { translationY = (1f - glide.shown) * (bar.height + free) }
        }
    }
}

/** A 1dp line down the right edge of an area, inside it: the lines that divide the frame take no width of their own. */
private fun Modifier.lineAtEnd(color: Color): Modifier = drawWithContent {
    drawContent()
    val x = size.width - 0.5.dp.toPx()
    drawLine(color, Offset(x, 0f), Offset(x, size.height), 1.dp.toPx())
}

/** The page that shows. */
@Composable
private fun PageBody(state: UiState, actions: AppActions, rail: Boolean, beside: Boolean, goBack: () -> Unit) {
    when (state.page) {
        AppPage.Chat -> ChatScreen(state, actions, rail)
        AppPage.Inbox -> InboxPanel(state, actions)
        AppPage.Work -> WorkPage(state, actions, beside)
        AppPage.More -> MoreScreen(state, actions, goBack)
    }
}

/**
 * The work page, or over it the conversation of the work whose card was pressed, or its detail where the gateway shows no
 * conversations, which glides open and shut (ui/Motion.kt). Each keeps its place while the other shows, so the page is where it was
 * when they close; those of another work start anew. [beside]: the screen has room for the detail beside the conversation.
 */
@Composable
private fun WorkPage(state: UiState, actions: AppActions, beside: Boolean) {
    val screens = rememberSaveableStateHolder()
    val covered = coveringWork(state) != null
    val glide = rememberGlide(open = covered)
    val shown = lastWhile(covered, state)
    val work = coveringWork(shown)
    Box(Modifier.fillMaxSize()) {
        // The page stays under what covers it until that has arrived, and is back as soon as it leaves.
        if (!glide.arrived()) Box(Modifier.fillMaxSize().leaving(covered)) { screens.SaveableStateProvider("board") { WorkBoard(state, actions) } }
        if (work != null && glide.there()) {
            Box(Modifier.fillMaxSize().floats(glide).background(Zig.bg)) {
                screens.SaveableStateProvider("detail") {
                    key(work, shown.talk.opening) {
                        val detail = shown.workDetail
                        if (shown.talk.workId != null) WorkTalkPage(shown, actions, beside)
                        else if (detail != null) WorkDetailPage(shown, detail, actions) { actions.openWorkDetail(null) }
                    }
                }
            }
        }
    }
}

/** The work whose conversation or detail covers the work page, or null. */
private fun coveringWork(state: UiState): String? = state.talk.workId ?: state.workDetail?.id

/**
 * The work page itself: its name with the counts of the works that have a problem, and under a line, in one scroll, the
 * usage, the gateway in use with the list to switch it and what its computer uses, the work status drawing and its legend. The
 * usage comes with an answer and unfolds then; who has scrolled past its place by that time keeps what is on screen.
 */
@Composable
private fun WorkBoard(state: UiState, actions: AppActions) {
    val scroll = rememberScrollState()
    val usageHeight = remember { IntArray(1) }
    Column(Modifier.fillMaxSize().testTag("work-page")) {
        WorkPageHead(state.workStatus)
        Box(Modifier.fillMaxWidth().height(1.dp).background(Zig.line))
        Column(Modifier.weight(1f).fillMaxWidth().keepsPlace(scroll) { usageHeight[0] }.verticalScroll(scroll)) {
            Box(Modifier.onSizeChanged { usageHeight[0] = it.height }) {
                UsagePanel(state.usage, state.usageSide, state.connection == GatewaySocket.State.OPEN, actions)
            }
            WorkGateways(state, actions)
            GatewayWorkStatus(state, actions)
            WorkStatusLegend(Modifier.padding(start = 18.dp, top = 2.dp, end = 18.dp, bottom = 14.dp))
        }
    }
}

/** The head of the work page. The counts stand at its end, and under the name where a narrow screen leaves them no room beside it. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun WorkPageHead(status: WorkStatus?) {
    val counts = workTroubleCounts(status?.slots.orEmpty())
    FlowRow(
        Modifier.fillMaxWidth().padding(horizontal = 18.dp, vertical = 8.dp),
        horizontalArrangement = Arrangement.SpaceBetween,
        verticalArrangement = Arrangement.spacedBy(4.dp),
    ) {
        Text(
            tr(WorkStatusUiStrings, "ws.pageTitle"), color = Zig.strong, fontSize = 22.sp, lineHeight = 29.sp, letterSpacing = (-0.3).sp, fontWeight = FontWeight.ExtraBold,
            modifier = Modifier.heightIn(min = 40.dp).wrapContentHeight(Alignment.CenterVertically).padding(end = 12.dp).semantics { heading() }.testTag("work-page-title"),
        )
        if (counts.isNotEmpty()) {
            FlowRow(
                Modifier.heightIn(min = 40.dp).wrapContentHeight(Alignment.CenterVertically).testTag("work-counts"),
                horizontalArrangement = Arrangement.spacedBy(8.dp),
                verticalArrangement = Arrangement.spacedBy(6.dp),
            ) {
                for ((problem, count) in counts) {
                    val word = tr(WorkStatusUiStrings, "workstate.${problem.name}")
                    WorkTag(tr(WorkDetailStrings, "workpage.count", "state" to word, "count" to count.toString()), workToneOf(problem), Modifier.testTag("work-count-${problem.name}"))
                }
            }
        }
    }
}

/** The work status of the gateway in use: on the work page, or in the side column, never in both. Another gateway starts it anew. */
@Composable
internal fun GatewayWorkStatus(state: UiState, actions: AppActions) {
    key(state.activeGateway) {
        WorkStatusPanel(
            state.workStatus, onDismiss = actions.dismissWorkSlot, onOpen = if (state.workTalks) actions.talk.open else actions.openWorkDetail,
            userMessageSignal = state.userMessageSignal, userName = state.nickname, talks = state.workTalks,
        )
    }
}

/** How an item of the bar or of the rail is drawn: its least height, its corners, the gap between its icon and its name, and the room to the next item. */
private class ItemShape(val height: Dp, val corner: Dp, val gap: Dp, val apart: Dp)

private val BAR_ITEM = ItemShape(52.dp, 26.dp, 2.dp, apart = 2.dp)
private val RAIL_ITEM = ItemShape(54.dp, 14.dp, 3.dp, apart = 12.dp)

/** The bar under the page on a phone: the four pages in one rounded bar on the field colour. */
@Composable
private fun PageBar(page: AppPage, badge: Int, inboxItem: FocusRequester, open: (AppPage) -> Unit) {
    val shape = RoundedCornerShape(30.dp)
    val below = (BAR_BOTTOM - WindowInsets.withoutKeyboard.asPaddingValues().calculateBottomPadding()).coerceAtLeast(0.dp)
    PageItems(
        Orientation.Horizontal, BAR_ITEM, page, badge, inboxItem, open,
        Modifier.fillMaxWidth().padding(start = 14.dp, top = 2.dp, end = 14.dp, bottom = below)
            .shadow(6.dp, shape, clip = false).background(Zig.input, shape).border(1.dp, Zig.line, shape).padding(4.dp)
            .selectableGroup().testTag("page-bar"),
    )
}

/** The rail at the left of a wide screen: the same four pages, one under the other, and a line at its right edge. */
@Composable
private fun PageRail(page: AppPage, badge: Int, inboxItem: FocusRequester, open: (AppPage) -> Unit) {
    PageItems(
        Orientation.Vertical, RAIL_ITEM, page, badge, inboxItem, open,
        Modifier.width(RAIL_WIDTH).fillMaxHeight().lineAtEnd(Zig.line).padding(horizontal = 8.dp, vertical = 18.dp)
            .selectableGroup().testTag("page-rail").wrapContentWidth().width(60.dp),
    )
}

/**
 * The four pages [along] the bar or the rail. One mark in the main button material stands under the chosen one. It glides to the next one,
 * whatever changed the page; a menu that comes anew or gets another size has it in place. The items share the width of the bar evenly. In
 * the rail each has its own height, and the mark gets the height of the next one on the way.
 */
@Composable
private fun PageItems(
    along: Orientation, shape: ItemShape, page: AppPage, badge: Int, inboxItem: FocusRequester, open: (AppPage) -> Unit, modifier: Modifier,
) {
    val sources = remember { AppPage.entries.map { MutableInteractionSource() } }
    val mark = glidingMark(page.ordinal)
    Layout(
        content = {
            PageMark(page, shape, sources[page.ordinal])
            for (item in AppPage.entries) {
                PageItem(item, item == page, badge, shape, inboxItem, sources[item.ordinal], { markCover(mark(), item.ordinal) }) { open(item) }
            }
        },
        modifier = modifier,
    ) { measurables, constraints ->
        val tabs = measurables.drop(1)
        val apart = shape.apart.roundToPx()
        val down = along == Orientation.Vertical
        // Where each item begins and ends, in px: the mark goes from the edges of the one to those of the next.
        val starts = IntArray(tabs.size)
        val ends = IntArray(tabs.size)
        val items = if (down) {
            tabs.mapIndexed { at, tab ->
                if (at > 0) starts[at] = ends[at - 1] + apart
                tab.measure(constraints.copy(minHeight = 0, maxHeight = (constraints.maxHeight - starts[at]).coerceAtLeast(0))).also { ends[at] = starts[at] + it.height }
            }
        } else {
            val gaps = tabs.size - 1
            val wide = ((constraints.maxWidth - gaps * apart) / tabs.size).coerceAtLeast(0)
            val step = (constraints.maxWidth - wide).toFloat() / gaps
            tabs.mapIndexed { at, tab ->
                starts[at] = markPlace(at.toFloat(), step)
                ends[at] = starts[at] + wide
                tab.measure(constraints.copy(minWidth = wide, maxWidth = wide))
            }
        }
        val high = if (down) constraints.maxHeight else items.maxOf { it.height }
        fun place(start: Int) = if (down) IntOffset(0, start) else IntOffset(start, 0)
        layout(constraints.maxWidth, high) {
            val long = markSize(mark(), starts, ends)
            val glass = measurables.first().measure(if (down) Constraints.fixed(constraints.maxWidth, long) else Constraints.fixed(long, high))
            glass.placeWithLayer(place(markEdge(mark(), starts)))
            for ((at, item) in items.withIndex()) item.place(place(starts[at]))
        }
    }
}

/** The mark of the bar and of the rail. It shows a press on the chosen [page]; a press that chose the page is over, and the mark begins its way without it. */
@Composable
private fun PageMark(page: AppPage, shape: ItemShape, source: InteractionSource) {
    val pressed by key(page) { source.collectIsPressedAsState() }
    Box(Modifier.zigGlass(zigButtonLook(ButtonKind.Main, pressed), shape.corner))
}

private fun pageIcon(page: AppPage): ImageVector = when (page) {
    AppPage.Chat -> ZigIcons.MessagesSquare
    AppPage.Inbox -> ZigIcons.Inbox
    AppPage.Work -> ZigIcons.Activity
    AppPage.More -> ZigIcons.Menu
}

/** The inbox and the work status keep the tags their buttons had in the chat's head. */
private fun pageTag(page: AppPage): String = when (page) {
    AppPage.Chat -> "page-chat"
    AppPage.Inbox -> "inbox-open"
    AppPage.Work -> "status-toggle"
    AppPage.More -> "page-more"
}

/**
 * One page in the bar or in the rail: its icon over its name, over the mark while it is the chosen one. It is a tab for
 * TalkBack. The inbox says its count, as its button did, and shows it as a badge; the work status keeps the name of its
 * button, and its icon the tag of the Zig face it replaces. [covered] is how much of it the mark covers, which its colours
 * follow.
 */
@Composable
private fun PageItem(
    page: AppPage, chosen: Boolean, badge: Int, shape: ItemShape, inboxItem: FocusRequester,
    source: MutableInteractionSource, covered: () -> Float, onClick: () -> Unit,
) {
    val pressed by source.collectIsPressedAsState()
    val focused by source.collectIsFocusedAsState()
    val look = zigButtonLook(ButtonKind.Main, pressed)
    val hover = Zig.hover
    // The mark may pass under a finger: the ground of the press gives way to it.
    val ground = if (!pressed || chosen) Modifier else Modifier.drawBehind { drawRoundRect(hover, cornerRadius = CornerRadius(shape.corner.toPx()), alpha = 1f - covered()) }
    val name = when (page) {
        AppPage.Chat -> sx("screens.page.chat")
        AppPage.Inbox -> sx("screens.inbox")
        AppPage.Work -> sx("screens.page.work")
        AppPage.More -> sx("screens.page.more")
    }
    val description = when (page) {
        AppPage.Inbox -> if (badge > 0) sx("screens.inbox.withCount", "count" to badge.toString()) else null
        AppPage.Work -> sx("screens.toStatus")
        AppPage.Chat, AppPage.More -> null
    }
    val count = if (page == AppPage.Inbox) badgeText(badge) else null
    val icon = Zig.icon
    val word = Zig.muted
    DisableSelection {
        Box(
            Modifier
                .then(if (page == AppPage.Inbox) Modifier.focusRequester(inboxItem) else Modifier)
                .heightIn(min = shape.height)
                .then(if (focused) Modifier.focusRing(Zig.focus, shape.corner) else Modifier)
                .then(ground)
                .selectable(selected = chosen, interactionSource = source, indication = null, role = Role.Tab, onClick = onClick)
                .then(if (description != null) Modifier.semantics { contentDescription = description } else Modifier)
                .testTag(pageTag(page)),
            contentAlignment = Alignment.Center,
        ) {
            Column(horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(shape.gap)) {
                Icon(
                    rememberVectorPainter(pageIcon(page)), tint = { lerp(icon, look.ink, covered()) }, contentDescription = null,
                    modifier = Modifier.size(20.dp).then(if (page == AppPage.Work) Modifier.testTag("head-avatar") else Modifier),
                )
                BasicText(
                    name, style = LocalTextStyle.current.merge(fontSize = 12.sp, lineHeight = 17.sp, fontWeight = if (chosen) FontWeight.Bold else FontWeight.SemiBold),
                    maxLines = 1, overflow = TextOverflow.Ellipsis, color = { lerp(word, look.ink, covered()) },
                )
            }
            if (count != null) CountBadge(count, Modifier.align(Alignment.TopCenter).offset(x = 14.dp, y = 2.dp))
        }
    }
}

/** The count of the inbox over the corner of its icon: [text] from [badgeText], on the danger fill. */
@Composable
private fun CountBadge(text: String, modifier: Modifier) {
    Box(
        modifier.heightIn(min = 20.dp).widthIn(min = 20.dp).clip(CircleShape).background(Zig.danger).padding(horizontal = 6.dp),
        contentAlignment = Alignment.Center,
    ) {
        Text(text, color = Zig.onFill, fontSize = 12.sp, fontWeight = FontWeight.Bold, modifier = Modifier.testTag("inbox-badge"))
    }
}
