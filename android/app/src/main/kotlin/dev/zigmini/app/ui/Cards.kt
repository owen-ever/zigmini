package dev.zigmini.app.ui

import android.os.Bundle
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.selection.DisableSelection
import androidx.compose.material3.Icon
import androidx.compose.material3.LocalContentColor
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.Saver
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.layout
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.zigmini.core.ActionAnswer
import dev.zigmini.core.ActionRequest
import dev.zigmini.core.CardGate
import dev.zigmini.core.ChatItem
import dev.zigmini.core.DecisionAnswerRequest
import dev.zigmini.core.DecisionDraft
import dev.zigmini.core.DecisionFailure
import dev.zigmini.core.DecisionInfo
import dev.zigmini.core.DecisionKind
import dev.zigmini.core.DecisionResponse
import dev.zigmini.core.DecisionView
import dev.zigmini.core.InboxState
import dev.zigmini.core.Question
import dev.zigmini.core.QuestionAnswer
import dev.zigmini.core.QuestionOption
import dev.zigmini.core.TOOL_MIGRATION_PURPOSE
import dev.zigmini.core.ToolGrantLookup
import dev.zigmini.core.ToolGrantProposal
import dev.zigmini.core.ToolGrantRevokeResult
import dev.zigmini.core.ToolMigrationItem
import dev.zigmini.core.UiLanguage
import dev.zigmini.core.accepts
import dev.zigmini.core.asActionRequest
import dev.zigmini.core.cardCopy
import dev.zigmini.core.closedReasonText
import dev.zigmini.core.displayLines
import dev.zigmini.core.migrationItemLabel
import dev.zigmini.core.migrationSourceLabel
import dev.zigmini.core.optionLabel
import dev.zigmini.core.responseOf
import dev.zigmini.core.strings.InboxPageStrings
import dev.zigmini.core.toolDisplayName
import dev.zigmini.core.toolErrorText
import dev.zigmini.core.toolGrantProposal
import dev.zigmini.core.toolMigrationProposal
import dev.zigmini.core.view
import java.util.UUID
import kotlinx.coroutines.launch

/*
 * The question, approval and decision parts that the chat and the inbox share (work 52664c6d divided ui/Screens.kt): a
 * card in the chat and its item in the inbox show and answer one decision through the same body and the same requests.
 * Both are the one card of the approved look: the card colour with one line around it, wide buttons for what is chosen,
 * and quiet 12sp lines for what only informs.
 */

/** The corners of a card: a chat card, an inbox item, a security check, and the confirmation inside an item. */
internal val DecisionCardShape = RoundedCornerShape(12.dp)

/** The corners of a block and of a field inside a card: those of a text button. */
private val BLOCK_SHAPE = RoundedCornerShape(ButtonCorner.Text)

/** A card that takes no answer any more steps back, as the web's `.approval.resolved`. */
private const val RESOLVED_ALPHA = 0.8f

/**
 * Where a card stands in the chat when it is no part of a message: in line with the words of an answer, which are the
 * page's 18dp and the 14dp of an answer's line from the edge.
 */
internal val ChatCardPlace = Modifier.padding(start = 32.dp, end = 18.dp, top = 8.dp, bottom = 8.dp)

/** The card around one thing to answer: the card colour with one line around it. */
@Composable
internal fun Modifier.decisionCard(): Modifier =
    fillMaxWidth().clip(DecisionCardShape).background(Zig.card).border(1.dp, Zig.line, DecisionCardShape).padding(horizontal = 14.dp, vertical = 13.dp)

/** A block a step deeper than its card: a detail, a quoted message, a lost answer, one item of several. */
@Composable
internal fun Modifier.cardBlock(): Modifier = fillMaxWidth().clip(BLOCK_SHAPE).background(Zig.deep).padding(horizontal = 12.dp, vertical = 8.dp)

/**
 * An inline confirmation before something is removed: a box on the field colour, with the danger line around it where the
 * removal does more than take an entry away ([danger]), as the web's `.inbox-dismiss`.
 */
@Composable
internal fun Modifier.confirmBox(danger: Boolean): Modifier =
    fillMaxWidth().clip(DecisionCardShape).background(Zig.input).border(1.dp, if (danger) Zig.dangerLine else Zig.neutral, DecisionCardShape)
        .padding(horizontal = 16.dp, vertical = 14.dp)

/**
 * The inline confirmation of a removal: what follows from it, the removal in the stop material, and the way out, which [keepModifier]
 * can give the focus and which [keepEnabled] holds back while the removal runs. Its tags begin with [tag].
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
internal fun RemovalConfirm(
    consequence: String,
    tag: String,
    removeLabel: String,
    keepLabel: String,
    enabled: Boolean,
    confirm: () -> Unit,
    keep: () -> Unit,
    keepModifier: Modifier = Modifier,
    keepEnabled: Boolean = true,
) {
    Column(Modifier.confirmBox(danger = true), verticalArrangement = Arrangement.spacedBy(10.dp)) {
        Text(consequence, color = Zig.warnInk, fontSize = 12.sp, lineHeight = 18.sp, modifier = Modifier.testTag("$tag-consequence"))
        FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            PillButton(removeLabel, ButtonKind.Stop, enabled = enabled, modifier = Modifier.testTag("$tag-confirm"), onClick = confirm)
            PillButton(keepLabel, ButtonKind.Plain, enabled = keepEnabled, modifier = keepModifier.testTag("$tag-keep"), onClick = keep)
        }
    }
}

/** A finger needs this much height on a link, whatever its words show. */
private val LINK_TOUCH = 44.dp

