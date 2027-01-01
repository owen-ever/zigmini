package dev.zigmini.app.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.wrapContentWidth
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.selection.DisableSelection
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshotFlow
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.ColorFilter
import androidx.compose.ui.graphics.drawscope.translate
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.graphics.vector.rememberVectorPainter
import androidx.compose.ui.layout.Layout
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.SemanticsPropertyReceiver
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.collapse
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.expand
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.Constraints
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.lerp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.zIndex
import dev.zigmini.app.SideLook
import dev.zigmini.app.UiState
import dev.zigmini.core.GatewaySocket
import dev.zigmini.core.Usage
import dev.zigmini.core.UsageReached
import dev.zigmini.core.strings.UsageStrings
import dev.zigmini.core.usageProviderOf
import dev.zigmini.core.usageReachedOf
import dev.zigmini.core.usageReachedSaid
import dev.zigmini.core.usageSummaryOf
import dev.zigmini.core.usageSummarySaid
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.filterNotNull
import kotlinx.coroutines.flow.first
import java.time.Instant
import java.time.ZoneId

/*
 * What stands at the right of the chat and the inbox on an unfolded phone (work 52664c6d; Pages.kt sideLookOf says when): the
 * column with the usage and the work status drawing, or the strip with their two numbers, which gives the chat the room of the
 * column. The fold is the web page's (web/pages.js fold, web/insight.js createStrip). The web's strip has a third number, the
 * items to check: the column of the app has no such part, and the rail shows that count at the inbox.
 */

/** A part of the column that a number of the strip leads to. */
private enum class SidePart { Usage, Work }

/** At 800dp the column leaves the chat 360dp, as in the unfolded mockup, and the strip leaves it 652dp. */
private val COLUMN_WIDTH = 364.dp
private val STRIP_WIDTH = 72.dp
private val STRIP_GAP = 12.dp
private val TILE_CORNER = 12.dp
/** The mark of a tile, and how far it stays from the two edges of its corner: so it begins where the icon in the middle ends. */
private val MARK_SIZE = 14.dp
private val MARK_INSET = 3.dp

/**
 * The side of a page in its [look]. A number of the strip unfolds the column and puts its part on screen. The button that was
 * pressed is gone after a fold, so the keyboard's focus goes to the one that undoes it.
 *
 * It glides from one look to the other (ui/Motion.kt). The page beside it takes its new width at once, so the lines of the chat break
 * one time and not on every frame. Column and strip stay where they are and only the left edge moves, like a curtain before the
 * column: over the page when it closes, over the free ground when it opens. The one that comes lies on top, so a press
 * reaches it at once. The two fade into each other only near the strip's end of the way: earlier, the pale strip showed as a grey
 * band on the dark drawing. The two buttons stand at one place, so none jumps.
 */
@Composable
internal fun PageSide(look: SideLook, state: UiState, actions: AppActions) {
    // Another page is no fold: the side is there, or it is not.
    if (look == SideLook.None) return
    val folded = look == SideLook.Strip
    val undo = remember { FocusRequester() }
    val idle = remember { FocusRequester() }
    var turned by remember { mutableStateOf(false) }
    var sought by remember { mutableStateOf<SidePart?>(null) }
    val glide = rememberGlide(open = !folded)
    val line = Zig.line
    Layout(
        content = {
            Box(
                Modifier.drawBehind { drawRect(line, Offset(-1.dp.toPx(), 0f), Size(1.dp.toPx(), size.height)) }.clipToBounds().background(Zig.bg).testTag("side"),
                contentAlignment = Alignment.TopEnd,
            ) {
                if (glide.there()) {
                    Box(
                        Modifier.zIndex(if (folded) 0f else 1f).wrapContentWidth(Alignment.End, unbounded = true)
                            .graphicsLayer { alpha = columnFade(glide.shown) }.background(Zig.bg).leaving(folded),
                    ) {
                        CopyOnSelect(pane = true) {
                            SideColumn(state, actions, if (folded) idle else undo, sought, found = { sought = null }) {
                                turned = true
                                actions.setSideFolded(true)
                            }
                        }
                    }
                }
                if (!glide.arrived()) {
                    Box(
                        Modifier.zIndex(if (folded) 1f else 0f).graphicsLayer { alpha = if (folded) 1f - columnFade(glide.shown) else 1f }.leaving(!folded),
                    ) {
                        SideStrip(state, actions, if (folded) undo else idle) { part ->
                            turned = true
                            sought = part
                            actions.setSideFolded(false)
                        }
                    }
                }
            }
        },
        modifier = Modifier.fillMaxHeight(),
    ) { parts, constraints ->
        val shown = lerp(STRIP_WIDTH, COLUMN_WIDTH, glide.shown).roundToPx()
        val taken = (if (folded) STRIP_WIDTH else COLUMN_WIDTH).roundToPx()
        val side = parts.single().measure(Constraints.fixed(shown, constraints.maxHeight))
        layout(taken, constraints.maxHeight) { side.place(taken - shown, 0) }
    }
    LaunchedEffect(look) {
        if (turned) undo.requestFocus()
        turned = false
    }
}

