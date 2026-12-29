package dev.zigmini.app.ui

import android.annotation.SuppressLint
import android.graphics.Bitmap
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.Easing
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.tween
import androidx.compose.foundation.LocalIndication
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsFocusedAsState
import androidx.compose.foundation.interaction.collectIsPressedAsState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxScope
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Icon
import androidx.compose.material3.LocalTextStyle
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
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
import androidx.compose.ui.geometry.RoundRect
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.BlendMode
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.ClipOp
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.CompositingStrategy
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.ShaderBrush
import androidx.compose.ui.graphics.SweepGradientShader
import androidx.compose.ui.graphics.TransformOrigin
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.clipPath
import androidx.compose.ui.graphics.drawscope.inset
import androidx.compose.ui.graphics.drawscope.scale
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.layout.layout
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.rememberTextMeasurer
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Constraints
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.IntSize
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.zigmini.core.SendMode
import dev.zigmini.core.strings.ScreensStrings
import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.exp
import kotlin.math.hypot
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt
import kotlin.random.Random

// Ultra send and Swarm send (improvement 696), after the approved web mockup (glass look; the pills come out while a draft
// is typed): two pills over the bottom end of the message area, right above the composer block, and the tag a sent message
// shows. For the left hand they stand at the other end, over the send button there (improvement 900, ui/Hand.kt).
// The inside of a pill is the approved moving glass (work 270511de), from the bottom up: on Android 13 and newer
// the messages behind it, bent at the rim (ui/SendModeGlass.kt); the glass, clear at the rim and dense behind the words;
// the water (ui/SendModeWaves.kt, which also owns the pill's clock); then the ring or the glow, the highlight and the
// thin line along the edge (on Ultra send under the ring). Each part that moves has a layer of its own, so a tick of the clock redraws nothing else.
// With the low-spec switch of the device (LocalLowSpec) a pill is one plain colour with a line in the same shape and place:
// no water, ring, lens or shadow, and nothing that asks for a frame.

private const val PILL_DP = 46
private const val TOUCH_DP = 48
private const val PILL_GAP_DP = 8
/** The corners of a pill in both materials, as in the mockup. The lens of ui/SendModeGlass.kt follows them. */
internal const val SEND_MODE_CORNER_DP = 12
private val PILL_SHAPE = RoundedCornerShape(SEND_MODE_CORNER_DP.dp)
/** Between two 48dp touch rows, so the 46dp pills show 8dp apart. */
private const val ROW_GAP_DP = PILL_DP + PILL_GAP_DP - TOUCH_DP
/** Under the lower touch row, so its pill shows 8dp above the composer's card, as the pills do above each other. */
private const val BOTTOM_DP = PILL_GAP_DP - (TOUCH_DP - PILL_DP) / 2
private const val ICON_DP = 18
/** The icon sits in the middle of the round drop that a pill starts as. */
private const val PILL_INSET_DP = (PILL_DP - ICON_DP) / 2
/** The edge of the composer's card on the side of the send button, as in the mockup: its 16dp screen margin. */
private const val END_DP = 16
/** The mockup's `--from` and `--wait`: both pills leave the send button, the lower one first. */
private const val RISE_SWARM_DP = 46
private const val RISE_ULTRA_DP = 98
private const val WAIT_ULTRA_MS = 45
/** A pill starts as a drop of this scale and grows from its edge over the send button. */
private const val DROP_SCALE = 0.55f

/** One pill's way out of the send button: a 420 ms rise, and the widening that starts 90 ms into it. The way back is faster. */
internal const val SEND_MODE_OPEN_MS = 510
internal const val SEND_MODE_CLOSE_MS = 180
private const val RISE_SPAN = 420f / SEND_MODE_OPEN_MS
private const val WIDEN_START = 90f / SEND_MODE_OPEN_MS
private const val FADE_SPAN = 90f / SEND_MODE_OPEN_MS
private const val LABEL_START = 230f / SEND_MODE_OPEN_MS
private const val LABEL_SPAN = 180f / SEND_MODE_OPEN_MS

private const val SQRT2 = 1.4142135f

/** The error function, to 1.5e-7 (Abramowitz and Stegun 7.1.26). */
private fun erf(x: Float): Float {
    val t = 1f / (1f + 0.3275911f * abs(x))
    val y = 1f - (((((1.0614054f * t - 1.4531521f) * t) + 1.4214138f) * t - 0.28449672f) * t + 0.2548296f) * t * exp(-x * x)
    return if (x < 0f) -y else y
}