/** The ground under a pressed link reaches this far past its words at each side. */
private val LINK_SIDE = 6.dp

/** In a row of small words a link gives back this much of its height above and below, so the row stays as low as its words. */
private val LINK_TRIM = 9.dp

/**
 * A press that reads as words: no box, the hover ground under a finger and the focus line around it (the web's
 * `.link-btn`). The words stand where the link stands, and the ground reaches past them at the sides. It is [LINK_TOUCH]
 * high for a finger; [inline], in a row of small words, it takes only the height of its words, and the rest of its height
 * lies over the room above and below the row.
 */
@Composable
internal fun CardLink(label: String, modifier: Modifier = Modifier, color: Color = Zig.accentInk, enabled: Boolean = true, inline: Boolean = false, onClick: () -> Unit) {
    val place = Modifier.layout { measurable, constraints ->
        val placeable = measurable.measure(constraints)
        val side = LINK_SIDE.roundToPx()
        val trim = if (inline) LINK_TRIM.roundToPx() else 0
        layout((placeable.width - 2 * side).coerceAtLeast(0), (placeable.height - 2 * trim).coerceAtLeast(0)) { placeable.place(-side, -trim) }
    }
    DisableSelection {
        Box(
            modifier.then(place).heightIn(min = LINK_TOUCH).pressable(LINK_SIDE, enabled, onClick).padding(horizontal = LINK_SIDE),
            contentAlignment = Alignment.Center,
        ) {
            Text(label, color = if (enabled) color else color.copy(alpha = 0.42f), fontSize = 12.sp, lineHeight = 17.sp, fontWeight = FontWeight.SemiBold)
        }
    }
}

/*
 * The two rules of a card's look are written without inline helpers or default arguments on purpose: InboxLookMutationTest
 * mutates their bytecode, and such helpers compile to constants no input can observe.
 */

/**
 * Whether a card still asks for something. Its decision says so once it is [known]; until then a card [bound] to a decision
 * waits for it, and a card without one is open until the engine [resolved] it.
 */
internal fun cardOpen(known: Boolean, unresolved: Boolean, bound: Boolean, resolved: Boolean): Boolean {
    if (known) return unresolved
    if (bound) return true
    return !resolved
}

/** Whether the head of a card says that an answer is needed: while its decision is unresolved and takes an answer. A request that only rechecks or renews needs none. */
internal fun cardWaits(unresolved: Boolean, form: Boolean): Boolean {
    if (!unresolved) return false
    return form
}

/** A choice that can only be read: the option and its description in the tag outline, never a button. */
@Composable
private fun ChoiceTag(label: String, description: String? = null, modifier: Modifier = Modifier) {
    Column(modifier.border(1.dp, Zig.neutral, RoundedCornerShape(8.dp)).padding(horizontal = 8.dp, vertical = 2.dp)) {
        Text(label, color = Zig.muted, fontSize = 13.sp, lineHeight = 19.sp)
        if (!description.isNullOrBlank()) OptionMarkdown(description, Zig.muted)
    }
}

/** Improvement 165: the security check card; the values come from the gateway, never from the engine. */
@Composable
internal fun HeldCard(item: ChatItem.Held, online: Boolean, actions: AppActions) {
    Column(ChatCardPlace.decisionCard(), verticalArrangement = Arrangement.spacedBy(6.dp)) {
        Text(
            if (item.source == "answer") sx("screens.held.titleAnswer") else sx("screens.held.title"),
            color = Zig.strong, fontSize = 13.sp, lineHeight = 19.sp, fontWeight = FontWeight.Bold,
        )
        for (v in item.values) {
            Text(
                sx("screens.held.position", "label" to v.label, "value" to v.value, "line" to v.line.toString(), "column" to v.column.toString()),
                color = Zig.text, fontFamily = FontFamily.Monospace, fontSize = 12.sp, lineHeight = 17.sp,
            )
        }
        val resolved = item.resolved
        if (resolved != null) Text(resolved, color = Zig.muted, fontSize = 12.sp, lineHeight = 17.sp)
        else {
            Text(sx("screens.held.ask"), color = Zig.muted, fontSize = 12.sp, lineHeight = 17.sp)
            Text(sx("screens.held.update"), color = Zig.muted, fontSize = 12.sp, lineHeight = 17.sp)
            PillButton(sx("screens.checkState"), ButtonKind.Plain, enabled = online) { actions.reloadSecurity() }
        }
    }
}

/**
 * A permission/question card in the chat. A card the gateway bound to a durable decision (its id, or an exact current
 * alias) shows and answers that decision in place, through the same body and requests as its inbox item; until the
 * decision is known the card reads as asked and sends nothing. A truly legacy card keeps its one-tap socket controls.
 */
