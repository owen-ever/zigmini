package dev.zigmini.app

import androidx.activity.ComponentActivity
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.width
import androidx.compose.runtime.mutableStateOf
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.test.assertContentDescriptionEquals
import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertIsNotSelected
import androidx.compose.ui.test.assertIsSelected
import androidx.compose.ui.test.assertTextEquals
import androidx.compose.ui.test.getUnclippedBoundsInRoot
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performSemanticsAction
import androidx.compose.ui.text.TextLayoutResult
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import dev.zigmini.app.ui.AppActions
import dev.zigmini.app.ui.UsagePanel
import dev.zigmini.app.ui.UsageView
import dev.zigmini.app.ui.ZigTheme
import dev.zigmini.core.Usage
import dev.zigmini.core.UsageAccount
import dev.zigmini.core.UsageFailure
import dev.zigmini.core.UsageProvider
import dev.zigmini.core.UsageSide
import dev.zigmini.core.UsageState
import dev.zigmini.core.UsageWindow
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import java.time.Instant

/** The usage panel in the width of the side column (work 52664c6d): its rows, its switch, the accounts of one provider and the words of each state. */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], qualifiers = "w390dp-h844dp-xxhdpi")
class UsageScreenTest {
    @get:Rule val rule = createAndroidComposeRule<ComponentActivity>()

    private val now = Instant.parse("2026-12-29T03:00:00Z").toEpochMilli()
    private fun at(hours: Double) = Instant.ofEpochMilli(now + Math.round(hours * 3_600_000)).toString()
    private fun week(used: Int, hoursLeft: Double, model: String? = null) = UsageWindow(if (model == null) "7d" else "7d $model", model, 604_800, used, at(hoursLeft))
    private fun session(used: Int, hoursLeft: Double?) = UsageWindow("5h", null, 18_000, used, hoursLeft?.let(::at))
    private fun account(provider: UsageProvider, number: Int, windows: List<UsageWindow>, state: UsageState = UsageState.Ok) =
        UsageAccount(provider, number, if (number == 1) "default" else "login-$number", number == 1, state, windows, at(-0.05))

    /** Claude: two accounts, of which the first alone has a limit of one model. ChatGPT: one account. */
    private val usage = Usage(
        listOf(
            account(UsageProvider.Claude, 1, listOf(week(58, 42.0), week(72, 42.0, "fable"))),
            account(UsageProvider.Claude, 2, listOf(week(36, 84.0))),
            account(UsageProvider.ChatGpt, 1, listOf(week(9, 120.0))),
        ),
        at(-0.05),
    )

    private val view = mutableStateOf(UsageView())
    private val side = mutableStateOf(UsageSide.Left)
    private val asked = mutableListOf<Boolean>()
    private val sides = mutableListOf<UsageSide>()
    private var accountsOpened = 0
    private val actions = AppActions(readUsage = { asked += it }, setUsageSide = { sides += it; side.value = it }, openAccounts = { accountsOpened++ })

    private fun show(shown: UsageView, width: Dp = 364.dp) {
        view.value = shown
        rule.setContent { ZigTheme { Box(Modifier.width(width)) { UsagePanel(view.value, side.value, online = true, actions = actions, compact = true, clock = { now }) } } }
    }

    @Test
    fun everyLimitHasARowWithAPlaceForEachAccountOfItsProvider() {
        show(UsageView(supported = true, usage = usage))
        rule.onNodeWithTag("usage-title").assertTextEquals("AI subscription usage")
        rule.onAllNodesWithTag("usage-limit").assertCountEquals(3)
        // The second Claude account has no limit of the model: its place in that row stays empty and is not read.
        rule.onAllNodesWithTag("usage-cell").assertCountEquals(4)
        rule.onNodeWithContentDescription("Account 1, 42% left, resets in 1 day 18 hours").assertIsDisplayed()
        rule.onNodeWithContentDescription("Account 2, 64% left, resets in 3 days 12 hours").assertIsDisplayed()
        rule.onNodeWithContentDescription("Account 1, 28% left, resets in 1 day 18 hours").assertIsDisplayed()
        rule.onNodeWithContentDescription("Account 1, 91% left, resets in 5 days 0 hours").assertIsDisplayed()
        val claude = rule.onAllNodesWithTag("usage-details-claude")
        claude.assertCountEquals(2)
        claude[0].assertContentDescriptionEquals("Claude · Weekly: 2 accounts · Details")
        claude[1].assertContentDescriptionEquals("Claude · Fable: 1 account · Details")
        rule.onNodeWithTag("usage-details-chatgpt").assertContentDescriptionEquals("ChatGPT · Weekly: 1 account · Details")
    }

