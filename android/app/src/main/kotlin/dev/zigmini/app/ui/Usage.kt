package dev.zigmini.app.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.sizeIn
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.selection.DisableSelection
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.ReadOnlyComposable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.geometry.RoundRect
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.PathOperation
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.layout.Layout
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Constraints
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.IntRect
import androidx.compose.ui.unit.IntSize
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.PopupPositionProvider
import dev.zigmini.app.switchBeside
import dev.zigmini.core.Usage
import dev.zigmini.core.UsageAccount
import dev.zigmini.core.UsageBar
import dev.zigmini.core.UsageCell
import dev.zigmini.core.UsageFailure
import dev.zigmini.core.UsageGap
import dev.zigmini.core.UsageLimit
import dev.zigmini.core.UsageNotice
import dev.zigmini.core.UsageProvider
import dev.zigmini.core.UsageSide
import dev.zigmini.core.UsageState
import dev.zigmini.core.UsageWindow
import dev.zigmini.core.stampOf
import dev.zigmini.core.strings.UsageStrings
import dev.zigmini.core.usageAccounts
import dev.zigmini.core.usageBarOf
import dev.zigmini.core.usageCellSaid
import dev.zigmini.core.usageGapOf
import dev.zigmini.core.usageHasReset
import dev.zigmini.core.usageLimitName
import dev.zigmini.core.usageLimits
import dev.zigmini.core.usageNextLook
import dev.zigmini.core.usageNoticeOf
import dev.zigmini.core.usagePaceText
import dev.zigmini.core.usageTimeSaid
import dev.zigmini.core.usageTimeText
import dev.zigmini.core.usageUntilReset
import dev.zigmini.core.usageValueText
import dev.zigmini.core.usageWindowName
import kotlinx.coroutines.delay
import kotlin.math.max
import kotlin.math.roundToInt

/*
 * The AI subscription usage (work 52664c6d): above the work status drawing, on the work page and in the side column of a
 * wide screen. One row for each limit with a place for each account of its provider, and in the place of the rows the
 * accounts of one provider with all their limits. The values and their rules are core Usage.kt, the same as the web page's
 * panel (web/usage.js). The panel asks the gateway nothing by itself: while it is seen it tells the model so, and the model
 * reads at most every ten minutes (core usageDue).
 *
 * A small control here keeps the size of the mockup: Compose takes a touch on 48dp around what is smaller, as the web page
 * gives such a control a touch area of 44px around it.
 */

/**
 * What the panel knows of the gateway in use. [supported] is null until the gateway answered once, and false for a gateway
 * that has no usage to give (404): the panel is then not there at all. [usage] is the last good answer, which stays on
 * screen through a read that [failure] ended. [changes] counts how often the accounts changed on the gateway: with each change the
 * seen panel asks at once.
 */
data class UsageView(
    val supported: Boolean? = null, val usage: Usage? = null, val loading: Boolean = false, val failure: UsageFailure? = null, val changes: Int = 0,
)

/** The panel after an answer; null is the answer of a gateway without the usage. */
internal fun UsageView.afterAnswer(answer: Usage?): UsageView =
    if (answer == null) UsageView(supported = false) else UsageView(supported = true, usage = answer, changes = changes)

/** The panel after a read that gave nothing: the last good values stay. */
internal fun UsageView.afterFailure(failure: UsageFailure): UsageView = copy(loading = false, failure = failure)

/** The panel after the accounts changed: the numbers it shows may be others now, and a read that ran is no longer waited for. */
internal fun UsageView.afterChange(): UsageView = copy(loading = false, changes = changes + 1)

/** How often the seen panel looks at the clock: the time a limit has left ages on screen, and the model is told that the panel is seen. */
private const val LOOK_MS = 30_000L

/** The accounts that share one line of a row; more stand on the next line, in the same places. */
private const val ACCOUNTS_IN_LINE = 5

