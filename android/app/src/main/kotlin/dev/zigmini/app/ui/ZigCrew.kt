package dev.zigmini.app.ui

import android.graphics.Paint
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Canvas
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.asAndroidBitmap
import androidx.compose.ui.graphics.drawscope.CanvasDrawScope
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.drawscope.drawIntoCanvas
import androidx.compose.ui.graphics.lerp
import androidx.compose.ui.graphics.nativeCanvas
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.unit.Density
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import dev.zigmini.core.WorkItemState
import dev.zigmini.core.WorkStatusItem
import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.ceil
import kotlin.math.cos
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt
import kotlin.math.sin
import kotlin.math.sqrt
import kotlin.random.Random

// Who shows which state in the work status drawing: the mini of each card, Zig at the hub, the bolts between them, and the dots Zig is
// made of. The web page has the same rules and numbers (web/workstatus-zig.js, web/workstatus-gl.js); test/fixtures/zig-states.json
// holds both to one table.

/** The pose of the mini of a card. */
internal fun miniState(item: WorkStatusItem, lost: Boolean): ZigState = when {
    lost -> ZigState.Lost
    item.state == WorkItemState.Running -> ZigState.Work
    item.state == WorkItemState.Waiting -> if (item.waitingFor == "children") ZigState.Hand else ZigState.Wait
    item.state == WorkItemState.WaitingInput -> ZigState.Call
    item.state == WorkItemState.Completed -> ZigState.Done
    item.state == WorkItemState.Broken || item.state == WorkItemState.Failed -> ZigState.Hurt
    item.state == WorkItemState.Cancelled -> ZigState.Rest
    else -> ZigState.Lost
}

/** The pose of Zig: the first line that holds. */
internal fun hubState(works: List<WorkStatusItem>, main: WorkStatusItem?, lost: Boolean): ZigState = when {
    lost -> ZigState.Lost
    works.have(WorkItemState.WaitingInput) -> ZigState.Call
    // A failed work is left out: its card stays until main clears it, and Zig would look hurt all that time.
    works.have(WorkItemState.Broken) -> ZigState.Hurt
    main?.state == WorkItemState.Running -> ZigState.Work
    works.have(WorkItemState.Running) || works.waitForChildren() -> ZigState.Hand
    main?.state == WorkItemState.Unknown -> ZigState.Lost
    works.have(WorkItemState.Waiting) || works.have(WorkItemState.Unresponsive) || works.have(WorkItemState.Failed) || works.have(WorkItemState.Unknown) -> ZigState.Wait
    else -> ZigState.Rest
}

private fun List<WorkStatusItem>.have(state: WorkItemState) = any { it.state == state }
private fun List<WorkStatusItem>.waitForChildren() = any { it.waitingFor == "children" }

/** Whether Zig throws a bolt to a card that takes the pose [state]: only a [fresh] one that has something to do, and only where things move. */
internal fun catchesBolt(state: ZigState, fresh: Boolean, lost: Boolean, still: Boolean): Boolean =
    fresh && !lost && !still && (state == ZigState.Work || state == ZigState.Hand)

/** A trip of the bolt, the wait before Zig throws the first one and between two, and how long Zig shows a finished work, in seconds. */
private const val FLIGHT_S = 0.62f
private const val THROW_S = 0.7f
private const val NEXT_THROW_S = 0.18f
private const val DONE_S = 1.7f
/** After the last bolt has landed Zig keeps its pose this long. */
private const val CAUGHT_S = 0.3f
/** The poses that only breathe and blink once they have come to rest, after [CALM_AFTER_S]. */
private const val CALM_AFTER_S = 1.6f
private val QUIET = setOf(ZigState.Rest, ZigState.Wait, ZigState.Lost, ZigState.Hurt, ZigState.Done)
private val MINI_BASE = ZigPose(wt = 0.46f, wb = 0.46f, fs = 0.86f)
/** The dotted Zig has the wider body and the bigger face of the BI's icon. */
private val HUB_BASE = ZigPose(wt = 0.62f, wb = 0.62f, fs = 1.13f, eye = 0.14f)

/** Zig and the minis of one drawing. They outlast the boards, so a pose changes and never jumps. */
internal class ZigCrew {
    /** The mini of a card; [asleep] until its bolt arrives, and then it takes the pose [next]. */
    class Mini(val zig: ZigFigure) {
        var asleep = false
        var next = ZigState.Work
    }

    /** A bolt on its way along the link of card [key] (from below the drawing when null); [back] to Zig. */
    class Flight(val key: String?, val back: Boolean, val end: () -> Unit) {
        var q = 0f
    }

