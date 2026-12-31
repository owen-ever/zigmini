package dev.zigmini.app.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.selection.DisableSelection
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.ReadOnlyComposable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.zigmini.app.UiState
import dev.zigmini.app.WorkTalk
import dev.zigmini.core.MAIN_CONV
import dev.zigmini.core.UiLanguage
import dev.zigmini.core.WorkDetail
import dev.zigmini.core.WorkMark
import dev.zigmini.core.WorkReport
import dev.zigmini.core.WorkStatusItem
import dev.zigmini.core.WorkStopKind
import dev.zigmini.core.WorkTone
import dev.zigmini.core.otherProblems
import dev.zigmini.core.relativeTime
import dev.zigmini.core.strings.WorkChatStrings
import dev.zigmini.core.strings.WorkDetailStrings
import dev.zigmini.core.strings.WorkStatusUiStrings
import dev.zigmini.core.workActivityTime
import dev.zigmini.core.workQuestion
import dev.zigmini.core.workReportToneOf
import dev.zigmini.core.workStartedText
import dev.zigmini.core.workToneOf
import java.time.ZoneId

/*
 * The detail of one work (work 52664c6d; improvements 564 and 373): a page over the work page, opened by a press on the
 * work's card, or from the head of its conversation where the gateway shows those (ui/WorkTalkPage.kt). What the board carries shows
 * at once; the start, the last activity, the whole reason and the newest reports are the answer of `GET /api/works/<id>` (core
 * WorkDetail.kt, the rules of web/workpage.js). While the conversation is open the detail also has what ends the work: the stop of all
 * of it, or the button that empties its slot.
 */

/**
 * The open detail of work [id]. [mark] is what [detail] was last asked for (core WorkMark): the model reads again when the
 * work moved on, and the old answer stays on screen meanwhile. [failed]: the last read gave nothing. [supported] is false
 * for a gateway without the detail, whose page shows what the board knows.
 */
data class WorkDetailView(
    val id: String, val mark: WorkMark? = null, val detail: WorkDetail? = null,
    val loading: Boolean = false, val failed: Boolean = false, val supported: Boolean = true,
)

/** The detail while it is read for [mark]. */
internal fun WorkDetailView.askedFor(mark: WorkMark): WorkDetailView = copy(mark = mark, loading = true, failed = false)

internal fun WorkDetailView.afterAnswer(answer: WorkDetail): WorkDetailView = copy(detail = answer, loading = false, failed = false)

/** The detail after a read that gave nothing; [missing]: the gateway has no detail to give, so nothing failed and nothing is asked again. */
internal fun WorkDetailView.afterFailure(missing: Boolean): WorkDetailView = copy(loading = false, failed = !missing, supported = !missing)

/**
 * The page of [open]: its head with the way [back], and under it the work as the board of [state] has it now. Without a way back it is
 * the column beside the conversation.
 */
@Composable
internal fun WorkDetailPage(state: UiState, open: WorkDetailView, actions: AppActions, back: (() -> Unit)?) {
    val now = rememberNow()
    val board = state.workStatus
    val work = board?.slots?.firstOrNull { it?.id == open.id }
    val body: @Composable () -> Unit = {
        Column(
            Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(horizontal = 18.dp, vertical = 16.dp),
            verticalArrangement = Arrangement.spacedBy(16.dp),
        ) {
            // Without a board (no connection, or its first frame is not here yet) the detail waits; the model closes it for a work that left the board.
            if (board == null) DetailWaits() else if (work != null) DetailBody(work, open, state, now, actions)
        }
    }
    val title = tr(WorkDetailStrings, "workpage.title")
    if (back != null) {
        SubPage(title, "work-detail-back", back, Modifier.testTag("work-detail"), content = body)
        return
    }
    Column(Modifier.fillMaxSize().testTag("work-detail")) {
        Row(Modifier.fillMaxWidth().heightIn(min = 56.dp).padding(horizontal = 18.dp), verticalAlignment = Alignment.CenterVertically) {
            Text(
                title, color = Zig.strong, fontSize = 15.sp, lineHeight = 21.sp, letterSpacing = (-0.3).sp, fontWeight = FontWeight.ExtraBold,
                modifier = Modifier.semantics { heading() },
            )
        }
        body()
    }
}

@Composable
private fun DetailWaits() {
    Column(Modifier.fillMaxWidth().testTag("work-detail-offline"), verticalArrangement = Arrangement.spacedBy(10.dp)) {
        Text(
            tr(WorkDetailStrings, "workpage.offline.title"), color = Zig.strong, fontSize = 15.sp, lineHeight = 21.sp, letterSpacing = (-0.3).sp,
            fontWeight = FontWeight.ExtraBold, modifier = Modifier.semantics { liveRegion = LiveRegionMode.Polite },
        )
        Text(tr(WorkDetailStrings, "workpage.offline.text"), color = Zig.muted, fontSize = 13.sp, lineHeight = 20.sp)
    }
}

