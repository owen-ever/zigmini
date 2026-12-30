package dev.zigmini.app

import android.graphics.Bitmap
import android.graphics.Canvas
import android.view.View
import android.view.ViewGroup
import android.view.WindowInsets
import android.view.WindowInsetsAnimation
import androidx.activity.ComponentActivity
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.width
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshots.Snapshot
import androidx.compose.ui.ExperimentalComposeUiApi
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.compositeOver
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.input.InputMode
import androidx.compose.ui.input.InputModeManager
import androidx.compose.ui.input.key.Key
import androidx.compose.ui.platform.LocalInputModeManager
import androidx.compose.ui.test.ExperimentalTestApi
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertIsFocused
import androidx.compose.ui.test.click
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performKeyInput
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.test.pressKey
import androidx.compose.ui.test.requestFocus
import androidx.compose.ui.unit.dp
import dev.zigmini.app.ui.AppActions
import dev.zigmini.app.ui.ZigApp
import dev.zigmini.app.ui.ZigColors
import dev.zigmini.app.ui.ZigTheme
import dev.zigmini.core.ChatState
import dev.zigmini.core.GatewaySocket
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
 * The bar of a phone while the keyboard comes and goes (ui/Frame.kt). The test plays Android: it says where the keyboard goes, and then
 * how high it stands on each frame. The composer may never go back on its way. The bar is looked for in the picture of the screen, on the test's clock.
 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], qualifiers = "w390dp-h844dp-xxhdpi")
class PageBarKeyboardTest {
    @get:Rule val rule = createAndroidComposeRule<ComponentActivity>()

    private var state by mutableStateOf(
        UiState(screen = Screen.Chat, connection = GatewaySocket.State.OPEN, chat = ChatState(omo = "ready"), workStatus = WorkStatus(1, emptyList())),
    )
    private var lowSpec by mutableStateOf(false)
    private var width by mutableIntStateOf(390)
    private lateinit var inputs: InputModeManager

    private fun px(dp: Int): Int = with(rule.density) { dp.dp.roundToPx() }

    private val system get() = px(24)
    private val tall get() = px(300)

    private val root: View get() = (rule.activity.findViewById<ViewGroup>(android.R.id.content)).getChildAt(0)

    private fun insets(keyboard: Int, shows: Boolean = keyboard > 0): WindowInsets = WindowInsets.Builder()
        .setInsets(WindowInsets.Type.navigationBars(), android.graphics.Insets.of(0, 0, 0, system))
        .setInsets(WindowInsets.Type.ime(), android.graphics.Insets.of(0, 0, 0, keyboard))
        .setVisible(WindowInsets.Type.ime(), shows).build()

    private fun show(keyboard: Int = 0) {
        rule.setContent {
            inputs = LocalInputModeManager.current
            ZigTheme(lowSpec = lowSpec) { Box(Modifier.width(width.dp)) { ZigApp(state, AppActions(openPage = { state = state.copy(page = it) })) } }
        }
        rule.runOnIdle { root.dispatchApplyWindowInsets(insets(keyboard)) }
        rule.waitForIdle()
        rule.mainClock.autoAdvance = false
    }

    private fun frame() {
        Snapshot.sendApplyNotifications()
        rule.mainClock.advanceTimeByFrame()
    }

    /** The keyboard sets out for [to], as Android tells it, and [end] tells that it has arrived. */
    private inner class Way(private val to: Int) {
        private val animation = WindowInsetsAnimation(WindowInsets.Type.ime(), null, 285)

        init {
            rule.runOnUiThread {
                root.dispatchWindowInsetsAnimationPrepare(animation)
                root.dispatchApplyWindowInsets(insets(to))
                root.dispatchWindowInsetsAnimationStart(animation, WindowInsetsAnimation.Bounds(android.graphics.Insets.NONE, android.graphics.Insets.of(0, 0, 0, maxOf(to, tall))))
            }
            frame()
        }

        fun at(height: Int): Seen {
            rule.runOnUiThread { root.dispatchWindowInsetsAnimationProgress(insets(height), listOf(animation)) }
            frame()
            return seen(height)
        }

        fun end() {
            rule.runOnUiThread { root.dispatchWindowInsetsAnimationEnd(animation) }
            frame()
        }
    }

    /** How far over the lower edge of the screen the composer ends and the bar begins, in px; no bar where nothing of it shows over the keyboard. */
    private data class Seen(val composer: Int, val bar: Int?)

