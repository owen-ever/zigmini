package dev.zigmini.app

import dev.zigmini.app.ui.FRAME_SLACK_NS
import dev.zigmini.app.ui.PRESSED_LAYER
import dev.zigmini.app.ui.SendGlass
import dev.zigmini.app.ui.WAVE_LAYERS
import dev.zigmini.app.ui.WAVE_RATE
import dev.zigmini.app.ui.WaveClock
import dev.zigmini.app.ui.WaveLayer
import dev.zigmini.app.ui.frameDue
import dev.zigmini.app.ui.frameStepNs
import dev.zigmini.app.ui.ringTurn
import dev.zigmini.app.ui.runWaveClock
import dev.zigmini.app.ui.sendGlassOf
import dev.zigmini.app.ui.waveAdvanceNs
import dev.zigmini.app.ui.waveGridNs
import dev.zigmini.app.ui.waveLift
import dev.zigmini.app.ui.waveRateOf
import dev.zigmini.app.ui.waveSleepMs
import dev.zigmini.app.ui.waveSlide
import dev.zigmini.app.ui.waveStarts
import dev.zigmini.app.ui.wavesRun
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import kotlin.math.abs
import kotlin.random.Random

/** Work 270511de, the moving glass of the send mode pills: the shipped rules of its clock, its layers and its glass, or a code mutant of them. */
internal class WaveRules(
    val runs: (Boolean, Boolean, Float) -> Boolean,
    val rate: (Boolean, Int?) -> Int,
    val gridNs: (Long, Long, Int) -> Long,
    val sleepMs: (Long, Int, Long) -> Long,
    val advanceNs: (Long, Float) -> Long,
    val turn: (Long) -> Float,
    val slide: (WaveLayer, Long) -> Float,
    val lift: (WaveLayer, Long) -> Float,
    val starts: (Random) -> Pair<Long, Long>,
)

/** The frame pacing that the pills share with the work status hub (`ParticleHub.kt`). */
internal class FrameRules(val stepNs: (Int) -> Long, val due: (Long, Int) -> Boolean)

private const val MS = 1_000_000L
private const val SECOND = 1_000_000_000L
private const val HZ_60 = SECOND / 60
private const val HZ_120 = SECOND / 120

/** Mutation guard 1: the water moves only while a pill is present, the screen is started and the animator duration scale is above 0. */
internal fun guardStop(rules: WaveRules) {
    for (scale in listOf(0.5f, 1f, 2f, 10f)) assertTrue("runs at scale $scale", rules.runs(true, true, scale))
    assertFalse("no pill", rules.runs(false, true, 1f))
    assertFalse("the app is in the background", rules.runs(true, false, 1f))
    assertFalse("the system's animations are off", rules.runs(true, true, 0f))
    assertFalse(rules.runs(false, false, 1f))
    assertFalse(rules.runs(false, false, 0f))
}

/** Mutation guard 2: only a debug build takes another rate, and only one from 1 to 120. */
internal fun guardRate(rules: WaveRules) {
    for (asked in listOf(null, 1, 15, 24, 60, 120)) assertEquals("a release build ignores $asked", WAVE_RATE, rules.rate(false, asked))
    assertEquals(WAVE_RATE, rules.rate(true, null))
    for (asked in listOf(1, 2, 15, 24, 60, 119, 120)) assertEquals(asked, rules.rate(true, asked))
    for (asked in listOf(0, -1, -30, 121, 240, Int.MAX_VALUE, Int.MIN_VALUE)) assertEquals("a debug build refuses $asked", WAVE_RATE, rules.rate(true, asked))
}

/** Mutation guard 3: an update is due one step after the last one, less the slack, at every rate. */
internal fun guardDue(rules: FrameRules) {
    assertEquals(33_333_333L, rules.stepNs(30))
    assertEquals(41_666_666L, rules.stepNs(24))
    assertEquals(66_666_666L, rules.stepNs(15))
    assertEquals(MS, FRAME_SLACK_NS)
    for (rate in listOf(15, 24, 30, 60)) {
        val step = rules.stepNs(rate)
        assertFalse("rate $rate: no update on the frame of the last one", rules.due(0L, rate))
        assertFalse("rate $rate: too early", rules.due(step - FRAME_SLACK_NS - 1L, rate))
        assertTrue("rate $rate: the slack counts", rules.due(step - FRAME_SLACK_NS, rate))
        assertTrue(rules.due(step, rate))
        assertTrue(rules.due(step * 3, rate))
    }
}

