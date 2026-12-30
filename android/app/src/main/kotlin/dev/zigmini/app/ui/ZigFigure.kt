package dev.zigmini.app.ui

import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.withTransform
import androidx.compose.ui.graphics.lerp
import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.acos
import kotlin.math.ceil
import kotlin.math.cos
import kotlin.math.exp
import kotlin.math.floor
import kotlin.math.hypot
import kotlin.math.max
import kotlin.math.min
import kotlin.math.sin
import kotlin.math.tan
import kotlin.random.Random

// Zig and the minis of the brand (BI): their shapes, the pose of every state and the motion between two poses. The web page has the same
// numbers (web/zig.js). This file has no clock: a drawing calls step(dt) as often as it needs. One BI unit is half of Zig's height;
// the foot stands on y = 1 and y points down.

internal enum class ZigState { Wait, Rest, Work, Hand, Call, Done, Hurt, Lost }

internal object ZigInk {
    val zig = Color(0xFFA99CFF)
    val bolt = Color(0xFFFFD02E)
    val night = Color(0xFF1E1838)
    val greySkin = Color(0xFFACA9BD)
    val greyBolt = Color(0xFF9C9EB0)
    val helpers = listOf(Color(0xFF4FD18B), Color(0xFF4FB8FF))
}

internal data class ZigPose(
    val wt: Float = 0.53f, val wb: Float = 0.53f, val top: Float = -0.5f, val bot: Float = 1f, val dy: Float = 0f, val eye: Float = 0.16f, val sl: Float = 0.085f,
    val bx: Float = 0.05f, val by: Float = -1.06f, val br: Float = 0f, val bk: Float = 0.42f, val bm: Float = 0f, val bs: Float = 0f,
    val lean: Float = 0f, val rot: Float = 0f, val open: Float = 1f, val happy: Float = 0f, val gx: Float = 0f, val gy: Float = 0f,
    val mw: Float = 0.112f, val md: Float = 0.072f, val gray: Float = 0f, val fs: Float = 1f,
) {
    fun values() = floatArrayOf(wt, wb, top, bot, dy, eye, sl, bx, by, br, bk, bm, bs, lean, rot, open, happy, gx, gy, mw, md, gray, fs)
}

/** The first seven values of a pose move on springs, the next three follow the bolt, the rest glide. */
private const val SPRINGS = 7
private const val BOLT_END = 10

internal fun poseOf(v: FloatArray) = ZigPose(v[0], v[1], v[2], v[3], v[4], v[5], v[6], v[7], v[8], v[9], v[10], v[11], v[12], v[13], v[14], v[15], v[16], v[17], v[18], v[19], v[20], v[21], v[22])

private fun mix(a: Float, b: Float, t: Float) = a + (b - a) * t

private fun hop(q: Float, len: Float) = if (q > 0f && q < len) 4f * (q / len) * (1f - q / len) else 0f

/** While working the bolt darts zig, zag, zig, zag and drops: its trace is the letter z. */
private val ZIGZAG = listOf(Offset(-0.44f, -0.88f), Offset(0.50f, -1.00f), Offset(-0.40f, -1.36f), Offset(0.46f, -1.54f))
private const val BEAT = 0.34f

private fun dart(t: Float): Offset {
    val q = t.mod(BEAT * 5) / BEAT
    val i = min(4, floor(q).toInt())
    val e = q - i
    val k = if (e < 0.5f) 4f * e * e * e else 1f - (2f - 2f * e) * (2f - 2f * e) * (2f - 2f * e) / 2f
    return when (i) {
        3 -> ZIGZAG[3]
        4 -> Offset(mix(ZIGZAG[3].x, ZIGZAG[0].x, k), mix(ZIGZAG[3].y, ZIGZAG[0].y, k))
        else -> Offset(mix(ZIGZAG[i].x, ZIGZAG[i + 1].x, k), mix(ZIGZAG[i].y, ZIGZAG[i + 1].y, k))
    }
}