/** The rows are no wider than this on a wide work page. */
private val PANEL_MAX = 480.dp
private val TOOLS_HEIGHT = 28.dp
private val MARK_WIDTH = 2.dp
/** How far the point of a bubble stands out of its card, and half of how wide it is there. */
private val POINT_HEIGHT = 6.dp
private val PAGE_PADDING = PaddingValues(horizontal = 18.dp, vertical = 12.dp)
/** Above the first line of the side column and of its strip, so that the button of both stands at one height. */
internal val SIDE_TOP = 8.dp
private val COLUMN_PADDING = PaddingValues(start = 16.dp, top = SIDE_TOP, end = 16.dp, bottom = 10.dp)
private val SMALL_PADDING = PaddingValues(horizontal = 8.dp, vertical = 3.dp)

/**
 * Whether the gateway in use has a panel to show: its values, or why there are none. The first read of a gateway shows nothing yet, so the panel
 * comes once, with what the read brought, and never for a gateway that turns out to have no usage (improvement 999).
 */
internal fun usagePanelShown(view: UsageView): Boolean = view.supported != false && (view.usage != null || view.failure != null)

/**
 * The time of [clock], taken again every [LOOK_MS] while the screen is started, and at the moment a limit of [view] resets and is read anew. With each look
 * the model hears that the usage is seen ([AppActions.readUsage]) and reads it when a read is due; in the background neither happens.
 */
@Composable
internal fun rememberUsageLook(online: Boolean, view: UsageView, actions: AppActions, clock: () -> Long = System::currentTimeMillis): Long {
    val seen = screenStarted()
    var now by remember { mutableLongStateOf(clock()) }
    val look by rememberUpdatedState { actions.readUsage(false) }
    // A new connection and a change of the accounts ask at once: the model reads then without waiting for the ten minutes.
    LaunchedEffect(seen, online, view.changes, view.usage) {
        if (!seen) return@LaunchedEffect
        while (true) {
            now = clock()
            look()
            delay(minOf(LOOK_MS, usageNextLook(view.usage, now)?.let { it - now } ?: LOOK_MS))
        }
    }
    return now
}

/**
 * The usage of [view] with the [side] this device chose. [compact] is the side column of the unfolded mockup, with closer
 * rows, and [foldRoom] the room for the button of that column at the end of the head. The panel asks for the usage while it is
 * seen ([rememberUsageLook]), also before there is anything to show.
 *
 * It never pushes away at one stroke what stands under it (improvement 999). It unfolds when the first read has ended and folds away
 * when another gateway is chosen. Values that come after a failed read unfold under the head while the words about it fold away.
 * New values take the place of the old ones without a move.
 */
@Composable
internal fun UsagePanel(
    view: UsageView, side: UsageSide, online: Boolean, actions: AppActions, modifier: Modifier = Modifier,
    compact: Boolean = false, clock: () -> Long = System::currentTimeMillis, foldRoom: Dp = 0.dp,
) {
    val now = rememberUsageLook(online, view, actions, clock)
    val shown = usagePanelShown(view)
    val seen = lastWhile(shown, view)
    Unfolding(shown) {
        val usage = seen.usage
        val notice = usageNoticeOf(usage, seen.loading, seen.failure)
        val word = lastWhile(notice != null, notice)
        val values = lastWhile(usage != null, usage)
        var picked by rememberSaveable { mutableStateOf<UsageProvider?>(null) }
        // The accounts of a provider that has none any more give their place back to the rows. What folds away keeps its look, and the next gateway begins
        // with the rows, also when it answers before that is over.
        val details = lastWhile(shown, picked?.takeIf { provider -> values != null && usageAccounts(values, provider).isNotEmpty() })
        LaunchedEffect(shown) { if (!shown) picked = null }
        val gap = if (compact) 4.dp else 9.dp
        Column(modifier.fillMaxWidth().testTag("usage-panel")) {
            Column(Modifier.widthIn(max = PANEL_MAX).fillMaxWidth().padding(if (compact) COLUMN_PADDING else PAGE_PADDING)) {
                UsageHead(side, actions.setUsageSide, foldRoom)
                Unfolding(notice != null, gap) { if (word != null) UsageNoticeLine(word, usage, seen.loading, now, actions) }
                Unfolding(usage != null, gap) {
                    if (values != null) {
                        Swapping(details, opens = details != null) { provider ->
                            if (provider != null) UsageDetails(values, provider, side, now, actions) { picked = null }
                            else UsageRows(values, side, now, compact, actions) { picked = it }
                        }
                    }
                }
            }
            Box(Modifier.fillMaxWidth().height(1.dp).background(Zig.line))
        }
    }
}

