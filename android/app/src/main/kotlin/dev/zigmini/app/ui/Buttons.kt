package dev.zigmini.app.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsFocusedAsState
import androidx.compose.foundation.interaction.collectIsPressedAsState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicText
import androidx.compose.foundation.text.selection.DisableSelection
import androidx.compose.material3.LocalContentColor
import androidx.compose.material3.LocalTextStyle
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.Immutable
import androidx.compose.runtime.ReadOnlyComposable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.draw.drawWithCache
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.RoundRect
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.ClipOp
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.PathOperation
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.clipPath
import androidx.compose.ui.graphics.drawscope.inset
import androidx.compose.ui.graphics.layer.CompositingStrategy
import androidx.compose.ui.graphics.layer.drawLayer
import androidx.compose.ui.graphics.lerp
import androidx.compose.ui.layout.Layout
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Constraints
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.IntSize
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlin.math.ceil
import kotlin.math.max
import kotlin.math.min

/*
 * The one button of the app in its two approved materials (work 52664c6d), with the values of web/theme.css. Liquid is the
 * default: a tint under a gloss, a 1dp rim inside the edge, a highlight under the upper edge, a glow inside and a soft shadow
 * below. The low-spec switch of the device (LocalLowSpec) swaps in one opaque colour with a 1dp line inside the edge. Both
 * only draw behind the button, so it has the same size and the same place in either. Nothing is blurred and nothing moves:
 * a soft edge is a few lines that get fainter, and a press changes the colours at once.
 */

/**
 * What a button is for. [Plain]: close, attach, a choice. [Main]: the way on (send, save) and the chosen one. [Stop]: stop, and
 * the confirmation of a removal. [Danger]: a plain button that only leads to such a confirmation, or says no.
 */
enum class ButtonKind { Plain, Main, Stop, Danger }

/**
 * What a button shows in one state. [fill] lies under the gloss, which runs from [g1] at the top to [g3] at the bottom.
 * [rim] is the 1dp line inside the edge, [top] the highlight under the upper edge, [glow] the light inside the edge, [drop]
 * the shadow below and [sink] the shade a press leaves under the upper edge. A part a state does not have is clear.
 */
@Immutable
internal data class ButtonLook(
    val ink: Color,
    val fill: Color,
    val rim: Color,
    val g1: Color = Color.Transparent,
    val g3: Color = Color.Transparent,
    val top: Color = Color.Transparent,
    val glow: Color = Color.Transparent,
    val drop: Color = Color.Transparent,
    val sink: Color = Color.Transparent,
)

/** The three states of one kind in one theme and one material. */
internal class ButtonStates(val rest: ButtonLook, val pressed: ButtonLook, val off: ButtonLook)

private const val WHITE = 0xFFFFFFFF
private const val BLACK = 0xFF000000

private fun tint(rgb: Long, alpha: Float): Color = Color(rgb).copy(alpha = alpha)

/** The liquid glass of one kind in one theme, from the variables of its rule in web/theme.css: at rest, `:active` and `:disabled`. */
private fun liquid(
    ink: Color, tint: Color, rim: Color, glow: Color, top: Color, drop: Color, g1: Color, g3: Color,
    pressedTint: Color, pressedRim: Color, sink: Color,
    offInk: Color, offTint: Color, offRim: Color, offGlow: Color, offTop: Color,
): ButtonStates {
    val rest = ButtonLook(ink, tint, rim, g1, g3, top, glow, drop)
    return ButtonStates(
        rest = rest,
        // A press keeps the tint and the rim alone, under the shade it leaves at the upper edge.
        pressed = ButtonLook(ink, pressedTint, pressedRim, sink = sink),
        // Switched off, the words fade by their colour, the gloss stays and the shadow goes.
        off = rest.copy(ink = offInk, fill = offTint, rim = offRim, glow = offGlow, top = offTop, drop = Color.Transparent),
    )
}