/** The pose of [state] after [q] seconds in it; [calm] is the one still pose of the state. */
internal fun zigPose(state: ZigState, q: Float, calm: Boolean, base: ZigPose): ZigPose = when (state) {
    ZigState.Wait -> base
    ZigState.Rest -> base.copy(open = 0f, bx = 0.02f, by = -0.735f, br = 48f, bk = 0.36f, md = 0.05f, mw = 0.095f, top = -0.47f + if (calm) 0f else 0.018f * sin(q * 1.6f))
    ZigState.Work -> dart(if (calm) BEAT * 3.2f else q).let { base.copy(bx = it.x, by = it.y, br = it.x * 26f, bk = 0.34f, gx = it.x * 0.13f, gy = -0.055f, lean = it.x * 0.05f, md = 0.06f, mw = 0.10f) }
    ZigState.Hand -> (if (calm) 1f else sin(q * 1.35f + 1.2f)).let { s -> base.copy(bk = 0f, by = -1.3f, gx = 0.075f * (s * 2.4f).coerceIn(-1f, 1f), gy = 0.035f, rot = 2f * (s * 2f).coerceIn(-1f, 1f)) }
    ZigState.Call -> base.copy(wt = 0.66f, wb = 0.37f, sl = 0f, top = -1.30f, bot = 0.36f, eye = -0.68f, by = 0.80f, bx = 0f, bk = 0.47f, bm = 1f, open = 1.12f, md = 0.085f, mw = 0.125f, dy = if (calm) 0f else -0.10f * hop(q % 1.9f, 0.42f))
    ZigState.Done -> base.copy(happy = 1f, dy = if (calm) 0f else -0.42f * hop(q - 0.08f, 0.52f), by = -1.06f - (if (calm) 0.16f else 0.55f * hop(q - 0.05f, 0.95f)), br = if (calm) 0f else 360f * ((q - 0.05f) / 0.95f).coerceIn(0f, 1f), md = 0.105f, mw = 0.155f)
    ZigState.Hurt -> base.copy(bs = 1f, by = -0.98f, bx = 0.02f, gx = 0.02f, gy = -0.075f, open = 0.92f, md = -0.06f, mw = 0.11f, top = -0.42f, sl = 0.03f)
    ZigState.Lost -> base.copy(gray = 1f, bx = 1.02f, by = 0.80f, br = 50f, bk = 0.37f, gx = 0.07f, gy = 0.055f, open = 0.80f, md = -0.035f, mw = 0.09f, sl = 0.02f, top = -0.44f, rot = 2f)
}

/** Straight lines, each corner (x, y, radius) with its own round. */
internal fun roundShape(points: List<FloatArray>, path: Path = Path()): Path {
    for (i in points.indices) {
        val b = points[i]
        val a = points[(i + points.size - 1) % points.size]
        val c = points[(i + 1) % points.size]
        val lu = hypot(a[0] - b[0], a[1] - b[1])
        val lv = hypot(c[0] - b[0], c[1] - b[1])
        val ux = (a[0] - b[0]) / lu
        val uy = (a[1] - b[1]) / lu
        val vx = (c[0] - b[0]) / lv
        val vy = (c[1] - b[1]) / lv
        val half = acos((ux * vx + uy * vy).coerceIn(-1f, 1f)) / 2f
        var r = b[2]
        var t = r / tan(half)
        val most = min(lu, lv) * 0.5f
        if (t > most) {
            t = most
            r = t * tan(half)
        }
        val sx = b[0] + ux * t
        val sy = b[1] + uy * t
        if (i == 0) path.moveTo(sx, sy) else path.lineTo(sx, sy)
        if (r > 0.001f) {
            val k = 4f / 3f * tan((PI.toFloat() / 2f - half) / 2f) * r
            val ex = b[0] + vx * t
            val ey = b[1] + vy * t
            path.cubicTo(sx - ux * k, sy - uy * k, ex - vx * k, ey - vy * k, ex, ey)
        }
    }
    path.close()
    return path
}

private val BOLT = listOf(0.42f to -1f, -0.66f to 0.20f, -0.05f to 0.20f, -0.42f to 1f, 0.66f to -0.20f, 0.05f to -0.20f)
private val DOT = listOf(-90, -150, -210, -270, -330, -390).map { 0.66f * cos(it * PI.toFloat() / 180f) to 0.66f * sin(it * PI.toFloat() / 180f) }