@Composable
fun ActionCard(item: ChatItem.Action, inbox: InboxState, online: Boolean, actions: AppActions) {
    val card = item.request
    val resolved = item.resolved
    val answering = inbox.decisionForCard(card)?.let { rememberAnswering(it, inbox, online) }
    val decisionId = card.decisionId ?: inbox.boundDecisionIds[card.actionId] ?: answering?.decision?.id
    // The canonical decision is what the user answers: its title, detail and choices, not the card's possibly older copy.
    val req = answering?.req ?: card
    val open = cardOpen(answering != null, answering?.decision?.unresolved == true, decisionId != null, resolved != null)
    Column(
        Modifier.padding(top = 8.dp).alpha(if (open) 1f else RESOLVED_ALPHA).decisionCard().testTag("action-${card.actionId}"),
        verticalArrangement = Arrangement.spacedBy(9.dp),
    ) {
        CardHead(
            req.title.ifBlank { sx("screens.card.title") },
            waiting = answering != null && cardWaits(answering.decision.unresolved, answering.view.form),
            // An unresolved decision has an item in the inbox: the link opens the inbox at that item.
            toInbox = answering?.decision?.takeIf { it.unresolved }?.let { waiting -> { actions.openInboxAt(waiting.id) } },
        )
        if (req.detail.isNotBlank()) {
            // A permission request's detail is the tool input (a command), shown literally; other details are prose.
            if (!req.permission) Box(Modifier.cardBlock()) { QuestionMarkdown(req.detail) }
            else Text(req.detail, color = Zig.text, fontFamily = FontFamily.Monospace, fontSize = 13.sp, lineHeight = 19.sp, modifier = Modifier.cardBlock())
        }
        val kind = if (req.permission) sx("screens.permission") else if (req.method == "question") sx("screens.question") else req.method
        val deadline = req.deadlineAt?.let { sx("screens.deadline", "time" to clock(it)) } ?: sx("screens.noDeadline")
        val due = "$deadline · $kind"
        when {
            answering != null -> {
                val decision = answering.decision
                val state = cardState(decision, inbox, LocalUiLanguage.current)
                DecisionBody(answering, actions, inChat = true) {
                    QuietLine(due)
                    CardStateLine(state, decision)
                    // A replaced question is answered on its replacement's own card, never here.
                    if (!decision.unresolved) decision.supersededBy?.let(inbox::decision)?.let { replacement ->
                        CardLink(sx("screens.card.newQuestion"), Modifier.testTag("card-replacement")) { actions.openOriginal(replacement) }
                    }
                }
            }
            // The gateway has not confirmed this decision yet (B5): the question reads as asked and nothing can be sent.
            decisionId != null -> {
                val failed = decisionId in inbox.detailFailures
                OriginalChoices(req)
                QuietLine(due)
                CardState(if (failed) sx("screens.card.loadFailed") else sx("screens.card.checking"), if (failed) Zig.dangerInk else Zig.muted)
                if (failed) PillButton(sx("screens.retry"), ButtonKind.Plain, enabled = online, modifier = Modifier.testTag("card-retry")) { actions.retryDecisionDetail(decisionId) }
            }
            resolved != null -> {
                QuietLine(due)
                QuietLine(resolved, Modifier.testTag("resolved"))
            }
            else -> {
                QuietLine(due)
                LegacyControls(req, actions.answer, inbox.cardGate(card.actionId))
            }
        }
    }
}

/**
 * The head of a card: that an answer is needed and for what ("답변 필요 · <title>"), or the title alone once nothing can be
 * answered here, and at its end the link to the decision's item in the inbox.
 */
@Composable
private fun CardHead(title: String, waiting: Boolean, toInbox: (() -> Unit)?) {
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
        Text(
            if (waiting) tr(InboxPageStrings, "inboxpage.card.waiting", "title" to title) else title,
            color = Zig.accentInk, fontSize = 12.sp, lineHeight = 17.sp, fontWeight = FontWeight.Bold, modifier = Modifier.weight(1f),
        )
        if (toInbox != null) {
            val label = tr(InboxPageStrings, "inboxpage.card.inInbox")
            // The arrow only shows that the link leads elsewhere; TalkBack reads the words.
            CardLink("$label ↗", Modifier.semantics { contentDescription = label }.testTag("card-open-inbox"), color = Zig.muted, inline = true, onClick = toInbox)
        }
    }
}

/** A line that only informs: 12sp in the quiet ink. */
@Composable
private fun QuietLine(text: String, modifier: Modifier = Modifier) {
    Text(text, color = Zig.muted, fontSize = 12.sp, lineHeight = 17.sp, modifier = modifier)
}

/** The line of a decision-backed card that says what is happening to its decision now. */
@Composable
private fun CardState(text: String, color: Color = Zig.muted) {
    Text(
        text,
        color = color,
        fontSize = 12.sp,
        lineHeight = 17.sp,
        style = DecisionParagraphStyle,
        modifier = Modifier.semantics { liveRegion = LiveRegionMode.Polite }.testTag("card-state"),
    )
}

/** The state of a card and, once there is one, the answer on record: one quiet line where both fit, so an answered card says it in one line. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun CardStateLine(state: String, decision: DecisionInfo) {
    FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalArrangement = Arrangement.spacedBy(2.dp)) {
        CardState(state)
        MyAnswer(decision)
    }
}

/**
 * The answer a decision has on record, as a quiet line. A tool card says its own answer, and a question cancelled by
 * deleting it from the inbox stores { cancelled: true }, which is not an answer the user gave.
 */