/** The low-spec material of one kind in one theme: one opaque colour and a 1dp line, at rest, pressed and switched off. */
private fun flat(ink: Color, fill: Long, line: Long, pressedFill: Long, pressedLine: Long, offInk: Long, offFill: Long, offLine: Long) = ButtonStates(
    rest = ButtonLook(ink, Color(fill), Color(line)),
    pressed = ButtonLook(ink, Color(pressedFill), Color(pressedLine)),
    off = ButtonLook(Color(offInk), Color(offFill), Color(offLine)),
)

/**
 * Danger is Plain with the danger ink and the danger line. Switched off it has the line of a Plain that is switched off, and
 * [offInk] for its words: the faded danger ink on the glass, the grey of a Plain in the low-spec material (web/style.css,
 * `.text-btn.danger`).
 */
private fun danger(plain: ButtonStates, ink: Color, line: Color, offInk: Color) =
    ButtonStates(plain.rest.copy(ink = ink, rim = line), plain.pressed.copy(ink = ink, rim = line), plain.off.copy(ink = offInk))

private val SINK_LIGHT = tint(0xFF1F2128, 0.2f)
private val SINK_DARK = tint(BLACK, 0.349f)

private val PLAIN_GLASS_LIGHT = liquid(
    ink = ZigColors.Light.text, tint = tint(0xFF2A2C35, 0.047f), rim = tint(0xFF1F2128, 0.18f), glow = tint(WHITE, 0.8f), top = Color(WHITE),
    drop = tint(0xFF1F2128, 0.102f), g1 = tint(WHITE, 0.451f), g3 = tint(WHITE, 0.349f),
    pressedTint = tint(0xFF2A2C35, 0.102f), pressedRim = tint(0xFF1F2128, 0.271f), sink = SINK_LIGHT,
    offInk = ZigColors.Light.text.copy(alpha = 0.42f), offTint = tint(0xFF2A2C35, 0.024f), offRim = tint(0xFF1F2128, 0.098f),
    offGlow = tint(WHITE, 0.4f), offTop = tint(WHITE, 0.502f),
)
private val PLAIN_GLASS_DARK = liquid(
    ink = ZigColors.Dark.text, tint = tint(WHITE, 0.051f), rim = tint(WHITE, 0.169f), glow = tint(WHITE, 0.078f), top = tint(WHITE, 0.169f),
    drop = tint(BLACK, 0.161f), g1 = tint(WHITE, 0.039f), g3 = tint(WHITE, 0.02f),
    pressedTint = tint(WHITE, 0.114f), pressedRim = tint(WHITE, 0.251f), sink = SINK_DARK,
    offInk = ZigColors.Dark.text.copy(alpha = 0.42f), offTint = tint(WHITE, 0.024f), offRim = tint(WHITE, 0.094f),
    offGlow = tint(WHITE, 0.039f), offTop = tint(WHITE, 0.086f),
)