@Composable
private fun SideColumn(state: UiState, actions: AppActions, undo: FocusRequester, sought: SidePart?, found: () -> Unit, fold: () -> Unit) {
    val scroll = rememberScrollState()
    // Where the drawing begins: the height of what stands above it, known once that is measured.
    var workTop by remember { mutableStateOf<Int?>(null) }
    LaunchedEffect(sought) {
        if (sought == null) return@LaunchedEffect
        // Not read by the column itself: it would be composed anew on every frame while the usage unfolds.
        val top = snapshotFlow { workTop }.filterNotNull().first()
        scroll.scrollTo(if (sought == SidePart.Work) top else 0)
        found()
    }
    Column(Modifier.width(COLUMN_WIDTH).fillMaxHeight().keepsPlace(scroll) { workTop ?: 0 }.verticalScroll(scroll).testTag("side-column")) {
        Box(Modifier.fillMaxWidth().onSizeChanged { workTop = it.height }) {
            // One button for the head of the usage and for a gateway that has none: it stands still while the usage unfolds behind it, and no press on it
            // is lost. The strip has its button in its middle; this one moves the 2dp to that place, so a press opens and closes at one spot.
            Box(Modifier.zIndex(1f).align(Alignment.TopEnd).padding(top = SIDE_TOP, end = 16.dp).offset(x = 2.dp)) {
                SideButton(ZigIcons.PanelRightClose, tr(UsageStrings, "usage.fold.label"), "side-fold", undo, { collapse { fold(); true } }, fold)
            }
            UsagePanel(state.usage, state.usageSide, state.connection == GatewaySocket.State.OPEN, actions, compact = true, foldRoom = TOUCH_MIN)
        }
        GatewayWorkStatus(state, actions)
    }
}

/**
 * The button that folds the column and the one that unfolds it: an icon alone on the glass. Both are this one, so they have one size
 * and one shape and nothing seems to change but the arrow. [turn] tells TalkBack which of the two it is.
 */
@Composable
private fun SideButton(icon: ImageVector, label: String, tag: String, undo: FocusRequester, turn: SemanticsPropertyReceiver.() -> Unit, onClick: () -> Unit) {
    GlassButton(
        ButtonKind.Plain, onClick,
        Modifier.focusRequester(undo).semantics {
            contentDescription = label
            turn()
        }.testTag(tag),
        corner = 11.dp, padding = PaddingValues(0.dp), height = 40.dp,
    ) { Icon(icon, contentDescription = null, modifier = Modifier.size(18.dp)) }
}