private fun boltShape(round: Float) = roundShape(BOLT.indices.map { floatArrayOf(mix(BOLT[it].first, DOT[it].first, round), mix(BOLT[it].second, DOT[it].second, round), mix(0.14f, 0.5716f, round)) })

private val WHOLE_BOLT by lazy { boltShape(0f) }
private val HALVES by lazy { listOf(
    roundShape(listOf(floatArrayOf(0.42f, -1f, 0.14f), floatArrayOf(-0.66f, 0.20f, 0.14f), floatArrayOf(-0.05f, 0.20f, 0.03f), floatArrayOf(0.05f, -0.20f, 0.03f))),
    roundShape(listOf(floatArrayOf(-0.42f, 1f, 0.14f), floatArrayOf(0.66f, -0.20f, 0.14f), floatArrayOf(0.05f, -0.20f, 0.03f), floatArrayOf(-0.05f, 0.20f, 0.03f))),
) }

/** The bolt on its own, for a flight: at [at] (px), turned by [turn] degrees, [size] px for one BI unit of it. */
internal fun DrawScope.drawBolt(at: Offset, turn: Float, size: Float) = withTransform({
    translate(at.x, at.y)
    rotate(turn, Offset.Zero)
    scale(size, size, Offset.Zero)
}) { drawPath(WHOLE_BOLT, ZigInk.bolt) }

/** A small mini beside a mini that waits for its own sub-tasks. */
private class Helper(val x: Float, val color: Color) {
    val hw = 0.16f
    val top = 0.36f
    val body = roundShape(listOf(floatArrayOf(-hw, top + hw * 0.16f, hw * 0.5f), floatArrayOf(hw, top - hw * 0.16f, hw * 0.5f), floatArrayOf(hw, 1f, hw * 0.5f), floatArrayOf(-hw, 1f, hw * 0.5f)))
    var wake = 0f
}

/** The second of a state at which its still pose is taken: every movement that happens once is over. */
private const val SETTLED_S = 9f

/** The longest step a spring takes at once: from about 0.08 s on it would swing further out with every step. */
private const val LONGEST_STEP_S = 0.05f

/** One figure: Zig ([mini] false) or the mini of a card. It moves by [step] and draws by [draw]. */
internal class ZigFigure(start: ZigState, private val base: ZigPose = ZigPose(), private val skin: Color = ZigInk.zig, private val mini: Boolean = false, private val random: Random = Random(5)) {
    var state = start
        private set
    var q = 0f
        private set
    /** Whether this figure shows the still pose of its state. It belongs to the figure: one that stands still stops no other. */
    private var still = false
    private val live = zigPose(start, SETTLED_S, true, base).values()
    private val speed = FloatArray(live.size)
    private var blink = 1.5f + random.nextFloat() * 4f
    private val helpers = if (mini) listOf(Helper(-0.74f, ZigInk.helpers[0]), Helper(0.74f, ZigInk.helpers[1])) else emptyList()
    /** False while a new mini sleeps and waits for its bolt. */
    var hasBolt = true
    val pose get() = poseOf(live)

    init {
        if (start == ZigState.Hand) helpers.forEach { it.wake = 1f }
    }

    fun set(next: ZigState) {
        if (next == state) return
        state = next
        q = 0f
    }

    /** The still pose at once, for a phone whose animations are off. */
    fun settle() {
        still = true
        q = SETTLED_S
        zigPose(state, SETTLED_S, true, base).values().copyInto(live)
        speed.fill(0f)
        blink = 3f
        helpers.forEach { it.wake = if (state == ZigState.Hand) 1f else 0f }
    }

    /** Goes [dt] seconds on, a long way in several steps. */
    fun step(dt: Float) {
        still = false
        val steps = ceil(dt / LONGEST_STEP_S).toInt()
        repeat(steps) { move(dt / steps) }
    }