private val GLASS_LIGHT = mapOf(
    ButtonKind.Plain to PLAIN_GLASS_LIGHT,
    ButtonKind.Main to liquid(
        ink = Color(0xFF3E22B0), tint = tint(0xFF6D4AE0, 0.302f), rim = tint(0xFF6D4AE0, 0.451f), glow = tint(WHITE, 0.702f), top = tint(WHITE, 0.902f),
        drop = tint(0xFF4C2FC4, 0.2f), g1 = tint(WHITE, 0.22f), g3 = tint(WHITE, 0.102f),
        pressedTint = tint(0xFF6D4AE0, 0.482f), pressedRim = tint(0xFF6D4AE0, 0.675f), sink = SINK_LIGHT,
        offInk = tint(0xFF3E22B0, 0.42f), offTint = tint(0xFF6D4AE0, 0.149f), offRim = tint(0xFF6D4AE0, 0.247f),
        offGlow = tint(WHITE, 0.353f), offTop = tint(WHITE, 0.451f),
    ),
    ButtonKind.Stop to liquid(
        ink = Color(0xFF9A3239), tint = tint(0xFFB4474F, 0.2f), rim = tint(0xFFB4474F, 0.4f), glow = tint(WHITE, 0.702f), top = tint(WHITE, 0.902f),
        drop = tint(0xFFB4474F, 0.161f), g1 = tint(WHITE, 0.22f), g3 = tint(WHITE, 0.102f),
        pressedTint = tint(0xFFB4474F, 0.322f), pressedRim = tint(0xFFB4474F, 0.6f), sink = SINK_LIGHT,
        offInk = tint(0xFF9A3239, 0.42f), offTint = tint(0xFFB4474F, 0.102f), offRim = tint(0xFFB4474F, 0.22f),
        offGlow = tint(WHITE, 0.353f), offTop = tint(WHITE, 0.451f),
    ),
    ButtonKind.Danger to danger(PLAIN_GLASS_LIGHT, ZigColors.Light.dangerInk, ZigColors.Light.dangerLine, offInk = ZigColors.Light.dangerInk.copy(alpha = 0.42f)),
)
private val GLASS_DARK = mapOf(
    ButtonKind.Plain to PLAIN_GLASS_DARK,
    ButtonKind.Main to liquid(
        ink = Color(0xFFF1EDFF), tint = tint(0xFF7F62F2, 0.361f), rim = tint(0xFFC2B4FF, 0.4f), glow = tint(0xFFD6CCFF, 0.18f), top = tint(WHITE, 0.259f),
        drop = tint(BLACK, 0.22f), g1 = tint(WHITE, 0.059f), g3 = tint(WHITE, 0.031f),
        pressedTint = tint(0xFF7F62F2, 0.576f), pressedRim = tint(0xFFC2B4FF, 0.6f), sink = SINK_DARK,
        offInk = tint(0xFFF1EDFF, 0.42f), offTint = tint(0xFF7F62F2, 0.18f), offRim = tint(0xFFC2B4FF, 0.22f),
        offGlow = tint(0xFFD6CCFF, 0.09f), offTop = tint(WHITE, 0.129f),
    ),
    ButtonKind.Stop to liquid(
        ink = Color(0xFFFFDFE0), tint = tint(0xFFE0606A, 0.271f), rim = tint(0xFFF2A0A5, 0.38f), glow = tint(0xFFFFD2D4, 0.161f), top = tint(WHITE, 0.239f),
        drop = tint(BLACK, 0.22f), g1 = tint(WHITE, 0.059f), g3 = tint(WHITE, 0.031f),
        pressedTint = tint(0xFFE0606A, 0.431f), pressedRim = tint(0xFFF2A0A5, 0.573f), sink = SINK_DARK,
        offInk = tint(0xFFFFDFE0, 0.42f), offTint = tint(0xFFE0606A, 0.133f), offRim = tint(0xFFF2A0A5, 0.208f),
        offGlow = tint(0xFFFFD2D4, 0.078f), offTop = tint(WHITE, 0.118f),
    ),
    ButtonKind.Danger to danger(PLAIN_GLASS_DARK, ZigColors.Dark.dangerInk, ZigColors.Dark.dangerLine, offInk = ZigColors.Dark.dangerInk.copy(alpha = 0.42f)),
)

private val PLAIN_FLAT_LIGHT = flat(ZigColors.Light.text, 0xFFFFFFFF, 0xFFC4C7D0, 0xFFE1E3E9, 0xFF9A9FAD, 0xFF6A6E7B, 0xFFF3F4F6, 0xFFE0E2E8)
private val PLAIN_FLAT_DARK = flat(ZigColors.Dark.text, 0xFF3F4149, 0xFF5F626C, 0xFF34363C, 0xFF868A96, 0xFFA3A8B2, 0xFF383A40, 0xFF4A4C54)