    private fun composerEnd(): Int = rule.onNodeWithTag("input", useUnmergedTree = true).fetchSemanticsNode().boundsInWindow.bottom.toInt()

    private fun seen(keyboard: Int): Seen {
        rule.waitForIdle()
        val view = rule.activity.window.decorView
        val column = Bitmap.createBitmap(1, view.height, Bitmap.Config.ARGB_8888)
        view.draw(Canvas(column).apply { translate(-px(195).toFloat(), 0f) })
        val composer = composerEnd()
        val inSight = composer until view.height - keyboard
        // Both lines let the ground they are drawn on through. Under the field come the lower line of the composer and then the upper line of the bar.
        fun shows(line: Color, y: Int): Boolean {
            val (drawn, seen) = line.compositeOver(ZigColors.Light.input).toArgb() to column.getPixel(0, y)
            return listOf(16, 8, 0).all { abs((drawn shr it and 255) - (seen shr it and 255)) <= 2 }
        }
        val end = inSight.last { shows(ZigColors.Light.neutral, it) }
        return Seen(view.height - composer, inSight.firstOrNull { it > end && shows(ZigColors.Light.line, it) }?.let { view.height - it })
    }

    /** Both where they stand without a keyboard: the bar is in sight there. */
    private fun atRest(): Seen = seen(0).also { checkNotNull(it.bar) { "no bar in sight at rest" } }

    /** The bar on each of the next [frames] frames, with the keyboard standing still at [keyboard]. */
    private fun frames(frames: Int, keyboard: Int = 0): List<Seen> = List(frames) {
        frame()
        seen(keyboard)
    }

    private fun heights(from: Int, to: Int): List<Int> = (1..12).map { from + (to - from) * it / 12 }

    @Test
    fun theComposerGoesOneWayAndTheBarGlidesDownWithTheKeyboardAndUpAfterIt() {
        show()
        val rest = atRest()
        val bar = checkNotNull(rest.bar)
        val up = Way(tall)
        val low = listOf(system / 2, system, system + px(4), system + px(8), system + px(12)).map { up.at(it) }
        assertTrue("the composer waits for the keyboard: $low", low.all { it.composer == rest.composer })
        assertTrue("the bar goes down: $low", (listOf(rest) + low).zipWithNext().all { (a, b) -> (b.bar ?: 0) <= checkNotNull(a.bar) } && (low.last().bar ?: 0) < bar - px(8))
        val rising = heights(system + px(80), tall).map { up.at(it).composer }
        up.end()
        val down = Way(0)
        val falling = heights(tall, 0).map { down.at(it).composer }
        down.end()
        assertTrue("up: $rising", (listOf(rest.composer) + rising).zipWithNext().all { (a, b) -> b >= a })
        assertTrue("down: $falling", falling.zipWithNext().all { (a, b) -> b <= a })
        val coming = frames(18)
        assertTrue("the composer has arrived: $coming", coming.all { it.composer == rest.composer })
        assertTrue("the bar comes up: $coming", coming.zipWithNext().all { (a, b) -> (b.bar ?: 0) >= (a.bar ?: 0) } && (coming[3].bar ?: 0) < bar)
        assertEquals("both stand where they stood", rest, coming.last())
    }

    @Test
    fun aKeyboardThatTurnsBackTurnsTheBarWhereItIs() {
        show()
        val rest = atRest()
        val low = system + px(4)
        val falling = Way(tall).let { up -> List(4) { checkNotNull(up.at(low).bar) } }
        val half = falling.last()
        assertTrue("on its way down: $half of ${rest.bar}", half < checkNotNull(rest.bar))
        // The frame that brings the turn still ends the step under way, which is no longer than the one before it.
        fun step(way: List<Int>) = abs(way[way.lastIndex] - way[way.lastIndex - 1]) + 2
        val back = Way(0)
        val rising = listOf(checkNotNull(seen(low).bar)) + List(4) { checkNotNull(back.at(low).bar) }
        assertTrue("it turns where it is, at $half after $falling: $rising", rising.first() in half - step(falling)..half)
        assertTrue("up again from there: $rising", rising[1] < half + px(16) && rising.zipWithNext().all { (a, b) -> b >= a } && rising.last() > rising.first())
        val again = Way(tall)
        assertTrue("and down again after $rising", checkNotNull(again.at(low).bar) in rising.last() - px(24)..rising.last() + step(rising))
        Way(0).at(0)
        assertEquals(rest, frames(18).last())
    }

