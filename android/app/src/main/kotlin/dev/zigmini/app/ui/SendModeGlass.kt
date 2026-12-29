package dev.zigmini.app.ui

import android.graphics.ColorMatrix
import android.graphics.ColorMatrixColorFilter
import android.graphics.RuntimeShader
import android.graphics.Shader
import android.os.Build
import androidx.annotation.RequiresApi
import androidx.compose.foundation.layout.Spacer
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Matrix
import androidx.compose.ui.graphics.RenderEffect
import androidx.compose.ui.graphics.asComposeRenderEffect
import androidx.compose.ui.graphics.drawscope.withTransform
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.layer.GraphicsLayer
import androidx.compose.ui.graphics.layer.drawLayer
import androidx.compose.ui.graphics.rememberGraphicsLayer
import androidx.compose.ui.layout.LayoutCoordinates
import androidx.compose.ui.layout.onGloballyPositioned

// The see-through part of the send mode pills (work 270511de). Android 13 and newer: the messages behind a pill show
// through it, blurred a little, with more colour, and bent at the rim like the web's lens. Older versions get the same
// glass without that picture. Only platform and Compose features are used: the message area is recorded into a graphics
// layer, drawn again inside the pill, and a RuntimeShader bends it.

/** How a pill shows what lies behind it. */
internal enum class SendGlass {
    /** The glass and the water only: the messages show through it as they are. */
    Clear,
    /** The messages are drawn again inside the pill: blurred a little, with more colour, bent at the rim. */
    Lens,
}

/** The first Android version with RuntimeShader (13). */
private const val LENS_SDK = 33

/** The glass of an Android version. Every class of Android 13 stays behind this choice, so an older version never loads one. */
internal fun sendGlassOf(sdk: Int): SendGlass = if (sdk >= LENS_SDK) SendGlass.Lens else SendGlass.Clear

/**
 * The message area as the pills see it. It is recorded into [layer] only while a pill draws it ([users] above 0), so a
 * chat without pills pays nothing.
 */
internal class SendModeBackdrop(val layer: GraphicsLayer) {
    var users by mutableIntStateOf(0)
    var area: LayoutCoordinates? = null
}

/** The backdrop of this screen, or null where the glass is [SendGlass.Clear]. */
@Composable
internal fun rememberSendModeBackdrop(sdk: Int = Build.VERSION.SDK_INT): SendModeBackdrop? {
    if (sendGlassOf(sdk) != SendGlass.Lens) return null
    val layer = rememberGraphicsLayer()
    return remember(layer) { SendModeBackdrop(layer) }
}

/**
 * Marks the message area that lies behind the pills: while a pill is present its drawing is kept in [backdrop], on the
 * [page] colour the caller stands on (the page of the theme). The area has no background of its own (the screen paints
 * it further out), and a recording without one is clear between the letters: a pill would draw its bent copy over the
 * untouched messages and show both.
 */
internal fun Modifier.sendModeBackdrop(backdrop: SendModeBackdrop?, page: Color): Modifier = if (backdrop == null) this else this
    .onGloballyPositioned { backdrop.area = it }
    .drawWithContent {
        if (backdrop.users > 0) {
            backdrop.layer.record {
                drawRect(page)
                this@drawWithContent.drawContent()
            }
            drawLayer(backdrop.layer)
        } else {
            drawContent()
        }
    }

/**
 * The picture behind one pill, in a layer of its own under the glass: [backdrop] drawn where the pill stands, with the
 * lens on it. [moved] is the pill's way out of the send button; reading it places the picture again on every step of
 * that way. Nothing else redraws this layer: the water above it moves in another layer.
 */