private val FLAT_LIGHT = mapOf(
    ButtonKind.Plain to PLAIN_FLAT_LIGHT,
    ButtonKind.Main to flat(ZigColors.Light.onFill, 0xFF5538D1, 0xFF4527B8, 0xFF38219A, 0xFF2B1580, 0xFF665B96, 0xFFE9E5F6, 0xFFD5CDEE),
    ButtonKind.Stop to flat(ZigColors.Light.onFill, 0xFFB4474F, 0xFF9C3A42, 0xFF842E36, 0xFF6E242B, 0xFF8A4D52, 0xFFF5E4E5, 0xFFE8CBCD),
    ButtonKind.Danger to danger(PLAIN_FLAT_LIGHT, ZigColors.Light.dangerInk, Color(0xFFD9A3A7), offInk = PLAIN_FLAT_LIGHT.off.ink),
)
private val FLAT_DARK = mapOf(
    ButtonKind.Plain to PLAIN_FLAT_DARK,
    ButtonKind.Main to flat(ZigColors.Dark.onFill, 0xFF6649E0, 0xFF8A72F0, 0xFF5538D1, 0xFF8A72F0, 0xFFACA4CC, 0xFF3F3B52, 0xFF524C6B),
    ButtonKind.Stop to flat(ZigColors.Dark.onFill, 0xFFB4474F, 0xFFD4777D, 0xFF8C3239, 0xFFC4666D, 0xFFCFA3A6, 0xFF4A393C, 0xFF5F484C),
    ButtonKind.Danger to danger(PLAIN_FLAT_DARK, ZigColors.Dark.dangerInk, Color(0xFFA9696F), offInk = PLAIN_FLAT_DARK.off.ink),
)

private fun buttonStates(kind: ButtonKind, dark: Boolean, lowSpec: Boolean): ButtonStates {
    val table = if (lowSpec) {
        if (dark) FLAT_DARK else FLAT_LIGHT
    } else {
        if (dark) GLASS_DARK else GLASS_LIGHT
    }
    return table.getValue(kind)
}

/**
 * The look of a [kind] in the [dark] or the light theme, in the low-spec material or the liquid one. A button that is
 * switched off shows that also while a finger is on it. This function and [buttonStates] are written without inline helpers
 * or default arguments on purpose: LookMutationTest mutates their bytecode.
 */
internal fun buttonLook(kind: ButtonKind, dark: Boolean, lowSpec: Boolean, pressed: Boolean, enabled: Boolean): ButtonLook {
    val states = buttonStates(kind, dark, lowSpec)
    if (!enabled) return states.off
    if (pressed) return states.pressed
    return states.rest
}

/** The look of a [kind] here: in the theme and the material of this place. */
@Composable
@ReadOnlyComposable
internal fun zigButtonLook(kind: ButtonKind, pressed: Boolean = false, enabled: Boolean = true): ButtonLook =
    buttonLook(kind, Zig.dark, LocalLowSpec.current, pressed, enabled)

/** The mockup's corners: 9dp on a text button and 13dp on a 44dp tool button. A chip has 8dp. */
internal object ButtonCorner {
    val Text = 9.dp
    val Tool = 13.dp
}

/** A finger needs this much height, and this much width, whatever the glass shows. */
internal val TOUCH_MIN = 44.dp
/** The glass of a text button: the web's `--control-h`, which is its 13sp label on an 18sp line with 9dp above and below. */
private val TEXT_HEIGHT = 36.dp
private val TEXT_PADDING = PaddingValues(horizontal = 16.dp, vertical = 9.dp)

/**
 * A soft edge without a blur: lines of one dp, each a step further from the edge and fainter. A number is how much of a
 * shadow is left half a dp, one and a half dp and so on past its edge: 0.5 * (1 - erf(d / (sigma * sqrt 2))), where sigma
 * is half the blur of the stylesheet's rule (`0 1px 4px`, `inset 0 0 5px`, `inset 0 2px 3px`).
 */
