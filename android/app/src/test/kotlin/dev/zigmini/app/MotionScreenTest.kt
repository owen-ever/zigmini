package dev.zigmini.app

import androidx.activity.ComponentActivity
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshots.Snapshot
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.test.click
import androidx.compose.ui.test.getUnclippedBoundsInRoot
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.unit.dp
import dev.zigmini.app.ui.Floating
import dev.zigmini.app.ui.Swapping
import dev.zigmini.app.ui.Unfolding
import dev.zigmini.app.ui.ZigTheme
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/** The three ways in which things open and close on a page (work 52664c6d, ui/Motion.kt), with the test's clock going frame by frame. */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], qualifiers = "w390dp-h844dp-xxhdpi")
class MotionScreenTest {
    @get:Rule val rule = createAndroidComposeRule<ComponentActivity>()

    private var open by mutableStateOf(false)
    private var lowSpec by mutableStateOf(false)
    private var pressed = 0

    private fun frame() {
        Snapshot.sendApplyNotifications()
        rule.mainClock.advanceTimeByFrame()
    }

    private fun there(tag: String) = rule.onAllNodesWithTag(tag).fetchSemanticsNodes().isNotEmpty()
    private fun top(tag: String) = rule.onNodeWithTag(tag).getUnclippedBoundsInRoot().top.value

    /** Turns it, and gives [seen] on every frame of the way and some after it. */
    private fun turn(to: Boolean, seen: () -> Float): List<Float> {
        rule.mainClock.autoAdvance = false
        open = to
        return List(22) {
            frame()
            seen()
        }
    }

    private fun verifyWay(steps: List<Float>, from: Float, to: Float, millis: Int) {
        assertTrue("from $from to $to, never back: $steps", (listOf(from) + steps).zipWithNext().all { (a, b) -> if (to > from) b >= a else b <= a })
        assertTrue("half way through it is between the two: $steps", steps[millis / 32 + 1].let { it > minOf(from, to) && it < maxOf(from, to) })
        assertTrue("not there too early: $steps", steps[millis / 16 - 2] != to)
        assertEquals("there after ${millis}ms: $steps", to, steps[millis / 16 + 3], 0.5f)
    }

    /** A block of 100dp that unfolds between two others. */
    private fun fold() = rule.setContent {
        ZigTheme(lowSpec = lowSpec) {
            Column {
                Box(Modifier.fillMaxWidth().height(50.dp))
                Unfolding(open) { Box(Modifier.fillMaxWidth().height(100.dp).testTag("inside").clickable { pressed++ }) }
                Box(Modifier.fillMaxWidth().height(50.dp).testTag("under"))
            }
        }
    }

    @Test
    fun whatUnfoldsMovesWhatStandsUnderItAndTakesNoPressOnItsWayOut() {
        fold()
        verifyWay(turn(true) { top("under") }, 50f, 150f, 240)
        rule.onRoot().performTouchInput { click(Offset(100f, 100.dp.toPx())) }
        assertEquals(1, pressed)
        rule.mainClock.autoAdvance = false
        open = false
        repeat(4) { frame() }
        assertTrue("on its way: ${top("under")}", top("under") in 60f..149f)
        assertEquals("TalkBack does not find it any more", false, there("inside"))
        rule.onRoot().performTouchInput { click(Offset(100f, 55.dp.toPx())) }
        assertEquals("a press on what closes does nothing", 1, pressed)
        // Turned back on the way: it goes on from there.
        val at = top("under")
        val back = turn(true) { top("under") }
        assertEquals(at, back.first(), 14f)
        assertEquals(150f, back.last(), 0.5f)
        verifyWay(turn(false) { top("under") }, 150f, 50f, 180)
    }

    @Test
    fun inTheLowSpecLookItUnfoldsAtOnce() {
        lowSpec = true
        fold()
        assertEquals(setOf(150f), turn(true) { top("under") }.drop(1).toSet())
        assertEquals(setOf(50f), turn(false) { top("under") }.drop(1).toSet())
    }

    @Test
    fun whatFloatsComesUpToItsPlaceAndLeavesTheScreenWhenItIsShut() {
        rule.setContent { ZigTheme { Column { Box(Modifier.height(200.dp)); Floating(open) { Box(Modifier.fillMaxWidth().height(100.dp).testTag("menu")) } } } }
        assertEquals(false, there("menu"))
        rule.mainClock.autoAdvance = false
        open = true
        while (!there("menu")) frame()
        val up = List(20) { top("menu").also { frame() } }
        assertTrue("it rises to its place: $up", up.first() > 208f && up.zipWithNext().all { (a, b) -> b <= a } && up.last() == 200f)
        open = false
        repeat(16) { frame() }
        rule.mainClock.autoAdvance = true
        rule.waitForIdle()
        assertEquals(false, there("menu"))
    }

    @Test
    fun oneThingTakesThePlaceOfAnotherWithoutAJumpInHeight() {
        rule.setContent {
            ZigTheme {
                Column {
                    Swapping(open, opens = open) { shown -> Box(Modifier.fillMaxWidth().height(if (shown) 200.dp else 40.dp).testTag(if (shown) "sheet" else "button")) }
                    Box(Modifier.fillMaxWidth().height(50.dp).testTag("under"))
                }
            }
        }
        assertEquals("it stands there at once when it first shows", 40f, top("under"), 0.5f)
        verifyWay(turn(true) { top("under") }, 40f, 200f, 240)
        assertEquals(listOf(true, false), listOf(there("sheet"), there("button")))
        verifyWay(turn(false) { top("under") }, 200f, 40f, 180)
        assertEquals(listOf(false, true), listOf(there("sheet"), there("button")))
    }
}
