package dev.zigmini.app.ui

import android.provider.Settings
import androidx.compose.animation.core.withInfiniteAnimationFrameNanos
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.MotionDurationScale
import androidx.compose.ui.draw.drawWithCache
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.BlendMode
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.CompositingStrategy
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.drawscope.scale
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.layer.CompositingStrategy as PictureCompositing
import androidx.compose.ui.graphics.layer.GraphicsLayer
import androidx.compose.ui.graphics.layer.drawLayer
import androidx.compose.ui.graphics.rememberGraphicsLayer
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.unit.IntSize
import androidx.compose.ui.unit.dp
import dev.zigmini.app.BuildConfig
import kotlinx.coroutines.delay
import kotlin.math.PI
import kotlin.math.ceil
import kotlin.math.cos
import kotlin.math.hypot
import kotlin.math.min
import kotlin.math.sin
import kotlin.random.Random

// The water inside the two send mode pills (work 270511de, after the approved "moving glass" mockup): the layer table,
// the clock that moves the layers and the ring, the switch that stops them, and the drawing. This file is the only owner
// of how the waves are produced, so another way to produce them can take its place; the pill's only entries are
// waveStarts, rememberWaveClock, sendModeWater and ringTurn.

/**
 * Updates of the waves and the ring in a second: the approved mockup moves both 24 times a second (its `steps()` are
 * exactly 24 a second). The clock asks for no frame between two updates, so a lower rate costs less.
 */
internal const val WAVE_RATE = 24

/**
 * A debug build reads another rate from this global setting when a pill appears:
 * `adb shell settings put global zigmini_wave_rate 30` (back: `adb shell settings delete global zigmini_wave_rate`).
 */
internal const val WAVE_RATE_SETTING = "zigmini_wave_rate"
private const val MAX_WAVE_RATE = 120

/** The rate in use: [asked] counts only in a [debug] build and only as a rate a screen can show. */
internal fun waveRateOf(debug: Boolean, asked: Int?): Int = if (debug && asked != null && asked >= 1 && asked <= MAX_WAVE_RATE) asked else WAVE_RATE

/** The switch: the waves and the ring move only while a pill is present, the screen is started and the system's animations are on. */
internal fun wavesRun(present: Boolean, started: Boolean, durationScale: Float): Boolean = present && started && durationScale > 0f

/** After a pause (the app was away) the water goes on from where it was instead of leaping ahead. */
private const val MAX_STEP_NS = 100_000_000L

/**
 * The step grid of the clock. [gridNs] is the time for which the last update was due. A frame at [nowNs] that is not due
 * yet leaves it. A due frame moves it on by one whole step, however late that frame came: the next update is due a step
 * after the last due time, not a step after the last frame. So a rate that is no whole number of frames still comes out
 * (24 a second on a 60 Hz screen is an update after three frames, then after two; counted from the last frame it was
 * 20, and 22.5 on 90 Hz). A frame that came a step or more too late (a pause) starts the grid again at that frame, so
 * the clock never makes up for lost updates with one on every frame.
 */
internal fun waveGridNs(gridNs: Long, nowNs: Long, rate: Int): Long {
    if (!frameDue(nowNs - gridNs, rate)) return gridNs
    val next = gridNs + frameStepNs(rate)
    return if (frameDue(nowNs - next, rate)) nowNs else next
}

/**
 * How long the clock sleeps, in ms, before it asks for the next frame, [sinceNs] after the due time of its last update
 * ([waveGridNs]), on a screen that shows a frame every [frameNs]. It wakes half a frame before the first frame on which
 * the next update is due, so the one frame it asks for is that frame and none is asked for in between.
 */
internal fun waveSleepMs(sinceNs: Long, rate: Int, frameNs: Long): Long {
    val left = frameStepNs(rate) - FRAME_SLACK_NS - sinceNs
    if (left <= 0L) return 0L
    val frames = (left + frameNs - 1L) / frameNs
    return (2L * frames - 1L) * frameNs / 2_000_000L
}

