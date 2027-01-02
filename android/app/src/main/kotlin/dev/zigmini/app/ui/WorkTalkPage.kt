package dev.zigmini.app.ui

import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListState
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Icon
import androidx.compose.material3.LocalTextStyle
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.input.nestedscroll.nestedScroll
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextRange
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.TextFieldValue
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextIndent
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.zigmini.app.Attachment
import dev.zigmini.app.MAX_ATTACHMENTS
import dev.zigmini.app.UiState
import dev.zigmini.core.ChatItem
import dev.zigmini.core.DecisionInfo
import dev.zigmini.core.GatewaySocket
import dev.zigmini.core.WorkChatLive
import dev.zigmini.core.WorkChatRow
import dev.zigmini.core.WorkChatState
import dev.zigmini.core.WorkItemState
import dev.zigmini.core.WorkMessage
import dev.zigmini.core.WorkNoteKind
import dev.zigmini.core.WorkSendFailure
import dev.zigmini.core.WorkStopKind
import dev.zigmini.core.WorkToolStatus
import dev.zigmini.core.asActionRequest
import dev.zigmini.core.strings.WorkChatStrings
import dev.zigmini.core.strings.WorkStatusUiStrings
import dev.zigmini.core.tidyOutput
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import kotlinx.coroutines.launch

/*
 * A work's own conversation over the work page (improvement 883), the web page's web/workchat.js in the parts of the app's chat: its
 * rows, what the work does and writes, the questions that wait for an answer, the field to write to it and the stop of its answer. The
 * detail of the same work covers it, or stands beside it on a wide screen, and has what ends the work (ui/WorkDetail.kt).
 */

/** What the conversation asks of the model (WorkTalks.kt). */
class TalkActions(
    /** Shows the conversation of a work: a press on its card. */
    val open: (String) -> Unit = {},
    val close: () -> Unit = {},
    /** Puts the detail of the work over its conversation, or takes it away. */
    val showDetail: (Boolean) -> Unit = {},
    val write: (String) -> Unit = {},
    val pickPhotos: () -> Unit = {},
    val removePhoto: (String) -> Unit = {},
    /** Sends what was written; true for an ended work gives it more to do. False: there was nothing to send. */
    val send: (Boolean) -> Boolean = { false },
    val retry: (String) -> Unit = {},
    val discard: (String) -> Unit = {},
    val stop: (WorkStopKind) -> Unit = {},
    val older: () -> Unit = {},
)

/** The detail beside a conversation is as wide as the side column of the chat. */
private val DETAIL_WIDTH = 364.dp

private val LINE_SHAPE = RoundedCornerShape(12.dp)

/** The conversation of the open work, and the detail of that work [beside] it or over it. */
@Composable
internal fun WorkTalkPage(state: UiState, actions: AppActions, beside: Boolean) {
    val detail = state.workDetail
    // A phone that opens has the detail beside the conversation from now on, so nothing covers it when the phone closes again.
    LaunchedEffect(beside, state.talk.detail) { if (beside && state.talk.detail) actions.talk.showDetail(false) }
    Row(Modifier.fillMaxSize().testTag("work-talk")) {
        Box(Modifier.weight(1f).fillMaxHeight()) {
            Conversation(state, actions, beside)
            val over = !beside && state.talk.detail
            val glide = rememberGlide(over)
            if (glide.there() && detail != null) {
                Box(Modifier.fillMaxSize().floats(glide).background(Zig.bg)) { CopyOnSelect(pane = true) { WorkDetailPage(state, detail, actions) { actions.talk.showDetail(false) } } }
            }
        }
        if (beside && detail != null) {
            Box(Modifier.width(1.dp).fillMaxHeight().background(Zig.line))
            Box(Modifier.width(DETAIL_WIDTH).fillMaxHeight()) { CopyOnSelect(pane = true) { WorkDetailPage(state, detail, actions, back = null) } }
        }
    }
}

@Composable
private fun Conversation(state: UiState, actions: AppActions, beside: Boolean) {
    val list = rememberLazyListState()
    val follow = rememberListFollow(list)
    Column(Modifier.fillMaxSize()) {
        TalkHead(state, actions, beside)
        MoreLine()
        TalkList(state, actions, list, follow, Modifier.weight(1f))
        state.notice?.let { NoticeBar(it, state, actions.dismissNotice, Modifier.padding(horizontal = 16.dp, vertical = 4.dp)) }
        TalkFoot(state, actions, beside, follow)
    }
}