    @Test
    fun aKeyboardLowerThanTheBarHasItGoneWhenItIsOpen() {
        show()
        val rest = atRest()
        val strip = system + px(40)
        val up = Way(strip)
        val falling = heights(system, strip).map { up.at(it) }
        up.end()
        assertTrue("the composer goes one way: $falling", (listOf(rest) + falling).zipWithNext().all { (a, b) -> b.composer <= a.composer })
        assertEquals("the bar is gone", null, falling.last().bar)
        val over = falling.last().composer - strip
        Way(tall).at(tall)
        assertEquals("it stands on the strip as on any keyboard", over, seen(tall).composer - tall)
        Way(0).at(0)
        assertEquals(rest, frames(18).last())
    }

    @Test
    fun aKeyboardThatFloatsLeavesTheBarInItsPlace() {
        show()
        val rest = atRest()
        rule.runOnUiThread { root.dispatchApplyWindowInsets(insets(0, shows = true)) }
        assertEquals(List(4) { rest }, frames(4))
        rule.onNodeWithTag("page-bar").assertIsDisplayed()
    }

    @Test
    fun inTheLowSpecLookTheBarIsThereOrGoneAtOnceAndTheComposerStillGoesOneWay() {
        lowSpec = true
        show()
        val rest = atRest()
        val up = Way(tall)
        val rising = (listOf(system, system + px(10)) + heights(system + px(20), tall)).map { up.at(it) }
        up.end()
        assertTrue("no bar from the first frame: $rising", rising.all { it.bar == null })
        assertTrue("up: $rising", (listOf(rest) + rising).zipWithNext().all { (a, b) -> b.composer >= a.composer })
        val down = Way(0)
        down.at(system + px(5))
        assertEquals("in its place as soon as the keyboard has left it", rest, down.at(system + px(5)))
        down.at(0)
        assertEquals(rest, seen(0))
    }

    @Test
    fun noPressReachesTheBarOnItsWayDownAndOneDoesOnItsWayUp() {
        show()
        val low = system + px(10)
        val word = rule.onNodeWithTag("page-more").fetchSemanticsNode().boundsInWindow.center
        val up = Way(tall)
        up.at(low)
        rule.onNodeWithTag("page-bar").assertDoesNotExist()
        rule.onRoot().performTouchInput { click(Offset(word.x, word.y)) }
        frame()
        assertEquals("a press on the way down", AppPage.Chat, state.page)
        up.at(tall)
        up.end()
        rule.onNodeWithTag("page-bar").assertDoesNotExist()
        val down = Way(0)
        repeat(10) { down.at(low) }
        rule.onNodeWithTag("page-bar").assertIsDisplayed()
        rule.onNodeWithTag("page-more").performClick()
        frame()
        assertEquals("a press on the way up", AppPage.More, state.page)
    }

    /** Whoever uses keys may stand on an item of the bar when the keyboard comes. What cannot be seen must not be pressed. */
    @OptIn(ExperimentalComposeUiApi::class, ExperimentalTestApi::class)
    @Test
    fun noKeyReachesTheBarThatIsGone() {
        show()
        rule.runOnIdle { assertTrue(inputs.requestInputMode(InputMode.Keyboard)) }
        rule.onNodeWithTag("page-more").requestFocus()
        frame()
        rule.onNodeWithTag("page-more").assertIsFocused()
        val up = Way(tall)
        up.at(tall)
        up.end()
        rule.onRoot().performKeyInput { pressKey(Key.Enter) }
        frame()
        assertEquals("a key on the bar that is gone", AppPage.Chat, state.page)
    }

    @Test
    fun aStartWithTheKeyboardOpenAndAFoldMoveNothingAndAKeyboardGoneAtOnceMovesOnlyTheBar() {
        show(keyboard = tall)
        val open = seen(tall)
        repeat(4) {
            frame()
            assertEquals("open from the start", open, seen(tall))
        }
        width = 344
        repeat(4) {
            frame()
            assertEquals("another width", open.composer, seen(tall).composer)
        }
        rule.runOnUiThread { root.dispatchApplyWindowInsets(insets(0)) }
        val coming = frames(20)
        val shut = atRest()
        assertTrue("the composer is in its place at once: $coming", coming.all { it.composer == shut.composer })
        assertTrue("the bar comes up: $coming", coming.zipWithNext().all { (a, b) -> (b.bar ?: 0) >= (a.bar ?: 0) } && (coming[3].bar ?: 0) < checkNotNull(shut.bar))
        assertEquals("and stays there", List(4) { shut }, frames(4))
    }
}