/** The parts of the detail, one under the other: the work itself, the way to its question, its facts, its reports and the other problems. */
@Composable
private fun DetailBody(work: WorkStatusItem, open: WorkDetailView, state: UiState, now: Long, actions: AppActions) {
    val lang = LocalUiLanguage.current
    val tone = workToneOf(work.state)
    // The answer has the whole reason; until it is here the card's line stands for it.
    val reason = open.detail?.reason ?: reasonLine(work, lang)
    Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            WorkTag(stateLabel(work, lang), tone, Modifier.testTag("work-detail-state"))
            Text(relativeTime(work.updatedAt, now, lang), color = Zig.muted, fontSize = 12.sp, lineHeight = 17.sp)
        }
        Text(
            work.title, color = Zig.strong, fontSize = 18.sp, lineHeight = 24.sp, letterSpacing = (-0.3).sp, fontWeight = FontWeight.ExtraBold,
            modifier = Modifier.semantics { heading() }.testTag("work-detail-title"),
        )
        if (reason != null) {
            Text(reason, color = toneInk(tone, Zig.text), fontSize = 13.sp, lineHeight = 20.sp, fontWeight = FontWeight.SemiBold, modifier = Modifier.testTag("work-detail-reason"))
        }
    }
    if (state.talk.workId == work.id) WorkEnds(state.talk, actions)
    val question = workQuestion(state.inbox.sorted, work.id)
    if (question != null) {
        GlassButton(ButtonKind.Main, { actions.openInboxAt(question.id) }, Modifier.fillMaxWidth().testTag("work-detail-inbox"), height = 40.dp) {
            Icon(ZigIcons.Inbox, contentDescription = null, modifier = Modifier.size(14.dp))
            Text(tr(WorkDetailStrings, "workpage.inbox"), fontSize = 13.sp, lineHeight = 18.sp, fontWeight = FontWeight.Bold, modifier = Modifier.padding(start = 7.dp))
        }
    }
    DetailFacts(work, open, now)
    if (open.supported) DetailActivity(open, now, actions.retryWorkDetail)
    val others = otherProblems(state.workStatus?.slots.orEmpty(), work.id)
    if (others.isNotEmpty()) OtherProblems(others, now, if (state.workTalks) actions.talk.open else actions.openWorkDetail)
}

/** What ends the work whose conversation is open: the stop of the whole work, which asks once more, or for an ended one the button that empties its slot. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun WorkEnds(talk: WorkTalk, actions: AppActions) {
    val work = talk.chat.work ?: return
    if (work.clearable) {
        GlassButton(ButtonKind.Plain, { actions.dismissWorkSlot(work.id) }, Modifier.fillMaxWidth().testTag("work-detail-clear"), height = 40.dp) {
            IconWithWord(ZigIcons.Eraser, tr(WorkChatStrings, "workchat.clearSlot"), 14.dp)
        }
    }
    if (work.ended) return
    var asking by remember(work.id) { mutableStateOf(false) }
    Column(Modifier.fillMaxWidth()) {
        GlassButton(
            ButtonKind.Danger, { asking = true }, Modifier.fillMaxWidth().testTag("work-detail-stop"), enabled = talk.chat.canStopWork && !asking, height = 40.dp,
        ) { IconWithWord(ZigIcons.CircleX, tr(WorkChatStrings, "workchat.stopWork"), 14.dp) }
        Unfolding(asking, gap = 8.dp) {
            Column(Modifier.confirmBox(danger = true).testTag("work-detail-stop-ask"), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Text(tr(WorkChatStrings, "workchat.stopWork.ask"), color = Zig.text, fontSize = 12.sp, lineHeight = 18.sp, style = DecisionParagraphStyle)
                FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    PillButton(tr(WorkChatStrings, "workchat.stopWork.keep"), ButtonKind.Plain, modifier = Modifier.testTag("work-detail-stop-keep")) { asking = false }
                    PillButton(tr(WorkChatStrings, "workchat.stopWork"), ButtonKind.Stop, modifier = Modifier.testTag("work-detail-stop-yes")) {
                        asking = false
                        actions.talk.stop(WorkStopKind.Work)
                    }
                }
            }
        }
    }
}

/** A state in words on the wash of its tone: the state of a detail, and the problem counts in the head of the work page. */
@Composable
internal fun WorkTag(text: String, tone: WorkTone, modifier: Modifier = Modifier) {
    val ground = when (tone) {
        WorkTone.Danger -> Zig.dangerWash
        WorkTone.Warn -> Zig.warnWash
        WorkTone.Ok -> Zig.okWash
        WorkTone.Plain -> Zig.chip
    }
    val ink = when (tone) {
        WorkTone.Danger -> Zig.dangerInk
        WorkTone.Warn -> Zig.warnInk
        WorkTone.Ok -> Zig.okInk
        WorkTone.Plain -> Zig.text
    }
    Text(
        text, color = ink, fontSize = 12.sp, lineHeight = 17.sp, fontWeight = FontWeight.Bold, maxLines = 1, overflow = TextOverflow.Ellipsis,
        modifier = modifier.background(ground, RoundedCornerShape(8.dp)).padding(horizontal = 9.dp, vertical = 4.dp),
    )
}