private val DROP_FADE = floatArrayOf(0.40f, 0.23f, 0.11f, 0.04f)
private val GLOW_FADE = floatArrayOf(0.42f, 0.27f, 0.16f, 0.08f, 0.04f)
private val SINK_FADE = floatArrayOf(0.37f, 0.16f, 0.05f)
private const val DROP_DOWN_DP = 1f
/** The highlight and the shade of a press lie this far under the upper edge. */
private const val EDGE_DOWN_DP = 2f
/** The gloss is clear from here down to where its lower part begins (the stylesheet's `55%`). */
private const val GLOSS_CLEAR = 0.55f

/** A line along the outline, its middle [inset] dp inside it (outside, where negative) and [down] px lower. */
private fun DrawScope.edgeLine(color: Color, inset: Float, radius: Float, unit: Float, down: Float, width: Float) {
    val at = inset * unit
    drawRoundRect(color, Offset(at, at + down), Size(size.width - 2 * at, size.height - 2 * at), CornerRadius((radius - at).coerceAtLeast(0f)), style = Stroke(width))
}

/** [fade] as lines along the outline: the first one half a dp inside it ([inward]) or outside it, each next one a dp further. */
private fun DrawScope.fadingLines(color: Color, fade: FloatArray, inward: Boolean, radius: Float, unit: Float, down: Float) {
    for ((step, share) in fade.withIndex()) {
        val inset = if (inward) step + 0.5f else -(step + 0.5f)
        edgeLine(color.copy(alpha = color.alpha * share), inset, radius, unit, down, unit)
    }
}

/** The line of the keyboard's focus, as the stylesheet's outline: 2dp wide, 2dp outside an element with corners of [corner]. */
internal fun Modifier.focusRing(color: Color, corner: Dp): Modifier = drawBehind {
    val width = 2.dp.toPx()
    // The middle of the line: its 2dp away from the edge, and half of its own width.
    val out = 2.dp.toPx() + width / 2
    drawRoundRect(color, Offset(-out, -out), Size(size.width + 2 * out, size.height + 2 * out), CornerRadius(corner.toPx() + out), style = Stroke(width))
}

/**
 * Draws [look] behind this element with corners of [corner]. It only draws: the element keeps its size and its place, in
 * the liquid material and in the low-spec one. The shadow lies outside the element, as the stylesheet's does.
 *
 * The liquid material is some twenty lines and shapes. It is painted once into a layer of its own, and a frame only lays that picture down:
 * while the water of the skill buttons moves, the screen is drawn 24 times a second, and the lines of every button on it with it.
 */
internal fun Modifier.zigGlass(look: ButtonLook, corner: Dp = ButtonCorner.Text): Modifier = zigGlass(look) { corner }

