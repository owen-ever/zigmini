package dev.zigmini.app

import android.os.SystemClock
import android.view.MotionEvent
import android.view.View
import android.view.WindowManager
import android.view.inspector.WindowInspector
import androidx.activity.ComponentActivity
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.width
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.snapshots.Snapshot
import androidx.compose.ui.Modifier
import androidx.compose.ui.test.assertContentDescriptionEquals
import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.assertHasNoClickAction
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertTextEquals
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performClick
import androidx.compose.ui.unit.dp
import dev.zigmini.app.ui.AppActions
import dev.zigmini.app.ui.UsagePanel
import dev.zigmini.app.ui.UsageView
import dev.zigmini.app.ui.ZigTheme
import dev.zigmini.core.Usage
import dev.zigmini.core.UsageAccount
import dev.zigmini.core.UsageProvider
import dev.zigmini.core.UsageSide
import dev.zigmini.core.UsageState
import dev.zigmini.core.UsageWindow
import dev.zigmini.core.usagePaceText
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import java.time.Instant

/** A press on a usage bar tells which use its mark suggests, in a bubble that the next press closes (improvement 904). */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], qualifiers = "w390dp-h844dp-xxhdpi")
class UsagePaceScreenTest {
    @get:Rule val rule = createAndroidComposeRule<ComponentActivity>()

    private val now = Instant.parse("2026-12-29T03:00:00Z").toEpochMilli()
    private val side = mutableStateOf(UsageSide.Used)
    private val lowSpec = mutableStateOf(false)

    /** A week of which [passed] percent are over; null is a week that does not say when it starts over. */
    private fun week(passed: Int?) =
        UsageWindow("7d", null, 604_800, 40, passed?.let { Instant.ofEpochMilli(now + 604_800_000L / 100 * (100 - it)).toString() })

    private fun account(number: Int, vararg windows: UsageWindow) = UsageAccount(UsageProvider.ChatGpt, number, "login-$number", false, UsageState.Ok, windows.toList(), null)

    private fun show(vararg accounts: UsageAccount) = rule.setContent {
        val actions = AppActions(setUsageSide = { side.value = it })
        ZigTheme(lowSpec = lowSpec.value) {
            Box(Modifier.width(364.dp)) {
                UsagePanel(UsageView(supported = true, usage = Usage(accounts.toList(), null)), side.value, online = true, actions = actions, compact = true, clock = { now })
            }
        }
    }

    private val passed = listOf(10, 30, 50, 70, 90)
    private val five = passed.mapIndexed { index, percent -> account(index + 1, week(percent)) }.toTypedArray()

    private fun bars() = rule.onAllNodesWithTag("usage-bar")
    private fun bubble() = rule.onNodeWithTag("usage-pace-bubble")

    /** The window of the open bubble, which lies over the one of the activity. */
    private fun bubbleWindow(): View = WindowInspector.getGlobalWindowViews().single { it !== rule.activity.window.decorView && it.width > 0 }

    /** A finger beside the open bubble, on a bar, on another part or at the start of a swipe: Android gives it to the bubble's window, outside of its edges. */
    private fun pressBesideTheBubble() {
        rule.runOnIdle {
            val at = SystemClock.uptimeMillis()
            val down = MotionEvent.obtain(at, at, MotionEvent.ACTION_DOWN, -40f, -40f, 0)
            bubbleWindow().dispatchTouchEvent(down)
            down.recycle()
        }
        rule.waitForIdle()
    }

    @Test
    fun aPressOnABarTellsWhatItsOwnMarkSuggestsAmongFiveAccountsAndOnBothSides() {
        show(*five)
        for (chosen in UsageSide.entries) {
            rule.runOnIdle { side.value = chosen }
            bars().assertCountEquals(5)
            for ((index, used) in passed.withIndex()) {
                val words = usagePaceText((if (chosen == UsageSide.Used) used else 100 - used).toDouble(), chosen)
                bubble().assertDoesNotExist()
                bars()[index].assertContentDescriptionEquals(words).performClick()
                bubble().assertIsDisplayed().assertTextEquals(words)
                pressBesideTheBubble()
            }
        }
        bubble().assertDoesNotExist()
    }

    @Test
    fun aPressOnTheBubbleOrBesideItClosesItAndTheNextPressOnTheBarOpensItAgain() {
        show(*five)
        for (close in listOf({ bubble().performClick() }, { pressBesideTheBubble() })) {
            bars()[2].performClick()
            bubble().assertIsDisplayed()
            close()
            bubble().assertDoesNotExist()
        }
        bars()[2].performClick()
        bubble().assertIsDisplayed()
    }

    @Test
    fun theBubbleGlidesShutAndTakesNoPressOnItsWayAndTheLowSpecLookClosesItAtOnce() {
        show(*five)
        fun windows() = WindowInspector.getGlobalWindowViews().count { it !== rule.activity.window.decorView }
        fun frames(count: Int) = repeat(count) {
            Snapshot.sendApplyNotifications()
            rule.mainClock.advanceTimeByFrame()
        }
        for ((plain, left) in listOf(false to 1, true to 0)) {
            rule.runOnIdle { lowSpec.value = plain }
            bars()[2].performClick()
            bubble().assertIsDisplayed()
            rule.mainClock.autoAdvance = false
            bubble().performClick()
            frames(4)
            bubble().assertDoesNotExist()
            assertEquals("its window on the way, low-spec $plain", left, windows())
            frames(16)
            rule.mainClock.autoAdvance = true
            rule.waitForIdle()
            assertEquals("its window afterwards, low-spec $plain", 0, windows())
        }
    }

    @Test
    fun aLimitWithoutAKnownResetAndAnAccountWithoutAValueTakeNoPressAlsoInTheDetails() {
        show(account(1, week(null)), account(2, week(70)), account(3))
        bars().assertCountEquals(1)
        rule.onAllNodesWithTag("usage-cell").assertCountEquals(3)
        for (index in 0..2) rule.onAllNodesWithTag("usage-cell")[index].assertHasNoClickAction()
        rule.onNodeWithTag("usage-details-chatgpt").performClick()
        rule.onAllNodesWithTag("usage-window").assertCountEquals(2)
        bars().assertCountEquals(1)
        bars()[0].performClick()
        bubble().assertIsDisplayed().assertTextEquals(usagePaceText(70.0, UsageSide.Used))
    }

    @Test
    fun theBubbleStandsUnderItsBarInsideTheScreenAndReachesTheMark() {
        show(*five)
        val dp = rule.activity.resources.displayMetrics.density
        val screen = rule.activity.window.decorView.width
        for ((index, used) in passed.withIndex()) {
            val bar = bars()[index].fetchSemanticsNode().boundsInWindow
            val mark = bar.left + bar.width * used / 100f
            bars()[index].performClick()
            bubble().assertIsDisplayed()
            val window = bubbleWindow()
            val at = window.layoutParams as WindowManager.LayoutParams
            val what = "account ${index + 1}: the bubble from ${at.x} to ${at.x + window.width} of $screen, its bar ends at ${bar.bottom}, its mark is at $mark"
            assertTrue(what, at.x >= 7.5f * dp && at.x + window.width <= screen - 7.5f * dp)
            assertTrue(what, mark >= at.x + 12 * dp && mark <= at.x + window.width - 12 * dp)
            assertTrue(what, at.y >= bar.bottom)
            pressBesideTheBubble()
        }
    }
}