/**
 * How much of a shape shows [inside] dp inside its edge (negative: outside it) once the shape is blurred like the
 * stylesheet's `blur([blur]px)`: half at the edge and a smooth fall to each side. Every soft picture of a pill (its
 * dense middle, its soft ring, its shadow) is painted from this one curve.
 */
internal fun softEdge(inside: Float, blur: Float): Float = 0.5f * (1f + erf(inside / (blur * SQRT2)))

/** The corner of a pill of [width] by [height] dp: [SEND_MODE_CORNER_DP], or less where the pill is still a small drop. */
private fun pillCorner(width: Float, height: Float): Float = min(SEND_MODE_CORNER_DP.toFloat(), min(width, height) / 2)

/** How far the point [x], [y] (dp) lies inside the outline of a pill of [width] by [height] dp (negative: outside it). */
internal fun pillInside(x: Float, y: Float, width: Float, height: Float): Float {
    val corner = pillCorner(width, height)
    val qx = abs(x - width / 2) - (width / 2 - corner)
    val qy = abs(y - height / 2) - (height / 2 - corner)
    return corner - hypot(max(qx, 0f), max(qy, 0f)) - min(max(qx, qy), 0f)
}

/**
 * The dense middle of the glass (the mockup's `.core`): this far inside the pill's edge and blurred by [CORE_BLUR_DP]
 * like the stylesheet's `blur(4px)`, so it fades smoothly to each side of its edge. In the mockup its ends are round
 * (16 dp). The corners of the name's box at the largest text size then lie outside it, and under the soft ring of Ultra
 * send the name drops below 4.5:1 over a white message (3.2:1; 4.1:1 with 12 dp corners). 8 dp corners keep 4.5:1.
 */
internal const val CORE_INSET_X_DP = 7f
internal const val CORE_INSET_Y_DP = 6f
private const val CORE_CORNER_DP = 8f
private const val CORE_BLUR_DP = 4f

/** The corner of the dense middle on a pill of [width] by [height] dp: [CORE_CORNER_DP], or less where the pill is still a small drop. */
private fun coreCorner(width: Float, height: Float): Float = min(CORE_CORNER_DP, min(width / 2 - CORE_INSET_X_DP, height / 2 - CORE_INSET_Y_DP)).coerceAtLeast(0f)

/** How far the point [x], [y] (dp) lies inside the edge of the dense middle of a pill of [width] by [height] dp (negative: outside it). */
internal fun coreInside(x: Float, y: Float, width: Float, height: Float): Float {
    val corner = coreCorner(width, height)
    val qx = abs(x - width / 2) - (width / 2 - CORE_INSET_X_DP - corner)
    val qy = abs(y - height / 2) - (height / 2 - CORE_INSET_Y_DP - corner)
    return corner - hypot(max(qx, 0f), max(qy, 0f)) - min(max(qx, qy), 0f)
}

/**
 * How much the core covers a point [inside] dp inside its edge, where its own opacity is [alpha]. This is the one rule of
 * the dense middle: its picture is painted from it, and the contrast check reads it.
 */
internal fun coreAlphaAt(alpha: Float, inside: Float): Float = alpha * softEdge(inside, CORE_BLUR_DP)

/** The soft ring of Ultra send (the web's `--ring-soft`): a band of 4 dp along the rim, blurred by 4 dp, at 55%, 40 degrees ahead of the ring. */
private const val RING_SOFT_BAND_DP = 4f
private const val RING_SOFT_BLUR_DP = 4f
internal const val RING_SOFT_ALPHA = 0.55f
private const val RING_SOFT_TURN = 40f
/** A sweep gradient starts at the right, the mockup's conic gradient at the top: a quarter turn back shows the same colours at the same moment. */
private const val SWEEP_TOP = -90f

/** The soft ring's opacity [inside] dp inside the pill's rim. Its picture and the contrast check share this rule. */
internal fun ringSoftAlpha(inside: Float): Float = RING_SOFT_ALPHA * (softEdge(inside, RING_SOFT_BLUR_DP) - softEdge(inside - RING_SOFT_BAND_DP, RING_SOFT_BLUR_DP))

/**
 * The mockup's two shadows under a pill (`--ultra-edge`, `--swarm-edge`): a wide one 14 dp down and a close one 2 dp down.
 * A CSS shadow blur of b px is a blur of b / 2 (34 and 6 px there).
 */
private const val SHADE_WIDE_DROP_DP = 14
private const val SHADE_WIDE_BLUR_DP = 17f
private const val SHADE_CLOSE_DROP_DP = 2
private const val SHADE_CLOSE_BLUR_DP = 3f
/** The shadow's picture reaches this far beyond the pill; further out the wide shadow is below one step of 8 bit colour. */
private const val SHADE_REACH_DP = 44
private const val SHADE_ABOVE_DP = SHADE_REACH_DP - SHADE_WIDE_DROP_DP
private const val SHADE_BELOW_DP = SHADE_REACH_DP + SHADE_WIDE_DROP_DP

