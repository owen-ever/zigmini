package dev.zigmini.app

import android.graphics.Bitmap
import android.graphics.Canvas
import androidx.activity.ComponentActivity
import androidx.compose.foundation.layout.Box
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
import androidx.compose.ui.MotionDurationScale
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.test.assertIsSelected
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performClick
import androidx.compose.ui.text.TextLayoutResult
import androidx.compose.ui.unit.Density
import androidx.compose.ui.unit.dp
import dev.zigmini.app.ui.AppActions
import dev.zigmini.app.ui.ButtonKind
import dev.zigmini.app.ui.ZigApp
import dev.zigmini.app.ui.ZigColors
import dev.zigmini.app.ui.ZigTheme
import dev.zigmini.app.ui.buttonLook
import dev.zigmini.core.ChatState
import dev.zigmini.core.DecisionCounters
import dev.zigmini.core.GatewaySocket
import dev.zigmini.core.InboxState
import dev.zigmini.core.WorkStatus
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
 * The mark under the chosen page glides from page to page, in the bar of a phone (improvement 912, [PageBarScreenTest]) and in the rail of a
 * wide screen (improvement 939, [PageRailScreenTest]), which share it (ui/Frame.kt). The test's clock goes frame by frame, and the mark is
 * looked for in the picture of the screen, where the eye finds it. The app is [wide] dp wide at first.
 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], qualifiers = "w840dp-h844dp-xxhdpi")
abstract class PageMarkScreen(wide: Int) {
    /** Android's switch for animations. */
    private var animations = 1f

    @get:Rule val rule = createAndroidComposeRule<ComponentActivity>(effectContext = object : MotionDurationScale { override val scaleFactor get() = animations })

    protected var state by mutableStateOf(
        UiState(
            screen = Screen.Chat, connection = GatewaySocket.State.OPEN, chat = ChatState(omo = "ready"), workStatus = WorkStatus(1, emptyList()),
            inbox = InboxState(counters = DecisionCounters(pending = 3)),
        ),
    )
    private var lowSpec by mutableStateOf(false)
    protected var width by mutableIntStateOf(wide)
    protected var textSize by mutableFloatStateOf(1f)

    protected fun show() {
        rule.setContent {
            CompositionLocalProvider(LocalDensity provides Density(LocalDensity.current.density, textSize)) {
                ZigTheme(lowSpec = lowSpec) { Box(Modifier.width(width.dp)) { ZigApp(state, AppActions(openPage = { state = state.copy(page = it) })) } }
            }
        }
        rule.waitForIdle()
        rule.mainClock.autoAdvance = false
    }

    protected fun frame() {
        Snapshot.sendApplyNotifications()
        rule.mainClock.advanceTimeByFrame()
    }

    protected fun place(tag: String): Rect = rule.onNodeWithTag(tag, useUnmergedTree = true).fetchSemanticsNode().boundsInWindow

    protected fun px(dp: Int): Float = with(rule.density) { dp.dp.toPx() }

    /** One line of the screen at [y], as it looks now. */
    protected fun line(y: Float): Bitmap = picture(0f, y, rule.activity.window.decorView.width, 1)

    /** One column of the screen at [x], as it looks now. */
    protected fun column(x: Float): Bitmap = picture(x, 0f, 1, rule.activity.window.decorView.height)

