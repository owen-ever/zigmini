package dev.zigmini.app.ui

import android.graphics.Bitmap
import android.graphics.Paint
import androidx.compose.foundation.Canvas
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.animation.core.withInfiniteAnimationFrameNanos
import androidx.compose.ui.Modifier
import androidx.compose.ui.MotionDurationScale
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.asAndroidBitmap
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.drawscope.drawIntoCanvas
import androidx.compose.ui.graphics.nativeCanvas
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.unit.dp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.compose.currentStateAsState
import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.cos
import kotlin.math.max
import kotlin.math.min
import kotlin.math.pow
import kotlin.math.sin
import kotlin.math.sqrt
import kotlin.random.Random

// The 작업 상태 hub as a particle formation, the app's redraw of web/workstatus-gl.js (three.js there, a Compose Canvas
// here): the figure at the hub, two orbit rings and a faint dust field. The figure is Zig made of dots, which follows the
// states (ui/ZigCrew.kt), or the picture the user chose for the agent, sampled into points that gather into it. The frame
// loop here runs only while the drawing is seen, animations are on and something moves (main is working, a burst is fading
// or the first formation is gathering); the dots of Zig move on the clock of the panel.

/** The figure's size as a multiple of the hub radius; larger than web FIGURE (2.5) because the app's hub radius is smaller. */
private const val FIGURE = 3.4f
private const val FORM_S = 1.8f
private const val STEADY_RATE = 30
private const val MAX_POINTS = 1800
private const val ICON_SAMPLE_PX = 96
private const val RING_POINTS = 420
private const val DUST_POINTS = 110
private const val LUM_BUCKETS = 4
private const val TWINKLE_GROUPS = 3
/** The inner ring's radius as a share of the figure size; the work links' satellite ends ride this ring. */
private const val INNER_ORBIT = 0.47f

/**
 * Improvement 36: the figure's brightest points (top luminance bucket, near-white) are thinned by this share so Zig reads
 * sharper. Darker points, the rings, the dust and the satellite ring are unchanged.
 */
internal const val WHITE_LUM = 0.75f
internal const val WHITE_THIN = 0.15f

/** The time between two updates of a drawing that moves [rate] times a second. */
internal fun frameStepNs(rate: Int): Long = 1_000_000_000L / rate

/** A frame that comes this much before an update is due still counts: frame times are never exact. */
internal const val FRAME_SLACK_NS = 1_000_000L

/** Whether a drawing that moves [rate] times a second takes the frame that came [sinceNs] after its last update. */
internal fun frameDue(sinceNs: Long, rate: Int): Boolean = sinceNs >= frameStepNs(rate) - FRAME_SLACK_NS

/** Whether the screen is started: a drawing moves only then, so the app asks for no frame in the background. */
@Composable
internal fun screenStarted(): Boolean {
    val state by LocalLifecycleOwner.current.lifecycle.currentStateAsState()
    return state.isAtLeast(Lifecycle.State.STARTED)
}

/** Whether a figure point of luminance [lum] is drawn; [pick] is the point's fixed uniform draw in [0, 1). */
internal fun keepsIconPoint(lum: Float, pick: Float): Boolean = lum < WHITE_LUM || pick >= WHITE_THIN

/** The inner ring's radius in dp for a hub of radius [hubR]: just outside the figure's body. */
internal fun orbitRadius(hubR: Float) = hubR * FIGURE * INNER_ORBIT

/** A satellite on the inner ring at [angle] (radians, the ring turns forward by [HubMotion.spin]) around [cx],[cy]. */
internal fun orbitPoint(cx: Float, cy: Float, hubR: Float, angle: Float) =
    Offset(cx + cos(angle) * orbitRadius(hubR), cy + sin(angle) * orbitRadius(hubR))

/** What reached Zig: a work's report, the user's message or a change of main itself (web ws-receive / ws-hear / ws-pulse). */
internal enum class HubBurst(val color: Color, val gain: Float) {
    Receive(Color(1f, 0.81f, 0.36f), 1f),
    Hear(Color(0.89f, 0.91f, 1f), 0.85f),
    Pulse(Color(0.64f, 0.67f, 1f), 0.55f),
}

/** The icon's opaque pixels, centred in a unit square (y down), with each point's luminance and four random seeds. */
internal class IconCloud(val home: FloatArray, val lum: FloatArray, val seed: FloatArray) {
    val count get() = lum.size
}

