package dev.zigmini.app.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.focusable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.LocalTextStyle
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.input.key.Key
import androidx.compose.ui.input.key.KeyEventType
import androidx.compose.ui.input.key.key
import androidx.compose.ui.input.key.onPreviewKeyEvent
import androidx.compose.ui.input.key.type
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.rememberTextMeasurer
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.zigmini.app.AppPage
import dev.zigmini.app.InboxNotice
import dev.zigmini.app.UiState
import dev.zigmini.app.inboxFocusDone
import dev.zigmini.app.inboxFocusIndex
import dev.zigmini.app.inboxNoticeOf
import dev.zigmini.core.ContextMessage
import dev.zigmini.core.DecisionInfo
import dev.zigmini.core.GatewaySocket
import dev.zigmini.core.I18n
import dev.zigmini.core.InboxState
import dev.zigmini.core.MAIN_CONV
import dev.zigmini.core.UiLanguage
import dev.zigmini.core.sourceContext
import dev.zigmini.core.strings.InboxPageStrings
import java.time.Instant

private const val DETAIL_LINES = 6

/** The page keeps this much room at its sides, as the More page does (the web's 18px on a phone). */
private val PAGE_EDGE = 18.dp

/*
 * The two rules of an item's look are written without inline helpers or default arguments on purpose: InboxLookMutationTest
 * mutates their bytecode, and such helpers compile to constants no input can observe.
 */

/** What the state chip of an inbox item says. */
internal enum class InboxChip { Sending, Delivering, NeedsCheck }

/** An answer on its way out says so first; one the gateway took is being delivered; anything else still needs the user. */
internal fun inboxChipOf(busy: Boolean, status: String): InboxChip {
    if (busy) return InboxChip.Sending
    if (status == "submitted") return InboxChip.Delivering
    return InboxChip.NeedsCheck
}

/** What the deadline row of an inbox item shows. */
internal enum class DeadlineLine { Time, Passed, None, Hidden }

/**
 * A deadline shows as its time, and says that it passed once the request expired. A live request without one says that
 * there is none; any other request without one has no such row.
 */
internal fun deadlineLineOf(hasDeadline: Boolean, binding: String): DeadlineLine {
    if (hasDeadline) {
        if (binding == "expired") return DeadlineLine.Passed
        return DeadlineLine.Time
    }
    if (binding == "live") return DeadlineLine.None
    return DeadlineLine.Hidden
}

/**
 * The inbox page: every unresolved decision in one list, newest first, under the title of the page. It is one of the four
 * pages (work 52664c6d), so it has no back arrow of its own: the bar, the rail and Back lead away (ui/Frame.kt), and so
 * does Escape. Leaving it changes nothing on the gateway; the list scrolls on its own and stays usable above the keyboard.
 */