    private fun move(dt: Float) {
        q += dt
        val to = zigPose(state, q, false, base).values()
        val glide = 1f - exp(-dt * 9f)
        val fast = 1f - exp(-dt * (10f + min(70f, q * 120f)))
        for (i in live.indices) when {
            i < SPRINGS -> {
                speed[i] += ((to[i] - live[i]) * 190f - speed[i] * 17f) * dt
                live[i] += speed[i] * dt
            }
            i < BOLT_END -> live[i] += (to[i] - live[i]) * fast
            else -> live[i] += (to[i] - live[i]) * glide
        }
        blink -= dt
        if (blink < 0f) blink = if (random.nextFloat() < 0.18f) 0.32f else 2.8f + random.nextFloat() * 3.6f
        helpers.forEachIndexed { i, helper ->
            val awake = state == ZigState.Hand && q > 0.46f + i * 0.16f
            helper.wake += ((if (awake) 1f else 0f) - helper.wake) * (1f - exp(-dt * if (awake) 13f else 8f))
        }
    }

    /** Draws the figure with its origin at [at] (px) and [unit] px for one BI unit. [plain] leaves out the trace and the waves (the dots sample it). */
    fun draw(scope: DrawScope, at: Offset, unit: Float, plain: Boolean = false) = scope.withTransform({
        translate(at.x, at.y)
        scale(unit, unit, Offset.Zero)
    }) {
        val v = pose
        val body = if (plain) skin else lerp(skin, ZigInk.greySkin, v.gray.coerceIn(0f, 1f))
        val gold = if (plain) ZigInk.bolt else lerp(ZigInk.bolt, ZigInk.greyBolt, v.gray.coerceIn(0f, 1f))
        if (!plain && state == ZigState.Work && hasBolt) trace()
        if (!plain && state == ZigState.Call) waves()
        for (small in helpers) if (small.wake > 0.02f) drawHelper(small)
        if (hasBolt) drawOwnBolt(v, gold)
        withTransform({
            translate(0f, v.dy)
            rotate(v.rot, Offset(0f, v.bot))
        }) { face(v, body) }
    }

    private fun DrawScope.trace() {
        if (!still && q <= 0.1f) return
        val t = if (still) BEAT * 3.2f else q
        val start = floor(t / (BEAT * 5)) * BEAT * 5
        val shown = 0.26f * (1f - (t - start - BEAT * 3.6f) / (BEAT * 1.2f)).coerceIn(0f, 1f)
        listOf(30, 21, 13, 7).forEachIndexed { i, n ->
            val path = Path()
            for (j in 0..n) {
                val c = dart(max(start, min(t, start + BEAT * 3) - j * if (still) 0.036f else 0.024f))
                if (j == 0) path.moveTo(c.x, c.y) else path.lineTo(c.x, c.y)
            }
            drawPath(path, ZigInk.bolt.copy(alpha = shown), style = Stroke(0.085f + 0.012f * i, cap = StrokeCap.Round, join = StrokeJoin.Round))
        }
    }

    private fun DrawScope.waves() {
        if (!still && q <= 0.25f) return
        for (i in 0 until 3) {
            val z = if (still) 0.3f + i * 0.3f else (q * 0.55f + i / 3f) % 1f
            val a = 0.30f + z * 0.46f
            drawOval(ZigInk.bolt.copy(alpha = 0.7f * (1f - z)), Offset(-a, 0.80f - a * 0.52f), Size(a * 2f, a * 1.04f), style = Stroke(0.045f))
        }
    }

    private fun DrawScope.drawHelper(helper: Helper) {
        val i = if (helper.x < 0f) 0 else 1
        val bob = if (still) 0f else -0.05f * max(0f, sin(q * 5f + i * 2.1f))
        withTransform({
            translate(helper.x, bob + 1f)
            scale(helper.wake, helper.wake, Offset.Zero)
            translate(0f, -1f)
        }) {
            drawPath(helper.body, helper.color)
            val y = helper.top + helper.hw * 1.45f
            for (side in listOf(-1f, 1f)) drawOval(ZigInk.night, Offset(side * helper.hw * 0.46f - helper.hw * 0.24f, y - helper.hw * 0.29f), Size(helper.hw * 0.48f, helper.hw * 0.58f))
            withTransform({
                translate(0.02f, helper.top - helper.hw * 1.95f)
                scale(helper.hw * 1.32f, helper.hw * 1.32f, Offset.Zero)
            }) { drawPath(WHOLE_BOLT, ZigInk.bolt) }
        }
    }