/**
 * The title and the switch of the side. In the side column they leave [foldRoom] at the right end of the first line, as high as it is wide, for the button
 * that stands there whatever the language and the size of the text (ui/SideColumn.kt). A switch that has no room beside the title goes under it
 * (Pages.kt switchBeside).
 */
@Composable
private fun UsageHead(side: UsageSide, choose: (UsageSide) -> Unit, foldRoom: Dp) {
    Layout(
        content = {
            Text(
                tr(UsageStrings, "usage.title"), color = Zig.strong, fontSize = 15.sp, lineHeight = 21.sp, letterSpacing = (-0.3).sp, fontWeight = FontWeight.ExtraBold,
                modifier = Modifier.semantics { heading() }.testTag("usage-title"),
            )
            SideSwitch(side, choose)
        },
        modifier = Modifier.fillMaxWidth(),
    ) { parts, constraints ->
        val width = constraints.maxWidth
        val gap = 10.dp.roundToPx()
        val room = foldRoom.roundToPx()
        val switch = parts[1].measure(Constraints(maxWidth = width))
        val end = if (room == 0) width else (width - room - gap).coerceAtLeast(0)
        val beside = switchBeside(end, parts[0].maxIntrinsicWidth(Constraints.Infinity), switch.width, gap)
        val title = parts[0].measure(Constraints(maxWidth = end))
        // A title of more than one line grows down; the button and what stands beside it stay on the first one.
        val line = max(room, TOOLS_HEIGHT.roundToPx())
        val first = max(line, title.height)
        val under = first + 4.dp.roundToPx()
        layout(width, if (beside) first else under + switch.height) {
            title.place(0, ((line - title.height) / 2).coerceAtLeast(0))
            if (beside) switch.place(end - switch.width, (line - switch.height) / 2) else switch.place(0, under)
        }
    }
}

/** Used or left. Every value and every bar turns with it. */
@Composable
private fun SideSwitch(side: UsageSide, choose: (UsageSide) -> Unit) {
    val words = UsageSide.entries.map { SwitchWord(tr(UsageStrings, "usage.side.${it.wire}"), "usage-side-${it.wire}", it == side) { choose(it) } }
    WordSwitch(tr(UsageStrings, "usage.side"), words, Modifier.testTag("usage-side"))
}

/**
 * The words above the values, with what the user can do about them: read again, or open the model accounts to sign in. All of them have the height of a
 * button, so a press on Retry, which takes that button away while it reads, moves nothing.
 */