@Composable
internal fun MyAnswer(decision: DecisionInfo) {
    if (decision.toolPurpose != null || decision.reason == "user_cancelled") return
    val answer = responseOf(decision.answer) ?: return
    QuietLine(sx("screens.myAnswer", "answer" to describe(answer, LocalUiLanguage.current)))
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
        "select" -> FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            for (option in req.options) {
                val kind = if (!req.permission) ButtonKind.Plain else when (option) {
                    "Allow once" -> ButtonKind.Main
                    "Deny", "Deny with feedback" -> ButtonKind.Danger
                    else -> ButtonKind.Plain
                }
                PillButton(optionLabel(option, LocalUiLanguage.current), kind, enabled = enabled) { answer(ActionAnswer.Value(req.actionId, option)) }
            }
            PillButton(sx("screens.cancel"), ButtonKind.Plain, enabled = enabled) { answer(ActionAnswer.Cancel(req.actionId)) }
        }
        "confirm" -> Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            PillButton(sx("screens.yes"), ButtonKind.Main, enabled = enabled) { answer(ActionAnswer.Confirm(req.actionId, true)) }
            PillButton(sx("screens.no"), ButtonKind.Danger, enabled = enabled) { answer(ActionAnswer.Confirm(req.actionId, false)) }
        }
        else -> {
            var value by rememberSaveable(req.actionId) { mutableStateOf("") }
            AnswerField(value, { value = it }, enabled, minLines = if (req.method == "editor") 4 else 1)
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                PillButton(sx("screens.send"), ButtonKind.Main, enabled = enabled) { answer(ActionAnswer.Value(req.actionId, value)) }
                PillButton(sx("screens.cancel"), ButtonKind.Plain, enabled = enabled) { answer(ActionAnswer.Cancel(req.actionId)) }
            }
        }
    }
    if (!enabled) QuietLine(sx("screens.sending"), Modifier.semantics { liveRegion = LiveRegionMode.Polite }.testTag("card-gate"))
}

/** What the user has picked or typed on a card and not sent yet; the chat card's questions and the inbox share it. */
internal class AnswerDraft {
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

    companion object {
        /**
         * Bug 891: Android builds the screen anew when the phone is folded, unfolded or turned, and a page or a message out of sight is
         * dropped. What was picked and typed is kept meanwhile. [question] tells what was asked, so a changed question starts empty.
         */
        fun saver(question: Int) = Saver<AnswerDraft, Bundle>(
            save = { draft ->
                Bundle().apply {
                    putInt("question", question)
                    putString("value", draft.value)
                    draft.confirmed?.let { putBoolean("confirmed", it) }
                    putBundle("picked", Bundle().apply { draft.picked.forEach { (id, labels) -> putStringArrayList(id, ArrayList(labels)) } })
                    putBundle("texts", Bundle().apply { draft.texts.forEach { (id, text) -> putString(id, text) } })
                    putString("comment", draft.comment)
                }
            },
            restore = { saved ->
                if (saved.getInt("question") != question) null
                else AnswerDraft().apply {
                    value = saved.getString("value")
                    if (saved.containsKey("confirmed")) confirmed = saved.getBoolean("confirmed")
                    saved.getBundle("picked")?.let { all -> for (id in all.keySet()) picked[id] = all.getStringArrayList(id).orEmpty() }
                    saved.getBundle("texts")?.let { all -> for (id in all.keySet()) texts[id] = all.getString(id).orEmpty() }
                    comment = saved.getString("comment").orEmpty()
                }
            },
        )
    }
}

@Composable
private fun QuestionForm(req: ActionRequest, answer: (ActionAnswer) -> Unit, enabled: Boolean) {
    val draft = rememberSaveable(req.actionId, saver = AnswerDraft.saver(req.actionId.hashCode())) { AnswerDraft() }
    QuestionFields(req, draft, enabled)
    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        PillButton(sx("screens.send"), ButtonKind.Main, enabled = enabled) {
            val answers = draft.answers(req)
            val comment = draft.comment.trim()
            if (answers.isNotEmpty() || comment.isNotBlank()) answer(ActionAnswer.Questions(req.actionId, answers, comment))
        }
        PillButton(sx("screens.cancel"), ButtonKind.Plain, enabled = enabled) { answer(ActionAnswer.Cancel(req.actionId)) }
    }
}

/** Improvement 506: a typed answer takes several lines (the keyboard's Enter makes a new line) and grows up to this many, then scrolls. */
private const val ANSWER_MAX_LINES = 8

/** A field to type an answer in: the field colour with the corners of a block. It grows to [ANSWER_MAX_LINES] lines and scrolls past them. */
@Composable
private fun AnswerField(value: String, onChange: (String) -> Unit, enabled: Boolean, modifier: Modifier = Modifier, placeholder: String? = null, minLines: Int = 1) {
    val hint: (@Composable () -> Unit)? = if (placeholder == null) null else ({ Text(placeholder) })
    DisableSelection {
        OutlinedTextField(
            value, onChange, modifier.fillMaxWidth(), enabled = enabled, placeholder = hint,
            minLines = minLines, maxLines = ANSWER_MAX_LINES, shape = BLOCK_SHAPE, colors = fieldColors(),
        )
    }
}

/** The glass of a choice is at least this high, and its words stand this far inside it (the web's `.approval-options .btn`). */
private val CHOICE_HEIGHT = 48.dp
private val CHOICE_PADDING = PaddingValues(horizontal = 12.dp, vertical = 7.dp)

/**
 * A choice to pick: a wide button with its words at the left. The chosen one is in the main material and has a check mark
 * at its end, so it is never told by colour alone; the place of the mark is kept on the others, and a pick moves no word.
 * TalkBack hears it as selected.
 */