/** The ink of words that a tone tells as a problem; any other tone keeps [plain]. */
@Composable
@ReadOnlyComposable
private fun toneInk(tone: WorkTone, plain: Color): Color = when (tone) {
    WorkTone.Danger -> Zig.dangerInk
    WorkTone.Warn -> Zig.warnInk
    WorkTone.Ok, WorkTone.Plain -> plain
}

/** A part of the detail under the line that divides it from what stands above. */
@Composable
private fun Section(tag: String, content: @Composable ColumnScope.() -> Unit) {
    Column(Modifier.fillMaxWidth().testTag(tag)) {
        Box(Modifier.fillMaxWidth().height(1.dp).background(Zig.line))
        Column(Modifier.fillMaxWidth().padding(top = 16.dp), content = content)
    }
}

@Composable
private fun SectionTitle(text: String) {
    Text(text, color = Zig.strong, fontSize = 13.sp, lineHeight = 19.sp, fontWeight = FontWeight.ExtraBold, modifier = Modifier.semantics { heading() })
}

/**
 * Who does the work, with which model, since when and when it was last active, what holds or waits for a heavy slot, and
 * the id as text with its copy button. The start and the last activity come with the answer: until then they say that
 * they are read, after a failed read that they are not known, and a gateway without the detail leaves them out.
 */
@Composable
private fun DetailFacts(work: WorkStatusItem, open: WorkDetailView, now: Long) {
    val lang = LocalUiLanguage.current
    val detail = open.detail
    val heavy = work.heavy
    val unread = tr(WorkDetailStrings, if (open.failed) "workpage.unknown" else "workpage.reading")
    Section("work-detail-facts") {
        Fact(tr(WorkDetailStrings, "workpage.owner"), "work-detail-owner") {
            FactValue(if (work.conv == MAIN_CONV) LocalProfile.current.agentName else work.conv)
        }
        Fact(tr(WorkStatusUiStrings, "ws.assignedModel"), "work-detail-model") {
            FactValue(work.model?.label() ?: tr(WorkStatusUiStrings, "ws.noModelRecord"))
            for (extra in modelExtras(work)) FactNote(extra)
        }
        if (open.supported) {
            Fact(tr(WorkDetailStrings, "workpage.started"), "work-detail-started") {
                FactValue(if (detail == null) unread else workStartedText(detail.createdAt, now, lang))
            }
            Fact(tr(WorkDetailStrings, "workpage.active"), "work-detail-active") {
                FactValue(if (detail == null) unread else detail.lastActivityAt?.let { workActivityTime(it, now, lang) } ?: tr(WorkDetailStrings, "workpage.none"))
            }
        }
        if (heavy != null && (heavy.holding.isNotEmpty() || heavy.waiting.isNotEmpty())) {
            val context = HeavyTextContext(now, ZoneId.systemDefault(), lang)
            Fact(tr(WorkDetailStrings, "workpage.heavy"), "work-detail-heavy") {
                for ((holding, uses) in listOf(true to heavy.holding, false to heavy.waiting)) {
                    for (use in uses) {
                        val lines = heavyUseLines(use, holding, context)
                        FactValue(lines[0])
                        FactNote(lines[1])
                    }
                }
            }
        }
        Fact(tr(WorkStatusUiStrings, "ws.workId"), "work-detail-id") {
            FactValue(work.id)
            CopyIdButton(work.id, "work-detail-copy-id")
        }
    }
}

/** One fact: its name at the left, and at the right its value, which wraps instead of being cut. TalkBack reads the two as one. */
@Composable
private fun Fact(label: String, tag: String, value: @Composable ColumnScope.() -> Unit) {
    Row(
        Modifier.fillMaxWidth().heightIn(min = 28.dp).padding(vertical = 5.dp).semantics(mergeDescendants = true) {}.testTag(tag),
        horizontalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Text(label, color = Zig.muted, fontSize = 12.sp, lineHeight = 17.sp)
        Column(Modifier.weight(1f), horizontalAlignment = Alignment.End, verticalArrangement = Arrangement.spacedBy(2.dp), content = value)
    }
}