@Composable
internal fun InboxPanel(state: UiState, actions: AppActions) {
    val inbox = state.inbox
    val online = state.connection == GatewaySocket.State.OPEN
    val title = remember { FocusRequester() }
    Column(
        Modifier.fillMaxSize().testTag("inbox").onPreviewKeyEvent {
            if (it.key != Key.Escape) return@onPreviewKeyEvent false
            if (it.type == KeyEventType.KeyUp) actions.openPage(AppPage.Chat)
            true
        },
    ) {
        Column(Modifier.fillMaxWidth().heightIn(min = 56.dp).padding(horizontal = PAGE_EDGE, vertical = 6.dp), verticalArrangement = Arrangement.Center) {
            // The title takes the focus when the page opens, as the back arrow did: Escape reaches the page, and TalkBack starts at its heading.
            Text(
                sx("screens.inbox"), color = Zig.strong, fontSize = 22.sp, lineHeight = 29.sp, letterSpacing = (-0.3).sp, fontWeight = FontWeight.ExtraBold,
                modifier = Modifier.focusRequester(title).focusable().semantics { heading() }.testTag("inbox-title"),
            )
            inbox.counters?.let {
                Text(
                    sx("screens.inbox.counters", "badge" to state.confirmationBadge.toString(), "submitted" to it.submitted.toString()),
                    color = Zig.muted, fontSize = 12.sp, lineHeight = 17.sp,
                )
            }
        }
        Box(Modifier.fillMaxWidth().height(1.dp).background(Zig.line))
        InboxStatus(state, online, actions)
        SecurityStatus(state, online, actions)
        val list = rememberLazyListState()
        val held = state.security.sorted
        val decisions = inbox.sorted.filterNot { it.securityCheck }
        val focus = state.inboxFocus
        val loading = state.inboxLoading || state.security.loading
        val failed = state.inboxError != null || state.security.error != null
        LaunchedEffect(focus, held, decisions, inbox.loaded, online, loading, failed) {
            if (focus == null) return@LaunchedEffect
            val index = inboxFocusIndex(focus, held.map { it.id }, decisions.map { it.id to it.originalActionId })
            if (index >= 0) list.scrollToItem(index)
            // A question already answered elsewhere is not in the current list: the inbox just stays at its top (bug 166).
            if (inboxFocusDone(index >= 0, online, inbox.loaded, loading, failed)) actions.inboxFocusHandled()
        }
        // The newest question stands first. By itself the list holds on to the card it shows, so one that came in above it stayed out of sight,
        // also after another page. A list at its top stays at its top; who reads further down keeps the place.
        val newest = held.firstOrNull()?.id ?: decisions.firstOrNull()?.id
        DisposableEffect(newest) {
            if (list.firstVisibleItemIndex == 0 && list.firstVisibleItemScrollOffset == 0) list.requestScrollToItem(0)
            onDispose { }
        }
        LazyColumn(
            Modifier.weight(1f).fillMaxWidth().testTag("inbox-list"),
            state = list,
            contentPadding = PaddingValues(start = PAGE_EDGE, top = 18.dp, end = PAGE_EDGE, bottom = 28.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            items(held, key = { "security:${it.id}" }) {
                SecurityHoldCard(it, state.security.rememberSupported, online, actions, Modifier)
            }
            if (decisions.isEmpty() && held.isEmpty() && inbox.loaded) item(key = "empty") { InboxEmpty() }
            items(decisions, key = { it.id }) { DecisionItem(it, inbox, online, actions) }
            if (inbox.nextCursor != null) {
                item(key = "more") {
                    PillButton(
                        if (state.inboxLoading) sx("screens.loadingList") else sx("screens.inbox.more"),
                        ButtonKind.Plain,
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
    LaunchedEffect(Unit) { title.requestFocus() }
}

/** What the list is doing, as one quiet line under the head: connecting, offline, loading, or the failure with its retry. */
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
        Modifier.fillMaxWidth().padding(start = PAGE_EDGE, end = PAGE_EDGE, top = 10.dp).testTag(tag),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        Text(
            text,
            color = if (tag == "inbox-loading" || tag == "inbox-connecting") Zig.muted else Zig.dangerInk,
            fontSize = 12.sp,
            lineHeight = 17.sp,
            modifier = Modifier.weight(1f).semantics { liveRegion = LiveRegionMode.Polite },
        )
        if (tag == "inbox-error") PillButton(sx("screens.retry"), ButtonKind.Plain, modifier = Modifier.testTag("inbox-retry")) { actions.reloadDecisions() }
    }
}

/** The security checks are read apart from the decisions, so their loading and their failure have a quiet line of their own. */
@Composable
private fun SecurityStatus(state: UiState, online: Boolean, actions: AppActions) {
    if (state.security.loading) {
        Text(sx("screens.inbox.securityLoading"), color = Zig.muted, fontSize = 12.sp, lineHeight = 17.sp, modifier = Modifier.padding(start = PAGE_EDGE, end = PAGE_EDGE, top = 10.dp))
    }
    state.security.error?.let {
        Row(
            Modifier.fillMaxWidth().padding(start = PAGE_EDGE, end = PAGE_EDGE, top = 10.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            Text(it, color = Zig.dangerInk, fontSize = 12.sp, lineHeight = 17.sp, modifier = Modifier.weight(1f))
            PillButton(sx("screens.checkState"), ButtonKind.Plain, enabled = online, modifier = Modifier.testTag("security-inbox-retry")) { actions.reloadSecurity() }
        }
    }
}

@Composable
private fun InboxEmpty() {
    Column(Modifier.fillMaxWidth().padding(vertical = 24.dp).testTag("inbox-empty"), verticalArrangement = Arrangement.spacedBy(4.dp)) {
        Text(sx("screens.inbox.empty"), color = Zig.muted, fontSize = 13.sp, lineHeight = 19.sp)
        Text(sx("screens.inbox.emptyHint"), color = Zig.muted, fontSize = 12.sp, lineHeight = 17.sp)
    }
}

/**
 * One decision as a card: who asks and the state chip in its head, the question, what belongs to it, the form or the
 * choices as they were, the quiet list of its facts, and its requests. Deleting stands under them.
 */
@Composable
private fun DecisionItem(decision: DecisionInfo, inbox: InboxState, online: Boolean, actions: AppActions) {
    val answering = rememberAnswering(decision, inbox, online)
    val req = answering.req
    val lang = LocalUiLanguage.current
    Column(Modifier.decisionCard().testTag("decision-${decision.id}"), verticalArrangement = Arrangement.spacedBy(9.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Text(
                workLabel(decision, lang), color = Zig.muted, fontSize = 12.sp, lineHeight = 17.sp, fontWeight = FontWeight.Bold,
                maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f),
            )
            StateChip(inboxChipOf(answering.busy, decision.status))
        }
        Text(
            req.title.ifBlank { if (decision.permission) sx("screens.permissionRequest") else sx("screens.question") },
            color = Zig.strong, fontSize = 15.sp, lineHeight = 22.sp, fontWeight = FontWeight.Bold,
        )
        if (req.detail.isNotBlank()) {
            DetailText(req.detail, markdown = !req.permission)
        }
        SourceContext(decision.sourceContext())
        DecisionBody(answering, actions, inChat = false) {
            DecisionMeta(metaRows(decision, lang))
            MyAnswer(decision)
        }
        DismissControl(decision, answering.busy, online, actions)
    }
}

/** The state of an item at the right of its head: a word on the wash of its meaning, so it is never told by colour alone. */
@Composable
private fun StateChip(chip: InboxChip) {
    val (label, fill, ink) = when (chip) {
        InboxChip.Sending -> Triple(sx("screens.tag.sending"), Zig.accentWash, Zig.accentInk)
        InboxChip.Delivering -> Triple(sx("screens.tag.delivering"), Zig.accentWash, Zig.accentInk)
        InboxChip.NeedsCheck -> Triple(sx("screens.tag.needsCheck"), Zig.warnWash, Zig.warnInk)
    }
    Text(
        label,
        color = ink,
        fontSize = 12.sp,
        lineHeight = 17.sp,
        fontWeight = FontWeight.Bold,
        modifier = Modifier.clip(RoundedCornerShape(8.dp)).background(fill).padding(horizontal = 9.dp, vertical = 3.dp)
            .semantics { liveRegion = LiveRegionMode.Polite }.testTag("decision-status"),
    )
}

/**
 * 삭제 asks once, inline. An answered or ended item only leaves the inbox; a question that still waits is cancelled to
 * its asker, so that confirmation says what may follow and has the danger line around it.
 */
@Composable
private fun DismissControl(decision: DecisionInfo, busy: Boolean, online: Boolean, actions: AppActions) {
    if (!decision.canDismiss) return
    var confirming by remember(decision.id) { mutableStateOf(false) }
    Swapping(confirming, opens = confirming) { asked ->
        DismissControl(decision, busy, online, asked, actions) { confirming = it }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun DismissControl(decision: DecisionInfo, busy: Boolean, online: Boolean, confirming: Boolean, actions: AppActions, confirm: (Boolean) -> Unit) {
    if (!confirming) {
        val dismissLabel = sx("screens.dismiss.label")
        PillButton(
            sx("screens.delete"),
            ButtonKind.Plain,
            enabled = online && !busy,
            modifier = Modifier.semantics { contentDescription = dismissLabel }.testTag("decision-dismiss"),
        ) { confirm(true) }
        return
    }
    val cancels = decision.dismissCancels
    Column(Modifier.confirmBox(danger = cancels).testTag("decision-dismiss-confirm"), verticalArrangement = Arrangement.spacedBy(10.dp)) {
        Text(
            if (cancels) sx("screens.dismiss.cancels") else sx("screens.dismiss.plain"),
            color = Zig.text,
            fontSize = 12.sp,
            lineHeight = 18.sp,
            style = DecisionParagraphStyle,
        )
        FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            PillButton(
                if (busy) sx("screens.dismiss.deleting") else if (cancels) sx("screens.dismiss.cancelAndDelete") else sx("screens.delete"),
                ButtonKind.Stop,
                enabled = online && !busy,
                modifier = Modifier.testTag("decision-dismiss-yes"),
            ) { actions.dismissDecision(decision.id) }
            PillButton(sx("screens.dismiss.keep"), ButtonKind.Plain, enabled = !busy, modifier = Modifier.testTag("decision-dismiss-no")) { confirm(false) }
        }
    }
}

/** One row of the quiet list of an item: the name of a fact and its value. [extra] stands after the value as a text of its own; [alert] says the value in the danger ink. */
private class MetaRow(val label: String, val value: String, val extra: String? = null, val alert: Boolean = false)

/** The facts of a decision that only inform: what it is, when it was made and is due, how its request stands and why it waits. */
private fun metaRows(d: DecisionInfo, lang: UiLanguage): List<MetaRow> {
    fun name(key: String) = I18n.t(InboxPageStrings, key, lang)
    val created = runCatching { DATE_TIME.format(Instant.parse(d.createdAt)) }.getOrNull()
    val due = d.deadlineAt?.let { DATE_TIME.format(Instant.ofEpochMilli(it)) }.orEmpty()
    val deadline = when (deadlineLineOf(d.deadlineAt != null, d.bindingState)) {
        DeadlineLine.Time -> due
        DeadlineLine.Passed -> due + sl(lang, "screens.times.passed")
        DeadlineLine.None -> name("inboxpage.meta.none")
        DeadlineLine.Hidden -> null
    }
    return listOfNotNull(
        MetaRow(name("inboxpage.meta.kind"), kindLabel(d, lang)),
        created?.let { MetaRow(name("inboxpage.meta.created"), it) },
        deadline?.let { MetaRow(name("inboxpage.meta.deadline"), it) },
        MetaRow(name("inboxpage.meta.state"), bindingLabel(d, lang), if (d.required) sl(lang, "screens.tag.required") else null, alert = d.bindingState == "expired"),
        MetaRow(name("inboxpage.meta.reason"), waitReason(d, lang)),
    )
}

/**
 * The quiet facts of an item as a list of two columns: the names in a column as wide as the longest of them, the values
 * beside it. TalkBack reads a row as one.
 */
@Composable
private fun DecisionMeta(rows: List<MetaRow>) {
    val nameStyle = LocalTextStyle.current.merge(TextStyle(color = Zig.muted, fontSize = 12.sp, lineHeight = 17.sp, fontWeight = FontWeight.SemiBold))
    val measurer = rememberTextMeasurer()
    val density = LocalDensity.current
    val labels = rows.map { it.label }
    val nameWidth = remember(labels, nameStyle, density) {
        with(density) { (labels.maxOfOrNull { measurer.measure(it, nameStyle).size.width } ?: 0).toDp() }
    }
    Column(Modifier.fillMaxWidth().testTag("decision-meta"), verticalArrangement = Arrangement.spacedBy(2.dp)) {
        for (row in rows) {
            Row(Modifier.fillMaxWidth().semantics(mergeDescendants = true) {}, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                Text(row.label, style = nameStyle, modifier = Modifier.width(nameWidth))
                Row(Modifier.weight(1f), horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                    Text(
                        row.value, color = if (row.alert) Zig.dangerInk else Zig.muted, fontSize = 12.sp, lineHeight = 17.sp, style = DecisionParagraphStyle,
                        modifier = Modifier.weight(1f, fill = false),
                    )
                    row.extra?.let { Text("· $it", color = Zig.muted, fontSize = 12.sp, lineHeight = 17.sp) }
                }
            }
        }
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

/** The conversation that led to a question: closed until its link opens it, then one block for each message. */
@Composable
internal fun SourceContext(messages: List<ContextMessage>) {
    if (messages.isEmpty()) return
    var expanded by rememberSaveable(messages.map { it.seq }) { mutableStateOf(false) }
    Column(Modifier.fillMaxWidth()) {
        CardLink(
            sx("screens.context.toggle", "count" to messages.size.toString(), "action" to if (expanded) sx("screens.collapse") else sx("screens.context.show")),
            Modifier.testTag("decision-context-toggle"),
        ) { expanded = !expanded }
        Unfolding(expanded, gap = 9.dp) {
            Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(9.dp)) {
                for (m in messages) {
                    Column(Modifier.cardBlock().testTag("decision-context-${m.seq}"), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                        Text(if (m.fromUser) sx("screens.me") else "main", color = Zig.muted, fontSize = 12.sp, lineHeight = 17.sp)
                        Text(m.text, color = Zig.text, fontSize = 13.sp, lineHeight = 19.sp)
                    }
                }
            }
        }
    }
}

/** Long details (a command, a diff) fold to a few lines; 전체 보기 unfolds them in place. */
@Composable
private fun DetailText(detail: String, markdown: Boolean = false) {
    var expanded by rememberSaveable(detail) { mutableStateOf(false) }
    var clipped by remember(detail) { mutableStateOf(false) }
    // It unfolds from the height of its first lines, and keeps all of them until it has folded back to those.
    val glide = rememberGlide(expanded)
    val lines = if (glide.there()) Int.MAX_VALUE else DETAIL_LINES
    val short = remember(detail) { IntArray(1) }
    val fold = Modifier.unfolds(glide) { if (lines == DETAIL_LINES || short[0] == 0) Int.MAX_VALUE else short[0] }.onSizeChanged { if (lines == DETAIL_LINES) short[0] = it.height }
    if (markdown) {
        Box(fold.cardBlock()) {
            QuestionMarkdown(detail, maxLines = lines,
                onTextLayout = { if (lines == DETAIL_LINES) clipped = it.hasVisualOverflow })
        }
    } else Text(
        detail,
        color = Zig.text,
        fontFamily = FontFamily.Monospace,
        fontSize = 13.sp,
        lineHeight = 19.sp,
        maxLines = lines,
        overflow = TextOverflow.Ellipsis,
        onTextLayout = { if (lines == DETAIL_LINES) clipped = it.hasVisualOverflow },
        modifier = fold.cardBlock(),
    )
    if (clipped || expanded) {
        CardLink(if (expanded) sx("screens.collapse") else sx("screens.detail.showAll"), Modifier.testTag("decision-detail-toggle")) { expanded = !expanded }
    }
}