@Composable
private fun ChoiceButton(
    label: String, description: String?, chosen: Boolean, enabled: Boolean, modifier: Modifier = Modifier, tag: String = "answer-choice", onClick: () -> Unit,
) {
    GlassButton(
        if (chosen) ButtonKind.Main else ButtonKind.Plain, onClick, modifier.fillMaxWidth().semantics { selected = chosen }.testTag(tag), enabled,
        padding = CHOICE_PADDING, height = CHOICE_HEIGHT,
    ) {
        Column(Modifier.weight(1f)) {
            Text(label, fontSize = 13.sp, lineHeight = 19.sp, letterSpacing = 0.sp, fontWeight = FontWeight.ExtraBold)
            // A link keeps the colour of its text here: the link colour would be a second ink on the button.
            if (!description.isNullOrBlank()) OptionMarkdown(description, LocalContentColor.current, link = Color.Unspecified)
        }
        Icon(
            ZigIcons.Check, contentDescription = null,
            modifier = Modifier.padding(start = 10.dp).size(16.dp).alpha(if (chosen) 1f else 0f).then(if (chosen) Modifier.testTag("choice-mark") else Modifier),
        )
    }
}

@Composable
private fun QuestionFields(req: ActionRequest, draft: AnswerDraft, enabled: Boolean) {
    for (q in req.questions) {
        QuestionPrompt(q)
        val lock = questionInputLock(q.options.isNotEmpty(), draft.picked[q.id].orEmpty(), draft.texts[q.id])
        if (q.options.isNotEmpty()) Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
            for (option in q.options) {
                val chosen = draft.picked[q.id].orEmpty()
                val on = option.label in chosen
                ChoiceButton(option.label, option.description, on, enabled && !lock.choices) {
                    draft.picked[q.id] = when {
                        on -> chosen - option.label
                        q.multiSelect -> chosen + option.label
                        else -> listOf(option.label)
                    }
                }
            }
        }
        AnswerField(draft.texts[q.id].orEmpty(), { draft.texts[q.id] = it }, enabled && !lock.text, Modifier.testTag("question-text"), sx("screens.answer.direct"))
        if (lock.choices || lock.text) {
            QuietLine(
                sx(if (lock.text) "screens.answer.lockedByChoice" else "screens.answer.lockedByText"),
                Modifier.semantics { liveRegion = LiveRegionMode.Polite }.testTag("question-lock-hint"),
            )
        }
    }
    AnswerField(draft.comment, { draft.comment = it }, enabled, Modifier.testTag("answer-comment"), sx("screens.answer.comment"))
}

/** A decision's request label (answer, resume, request_permission, recheck); an unknown mode is shown as it is. */
private fun primaryLabel(mode: String, lang: UiLanguage): String = codeLabel("primary", mode, lang) ?: mode

/** Why the item still waits, in the user's words; an unmapped server code is shown as it is. */
internal fun waitReason(d: DecisionInfo, lang: UiLanguage): String {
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

/** After a 409: the lost answer, for reference only; the form stays locked until the user turns to the latest decision. */
@Composable
private fun ConflictReference(draft: DecisionDraft, enabled: Boolean, reconfirm: () -> Unit) {
    Column(Modifier.cardBlock().testTag("decision-reference"), verticalArrangement = Arrangement.spacedBy(6.dp)) {
        Text(
            sx("screens.conflict.notice"),
            color = Zig.dangerInk,
            fontSize = 12.sp,
            lineHeight = 17.sp,
            style = DecisionParagraphStyle,
            modifier = Modifier.semantics { liveRegion = LiveRegionMode.Polite },
        )
        Text(
            sx("screens.conflict.lost", "answer" to (draft.response?.let { describe(it, LocalUiLanguage.current) } ?: primaryLabel(draft.mode, LocalUiLanguage.current))),
            color = Zig.text,
            fontSize = 13.sp,
            lineHeight = 19.sp,
            style = DecisionParagraphStyle,
        )
        PillButton(sx("screens.reconfirm"), ButtonKind.Main, enabled = enabled, modifier = Modifier.testTag("decision-reconfirm"), onClick = reconfirm)
    }
}

/** The inbox form: choices are picked first and sent with the primary button, never on the first tap. */
@Composable
private fun AnswerFields(req: ActionRequest, draft: AnswerDraft, enabled: Boolean) {
    when (req.method) {
        "question" -> if (req.questions.isEmpty()) Unsupported() else QuestionFields(req, draft, enabled)
        "select" -> Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
            for (option in req.options) {
                val on = draft.value == option
                ChoiceButton(optionLabel(option, LocalUiLanguage.current), null, on, enabled) { draft.value = if (on) null else option }
            }
        }
        "confirm" -> Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            for ((label, value) in listOf(sx("screens.yes") to true, sx("screens.no") to false)) {
                val on = draft.confirmed == value
                ChoiceButton(label, null, on, enabled, Modifier.weight(1f)) { draft.confirmed = if (on) null else value }
            }
        }
        "input", "editor" -> AnswerField(
            draft.value.orEmpty(), { draft.value = it }, enabled, Modifier.testTag("answer-text"), sx("screens.answer.input"),
            minLines = if (req.method == "editor") 4 else 1,
        )
        else -> Unsupported()
    }
}

@Composable
private fun Unsupported() {
    Text(sx("screens.unsupported"), color = Zig.muted, fontSize = 13.sp, lineHeight = 19.sp)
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
    Text(sx("screens.originalChoices"), color = Zig.muted, fontSize = 12.sp, lineHeight = 17.sp, fontWeight = FontWeight.SemiBold)
    for ((question, options) in groups) {
        if (question != null) QuestionPrompt(question)
        if (options.isNotEmpty()) FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            for (option in options) ChoiceTag(option.label, option.description, Modifier.testTag("decision-choice"))
        }
    }
}