/** The same for corners on the move: another [corner] paints the material again and composes nothing. */
internal fun Modifier.zigGlass(look: ButtonLook, corner: () -> Dp): Modifier = drawWithCache {
    val unit = 1.dp.toPx()
    val radius = min(corner().toPx(), min(size.width, size.height) / 2)
    val outline = Path().apply { addRoundRect(RoundRect(0f, 0f, size.width, size.height, CornerRadius(radius))) }
    // An inset shadow without a blur falls where the outline is and the same outline a little lower is not.
    val lowered = Path().apply { addRoundRect(RoundRect(0f, EDGE_DOWN_DP * unit, size.width, size.height + EDGE_DOWN_DP * unit, CornerRadius(radius))) }
    val upperEdge = Path().apply { op(outline, lowered, PathOperation.Difference) }
    // The clear middle of the gloss keeps the colour of its top: a clear black would grey the way to it.
    val gloss = if (look.g1.alpha == 0f && look.g3.alpha == 0f) null else Brush.verticalGradient(0f to look.g1, GLOSS_CLEAR to look.g1.copy(alpha = 0f), 1f to look.g3)
    val material: DrawScope.() -> Unit = {
        if (look.drop.alpha > 0f) clipPath(outline, ClipOp.Difference) { fadingLines(look.drop, DROP_FADE, inward = false, radius, unit, DROP_DOWN_DP * unit) }
        drawPath(outline, look.fill)
        if (gloss != null) drawPath(outline, gloss)
        if (look.glow.alpha > 0f) fadingLines(look.glow, GLOW_FADE, inward = true, radius, unit, 0f)
        if (look.top.alpha > 0f) drawPath(upperEdge, look.top)
        if (look.sink.alpha > 0f) {
            drawPath(upperEdge, look.sink)
            clipPath(outline) { fadingLines(look.sink, SINK_FADE, inward = true, radius, unit, EDGE_DOWN_DP * unit) }
        }
        edgeLine(look.rim, 0.5f, radius, unit, 0f, unit)
    }
    // The low-spec material is one fill and one line: a picture of it would save nothing.
    if (gloss == null && look.drop.alpha == 0f && look.glow.alpha == 0f && look.top.alpha == 0f && look.sink.alpha == 0f) return@drawWithCache onDrawBehind(material)
    // The picture reaches past the element as far as the shadow does.
    val room = ceil((DROP_FADE.size + DROP_DOWN_DP) * unit)
    val glass = size
    val whole = IntSize(ceil(glass.width + 2 * room).toInt(), ceil(glass.height + 2 * room).toInt())
    val picture = obtainGraphicsLayer()
    picture.compositingStrategy = CompositingStrategy.Offscreen
    picture.topLeft = IntOffset(-room.toInt(), -room.toInt())
    picture.record(this, layoutDirection, whole) { inset(room, room, whole.width - room - glass.width, whole.height - room - glass.height, material) }
    onDrawBehind { drawLayer(picture) }
}

/**
 * A button in the material of its [kind]: [content] stands in a row on the glass and takes the ink as its content colour.
 * The glass is at least [height] high. The button itself is at least [TOUCH_MIN] high and wide, with the glass in its
 * middle, and where its place is wider the glass fills the width. A press and the focus show in the material at once, so
 * there is no ripple.
 */
@Composable
internal fun GlassButton(
    kind: ButtonKind,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    enabled: Boolean = true,
    corner: Dp = ButtonCorner.Text,
    padding: PaddingValues = TEXT_PADDING,
    height: Dp = TEXT_HEIGHT,
    content: @Composable RowScope.() -> Unit,
) {
    val source = remember { MutableInteractionSource() }
    val pressed by source.collectIsPressedAsState()
    val focused by source.collectIsFocusedAsState()
    val look = zigButtonLook(kind, pressed, enabled)
    val ring = if (focused) Modifier.focusRing(Zig.focus, corner) else Modifier
    Layout(
        content = {
            Row(
                ring.zigGlass(look, corner).heightIn(min = height).padding(padding),
                horizontalArrangement = Arrangement.Center,
                verticalAlignment = Alignment.CenterVertically,
            ) { CompositionLocalProvider(LocalContentColor provides look.ink) { DisableSelection { content() } } }
        },
        modifier = modifier.clickable(interactionSource = source, indication = null, enabled = enabled, role = Role.Button, onClick = onClick),
    ) { measurables, constraints ->
        val touch = TOUCH_MIN.roundToPx()
        val glass = measurables.single().measure(constraints.copy(minWidth = max(constraints.minWidth, min(touch, constraints.maxWidth)), minHeight = 0))
        val high = max(glass.height, touch).coerceIn(constraints.minHeight, constraints.maxHeight)
        layout(glass.width, high) { glass.place(0, (high - glass.height) / 2) }
    }
}

/**
 * The text button. Its label is 13sp, bold on [ButtonKind.Main]; [singleLine] keeps it on one line. An optional
 * [description] stands under the label (a question option's explanation), and [trailing] after it.
 */