/** The time the clock moves on for an update that comes [sinceNs] of real time after the last one, with the animator duration [scale] (2 = half speed). */
internal fun waveAdvanceNs(sinceNs: Long, scale: Float): Long = (min(sinceNs, MAX_STEP_NS) / scale.toDouble()).toLong()

/** One pill's time in nanoseconds. It grows only while [wavesRun]; the waves and the ring read it while drawing, so a tick redraws their layers and recomposes nothing. */
internal class WaveClock {
    var nanos by mutableLongStateOf(0L)

    /** How far the water is ahead of [nanos]. Only the water has a start of its own; the ring turns by [nanos]. */
    private var ahead = 0L

    /** The time of the water: the waves are drawn at it. */
    val waterNanos: Long get() = nanos + ahead

    /** Puts the water at [startNs] ([waveStarts]). From there it moves on with the clock. */
    fun startWater(startNs: Long) {
        ahead = startNs - nanos
    }
}

/**
 * Moves [clock] [rate] times a second until [runs] says no: it asks for a frame ([frame] hands the frame's time to its
 * block), moves the clock on when that frame is due on the step grid ([waveGridNs]), and sleeps until just before the
 * next due time. The water moves on by the real time since the last update, so a late frame shifts nothing. While
 * [runs] says no, no frame is asked for at all. [scale] is the animator duration scale at that moment.
 */
internal suspend fun runWaveClock(
    clock: WaveClock, rate: Int, frameNs: Long, runs: () -> Boolean, scale: () -> Float,
    frame: suspend ((Long) -> Long) -> Long, sleep: suspend (Long) -> Unit,
) {
    // The frame of the last update, and the time for which that update was due. The first frame starts both.
    var last = 0L
    var grid = 0L
    while (runs()) {
        val since = frame { now ->
            if (last == 0L) {
                last = now
                grid = now
            } else {
                val due = waveGridNs(grid, now, rate)
                if (due != grid) {
                    val factor = scale()
                    if (factor > 0f) clock.nanos += waveAdvanceNs(now - last, factor)
                    last = now
                    grid = due
                }
            }
            now - grid
        }
        val wait = waveSleepMs(since, rate, frameNs)
        if (wait > 0L) sleep(wait)
    }
}

/**
 * The clock of one pill, in the way of the work status hub (ParticleHub.kt: started screen, animator duration scale, an
 * update only when [frameDue]), with its due times on a step grid ([waveGridNs]) and a sleep between two updates.
 */
@Composable
internal fun rememberWaveClock(present: Boolean): WaveClock {
    val clock = remember { WaveClock() }
    val started = screenStarted()
    val context = LocalContext.current
    val view = LocalView.current
    val rate = remember(present) {
        waveRateOf(BuildConfig.DEBUG, if (BuildConfig.DEBUG) Settings.Global.getInt(context.contentResolver, WAVE_RATE_SETTING, 0).takeIf { it != 0 } else null)
    }
    LaunchedEffect(present, started, rate) {
        val durationScale = coroutineContext[MotionDurationScale]
        val scale = { durationScale?.scaleFactor ?: 1f }
        val frameNs = (1_000_000_000L / (view.display?.refreshRate ?: 60f).coerceAtLeast(1f)).toLong()
        runWaveClock(clock, rate, frameNs, { wavesRun(present, started, scale()) }, scale, { withInfiniteAnimationFrameNanos(it) }, { delay(it) })
    }
    return clock
}

/** The colours of one layer in one mode: the top of its water and its bottom, each with its own opacity. */
internal class WaveTint(val top: Color, val bottom: Color)

/**
 * One layer of water, from the approved stylesheet (`.w1` to `.w4`; 1 px there is 1 dp here). Its surface repeats
 * every [period]; it slides by exactly one period in [slideMs] (to the right when [back]) and rides up and down by
 * [lift] in [liftMs]. The surface is `mean + sin1·sin(a) + cos2·cos(2a) + sin2·sin(2a)` with `a = 2π·x / period`, the
 * curve of the stylesheet's picture to 0.03 dp. The water is painted from [inkTop] down to [WAVE_PICTURE_DP].
 */