@Composable
private fun FactValue(text: String) {
    Text(text, color = Zig.strong, fontSize = 12.sp, lineHeight = 17.sp, fontWeight = FontWeight.SemiBold, textAlign = TextAlign.End)
}

@Composable
private fun FactNote(text: String) {
    Text(text, color = Zig.muted, fontSize = 12.sp, lineHeight = 17.sp, textAlign = TextAlign.End)
}

/** The newest reports of the work, newest first, each with a dot in the tone of its kind and with its time. */
@Composable
private fun DetailActivity(open: WorkDetailView, now: Long, retry: () -> Unit) {
    val lang = LocalUiLanguage.current
    val detail = open.detail
    Section("work-detail-activity") {
        SectionTitle(tr(WorkDetailStrings, "workpage.activity"))
        if (open.failed) {
            Row(Modifier.fillMaxWidth().padding(top = 11.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                Text(
                    tr(WorkDetailStrings, "workpage.activity.failed"), color = Zig.text, fontSize = 12.sp, lineHeight = 18.sp,
                    modifier = Modifier.weight(1f).semantics { liveRegion = LiveRegionMode.Polite }.testTag("work-detail-failed"),
                )
                PillButton(tr(WorkDetailStrings, "workpage.retry"), ButtonKind.Plain, enabled = !open.loading, modifier = Modifier.testTag("work-detail-retry"), singleLine = true, onClick = retry)
            }
        }
        if (detail == null) {
            if (!open.failed) Quiet(tr(WorkDetailStrings, "workpage.reading"))
        } else if (detail.activity.isEmpty()) {
            Quiet(tr(WorkDetailStrings, "workpage.activity.empty"))
        } else {
            Column(Modifier.fillMaxWidth().padding(top = 11.dp), verticalArrangement = Arrangement.spacedBy(11.dp)) {
                for (report in detail.activity) ReportLine(report, now, lang)
            }
        }
    }
}

@Composable
private fun Quiet(text: String) {
    Text(text, color = Zig.muted, fontSize = 12.sp, lineHeight = 18.sp, modifier = Modifier.padding(top = 11.dp).testTag("work-detail-quiet"))
}

@Composable
private fun ReportLine(report: WorkReport, now: Long, lang: UiLanguage) {
    val dot = when (workReportToneOf(report.kind)) {
        WorkTone.Danger -> Zig.danger
        WorkTone.Warn -> Zig.warn
        WorkTone.Ok -> Zig.ok
        WorkTone.Plain -> Zig.pace
    }
    Row(Modifier.fillMaxWidth().semantics(mergeDescendants = true) {}.testTag("work-detail-report"), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
        Box(Modifier.padding(top = 5.dp).size(8.dp).background(dot, CircleShape))
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(1.dp)) {
            Text(report.summary, color = Zig.text, fontSize = 12.sp, lineHeight = 18.sp, fontWeight = FontWeight.SemiBold)
            Text(workActivityTime(report.at, now, lang), color = Zig.muted, fontSize = 12.sp, lineHeight = 17.sp)
        }
    }
}

/** The other works of the board with a problem. A press on one shows its detail in the place of this one. */
@Composable
private fun OtherProblems(others: List<WorkStatusItem>, now: Long, open: (String) -> Unit) {
    val lang = LocalUiLanguage.current
    Section("work-detail-problems") {
        SectionTitle(if (others.size == 1) tr(WorkDetailStrings, "workpage.problems.one") else tr(WorkDetailStrings, "workpage.problems", "count" to others.size.toString()))
        Column(Modifier.fillMaxWidth().padding(top = 8.dp), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            for (other in others) {
                val note = reasonLine(other, lang)
                DisableSelection {
                    Column(
                        Modifier.fillMaxWidth().heightIn(min = 44.dp).pressable(8.dp, onClick = { open(other.id) }).padding(vertical = 6.dp).testTag("work-detail-problem"),
                        verticalArrangement = Arrangement.spacedBy(3.dp, Alignment.CenterVertically),
                    ) {
                        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            // The dot of the work's card in the drawing, so the list never shows another colour than the card.
                            Box(Modifier.size(8.dp).background(stateColor(other.state), CircleShape))
                            Text(
                                other.title, color = Zig.strong, fontSize = 13.sp, lineHeight = 17.sp, fontWeight = FontWeight.Bold,
                                maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f),
                            )
                            Text(
                                "${stateLabel(other, lang)} · ${relativeTime(other.updatedAt, now, lang)}", color = toneInk(workToneOf(other.state), Zig.muted),
                                fontSize = 12.sp, lineHeight = 17.sp, fontWeight = FontWeight.SemiBold, maxLines = 1,
                            )
                        }
                        if (note != null) Text(note, color = Zig.muted, fontSize = 12.sp, lineHeight = 18.sp)
                    }
                }
            }
        }
    }
}