/**
 * The shadow's opacity at [x], [y] (dp from the left and top of a pill of [width] by [height] dp). The wide shadow is so
 * soft that the pill counts as a box of its area (its round corners weigh less, which shortens the box a little at each
 * end); the close one follows the outline.
 */
internal fun pillShadeAlpha(x: Float, y: Float, width: Float, height: Float, ultra: Boolean): Float {
    val corner = pillCorner(width, height)
    val ends = 2f * corner * corner * (1f - PI.toFloat() / 4f) / height
    val wide = (softEdge(x - ends, SHADE_WIDE_BLUR_DP) + softEdge(width - ends - x, SHADE_WIDE_BLUR_DP) - 1f) *
        (softEdge(y - SHADE_WIDE_DROP_DP, SHADE_WIDE_BLUR_DP) + softEdge(height + SHADE_WIDE_DROP_DP - y, SHADE_WIDE_BLUR_DP) - 1f)
    val close = softEdge(pillInside(x, y - SHADE_CLOSE_DROP_DP, width, height), SHADE_CLOSE_BLUR_DP)
    val wideAlpha = if (ultra) 0.34f else 0.5f
    val closeAlpha = if (ultra) 0.22f else 0.3f
    return (1f - (1f - wideAlpha * wide) * (1f - closeAlpha * close)).coerceIn(0f, 1f)
}

/** The highlight spot (the mockup's `.three`): an ellipse of 60 by 22 dp near the top left that fades out at three quarters of its reach. */
internal const val GLASS_SPOT_ALPHA = 0.12f
private const val SPOT_X = 0.3f
private const val SPOT_Y = 0.04f
private const val SPOT_REACH_DP = 60f
private const val SPOT_HEIGHT_DP = 22f
private const val GLOW_FADE = 0.75f

/** The spot's opacity at [x], [y] (dp) on a pill of [width] by [height] dp. */
internal fun glassSpotAlpha(x: Float, y: Float, width: Float, height: Float): Float =
    GLASS_SPOT_ALPHA * (1f - hypot((x - width * SPOT_X) / SPOT_REACH_DP, (y - height * SPOT_Y) / SPOT_HEIGHT_DP) / GLOW_FADE).coerceAtLeast(0f)

/** The red glow of Swarm send from below (the mockup's `radial-gradient(70% 90% at 50% 125%, …)`). */
internal const val SWARM_GLOW_ALPHA = 0.68f
private const val GLOW_Y = 1.25f
private const val GLOW_WIDTH = 0.7f
private const val GLOW_HEIGHT = 0.9f

/** The glow's opacity at [x], [y] (dp) on a pill of [width] by [height] dp. */
internal fun swarmGlowAlpha(x: Float, y: Float, width: Float, height: Float): Float =
    SWARM_GLOW_ALPHA * (1f - hypot((x - width / 2) / (width * GLOW_WIDTH), (y - height * GLOW_Y) / (height * GLOW_HEIGHT)) / GLOW_FADE).coerceAtLeast(0f)

/** The mockup's `--settle`: a move that runs a little past its end and comes to rest, as straight lines between these points. */
private val SETTLE_AT = floatArrayOf(0f, 0.07f, 0.20f, 0.32f, 0.43f, 0.54f, 0.66f, 0.82f, 1f)
private val SETTLE_TO = floatArrayOf(0f, 0.16f, 0.55f, 0.84f, 0.98f, 1.028f, 1.02f, 1.004f, 1f)
/** The furthest [settle] runs past its end: for a moment of its widening a pill is that much wider than at rest. */
private val SETTLE_PEAK = SETTLE_TO.max()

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

/** The height in dp that [count] pills take over the message area: each 46dp pill with the 8dp under it. */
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
 * The pills of the [modes] offered now, Ultra above Swarm, in the lower corner of the message area on the side of the [hand], where the
 * send button is. A pill that is no longer
 * offered stays while it moves back behind the send button and takes no tap on the way. [send] sends the draft with a
 * mode. A long press shows what a mode does, in a bubble above the pills; a tap on the bubble, the same long press again
 * or a send puts it away. [backdrop] is the message area behind the pills where the glass shows it (Android 13 and newer).
 */