@Composable
private fun UsageNoticeLine(notice: UsageNotice, usage: Usage?, loading: Boolean, now: Long, actions: AppActions) {
    val lang = LocalUiLanguage.current
    val text = when (notice) {
        UsageNotice.Reading -> tr(UsageStrings, "usage.loading")
        UsageNotice.Failed -> tr(UsageStrings, "usage.failed")
        UsageNotice.Held -> tr(UsageStrings, "usage.held")
        UsageNotice.Kept -> usage?.readAt?.let { tr(UsageStrings, "usage.failed.kept", "time" to stampOf(it, now, lang)) } ?: tr(UsageStrings, "usage.failed")
        UsageNotice.Empty -> tr(UsageStrings, "usage.empty")
    }
    Row(Modifier.fillMaxWidth().heightIn(min = TOUCH_MIN).testTag("usage-notice"), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
        Text(
            text, color = if (notice == UsageNotice.Reading) Zig.muted else Zig.text, fontSize = 12.sp, lineHeight = 18.sp,
            modifier = Modifier.weight(1f).semantics { liveRegion = LiveRegionMode.Polite },
        )
        when (notice) {
            UsageNotice.Failed, UsageNotice.Kept ->
                PillButton(tr(UsageStrings, "usage.retry"), ButtonKind.Plain, enabled = !loading, modifier = Modifier.testTag("usage-retry"), singleLine = true) { actions.readUsage(true) }
            UsageNotice.Empty ->
                PillButton(tr(UsageStrings, "usage.empty.open"), ButtonKind.Plain, modifier = Modifier.testTag("usage-accounts"), singleLine = true) { actions.openAccounts() }
            UsageNotice.Reading, UsageNotice.Held -> Unit
        }
    }
}

@Composable
private fun UsageRows(usage: Usage, side: UsageSide, now: Long, compact: Boolean, actions: AppActions, showDetails: (UsageProvider) -> Unit) {
    val limits = remember(usage) { usageLimits(usage) }
    Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(if (compact) 4.dp else 6.dp)) {
        for (limit in limits) LimitRow(limit, side, now, compact, actions) { showDetails(limit.provider) }
    }
}

/** One limit: its name with the side that shows, the way to the accounts of its provider, and a place for each of those accounts. */
@Composable
private fun LimitRow(limit: UsageLimit, side: UsageSide, now: Long, compact: Boolean, actions: AppActions, showDetails: () -> Unit) {
    val name = usageLimitName(limit, LocalUiLanguage.current)
    val count = if (limit.accounts == 1) tr(UsageStrings, "usage.accounts.one") else tr(UsageStrings, "usage.accounts", "count" to limit.accounts.toString())
    val more = "$count · ${tr(UsageStrings, "usage.details")}"
    val said = "$name: $more"
    val color = providerColor(limit.provider)
    val columns = minOf(limit.cells.size, ACCOUNTS_IN_LINE)
    Column(Modifier.fillMaxWidth().testTag("usage-limit"), verticalArrangement = Arrangement.spacedBy(if (compact) 1.dp else 2.dp)) {
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            Row(Modifier.weight(1f), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                // On a narrow screen the side gives way first: the switch above says it too, and the name tells one limit from another.
                Text(
                    name, color = Zig.text, fontSize = 12.sp, lineHeight = 17.sp, fontWeight = FontWeight.Bold, maxLines = 1, overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.semantics { heading() },
                )
                Text(
                    tr(UsageStrings, "usage.side.${side.wire}"), color = Zig.muted, fontSize = 12.sp, lineHeight = 17.sp, fontWeight = FontWeight.SemiBold, maxLines = 1,
                    overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f, fill = false),
                )
            }
            // TalkBack hears the name of the row with the press; the words on screen are its picture.
            DisableSelection {
                Row(
                    Modifier.testTag("usage-details-${limit.provider.wire}").pressable(6.dp, onClick = showDetails).semantics { contentDescription = said }
                        .heightIn(min = 24.dp).padding(horizontal = 5.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(4.dp),
                ) {
                    Text(more, color = Zig.muted, fontSize = 12.sp, lineHeight = 17.sp, fontWeight = FontWeight.SemiBold, maxLines = 1, modifier = Modifier.clearAndSetSemantics { })
                    Icon(ZigIcons.ChevronRight, contentDescription = null, tint = Zig.icon, modifier = Modifier.size(12.dp))
                }
            }
        }
        // Four and five accounts stand closer, as in the mockup.
        val gap = if (columns > 3) 10.dp else 14.dp
        for (line in limit.cells.chunked(ACCOUNTS_IN_LINE)) {
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(gap)) {
                for (cell in line) {
                    // In every row but the weekly one an account without that limit keeps its place empty: the weekly row already says why.
                    if (limit.isEmpty(cell)) Spacer(Modifier.weight(1f)) else AccountCell(cell, side, now, color, actions, Modifier.weight(1f))
                }
                repeat(columns - line.size) { Spacer(Modifier.weight(1f)) }
            }
        }
    }
}

