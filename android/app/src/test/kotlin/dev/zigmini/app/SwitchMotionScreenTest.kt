package dev.zigmini.app

import android.graphics.Bitmap
import android.graphics.Canvas
import androidx.activity.ComponentActivity
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.Recomposer
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshots.Snapshot
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.compositeOver
import androidx.compose.ui.graphics.lerp
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.test.assertIsOff
import androidx.compose.ui.test.assertIsOn
import androidx.compose.ui.test.assertIsSelected
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.test.performSemanticsAction
import androidx.compose.ui.text.TextLayoutResult
import androidx.compose.ui.unit.Density
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import dev.zigmini.app.ui.AppActions
import dev.zigmini.app.ui.SecuritySettingsState
import dev.zigmini.app.ui.SwitchWord
import dev.zigmini.app.ui.WordSwitch
import dev.zigmini.app.ui.Zig
import dev.zigmini.app.ui.ZigApp
import dev.zigmini.app.ui.ZigColors
import dev.zigmini.app.ui.ZigSwitch
import dev.zigmini.app.ui.ZigTheme
import dev.zigmini.core.GatewayEntry
import dev.zigmini.core.GatewaySocket
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import kotlin.math.abs

/**
 * The knob of a switch and the ground of the chosen word glide like the mark of the bar (work 2a31df47, ui/Buttons.kt). The test's clock
 * goes frame by frame, and both are looked for in the picture of the screen, where the eye finds them.
 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], qualifiers = "w390dp-h844dp-xxhdpi")
class SwitchMotionScreenTest {
    @get:Rule val rule = createAndroidComposeRule<ComponentActivity>()

    private var checked by mutableStateOf<Boolean?>(false)
    private var chosen by mutableIntStateOf(0)
    private var words by mutableStateOf(listOf("짧다", "조금 더 긴 낱말", "셋"))
    private var lowSpec by mutableStateOf(false)
    private var fontScale by mutableFloatStateOf(1f)
    private var width by mutableIntStateOf(390)
    private var shown by mutableStateOf(true)

    private fun show() {
        rule.setContent {
            ZigTheme(lowSpec = lowSpec) {
                CompositionLocalProvider(LocalDensity provides Density(LocalDensity.current.density, fontScale)) {
                    Column(Modifier.width(width.dp).background(Zig.bg).padding(12.dp)) {
                        if (shown) {
                            ZigSwitch(checked, { checked = it }, Modifier.testTag("switch"))
                            WordSwitch("낱말", words.mapIndexed { at, word -> SwitchWord(word, "word-$at", at == chosen) { chosen = at } }, large = true)
                        }
                    }
                }
            }
        }
        rule.waitForIdle()
        rule.mainClock.autoAdvance = false
    }

    private fun frame() {
        Snapshot.sendApplyNotifications()
        rule.mainClock.advanceTimeByFrame()
    }

    /** What [look] sees on each of the next [count] frames: the whole of a way and some frames after it. */
    private fun <T> frames(count: Int = 22, look: () -> T): List<T> = List(count) {
        frame()
        look()
    }

    private fun px(length: Dp): Int = with(rule.density) { length.roundToPx() }

    private fun place(tag: String): Rect = rule.onNodeWithTag(tag, useUnmergedTree = true).fetchSemanticsNode().boundsInWindow

    /** One line of the screen at [y], as it looks now. */
    private fun line(y: Float): Bitmap {
        rule.waitForIdle()
        val view = rule.activity.window.decorView
        return Bitmap.createBitmap(view.width, 1, Bitmap.Config.ARGB_8888).also { view.draw(Canvas(it).apply { translate(0f, -y.toInt().toFloat()) }) }
    }

    private fun channels(color: Int): List<Int> = listOf(16, 8, 0).map { color shr it and 255 }

    private fun apart(a: Int, b: Int): Int = channels(a).zip(channels(b)).maxOf { (x, y) -> abs(x - y) }

    /** Where the knob is: 0 at the end of off, 1 at the end of on. It is the only bright thing in the track, also while the switch is half faded. */
    private fun knob(tag: String = "switch"): Float {
        val box = place(tag)
        val line = line(box.center.y)
        val inside = box.left.toInt() + px(3.dp) until box.right.toInt() - px(3.dp)
        return (inside.first { x -> channels(line.getPixel(x, 0)).all { it > 225 } } - inside.first) / px(18.dp).toFloat()
    }

    /** The colour of the track, over the knob. */
    private fun track(): Int = place("switch").center.let { line(it.y - px(13.dp) + px(1.5.dp)).getPixel(it.x.toInt(), 0) }

    /** A press that takes no time. A finger takes some frames, so what is pressed second would set out later. */
    private fun press(tag: String) {
        rule.onNodeWithTag(tag).performSemanticsAction(SemanticsActions.OnClick)
    }

    /** The two edges of the mark under the words, [down] from its upper edge: over the words, and from 7dp on clear of its corners. */
    private fun mark(down: Dp = 8.dp): Pair<Float, Float> {
        // The whole frame, not from the first word to the last: in a narrow place no room is left for the last one.
        val frame = rule.onNodeWithContentDescription("낱말", useUnmergedTree = true).fetchSemanticsNode().boundsInWindow
        val line = line(frame.top + px(down))
        val ground = ZigColors.Light.deep.compositeOver(ZigColors.Light.bg).toArgb()
        val marked = (frame.left.toInt() until frame.right.toInt()).filter { apart(line.getPixel(it, 0), ground) > 5 }
        return marked.first().toFloat() to marked.last() + 1f
    }

    private fun edges(word: Int): Pair<Float, Float> = place("word-$word").let { it.left to it.right }

    private fun verifyMarkOn(word: Int, message: String) {
        val (mark, edges) = mark() to edges(word)
        assertTrue("$message: the mark at $mark, the word at $edges", abs(mark.first - edges.first) <= 1f && abs(mark.second - edges.second) <= 1f)
    }

    /** [near] is how exactly a place can be read from the picture. */
    private fun verifyWay(steps: List<Float>, from: Float, to: Float, near: Float) {
        val way = listOf(from) + steps
        val far = abs(to - from)
        assertTrue("from $from to $to, never back: $steps", way.zipWithNext().all { (a, b) -> if (to > from) b >= a - near else b <= a + near })
        assertTrue("without a jump: $steps", way.zipWithNext().all { (a, b) -> abs(b - a) < 0.3f * far })
        assertTrue("half way through it is between the two: $steps", steps[240 / 32 + 1].let { it > minOf(from, to) + 0.05f * far && it < maxOf(from, to) - 0.05f * far })
        assertTrue("not there after 160ms: $steps", abs(steps[160 / 16] - to) > 0.05f * far)
        assertEquals("there after 240ms: $steps", to, steps[240 / 16 + 3], near)
    }

    private fun verifyKnobWay(steps: List<Float>, to: Float) = verifyWay(steps, 1f - to, to, KNOB_NEAR)

    private fun verifyMarkWay(steps: List<Pair<Float, Float>>, from: Int, to: Int) {
        verifyWay(steps.map { it.first }, edges(from).first, edges(to).first, 1f)
        verifyWay(steps.map { it.second }, edges(from).second, edges(to).second, 1f)
    }

    @Test
    fun theKnobGlidesToItsOtherEndAndTheTrackTakesItsColorOnTheWay() {
        show()
        for ((on, to) in listOf(true to 1f, false to 0f)) {
            checked = on
            val steps = frames { knob() to track() }
            verifyKnobWay(steps.map { it.first }, to)
            for ((at, color) in steps) {
                val due = lerp(ZigColors.Light.switchOff, ZigColors.Light.accent, at).toArgb()
                assertTrue("the track with the knob at $at: ${channels(color)}, not ${channels(due)}", apart(color, due) <= 5)
            }
        }
    }

    private fun ink(word: Int): Color {
        val layouts = mutableListOf<TextLayoutResult>()
        checkNotNull(rule.onNodeWithTag("word-$word").fetchSemanticsNode().config[SemanticsActions.GetTextLayoutResult].action).invoke(layouts)
        return layouts.first().layoutInput.style.color
    }

    @Test
    fun theMarkGoesFromTheEdgesOfAWordToThoseOfTheNextWithItsCornersRound() {
        show()
        verifyMarkOn(0, "at rest")
        fun corners(): Pair<Float, Float> = (mark() to mark(down = 2.dp)).let { (whole, top) -> top.first - whole.first to whole.second - top.second }
        val round = corners()
        assertTrue("the corners at rest: $round", round.first >= px(1.5.dp) && round.second >= px(1.5.dp))
        val (strong, muted) = ZigColors.Light.strong to ZigColors.Light.muted
        for ((from, to) in listOf(0 to 1, 1 to 2, 2 to 0)) {
            chosen = to
            val inks = mutableListOf<Pair<Color, Color>>()
            val steps = frames {
                val now = corners()
                assertTrue("the corners on the way: $now, at rest $round", abs(now.first - round.first) <= 1f && abs(now.second - round.second) <= 1f)
                inks += ink(from) to ink(to)
                mark()
            }
            verifyMarkWay(steps, from, to)
            assertTrue("the ink of the word it leaves: $inks", inks[4].first != strong && inks.last().first == muted)
            assertTrue("the ink of the word it reaches: $inks", inks.first().second == muted && inks[8].second.let { it != muted && it != strong } && inks.last().second == strong)
        }
    }

    @Test
    fun aSecondPressOnTheWayTurnsTheKnobAndTheMarkFromWhereTheyAre() {
        show()
        press("switch")
        press("word-2")
        repeat(5) { frame() }
        val (knob, mark) = knob() to mark().first
        val (first, last) = edges(0).first to edges(2).first
        assertTrue("the knob is on its way: $knob", knob in 0.15f..0.85f)
        assertTrue("the mark is on its way from $first to $last: $mark", (mark - first) / (last - first) in 0.15f..0.85f)
        press("switch")
        press("word-0")
        val steps = frames { knob() to mark().first }
        rule.onNodeWithTag("switch").assertIsOff()
        rule.onNodeWithTag("word-0").assertIsSelected()
        assertEquals("the knob goes on from there: $steps", knob, steps.first().first, 0.2f)
        assertEquals("the mark goes on from there: $steps", mark, steps.first().second, 0.2f * (last - first))
        assertTrue("both straight back: $steps", steps.zipWithNext().all { (a, b) -> b.first <= a.first + KNOB_NEAR && b.second <= a.second + 1f })
        assertEquals("the knob: $steps", 0f, steps.last().first, KNOB_NEAR)
        verifyMarkOn(0, "back again")
    }

    @Test
    fun aValueThatIsReadForTheFirstTimeStandsAtOnceAndTheNextOneGlides() {
        checked = null
        show()
        rule.onNodeWithTag("switch").assertIsOff()
        assertEquals("not known yet", 0f, knob(), KNOB_NEAR)
        checked = true
        val read = frames { knob() to track() }
        assertTrue("read for the first time: $read", read.all { (at, color) -> abs(at - 1f) <= KNOB_NEAR && apart(color, ZigColors.Light.accent.toArgb()) <= 2 })
        rule.onNodeWithTag("switch").assertIsOn()
        checked = false
        verifyKnobWay(frames { knob() }, 0f)
    }

    @Test
    fun aNewLanguageAnotherFontSizeAndAnotherWidthHaveTheMarkInPlaceAtOnce() {
        show()
        chosen = 1
        verifyMarkWay(frames { mark() }, 0, 1)
        fun verifyInPlace(what: String, change: () -> Unit) {
            val before = edges(1)
            change()
            repeat(6) {
                frame()
                verifyMarkOn(1, "$what, frame $it")
            }
            assertTrue("$what moves an edge of the word: $before", abs(before.first - edges(1).first) + abs(before.second - edges(1).second) > px(8.dp))
        }
        verifyInPlace("another language") { words = listOf("Short one", "The second word", "Third") }
        verifyInPlace("a larger font") { fontScale = 1.3f }
        verifyInPlace("a narrow place") { width = 200 }
        verifyInPlace("a wide place") { width = 390 }
    }

    @Test
    fun inTheLowSpecLookTheKnobAndTheMarkChangeAtOnce() {
        show()
        checked = true
        chosen = 2
        frames { knob() to mark() }.let { steps ->
            verifyKnobWay(steps.map { it.first }, 1f)
            verifyMarkWay(steps.map { it.second }, 0, 2)
        }
        lowSpec = true
        for ((on, word) in listOf(false to 0, true to 1)) {
            checked = on
            chosen = word
            repeat(22) {
                frame()
                assertEquals("the knob, frame $it", if (on) 1f else 0f, knob(), KNOB_NEAR)
                verifyMarkOn(word, "low-spec, frame $it")
            }
        }
        // The switch back moves nothing.
        lowSpec = false
        repeat(4) {
            frame()
            assertEquals(1f, knob(), KNOB_NEAR)
            verifyMarkOn(1, "the liquid look again, frame $it")
        }
    }

    @Test
    fun aSwitchThatComesAnewStandsInPlaceAndOnlyAWayAsksForFrames() {
        shown = false
        checked = true
        chosen = 2
        show()
        shown = true
        repeat(4) {
            frame()
            assertEquals("the knob, frame $it", 1f, knob(), KNOB_NEAR)
            verifyMarkOn(2, "drawn first, frame $it")
        }
        fun composed(): Long = Recomposer.runningRecomposers.value.sumOf { it.changeCount }
        fun waits(): Boolean = Recomposer.runningRecomposers.value.any { it.hasPendingWork }
        assertEquals("at rest nothing waits for a frame", false, waits())
        checked = false
        chosen = 0
        repeat(3) { frame() }
        val (knob, mark, before) = Triple(knob(), mark().first, composed())
        repeat(5) { frame() }
        assertTrue("both went on from $knob and $mark to ${knob()} and ${mark().first}", knob() < knob - 0.1f && mark().first < mark - px(8.dp))
        assertEquals("what was composed on the way", before, composed())
        repeat(12) { frame() }
        assertEquals("the knob has arrived", 0f, knob(), KNOB_NEAR)
        verifyMarkOn(0, "arrived")
        assertEquals("and again nothing waits for a frame", false, waits())
    }

    @Test
    fun onTheSecurityScreenTheFirstAnswerStandsARefusedChangeMovesNothingAndATakenOneGlides() {
        var settings by mutableStateOf(SecuritySettingsState())
        val gateway = GatewayEntry("a".repeat(32), "https://a.example", 1, name = "Zig")
        val tag = "setting-engine-check-switch"
        rule.setContent {
            ZigTheme {
                ZigApp(
                    UiState(
                        screen = Screen.Chat, page = AppPage.More, morePage = MorePage.Security, activeGateway = gateway.gatewayId, gateways = listOf(gateway),
                        connection = GatewaySocket.State.OPEN, securitySettings = settings,
                    ),
                    AppActions(setSecuritySetting = { id, _ -> settings = settings.copy(saving = setOf(id), error = null) }),
                )
            }
        }
        rule.onNodeWithTag(tag).performScrollTo()
        rule.waitForIdle()
        rule.mainClock.autoAdvance = false
        fun verifyOn(what: String) = frames { knob(tag) }.let { steps -> assertTrue("$what: $steps", steps.all { abs(it - 1f) <= KNOB_NEAR }) }
        assertEquals("before the gateway answers", 0f, knob(tag), KNOB_NEAR)
        settings = settings.copy(engineCheck = true, outputCheck = false)
        verifyOn("its first answer")
        rule.onNodeWithTag(tag).performClick()
        assertEquals("the press asks the gateway", 1, settings.saving.size)
        verifyOn("while it is saved")
        settings = settings.copy(saving = emptySet(), error = "거절됨")
        verifyOn("refused")
        rule.onNodeWithTag(tag).assertIsOn().performClick()
        verifyOn("while it is saved again")
        settings = settings.copy(engineCheck = false, saving = emptySet())
        verifyKnobWay(frames { knob(tag) }, 0f)
        rule.onNodeWithTag(tag).assertIsOff()
    }

    private companion object {
        /** A pixel and a half of the 54 that the knob goes. */
        const val KNOB_NEAR = 0.03f
    }
}