/** The way back to the work page, the name and the state of the work, and at the end the way to its detail where that is not beside it. */
@Composable
private fun TalkHead(state: UiState, actions: AppActions, beside: Boolean) {
    val lang = LocalUiLanguage.current
    val work = state.talk.chat.work
    // The board has the work as soon as its card was pressed; without a connection only the conversation still knows it.
    val item = state.workStatus?.slots?.firstOrNull { it?.id == state.talk.workId }
    val backLabel = sx("screens.back")
    val detailLabel = tr(WorkChatStrings, "workchat.details")
    Row(
        Modifier.fillMaxWidth().heightIn(min = 56.dp).padding(horizontal = 8.dp, vertical = 4.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(2.dp),
    ) {
        HeadButton(ZigIcons.ChevronLeft, backLabel, "work-talk-back", Zig.strong, actions.talk.close)
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Text(
                item?.title ?: work?.title.orEmpty(), color = Zig.strong, fontSize = 17.sp, lineHeight = 22.sp, letterSpacing = (-0.3).sp, fontWeight = FontWeight.ExtraBold,
                maxLines = 2, overflow = TextOverflow.Ellipsis, modifier = Modifier.semantics { heading() }.testTag("work-talk-title"),
            )
            val label = item?.let { stateLabel(it, lang) } ?: work?.let { tr(WorkStatusUiStrings, "workstate.${it.state.name}") }
            if (label != null) TalkState(label, item?.state ?: work?.state, item?.let { reasonLine(it, lang) } ?: work?.stateNote)
        }
        if (!beside) HeadButton(ZigIcons.Info, detailLabel, "work-talk-details", Zig.icon) { actions.talk.showDetail(true) }
    }
}

@Composable
private fun HeadButton(icon: ImageVector, label: String, tag: String, tint: Color, onClick: () -> Unit) {
    Box(
        Modifier.size(44.dp).pressable(ButtonCorner.Tool, onClick = onClick).semantics { contentDescription = label }.testTag(tag),
        contentAlignment = Alignment.Center,
    ) { Icon(icon, contentDescription = null, tint = tint, modifier = Modifier.size(20.dp)) }
}