    private class Timer(var left: Float, val run: () -> Unit)

    val minis = LinkedHashMap<String, Mini>()
    val flights = ArrayList<Flight>()
    private val timers = ArrayList<Timer>()
    val hub = ZigFigure(ZigState.Lost, HUB_BASE)
    val dots by lazy { ZigDots(HUB_BASE) }
    /** Whether Zig is drawn as dots. A picture of the user's own takes its place, and then the dots cost nothing. */
    private var dotted = false
    private var target = ZigState.Lost
    /** The pose Zig keeps for now, whatever the board says: while a bolt is on its way, and after one came back. */
    private var held: ZigState? = null
    private var still = false

    /** Counts the steps, so that a drawing that reads it is drawn again; [hubTick] only those that move a dot of Zig, [flightTick] those with a bolt in the air. */
    var tick by mutableIntStateOf(0)
        private set
    var hubTick by mutableIntStateOf(0)
        private set
    var flightTick by mutableIntStateOf(0)
        private set
    /** Counts the boards, for a clock that sleeps until the next one. */
    var boards by mutableIntStateOf(0)
        private set
    /** Runs when the bolt of a report has come to Zig. */
    var onArrive: () -> Unit = {}

    private fun after(seconds: Float, run: () -> Unit) {
        timers.add(Timer(seconds, run))
    }

    private fun settleHub() {
        hub.set(held ?: target)
        if (still) hub.settle()
        if (dotted) dots.shapeTo(hub.state, still)
        hubTick++
    }

    /** Whether nothing at all moves until the next board: there is no mini, and the dots of a Zig at rest stand still. */
    fun idle() = minis.isEmpty() && quiet()

    /** Whether everyone only breathes and blinks, so that a few pictures a second are enough. */
    fun quiet() = flights.isEmpty() && timers.isEmpty() && !(dotted && dots.moving) && (listOf(hub) + minis.values.map { it.zig }).all { it.state in QUIET && it.q > CALM_AFTER_S }

    /**
     * Everyone takes the pose of the board with these [slots]. [fresh] are the cards that are new since the last one, [returned] the works
     * that reported (null: one without a slot). [lost]: there is no connection. [still]: the phone's animations are off.
     */
    fun update(slots: List<WorkStatusItem?>, main: WorkStatusItem?, fresh: Set<String>, returned: List<String?>, lost: Boolean, still: Boolean, dotted: Boolean) {
        this.still = still
        this.dotted = dotted
        target = hubState(slots.filterNotNull(), main, lost)
        // Nothing is on its way any more, and nobody waits for it.
        if (lost || still) {
            held = null
            timers.clear()
            flights.clear()
            for (mini in minis.values) {
                mini.asleep = false
                mini.zig.hasBolt = true
            }
        }
        var thrown = 0
        for ((slot, item) in slots.withIndex()) {
            if (item == null) continue
            val key = keyOf(item)
            val state = miniState(item, lost)
            val mini = minis.getOrPut(key) {
                val asleep = catchesBolt(state, key in fresh, lost, still)
                Mini(ZigFigure(if (asleep) ZigState.Rest else state, MINI_BASE, SLOT_HUES[slot], mini = true, random = Random(slot + 3))).also { made ->
                    if (!asleep) return@also
                    made.asleep = true
                    made.zig.hasBolt = false
                    held = ZigState.Work
                    after(THROW_S + NEXT_THROW_S * thrown++) {
                        flights.add(Flight(key, false) {
                            made.zig.hasBolt = true
                            made.asleep = false
                            made.zig.set(made.next)
                            if (flights.isEmpty()) after(CAUGHT_S) {
                                if (held == ZigState.Work) held = null
                                settleHub()
                            }
                        })
                    }
                }
            }
            if (mini.asleep) mini.next = state else mini.zig.set(state)
            if (still) mini.zig.settle()
        }
        minis.keys.retainAll(slots.mapNotNull { it?.let(::keyOf) }.toSet())
        if (!still && !lost) for (key in returned) {
            // Zig keeps its pose until the bolt is back.
            held = held ?: hub.state
            flights.add(Flight(key, key != null) {
                onArrive()
                held = ZigState.Done
                settleHub()
                after(DONE_S) {
                    if (held == ZigState.Done) held = null
                    settleHub()
                }
            })
        }
        settleHub()
        tick++
        flightTick++
        boards++
    }