internal class WaveLayer(
    val period: Float, val slideMs: Int, val liftMs: Int, val lift: Float, val back: Boolean,
    val mean: Float, val sin1: Float, val cos2: Float, val sin2: Float, val inkTop: Float,
    val ultra: WaveTint, val swarm: WaveTint,
) {
    fun tint(ultra: Boolean) = if (ultra) this.ultra else swarm
}

/** A layer's picture is this high and hangs this far above the pill's top edge (`.w { top: -4px; height: 60px }`). */
internal const val WAVE_PICTURE_DP = 60f
internal const val WAVE_HANG_DP = 4f
/** The whole water shows at this strength (`.waves { opacity: 0.8 }`). */
internal const val WAVES_ALPHA = 0.8f
/** The soft edge of the water: full inside this share of the pill's half size, down to [WAVE_RIM_ALPHA] at the rim and outside it. */
private const val WAVE_MASK_FULL = 0.66f
internal const val WAVE_RIM_ALPHA = 0.4f
/** How much of the water shows at [x], [y] (dp) on a pill of [width] by [height] dp: the soft edge that the drawing cuts out. */
internal fun waveMaskAlpha(x: Float, y: Float, width: Float, height: Float): Float {
    val far = hypot((x - width / 2) / (width / 2), (y - height / 2) / (height / 2))
    return when {
        far <= WAVE_MASK_FULL -> 1f
        far >= 1f -> WAVE_RIM_ALPHA
        else -> 1f - (1f - WAVE_RIM_ALPHA) * (far - WAVE_MASK_FULL) / (1f - WAVE_MASK_FULL)
    }
}

/** A press lifts the water by this much and stretches it (`.send-mode:active .waves`). */
private const val WAVE_SWELL_DP = 6f
private const val WAVE_SWELL_SCALE = 0.22f
/** A surface is a line through points this far apart. */
private const val SURFACE_STEP_DP = 2f

private fun tint(r: Int, g: Int, b: Int, alpha: Float) = Color(r, g, b).copy(alpha = alpha)

/** The three layers that always move, and the fourth, brighter one that joins while the pill is pressed (on the web: under the pointer). */
internal val WAVE_LAYERS = listOf(
    WaveLayer(118f, 5167, 5167, 2.6f, false, 21f, 7.6f, 1.46f, 2.133f, 11.1f,
        WaveTint(tint(104, 58, 232, 0.62f), tint(80, 38, 196, 0.18f)), WaveTint(tint(186, 14, 32, 0.58f), tint(140, 8, 22, 0.34f))),
    WaveLayer(86f, 3833, 4167, 2.2f, true, 29f, 6.4f, 2.17f, 0.154f, 20.7f,
        WaveTint(tint(20, 4, 74, 0.74f), tint(16, 2, 64, 0.52f)), WaveTint(tint(40, 2, 8, 0.84f), tint(24, 0, 4, 0.64f))),
    WaveLayer(142f, 6667, 6167, 1.9f, false, 36f, 5.4f, 1.24f, -1.357f, 29f,
        WaveTint(tint(136, 46, 214, 0.48f), tint(104, 34, 192, 0.12f)), WaveTint(tint(206, 38, 40, 0.28f), tint(176, 16, 30, 0.1f))),
    WaveLayer(104f, 4333, 4667, 2.2f, true, 16f, 6.2f, -0.332f, -2.082f, 7.9f,
        WaveTint(tint(128, 84, 240, 0.2f), tint(110, 70, 230, 0.04f)), WaveTint(tint(214, 60, 56, 0.1f), tint(206, 20, 38, 0.03f))),
)
/** The layer that shows only while the pill is pressed. */
internal const val PRESSED_LAYER = 3