/** Mutation guard 4: the sleep ends half a frame before the first frame on which the update is due, and a due update asks at once. */
internal fun guardSleep(rules: WaveRules) {
    // 60 Hz: frames every 16.67 ms. The update at 30 a second is due on the second frame (33.3 ms), at 24 on the third, at 15 on the fourth.
    assertEquals(24L, rules.sleepMs(0L, 30, HZ_60))
    assertEquals(41L, rules.sleepMs(0L, 24, HZ_60))
    assertEquals(58L, rules.sleepMs(0L, 15, HZ_60))
    // 120 Hz: frames every 8.33 ms.
    assertEquals(29L, rules.sleepMs(0L, 30, HZ_120))
    assertEquals(37L, rules.sleepMs(0L, 24, HZ_120))
    // 16.67 ms after the due time of the last update (its frame came late, or a frame that is not due yet came then) one
    // more frame is left at 30 a second, so the sleep ends in its middle.
    assertEquals(8L, rules.sleepMs(HZ_60, 30, HZ_60))
    assertEquals(24L, rules.sleepMs(HZ_60, 24, HZ_60))
    // Exactly one frame left, and one nanosecond more than that.
    assertEquals(8L, rules.sleepMs(frameStepNs(30) - FRAME_SLACK_NS - HZ_60, 30, HZ_60))
    assertEquals(24L, rules.sleepMs(frameStepNs(30) - FRAME_SLACK_NS - HZ_60 - 1L, 30, HZ_60))
    for (since in listOf(frameStepNs(30) - FRAME_SLACK_NS, frameStepNs(30), 5 * SECOND)) assertEquals("due after $since", 0L, rules.sleepMs(since, 30, HZ_60))
    assertEquals(0L, rules.sleepMs(frameStepNs(30) - FRAME_SLACK_NS - 1L, 30, 2L))
}

/** Mutation guard 5: the clock moves on by the time that passed, by less with a longer animator scale, and by 0.1 s at most after a pause. */
internal fun guardAdvance(rules: WaveRules) {
    assertEquals(33_333_333L, rules.advanceNs(33_333_333L, 1f))
    assertEquals(16_666_666L, rules.advanceNs(33_333_333L, 2f))
    assertEquals(66_666_666L, rules.advanceNs(33_333_333L, 0.5f))
    assertEquals(99_999_999L, rules.advanceNs(99_999_999L, 1f))
    assertEquals(100_000_000L, rules.advanceNs(100_000_000L, 1f))
    assertEquals(100_000_000L, rules.advanceNs(100_000_001L, 1f))
    assertEquals(100_000_000L, rules.advanceNs(60 * SECOND, 1f))
    assertEquals(50_000_000L, rules.advanceNs(60 * SECOND, 2f))
}

/**
 * What the clock must do on a simulated screen, whoever runs its steps. [clock] runs one on a screen at a rate for some
 * seconds after its first frame and answers how far the water moved.
 */
private fun assertKeepsTheGrid(clock: (screen: FakeScreen, rate: Int, seconds: Int) -> Long) {
    val seconds = 10
    for (hz in listOf(60, 90, 120)) for (rate in listOf(15, 24, 30)) {
        val screen = FakeScreen(SECOND / hz)
        val time = clock(screen, rate, seconds)
        assertEquals("$rate asked on $hz Hz: updates in $seconds s", rate * seconds, screen.updates)
        assertEquals("$rate asked on $hz Hz: one frame to start and one for each update, none in between", rate * seconds + 1, screen.asked)
        assertTrue("$rate asked on $hz Hz: the water keeps real time, $time ns in $seconds s", abs(time - seconds * SECOND) < MS)
    }
    // 24 a second is no whole number of 60 Hz frames: an update comes after three frames, then after two, and the water
    // moves on by that real time, not by a step of the grid.
    val uneven = FakeScreen(HZ_60)
    clock(uneven, 24, 1)
    assertEquals(setOf(2 * HZ_60, 3 * HZ_60), uneven.moves)
    // A screen that shows no frame from 2 s to 3 s. The frame that ends the pause brings one update, which moves the water
    // by 0.1 s at most, and the grid starts again there: no update on every frame for the 24 that were lost.
    val paused = FakeScreen(HZ_60, held = 2 * SECOND until 3 * SECOND)
    clock(paused, 24, 5)
    assertEquals("47 updates before the pause, the one that ends it and 48 in the two seconds after it", 96, paused.updates)
    assertEquals("after a pause too, one frame for each update", 97, paused.asked)
    assertEquals("the pause moves the water by 0.1 s, and nothing after it is rushed", setOf(2 * HZ_60, 3 * HZ_60, 100 * MS), paused.moves)
}