    /** Goes [dt] seconds on. */
    fun step(dt: Float) {
        val flew = flights.isNotEmpty()
        val due = timers.onEach { it.left -= dt }.filter { it.left <= 0f }
        timers.removeAll(due.toSet())
        due.forEach { it.run() }
        flights.forEach { it.q += dt / FLIGHT_S }
        val landed = flights.filter { it.q >= 1f }
        flights.removeAll(landed.toSet())
        landed.forEach { it.end() }
        hub.step(dt)
        minis.values.forEach { it.zig.step(dt) }
        if (dotted && dots.step(dt, hub)) hubTick++
        if (flew || flights.isNotEmpty()) flightTick++
        tick++
    }
}

private const val MORPH_S = 0.7f
private const val RASTER = 720
private const val VIEW = 3.6f
/** One BI unit of the dotted Zig in dp: its corners stay inside the ring of 48dp on which the links end. */
internal const val ZIG_UNIT = 40f
/** From the hub up to above the bolt in any pose, in dp: the line from the user ends there. */
internal const val ZIG_TOP = 66f
private const val GAP = 1.36f
private const val FINE_GAP = 0.72f
private const val BOLT_GAP = 1.25f
private const val LIGHT_GAP = 0.95f
/** The dots of the body, of the bolt and of the lights in the eyes. A pose with room for fewer lays some on each other. */
private val SHARE = intArrayOf(1965, 300, 60)
private const val ZIG_DOTS = 2325
private val BODY_SIZES = floatArrayOf(1.55f, 0.85f)
private const val BOLT_SIZE = 1.65f
private const val LIGHT_SIZE = 1.25f

/** Zig made of dots. The same dots walk to their places in the still pose of the next state. */
internal class ZigDots(private val base: ZigPose) {
    /** The places of the dots in one pose, and where its [bolt] is there. */
    private class Cloud(val at: FloatArray, val fine: BooleanArray, val bolt: FloatArray)

    private val random = Random(7)
    private val seed = FloatArray(ZIG_DOTS * 4) { random.nextFloat() }
    private val clouds = HashMap<ZigState, Cloud>()
    private var state = ZigState.Lost
    private var cloud = cloudOf(state)
    private val from = cloud.at.copyOf()
    private var morph = 1f
    private var gray = 1f
    private var hop = 0f
    private var bolt = cloud.bolt
    /** The last places of the bolt: a quarter of its dots lag behind while Zig works. */
    private val past = ArrayList<FloatArray>()
    private val buffers = Array(4) { FloatArray(ZIG_DOTS * 2) }
    private val counts = IntArray(4)
    /** How many dots the last picture had. */
    val drawn get() = counts.sum()
    val moving get() = morph < 1f || abs((if (state == ZigState.Lost) 1f else 0f) - gray) > 0.01f

    private fun boltOf(pose: ZigPose) = floatArrayOf(pose.bx * ZIG_UNIT, pose.by * ZIG_UNIT, max(0.01f, pose.bk), pose.br * PI.toFloat() / 180f)

    private fun cloudOf(state: ZigState) = clouds.getOrPut(state) { sample(state) }

    /** Sends the dots to the pose of [next], from where they are seen now; [jump] puts them there at once. */
    fun shapeTo(next: ZigState, jump: Boolean) {
        if (next == state && !jump) return
        if (next != state) {
            leaveFromHere()
            state = next
            cloud = cloudOf(next)
            bolt = cloud.bolt
            past.clear()
            morph = 0f
        }
        if (jump) {
            morph = 1f
            gray = if (state == ZigState.Lost) 1f else 0f
            hop = 0f
            bolt = cloud.bolt
        }
    }

    /** One step toward the pose; true when the dots look different after it. */
    fun step(dt: Float, hub: ZigFigure): Boolean {
        val was = moving
        morph = min(1f, morph + dt / MORPH_S)
        gray += ((if (state == ZigState.Lost) 1f else 0f) - gray) * min(1f, dt * 7f)
        val pose = hub.pose
        val now = boltOf(pose)
        val jump = pose.dy * ZIG_UNIT
        val moved = abs(jump - hop) > 0.02f || now.indices.any { abs(now[it] - bolt[it]) > 0.02f }
        hop = jump
        bolt = now
        past.add(now)
        if (past.size > 4) past.removeAt(0)
        return was || moved
    }

    private fun smooth(e0: Float, e1: Float, x: Float) = ((x - e0) / (e1 - e0)).coerceIn(0f, 1f).let { it * it * (3f - 2f * it) }