/**
 * Where the water of the two pills starts, in steps of the approved 24 a second, as on the web (web/sendwaves.js): the first
 * pill's anywhere in a minute, and the second pill's 40 to 69 steps further (1.7 to 2.9 s). In that range every slide and
 * every ride of [WAVE_LAYERS] is at least a quarter of its round apart, so the two pills never move alike; one step less or
 * one step more would bring two of them nearer.
 */
private const val FIRST_SPAN = 60 * WAVE_RATE
private const val LEAD_LEAST = 40
private const val LEAD_SPAN = 30

/** The starts for one opening of the pills, the upper pill's first, each as a time of the water ([WaveClock.startWater]). */
internal fun waveStarts(random: Random): Pair<Long, Long> {
    val first = random.nextInt(FIRST_SPAN)
    val second = first + LEAD_LEAST + random.nextInt(LEAD_SPAN)
    return first * frameStepNs(WAVE_RATE) to second * frameStepNs(WAVE_RATE)
}

/** One turn of the ring of Ultra send. */
private const val RING_TURN_MS = 7_000

private fun cycle(nanos: Long, ms: Int): Float {
    val span = ms * 1_000_000L
    return (nanos % span).toFloat() / span
}

/** The ring's angle in degrees at [nanos]. */
internal fun ringTurn(nanos: Long): Float = 360f * cycle(nanos, RING_TURN_MS)

/** How far, in dp, [layer]'s picture has slid at [nanos]: from 0 to minus one period, then again from 0, which looks the same. */
internal fun waveSlide(layer: WaveLayer, nanos: Long): Float {
    val at = cycle(nanos, layer.slideMs)
    return -layer.period * (if (layer.back) 1f - at else at)
}

/** How far down, in dp, [layer] rides at [nanos]: up to its lift a quarter into the cycle, down to it at three quarters, back at the end. */
internal fun waveLift(layer: WaveLayer, nanos: Long): Float {
    val at = cycle(nanos, layer.liftMs)
    return layer.lift * when {
        at < 0.25f -> -at / 0.25f
        at < 0.75f -> (at - 0.5f) / 0.25f
        else -> (1f - at) / 0.25f
    }
}

/** The height of [layer]'s surface in its picture, in dp from the picture's top, at [x] dp along it. */
internal fun waveSurface(layer: WaveLayer, x: Float): Float {
    val a = 2f * PI.toFloat() * x / layer.period
    return layer.mean + layer.sin1 * sin(a) + layer.cos2 * cos(2f * a) + layer.sin2 * sin(2f * a)
}

/**
 * What [layer] puts over the point [x], [y] (dp from the pill's left and top) at [nanos] in one mode: its colour with
 * its opacity there, or null above its surface. This is the one rule of the water: the pictures below are painted and
 * placed by its parts ([waveSurface], the tint from [WaveLayer.inkTop] down, [waveSlide], [waveLift]), and the contrast
 * check reads it.
 */
internal fun waveInk(layer: WaveLayer, ultra: Boolean, x: Float, y: Float, nanos: Long): Color? {
    val inPicture = y + WAVE_HANG_DP - waveLift(layer, nanos)
    if (inPicture < waveSurface(layer, x - waveSlide(layer, nanos))) return null
    val tint = layer.tint(ultra)
    val at = ((inPicture - layer.inkTop) / (WAVE_PICTURE_DP - layer.inkTop)).coerceIn(0f, 1f)
    return Color(
        tint.top.red + (tint.bottom.red - tint.top.red) * at, tint.top.green + (tint.bottom.green - tint.top.green) * at,
        tint.top.blue + (tint.bottom.blue - tint.top.blue) * at, tint.top.alpha + (tint.bottom.alpha - tint.top.alpha) * at,
    )
}

/**
 * The pictures of the water of one pill, one for each layer: its surface, filled with its colours, as wide as the pill at
 * its widest and one period more, so a whole slide never shows an end of it. No picture is one period that repeats: the
 * joint between two copies shows as a faint line. Each picture is painted once and kept in a layer of its own
 * ([layers]); a tick only moves that layer. [fit] paints the pictures again only for another widest width or screen
 * density, never for the width a pill has at one moment of its widening.
 */