/**
 * One account's place in a row: its number in the provider's colour, the percent, the bar and the time to the reset. TalkBack
 * hears one sentence instead of the picture (core usageCellSaid). The bar with its mark, and the button of an account that must
 * sign in again, stay controls of their own.
 */
@Composable
private fun AccountCell(cell: UsageCell, side: UsageSide, now: Long, color: Color, actions: AppActions, modifier: Modifier) {
    val lang = LocalUiLanguage.current
    val account = cell.account
    val window = cell.window
    val gap = usageGapOf(account, window)
    val reset = gap == null && window != null && usageHasReset(window, now)
    val bar = if (gap == null && window != null && !reset) usageBarOf(window, side, now) else null
    val said = usageCellSaid(cell, side, now, lang)
    Column(modifier) {
        Column(Modifier.fillMaxWidth().testTag("usage-cell").semantics { contentDescription = said }) {
            Row(Modifier.heightIn(min = 19.dp).clearAndSetSemantics { }, verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(5.dp)) {
                AccountNumber(account.number, color)
                // Five accounts on a narrow screen leave it a little less than its width: it then reaches into the gap to the next account.
                if (bar != null) Text(
                    "${bar.percent}%", color = Zig.strong, fontSize = 13.sp, lineHeight = 19.sp, fontWeight = FontWeight.ExtraBold,
                    maxLines = 1, softWrap = false, overflow = TextOverflow.Visible,
                )
            }
            UsageBarLine(bar, side, color)
            if (bar != null && window != null) {
                val until = usageUntilReset(window, now)
                val readAt = account.readAt
                Text(
                    until?.let(::usageTimeText).orEmpty(), color = Zig.strong, fontSize = 12.sp, lineHeight = 17.sp, fontWeight = FontWeight.Bold,
                    maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.clearAndSetSemantics { },
                )
                if (account.state == UsageState.Stale && readAt != null) {
                    Text(
                        tr(UsageStrings, "usage.asOf", "time" to stampOf(readAt, now, lang)), color = Zig.muted, fontSize = 12.sp, lineHeight = 17.sp,
                        modifier = Modifier.clearAndSetSemantics { },
                    )
                }
            } else if (gap != UsageGap.SignIn) {
                Text(
                    tr(UsageStrings, if (reset) "usage.state.reset" else if (gap == UsageGap.Failed) "usage.state.failed" else "usage.state.none"),
                    color = Zig.muted, fontSize = 12.sp, lineHeight = 17.sp, fontWeight = FontWeight.SemiBold, modifier = Modifier.clearAndSetSemantics { },
                )
            }
        }
        if (gap == UsageGap.SignIn) SignInButton(account.number, actions.openAccounts)
    }
}

/** The number of an account among the accounts of its provider, on the provider's colour. */
@Composable
private fun AccountNumber(number: Int, color: Color) {
    Box(
        Modifier.sizeIn(minWidth = 16.dp, minHeight = 16.dp).background(color, RoundedCornerShape(5.dp)).padding(horizontal = 3.dp),
        contentAlignment = Alignment.Center,
    ) { Text(number.toString(), color = Zig.strong, fontSize = 12.sp, lineHeight = 16.sp, fontWeight = FontWeight.Bold, maxLines = 1) }
}

/** The way to the model accounts for an account that must sign in again; TalkBack hears which account. */
@Composable
private fun SignInButton(number: Int, onClick: () -> Unit) {
    val label = tr(UsageStrings, "usage.signIn.label", "number" to number.toString())
    GlassButton(
        ButtonKind.Plain, onClick, Modifier.semantics { contentDescription = label }.testTag("usage-signin"),
        corner = 7.dp, padding = SMALL_PADDING, height = 24.dp,
    ) {
        Text(
            tr(UsageStrings, "usage.signIn"), color = Zig.accentInk, fontSize = 12.sp, lineHeight = 17.sp, fontWeight = FontWeight.Bold,
            maxLines = 1, overflow = TextOverflow.Ellipsis,
        )
    }
}