/**
 * Mutation guard 10: the due time stays on a grid of whole steps. A frame that is not due leaves it, a due frame moves
 * it on by one step however late it came, and a frame that came a step or more too late starts the grid again at that
 * frame. With that rule the clock makes exactly the asked updates over ten simulated seconds on 60, 90 and 120 Hz. With
 * a step counted from the last frame, 24 asked gave 200 updates on 60 Hz and 225 on 90 Hz.
 */
internal fun guardGrid(rules: WaveRules) {
    val grid = 7 * SECOND
    for (rate in listOf(15, 24, 30, 60, 120)) {
        val step = frameStepNs(rate)
        val due = step - FRAME_SLACK_NS
        for (since in listOf(0L, 1L, due / 2, due - 1L)) assertEquals("rate $rate: $since ns after the due time nothing is due", grid, rules.gridNs(grid, grid + since, rate))
        for (since in listOf(due, step, step + 1L, step + due - 1L)) assertEquals("rate $rate: a frame $since ns after the due time moves it on by one step", grid + step, rules.gridNs(grid, grid + since, rate))
        for (since in listOf(step + due, 2 * step, 5 * step + 123L, 60 * SECOND)) assertEquals("rate $rate: held up for $since ns, the grid starts again at that frame", grid + since, rules.gridNs(grid, grid + since, rate))
    }
    // The steps of the loop with these rules, so a mutant of a rule runs the ten seconds too.
    assertKeepsTheGrid { screen, rate, seconds -> screen.paced(rules, rate, seconds) }
}

/** Mutation guard 6: the ring turns once in 7 s, evenly, and starts again where it began. */
internal fun guardRing(rules: WaveRules) {
    assertEquals(0f, rules.turn(0L), 0f)
    assertEquals(90f, rules.turn(1_750 * MS), 1e-3f)
    assertEquals(180f, rules.turn(3_500 * MS), 1e-3f)
    assertEquals(270f, rules.turn(5_250 * MS), 1e-3f)
    assertEquals(0f, rules.turn(7_000 * MS), 0f)
    assertEquals(180f, rules.turn(10_500 * MS), 1e-3f)
    assertTrue("just before the end it is almost round", rules.turn(7_000 * MS - MS) in 359.9f..360f)
    var last = rules.turn(0L)
    for (ms in 10L..6_990L step 10L) {
        val now = rules.turn(ms * MS)
        assertEquals("an even turn at $ms ms", 360f * 10f / 7_000f, now - last, 1e-2f)
        last = now
    }
}

/** How far apart two places of a picture that repeats every [period] look. */
private fun apart(a: Float, b: Float, period: Float): Float {
    val d = abs(a - b) % period
    return minOf(d, period - d)
}

/**
 * Mutation guard 7: every layer slides by exactly one period in its time, evenly and in its own direction, and what is
 * seen never jumps: the end of one slide looks like the start of the next.
 */
internal fun guardSlide(rules: WaveRules) {
    WAVE_LAYERS.forEachIndexed { i, layer ->
        val span = layer.slideMs * MS
        val start = rules.slide(layer, 0L)
        assertEquals("layer $i starts at the edge of its picture", if (layer.back) -layer.period else 0f, start, 0f)
        assertEquals("layer $i: half way", -layer.period / 2, rules.slide(layer, span / 2), 1e-3f)
        assertEquals("layer $i: a quarter", if (layer.back) -layer.period * 0.75f else -layer.period * 0.25f, rules.slide(layer, span / 4), 1e-3f)
        val step = layer.period * 5f / layer.slideMs
        var last = start
        for (ms in 5L..3L * layer.slideMs step 5L) {
            val now = rules.slide(layer, ms * MS)
            assertTrue("layer $i stays within one period at $ms ms: $now", now <= 0f && now >= -layer.period)
            assertEquals("layer $i moves evenly and never jumps at $ms ms", step, apart(now, last, layer.period), 2e-3f)
            if (ms % layer.slideMs >= 5L) assertTrue("layer $i goes ${if (layer.back) "right" else "left"} at $ms ms", if (layer.back) now > last else now < last)
            last = now
        }
        for (ms in listOf(0L, 1L, 777L, layer.slideMs - 1L)) {
            assertEquals("layer $i: one slide later it looks the same", 0f, apart(rules.slide(layer, ms * MS), rules.slide(layer, ms * MS + span), layer.period), 1e-3f)
        }
    }
}

