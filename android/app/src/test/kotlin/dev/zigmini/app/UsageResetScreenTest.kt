package dev.zigmini.app

import androidx.activity.ComponentActivity
import androidx.compose.runtime.mutableStateOf
import androidx.compose.ui.test.assertContentDescriptionEquals
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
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
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import java.time.Instant

private const val RESET_SAID = "Account 1: This limit has reset. Its new value has not been read yet."

/** The unfolded usage panel when a limit resets while somebody looks at it (bug 1065). The clock is the one of the test, which also times the looks. */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], qualifiers = "w390dp-h844dp-xxhdpi")
class UsageResetScreenTest {
    @get:Rule val rule = createAndroidComposeRule<ComponentActivity>()

    private val start = Instant.parse("2026-12-29T03:00:00Z").toEpochMilli()
    private var begun = 0L
    private fun clock(): Long = start + rule.mainClock.currentTime - begun
    private fun at(seconds: Long) = Instant.ofEpochMilli(start + seconds * 1_000).toString()
    private fun session(used: Int, resetsIn: Long) = UsageWindow("5h", null, 18_000, used, at(resetsIn))
    private fun week(used: Int, resetsIn: Long) = UsageWindow("7d", null, 604_800, used, at(resetsIn))

    /** One account with these limits, which the gateway read three minutes before the test begins. */
    private fun usage(vararg windows: UsageWindow, readAt: Long = -180) =
        UsageView(supported = true, usage = Usage(listOf(UsageAccount(UsageProvider.Claude, 1, "default", false, UsageState.Ok, windows.toList(), at(readAt))), at(readAt)))

    private val view = mutableStateOf(UsageView())

    /** When the panel let the model look whether a read is due, in seconds from the start. */
    private val looks = mutableListOf<Long>()
    private val actions = AppActions(readUsage = { looks += (clock() - start) / 1_000 })

    private fun show(shown: UsageView) {
        begun = rule.mainClock.currentTime
        view.value = shown
        rule.setContent { ZigTheme { UsagePanel(view.value, UsageSide.Left, online = true, actions = actions, compact = true, clock = ::clock) } }
        rule.waitForIdle()
    }

    /** Lets the time pass until [seconds] after the start. */
    private fun until(seconds: Long) {
        rule.mainClock.advanceTimeBy(start + seconds * 1_000 - clock())
        rule.waitForIdle()
    }

    @Test
    fun atTheResetTheOldValueGoesAndAReadIsLookedForOnceAfterIt() {
        show(usage(session(100, 40), week(58, 151_200)))
        val cells = rule.onAllNodesWithTag("usage-cell")
        cells[0].assertContentDescriptionEquals("Account 1, 0% left, resets in 0 minutes")
        until(38)
        cells[0].assertContentDescriptionEquals("Account 1, 0% left, resets in 0 minutes")
        // No answer comes: the clock alone takes the old value away, as it does with the mark of the folded column.
        until(41)
        cells[0].assertContentDescriptionEquals(RESET_SAID)
        cells[1].assertContentDescriptionEquals("Account 1, 42% left, resets in 1 day 17 hours")
        until(47)
        assertEquals("at the start, as always after 30 seconds, at the reset and for the read after it", listOf(0L, 30L, 40L, 45L), looks)
        until(74)
        assertEquals("and then no faster than before", listOf(0L, 30L, 40L, 45L), looks)

        view.value = usage(session(0, 18_040), week(58, 151_200), readAt = 46)
        rule.waitForIdle()
        cells[0].assertContentDescriptionEquals("Account 1, 100% left, resets in 4 hours 59 minutes")
    }

    @Test
    fun theDetailsSayThatALimitHasResetInThePlaceOfItsOldValue() {
        show(usage(session(100, -2), week(58, 151_200)))
        rule.onAllNodesWithTag("usage-details-claude")[0].performClick()
        rule.onNodeWithTag("usage-details").assertIsDisplayed()
        rule.onNodeWithText("0% left").assertDoesNotExist()
        rule.onNodeWithText("Reset").assertIsDisplayed()
        rule.onNodeWithText("This limit has reset. Its new value has not been read yet.").assertIsDisplayed()
        rule.onNodeWithText("42% left").assertIsDisplayed()
    }

    @Test
    fun theWeekIsTreatedTheSame() {
        show(usage(week(100, 10)))
        rule.onNodeWithTag("usage-cell").assertContentDescriptionEquals("Account 1, 0% left, resets in 0 minutes")
        until(11)
        rule.onNodeWithTag("usage-cell").assertContentDescriptionEquals(RESET_SAID)
    }
}