/** Samples [pixels] (ARGB, [w]×[h]) into at most [maxPoints] points; a fixed seed keeps captures repeatable. */
internal fun sampleIcon(pixels: IntArray, w: Int, h: Int, maxPoints: Int = MAX_POINTS, random: Random = Random(7)): IconCloud {
    val points = ArrayList<FloatArray>()
    for (y in 0 until h) for (x in 0 until w) {
        val c = pixels[y * w + x]
        if ((c ushr 24) < 140) continue
        val lum = (0.299f * ((c shr 16) and 255) + 0.587f * ((c shr 8) and 255) + 0.114f * (c and 255)) / 255f
        // Two points per pixel with jitter, so a small bitmap still reads as a dense figure.
        repeat(2) { points.add(floatArrayOf(x + random.nextFloat(), y + random.nextFloat(), lum)) }
    }
    points.shuffle(random)
    val kept = points.take(maxPoints)
    if (kept.isEmpty()) return IconCloud(FloatArray(0), FloatArray(0), FloatArray(0))
    val minX = kept.minOf { it[0] }
    val maxX = kept.maxOf { it[0] }
    val minY = kept.minOf { it[1] }
    val maxY = kept.maxOf { it[1] }
    val span = max(maxX - minX, maxY - minY).takeIf { it > 0f } ?: 1f
    val home = FloatArray(kept.size * 2)
    val lum = FloatArray(kept.size)
    kept.forEachIndexed { i, p ->
        home[i * 2] = (p[0] - (minX + maxX) / 2) / span
        home[i * 2 + 1] = (p[1] - (minY + maxY) / 2) / span
        lum[i] = p[2]
    }
    return IconCloud(home, lum, FloatArray(kept.size * 4) { random.nextFloat() })
}

/** The motion state of one hub: formation, the live (working) blend, the burst and the clocks that drive the rings. */
internal class HubMotion {
    var time by mutableFloatStateOf(0f)
    var form by mutableFloatStateOf(0f)
    var live by mutableFloatStateOf(0f)
    var burst by mutableFloatStateOf(0f)
    var spin by mutableFloatStateOf(0f)
    var drift by mutableFloatStateOf(0f)
    var burstColor = HubBurst.Pulse.color

    fun moving(working: Boolean) = working || live > 0.002f || burst > 0.002f || form < 1f

    /** One step of [dt] seconds toward [working] (the web tick, frame for frame). */
    fun step(dt: Float, working: Boolean) {
        time += dt
        form = min(1f, form + dt / FORM_S)
        val target = if (working) 1f else 0f
        live += (target - live) * min(1f, dt * 4f)
        if (abs(target - live) < 0.01f) live = target
        spin += dt * 1.9f * live
        drift += dt * 0.35f * live
        burst = max(0f, burst - dt * 1.6f)
    }

    /** The still frame the reduced-motion setting shows: formed, no burst, the working state without its motion. */
    fun settle(working: Boolean) {
        form = 1f
        burst = 0f
        live = if (working) 1f else 0f
    }
}

/**
 * Draws the hub's particles over the whole drawing ([widthDp] × [heightDp], hub at [cx],[cy] with radius [hubR], all dp).
 * [working] is main's running state; every change of [burstKey] flares the formation in [burst]'s colour. [icon] is the user's own
 * picture of the agent; without one the hub is the Zig of [crew]. [shown]: somebody can see the drawing.
 */