/** Mutation guard 8: every layer rides up to its lift, down to it and back in its time, without a jump. */
internal fun guardLift(rules: WaveRules) {
    WAVE_LAYERS.forEachIndexed { i, layer ->
        val span = layer.liftMs * MS
        assertEquals(0f, rules.lift(layer, 0L), 0f)
        assertEquals("layer $i is highest a quarter in", -layer.lift, rules.lift(layer, span / 4), 2e-3f)
        assertEquals(0f, rules.lift(layer, span / 2), 2e-3f)
        assertEquals("layer $i is lowest at three quarters", layer.lift, rules.lift(layer, span * 3 / 4), 2e-3f)
        assertEquals("layer $i: half way up", -layer.lift / 2, rules.lift(layer, span / 8), 2e-3f)
        assertEquals("layer $i: half way back", layer.lift / 2, rules.lift(layer, span * 7 / 8), 2e-3f)
        val step = 4f * layer.lift * 5f / layer.liftMs
        var last = rules.lift(layer, 0L)
        for (ms in 5L..2L * layer.liftMs step 5L) {
            val now = rules.lift(layer, ms * MS)
            assertTrue("layer $i stays within its lift at $ms ms: $now", abs(now) <= layer.lift + 1e-3f)
            assertTrue("layer $i never jumps at $ms ms: $last to $now", abs(now - last) <= step + 1e-3f)
            last = now
        }
    }
}

/** A random source that answers each draw of a number below a limit with the next of these picks. */
private class Picks(private vararg val picks: (Int) -> Int) : Random() {
    private var at = 0
    override fun nextBits(bitCount: Int): Int = error("the starts draw numbers below a limit")
    override fun nextInt(until: Int): Int = picks[at++ % picks.size](until)
}

/**
 * Mutation guard 11 (work cabd5bf9), the rule of the web's pills too (web/sendwaves.js): at an opening the first pill's
 * water starts anywhere in a minute, and the second pill's so much further that every slide and every ride of every layer
 * is at least a quarter of its round apart. Both starts are whole steps of the approved 24 a second.
 */
internal fun guardStarts(rules: WaveRules) {
    val step = frameStepNs(WAVE_RATE)
    val picks = listOf<(Int) -> Int>({ 0 }, { it / 3 }, { it - 1 })
    fun opened(first: (Int) -> Int, second: (Int) -> Int): Pair<Long, Long> {
        val (ultra, swarm) = rules.starts(Picks(first, second))
        assertEquals("$ultra ns is a whole number of steps", 0L, ultra % step)
        assertEquals("$swarm ns is a whole number of steps", 0L, swarm % step)
        return ultra / step to swarm / step
    }
    // The smallest distance between two pills that are so many steps apart, as a share of the round it is found in.
    fun nearest(lead: Long): Float =
        WAVE_LAYERS.flatMap { listOf(it.slideMs, it.liftMs) }.minOf { round -> apart((lead * step / MS).toFloat(), 0f, round.toFloat()) / round }
    // A quarter, less the part of a millisecond by which the app's rounds are rounded.
    val quarter = 0.249f
    val leads = picks.flatMap { first -> picks.map { second -> opened(first, second).let { (ultra, swarm) -> swarm - ultra } } }
    for (lead in leads) assertTrue("$lead steps apart", nearest(lead) > quarter)
    // All the room is used: one step less or one step more would bring two motions nearer than that.
    assertTrue("from ${leads.min()} steps", nearest(leads.min() - 1L) < quarter)
    assertTrue("to ${leads.max()} steps", nearest(leads.max() + 1L) < quarter)
    assertEquals(0L, opened({ 0 }, { 0 }).first)
    assertEquals(60L * WAVE_RATE - 1L, opened({ it - 1 }, { 0 }).first)
}

