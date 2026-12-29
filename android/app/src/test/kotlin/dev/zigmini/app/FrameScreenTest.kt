package dev.zigmini.app

import androidx.activity.ComponentActivity
import androidx.compose.runtime.mutableStateOf
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.assert
import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertIsNotSelected
import androidx.compose.ui.test.assertIsSelected
import androidx.compose.ui.test.assertTextContains
import androidx.compose.ui.test.assertTextEquals
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.test.performTextInput
import dev.zigmini.app.ui.AppActions
import dev.zigmini.app.ui.ZigApp
import dev.zigmini.app.ui.ZigTheme
import dev.zigmini.core.ChatState
import dev.zigmini.core.DecisionCounters
import dev.zigmini.core.GatewaySocket
import dev.zigmini.core.InboxState
import dev.zigmini.core.WorkStatus
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/**
 * The frame of the four pages on screen (work 52664c6d, ui/Frame.kt): the bar of a phone, the rail of a wide screen and the
 * side column of the unfolded one. Its rules are tested without a device in [PagesGuardTest].
 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], qualifiers = "w390dp-h844dp-xxhdpi")
class FrameScreenTest {
    @get:Rule val rule = createAndroidComposeRule<ComponentActivity>()

    private val state = mutableStateOf(
        UiState(
            screen = Screen.Chat, connection = GatewaySocket.State.OPEN, chat = ChatState(omo = "ready"), workStatus = WorkStatus(1, emptyList()),
            inbox = InboxState(counters = DecisionCounters(pending = 3)),
        ),
    )

    /** The item of each page, by the tag it keeps from the button it replaced. */
    private val items = mapOf(AppPage.Chat to "page-chat", AppPage.Inbox to "inbox-open", AppPage.Work to "status-toggle", AppPage.More to "page-more")

    private fun show(keyboardOpen: Boolean = false) = rule.setContent {
        ZigTheme { ZigApp(state.value, AppActions(openPage = { state.value = state.value.copy(page = it) }), keyboardOpen) }
    }

    private fun open(page: AppPage) = rule.runOnIdle { state.value = state.value.copy(page = page) }

    /** The four items stand in [holder]; a press on one shows its page and selects that item alone; the inbox says and shows its count. */
    private fun verifyItems(holder: String) {
        rule.onNodeWithTag(holder).assertIsDisplayed()
        for ((page, tag) in items) {
            rule.onNodeWithTag(tag).performClick()
            rule.runOnIdle { assertEquals(page, state.value.page) }
            for ((other, otherTag) in items) {
                if (other == page) rule.onNodeWithTag(otherTag).assertIsSelected() else rule.onNodeWithTag(otherTag).assertIsNotSelected()
            }
        }
        rule.onNodeWithTag("inbox-open").assert(SemanticsMatcher.expectValue(SemanticsProperties.ContentDescription, listOf("Inbox, 3 need a check")))
        rule.onNodeWithTag("inbox-badge", useUnmergedTree = true).assertTextEquals("3")
    }

    @Test
    fun theBarOfAPhoneShowsTheFourPagesWithTheChosenOneSelectedAndTheCountOfTheInbox() {
        show()
        rule.onNodeWithTag("page-rail").assertDoesNotExist()
        verifyItems("page-bar")
    }

    @Test
    @Config(qualifiers = "w720dp-h900dp-xxhdpi")
    fun theRailOfAWideScreenShowsTheSameFourPagesAndNoSideColumnYet() {
        show()
        rule.onNodeWithTag("page-bar").assertDoesNotExist()
        rule.onNodeWithTag("side-column").assertDoesNotExist()
        verifyItems("page-rail")
    }

    @Test
    @Config(qualifiers = "w390dp-h460dp-xxhdpi")
    fun anOpenKeyboardHidesTheBarAndTheComposerKeepsItsRoom() {
        show(keyboardOpen = true)
        rule.onNodeWithTag("page-bar").assertDoesNotExist()
        rule.onNodeWithTag("input").assertIsDisplayed()
    }

    @Test
    @Config(qualifiers = "w800dp-h600dp-xxhdpi")
    fun theSideColumnStandsBesideTheChatAndTheInboxOnlyAndTheDrawingExistsOnce() {
        show()
        for ((page, side, drawings) in listOf(Triple(AppPage.Chat, 1, 1), Triple(AppPage.Inbox, 1, 1), Triple(AppPage.Work, 0, 1), Triple(AppPage.More, 0, 0))) {
            open(page)
            rule.onAllNodesWithTag("side-column").assertCountEquals(side)
            rule.onAllNodesWithTag("work-status").assertCountEquals(drawings)
            rule.onAllNodesWithTag("work-status-diagram").assertCountEquals(drawings)
        }
    }

    @Test
    fun onAPhoneTheDrawingStandsOnTheWorkPageAlone() {
        show()
        for ((page, drawings) in listOf(AppPage.Chat to 0, AppPage.Inbox to 0, AppPage.Work to 1, AppPage.More to 0)) {
            open(page)
            rule.onAllNodesWithTag("side-column").assertCountEquals(0)
            rule.onAllNodesWithTag("work-status-diagram").assertCountEquals(drawings)
        }
    }

    @Test
    @Config(qualifiers = "w390dp-h460dp-xxhdpi")
    fun aPageKeepsItsDraftAndItsScrollPositionWhileAnotherOneShows() {
        show(keyboardOpen = true)
        rule.onNodeWithTag("input").performTextInput("a draft that stays")
        open(AppPage.Work)
        // The legend stands under the drawing, below what this short screen shows at first.
        rule.onNodeWithTag("work-status-legend").performScrollTo().assertIsDisplayed()
        open(AppPage.Chat)
        rule.onNodeWithTag("input").assertTextContains("a draft that stays")
        open(AppPage.Work)
        rule.onNodeWithTag("work-status-legend").assertIsDisplayed()
    }
}