    private fun DrawScope.drawOwnBolt(v: ZigPose, gold: Color) {
        if (v.bs > 0.5f) {
            for (i in 0..1) {
                val s = if (i == 0) 1f else -1f
                val flicker = if (!still && i == 1 && sin(q * 31f) * sin(q * 7.3f) > 0.55f) 0.55f else 1f
                withTransform({
                    translate(v.bx + s * 0.16f * v.bs, v.by - s * 0.11f * v.bs)
                    rotate(s * 13f * v.bs, Offset.Zero)
                    scale(0.46f, 0.46f, Offset.Zero)
                }) { drawPath(HALVES[i], gold, flicker) }
            }
        } else if (v.bk >= 0.02f) withTransform({
            translate(v.bx, v.by)
            rotate(v.br, Offset.Zero)
            scale(v.bk, v.bk, Offset.Zero)
        }) { drawPath(if (v.bm < 0.01f) WHOLE_BOLT else boltShape(v.bm.coerceIn(0f, 1f)), gold) }
    }

    private fun DrawScope.face(v: ZigPose, body: Color) {
        drawPath(roundShape(listOf(floatArrayOf(-v.wt + v.lean, v.top + v.sl, 0.30f), floatArrayOf(v.wt + v.lean, v.top - v.sl, 0.30f), floatArrayOf(v.wb, v.bot, 0.27f), floatArrayOf(-v.wb, v.bot, 0.27f))), body)
        var open = v.open
        if (open > 0.3f && blink < 0.15f) open *= abs(blink - 0.075f) / 0.075f * 0.92f + 0.08f
        val lid = if (v.happy > 0.5f) 0f else open
        val r = 0.148f * v.fs
        val mid = v.lean * ((1f - v.eye) / 1.5f).coerceIn(0f, 1f)
        for (s in listOf(-1f, 1f)) {
            val x = mid + s * 0.282f * v.fs + v.gx * 0.55f
            val y = v.eye + v.gy * 0.55f
            if (lid > 0.1f) {
                val w = r * (1f + 0.06f * (open - 1f))
                drawOval(ZigInk.night, Offset(x - w, y - r * lid), Size(w * 2f, r * lid * 2f))
                if (lid > 0.16f) {
                    val light = 0.060f * v.fs
                    val high = min(light, r * lid * 0.55f)
                    drawOval(Color.White, Offset(x + v.gx * 0.85f - light, y + v.gy * 0.85f * min(1f, lid) - high), Size(light * 2f, high * 2f))
                }
            } else {
                val shut = Path().apply {
                    if (v.happy > 0.5f) {
                        moveTo(x - 0.12f, y + 0.05f)
                        quadraticTo(x, y - 0.16f, x + 0.12f, y + 0.05f)
                    } else {
                        moveTo(x - 0.11f, y + 0.02f)
                        quadraticTo(x, y + 0.10f, x + 0.11f, y + 0.02f)
                    }
                }
                drawPath(shut, ZigInk.night, style = Stroke(0.07f, cap = StrokeCap.Round, join = StrokeJoin.Round))
            }
        }
        if (!mini) mouth(v, mid)
    }

    /** Always a w: round when quiet, upside down when something is wrong. */
    private fun DrawScope.mouth(v: ZigPose, mid: Float) {
        val my = v.eye + 0.150f * v.fs + v.gy * 0.5f + if (v.md < 0f) -v.md * v.fs else 0f
        val mx = mid + v.gx * 0.5f
        val path = Path()
        for (i in 0..36) {
            val a = PI.toFloat() * (i % 18) / 18f
            val u = if (i == 36) 1f else (if (i < 18) 0f else 1f) - (1f + cos(a)) / 2f
            val w = if (i == 36) 0f else sin(a)
            val x = mx + u * v.mw * v.fs
            val y = my + w * v.md * v.fs
            if (i == 0) path.moveTo(x, y) else path.lineTo(x, y)
        }
        drawPath(path, ZigInk.night, style = Stroke(0.058f * v.fs, cap = StrokeCap.Round, join = StrokeJoin.Round))
    }
}