private class WavePictures(private val ultra: Boolean, val layers: List<GraphicsLayer>) {
    private var widestPx = 0
    private var unit = 0f

    /** Paints the pictures for a pill that gets [widestPx] wide, unless they are painted for that width on this screen already. */
    fun fit(scope: DrawScope, widestPx: Int) {
        val unit = scope.density
        if (widestPx == this.widestPx && unit == this.unit) return
        this.widestPx = widestPx
        this.unit = unit
        WAVE_LAYERS.forEachIndexed { i, layer ->
            val reach = widestPx / unit + layer.period
            val surface = Path().apply {
                moveTo(0f, WAVE_PICTURE_DP * unit)
                var x = 0f
                while (x < reach) {
                    lineTo(x * unit, waveSurface(layer, x) * unit)
                    x += SURFACE_STEP_DP
                }
                lineTo(reach * unit, waveSurface(layer, reach) * unit)
                lineTo(reach * unit, WAVE_PICTURE_DP * unit)
                close()
            }
            val tint = layer.tint(ultra)
            val colours = Brush.verticalGradient(listOf(tint.top, tint.bottom), startY = layer.inkTop * unit, endY = WAVE_PICTURE_DP * unit)
            val whole = IntSize(ceil(reach * unit).toInt(), ceil(WAVE_PICTURE_DP * unit).toInt())
            // Offscreen: the picture is kept as it was painted, and moving its layer paints nothing again.
            layers[i].compositingStrategy = PictureCompositing.Offscreen
            layers[i].record(scope, scope.layoutDirection, whole) { drawPath(surface, colours) }
        }
    }
}

/**
 * The water of one pill at [clock]'s time of the water. This is the one entry of the drawing: another way to produce the waves
 * replaces this function and what it uses, and nothing else. [widest] is the widest the pill gets, in px: the pictures
 * are painted for it once and not again while the pill widens. [pressed] and [swell] (0 to 1) are the press: the fourth
 * layer fades in and the water rises. A tick only moves each picture by its layer. All pictures are one group: one
 * layer carries the 80%, and the soft edge is cut out of that group once; no wave has a clip or a mask of its own.
 */
@Composable
internal fun Modifier.sendModeWater(ultra: Boolean, clock: WaveClock, widest: () -> Int, pressed: () -> Float, swell: () -> Float): Modifier {
    val layers = WAVE_LAYERS.map { rememberGraphicsLayer() }
    val pictures = remember(ultra, layers) { WavePictures(ultra, layers) }
    return graphicsLayer {
        alpha = WAVES_ALPHA
        compositingStrategy = CompositingStrategy.Offscreen
        translationY = -WAVE_SWELL_DP.dp.toPx() * swell()
        scaleY = 1f + WAVE_SWELL_SCALE * swell()
    }.drawWithCache {
        val unit = 1.dp.toPx()
        val middle = Offset(size.width / 2, size.height / 2)
        val mask = Brush.radialGradient(
            0f to Color.Black, WAVE_MASK_FULL to Color.Black, 1f to Color.Black.copy(alpha = WAVE_RIM_ALPHA), center = middle, radius = size.height / 2,
        )
        onDrawBehind {
            pictures.fit(this, widest())
            val nanos = clock.waterNanos
            WAVE_LAYERS.forEachIndexed { i, layer ->
                val alpha = if (i == PRESSED_LAYER) pressed() else 1f
                if (alpha <= 0f) return@forEachIndexed
                val picture = pictures.layers[i]
                picture.translationX = waveSlide(layer, nanos) * unit
                picture.translationY = (waveLift(layer, nanos) - WAVE_HANG_DP) * unit
                picture.alpha = alpha
                drawLayer(picture)
            }
            // The pill is wider than high: the round mask is stretched to its width, and its rim value goes on outside it.
            scale(size.width / size.height, 1f, middle) { drawCircle(mask, size.width, middle, blendMode = BlendMode.DstIn) }
        }
    }
}