@Composable
internal fun PillButton(
    label: String,
    kind: ButtonKind,
    enabled: Boolean = true,
    modifier: Modifier = Modifier,
    singleLine: Boolean = false,
    description: String? = null,
    trailing: (@Composable RowScope.() -> Unit)? = null,
    onClick: () -> Unit,
) {
    GlassButton(kind, onClick, modifier, enabled) {
        if (description.isNullOrBlank()) {
            ButtonLabel(label, kind, singleLine)
        } else {
            Column {
                ButtonLabel(label, kind, singleLine)
                // A link keeps the colour of its text here: the link colour would be a second ink on the button.
                OptionMarkdown(description, LocalContentColor.current, link = Color.Unspecified)
            }
        }
        trailing?.invoke(this)
    }
}

@Composable
private fun ButtonLabel(label: String, kind: ButtonKind, singleLine: Boolean) {
    Text(
        label, fontSize = 13.sp, lineHeight = 18.sp, letterSpacing = 0.sp, fontWeight = if (kind == ButtonKind.Main) FontWeight.Bold else FontWeight.SemiBold,
        maxLines = if (singleLine) 1 else Int.MAX_VALUE, overflow = TextOverflow.Ellipsis,
    )
}

private val SWITCH_WIDTH = 44.dp
private val SWITCH_HEIGHT = 26.dp
/** A switch that cannot be used fades (the stylesheet's `.switch:disabled`). */
private const val SWITCH_OFF_ALPHA = 0.5f

/**
 * The mockup's switch: a track of 44 by 26dp, the accent while it is on, with a 20dp knob, in the middle of a 44dp touch
 * height. It says on or off like any switch. The knob glides to its other end ([glidingMark]) and the track takes its colour by as
 * much as the knob has come; a change on the way turns it back from where it is. [checked] is null while the value is not known yet:
 * the switch shows off, and the value that is read then stands at once.
 */
@Composable
internal fun ZigSwitch(checked: Boolean?, onCheckedChange: (Boolean) -> Unit, modifier: Modifier = Modifier, enabled: Boolean = true) {
    val source = remember { MutableInteractionSource() }
    val focused by source.collectIsFocusedAsState()
    val ring = if (focused) Modifier.focusRing(Zig.focus, SWITCH_HEIGHT / 2) else Modifier
    val on = checked == true
    // A value that is read for the first time is no change: its mark begins anew, in its place.
    val mark = key(checked != null) { glidingMark(if (on) 1 else 0) }
    val accent = Zig.accent
    val off = Zig.switchOff
    Box(
        modifier.toggleable(value = on, interactionSource = source, indication = null, enabled = enabled, role = Role.Switch, onValueChange = onCheckedChange)
            .size(SWITCH_WIDTH, TOUCH_MIN).alpha(if (enabled) 1f else SWITCH_OFF_ALPHA),
        contentAlignment = Alignment.Center,
    ) {
        Layout(
            content = { Box(Modifier.size(20.dp).clip(CircleShape).background(Zig.onFill)) },
            modifier = ring.size(SWITCH_WIDTH, SWITCH_HEIGHT).clip(CircleShape).drawBehind { drawRect(lerp(off, accent, mark())) }.padding(3.dp),
        ) { measurables, constraints ->
            val knob = measurables.single().measure(constraints.copy(minWidth = 0, minHeight = 0))
            val room = (constraints.maxWidth - knob.width).toFloat()
            layout(constraints.maxWidth, constraints.maxHeight) {
                knob.place(markPlace(mark(), room), Alignment.CenterVertically.align(knob.height, constraints.maxHeight))
            }
        }
    }
}

/** A word of a [WordSwitch]. A press on the chosen one does nothing. */
internal class SwitchWord(val text: String, val tag: String, val chosen: Boolean, val choose: () -> Unit)

/** The corners of the ground of the chosen word of a [WordSwitch], and of the line of the focus around a word. */
private val WORD_CORNER = 7.dp

