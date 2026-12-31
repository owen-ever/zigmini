package dev.zigmini.app.ui

import android.annotation.SuppressLint
import android.graphics.Bitmap
import androidx.compose.animation.core.Easing
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Icon
import androidx.compose.material3.LocalTextStyle
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.CacheDrawScope
import androidx.compose.ui.draw.DrawResult
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.draw.drawWithCache
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.BlendMode
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.CompositingStrategy
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.ShaderBrush
import androidx.compose.ui.graphics.SweepGradientShader
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.scale
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.IntSize
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.zigmini.core.SendMode
import dev.zigmini.core.strings.ScreensStrings
import kotlin.math.abs
import kotlin.math.exp
import kotlin.math.hypot
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt

// The material of Ultra send and Swarm send (improvement 696), and the tag a sent message shows. The two are buttons that
// the send button opens (ui/RadialSkills.kt, which owns their places and their way).
// The inside of a button is the approved moving glass (work 270511de), from the bottom up: on Android 13 and newer
// the chat behind it, bent at the rim (ui/SendModeGlass.kt); the glass, clear at the rim and dense behind the words;
// the water (ui/SendModeWaves.kt, which also owns the button's clock); then the ring or the glow, the highlight and the
// thin line along the edge (on Ultra send under the ring). Each part that moves has a layer of its own, so a tick of the clock redraws nothing else.
// With the low-spec switch of the device (LocalLowSpec) a button is one plain colour with a line in the same shape and place:
// no water, ring, lens or shadow, and nothing that asks for a frame.

/** A skill button is a square of this size with round corners. The rules below measure in dp from its left and its top. */
internal const val SKILL_DP = 60f
internal const val SKILL_CORNER_DP = 14f

private const val SQRT2 = 1.4142135f

/** The error function, to 1.5e-7 (Abramowitz and Stegun 7.1.26). */
private fun erf(x: Float): Float {
    val t = 1f / (1f + 0.3275911f * abs(x))
    val y = 1f - (((((1.0614054f * t - 1.4531521f) * t) + 1.4214138f) * t - 0.28449672f) * t + 0.2548296f) * t * exp(-x * x)
    return if (x < 0f) -y else y
}

/**
 * How much of a shape shows [inside] dp inside its edge (negative: outside it) once the shape is blurred like the
 * stylesheet's `blur([blur]px)`: half at the edge and a smooth fall to each side. Every soft picture of a button (its
 * dense middle, its soft ring, its shadow) is painted from this one curve.
 */
internal fun softEdge(inside: Float, blur: Float): Float = 0.5f * (1f + erf(inside / (blur * SQRT2)))

/** How far the point [x], [y] lies inside a square with round corners that stands [inset] inside the button (negative: outside it). */
private fun insideSquare(x: Float, y: Float, inset: Float, corner: Float): Float {
    val straight = SKILL_DP / 2 - inset - corner
    val qx = abs(x - SKILL_DP / 2) - straight
    val qy = abs(y - SKILL_DP / 2) - straight
    return corner - hypot(max(qx, 0f), max(qy, 0f)) - min(max(qx, qy), 0f)
}

/** How far the point [x], [y] lies inside the outline of a skill button (negative: outside it). */
internal fun skillInside(x: Float, y: Float): Float = insideSquare(x, y, 0f, SKILL_CORNER_DP)

/** The dense middle of the glass (the approved glass's `.core`): this far inside the edge and blurred like the stylesheet's `blur(4px)`. The icon and the name stand on it. */
internal const val CORE_INSET_DP = 5f
private const val CORE_CORNER_DP = 9f
private const val CORE_BLUR_DP = 4f

/** How far the point [x], [y] lies inside the edge of the dense middle (negative: outside it). */
internal fun coreInside(x: Float, y: Float): Float = insideSquare(x, y, CORE_INSET_DP, CORE_CORNER_DP)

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

/** The soft ring's opacity [inside] dp inside the rim. Its picture and the contrast check share this rule. */
internal fun ringSoftAlpha(inside: Float): Float = RING_SOFT_ALPHA * (softEdge(inside, RING_SOFT_BLUR_DP) - softEdge(inside - RING_SOFT_BAND_DP, RING_SOFT_BLUR_DP))

/** The shadow under a skill button (the mockup's `drop-shadow(0 4px 8px rgb(0 0 0 / .24))`, whose blur of 8 px is a blur of 4). */
private const val SHADE_ALPHA = 0.24f
private const val SHADE_DROP_DP = 4f
private const val SHADE_BLUR_DP = 4f
/** The shadow's picture reaches this far around the button; further out it is below one step of 8 bit colour. */
private const val SHADE_ROOM_DP = 16
/** The shadow ends this far under the button, behind the line of its edge: the glass is clear and would show it. */
private const val SHADE_UNDER_DP = 2f