@Composable
private fun TalkState(label: String, state: WorkItemState?, note: String?) {
    val dot = when (state) {
        WorkItemState.Running -> Zig.ok
        WorkItemState.Waiting -> Zig.accent
        WorkItemState.WaitingInput, WorkItemState.Unresponsive -> Zig.warn
        WorkItemState.Failed, WorkItemState.Broken -> Zig.danger
        else -> Zig.icon
    }
    Row(
        Modifier.semantics(mergeDescendants = true) { liveRegion = LiveRegionMode.Polite }.testTag("work-talk-state"),
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(7.dp),
    ) {
        Box(Modifier.size(8.dp).background(dot, CircleShape))
        Text(label, color = Zig.text, fontSize = 12.sp, lineHeight = 17.sp, fontWeight = FontWeight.SemiBold, maxLines = 1)
        if (note != null) Text(note, color = Zig.muted, fontSize = 12.sp, lineHeight = 17.sp, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
    }
}

/** The tool with which a work asks the user. */
private const val QUESTION_TOOL = "ask_user_question"

/** One row of the conversation as it is drawn. An answer that is being written has the [key] of the answer it becomes, so it stays in its place. */
internal sealed interface TalkItem {
    val key: String
    val at: String

    data class Row(val row: WorkChatRow) : TalkItem {
        override val key: String get() = if (row is WorkChatRow.Answer) row.itemId else row.id
        override val at: String get() = row.at
    }

    data class Asked(val decision: DecisionInfo) : TalkItem {
        override val key: String get() = "question:${decision.id}"
        override val at: String get() = decision.createdAt
    }

    data class Writing(val live: WorkChatLive) : TalkItem {
        override val key: String get() = live.itemId
        override val at: String get() = live.at
    }

    data class Waiting(val message: WorkMessage<Attachment>) : TalkItem {
        override val key: String get() = message.id
        override val at: String get() = message.at
    }

    /** Whether the work itself wrote it or did it. */
    val byWork: Boolean get() = this is Asked || this is Writing || (this is Row && (row is WorkChatRow.Answer || row is WorkChatRow.Tool))
}

/** The rows of the gateway with each of [questions] where it was asked, then the answer that is being written, then the texts on their way. */
internal fun talkItems(chat: WorkChatState<Attachment>, questions: List<DecisionInfo>): List<TalkItem> {
    val items = ArrayList<TalkItem>()
    for (row in chat.rows) {
        // The card of a question says all that its step says.
        val asks = row is WorkChatRow.Tool && row.status == WorkToolStatus.InProgress && row.name.endsWith(QUESTION_TOOL)
        if (!asks || questions.isEmpty()) items.add(TalkItem.Row(row))
    }
    for (question in questions) {
        val at = runCatching { Instant.parse(question.createdAt) }.getOrDefault(Instant.MAX)
        items.add(items.indexOfLast { Instant.parse(it.at) <= at } + 1, TalkItem.Asked(question))
    }
    chat.live?.let { items.add(TalkItem.Writing(it)) }
    chat.waiting.mapTo(items) { TalkItem.Waiting(it) }
    return items
}

/** Whether [item] goes on in the reply of the row [before] it. A reply ends with the answer that ended the work's turn, and what main said is no part of it. */
internal fun joinsReply(before: TalkItem?, item: TalkItem): Boolean {
    if (before == null || !before.byWork || !item.byWork) return false
    val answer = (before as? TalkItem.Row)?.row as? WorkChatRow.Answer ?: return true
    return !answer.ends
}

@Composable
private fun TalkList(state: UiState, actions: AppActions, list: LazyListState, follow: ListFollow, modifier: Modifier) {
    val chat = state.talk.chat
    val lang = LocalUiLanguage.current
    val scope = rememberCoroutineScope()
    val questions = remember(state.inbox, chat.workId) {
        state.inbox.sorted.filter { it.workId == chat.workId && it.unresolved && !it.securityCheck }.sortedBy { it.createdAt }
    }
    val items = remember(chat.rows, chat.live, chat.messages, questions) { talkItems(chat, questions) }
    val zone = remember { ZoneId.systemDefault() }
    val days = remember(zone) { HashMap<String, Int>() }
    val times = remember { HashMap<String, String>() }
    val places = remember(items, zone) {
        rowPlaces(
            items.map { dayOf(it.at, days, zone) }, items.mapIndexed { at, item -> joinsReply(items.getOrNull(at - 1), item) }, items.map { it is TalkItem.Asked },
            items.map { it is TalkItem.Row && it.row is WorkChatRow.Tool }, items.map { item -> times.getOrPut(item.at) { clock(item.at) } },
        )
    }
    val end = items.lastOrNull()?.key to (chat.live?.text?.length ?: 0)
    // Saved with the list: Android builds the page anew for a phone that folds or unfolds, and that is no new opening.
    var seen by rememberSaveable { mutableStateOf<Pair<String?, Int>?>(null) }
    var unread by rememberSaveable { mutableStateOf(false) }
    LaunchedEffect(items.size, end) {
        if (items.isEmpty()) return@LaunchedEffect
        if (seen == null || follow.on) list.toBottom(items.size) else if (seen != end) unread = true
        seen = end
    }
    LaunchedEffect(follow.on) { if (follow.on) unread = false }
    val nearTop by remember(list) { derivedStateOf { list.firstVisibleItemIndex <= 2 } }
    // A request that failed is not asked again by itself: the next scroll towards the start asks.
    LaunchedEffect(nearTop, chat.before, seen != null) { if (nearTop && chat.before != null && seen != null) actions.talk.older() }
    Box(modifier.fillMaxWidth()) {
        val today = LocalDate.now(zone).toEpochDay().toInt()
        LazyColumn(
            Modifier.fillMaxSize().keepsPlace(list, items.size) { follow.on }.nestedScroll(follow.hand).testTag("work-talk-rows"),
            state = list, contentPadding = PaddingValues(bottom = 16.dp),
        ) {
            itemsIndexed(items, key = { _, item -> item.key }) { index, item ->
                val place = places.getOrNull(index)
                Column {
                    place?.day?.let { day -> DayLine(remember(day, today, lang) { dayLabel(day, today, lang) }) }
                    val next = (items.getOrNull(index + 1) as? TalkItem.Row)?.row
                    TalkRow(item, place?.head, place?.follows == true, place?.apart == true, onTheWay = next is WorkChatRow.Tool, state, actions)
                }
            }
        }
        val quiet = if (chat.work == null) "workchat.loading" else if (items.isEmpty()) "workchat.empty" else null
        if (quiet != null && items.isEmpty()) {
            Text(
                tr(WorkChatStrings, quiet), color = Zig.muted, fontSize = 13.sp, lineHeight = 19.sp, textAlign = TextAlign.Center,
                modifier = Modifier.align(Alignment.TopCenter).padding(24.dp).semantics { liveRegion = LiveRegionMode.Polite }.testTag("work-talk-quiet"),
            )
        }
        Floating(unread, Modifier.align(Alignment.BottomCenter).padding(bottom = 8.dp)) {
            GlassButton(
                ButtonKind.Plain, {
                    follow.on = true
                    scope.launch { list.toBottom(items.size) }
                },
                Modifier.background(Zig.input, RoundedCornerShape(ButtonCorner.Text)).testTag("work-talk-new"), height = 44.dp,
            ) { Text(tr(WorkChatStrings, "workchat.new"), fontSize = 13.sp, lineHeight = 18.sp, fontWeight = FontWeight.Bold) }
        }
    }
}

/**
 * One row in the parts of the app's chat, behind a question [apart] from it as there. [time] is what its head shows, null for none. [onTheWay]: a step
 * follows, so what the work said here is no answer but a word on its way.
 */
@Composable
private fun TalkRow(item: TalkItem, time: String?, follows: Boolean, apart: Boolean, onTheWay: Boolean, state: UiState, actions: AppActions) {
    val main = LocalProfile.current
    // The work has a name of its own and always the product's picture, whatever picture main has.
    val work = ProfileLook(tr(WorkChatStrings, "workchat.speaker", "id" to state.talk.workId.orEmpty().take(8)), null, main.userName)
    when (item) {
        is TalkItem.Row -> when (val row = item.row) {
            is WorkChatRow.User -> MineRow(main.userName, clock(row.at), directTag("workchat.delivery.${row.delivery.name}"), scrolls = false) {
                if (row.images.isNotEmpty()) UserImages(row.images, state.serverUrl)
                if (row.text.isNotBlank()) Bubble(row.text, state.serverUrl, scrolls = false)
            }
            is WorkChatRow.Instruction -> ReplyRow(main, time, tr(WorkChatStrings, "workchat.tag.instruction"), follows = false) {
                CopyOnSelect { AnswerDiagramText(row.text, state.serverUrl, streaming = false) }
            }
            is WorkChatRow.Answer -> ReplyRow(work, time, null, follows, apart) {
                if (onTheWay && !row.ends) OnTheWay(row.text) else CopyOnSelect { AnswerDiagramText(row.text, state.serverUrl, streaming = false) }
            }
            is WorkChatRow.Tool -> ReplyRow(work, time, null, follows, apart) { ToolStep(row) }
            is WorkChatRow.Note -> SystemRow(
                if (row.kind == WorkNoteKind.Error && !row.text.isNullOrBlank()) tr(WorkChatStrings, "workchat.note.errorText", "text" to row.text.orEmpty())
                else tr(WorkChatStrings, "workchat.note.${row.kind.name}"),
                error = row.kind == WorkNoteKind.Error,
            )
        }
        is TalkItem.Asked -> ReplyRow(work, time, sx("screens.question"), follows, apart) {
            val card = remember(item.decision) { ChatItem.Action(item.key, item.at, item.decision.asActionRequest(), resolved = null) }
            ActionCard(card, state.inbox, online = state.connection == GatewaySocket.State.OPEN, actions)
        }
        is TalkItem.Writing -> ReplyRow(work, time, null, follows, apart) {
            CopyOnSelect { AnswerDiagramText(item.live.text, state.serverUrl, streaming = true) }
        }
        is TalkItem.Waiting -> WaitingRow(item.message, state.serverUrl, actions)
    }
}

/** What the work said between two steps, quieter than an answer and in the box of a step. Unlike main's one-line notice it can be long and have a list or a table. */
@Composable
private fun OnTheWay(text: String) {
    Row(Modifier.fillMaxWidth().clip(STEP_SHAPE).background(Zig.deep).padding(horizontal = 14.dp, vertical = 10.dp).testTag("work-talk-note"), horizontalArrangement = Arrangement.spacedBy(9.dp)) {
        Icon(ZigIcons.Info, contentDescription = null, tint = Zig.icon, modifier = Modifier.padding(top = 2.dp).size(15.dp))
        Box(Modifier.weight(1f)) { CopyOnSelect { AnswerMarkdown(text, style = AnswerTextStyle(13.sp, 19.sp, color = Zig.text), copyable = true) } }
    }
}

/** The tag under a text of the user: that it was written to the work itself, and how far it is. */
@Composable
private fun directTag(delivery: String): String = "${tr(WorkChatStrings, "workchat.tag.direct")} · ${tr(WorkChatStrings, delivery)}"

/** A text on its way. One that did not get there says why, with its two buttons; what the security check holds goes out from its card and not from here. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun WaitingRow(message: WorkMessage<Attachment>, serverUrl: String, actions: AppActions) {
    val failure = message.failure
    val tag = if (failure == null) directTag("workchat.delivery.${message.delivery.name}") else directTag("workchat.delivery.Refused")
    MineRow(LocalProfile.current.userName, clock(message.at), tag, attention = failure != null, scrolls = false) {
        if (message.photos.isNotEmpty()) FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            for (photo in message.photos) WholePhoto(photo.thumb, tr(WorkChatStrings, "workchat.picture"))
        }
        if (message.text.isNotBlank()) Bubble(message.text, serverUrl, waiting = failure == null, scrolls = false)
        if (failure != null) {
            Text(
                tr(WorkChatStrings, "workchat.failed.${failure.name}"), color = Zig.warnInk, fontSize = 12.sp, lineHeight = 18.sp, textAlign = TextAlign.End,
                modifier = Modifier.semantics { liveRegion = LiveRegionMode.Polite }.testTag("work-talk-failed"),
            )
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                if (failure != WorkSendFailure.Held) {
                    PillButton(tr(WorkChatStrings, "workchat.retry"), ButtonKind.Main, modifier = Modifier.testTag("work-talk-retry")) { actions.talk.retry(message.id) }
                }
                PillButton(tr(WorkChatStrings, "workchat.remove"), ButtonKind.Plain, modifier = Modifier.testTag("work-talk-discard")) { actions.talk.discard(message.id) }
            }
        }
    }
}

private fun stepIcon(tool: String): ImageVector = when (tool) {
    "bash", "eval" -> ZigIcons.Terminal
    "write", "edit", "read" -> ZigIcons.File
    QUESTION_TOOL -> ZigIcons.Inbox
    "zgw_work_report" -> ZigIcons.MessagesSquare
    else -> ZigIcons.Wrench
}

/**
 * A step of the work: its kind with its state and what came out short, under it what it was about. A press on that shows all of what
 * came out, which is no part of the button: a press in it may select words.
 */
@Composable
private fun ToolStep(step: WorkChatRow.Tool) {
    var open by rememberSaveable(step.id) { mutableStateOf(false) }
    val kindKey = "workchat.step.${step.name}"
    val kind = if (kindKey in WorkChatStrings) tr(WorkChatStrings, kindKey) else step.name
    val output = step.output?.trim()
    val first = output?.lineSequence()?.first()
    val more = output?.let { (step.lines ?: it.lines().size) - 1 } ?: 0
    val short = if (first != null && more > 0) tr(WorkChatStrings, "workchat.tool.more", "first" to first, "count" to more.toString()) else first
    Column(Modifier.fillMaxWidth().clip(STEP_SHAPE).background(Zig.deep)) {
        PressedWords(output != null) {
            Column(
                Modifier.fillMaxWidth().then(if (output == null) Modifier else Modifier.clickable { open = !open }).padding(horizontal = 14.dp, vertical = 10.dp).testTag("work-talk-step"),
            ) {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(9.dp)) {
                    Icon(if (step.status == WorkToolStatus.InProgress) ZigIcons.Loader else stepIcon(step.name), contentDescription = null, tint = Zig.icon, modifier = Modifier.size(15.dp))
                    Text(
                        "$kind · ${tr(WorkChatStrings, "workchat.step.${step.status.name}")}", color = Zig.text, fontSize = 12.sp, lineHeight = 19.sp, fontWeight = FontWeight.Bold, maxLines = 1,
                    )
                    if (short != null) Text(
                        short, color = if (step.status == WorkToolStatus.Failed) Zig.dangerInk else Zig.okInk, fontSize = 12.sp, lineHeight = 19.sp, fontWeight = FontWeight.Bold,
                        textAlign = TextAlign.End, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f),
                    )
                }
                if (step.summary.isNotBlank()) Text(
                    step.summary, color = Zig.muted, fontSize = 13.sp, lineHeight = 19.sp, maxLines = if (open) Int.MAX_VALUE else 2, overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.padding(top = 4.dp),
                )
            }
        }
        if (output != null) Unfolding(open) { CopyOnSelect { StepOutput(step.output.orEmpty()) } }
    }
}