    private fun picture(x: Float, y: Float, width: Int, height: Int): Bitmap {
        rule.waitForIdle()
        return Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888)
            .also { rule.activity.window.decorView.draw(Canvas(it).apply { translate(-x.toInt().toFloat(), -y.toInt().toFloat()) }) }
    }

    /** Whether [color] is another one than that of the [ground], to the eye. */
    protected fun differs(color: Int, ground: Int): Boolean = listOf(16, 8, 0).sumOf { abs((color shr it and 255) - (ground shr it and 255)) } > 40

    /** Where the mark is, counted in items: 0 is the first one, and 1.5 half way from the second to the third. */
    protected abstract fun mark(): Float

    protected fun verifyStill(at: Float) = repeat(4) {
        frame()
        assertEquals("$width dp wide, text $textSize", at, mark(), 0.01f)
    }

    /** Shows [page], and gives the place of the mark on every frame of its way and some after it. */
    protected fun wayTo(page: AppPage): List<Float> {
        state = state.copy(page = page)
        return List(22) {
            frame()
            mark()
        }
    }

    protected fun verifyWay(steps: List<Float>, from: Float, to: Float) {
        val way = listOf(from) + steps
        assertTrue("from $from to $to, never back: $steps", way.zipWithNext().all { (a, b) -> if (to > from) b >= a - 0.01f else b <= a + 0.01f })
        assertTrue("without a jump: $steps", way.zipWithNext().all { (a, b) -> abs(b - a) < 0.3f * abs(to - from) })
        assertTrue("half way through it is between the two: $steps", steps[240 / 32 + 1].let { it > minOf(from, to) + 0.05f && it < maxOf(from, to) - 0.05f })
        assertTrue("not there too early: $steps", abs(steps[240 / 16 - 2] - to) > 0.01f)
        assertEquals("there after 240ms: $steps", to, steps[240 / 16 + 3], 0.01f)
    }

    @Test
    fun theMarkGoesToTheNewPageAndPastThoseBetween() {
        show()
        assertEquals("it stands on the first page at once", 0f, mark(), 0.01f)
        verifyWay(wayTo(AppPage.Work), 0f, 2f)
        verifyWay(wayTo(AppPage.Chat), 2f, 0f)
        verifyWay(wayTo(AppPage.More), 0f, 3f)
        verifyWay(wayTo(AppPage.Inbox), 3f, 1f)
    }

    @Test
    fun aPressOnTheWayTurnsTheMarkFromWhereItIs() {
        show()
        state = state.copy(page = AppPage.More)
        // The press comes once the mark has passed the page that it goes back to.
        val way = mutableListOf(mark())
        while (way.size < 15 && way.last() < 1.3f) {
            frame()
            way += mark()
        }
        val at = way.last()
        assertTrue("on its way to the last page: $way", at in 1.3f..2.8f)
        rule.onNodeWithTag("inbox-open").performClick()
        val steps = List(22) {
            frame()
            mark()
        }
        rule.onNodeWithTag("inbox-open").assertIsSelected()
        // The press takes a frame, and the one that brings the turn still ends the step under way: neither is longer than the step before.
        assertTrue("it goes on from there, after $way: $steps", steps.first() in at..at + 2 * (at - way[way.lastIndex - 1]))
        assertTrue("straight to the page of the press: $steps", steps.zipWithNext().all { (a, b) -> b <= a + 0.01f && a - b < 0.2f })
        assertEquals("$steps", 1f, steps.last(), 0.01f)
    }

    @Test
    fun inTheLowSpecLookTheMarkChangesAtOnce() {
        show()
        verifyWay(wayTo(AppPage.Work), 0f, 2f)
        lowSpec = true
        for ((page, place) in listOf(AppPage.Chat to 0f, AppPage.More to 3f)) {
            val steps = wayTo(page)
            assertTrue("at once: $steps", steps.all { abs(it - place) < 0.01f })
        }
        // The switch back moves nothing.
        lowSpec = false
        repeat(4) {
            frame()
            assertEquals(3f, mark(), 0.01f)
        }
        verifyWay(wayTo(AppPage.Chat), 3f, 0f)
    }

    @Test
    fun whileAndroidsAnimationsAreOffTheMarkIsNeverOnTheWay() {
        show()
        animations = 0f
        for ((page, place) in listOf(AppPage.Work to 2f, AppPage.Chat to 0f, AppPage.More to 3f)) {
            val from = mark()
            val steps = wayTo(page)
            assertTrue("from $from to $place at once: $steps", steps.all { abs(it - from) < 0.01f || abs(it - place) < 0.01f })
            assertTrue("$steps", steps.drop(2).all { abs(it - place) < 0.01f })
        }
    }

    @Test
    fun aFrameOfTheWayComposesNothingAndAtRestNoFrameIsAskedFor() {
        show()
        fun composed(): Long = Recomposer.runningRecomposers.value.sumOf { it.changeCount }
        state = state.copy(page = AppPage.More)
        // The new page itself is composed first.
        repeat(4) { frame() }
        val (from, before) = mark() to composed()
        repeat(8) { frame() }
        assertTrue("the mark went on from $from to ${mark()}", mark() > from + 0.3f)
        assertEquals("what was composed on the way", before, composed())
        repeat(8) { frame() }
        assertEquals(3f, mark(), 0.01f)
        assertEquals("nothing waits for a frame", false, Recomposer.runningRecomposers.value.any { it.hasPendingWork })
    }

    private fun wordColor(tag: String): Color {
        val layouts = mutableListOf<TextLayoutResult>()
        checkNotNull(rule.onNodeWithTag(tag).fetchSemanticsNode().config[SemanticsActions.GetTextLayoutResult].action).invoke(layouts)
        return layouts.first().layoutInput.style.color
    }

    @Test
    fun theWordsTakeTheirColorFromTheMarkAsItComesAndTheCountStaysOverIt() {
        show()
        val (chosen, idle) = buttonLook(ButtonKind.Main, dark = false, lowSpec = false, pressed = false, enabled = true).ink to ZigColors.Light.muted
        assertEquals("at rest", listOf(chosen, idle), listOf(wordColor("page-chat"), wordColor("page-more")))
        fun count(): Int = place("inbox-badge").let { line(it.center.y).getPixel((it.left - with(rule.density) { 3.dp.toPx() }).toInt(), 0) }
        val red = count()
        state = state.copy(page = AppPage.Work)
        val (left, passed, reached) = List(22) {
            frame()
            assertEquals("the count of the inbox", red, count())
            listOf("page-chat", "inbox-open", "status-toggle").map(::wordColor)
        }.let { frames -> List(3) { item -> frames.map { it[item] } } }
        assertTrue("the page it leaves: $left", left[2] != idle && left[2] != chosen && left.last() == idle)
        assertTrue("the page it passes: $passed", passed.first() == idle && passed.any { it != idle } && passed.last() == idle)
        assertTrue("the page it reaches: $reached", reached.first() == idle && reached[6] != chosen && reached.last() == chosen)
        val item = place("status-toggle")
        val ink = (item.top.toInt() until item.bottom.toInt() step 3).any { y -> line(y.toFloat()).let { row -> (item.left.toInt() until item.right.toInt()).any { row.getPixel(it, 0) == chosen.toArgb() } } }
        assertTrue("the words stand over the mark", ink)
    }
}