/** Only the question body is Markdown; labels and answer hints remain literal on both card paths. */
@Composable
private fun QuestionPrompt(q: Question) {
    Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
        q.header?.let { Text("[$it]", color = Zig.muted, fontSize = 13.sp, lineHeight = 19.sp, fontWeight = FontWeight.SemiBold) }
        QuestionTitleMarkdown(q.question)
        val hints = listOfNotNull(
            if (q.multiSelect) sx("screens.question.multi") else null,
            if (!q.required) sx("screens.question.optional") else null,
        ).joinToString(" ")
        if (hints.isNotEmpty()) Text(hints, color = Zig.muted, fontSize = 12.sp, lineHeight = 17.sp, style = DecisionParagraphStyle)
    }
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
        color = Zig.dangerInk,
        fontSize = 12.sp,
        lineHeight = 17.sp,
        style = DecisionParagraphStyle,
        modifier = Modifier.semantics { liveRegion = LiveRegionMode.Polite }.testTag("decision-failure"),
    )
}

/**
 * One decision as either surface answers it: the current canonical copy, what the user has picked for it, and what the
 * model lets go out now. The chat card and the inbox item build the same requests from it.
 */
internal class Answering(val decision: DecisionInfo, val req: ActionRequest, val inbox: InboxState, val online: Boolean, val draft: AnswerDraft) {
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
internal fun rememberAnswering(decision: DecisionInfo, inbox: InboxState, online: Boolean): Answering {
    val req = remember(decision) { decision.asActionRequest() }
    val reference = inbox.references[decision.id]
    // A lost draft is not carried over: after a conflict or a changed question the form starts empty. An answer whose reply
    // was lost shows as picked again, so the retry is the very same request.
    val asked = listOf(decision.id, reference, decision.payload).hashCode()
    val draft = rememberSaveable(asked, saver = AnswerDraft.saver(asked)) { AnswerDraft().also { it.seed(inbox.uncertainRequest(decision.id)?.response) } }
    return Answering(decision, req, inbox, online, draft)
}

/**
 * What both surfaces show for a decision under their own frame: a lost answer kept for reference, the form or the
 * read-only choices, why the last request failed, the review that retires an uncertain answer, then [lines], what the
 * surface itself says about the decision in quiet lines (its facts, its state, the recorded answer), and the requests the
 * gateway takes now.
 */
@Composable
internal fun DecisionBody(a: Answering, actions: AppActions, inChat: Boolean, lines: @Composable () -> Unit = {}) {
    val id = a.decision.id
    val review = {
        a.draft.clear()
        actions.confirmLatest(id)
    }
    if (a.decision.toolPurpose != null) {
        if (a.decision.toolPurpose == TOOL_MIGRATION_PURPOSE) ToolMigrationBody(a, actions, inChat, review, lines) else ToolGrantBody(a, actions, inChat, review, lines)
        return
    }
    a.reference?.let { ConflictReference(it, enabled = a.online && !a.busy, reconfirm = review) }
    if (a.view.form) AnswerFields(a.req, a.draft, enabled = !a.locked) else OriginalChoices(a.req)
    a.inbox.failures[id]?.let { FailureLine(it) }
    if (a.uncertain != null && a.reference == null) {
        PillButton(sx("screens.reconfirm"), ButtonKind.Main, enabled = a.online && !a.busy, modifier = Modifier.testTag("decision-reconfirm"), onClick = review)
    }
    lines()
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
    val mode = a.view.mode
    if (mode != null || a.view.recheck || !inChat) {
        FlowRow(
            horizontalArrangement = Arrangement.spacedBy(8.dp),
            verticalArrangement = Arrangement.spacedBy(8.dp),
            itemVerticalAlignment = Alignment.CenterVertically,
        ) {
            if (mode != null) {
                PillButton(
                    if (a.busy) sx("screens.sending") else primaryLabel(mode, LocalUiLanguage.current),
                    ButtonKind.Main,
                    enabled = a.allows(mode, response),
                    modifier = Modifier.testTag("decision-submit"),
                ) { send(mode, response) }
            }
            if (a.view.recheck) {
                PillButton(primaryLabel("recheck", LocalUiLanguage.current), ButtonKind.Plain, enabled = a.allows("recheck", null), modifier = Modifier.testTag("decision-recheck")) { send("recheck", null) }
            }
            if (!inChat) OriginalLink(a.decision, actions)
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

/** 원문 보기: from an inbox item to its card in the chat. */
@Composable
private fun OriginalLink(decision: DecisionInfo, actions: AppActions) {
    CardLink(sx("screens.showOriginal"), Modifier.testTag("decision-original")) { actions.openOriginal(decision) }
}

/** One fact of a tool card: its name over its value, as the web's phone width has it. TalkBack reads the two as one. */
@Composable
private fun ToolRow(label: String, value: String) {
    Column(Modifier.semantics(mergeDescendants = true) {}) {
        Text(label, color = Zig.muted, fontSize = 12.sp, lineHeight = 17.sp, fontWeight = FontWeight.SemiBold)
        Text(value, color = Zig.text, fontSize = 13.sp, lineHeight = 19.sp, style = DecisionParagraphStyle)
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
 * is reviewed on the web; a plain confirm is never offered. [lines] as in [DecisionBody].
 */
@Composable
private fun ToolGrantBody(a: Answering, actions: AppActions, inChat: Boolean, review: () -> Unit, lines: @Composable () -> Unit) {
    val proposal = a.decision.toolGrantProposal()
    if (proposal == null) {
        Text(sx("screens.tool.webOnly"), color = Zig.text, fontSize = 13.sp, lineHeight = 19.sp, style = DecisionParagraphStyle, modifier = Modifier.testTag("tool-web-only"))
        lines()
        return
    }
    val copy = proposal.cardCopy()
    val lang = LocalUiLanguage.current
    Column(Modifier.fillMaxWidth().testTag("tool-proposal"), verticalArrangement = Arrangement.spacedBy(4.dp)) {
        Text(sx(copy.title), color = Zig.strong, fontSize = 15.sp, lineHeight = 22.sp, fontWeight = FontWeight.Bold)
        if ((a.decision.payload as? kotlinx.serialization.json.JsonObject)?.containsKey("oldGrant") == true) {
            Text(sx("screens.tool.addedScope"), color = Zig.warnInk, fontSize = 12.sp, lineHeight = 17.sp)
        }
        ToolRow(sx("screens.tool.agent"), proposal.agentId)
        ToolRow(sx("screens.tool.source"), if (proposal.originKind == "agent_collaboration") {
            sx("screens.tool.sourceCollaboration", "agent" to (proposal.originAgentId ?: "-"))
        } else sx("screens.tool.sourceDirect"))
        ToolRow(sx("screens.tool.tool"), toolDisplayName(proposal.tool, lang))
        ToolRow(sx("screens.tool.target"), scopeText(proposal.scope))
        ToolRow(sx("screens.tool.duration"), sx(copy.duration))
        Text(sx(copy.note), color = Zig.muted, fontSize = 12.sp, lineHeight = 17.sp, style = DecisionParagraphStyle)
        Text(sx(copy.restriction), color = Zig.muted, fontSize = 12.sp, lineHeight = 17.sp, style = DecisionParagraphStyle)
    }
    val recorded = responseOf(a.decision.answer) as? DecisionResponse.ToolGrant
    recorded?.let { QuietLine(describe(it, lang), Modifier.testTag("tool-answer")) }
    a.reference?.let { ConflictReference(it, enabled = a.online && !a.busy, reconfirm = review) }
    a.inbox.failures[a.decision.id]?.let { FailureLine(it, tool = true) }
    if (a.uncertain != null && a.reference == null) {
        PillButton(sx("screens.reconfirm"), ButtonKind.Main, enabled = a.online && !a.busy, modifier = Modifier.testTag("decision-reconfirm"), onClick = review)
    }
    lines()
    val allow = DecisionResponse.ToolGrant(true, proposal.proposalDigest)
    val deny = DecisionResponse.ToolGrant(false, proposal.proposalDigest)
    val send = { body: DecisionResponse -> a.request("answer", body)?.let { actions.submitDecision(a.decision.id, it) } }
    if (a.view.kind == DecisionKind.Live) {
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            PillButton(if (a.busy) sx("screens.sending") else sx("screens.tool.allow"), ButtonKind.Main, enabled = a.allows("answer", allow),
                modifier = Modifier.weight(1f).testTag("tool-allow")) { send(allow) }
            PillButton(sx("screens.tool.deny"), ButtonKind.Plain, enabled = a.allows("answer", deny), modifier = Modifier.weight(1f).testTag("tool-deny")) { send(deny) }
        }
    }
    if (!inChat) OriginalLink(a.decision, actions)
    if (recorded?.allow == true) ToolGrantManage(a.decision.id, proposal, a.online, actions)
}

/**
 * An agent_tool_migration decision (C9): every scope an existing agent had before access cards, each with its own Allow /
 * Do not allow, sent together as one toolMigration answer for exactly this proposal digest once every item has a choice.
 * Cancelling is the inbox's Delete. A proposal this app cannot read is reviewed on the web. [lines] as in [DecisionBody].
 */
@Composable
private fun ToolMigrationBody(a: Answering, actions: AppActions, inChat: Boolean, review: () -> Unit, lines: @Composable () -> Unit) {
    val proposal = a.decision.toolMigrationProposal()
    if (proposal == null) {
        Text(sx("screens.tool.webOnly"), color = Zig.text, fontSize = 13.sp, lineHeight = 19.sp, style = DecisionParagraphStyle, modifier = Modifier.testTag("tool-web-only"))
        lines()
        return
    }
    val lang = LocalUiLanguage.current
    val recorded = responseOf(a.decision.answer) as? DecisionResponse.ToolMigration
    // An answer whose reply was lost is picked again, so the retry is the very same request; after a conflict the choices start empty.
    val choices = remember(a.decision.id, a.decision.revision, a.reference) {
        mutableStateMapOf<String, Boolean>().apply { (a.uncertain?.response as? DecisionResponse.ToolMigration)?.let { putAll(it.items) } }
    }
    val live = a.view.kind == DecisionKind.Live
    Column(Modifier.fillMaxWidth().testTag("tool-migration"), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Text(sx("screens.tool.migration.title"), color = Zig.strong, fontSize = 15.sp, lineHeight = 22.sp, fontWeight = FontWeight.Bold)
        ToolRow(sx("screens.tool.agent"), proposal.agentId)
        Text(sx("screens.tool.migration.intro"), color = Zig.muted, fontSize = 12.sp, lineHeight = 17.sp, style = DecisionParagraphStyle)
        for (item in proposal.items) {
            MigrationItemCard(item, choice = recorded?.items?.get(item.id) ?: choices[item.id], enabled = live && recorded == null && !a.locked) { choices[item.id] = it }
        }
    }
    recorded?.let { QuietLine(describe(it, lang), Modifier.testTag("tool-answer")) }
    a.reference?.let { ConflictReference(it, enabled = a.online && !a.busy, reconfirm = review) }
    a.inbox.failures[a.decision.id]?.let { FailureLine(it, tool = true) }
    if (a.uncertain != null && a.reference == null) {
        PillButton(sx("screens.reconfirm"), ButtonKind.Main, enabled = a.online && !a.busy, modifier = Modifier.testTag("decision-reconfirm"), onClick = review)
    }
    lines()
    val body = if (proposal.items.all { it.id in choices }) {
        DecisionResponse.ToolMigration(proposal.proposalDigest, proposal.items.associate { it.id to choices.getValue(it.id) })
    } else null
    if (live) {
        PillButton(if (a.busy) sx("screens.sending") else sx("screens.tool.migration.send"), ButtonKind.Main, enabled = body != null && a.allows("answer", body),
            modifier = Modifier.testTag("tool-migration-send")) { body?.let { b -> a.request("answer", b)?.let { actions.submitDecision(a.decision.id, it) } } }
    }
    if (live && body == null) {
        QuietLine(sx("screens.tool.migration.incomplete"), Modifier.testTag("tool-migration-incomplete"))
    }
    if (!inChat) OriginalLink(a.decision, actions)
}

/** One migration item: its readable label and source, the tools and targets it covers, and its own Allow / Do not allow. */
@Composable
private fun MigrationItemCard(item: ToolMigrationItem, choice: Boolean?, enabled: Boolean, choose: (Boolean) -> Unit) {
    val lang = LocalUiLanguage.current
    val lines = item.displayLines(lang)
    Column(Modifier.cardBlock().testTag("tool-migration-${item.id}"), verticalArrangement = Arrangement.spacedBy(6.dp)) {
        Text(migrationItemLabel(item.id, lang), color = Zig.strong, fontSize = 13.sp, lineHeight = 19.sp, fontWeight = FontWeight.SemiBold)
        ToolRow(sx("screens.tool.migration.source"), migrationSourceLabel(item.source, lang))
        ToolRow(sx("screens.tool.tool"), lines.tools)
        if (lines.resources.isNotEmpty()) ToolRow(sx("screens.tool.target"), lines.resources)
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            for ((label, value) in listOf(sx("screens.tool.migration.allow") to true, sx("screens.tool.migration.deny") to false)) {
                ChoiceButton(label, null, choice == value, enabled, Modifier.weight(1f), "tool-migration-choice") { choose(value) }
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
    Swapping(open, opens = open) { shown ->
        if (shown) ToolGrantSheet(decisionId, proposal, online, load, revoke)
        else CardLink(sx("screens.tool.manage"), Modifier.testTag("tool-manage"), enabled = online) { open = true }
    }
}

@Composable
private fun ToolGrantSheet(decisionId: String, proposal: ToolGrantProposal, online: Boolean, load: suspend (String, ToolGrantProposal) -> ToolGrantLookup, revoke: suspend (String, String, String, Int) -> ToolGrantRevokeResult) {
    // null while loading and after a failed read: a grant the app could not read again is never shown as active, nor as absent.
    var lookup by remember(decisionId) { mutableStateOf<ToolGrantLookup?>(null) }
    var loaded by remember(decisionId) { mutableStateOf(false) }
    var busy by remember(decisionId) { mutableStateOf(false) }
    var message by remember(decisionId) { mutableStateOf<String?>(null) }
    var failure by remember(decisionId) { mutableStateOf<String?>(null) }
    var reload by remember(decisionId) { mutableStateOf(0) }
    val scope = rememberCoroutineScope()
    val lang = LocalUiLanguage.current
    LaunchedEffect(decisionId, reload) {
        loaded = false
        lookup = null
        failure = null
        runCatching { kotlinx.coroutines.withContext(kotlinx.coroutines.Dispatchers.IO) { load(decisionId, proposal) } }
            .onSuccess { lookup = it }
            .onFailure { failure = sl(lang, "screens.tool.loadFailed", "error" to (it as? dev.zigmini.core.GatewayException).let { e -> toolErrorText(e?.status, e?.error, lang) }) }
        loaded = true
    }
    Column(Modifier.cardBlock().testTag("tool-manage-sheet"), verticalArrangement = Arrangement.spacedBy(6.dp)) {
        message?.let { Text(it, color = Zig.text, fontSize = 13.sp, lineHeight = 19.sp, style = DecisionParagraphStyle, modifier = Modifier.semantics { liveRegion = LiveRegionMode.Polite }.testTag("tool-message")) }
        failure?.let { Text(it, color = Zig.text, fontSize = 13.sp, lineHeight = 19.sp, style = DecisionParagraphStyle, modifier = Modifier.semantics { liveRegion = LiveRegionMode.Polite }.testTag("tool-load-failed")) }
        when (val current = lookup) {
            null -> if (!loaded) QuietLine(sx("screens.loadingList"))
            is ToolGrantLookup.NoGrant -> QuietLine(sx("screens.tool.noGrant"), Modifier.testTag("tool-no-grant"))
            is ToolGrantLookup.Found -> {
                val grant = current.grant
                ToolRow(sx("screens.tool.tool"), toolDisplayName(grant.toolKey.originalName, lang))
                ToolRow(sx("screens.tool.target"), scopeText(grant.scope))
                PillButton(if (busy) sx("screens.tool.revoking") else sx("screens.tool.revoke"), ButtonKind.Stop, enabled = online && !busy,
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