    /** Where dot [i] is seen now, from the hub, in dp. */
    private fun place(i: Int, out: FloatArray) {
        var tx = cloud.at[i * 2]
        var ty = cloud.at[i * 2 + 1]
        if (i >= SHARE[0] && i < SHARE[0] + SHARE[1]) {
            val home = cloud.bolt
            val lag = if (state == ZigState.Work && past.isNotEmpty() && seed[i * 4 + 1] < 0.25f) seed[i * 4] else 0f
            val old = past.firstOrNull() ?: bolt
            val k = (bolt[2] + (old[2] - bolt[2]) * lag) / home[2]
            val turn = bolt[3] + (old[3] - bolt[3]) * lag - home[3]
            val px = (tx - home[0]) * k
            val py = (ty - home[1]) * k
            tx = bolt[0] + (old[0] - bolt[0]) * lag + cos(turn) * px - sin(turn) * py
            ty = bolt[1] + (old[1] - bolt[1]) * lag + sin(turn) * px + cos(turn) * py
        }
        ty += hop
        val w = seed[i * 4 + 3]
        val m = smooth(w * 0.35f, w * 0.35f + 0.65f, morph)
        val away = sin(PI.toFloat() * m) * (2f + seed[i * 4 + 1] * 6f)
        val ang = seed[i * 4] * 2f * PI.toFloat()
        out[0] = from[i * 2] + (tx - from[i * 2]) * m + cos(ang) * away
        out[1] = from[i * 2 + 1] + (ty - from[i * 2 + 1]) * m + sin(ang) * away
    }

    private fun leaveFromHere() {
        val at = FloatArray(2)
        for (i in 0 until ZIG_DOTS) {
            place(i, at)
            from[i * 2] = at[0]
            from[i * 2 + 1] = at[1]
        }
    }

    /** Draws the dots around ([cx], [cy]) dp; [scatter] is the width of the cloud the stars gather from. */
    fun draw(scope: DrawScope, m: HubMotion, paint: Paint, cx: Float, cy: Float, scatter: Float) = with(scope) {
        val unit = 1.dp.toPx()
        val at = FloatArray(2)
        counts.fill(0)
        for (i in 0 until ZIG_DOTS) {
            place(i, at)
            val s = i * 4
            val ang = seed[s] * 2f * PI.toFloat()
            val f = smooth(seed[s + 2] * 0.45f, seed[s + 2] * 0.45f + 0.55f, m.form)
            val far = scatter * (0.8f + seed[s + 1] * 1.3f)
            var x = cos(ang) * far + (at[0] - cos(ang) * far) * f + sin(m.time * 1.9f + seed[s + 3] * 40f) * 0.25f * m.live
            var y = sin(ang) * far + (at[1] - sin(ang) * far) * f + cos(m.time * 1.6f + seed[s] * 40f) * 0.25f * m.live
            val push = m.burst * (2f + seed[s + 1] * 11f) / max(sqrt(x * x + y * y), 0.001f)
            x += x * push
            y += y * push
            val part = if (i < SHARE[0]) (if (cloud.fine[i]) 1 else 0) else if (i < SHARE[0] + SHARE[1]) 2 else 3
            if (part == 2 && bolt[2] < 0.05f && morph >= 1f) continue
            if (part == 3 && (state == ZigState.Rest || state == ZigState.Done) && morph >= 1f) continue
            val n = counts[part]++
            buffers[part][n * 2] = (cx + x) * unit
            buffers[part][n * 2 + 1] = (cy + y) * unit
        }
        val skin = lerp(ZigInk.zig, ZigInk.greySkin, gray)
        val gold = lerp(ZigInk.bolt, ZigInk.greyBolt, gray)
        val alpha = 0.3f + 0.7f * smooth(0.45f, 1f, m.form)
        drawIntoCanvas { canvas ->
            fun batch(part: Int, color: Color, size: Float) {
                if (counts[part] == 0) return
                paint.color = lerp(color, m.burstColor, m.burst * 0.6f).copy(alpha = alpha).toArgb()
                paint.strokeWidth = (size + m.burst * 0.9f) * unit
                canvas.nativeCanvas.drawPoints(buffers[part], 0, counts[part] * 2, paint)
            }
            batch(0, skin, BODY_SIZES[0])
            batch(1, skin, BODY_SIZES[1])
            batch(3, Color.White, LIGHT_SIZE)
            batch(2, gold, BOLT_SIZE)
        }
    }