/** The shadow's opacity at [x], [y]: none under the glass. */
internal fun skillShadeAlpha(x: Float, y: Float): Float =
    if (skillInside(x, y) > SHADE_UNDER_DP) 0f else SHADE_ALPHA * softEdge(skillInside(x, y - SHADE_DROP_DP), SHADE_BLUR_DP)

/** The highlight spot (the mockup's `.three`): an ellipse of 60 by 22 dp near the top left that fades out at three quarters of its reach. */
internal const val GLASS_SPOT_ALPHA = 0.12f
private const val SPOT_X = 0.3f
private const val SPOT_Y = 0.04f
private const val SPOT_REACH_DP = 60f
private const val SPOT_HEIGHT_DP = 22f
private const val GLOW_FADE = 0.75f

/** The spot's opacity at [x], [y]. */
internal fun glassSpotAlpha(x: Float, y: Float): Float =
    GLASS_SPOT_ALPHA * (1f - hypot((x - SKILL_DP * SPOT_X) / SPOT_REACH_DP, (y - SKILL_DP * SPOT_Y) / SPOT_HEIGHT_DP) / GLOW_FADE).coerceAtLeast(0f)

/** The red glow of Swarm send from below (the mockup's `radial-gradient(70% 90% at 50% 125%, …)`). */
internal const val SWARM_GLOW_ALPHA = 0.68f
private const val GLOW_Y = 1.25f
private const val GLOW_WIDTH = 0.7f
private const val GLOW_HEIGHT = 0.9f

/** The glow's opacity at [x], [y]. */
internal fun swarmGlowAlpha(x: Float, y: Float): Float =
    SWARM_GLOW_ALPHA * (1f - hypot((x / SKILL_DP - 0.5f) / GLOW_WIDTH, (y / SKILL_DP - GLOW_Y) / GLOW_HEIGHT) / GLOW_FADE).coerceAtLeast(0f)

/** The mockup's `--settle`: a move that runs a little past its end and comes to rest, as straight lines between these points. */
private val SETTLE_AT = floatArrayOf(0f, 0.07f, 0.20f, 0.32f, 0.43f, 0.54f, 0.66f, 0.82f, 1f)
private val SETTLE_TO = floatArrayOf(0f, 0.16f, 0.55f, 0.84f, 0.98f, 1.028f, 1.02f, 1.004f, 1f)

/** How the water sinks back after a press. */
internal fun settle(fraction: Float): Float {
    val at = fraction.coerceIn(0f, 1f)
    var i = 1
    while (at > SETTLE_AT[i]) i++
    val from = SETTLE_AT[i - 1]
    return SETTLE_TO[i - 1] + (SETTLE_TO[i] - SETTLE_TO[i - 1]) * (at - from) / (SETTLE_AT[i] - from)
}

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

internal fun sendModeIcon(mode: SendMode): ImageVector = if (mode == SendMode.Ultra) UltraIcon else SwarmIcon

/**
 * The moving glass of one skill button, from the bottom up: the chat behind it where the lens shows it, the glass, the
 * water, then the light. The clip around it gives it its corners. A press lifts the water and lets its fourth layer in.
 * [moved] is the button's way out of the send button.
 */
@SuppressLint("NewApi") // SendModeLens is reached only with a backdrop, and a backdrop exists only where sendGlassOf says Lens.
@Composable
internal fun BoxScope.SkillGlass(ultra: Boolean, pressed: Boolean, clock: WaveClock, backdrop: SendModeBackdrop?, moved: () -> Float) {
    val joined = animateFloatAsState(if (pressed) 1f else 0f, tween(if (pressed) 60 else 260), label = "wave-join")
    val swell = animateFloatAsState(if (pressed) 1f else 0f, if (pressed) tween(90) else tween(640, easing = Easing(::settle)), label = "wave-swell")
    if (backdrop != null) SendModeLens(backdrop, moved, Modifier.matchParentSize())
    Spacer(Modifier.matchParentSize().drawWithCache { glassBody(ultra) })
    Spacer(Modifier.matchParentSize().sendModeWater(ultra, clock, { joined.value }, { swell.value }))
    // Only the ring of Ultra send turns with the clock, so only it gets a layer: a tick redraws the ring and not the glass.
    // The layer is offscreen, because the soft ring is cut out of its turning colours inside it.
    Spacer(
        Modifier.matchParentSize().then(if (ultra) Modifier.graphicsLayer { compositingStrategy = CompositingStrategy.Offscreen } else Modifier)
            .drawWithCache { if (ultra) ultraLight(clock) else swarmLight() },
    )
}