/** One step further in, for the JSON and for a tab at the start of a line. */
private val OUTPUT_STEP = 16.dp

/** Android draws a tab up to the next 20 pixels of the screen, which is less than a letter. */
private const val TAB_PX = 20

/** What came out of a step, with its lines and indents in order ([tidyOutput]). Each line is a text of its own, and a long one goes on a step further in than it starts. */
@Composable
private fun StepOutput(output: String) {
    val lines = remember(output) { tidyOutput(output.trim('\r', '\n').trimEnd(), "\t").split('\n') }
    Column(Modifier.fillMaxWidth().padding(start = 14.dp, end = 14.dp, bottom = 10.dp).testTag("work-talk-output").semantics(mergeDescendants = true) {}) {
        for (line in lines) {
            val tabs = line.takeWhile { it == '\t' }.length
            val letters = line.drop(tabs).takeWhile { it == ' ' }.length
            val drawn = with(LocalDensity.current) { (tabs * TAB_PX).toDp() }
            // A letter of this font is 0.6 of its size wide.
            val later = (with(LocalDensity.current) { (drawn + OUTPUT_STEP).toSp().value } + letters * 0.6f * 12).sp
            Text(
                line, color = Zig.text, fontFamily = FontFamily.Monospace, fontSize = 12.sp, lineHeight = 18.sp, style = LocalTextStyle.current.copy(textIndent = TextIndent(restLine = later)),
                modifier = Modifier.padding(start = (OUTPUT_STEP * tabs - drawn).coerceAtLeast(0.dp)),
            )
        }
    }
}