/** The folded column: the button that unfolds it, and under it a number for each part. It draws no work status, so nothing of it moves. */
@Composable
private fun SideStrip(state: UiState, actions: AppActions, undo: FocusRequester, unfold: (SidePart?) -> Unit) {
    val lang = LocalUiLanguage.current
    // The number needs the usage like the panel does.
    val now = rememberUsageLook(state.connection == GatewaySocket.State.OPEN, state.usage.changes, actions)
    val shown = usagePanelShown(state.usage)
    val usage = lastWhile(shown, state.usage).usage
    Column(
        Modifier.width(STRIP_WIDTH).fillMaxHeight().verticalScroll(rememberScrollState()).padding(start = 10.dp, top = SIDE_TOP, end = 10.dp, bottom = 20.dp).testTag("side-strip"),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        SideButton(ZigIcons.PanelRightOpen, tr(UsageStrings, "strip.unfold"), "side-unfold", undo, { expand { unfold(null); true } }) { unfold(null) }
        Unfolding(shown, gap = STRIP_GAP) {
            val summary = usageSummaryOf(usage, usageProviderOf(state.models?.current?.provider), state.usageSide)
            val reached = rememberReached(usage, now)
            val said = usageSummarySaid(summary, state.usageSide, lang)
            StripTile(
                ZigIcons.ChartNoAxesColumnIncreasing, tr(UsageStrings, "strip.usage"), summary?.let { "${it.percent}%" } ?: "-",
                if (reached.isEmpty()) said else "$said. ${usageReachedSaid(reached, now, lang, ZoneId.systemDefault())}", "side-usage", marked = reached.isNotEmpty(),
            ) { unfold(SidePart.Usage) }
        }
        Spacer(Modifier.height(STRIP_GAP))
        val works = state.workStatus?.slots.orEmpty().count { it != null }.toString()
        StripTile(ZigIcons.Activity, tr(UsageStrings, "strip.works"), works, tr(UsageStrings, "strip.works.label", "count" to works), "side-works") { unfold(SidePart.Work) }
    }
}

/**
 * The accounts at their 5-hour limit at [look], the last look at the clock. While there is one it waits for the nearest reset, so the mark goes at that
 * moment and not with the next look. What it waited for has passed then, even where the clock of the device is a little behind the wait.
 */
@Composable
private fun rememberReached(usage: Usage?, look: Long): List<UsageReached> {
    var passed by remember { mutableLongStateOf(0L) }
    val reached = usageReachedOf(usage, maxOf(look, passed))
    val next = reached.mapNotNull { it.resetsAt }.minOfOrNull { Instant.parse(it).toEpochMilli() }
    if (next != null) {
        LaunchedEffect(next) {
            delay(next - System.currentTimeMillis())
            passed = next
        }
    }
    return reached
}

/** A warning in the upper right corner of a tile. It is painted over the finished tile and is no part of its layout, so nothing moves when it comes and goes. */
@Composable
private fun Modifier.warned(): Modifier {
    val icon = rememberVectorPainter(ZigIcons.TriangleAlert)
    val tint = ColorFilter.tint(Zig.warn)
    return drawWithContent {
        drawContent()
        val side = MARK_SIZE.toPx()
        val inset = MARK_INSET.toPx()
        translate(size.width - side - inset, inset) { with(icon) { draw(Size(side, side), colorFilter = tint) } }
    }
}

/** A number of the strip under its icon and its name. TalkBack reads [said] instead of the three, and of a [marked] one what its mark means. */
@Composable
private fun StripTile(icon: ImageVector, label: String, value: String, said: String, tag: String, marked: Boolean = false, open: () -> Unit) {
    DisableSelection {
        Column(
            Modifier.fillMaxWidth().background(Zig.deep, RoundedCornerShape(TILE_CORNER)).pressable(TILE_CORNER, onClick = open)
                .semantics { contentDescription = said }.then(if (marked) Modifier.warned() else Modifier).padding(vertical = 8.dp).testTag(tag),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(3.dp),
        ) {
            Icon(icon, contentDescription = null, tint = Zig.text, modifier = Modifier.size(18.dp))
            Text(
                label, color = Zig.muted, fontSize = 12.sp, lineHeight = 17.sp, fontWeight = FontWeight.SemiBold, textAlign = TextAlign.Center,
                modifier = Modifier.clearAndSetSemantics { },
            )
            Text(value, color = Zig.strong, fontSize = 12.sp, lineHeight = 17.sp, fontWeight = FontWeight.Bold, modifier = Modifier.clearAndSetSemantics { })
        }
    }
}