/** Mutation guard 9: the lens is for Android 13 (33) and newer; every older version gets the clear glass. */
internal fun guardGlass(glass: (Int) -> SendGlass?) {
    for (sdk in listOf(26, 28, 31, 32)) assertEquals("Android SDK $sdk", SendGlass.Clear, glass(sdk))
    for (sdk in listOf(33, 34, 35, 36, 40)) assertEquals("Android SDK $sdk", SendGlass.Lens, glass(sdk))
}

internal fun waveGuards(rules: WaveRules) {
    guardStop(rules)
    guardRate(rules)
    guardSleep(rules)
    guardAdvance(rules)
    guardGrid(rules)
    guardRing(rules)
    guardSlide(rules)
    guardLift(rules)
    guardStarts(rules)
}

internal val shippedWaves = WaveRules(::wavesRun, ::waveRateOf, ::waveGridNs, ::waveSleepMs, ::waveAdvanceNs, ::ringTurn, ::waveSlide, ::waveLift, ::waveStarts)
internal val shippedFrames = FrameRules(::frameStepNs, ::frameDue)

private val WAVE_TARGETS = setOf("wavesRun", "waveRateOf", "waveGridNs", "waveSleepMs", "waveAdvanceNs", "ringTurn", "waveSlide", "waveLift", "cycle", "waveStarts")
private const val LINES_MEET = "the lines of waveLift meet at 0.25 and at 0.75: there both sides give exactly -1 and exactly 1, because 0.25, 0.5 and 0.75 are exact floats, so it does not matter which side takes the point itself"
private const val NAN_ONLY = "FCMPL and FCMPG differ only when an operand is NaN; the scale, the cycle and the layer values are finite numbers"

internal object WaveMutator : CodeMutator(
    "dev.zigmini.app.ui.SendModeWavesKt", { it in WAVE_TARGETS },
    mapOf(Regex(".*@FCMP[LG]#\\d+:toFCMP[LG]") to NAN_ONLY, Regex("waveLift.*@IFGE#[01]:boundary") to LINES_MEET),
) {
    fun rulesOf(bytes: ByteArray): WaveRules {
        val methods = load(bytes).declaredMethods.filter { it.name in WAVE_TARGETS }.onEach { it.isAccessible = true }.associateBy { it.name }
        fun call(name: String, vararg args: Any?): Any? = invoke(methods.getValue(name), *args.map { it as Any }.toTypedArray())
        return WaveRules(
            { present, started, scale -> call("wavesRun", present, started, scale) as Boolean },
            // A null rate cannot go through the vararg above: the method is called by hand.
            { debug, asked -> try { methods.getValue("waveRateOf").invoke(null, debug, asked) as Int } catch (e: java.lang.reflect.InvocationTargetException) { throw e.targetException } },
            { grid, now, rate -> call("waveGridNs", grid, now, rate) as Long },
            { since, rate, frame -> call("waveSleepMs", since, rate, frame) as Long },
            { since, scale -> call("waveAdvanceNs", since, scale) as Long },
            { nanos -> call("ringTurn", nanos) as Float },
            { layer, nanos -> call("waveSlide", layer, nanos) as Float },
            { layer, nanos -> call("waveLift", layer, nanos) as Float },
            { random -> (call("waveStarts", random) as Pair<*, *>).let { (ultra, swarm) -> ultra as Long to swarm as Long } },
        )
    }
}

/** `frameStepNs` is one division of long numbers, which the mutator has no operator for; `frameDue` calls it, so the guard still checks its numbers. */
internal object FrameMutator : CodeMutator("dev.zigmini.app.ui.ParticleHubKt", { it == "frameDue" }, emptyMap()) {
    fun rulesOf(bytes: ByteArray): FrameRules {
        val methods = load(bytes).declaredMethods.filter { it.name == "frameStepNs" || it.name == "frameDue" }.associateBy { it.name }
        return FrameRules({ rate -> invoke(methods.getValue("frameStepNs"), rate) as Long }, { since, rate -> invoke(methods.getValue("frameDue"), since, rate) as Boolean })
    }
}

internal object GlassMutator : CodeMutator("dev.zigmini.app.ui.SendModeGlassKt", { it == "sendGlassOf" }, emptyMap()) {
    fun glassOf(bytes: ByteArray): (Int) -> SendGlass? {
        val method = load(bytes).declaredMethods.single { it.name == "sendGlassOf" }
        return { sdk -> invoke(method, sdk) as SendGlass? }
    }
}