/** The shadow that lifts a skill button off what lies under it, as strong as [shown] says. It reaches past the element, so no layer may cut it there. */
internal fun Modifier.skillShade(shown: () -> Float): Modifier = drawBehind { SkillShade.draw(this, alpha = shown()) }

/** A line of the width of [stroke] along the inside of the button's edge. */
private fun DrawScope.edgeStroke(brush: Brush, stroke: Stroke, alpha: Float = 1f) {
    val at = stroke.width / 2
    drawRoundRect(brush, Offset(at, at), Size(size.width - 2 * at, size.height - 2 * at), CornerRadius(SKILL_CORNER_DP.dp.toPx() - at), alpha, stroke)
}

/** The low-spec button (web/theme.css, `.send-mode` under `data-lite`): one plain [fill] with a 1dp [line] inside its edge. The clip of the button rounds the fill. */
internal fun DrawScope.plainSkill(fill: Color, line: Color) {
    drawRect(fill)
    edgeStroke(Brush.verticalGradient(listOf(line, line)), Stroke(1.dp.toPx()))
}

/**
 * A soft picture of a skill button, painted once, pixel by pixel. [ink] gives the colour (ARGB) at x, y. It is soft, so one pixel for every
 * [grain] dp is enough on every screen. It has [room] dp around the button.
 */
private class SoftPicture(grain: Int, private val room: Int = 0, ink: (x: Float, y: Float) -> Int) {
    private val image: ImageBitmap

    init {
        val side = (SKILL_DP.toInt() + 2 * room) / grain
        val pixels = IntArray(side * side) { i -> ink((i % side + 0.5f) * grain - room, (i / side + 0.5f) * grain - room) }
        image = Bitmap.createBitmap(pixels, side, side, Bitmap.Config.ARGB_8888).asImageBitmap()
    }

    fun draw(scope: DrawScope, alpha: Float = 1f, blend: BlendMode = BlendMode.SrcOver) = with(scope) {
        val out = room.dp.roundToPx()
        val whole = IntSize(size.width.roundToInt() + 2 * out, size.height.roundToInt() + 2 * out)
        drawImage(image, dstOffset = IntOffset(-out, -out), dstSize = whole, alpha = alpha, blendMode = blend)
    }
}

// The pictures are the same for every opening, so the app paints them once, at the first one.
private val SkillShade by lazy { SoftPicture(grain = 1, room = SHADE_ROOM_DP) { x, y -> ZigSend.shadow.copy(alpha = skillShadeAlpha(x, y)).toArgb() } }
private val UltraCore by lazy { corePicture(ZigSend.ultraCore) }
private val SwarmCore by lazy { corePicture(ZigSend.swarmCore) }
private val UltraRing by lazy { SoftPicture(grain = 1) { x, y -> Color.White.copy(alpha = ringSoftAlpha(skillInside(x, y))).toArgb() } }

