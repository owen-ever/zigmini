package dev.zigmini.app.ui

import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Icon
import androidx.compose.material3.LocalTextStyle
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.State
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.CacheDrawScope
import androidx.compose.ui.draw.DrawResult
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.draw.drawWithCache
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.geometry.RoundRect
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.PathFillType
import androidx.compose.ui.graphics.TransformOrigin
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.clipPath
import androidx.compose.ui.graphics.drawscope.rotate
import androidx.compose.ui.graphics.drawscope.scale
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.layout.layout
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.zigmini.core.SendMode
import dev.zigmini.core.strings.ScreensStrings
import kotlin.math.hypot
import kotlin.math.roundToInt

// Ultra send and Swarm send (improvement 696), after the approved web mockup (glass look; the pills come out while a draft
// is typed): two pills over the bottom end of the message area, right above the composer block, and the tag a sent message
// shows. Compose has no backdrop blur of its own and no library is added for one, so the glass is a dense translucent fill
// with a soft highlight, a light top edge and a thin inner line.

private const val PILL_DP = 44
private const val TOUCH_DP = 48
private const val PILL_GAP_DP = 10
/** Between two 48dp touch rows and under the lower one, so the 44dp pills show 10dp apart and 8dp above the composer block. */
private const val ROW_GAP_DP = PILL_DP + PILL_GAP_DP - TOUCH_DP
private const val ICON_DP = 18
/** The icon sits in the middle of the round drop that a pill starts as. */
private const val PILL_INSET_DP = (PILL_DP - ICON_DP) / 2
/** The send button's right edge: the composer's 12dp screen margin and its 6dp inner padding. */
private const val END_DP = 12 + 6
/** The mockup's `--from` and `--wait`: both pills leave the send button, the lower one first. */
private const val RISE_SWARM_DP = 46
private const val RISE_ULTRA_DP = 98
private const val WAIT_ULTRA_MS = 45
/** A pill starts as a drop of this scale and grows from its right edge. */
private const val DROP_SCALE = 0.55f
private const val RING_TURN_MS = 7_000

/** One pill's way out of the send button: a 420 ms rise, and the widening that starts 90 ms into it. The way back is faster. */
internal const val SEND_MODE_OPEN_MS = 510
internal const val SEND_MODE_CLOSE_MS = 180
private const val RISE_SPAN = 420f / SEND_MODE_OPEN_MS
private const val WIDEN_START = 90f / SEND_MODE_OPEN_MS
private const val FADE_SPAN = 90f / SEND_MODE_OPEN_MS
private const val LABEL_START = 230f / SEND_MODE_OPEN_MS
private const val LABEL_SPAN = 180f / SEND_MODE_OPEN_MS

/** How dense the glass is. With the sheen and the highlight over a fill, its label keeps 4.5:1 even over a white message. */
internal const val ULTRA_FILL_ALPHA = 0.92f
internal const val ULTRA_SHEEN_ALPHA = 0.12f
internal const val SWARM_TOP_ALPHA = 0.86f
internal const val SWARM_BOTTOM_ALPHA = 0.94f
internal const val SWARM_GLOW_ALPHA = 0.68f
internal const val GLASS_SPOT_ALPHA = 0.12f

/** The mockup's `--settle`: a move that runs a little past its end and comes to rest, as straight lines between these points. */
private val SETTLE_AT = floatArrayOf(0f, 0.07f, 0.20f, 0.32f, 0.43f, 0.54f, 0.66f, 0.82f, 1f)
private val SETTLE_TO = floatArrayOf(0f, 0.16f, 0.55f, 0.84f, 0.98f, 1.028f, 1.02f, 1.004f, 1f)

internal fun settle(fraction: Float): Float {
    val at = fraction.coerceIn(0f, 1f)
    var i = 1
    while (at > SETTLE_AT[i]) i++
    val from = SETTLE_AT[i - 1]
    return SETTLE_TO[i - 1] + (SETTLE_TO[i] - SETTLE_TO[i - 1]) * (at - from) / (SETTLE_AT[i] - from)
}

/**
 * How far a pill has risen and grown at [progress]: 0 at the send button, 1 at rest. One progress drives all of a pill
 * (this, [pillWiden], [pillFade], [pillLabel]), so a pill that turns back half way never jumps.
 */
internal fun pillRise(progress: Float): Float = settle(progress / RISE_SPAN)

/** How far the pill has widened from the round drop to its full width; the widening starts a little into the rise. */
internal fun pillWiden(progress: Float): Float = settle((progress - WIDEN_START) / RISE_SPAN)

/** The pill fades in at the very start of its way. */
internal fun pillFade(progress: Float): Float = (progress / FADE_SPAN).coerceIn(0f, 1f)