/**
 * One of a few words in one frame, the chosen one on the field colour. TalkBack hears [name] with it. The small one, 28dp high, stands
 * in a line of small text; the [large] one is a control of its own, a 44dp press with the text of a button.
 *
 * The ground of the chosen word is one mark under the words. It glides to the next chosen one ([glidingMark]) and gets its width on
 * the way, and a word takes the strong ink by as much as the mark covers it. The mark is counted in words and drawn where they stand,
 * so a new language, font or width has it in place.
 */
@Composable
internal fun WordSwitch(name: String, words: List<SwitchWord>, modifier: Modifier = Modifier, large: Boolean = false) {
    val shape = RoundedCornerShape(9.dp)
    val mark = glidingMark(words.indexOfFirst { it.chosen })
    // Where each word begins and where the last one ends, in px: the placing says it and the drawing reads it.
    val edges = remember { mutableStateOf(IntArray(0)) }
    val ground = Zig.input
    val line = Zig.neutral
    Layout(
        content = { for ((at, word) in words.withIndex()) SwitchWordButton(word, large) { markCover(mark(), at) } },
        modifier = modifier.background(Zig.deep, shape).border(1.dp, line, shape).padding(3.dp)
            .drawBehind {
                val at = mark()
                val radius = WORD_CORNER.toPx()
                // As Modifier.border draws a line: whole px wide, inside the edge.
                val wide = ceil(1.dp.toPx())
                inset(markEdge(at, edges.value).toFloat(), 0f, size.width - markEdge(at + 1f, edges.value), 0f) {
                    drawRoundRect(ground, cornerRadius = CornerRadius(radius))
                    edgeLine(line, 0.5f, radius, wide, 0f, wide)
                }
            }
            .selectableGroup().semantics { contentDescription = name },
    ) { measurables, constraints ->
        // As a row lays them out: each word as wide as it is, one after the other, in the middle of the height.
        val starts = IntArray(measurables.size + 1)
        val items = measurables.mapIndexed { at, word ->
            val room = if (constraints.hasBoundedWidth) constraints.maxWidth - starts[at] else Constraints.Infinity
            word.measure(Constraints(maxWidth = room, maxHeight = constraints.maxHeight)).also { starts[at + 1] = starts[at] + it.width }
        }
        val high = items.maxOf { it.height }.coerceIn(constraints.minHeight, constraints.maxHeight)
        layout(starts.last().coerceIn(constraints.minWidth, constraints.maxWidth), high) {
            edges.value = starts
            for ((at, item) in items.withIndex()) item.place(starts[at], Alignment.CenterVertically.align(item.height, high))
        }
    }
}

/** A word of a [WordSwitch]. Its ink is the strong one by as much as the mark has [covered] it. */
@Composable
private fun SwitchWordButton(word: SwitchWord, large: Boolean, covered: () -> Float) {
    val source = remember { MutableInteractionSource() }
    val focused by source.collectIsFocusedAsState()
    val strong = Zig.strong
    val muted = Zig.muted
    Box(
        Modifier.then(if (focused) Modifier.focusRing(Zig.focus, WORD_CORNER) else Modifier)
            .selectable(selected = word.chosen, interactionSource = source, indication = null, role = Role.RadioButton) { if (!word.chosen) word.choose() }
            .heightIn(min = if (large) TOUCH_MIN - 6.dp else 22.dp).padding(horizontal = if (large) 16.dp else 8.dp).testTag(word.tag),
        contentAlignment = Alignment.Center,
    ) {
        DisableSelection {
            BasicText(
                word.text, style = LocalTextStyle.current.merge(fontSize = if (large) 13.sp else 12.sp, lineHeight = if (large) 19.sp else 17.sp, fontWeight = FontWeight.SemiBold),
                maxLines = 1, color = { lerp(muted, strong, covered()) },
            )
        }
    }
}