@Composable
internal fun ParticleHub(widthDp: Float, heightDp: Float, cx: Float, cy: Float, hubR: Float, working: Boolean, burstKey: Int, burst: HubBurst, motion: HubMotion, modifier: Modifier = Modifier, icon: ImageBitmap?, crew: ZigCrew, shown: Boolean) {
    // The agent's custom icon (improvement 87) is sampled at a fixed size, so a large upload costs no more than a small one.
    val cloud = remember(icon) {
        icon?.let {
            val bitmap = Bitmap.createScaledBitmap(it.asAndroidBitmap(), ICON_SAMPLE_PX, ICON_SAMPLE_PX, true)
            val pixels = IntArray(bitmap.width * bitmap.height)
            bitmap.getPixels(pixels, 0, bitmap.width, 0, 0, bitmap.width, bitmap.height)
            sampleIcon(pixels, bitmap.width, bitmap.height)
        }
    }
    val rings = remember { val r = Random(11); FloatArray(RING_POINTS * 4) { r.nextFloat() } }
    val dust = remember { val r = Random(13); FloatArray(DUST_POINTS * 4) { r.nextFloat() } }
    val isWorking by rememberUpdatedState(working)
    var lastBurst by remember { mutableFloatStateOf(burstKey.toFloat()) }

    LaunchedEffect(working, burstKey, shown) {
        val durationScale = coroutineContext[MotionDurationScale]
        if ((durationScale?.scaleFactor ?: 1f) == 0f) {
            motion.settle(working)
            lastBurst = burstKey.toFloat()
            return@LaunchedEffect
        }
        if (burstKey.toFloat() != lastBurst) {
            lastBurst = burstKey.toFloat()
            motion.burstColor = burst.color
            motion.burst = max(motion.burst, burst.gain)
        }
        if (!shown) return@LaunchedEffect
        var last = 0L
        while (motion.moving(isWorking)) {
            // Animations switched off mid-loop: settle to the still frame and stop; the next state change restarts it.
            if ((durationScale?.scaleFactor ?: 1f) == 0f) {
                motion.settle(isWorking)
                break
            }
            withInfiniteAnimationFrameNanos { now ->
                val steady = isWorking && motion.burst <= 0.002f && motion.form >= 1f
                if (last == 0L) {
                    last = now
                } else if (!steady || frameDue(now - last, STEADY_RATE)) {
                    motion.step(min(0.05f, (now - last) / 1e9f), isWorking)
                    last = now
                }
            }
        }
    }

    val paint = remember { Paint().apply { isAntiAlias = true; strokeCap = Paint.Cap.ROUND } }
    val buffers = remember(cloud) { Buffers(cloud?.count ?: 0) }
    Canvas(modifier.testTag("work-status-hub")) {
        drawHub(motion, cloud, rings, dust, buffers, paint, widthDp, heightDp, cx, cy, hubR, crew)
    }
}

/** Scratch arrays reused every frame, one per luminance × twinkle batch, so drawing allocates nothing. */
internal class Buffers(iconCount: Int) {
    val icon = Array(LUM_BUCKETS * TWINKLE_GROUPS) { FloatArray(iconCount * 2) }
    val iconN = IntArray(LUM_BUCKETS * TWINKLE_GROUPS)
    val ring = Array(4) { FloatArray(RING_POINTS * 2) }
    val ringN = IntArray(4)
    val dust = FloatArray(DUST_POINTS * 2)
}

private val DARK = Color(0.47f, 0.52f, 1f)
private val LIGHT = Color(0.93f, 0.95f, 1f)
private val RING_DIM = Color(0.5f, 0.55f, 0.95f)
private val RING_LIT = Color(0.85f, 0.9f, 1f)
private val DUST = Color(0.6f, 0.64f, 0.95f)

private fun mix(a: Color, b: Color, t: Float) = Color(a.red + (b.red - a.red) * t, a.green + (b.green - a.green) * t, a.blue + (b.blue - a.blue) * t)

private fun smoothstep(e0: Float, e1: Float, x: Float): Float {
    val t = ((x - e0) / (e1 - e0)).coerceIn(0f, 1f)
    return t * t * (3 - 2 * t)
}