/**
 * The bar: the track, on it what is used or left in the provider's [color], and across both the mark of an even pace. An
 * account without a value has the track alone. The mark is too thin to press, so a press anywhere on its bar opens the bubble
 * that tells which use it suggests ([PaceBubble]); a bar without a mark takes no press.
 */
@Composable
private fun UsageBarLine(bar: UsageBar?, side: UsageSide, color: Color) {
    val track = Zig.track
    val mark = Zig.pace
    val suggested = bar?.pace
    val words = suggested?.let { usagePaceText(it, side, LocalUiLanguage.current) }
    var open by remember(words == null) { mutableStateOf(false) }
    val press = if (words == null) Modifier else Modifier.pressable(4.dp) { open = true }.semantics { contentDescription = words }.testTag("usage-bar")
    Box(
        Modifier.fillMaxWidth().height(12.dp).then(press).drawBehind {
            val top = 3.dp.toPx()
            val line = 6.dp.toPx()
            val round = CornerRadius(3.dp.toPx())
            drawRoundRect(track, Offset(0f, top), Size(size.width, line), round)
            if (bar == null) return@drawBehind
            if (bar.percent > 0) drawRoundRect(color, Offset(0f, top), Size(size.width * bar.percent / 100f, line), round)
            val pace = bar.pace ?: return@drawBehind
            val wide = MARK_WIDTH.toPx()
            drawRoundRect(mark, Offset(markAt(pace, size.width, wide), 0f), Size(wide, size.height), CornerRadius(1.dp.toPx()))
        },
    ) {
        if (suggested != null && words != null) PaceBubble(open, words, suggested) { open = false }
    }
}

/** The left edge of the line of a mark at [pace] percent, [wide] px wide, on a bar of [width] px: at 0 and 100 it stays whole. */
internal fun markAt(pace: Double, width: Float, wide: Float): Float =
    (width * pace.toFloat() / 100f - wide / 2).coerceIn(0f, (width - wide).coerceAtLeast(0f))

/** Where a bubble stands in the window, how far from its left edge its point is, and whether it stands [above] what it points at. */
internal data class BubblePlace(val at: IntOffset, val point: Int, val above: Boolean)

/**
 * The place of a bubble of [size] about the [mark] of [bar], all in px of the [window]: [gap] under the bar, or above it where the
 * window ends too early. Its middle stands on the mark where it keeps [margin] to both sides of the window; its point always does.
 */
internal fun bubblePlace(bar: IntRect, mark: Int, size: IntSize, window: IntSize, gap: Int, margin: Int): BubblePlace {
    val x = (mark - size.width / 2).coerceAtMost(window.width - margin - size.width).coerceAtLeast(margin)
    val above = bar.bottom + gap + size.height > window.height && bar.top - gap - size.height >= 0
    return BubblePlace(IntOffset(x, if (above) bar.top - gap - size.height else bar.bottom + gap), mark - x, above)
}

/**
 * What the mark at [pace] suggests: [words] in the bubble of the send modes (ui/SendModes.kt), with a point that reaches the mark. Like
 * the clip's menu it is a window of its own, so a press anywhere, a swipe or Back closes it and does nothing else.
 */