/** The turning mark of something that is being done. In the low-spec look it stands still. */
@Composable
private fun BusyMark(size: Dp) {
    val turns = if (LocalLowSpec.current) null
    else rememberInfiniteTransition(label = "busy").animateFloat(0f, 360f, infiniteRepeatable(tween(1600, easing = LinearEasing)), label = "busy")
    Icon(ZigIcons.Loader, contentDescription = null, tint = Zig.icon, modifier = Modifier.size(size).graphicsLayer { rotationZ = turns?.value ?: 0f })
}

/** Under the rows: that the work writes and the stop of that answer, what an ended or a closed work means for a text, and the field. */
@Composable
private fun TalkFoot(state: UiState, actions: AppActions, beside: Boolean, follow: ListFollow) {
    val chat = state.talk.chat
    val work = chat.work ?: return
    Column(Modifier.fillMaxWidth().padding(top = 8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        if (chat.answering) FootLine("work-talk-answering") {
            BusyMark(14.dp)
            Text(tr(WorkChatStrings, "workchat.answering"), color = Zig.text, fontSize = 13.sp, lineHeight = 18.sp, modifier = Modifier.weight(1f))
            GlassButton(
                ButtonKind.Plain, { actions.talk.stop(WorkStopKind.Answer) }, Modifier.testTag("work-talk-stop-answer"), enabled = chat.canStopAnswer,
                padding = PaddingValues(horizontal = 10.dp), height = 30.dp,
            ) { IconWithWord(ZigIcons.Square, tr(WorkChatStrings, "workchat.stopAnswer"), 10.dp) }
        }
        val refusal = work.refusal?.let { "workchat.readonly.$it" }?.takeIf { it in WorkChatStrings }
        val said = if (refusal != null) tr(WorkChatStrings, refusal) else if (work.ended) tr(WorkChatStrings, "workchat.ended") else null
        if (said != null) FootLine("work-talk-said") {
            Icon(ZigIcons.Info, contentDescription = null, tint = Zig.icon, modifier = Modifier.size(14.dp))
            Text(said, color = Zig.text, fontSize = 13.sp, lineHeight = 19.sp, modifier = Modifier.weight(1f).padding(vertical = 8.dp))
            // Beside the conversation the detail has this button.
            if (work.clearable && !beside) GlassButton(
                ButtonKind.Plain, { actions.dismissWorkSlot(work.id) }, Modifier.testTag("work-talk-clear"), padding = PaddingValues(horizontal = 10.dp), height = 30.dp,
            ) { IconWithWord(ZigIcons.Eraser, tr(WorkChatStrings, "workchat.clearSlot"), 13.dp) }
        }
        if (work.canWrite) TalkComposer(state, actions, follow)
    }
}

/** One line over the field in a quiet box. */
@Composable
private fun FootLine(tag: String, content: @Composable RowScope.() -> Unit) {
    Row(
        Modifier.fillMaxWidth().padding(horizontal = 16.dp).heightIn(min = 44.dp).clip(LINE_SHAPE).background(Zig.card).border(1.dp, Zig.line, LINE_SHAPE)
            .padding(start = 12.dp, end = 7.dp).testTag(tag),
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp), content = content,
    )
}