private fun corePicture(tones: List<Color>) = SoftPicture(grain = 1) { x, y ->
    val at = ((y - CORE_INSET_DP) / (SKILL_DP - 2 * CORE_INSET_DP)).coerceIn(0f, 1f)
    fun tone(part: (Color) -> Float) = part(tones[0]) + (part(tones[1]) - part(tones[0])) * at
    Color(tone { it.red }, tone { it.green }, tone { it.blue }, coreAlphaAt(tone { it.alpha }, coreInside(x, y))).toArgb()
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
 * The glass itself, which never moves: clear over the whole button (the approved glass's `.mat`), and dense behind the icon and the
 * name (its `.core`), as a soft picture that is drawn straight onto the glass.
 */
private fun CacheDrawScope.glassBody(ultra: Boolean): DrawResult {
    val mat = Brush.verticalGradient(if (ultra) ZigSend.ultraMat else ZigSend.swarmMat)
    return onDrawBehind {
        drawRect(mat)
        (if (ultra) UltraCore else SwarmCore).draw(this)
    }
}

/** The thin line along the edge of the glass, and over it the light that the top of the glass catches. On Ultra send the ring lies over both. */
private fun DrawScope.glassEdge(line: Brush, lineAlpha: Float, highlight: Brush, stroke: Stroke) {
    edgeStroke(line, stroke, lineAlpha)
    edgeStroke(highlight, stroke)
}

/**
 * The light on Ultra send, over its water: the soft ring, the highlight, the edge of the glass and over it the rainbow ring. The rings
 * turn with [clock], which is read while drawing, so a turn redraws this layer and never recomposes. The soft ring is
 * its turning colours cut down to the picture of its band ([ringSoftAlpha]); the ring is one stroke along the
 * outline whose colours turn. A tick paints no picture again.
 */
private fun CacheDrawScope.ultraLight(clock: WaveClock): DrawResult {
    val ring = Stroke(2.dp.toPx())
    val middle = Offset(size.width / 2, size.height / 2)
    val sweep = SweepGradientShader(middle, ZigSend.rainbow)
    val soft = SweepGradientShader(middle, ZigSend.rainbowSoft)
    val sweepBrush = ShaderBrush(sweep)
    val softBrush = ShaderBrush(soft)
    val turned = android.graphics.Matrix()
    val line = Brush.verticalGradient(listOf(ZigSend.light, ZigSend.light))
    val highlight = Brush.verticalGradient(0f to ZigSend.light.copy(alpha = 0.5f), 0.45f to ZigSend.light.copy(alpha = 0f))
    val spot = glassSpot(ZigSend.light)
    val thin = Stroke(1.dp.toPx())
    return onDrawBehind {
        val turn = ringTurn(clock.nanos) + SWEEP_TOP
        // The soft ring comes first: nothing else is in this layer yet, so the cut touches only its colours.
        turned.setRotate(turn + RING_SOFT_TURN, middle.x, middle.y)
        soft.setLocalMatrix(turned)
        drawRect(softBrush)
        UltraRing.draw(this, blend = BlendMode.DstIn)
        spot()
        glassEdge(line, 0.3f, highlight, thin)
        turned.setRotate(turn, middle.x, middle.y)
        sweep.setLocalMatrix(turned)
        edgeStroke(sweepBrush, ring)
    }
}

/** The light on Swarm send, over its water: the red glow from below ([swarmGlowAlpha] is its rule), the highlight and the inner line. */
private fun CacheDrawScope.swarmLight(): DrawResult {
    val glowAt = Offset(size.width / 2, size.height * GLOW_Y)
    val glowReach = size.width * GLOW_WIDTH
    val glowSquash = size.height * GLOW_HEIGHT / glowReach
    val glow = Brush.radialGradient(0f to ZigSend.swarmGlow.copy(alpha = SWARM_GLOW_ALPHA), GLOW_FADE to ZigSend.swarmGlow.copy(alpha = 0f), center = glowAt, radius = glowReach)
    val line = Brush.verticalGradient(listOf(ZigSend.swarmLine, ZigSend.swarmLine))
    val highlight = Brush.verticalGradient(0f to ZigSend.swarmSheen.copy(alpha = 0.62f), 0.45f to ZigSend.swarmSheen.copy(alpha = 0f))
    val spot = glassSpot(ZigSend.swarmSheen)
    val thin = Stroke(1.dp.toPx())
    return onDrawBehind {
        scale(1f, glowSquash, glowAt) { drawCircle(glow, glowReach, glowAt) }
        spot()
        glassEdge(line, 0.34f, highlight, thin)
    }
}

/** What a mode does, shown by a long press on its button: the bubble of the work status cards (a surface that floats, 1dp line, 6dp corners). It scrolls where the screen is too low for it. */
@Composable
internal fun SendModeHelp(mode: SendMode, modifier: Modifier, hide: () -> Unit) {
    val shape = RoundedCornerShape(6.dp)
    Box(modifier.clip(shape).background(Zig.pop).border(1.dp, Zig.neutral, shape).clickable(onClick = hide).verticalScroll(rememberScrollState())
        .semantics { liveRegion = LiveRegionMode.Polite }.testTag("send-mode-help")) {
        CopyOnSelect(pane = true) {
            Text(
                tr(ScreensStrings, "screens.sendMode.${mode.code}.help"), color = Zig.text, fontSize = 13.sp, lineHeight = 19.sp,
                modifier = Modifier.padding(10.dp),
            )
        }
    }
}

/** The tag in the head of a message sent with [mode]: the button's icon and the mode's name, in the mockup's tag colours. */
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
        Icon(sendModeIcon(mode), contentDescription = null, tint = if (ultra) ZigSend.ultraTagIcon else ZigSend.swarmTagText, modifier = Modifier.size(12.dp))
        Text(
            tr(ScreensStrings, "screens.sendMode.${mode.code}.tag"), fontSize = 11.sp, fontWeight = FontWeight.SemiBold,
            style = LocalTextStyle.current.merge(if (ultra) TextStyle(brush = Brush.horizontalGradient(ZigSend.ultraTagName)) else TextStyle(color = ZigSend.swarmTagText)),
        )
    }
}