/** The name shows once the pill is wide enough for it. */
internal fun pillLabel(progress: Float): Float = ((progress - LABEL_START) / LABEL_SPAN).coerceIn(0f, 1f)

/** The height in dp that [count] pills take over the message area: each 44dp pill with the 10dp under it. */
internal fun sendModeStackDp(count: Int): Int = count * (PILL_DP + PILL_GAP_DP)

// The mockup's two icons on its 24 unit grid: a bolt, and a centre with six points around it.
private val UltraIcon = filledIcon(
    "send-ultra",
    "M4,14a1,1 0 0,1 -0.78,-1.63l9.9,-10.2a0.5,0.5 0 0,1 0.86,0.46l-1.92,6.02A1,1 0 0,0 13,10h7a1,1 0 0,1 0.78,1.63l-9.9,10.2a0.5,0.5 0 0,1 -0.86,-0.46l1.92,-6.02A1,1 0 0,0 11,14z",
)
private val SwarmIcon = filledIcon(
    "send-swarm",
    "M8.8,12a3.2,3.2 0 1,0 6.4,0a3.2,3.2 0 1,0 -6.4,0zM9.8,4a2.2,2.2 0 1,0 4.4,0a2.2,2.2 0 1,0 -4.4,0zM16.8,8a2.2,2.2 0 1,0 4.4,0a2.2,2.2 0 1,0 -4.4,0z" +
        "M16.8,16a2.2,2.2 0 1,0 4.4,0a2.2,2.2 0 1,0 -4.4,0zM9.8,20a2.2,2.2 0 1,0 4.4,0a2.2,2.2 0 1,0 -4.4,0zM2.8,16a2.2,2.2 0 1,0 4.4,0a2.2,2.2 0 1,0 -4.4,0z" +
        "M2.8,8a2.2,2.2 0 1,0 4.4,0a2.2,2.2 0 1,0 -4.4,0z",
)

/**
 * The pills of the [modes] offered now, Ultra above Swarm, at the bottom end of the message area. A pill that is no longer
 * offered stays while it moves back behind the send button and takes no tap on the way. [send] sends the draft with a
 * mode. A long press shows what a mode does, in a bubble above the pills; a tap on the bubble, the same long press again
 * or a send puts it away.
 */
@Composable
internal fun SendModePills(modes: List<SendMode>, send: (SendMode) -> Unit, modifier: Modifier = Modifier) {
    var help by remember { mutableStateOf<SendMode?>(null) }
    LaunchedEffect(modes.isEmpty()) { if (modes.isEmpty()) help = null }
    val toggleHelp = { mode: SendMode -> help = if (help == mode) null else mode }
    Column(
        modifier.padding(start = 12.dp, end = END_DP.dp, bottom = ROW_GAP_DP.dp).testTag("send-modes"),
        horizontalAlignment = Alignment.End,
        verticalArrangement = Arrangement.spacedBy(ROW_GAP_DP.dp, Alignment.Bottom),
    ) {
        // Measured after the pills, so a short message area cuts the bubble and never the pills.
        help?.takeIf { it in modes }?.let { SendModeHelp(it, Modifier.weight(1f, fill = false)) { help = null } }
        SendModePill(SendMode.Ultra, SendMode.Ultra in modes, RISE_ULTRA_DP, WAIT_ULTRA_MS, { toggleHelp(SendMode.Ultra) }) {
            help = null
            send(SendMode.Ultra)
        }
        SendModePill(SendMode.Swarm, SendMode.Swarm in modes, RISE_SWARM_DP, 0, { toggleHelp(SendMode.Swarm) }) {
            help = null
            send(SendMode.Swarm)
        }
    }
}

/**
 * One pill. It rises [riseDp] from behind the send button after [waitMs], grows from a round drop and widens to its name;
 * with the system's animations off the animation ends on its first frame, so the pill only appears, and the ring stands
 * still (both follow the animator duration scale, like the work status drawing).
 */