    @Test
    fun theFiveHourLimitHasARowAboveTheWeekOnlyWhereAnAccountHasIt() {
        val accounts = listOf(
            account(UsageProvider.Claude, 1, listOf(week(95, 42.0))),
            account(UsageProvider.ChatGpt, 1, listOf(session(100, 1.5), week(16, 120.0))),
            account(UsageProvider.ChatGpt, 2, listOf(week(9, 120.0))),
        )
        show(UsageView(supported = true, usage = Usage(accounts, at(-0.05))))
        rule.onAllNodesWithTag("usage-limit").assertCountEquals(3)
        // The second ChatGPT account has no five-hour limit: its place in that row stays empty and is not read.
        rule.onAllNodesWithTag("usage-cell").assertCountEquals(4)
        rule.onNodeWithContentDescription("Account 1, 0% left, resets in 1 hour 30 minutes").assertIsDisplayed()
        val chatGpt = rule.onAllNodesWithTag("usage-details-chatgpt")
        chatGpt.assertCountEquals(2)
        chatGpt[0].assertContentDescriptionEquals("ChatGPT · 5-hour: 1 account · Details")
        chatGpt[1].assertContentDescriptionEquals("ChatGPT · Weekly: 2 accounts · Details")
        assertTrue("it stands above the week", chatGpt[0].getUnclippedBoundsInRoot().bottom <= chatGpt[1].getUnclippedBoundsInRoot().top)
        // Claude has no five-hour limit here, and nothing says a word of it, in the details neither.
        rule.onNodeWithTag("usage-details-claude").assertContentDescriptionEquals("Claude · Weekly: 1 account · Details").performClick()
        rule.onAllNodesWithTag("usage-window").assertCountEquals(1)
        rule.onNodeWithText("5-hour").assertDoesNotExist()
        rule.onNodeWithTag("usage-back").performClick()
        rule.onAllNodesWithTag("usage-details-chatgpt")[0].performClick()
        rule.onNodeWithText("5-hour").assertIsDisplayed()
    }

    @Test
    fun aFiveHourLimitThatHasNotStartedIsAtZeroWithoutATime() {
        side.value = UsageSide.Used
        show(UsageView(supported = true, usage = Usage(listOf(account(UsageProvider.Claude, 1, listOf(session(0, null), week(58, 42.0)))), at(-0.05))))
        rule.onAllNodesWithTag("usage-limit").assertCountEquals(2)
        rule.onNodeWithContentDescription("Account 1, 0% used").assertIsDisplayed()
        // Without a reset there is no even pace, so only the bar of the week can be pressed.
        rule.onAllNodesWithTag("usage-bar").assertCountEquals(1)
    }

    @Test
    fun onANarrowScreenTheNameOfALimitStaysWholeAndTheSideGivesWay() {
        val accounts = (1..5).map { account(UsageProvider.ChatGpt, it, listOf(session(12 * it, 2.0), week(9 * it, 120.0))) }
        show(UsageView(supported = true, usage = Usage(accounts, at(-0.05))), width = 310.dp)
        for (name in listOf("ChatGPT · 5-hour", "ChatGPT · Weekly")) {
            val laid = mutableListOf<TextLayoutResult>()
            rule.onNodeWithText(name).performSemanticsAction(SemanticsActions.GetTextLayoutResult) { it(laid) }
            assertFalse(name, laid.single().isLineEllipsized(0))
        }
    }

    @Test
    fun theSwitchTurnsEveryValueAndTheChosenSideIsNotChosenAgain() {
        show(UsageView(supported = true, usage = usage))
        rule.onNodeWithTag("usage-side-left").assertIsSelected()
        rule.onNodeWithTag("usage-side-used").assertIsNotSelected().performClick()
        rule.runOnIdle { assertEquals(listOf(UsageSide.Used), sides) }
        rule.onNodeWithTag("usage-side-used").assertIsSelected()
        rule.onNodeWithContentDescription("Account 1, 58% used, resets in 1 day 18 hours").assertIsDisplayed()
        rule.onNodeWithTag("usage-side-used").performClick()
        rule.runOnIdle { assertEquals(listOf(UsageSide.Used), sides) }
    }