    /** Dots at even distances in the still pose of [state], with finer ones around the mouth, so that the gaps of the eyes and the mouth keep their shape. */
    private fun sample(state: ZigState): Cloud {
        val figure = ZigFigure(state, base).apply { settle() }
        val pose = figure.pose
        val image = ImageBitmap(RASTER, RASTER)
        val px = RASTER / VIEW
        CanvasDrawScope().draw(Density(1f), LayoutDirection.Ltr, Canvas(image), Size(RASTER.toFloat(), RASTER.toFloat())) {
            figure.draw(this, Offset(1.8f * px, 2.1f * px), px, plain = true)
        }
        val pixels = IntArray(RASTER * RASTER)
        image.asAndroidBitmap().getPixels(pixels, 0, RASTER, 0, 0, RASTER, RASTER)
        fun part(x: Float, y: Float): Int {
            val c = pixels.getOrElse(((y + 2.1f) * px).roundToInt() * RASTER + ((x + 1.8f) * px).roundToInt()) { 0 }
            if ((c ushr 24) < 140) return 0
            val r = (c shr 16) and 255
            val b = c and 255
            val lum = (0.299f * r + 0.587f * ((c shr 8) and 255) + 0.114f * b) / 255f
            return if (r > 180 && b < 130) 3 else if (lum < 0.4f) 1 else if (lum < 0.8f) 2 else 4
        }
        val mouthY = pose.eye + 0.15f * pose.fs + max(0f, -pose.md) * pose.fs
        fun atMouth(x: Float, y: Float) = abs(x - pose.lean) < (pose.mw + 0.07f) * pose.fs &&
            y > mouthY + (min(0f, pose.md) - 0.09f) * pose.fs && y < mouthY + (max(0f, pose.md) + 0.09f) * pose.fs
        fun lay(kind: Int, gap: Float, clear: Float, fine: Boolean): List<FloatArray> {
            val step = gap / ZIG_UNIT
            val loose = step * if (fine) 0.15f else 0.4f
            val near = List(12) { Offset(cos(it * PI.toFloat() / 6f) * clear / ZIG_UNIT, sin(it * PI.toFloat() / 6f) * clear / ZIG_UNIT) }
            val across = ceil(1.8f / step).toInt()
            val dots = ArrayList<FloatArray>()
            for (row in 0..ceil(VIEW / (step * 0.866f)).toInt()) for (column in -across..across) {
                val x = (column + (row % 2) / 2f) * step + (random.nextFloat() - 0.5f) * loose
                val y = -2.1f + row * step * 0.866f + (random.nextFloat() - 0.5f) * loose
                if (part(x, y) != kind) continue
                if (kind == 2 && (atMouth(x, y) != fine || near.any { part(x + it.x, y + it.y) == 1 })) continue
                dots.add(floatArrayOf(x * ZIG_UNIT, y * ZIG_UNIT, if (fine) 1f else 0f))
            }
            return dots
        }
        val parts = listOf(lay(2, GAP, 0.8f, false) + lay(2, FINE_GAP, 0f, true), lay(3, BOLT_GAP, 0f, false), lay(4, LIGHT_GAP, 0f, false))
        val at = FloatArray(ZIG_DOTS * 2)
        val fine = BooleanArray(ZIG_DOTS)
        var n = 0
        parts.forEachIndexed { kind, all ->
            val kept = all.shuffled(random).take(SHARE[kind])
            val left = kept.minOfOrNull { it[0] } ?: 0f
            val top = kept.minOfOrNull { it[1] } ?: 0f
            val wide = max(0.01f, (kept.maxOfOrNull { it[0] } ?: 0f) - left)
            val high = max(0.01f, (kept.maxOfOrNull { it[1] } ?: 0f) - top)
            val sorted = kept.sortedBy { along((it[0] - left) / wide, (it[1] - top) / high) }
            for (i in 0 until SHARE[kind]) {
                val dot = sorted.getOrNull(i * sorted.size / SHARE[kind])
                at[n * 2] = dot?.get(0) ?: (pose.bx * ZIG_UNIT)
                at[n * 2 + 1] = dot?.get(1) ?: (pose.by * ZIG_UNIT)
                fine[n] = dot != null && dot[2] > 0f
                n++
            }
        }
        return Cloud(at, fine, boltOf(pose))
    }

    /** Where (x, y) of the unit square lies on a Hilbert curve of 64 x 64 cells: dots of one place in one pose come to the same place in the next. */
    private fun along(x: Float, y: Float): Int {
        var px = min(63, (x * 64f).toInt())
        var py = min(63, (y * 64f).toInt())
        var at = 0
        var side = 32
        while (side > 0) {
            val right = if (px and side > 0) 1 else 0
            val low = if (py and side > 0) 1 else 0
            at += side * side * ((3 * right) xor low)
            if (low == 0) {
                if (right == 1) {
                    px = 63 - px
                    py = 63 - py
                }
                px = py.also { py = px }
            }
            side = side shr 1
        }
        return at
    }
}