@Composable
private fun SendModePill(mode: SendMode, offered: Boolean, riseDp: Int, waitMs: Int, onHelp: () -> Unit, onSend: () -> Unit) {
    val shown = remember { Animatable(0f) }
    var present by remember { mutableStateOf(offered) }
    LaunchedEffect(offered) {
        if (offered) {
            present = true
            shown.animateTo(1f, tween(SEND_MODE_OPEN_MS, delayMillis = waitMs, easing = LinearEasing))
        } else {
            shown.animateTo(0f, tween(SEND_MODE_CLOSE_MS, easing = LinearEasing))
            present = false
        }
    }
    if (!present) return
    val ultra = mode == SendMode.Ultra
    val ink = if (ultra) ZigSend.ultraText else ZigSend.swarmText
    val name = tr(ScreensStrings, "screens.sendMode.${mode.code}")
    val help = tr(ScreensStrings, "screens.sendMode.${mode.code}.help")
    val turn = if (ultra) rememberInfiniteTransition().animateFloat(0f, 360f, infiniteRepeatable(tween(RING_TURN_MS, easing = LinearEasing))) else null
    Box(
        Modifier.height(TOUCH_DP.dp)
            .graphicsLayer {
                val rise = pillRise(shown.value)
                translationY = (1f - rise) * riseDp.dp.toPx()
                scaleX = DROP_SCALE + (1f - DROP_SCALE) * rise
                scaleY = scaleX
                alpha = pillFade(shown.value)
                transformOrigin = TransformOrigin(1f, 0.5f)
            }
            .combinedClickable(
                enabled = offered, role = Role.Button,
                onLongClickLabel = tr(ScreensStrings, "screens.sendMode.showHelp"), onLongClick = onHelp, onClick = onSend,
            )
            .semantics {
                contentDescription = name
                stateDescription = help
            }
            .testTag("send-mode-${mode.code}"),
        contentAlignment = Alignment.Center,
    ) {
        Row(
            Modifier
                .drawBehind { pillShadow() }
                .clip(CircleShape)
                .drawWithCache { if (turn != null) ultraGlass(turn) else swarmGlass() }
                // The pill is as wide as its drop at first and as its content at rest; the content keeps its place at the left.
                .layout { measurable, constraints ->
                    val full = measurable.measure(constraints.copy(minWidth = 0))
                    val drop = PILL_DP.dp.roundToPx()
                    val width = (drop + (full.width - drop) * pillWiden(shown.value)).roundToInt().coerceAtLeast(0)
                    layout(width, full.height) { full.place(0, 0) }
                }
                .height(PILL_DP.dp)
                .padding(horizontal = PILL_INSET_DP.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            Icon(if (ultra) UltraIcon else SwarmIcon, contentDescription = null, tint = ink, modifier = Modifier.size(ICON_DP.dp))
            Text(
                name, color = ink, fontSize = 14.sp, fontWeight = FontWeight.SemiBold, maxLines = 1, softWrap = false, overflow = TextOverflow.Ellipsis,
                modifier = Modifier.weight(1f, fill = false).graphicsLayer { alpha = pillLabel(shown.value) },
            )
        }
    }
}

/** What a mode does, shown by a long press on its pill: the bubble of the work status cards (card, 1dp line, 6dp corners). */
@Composable
private fun SendModeHelp(mode: SendMode, modifier: Modifier, hide: () -> Unit) {
    val shape = RoundedCornerShape(6.dp)
    Text(
        tr(ScreensStrings, "screens.sendMode.${mode.code}.help"), color = Zig.text, fontSize = 13.sp, lineHeight = 19.sp,
        modifier = modifier.widthIn(max = 280.dp).clip(shape).background(Zig.card).border(1.dp, Zig.neutral, shape).clickable(onClick = hide)
            .padding(10.dp).semantics { liveRegion = LiveRegionMode.Polite }.testTag("send-mode-help"),
    )
}

/** The tag in the head of a message sent with [mode]: the pill's icon and the mode's name, in the mockup's tag colours. */
@Composable
internal fun SendModeTag(mode: SendMode, modifier: Modifier = Modifier) {
    val ultra = mode == SendMode.Ultra
    val shape = RoundedCornerShape(4.dp)
    Row(
        modifier.clip(shape).background(if (ultra) Color.Transparent else ZigSend.swarmTagFill)
            .border(1.dp, if (ultra) ZigSend.ultraTagLine else ZigSend.swarmTagLine, shape).padding(horizontal = 4.dp).testTag("send-mode-tag-${mode.code}"),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(2.dp),
    ) {
        Icon(if (ultra) UltraIcon else SwarmIcon, contentDescription = null, tint = if (ultra) ZigSend.ultraTagIcon else ZigSend.swarmTagText, modifier = Modifier.size(12.dp))
        Text(
            tr(ScreensStrings, "screens.sendMode.${mode.code}.tag"), fontSize = 11.sp, fontWeight = FontWeight.SemiBold,
            style = LocalTextStyle.current.merge(if (ultra) TextStyle(brush = Brush.horizontalGradient(ZigSend.ultraTagName)) else TextStyle(color = ZigSend.swarmTagText)),
        )
    }
}

/** A soft shadow under the pill, so it reads as lifted off the messages: three wider and fainter outlines, a little lower. */
private fun DrawScope.pillShadow() {
    val drop = 2.dp.toPx()
    for (step in 1..3) {
        val spread = step * 2.dp.toPx()
        drawRoundRect(
            ZigSend.shadow, Offset(-spread, drop - spread), Size(size.width + 2 * spread, size.height + 2 * spread),
            CornerRadius(size.height / 2 + spread), alpha = 0.12f / step,
        )
    }
}

private fun pillOutline(size: Size, inset: Float): RoundRect =
    RoundRect(Rect(inset, inset, size.width - inset, size.height - inset), CornerRadius((size.height / 2 - inset).coerceAtLeast(0f)))

/** The band between the outline moved in by [from] and by [to]: the ring, and the glow inside it. */
private fun band(size: Size, from: Float, to: Float): Path = Path().apply {
    fillType = PathFillType.EvenOdd
    addRoundRect(pillOutline(size, from))
    addRoundRect(pillOutline(size, to))
}

/** Where the light meets the glass: a soft ellipse near the top left (the mockup's `.three`), in [color]. */
private fun CacheDrawScope.glassSpot(color: Color): DrawScope.() -> Unit {
    val at = Offset(size.width * 0.3f, size.height * 0.04f)
    val reach = 60.dp.toPx()
    val squash = 22.dp.toPx() / reach
    val brush = Brush.radialGradient(0f to color.copy(alpha = GLASS_SPOT_ALPHA), 0.75f to color.copy(alpha = 0f), center = at, radius = reach)
    return { scale(1f, squash, at) { drawCircle(brush, reach, at) } }
}

/** The thin inner line, [inset] from the edge, and over it the light that the top of the glass catches. */
private fun DrawScope.glassEdge(color: Color, lineAlpha: Float, highlight: Brush, inset: Float, stroke: Stroke) {
    val at = inset + stroke.width / 2
    val box = Size(size.width - 2 * at, size.height - 2 * at)
    val corner = CornerRadius((size.height / 2 - at).coerceAtLeast(0f))
    drawRoundRect(color, Offset(at, at), box, corner, style = stroke, alpha = lineAlpha)
    drawRoundRect(highlight, Offset(at, at), box, corner, style = stroke)
}

/** Ultra send: clear glass with the rainbow ring. [turn] is the ring's angle; it is read while drawing, so a turn redraws and never recomposes. */
private fun CacheDrawScope.ultraGlass(turn: State<Float>): DrawResult {
    val ring = 2.dp.toPx()
    val middle = Offset(size.width / 2, size.height / 2)
    val reach = hypot(size.width, size.height) / 2
    val ringBand = band(size, 0f, ring)
    val glowBand = band(size, ring, ring + 3.dp.toPx())
    val sweep = Brush.sweepGradient(ZigSend.rainbow, middle)
    val soft = Brush.sweepGradient(ZigSend.rainbowSoft, middle)
    val sheen = Brush.verticalGradient(listOf(ZigSend.light.copy(alpha = ULTRA_SHEEN_ALPHA), ZigSend.light.copy(alpha = ULTRA_SHEEN_ALPHA / 4)))
    val highlight = Brush.verticalGradient(0f to ZigSend.light.copy(alpha = 0.5f), 0.45f to ZigSend.light.copy(alpha = 0f))
    val spot = glassSpot(ZigSend.light)
    val line = Stroke(1.dp.toPx())
    return onDrawBehind {
        drawRect(ZigSend.ultraFill, alpha = ULTRA_FILL_ALPHA)
        drawRect(sheen)
        spot()
        clipPath(glowBand) { rotate(turn.value + 40f, middle) { drawCircle(soft, reach, middle, alpha = 0.3f) } }
        clipPath(ringBand) { rotate(turn.value, middle) { drawCircle(sweep, reach, middle) } }
        glassEdge(ZigSend.light, 0.3f, highlight, ring, line)
    }
}

/** Swarm send: dark red glass with a red glow from below (the mockup's `radial-gradient(70% 90% at 50% 125%, …)`). */
private fun CacheDrawScope.swarmGlass(): DrawResult {
    val fill = Brush.verticalGradient(listOf(ZigSend.swarmTop.copy(alpha = SWARM_TOP_ALPHA), ZigSend.swarmBottom.copy(alpha = SWARM_BOTTOM_ALPHA)))
    val glowAt = Offset(size.width / 2, size.height * 1.25f)
    val glowReach = size.width * 0.7f
    val glowSquash = size.height * 0.9f / glowReach
    val glow = Brush.radialGradient(0f to ZigSend.swarmGlow.copy(alpha = SWARM_GLOW_ALPHA), 0.75f to ZigSend.swarmGlow.copy(alpha = 0f), center = glowAt, radius = glowReach)
    val highlight = Brush.verticalGradient(0f to ZigSend.swarmSheen.copy(alpha = 0.62f), 0.45f to ZigSend.swarmSheen.copy(alpha = 0f))
    val spot = glassSpot(ZigSend.swarmSheen)
    val line = Stroke(1.dp.toPx())
    return onDrawBehind {
        drawRect(fill)
        scale(1f, glowSquash, glowAt) { drawCircle(glow, glowReach, glowAt) }
        spot()
        glassEdge(ZigSend.swarmLine, 0.34f, highlight, 0f, line)
    }
}