/**
 * A screen that shows a frame every [frameNs], for the loop of the clock: it counts the frames the loop asks for and the
 * updates they bring, and keeps how far each update moved the water. While [held] it shows no frame (a pause).
 */
private class FakeScreen(val frameNs: Long, val held: LongRange = LongRange.EMPTY) {
    var now = 0L
    var asked = 0
    var updates = 0
    val moves = mutableSetOf<Long>()
    /** The time of the first frame: a run lasts its seconds from there. */
    private var started = 0L

    private fun nextFrame() {
        asked++
        now = (now / frameNs + 1) * frameNs
        if (now in held) now = (held.last / frameNs + 1) * frameNs
        if (asked == 1) started = now
    }

    private fun moved(ns: Long) {
        updates++
        moves += ns
    }

    /** Runs the real loop at [rate] for [seconds] with [runs] as its switch; the result is the clock's time at the end. */
    fun run(rate: Int, seconds: Int, scale: Float = 1f, runs: () -> Boolean = { true }): Long {
        val clock = WaveClock()
        runBlocking {
            runWaveClock(
                clock, rate, frameNs, { runs() && now < started + seconds * SECOND }, { scale },
                frame = { block ->
                    nextFrame()
                    val before = clock.nanos
                    val since = block(now)
                    if (clock.nanos != before) moved(clock.nanos - before)
                    since
                },
                sleep = { ms -> now += ms * MS },
            )
        }
        return clock.nanos
    }

    /**
     * The steps of that loop with [rules] in place of the shipped ones, so that a mutant of a rule runs here: a frame, the
     * answer of the grid, the sleep of the rule. The result is how far the water moved.
     */
    fun paced(rules: WaveRules, rate: Int, seconds: Int): Long {
        var time = 0L
        var last = 0L
        var grid = 0L
        while (now < started + seconds * SECOND) {
            nextFrame()
            if (last == 0L) {
                last = now
                grid = now
            } else {
                val due = rules.gridNs(grid, now, rate)
                if (due != grid) {
                    val step = rules.advanceNs(now - last, 1f)
                    time += step
                    moved(step)
                    last = now
                    grid = due
                }
            }
            val wait = rules.sleepMs(now - grid, rate, frameNs)
            if (wait > 0L) now += wait * MS
        }
        return time
    }
}

class SendModeWaveGuardTest {
    @Test fun theWaterMovesOnlyWithAPillAStartedScreenAndAnimationsOn() = guardStop(shippedWaves)

    @Test fun onlyADebugBuildTakesAnotherRate() = guardRate(shippedWaves)

    @Test fun anUpdateIsDueOneStepAfterTheLastOne() = guardDue(shippedFrames)

    @Test fun theSleepEndsJustBeforeTheFrameOfTheNextUpdate() = guardSleep(shippedWaves)

    @Test fun theClockMovesOnByTheTimeThatPassed() = guardAdvance(shippedWaves)

    @Test fun theDueTimeStaysOnAGridOfWholeSteps() = guardGrid(shippedWaves)

    @Test fun theRingTurnsOnceInSevenSeconds() = guardRing(shippedWaves)

    @Test fun everyLayerSlidesByExactlyOnePeriodWithoutAJump() = guardSlide(shippedWaves)

    @Test fun everyLayerRidesUpAndDownWithoutAJump() = guardLift(shippedWaves)

    @Test fun theTwoPillsOpenAtDifferentPlacesOfTheirWater() = guardStarts(shippedWaves)

    @Test
    fun anOpeningPutsTheWaterAtItsStartAndLeavesTheRingAlone() {
        val clock = WaveClock()
        clock.nanos = 3 * SECOND
        clock.startWater(50 * SECOND)
        assertEquals(50 * SECOND, clock.waterNanos)
        clock.nanos += 41 * MS
        assertEquals("the water moves on by the same time as the ring", 50 * SECOND + 41 * MS, clock.waterNanos)
        assertEquals(3 * SECOND + 41 * MS, clock.nanos)
        // The next opening counts from its own start, however long the clock ran before it.
        clock.startWater(0L)
        assertEquals(0L, clock.waterNanos)
    }