@Composable
internal fun SendModePills(modes: List<SendMode>, send: (SendMode) -> Unit, modifier: Modifier = Modifier, backdrop: SendModeBackdrop? = null, hand: Hand = Hand.Right) {
    var help by remember { mutableStateOf<SendMode?>(null) }
    LaunchedEffect(modes.isEmpty()) { if (modes.isEmpty()) help = null }
    val toggleHelp = { mode: SendMode -> help = if (help == mode) null else mode }
    // Each opening starts the water of the two pills at two new places. A pill takes its start when it comes, so closing moves nothing.
    val (ultraStart, swarmStart) = remember(modes.isEmpty()) { waveStarts(Random) }
    val nameWidth = pillNameWidth()
    Column(
        modifier.padding(start = (if (hand.left) END_DP else 12).dp, end = END_DP.dp, bottom = BOTTOM_DP.dp).testTag("send-modes"),
        horizontalAlignment = if (hand.left) Alignment.Start else Alignment.End,
        verticalArrangement = Arrangement.spacedBy(ROW_GAP_DP.dp, Alignment.Bottom),
    ) {
        // Measured after the pills, so a short message area cuts the bubble and never the pills.
        help?.takeIf { it in modes }?.let { SendModeHelp(it, Modifier.weight(1f, fill = false)) { help = null } }
        SendModePill(SendMode.Ultra, SendMode.Ultra in modes, hand, RISE_ULTRA_DP, WAIT_ULTRA_MS, ultraStart, nameWidth, backdrop, { toggleHelp(SendMode.Ultra) }) {
            help = null
            send(SendMode.Ultra)
        }
        SendModePill(SendMode.Swarm, SendMode.Swarm in modes, hand, RISE_SWARM_DP, 0, swarmStart, nameWidth, backdrop, { toggleHelp(SendMode.Swarm) }) {
            help = null
            send(SendMode.Swarm)
        }
    }
}

/** The style of a pill's name, over the one around it: a text that gets a style of its own loses the font the user chose. */
@Composable
private fun pillNameStyle(): TextStyle = LocalTextStyle.current.merge(TextStyle(fontSize = 13.sp, fontWeight = FontWeight.SemiBold))

/** The width of the longer of the two names: both pills take it, so they are equally wide as in the mockup. */
@Composable
private fun pillNameWidth(): Dp {
    val style = pillNameStyle()
    val names = SendMode.entries.map { tr(ScreensStrings, "screens.sendMode.${it.code}") }
    val measurer = rememberTextMeasurer()
    val density = LocalDensity.current
    return remember(names, style, density) { with(density) { names.maxOf { measurer.measure(it, style, maxLines = 1).size.width }.toDp() } }
}

/**
 * One pill. It rises [riseDp] from behind the send button after [waitMs], grows from a small drop and widens to its name;
 * with the system's animations off the animation ends on its first frame, so the pill only appears, and the water and
 * the ring stand still (all follow the animator duration scale, like the work status drawing). Its water starts at
 * [waterStart] each time it comes. A press lifts the water and lets its fourth layer in.
 * In the low-spec look the pill is there or it is not, on the frame that offers it: it has no way out of the send
 * button, its clock never starts and a press shows without a ripple, so it asks for no frame.
 */