@Composable
private fun PaceBubble(open: Boolean, words: String, pace: Double, close: () -> Unit) {
    // Its window stays until it has glided shut, and lets the page have the keys at once.
    val glide = rememberGlide(open)
    if (!glide.there()) return
    val density = LocalDensity.current
    var place by remember { mutableStateOf<BubblePlace?>(null) }
    val stand = remember(pace, density) {
        object : PopupPositionProvider {
            override fun calculatePosition(anchorBounds: IntRect, windowSize: IntSize, layoutDirection: LayoutDirection, popupContentSize: IntSize): IntOffset = with(density) {
                val wide = MARK_WIDTH.toPx()
                val mark = anchorBounds.left + (markAt(pace, anchorBounds.width.toFloat(), wide) + wide / 2).roundToInt()
                bubblePlace(anchorBounds, mark, popupContentSize, windowSize, gap = 2.dp.roundToPx(), margin = 8.dp.roundToPx()).also { place = it }.at
            }
        }
    }
    val ground = Zig.pop
    val line = Zig.neutral
    val press = remember { MutableInteractionSource() }
    ZigPopup(stand, open, close) {
        Text(
            words, color = Zig.text, fontSize = 13.sp, lineHeight = 19.sp,
            modifier = Modifier.floats(glide).widthIn(max = 300.dp).drawBehind { place?.let { drawBubble(it, ground, line) } }
                .clickable(interactionSource = press, indication = null, onClick = close)
                .padding(horizontal = 10.dp, vertical = 10.dp + POINT_HEIGHT).semantics { liveRegion = LiveRegionMode.Polite }.testTag("usage-pace-bubble"),
        )
    }
}

/** The card of a bubble with 6dp corners and a line around it. Over and under the card is room for its point, of which [place] uses one. */
private fun DrawScope.drawBubble(place: BubblePlace, ground: Color, line: Color) {
    val thin = 1.dp.toPx()
    val half = thin / 2
    val high = POINT_HEIGHT.toPx()
    val corner = 6.dp.toPx()
    val card = Rect(half, high, size.width - half, size.height - high)
    val foot = place.point.toFloat().coerceIn(card.left + corner + high, card.right - corner - high)
    val point = Path().apply {
        val edge = if (place.above) card.bottom else card.top
        moveTo(foot - high, edge)
        lineTo(place.point.toFloat(), if (place.above) size.height - half else half)
        lineTo(foot + high, edge)
        close()
    }
    val outline = Path.combine(PathOperation.Union, Path().apply { addRoundRect(RoundRect(card, CornerRadius(corner))) }, point)
    drawPath(outline, ground)
    drawPath(outline, line, style = Stroke(thin))
}

/** The accounts of one provider with all their limits, in the place of the rows, under a way back to them. */
@Composable
private fun UsageDetails(usage: Usage, provider: UsageProvider, side: UsageSide, now: Long, actions: AppActions, back: () -> Unit) {
    val backLabel = tr(UsageStrings, "usage.back.label")
    Column(Modifier.fillMaxWidth().testTag("usage-details"), verticalArrangement = Arrangement.spacedBy(10.dp)) {
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            GlassButton(
                ButtonKind.Plain, back, Modifier.semantics { contentDescription = backLabel }.testTag("usage-back"),
                padding = SMALL_PADDING, height = TOOLS_HEIGHT,
            ) {
                Icon(ZigIcons.ChevronLeft, contentDescription = null, tint = Zig.icon, modifier = Modifier.size(14.dp))
                Text(tr(UsageStrings, "usage.back"), fontSize = 12.sp, lineHeight = 17.sp, fontWeight = FontWeight.SemiBold, maxLines = 1, modifier = Modifier.padding(start = 4.dp))
            }
            Text(
                tr(UsageStrings, "usage.details.title", "provider" to provider.title), color = Zig.strong, fontSize = 13.sp, lineHeight = 19.sp,
                fontWeight = FontWeight.ExtraBold, modifier = Modifier.weight(1f).semantics { heading() },
            )
        }
        usageAccounts(usage, provider).forEachIndexed { index, account ->
            if (index > 0) Box(Modifier.fillMaxWidth().height(1.dp).background(Zig.line))
            AccountLimits(account, side, now, actions)
        }
    }
}