    @Test fun theLensIsForAndroid13AndNewer() = guardGlass(::sendGlassOf)

    @Test
    fun aStoppedClockAsksForNoFrameAtAll() {
        for ((present, started, scale) in listOf(Triple(false, true, 1f), Triple(true, false, 1f), Triple(true, true, 0f))) {
            val screen = FakeScreen(HZ_60)
            val time = screen.run(WAVE_RATE, seconds = 5, scale = scale) { wavesRun(present, started, scale) }
            assertEquals("present=$present started=$started scale=$scale asks for no frame", 0, screen.asked)
            assertEquals(0L, time)
        }
    }

    /**
     * The loop itself, as a pill runs it, on the screens of the guard above (which runs a mutant's rules in the loop's
     * steps): the asked updates on every screen, one frame for each so that a lower rate costs less, and no rush after a pause.
     */
    @Test
    fun theClockMakesTheAskedUpdatesWithOneFrameForEachAndNoRushAfterAPause() = assertKeepsTheGrid { screen, rate, seconds -> screen.run(rate, seconds) }

    @Test
    fun animationsSwitchedOffWhileTheClockRunsStopIt() {
        val screen = FakeScreen(HZ_60)
        var scale = 1f
        val clock = WaveClock()
        runBlocking {
            runWaveClock(
                clock, WAVE_RATE, HZ_60, { wavesRun(true, true, scale) }, { scale },
                frame = { block ->
                    screen.asked++
                    screen.now = (screen.now / HZ_60 + 1) * HZ_60
                    if (screen.now >= SECOND) scale = 0f
                    block(screen.now)
                },
                sleep = { ms -> screen.now += ms * MS },
            )
        }
        assertEquals("the first frame, one for each update of the first second, and the frame that saw the switch", WAVE_RATE + 1, screen.asked)
        assertTrue("the frame that saw the switch moved nothing: ${clock.nanos}", clock.nanos < SECOND)
    }

    @Test
    fun aSlowerAnimatorScaleSlowsTheWaterAndCostsTheSame() {
        val plain = FakeScreen(HZ_60)
        val slow = FakeScreen(HZ_60)
        val time = plain.run(WAVE_RATE, seconds = 4)
        val half = slow.run(WAVE_RATE, seconds = 4, scale = 2f)
        assertEquals(plain.asked, slow.asked)
        assertTrue("half the speed: $half of $time", abs(half * 2 - time) < 10 * MS)
    }

    @Test
    fun theLayersMoveOnTheirOwnAndNeverInStep() {
        val always = WAVE_LAYERS.filterIndexed { i, _ -> i != PRESSED_LAYER }
        assertEquals(3, always.size)
        assertEquals("no two layers slide in the same time", always.size, always.map { it.slideMs }.toSet().size)
        assertEquals("no two layers ride in the same time", always.size, always.map { it.liftMs }.toSet().size)
        assertEquals("neighbours slide against each other", listOf(false, true, false, true), WAVE_LAYERS.map { it.back })
        // A layer's slide and its ride are two motions: after one whole slide the ride of the second layer is somewhere else.
        val second = WAVE_LAYERS[1]
        assertTrue(second.slideMs != second.liftMs)
        assertEquals(waveSlide(second, 0L), waveSlide(second, second.slideMs * MS), 1e-3f)
        assertTrue(abs(waveLift(second, second.slideMs * MS) - waveLift(second, 0L)) > 0.5f)
    }

    @Test
    fun theUnmutatedClassesLoadedApartPassEveryGuard() {
        waveGuards(WaveMutator.rulesOf(WaveMutator.original))
        guardDue(FrameMutator.rulesOf(FrameMutator.original))
        guardGlass(GlassMutator.glassOf(GlassMutator.original))
    }

    @Test
    fun theMutatorsFindMutantsInEveryRule() {
        val mutated = WaveMutator.all().map { it.method.substringBefore('(') }.toSet()
        assertTrue("every rule has mutants: $mutated", mutated.containsAll(WAVE_TARGETS))
        // An exclusion that matches no mutant any more is out of date.
        assertEquals(setOf(NAN_ONLY, LINES_MEET), WaveMutator.all().mapNotNull { WaveMutator.excludedReason(it) }.toSet())
        assertTrue(FrameMutator.all().isNotEmpty())
        assertTrue(GlassMutator.all().isNotEmpty())
    }
}