private fun DrawScope.drawHub(m: HubMotion, cloud: IconCloud?, rings: FloatArray, dust: FloatArray, b: Buffers, paint: Paint, w: Float, h: Float, cx: Float, cy: Float, hubR: Float, crew: ZigCrew) {
    val unit = 1.dp.toPx()
    val tau = 2 * PI.toFloat()
    val size = hubR * FIGURE
    drawIntoCanvas { c ->
        val canvas = c.nativeCanvas
        fun batch(points: FloatArray, n: Int, color: Color, alpha: Float, widthDp: Float) {
            if (n == 0 || alpha <= 0.003f) return
            paint.color = color.copy(alpha = alpha.coerceIn(0f, 1f)).toArgb()
            paint.strokeWidth = widthDp * unit
            canvas.drawPoints(points, 0, n * 2, paint)
        }

        // Dust: a faint field that drifts only while main works.
        for (i in 0 until DUST_POINTS) {
            val s = i * 4
            val a = dust[s + 2] * tau
            val drift = m.drift * (2f + dust[s + 3] * 6f)
            b.dust[i * 2] = (dust[s] * w + cos(a) * drift).mod(w) * unit
            b.dust[i * 2 + 1] = (dust[s + 1] * h + sin(a) * drift).mod(h) * unit
        }
        batch(b.dust, DUST_POINTS, DUST, 0.22f + 0.08f * m.live, 1.2f)

        // Rings: the inner one turns forward, the tilted outer one back; their bright arcs lead while main works.
        b.ringN.fill(0)
        val tilt = -0.42f
        for (i in 0 until RING_POINTS) {
            val s = i * 4
            val outer = rings[s] >= 0.55f
            val a = rings[s + 1] * tau + m.spin * (if (outer) -0.62f else 1f)
            val grow = size * (1f + (rings[s + 2] - 0.5f) * 0.05f + m.burst * 0.06f)
            var qx = cos(a) * (if (outer) 0.6f else INNER_ORBIT) * grow
            var qy = sin(a) * (if (outer) 0.2f else INNER_ORBIT) * grow
            if (outer) {
                val rx = cos(tilt) * qx - sin(tilt) * qy
                qy = sin(tilt) * qx + cos(tilt) * qy
                qx = rx
            }
            val lead = (0.5f + 0.5f * sin(rings[s + 1] * tau * 2f)).pow(4)
            val k = (if (outer) 2 else 0) + (if (lead > 0.3f) 1 else 0)
            val n = b.ringN[k]++
            b.ring[k][n * 2] = (cx + qx) * unit
            b.ring[k][n * 2 + 1] = (cy + qy) * unit
        }
        for (k in 0 until 4) {
            val lead = if (k % 2 == 1) 0.75f else 0.05f
            val color = mix(mix(RING_DIM, RING_LIT, lead * m.live), m.burstColor, m.burst * 0.6f)
            val alpha = (0.16f + 0.1f * lead + m.live * (0.25f + 0.6f * lead) + 0.3f * m.burst) * m.form
            batch(b.ring[k], b.ringN[k], color, alpha, 1.0f + lead * 1.2f * m.live)
        }

        if (cloud == null) {
            crew.hubTick
            crew.dots.draw(this, m, paint, cx, cy, size)
            return@drawIntoCanvas
        }

        // The user's own picture: points gather from a scatter into the icon, breathe and sway while main works and flare on a burst.
        b.iconN.fill(0)
        for (i in 0 until cloud.count) {
            val s = i * 4
            val sx = cloud.seed[s]
            val sy = cloud.seed[s + 1]
            val sz = cloud.seed[s + 2]
            val sw = cloud.seed[s + 3]
            if (!keepsIconPoint(cloud.lum[i], (sx + sy) % 1f)) continue
            val homeX = cx + cloud.home[i * 2] * size
            val homeY = cy + cloud.home[i * 2 + 1] * size
            val ang = sx * tau
            val scatterR = size * (0.8f + sy * 1.3f)
            val f = smoothstep(sz * 0.45f, sz * 0.45f + 0.55f, m.form)
            var px = cx + cos(ang) * scatterR + (homeX - cx - cos(ang) * scatterR) * f
            var py = cy + sin(ang) * scatterR + (homeY - cy - sin(ang) * scatterR) * f
            px += sin(m.time * 1.9f + sw * 40f) * 0.55f * m.live
            py += cos(m.time * 1.6f + sx * 40f) * 0.55f * m.live
            var dx = px - cx
            var dy = py - cy
            val r = sqrt(dx * dx + dy * dy)
            val swirl = m.live * 0.05f * sin(m.time * 0.9f - r * 0.09f)
            val rx = cos(swirl) * dx - sin(swirl) * dy
            dy = sin(swirl) * dx + cos(swirl) * dy
            dx = rx
            val push = m.burst * (2f + sy * 11f) / max(r, 0.001f)
            val k = min(LUM_BUCKETS - 1, (cloud.lum[i] * LUM_BUCKETS).toInt()) * TWINKLE_GROUPS + min(TWINKLE_GROUPS - 1, (sw * TWINKLE_GROUPS).toInt())
            val n = b.iconN[k]++
            b.icon[k][n * 2] = (cx + dx + dx * push) * unit
            b.icon[k][n * 2 + 1] = (cy + dy + dy * push) * unit
        }
        val formAlpha = 0.3f + 0.7f * smoothstep(0.45f, 1f, m.form)
        for (k in 0 until LUM_BUCKETS * TWINKLE_GROUPS) {
            val lum = (k / TWINKLE_GROUPS + 0.5f) / LUM_BUCKETS
            val group = k % TWINKLE_GROUPS
            val twinkle = 1f - 0.25f * m.live * (0.5f + 0.5f * sin(m.time * 3.1f + group * 2.1f))
            val color = mix(mix(DARK, LIGHT, lum), m.burstColor, m.burst * 0.75f)
            batch(b.icon[k], b.iconN[k], color, (0.78f + 0.22f * lum) * formAlpha * twinkle, 1.0f + lum * 0.4f + m.burst * 0.9f)
        }
    }
}