/** One account of the details: its number and name, why it shows no value or how old its values are, and each of its limits. */
@Composable
private fun AccountLimits(account: UsageAccount, side: UsageSide, now: Long, actions: AppActions) {
    val lang = LocalUiLanguage.current
    val color = providerColor(account.provider)
    val gap = usageGapOf(account, account.windows.firstOrNull())
    val readAt = account.readAt
    val numberSaid = tr(UsageStrings, "usage.account", "number" to account.number.toString())
    Column(Modifier.fillMaxWidth().testTag("usage-account"), verticalArrangement = Arrangement.spacedBy(6.dp)) {
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            Box(Modifier.clearAndSetSemantics { contentDescription = numberSaid }) { AccountNumber(account.number, color) }
            Text(account.name, color = Zig.strong, fontSize = 13.sp, lineHeight = 19.sp, fontWeight = FontWeight.Bold, modifier = Modifier.weight(1f))
            if (account.pinned) {
                Text(
                    tr(UsageStrings, "usage.pinned"), color = Zig.text, fontSize = 12.sp, lineHeight = 17.sp, fontWeight = FontWeight.SemiBold, maxLines = 1,
                    modifier = Modifier.background(Zig.chip, RoundedCornerShape(8.dp)).padding(horizontal = 7.dp, vertical = 1.dp),
                )
            }
        }
        if (gap != null) {
            Text(tr(UsageStrings, gap.note), color = Zig.text, fontSize = 12.sp, lineHeight = 18.sp)
        } else if (account.state == UsageState.Stale && readAt != null) {
            Text(tr(UsageStrings, "usage.note.stale", "time" to stampOf(readAt, now, lang)), color = Zig.text, fontSize = 12.sp, lineHeight = 18.sp)
        }
        if (gap == UsageGap.SignIn) SignInButton(account.number, actions.openAccounts)
        for (window in account.windows) WindowLine(window, side, now, color)
        if (account.state == UsageState.Ok && readAt != null) {
            Text(tr(UsageStrings, "usage.readAt", "time" to stampOf(readAt, now, lang)), color = Zig.muted, fontSize = 12.sp, lineHeight = 17.sp)
        }
    }
}

/** One limit of an account in the details: its name and value in words, the bar, and when it resets. */
@Composable
private fun WindowLine(window: UsageWindow, side: UsageSide, now: Long, color: Color) {
    val lang = LocalUiLanguage.current
    val bar = if (usageHasReset(window, now)) null else usageBarOf(window, side, now)
    val until = usageUntilReset(window, now)
    val resetsAt = window.resetsAt
    val reset = if (until == null || resetsAt == null) tr(UsageStrings, "usage.noReset")
        else if (bar == null) tr(UsageStrings, "usage.note.reset")
        else tr(UsageStrings, "usage.resetLine", "time" to usageTimeSaid(until, lang), "date" to stampOf(resetsAt, now, lang))
    Column(Modifier.fillMaxWidth().testTag("usage-window")) {
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Text(usageWindowName(window, lang), color = Zig.text, fontSize = 12.sp, lineHeight = 17.sp, fontWeight = FontWeight.Bold, modifier = Modifier.weight(1f))
            if (bar == null) Text(tr(UsageStrings, "usage.state.reset"), color = Zig.muted, fontSize = 12.sp, lineHeight = 17.sp, fontWeight = FontWeight.SemiBold, maxLines = 1)
            else Text(usageValueText(bar.percent, side, lang), color = Zig.strong, fontSize = 12.sp, lineHeight = 17.sp, fontWeight = FontWeight.ExtraBold, maxLines = 1)
        }
        UsageBarLine(bar, side, color)
        Text(reset, color = Zig.muted, fontSize = 12.sp, lineHeight = 17.sp)
    }
}

@Composable
@ReadOnlyComposable
private fun providerColor(provider: UsageProvider): Color = when (provider) {
    UsageProvider.Claude -> Zig.claude
    UsageProvider.ChatGpt -> Zig.chatgpt
}