    @Test
    fun theAccountsOfOneProviderShowInThePlaceOfTheRowsAndBackReturnsToThem() {
        show(UsageView(supported = true, usage = usage))
        rule.onAllNodesWithTag("usage-details-claude")[0].performClick()
        rule.onNodeWithTag("usage-details").assertIsDisplayed()
        rule.onAllNodesWithTag("usage-limit").assertCountEquals(0)
        rule.onAllNodesWithTag("usage-account").assertCountEquals(2)
        rule.onAllNodesWithTag("usage-window").assertCountEquals(3)
        rule.onNodeWithText("Claude accounts").assertIsDisplayed()
        rule.onNodeWithText("Fable · Weekly").assertIsDisplayed()
        rule.onNodeWithText("28% left").assertIsDisplayed()
        rule.onNodeWithText("Pinned").assertIsDisplayed()
        rule.onNodeWithTag("usage-back").assertContentDescriptionEquals("Back to the usage summary").performClick()
        rule.onNodeWithTag("usage-details").assertDoesNotExist()
        rule.onAllNodesWithTag("usage-limit").assertCountEquals(3)
    }

    @Test
    fun eachStateHasItsOwnWordsAndItsWayOut() {
        show(UsageView(loading = true))
        rule.onNodeWithTag("usage-panel").assertDoesNotExist()
        rule.runOnIdle { view.value = UsageView(supported = true, usage = Usage(emptyList(), null)) }
        rule.onNodeWithText("No Claude or ChatGPT account is signed in.").assertIsDisplayed()
        rule.onNodeWithTag("usage-accounts").performClick()
        rule.runOnIdle { assertEquals(1, accountsOpened) }
        rule.runOnIdle { view.value = UsageView(failure = UsageFailure.Failed) }
        rule.onNodeWithText("Could not read the usage.").assertIsDisplayed()
        rule.onNodeWithTag("usage-retry").performClick()
        rule.runOnIdle { assertEquals("Retry reads now", true, asked.last()) }
        rule.runOnIdle { view.value = UsageView(loading = true, failure = UsageFailure.Failed) }
        rule.onNodeWithText("Reading the usage…").assertIsDisplayed()
        rule.runOnIdle { view.value = UsageView(failure = UsageFailure.Held) }
        rule.onNodeWithText("The gateway is busy for a moment. The usage is read again soon.").assertIsDisplayed()
        rule.runOnIdle { view.value = UsageView(supported = true, usage = usage, failure = UsageFailure.Failed) }
        rule.onNodeWithText("Could not read the usage again.", substring = true).assertIsDisplayed()
        rule.onAllNodesWithTag("usage-limit").assertCountEquals(3)
    }

    @Test
    fun anAccountThatMustSignInAgainHasTheButtonForItAndAnUnreadOneSaysSo() {
        val accounts = listOf(account(UsageProvider.Claude, 1, emptyList(), UsageState.SignIn), account(UsageProvider.Claude, 2, emptyList(), UsageState.Failed))
        show(UsageView(supported = true, usage = Usage(accounts, at(-0.05))))
        rule.onNodeWithContentDescription("Account 1: Sign in to this account again to read its usage.").assertIsDisplayed()
        rule.onNodeWithContentDescription("Account 2: The usage of this account could not be read.").assertIsDisplayed()
        rule.onNodeWithTag("usage-signin").assertContentDescriptionEquals("Sign in to account 1").performClick()
        rule.runOnIdle { assertEquals(1, accountsOpened) }
    }

    @Test
    fun aPanelWithoutValuesOrWordsIsNotThereAndTheSeenPanelTellsTheModelOnce() {
        show(UsageView())
        rule.onNodeWithTag("usage-panel").assertDoesNotExist()
        rule.runOnIdle { assertEquals(listOf(false), asked) }
        rule.runOnIdle { view.value = UsageView(supported = false) }
        rule.onNodeWithTag("usage-panel").assertDoesNotExist()
        rule.runOnIdle { assertEquals("a new state is no new look", listOf(false), asked) }
    }
}