@Composable
@RequiresApi(LENS_SDK)
internal fun SendModeLens(backdrop: SendModeBackdrop, moved: () -> Float, modifier: Modifier = Modifier) {
    DisposableEffect(backdrop) {
        backdrop.users++
        onDispose { backdrop.users-- }
    }
    val place = remember { LensPlace() }
    Spacer(
        modifier
            .onGloballyPositioned { place.pill = it }
            .graphicsLayer {
                renderEffect = place.effect(size, density)
                clip = true
            }
            .drawBehind {
                moved()
                val area = backdrop.area
                val pill = place.pill
                if (area == null || pill == null || !area.isAttached || !pill.isAttached) return@drawBehind
                // From the pill's own points to the message area's, through every scale and move of the pill; the other
                // way round puts the recorded area exactly behind the pill.
                place.matrix.reset()
                area.transformFrom(pill, place.matrix)
                place.matrix.invert()
                withTransform({ transform(place.matrix) }) { drawLayer(backdrop.layer) }
            },
    )
}

/** Where one pill stands, and the lens made for its size (made again only when the size changes). */
@RequiresApi(LENS_SDK)
private class LensPlace {
    var pill: LayoutCoordinates? = null
    val matrix = Matrix()
    private var madeFor = Size.Unspecified
    private var made: RenderEffect? = null

    fun effect(size: Size, density: Float): RenderEffect? {
        if (size.width <= 0f || size.height <= 0f) return null
        if (size != madeFor) {
            madeFor = size
            made = LensEffect.of(size, density)
        }
        return made
    }
}

/** The lens itself. Only [SendModeLens] reaches this object, so its Android 13 classes load on Android 13 and newer only. */
@RequiresApi(LENS_SDK)
private object LensEffect {
    /** The web's `lensMap` (web/sendmode.js) with its displacement scale, in dp. The lens follows the pill's corners ([SEND_MODE_CORNER_DP]). */
    private const val EDGE_DP = 6f
    private const val SCALE_DP = -46f
    /** The map's inner part is blurred by 5 px there; this half width gives the same soft step. */
    private const val SOFT_DP = 9f
    private const val INNER_PULL = 0.92f
    private const val NEUTRAL = 128f / 255f
    /** `blur(1.5px) saturate(1.7)` of the web's backdrop. */
    private const val BLUR_DP = 1.5f
    private const val SATURATION = 1.7f

    /**
     * The displacement map as a formula: red falls from left to right and moves the picture sideways, blue grows from
     * top to bottom and moves it up and down, and a soft inner pill pulls both to the neutral value, so only the rim bends.
     */
    private const val SHADER = """
        uniform shader content;
        uniform float2 size;
        uniform float corner;
        uniform float edge;
        uniform float soft;
        uniform float scale;
        half4 main(float2 p) {
            float2 map = float2(1.0 - p.x / size.x, p.y / size.y);
            float radius = max(min(corner, size.y * 0.5) - edge, 0.0);
            float2 q = abs(p - size * 0.5) - (size * 0.5 - edge - radius);
            float outside = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - radius;
            float inner = $INNER_PULL * (1.0 - smoothstep(-soft, soft, outside));
            map = mix(map, float2($NEUTRAL), inner);
            return content.eval(p + scale * (map - 0.5));
        }
    """

    fun of(size: Size, density: Float): RenderEffect {
        val shader = RuntimeShader(SHADER).apply {
            setFloatUniform("size", size.width, size.height)
            setFloatUniform("corner", SEND_MODE_CORNER_DP * density)
            setFloatUniform("edge", EDGE_DP * density)
            setFloatUniform("soft", SOFT_DP * density)
            setFloatUniform("scale", SCALE_DP * density)
        }
        val bent = android.graphics.RenderEffect.createRuntimeShaderEffect(shader, "content")
        val blur = BLUR_DP * density
        val blurred = android.graphics.RenderEffect.createBlurEffect(blur, blur, bent, Shader.TileMode.CLAMP)
        val colour = ColorMatrixColorFilter(ColorMatrix().apply { setSaturation(SATURATION) })
        return android.graphics.RenderEffect.createColorFilterEffect(colour, blurred).asComposeRenderEffect()
    }
}