@Composable
private fun SendModePill(
    mode: SendMode, offered: Boolean, hand: Hand, riseDp: Int, waitMs: Int, waterStart: Long, nameWidth: Dp, backdrop: SendModeBackdrop?, onHelp: () -> Unit, onSend: () -> Unit,
) {
    val plain = LocalLowSpec.current
    val shown = remember { Animatable(0f) }
    var present by remember { mutableStateOf(offered) }
    val clock = rememberWaveClock(present && !plain)
    LaunchedEffect(offered, plain) {
        if (plain) {
            // Kept in step with the plain pill, so the glass goes on from the right place when the switch is turned off.
            shown.snapTo(if (offered) 1f else 0f)
            present = offered
        } else if (offered) {
            clock.startWater(waterStart)
            present = true
            shown.animateTo(1f, tween(SEND_MODE_OPEN_MS, delayMillis = waitMs, easing = LinearEasing))
        } else {
            shown.animateTo(0f, tween(SEND_MODE_CLOSE_MS, easing = LinearEasing))
            present = false
        }
    }
    if (!(if (plain) offered else present)) return
    // How far the pill has come out of the send button. The plain pill is at its rest from its first frame.
    val way = { if (plain) 1f else shown.value }
    val ultra = mode == SendMode.Ultra
    val ink = when {
        plain -> ZigSend.plainText
        ultra -> ZigSend.ultraText
        else -> ZigSend.swarmText
    }
    val name = tr(ScreensStrings, "screens.sendMode.${mode.code}")
    val help = tr(ScreensStrings, "screens.sendMode.${mode.code}.help")
    val touch = remember { MutableInteractionSource() }
    val pressed by touch.collectIsPressedAsState()
    val focused by touch.collectIsFocusedAsState()
    // The widest the pill gets, in px, known once its content is measured: the pictures of the water are painted for it.
    var widest by remember { mutableIntStateOf(0) }
    // The soft pictures belong to the glass: the low-spec look paints none.
    val soft = if (plain) null else remember(ultra) { SoftGlass(ultra) }
    Box(
        Modifier.height(TOUCH_DP.dp)
            .graphicsLayer {
                val rise = pillRise(way())
                translationY = (1f - rise) * riseDp.dp.toPx()
                scaleX = DROP_SCALE + (1f - DROP_SCALE) * rise
                scaleY = scaleX
                alpha = pillFade(way())
                transformOrigin = TransformOrigin(if (hand.left) 0f else 1f, 0.5f)
            }
            .combinedClickable(
                interactionSource = touch, indication = if (plain) null else LocalIndication.current, enabled = offered, role = Role.Button,
                onLongClickLabel = tr(ScreensStrings, "screens.sendMode.showHelp"), onLongClick = onHelp, onClick = onSend,
            )
            .semantics {
                contentDescription = name
                stateDescription = help
            }
            .testTag("send-mode-${mode.code}"),
        contentAlignment = Alignment.Center,
    ) {
        Box {
            if (soft != null) Spacer(Modifier.matchParentSize().shadeRoom().testTag("send-mode-shade-${mode.code}").drawWithCache { pillShadow(soft.shade) })
            // The ripple shows the keyboard's focus on the glass. The plain pill has no ripple, so it gets the line of the focus.
            Box((if (plain && focused) Modifier.focusRing(Zig.focus, SEND_MODE_CORNER_DP.dp) else Modifier).clip(PILL_SHAPE)) {
                if (soft == null) {
                    val dark = Zig.dark
                    Spacer(Modifier.matchParentSize().drawBehind { plainPill(ZigSend.plainFill(ultra, dark, pressed), ZigSend.plainLine(ultra, dark)) })
                } else {
                    PillGlass(ultra, soft, pressed, clock, backdrop, way, { widest })
                }
                Row(
                    Modifier
                        // The pill is as wide as its drop at first and as its content at rest; the content keeps its place at the left.
                        .layout { measurable, constraints ->
                            val full = measurable.measure(constraints.copy(minWidth = 0))
                            val drop = PILL_DP.dp.roundToPx()
                            fun widened(share: Float) = (drop + (full.width - drop) * share).roundToInt().coerceAtLeast(0)
                            // At rest the share is 1; the settle curve takes the pill a little past it on the way.
                            widest = widened(SETTLE_PEAK)
                            layout(widened(pillWiden(way())), full.height) { full.place(0, 0) }
                        }
                        .height(PILL_DP.dp)
                        .padding(horizontal = PILL_INSET_DP.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(10.dp),
                ) {
                    Icon(if (ultra) UltraIcon else SwarmIcon, contentDescription = null, tint = ink, modifier = Modifier.size(ICON_DP.dp))
                    Text(
                        name, color = ink, style = pillNameStyle(), maxLines = 1, softWrap = false, overflow = TextOverflow.Ellipsis,
                        modifier = Modifier.weight(1f, fill = false).widthIn(min = nameWidth).graphicsLayer { alpha = pillLabel(way()) },
                    )
                }
            }
        }
    }
}

/**
 * The moving glass of one pill, from the bottom up: the messages behind it where the lens shows them, the glass, the
 * water, then the light. [moved] is the pill's way out of the send button and [widest] the widest it gets, in px.
 */
@SuppressLint("NewApi") // SendModeLens is reached only with a backdrop, and a backdrop exists only where sendGlassOf says Lens.
@Composable
private fun BoxScope.PillGlass(ultra: Boolean, soft: SoftGlass, pressed: Boolean, clock: WaveClock, backdrop: SendModeBackdrop?, moved: () -> Float, widest: () -> Int) {
    val joined = animateFloatAsState(if (pressed) 1f else 0f, tween(if (pressed) 60 else 260), label = "wave-join")
    val swell = animateFloatAsState(if (pressed) 1f else 0f, if (pressed) tween(90) else tween(640, easing = Easing(::settle)), label = "wave-swell")
    if (backdrop != null) SendModeLens(backdrop, moved, Modifier.matchParentSize())
    Spacer(Modifier.matchParentSize().drawWithCache { glassBody(ultra, soft.core) })
    Spacer(Modifier.matchParentSize().sendModeWater(ultra, clock, widest, { joined.value }, { swell.value }))
    // Only the ring of Ultra send turns with the clock, so only it gets a layer: a tick redraws the ring and not the glass.
    // The layer is offscreen, because the soft ring is cut out of its turning colours inside it.
    val softRing = soft.ring
    Spacer(
        Modifier.matchParentSize().then(if (softRing != null) Modifier.graphicsLayer { compositingStrategy = CompositingStrategy.Offscreen } else Modifier)
            .drawWithCache { if (softRing != null) ultraLight(clock, softRing) else swarmLight() },
    )
}

/**
 * The low-spec pill (web/theme.css, `.send-mode` under `data-lite`): one plain [fill] with a 1dp [line] inside its edge.
 * The clip of the pill rounds the fill.
 */
private fun DrawScope.plainPill(fill: Color, line: Color) {
    drawRect(fill)
    val stroke = Stroke(1.dp.toPx())
    val at = stroke.width / 2
    drawRoundRect(line, Offset(at, at), Size(size.width - 2 * at, size.height - 2 * at), CornerRadius((edgeCorner() - at).coerceAtLeast(0f)), style = stroke)
}

/** The corner of the pill this scope draws, in px. */
private fun DrawScope.edgeCorner(): Float = min(SEND_MODE_CORNER_DP.dp.toPx(), min(size.width, size.height) / 2)

/** What a mode does, shown by a long press on its pill: the bubble of the work status cards (a surface that floats, 1dp line, 6dp corners). */
@Composable
private fun SendModeHelp(mode: SendMode, modifier: Modifier, hide: () -> Unit) {
    val shape = RoundedCornerShape(6.dp)
    Text(
        tr(ScreensStrings, "screens.sendMode.${mode.code}.help"), color = Zig.text, fontSize = 13.sp, lineHeight = 19.sp,
        modifier = modifier.widthIn(max = 280.dp).clip(shape).background(Zig.pop).border(1.dp, Zig.neutral, shape).clickable(onClick = hide)
            .padding(10.dp).semantics { liveRegion = LiveRegionMode.Polite }.testTag("send-mode-help"),
    )
}

/** The tag in the head of a message sent with [mode]: the pill's icon and the mode's name, in the mockup's tag colours. */
@Composable
internal fun SendModeTag(mode: SendMode, modifier: Modifier = Modifier) {
    val ultra = mode == SendMode.Ultra
    val shape = RoundedCornerShape(4.dp)
    // The light name of the Ultra tag needs a dark ground: the page is one in the dark theme, and on a light page the tag has its own.
    val fill = when {
        !ultra -> ZigSend.swarmTagFill
        Zig.dark -> Color.Transparent
        else -> ZigSend.ultraTagFill
    }
    Row(
        modifier.clip(shape).background(fill)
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

/**
 * A soft picture of a pill, painted once, pixel by pixel. [ink] gives the colour (ARGB) at x, y, in dp from the left and
 * top of a pill of the given width and of [PILL_DP] height. The picture is blurred, so one pixel for every [grain] dp is
 * enough. It holds a pill just long enough for a straight middle: [end] dp at each end that differ along the pill, and
 * [side], [above] and [below] dp of room outside it. [draw] keeps the two ends and stretches only the middle column, so
 * no width of a pill paints the picture again.
 */
private class SoftPicture(private val grain: Int, private val end: Int, private val side: Int = 0, private val above: Int = 0, private val below: Int = 0, ink: (x: Float, y: Float, width: Float) -> Int) {
    /** The pixels of one end with the room beside it; the middle column comes right after them. */
    private val columns = (side + end) / grain
    private val image: ImageBitmap

    init {
        val wide = 2 * columns + 1
        val high = (above + PILL_DP + below) / grain
        val width = 2f * end + grain
        val pixels = IntArray(wide * high) { i -> ink((i % wide + 0.5f) * grain - side, (i / wide + 0.5f) * grain - above, width) }
        image = Bitmap.createBitmap(pixels, wide, high, Bitmap.Config.ARGB_8888).asImageBitmap()
    }

    /** Draws the picture over a pill of the size of [scope]. A pill shorter than the two ends gets as much of each end as fits. */
    fun draw(scope: DrawScope, blend: BlendMode = BlendMode.SrcOver) {
        val unit = scope.density
        val width = scope.size.width.roundToInt()
        val out = (side * unit).roundToInt()
        val inner = min((end * unit).roundToInt(), width / 2)
        val top = -(above * unit).roundToInt()
        val tall = (scope.size.height + (above + below) * unit).roundToInt()
        val part = side / grain + (inner / (unit * grain)).roundToInt().coerceIn(1, end / grain)
        val rows = image.height
        scope.drawImage(image, IntOffset.Zero, IntSize(part, rows), IntOffset(-out, top), IntSize(out + inner, tall), blendMode = blend)
        if (width > 2 * inner) scope.drawImage(image, IntOffset(columns, 0), IntSize(1, rows), IntOffset(inner, top), IntSize(width - 2 * inner, tall), blendMode = blend)
        scope.drawImage(image, IntOffset(image.width - part, 0), IntSize(part, rows), IntOffset(width - inner, top), IntSize(inner + out, tall), blendMode = blend)
    }
}

/** Along the pill the dense middle differs only this far in from each end: its inset, its corner and as much again, where it is whole. */
private const val CORE_END_DP = 24
/** The wide shadow differs along the pill this far in from each end. */
private const val SHADE_END_DP = 50

/** The soft pictures of one pill: its shadow, its dense middle and, on Ultra send, the band of its soft ring. */
private class SoftGlass(ultra: Boolean) {
    val shade = SoftPicture(grain = 2, end = SHADE_END_DP, side = SHADE_REACH_DP, above = SHADE_ABOVE_DP, below = SHADE_BELOW_DP) { x, y, width ->
        ZigSend.shadow.copy(alpha = pillShadeAlpha(x, y, width, PILL_DP.toFloat(), ultra)).toArgb()
    }
    val core = SoftPicture(grain = 1, end = CORE_END_DP) { x, y, width ->
        val tones = if (ultra) ZigSend.ultraCore else ZigSend.swarmCore
        val at = ((y - CORE_INSET_Y_DP) / (PILL_DP - 2 * CORE_INSET_Y_DP)).coerceIn(0f, 1f)
        val own = tones[0].alpha + (tones[1].alpha - tones[0].alpha) * at
        Color(
            tones[0].red + (tones[1].red - tones[0].red) * at, tones[0].green + (tones[1].green - tones[0].green) * at, tones[0].blue + (tones[1].blue - tones[0].blue) * at,
            coreAlphaAt(own, coreInside(x, y, width, PILL_DP.toFloat())),
        ).toArgb()
    }
    val ring = if (ultra) SoftPicture(grain = 1, end = PILL_DP / 2 + 1) { x, y, width -> Color.White.copy(alpha = ringSoftAlpha(pillInside(x, y, width, PILL_DP.toFloat()))).toArgb() } else null
}

/**
 * Room for the shadow of a pill: this element reaches as far beyond the pill as the shadow's picture does and has a layer
 * of its own. On Android 8 the shadow, which is drawn through a clip, ended in a grey box at the edge of the pill's own
 * layer; in a layer of its own size it does not.
 */
private fun Modifier.shadeRoom(): Modifier = layout { measurable, pill ->
    val side = SHADE_REACH_DP.dp.roundToPx()
    val above = SHADE_ABOVE_DP.dp.roundToPx()
    val room = measurable.measure(Constraints.fixed(pill.maxWidth + 2 * side, pill.maxHeight + above + SHADE_BELOW_DP.dp.roundToPx()))
    layout(pill.maxWidth, pill.maxHeight) { room.place(-side, -above) }
}.graphicsLayer {}

/** The shadow that lifts a pill off the messages, drawn in its [shadeRoom]: the picture of [pillShadeAlpha], outside the pill only, as the stylesheet's shadow is. */
private fun CacheDrawScope.pillShadow(shade: SoftPicture): DrawResult {
    val side = SHADE_REACH_DP.dp.roundToPx().toFloat()
    val above = SHADE_ABOVE_DP.dp.roundToPx().toFloat()
    val below = SHADE_BELOW_DP.dp.roundToPx().toFloat()
    val high = size.height - above - below
    val outline = Path().apply { addRoundRect(RoundRect(0f, 0f, size.width - 2 * side, high, CornerRadius(min(SEND_MODE_CORNER_DP.dp.toPx(), high / 2)))) }
    return onDrawBehind { inset(side, above, side, below) { clipPath(outline, ClipOp.Difference) { shade.draw(this) } } }
}

/** Where the light meets the glass: a soft ellipse near the top left (the mockup's `.three`), in [color]; [glassSpotAlpha] is its rule. */
private fun CacheDrawScope.glassSpot(color: Color): DrawScope.() -> Unit {
    val at = Offset(size.width * SPOT_X, size.height * SPOT_Y)
    val reach = SPOT_REACH_DP.dp.toPx()
    val squash = SPOT_HEIGHT_DP / SPOT_REACH_DP
    val brush = Brush.radialGradient(0f to color.copy(alpha = GLASS_SPOT_ALPHA), GLOW_FADE to color.copy(alpha = 0f), center = at, radius = reach)
    return { scale(1f, squash, at) { drawCircle(brush, reach, at) } }
}

/**
 * The glass itself, which never moves: clear over the whole pill (the mockup's `.mat`), and dense behind the icon and the
 * name (its `.core`). The dense middle is the soft picture [core], painted from [coreInside] and [coreAlphaAt] and drawn
 * straight onto the glass, so the glass needs no layer of its own.
 */
private fun CacheDrawScope.glassBody(ultra: Boolean, core: SoftPicture): DrawResult {
    val mat = Brush.verticalGradient(if (ultra) ZigSend.ultraMat else ZigSend.swarmMat)
    return onDrawBehind {
        drawRect(mat)
        core.draw(this)
    }
}

/** The thin line along the edge of the glass, and over it the light that the top of the glass catches. On Ultra send the ring lies over both. */
private fun DrawScope.glassEdge(color: Color, lineAlpha: Float, highlight: Brush, stroke: Stroke) {
    val at = stroke.width / 2
    val box = Size(size.width - 2 * at, size.height - 2 * at)
    val corner = CornerRadius((edgeCorner() - at).coerceAtLeast(0f))
    drawRoundRect(color, Offset(at, at), box, corner, style = stroke, alpha = lineAlpha)
    drawRoundRect(highlight, Offset(at, at), box, corner, style = stroke)
}

/**
 * The light on Ultra send, over its water: the soft ring, the highlight, the edge of the glass and over it the rainbow ring. The rings
 * turn with [clock], which is read while drawing, so a turn redraws this layer and never recomposes. The soft ring is
 * its turning colours cut down to the picture [softRing] of its band ([ringSoftAlpha]); the ring is one stroke along the
 * outline whose colours turn. A tick paints no picture again.
 */
private fun CacheDrawScope.ultraLight(clock: WaveClock, softRing: SoftPicture): DrawResult {
    val ring = Stroke(2.dp.toPx())
    val middle = Offset(size.width / 2, size.height / 2)
    val sweep = SweepGradientShader(middle, ZigSend.rainbow)
    val soft = SweepGradientShader(middle, ZigSend.rainbowSoft)
    val sweepBrush = ShaderBrush(sweep)
    val softBrush = ShaderBrush(soft)
    val turned = android.graphics.Matrix()
    val highlight = Brush.verticalGradient(0f to ZigSend.light.copy(alpha = 0.5f), 0.45f to ZigSend.light.copy(alpha = 0f))
    val spot = glassSpot(ZigSend.light)
    val line = Stroke(1.dp.toPx())
    return onDrawBehind {
        val turn = ringTurn(clock.nanos) + SWEEP_TOP
        // The soft ring comes first: nothing else is in this layer yet, so the cut touches only its colours.
        turned.setRotate(turn + RING_SOFT_TURN, middle.x, middle.y)
        soft.setLocalMatrix(turned)
        drawRect(softBrush)
        softRing.draw(this, BlendMode.DstIn)
        spot()
        glassEdge(ZigSend.light, 0.3f, highlight, line)
        turned.setRotate(turn, middle.x, middle.y)
        sweep.setLocalMatrix(turned)
        val at = ring.width / 2
        drawRoundRect(sweepBrush, Offset(at, at), Size(size.width - 2 * at, size.height - 2 * at), CornerRadius((edgeCorner() - at).coerceAtLeast(0f)), style = ring)
    }
}

/** The light on Swarm send, over its water: the red glow from below ([swarmGlowAlpha] is its rule), the highlight and the inner line. */
private fun CacheDrawScope.swarmLight(): DrawResult {
    val glowAt = Offset(size.width / 2, size.height * GLOW_Y)
    val glowReach = size.width * GLOW_WIDTH
    val glowSquash = size.height * GLOW_HEIGHT / glowReach
    val glow = Brush.radialGradient(0f to ZigSend.swarmGlow.copy(alpha = SWARM_GLOW_ALPHA), GLOW_FADE to ZigSend.swarmGlow.copy(alpha = 0f), center = glowAt, radius = glowReach)
    val highlight = Brush.verticalGradient(0f to ZigSend.swarmSheen.copy(alpha = 0.62f), 0.45f to ZigSend.swarmSheen.copy(alpha = 0f))
    val spot = glassSpot(ZigSend.swarmSheen)
    val line = Stroke(1.dp.toPx())
    return onDrawBehind {
        scale(1f, glowSquash, glowAt) { drawCircle(glow, glowReach, glowAt) }
        spot()
        glassEdge(ZigSend.swarmLine, 0.34f, highlight, line)
    }
}