@Composable
internal fun IconWithWord(icon: ImageVector, word: String, size: Dp) {
    Icon(icon, contentDescription = null, modifier = Modifier.size(size))
    Text(word, fontSize = 12.sp, lineHeight = 17.sp, fontWeight = FontWeight.Bold, maxLines = 1, modifier = Modifier.padding(start = 6.dp))
}

/**
 * The card of the chat's composer with what a work takes: the words and up to [MAX_ATTACHMENTS] photos. An ended work has two ways out:
 * send only gets an answer, and Reopen gives it more to do. For the left hand the tools are the mirror image, as in the chat.
 */
@Composable
private fun TalkComposer(state: UiState, actions: AppActions, follow: ListFollow) {
    val chat = state.talk.chat
    val draft = chat.draft
    var field by rememberSaveable(chat.workId, stateSaver = TextFieldValue.Saver) { mutableStateOf(TextFieldValue(draft.text, TextRange(draft.text.length))) }
    val send = { reopen: Boolean ->
        // The word the keyboard still holds goes out as it is seen (bug 890, ui/ChatScreen.kt).
        field = field.copy(composition = null)
        actions.talk.write(field.text)
        if (actions.talk.send(reopen)) {
            field = TextFieldValue()
            follow.on = true
        }
    }
    Column(Modifier.composerCard()) {
        if (draft.photos.isNotEmpty()) ComposerPhotos(draft.photos, enabled = true, remove = actions.talk.removePhoto, modifier = Modifier.padding(top = 12.dp))
        ComposerField(
            field, {
                field = it
                actions.talk.write(it.text)
            },
            tr(WorkChatStrings, "workchat.composer.placeholder"), Modifier.testTag("work-talk-input"),
        )
        val tools = listOf<@Composable () -> Unit>(
            {
                GlassButton(
                    ButtonKind.Plain, actions.talk.pickPhotos, Modifier.testTag("work-talk-picture"), enabled = !state.talk.readingPhotos && draft.photos.size < MAX_ATTACHMENTS,
                    corner = ButtonCorner.Tool, padding = PaddingValues(horizontal = 14.dp), height = TOOL_SIZE,
                ) { IconAndWord(ZigIcons.Image, tr(WorkChatStrings, "workchat.picture")) }
            },
            {
                if (chat.canReopen) GlassButton(
                    ButtonKind.Plain, { send(true) }, Modifier.testTag("work-talk-reopen"), corner = ButtonCorner.Tool, padding = PaddingValues(horizontal = 14.dp), height = TOOL_SIZE,
                ) { Text(tr(WorkChatStrings, "workchat.reopen"), fontSize = 13.sp, lineHeight = 19.sp, fontWeight = FontWeight.Bold, maxLines = 1) }
            },
            { ToolButton(ButtonKind.Main, ZigIcons.ArrowUp, tr(WorkChatStrings, "workchat.send"), "work-talk-send") { send(false) } },
        )
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(TOOL_GAP)) {
            val (picture, reopen, go) = tools
            if (state.hand.left) {
                go()
                reopen()
                Spacer(Modifier.weight(1f))
                picture()
            } else {
                picture()
                Spacer(Modifier.weight(1f))
                reopen()
                go()
            }
        }
    }
}
