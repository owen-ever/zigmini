package dev.zigmini.app

import androidx.activity.ComponentActivity
import androidx.compose.runtime.mutableStateOf
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.assert
import androidx.compose.ui.test.assertContentDescriptionEquals
import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.assertHeightIsAtLeast
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertIsNotSelected
import androidx.compose.ui.test.assertIsSelected
import androidx.compose.ui.test.assertTextContains
import androidx.compose.ui.test.assertTextEquals
import androidx.compose.ui.test.getBoundsInRoot
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.test.performTextInput
import androidx.compose.ui.unit.dp
import dev.zigmini.app.ui.AppActions
import dev.zigmini.app.ui.UsageView
import dev.zigmini.app.ui.ZigApp
import dev.zigmini.app.ui.ZigTheme
import dev.zigmini.core.ChatState
import dev.zigmini.core.DecisionCounters
import dev.zigmini.core.GatewaySocket
import dev.zigmini.core.InboxState
import dev.zigmini.core.ModelChoice
import dev.zigmini.core.ModelInfo
import dev.zigmini.core.Usage
import dev.zigmini.core.UsageAccount
import dev.zigmini.core.UsageProvider
import dev.zigmini.core.UsageState
import dev.zigmini.core.UsageWindow
import dev.zigmini.core.WorkItemKind
import dev.zigmini.core.WorkItemState
import dev.zigmini.core.WorkStatus
import dev.zigmini.core.WorkStatusItem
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
        val actions = AppActions(openPage = { state.value = state.value.copy(page = it) }, setSideFolded = { state.value = state.value.copy(sideFolded = it) })
        ZigTheme { ZigApp(state.value, actions, keyboardOpen) }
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

    /** The strip stands in the place of the column, draws no work status and leaves the chat the room of the column. */
    private fun verifyFolded(columnChat: Float) {
        rule.onNodeWithTag("side-column").assertDoesNotExist()
        rule.onNodeWithTag("side-strip").assertIsDisplayed()
        rule.onAllNodesWithTag("work-status-diagram").assertCountEquals(0)
        assertEquals("the chat is wider by what the strip saves", columnChat + 292f, inputWidth(), 1f)
    }

    private fun inputWidth(): Float = rule.onNodeWithTag("input").getBoundsInRoot().let { (it.right - it.left).value }

    @Test
    @Config(qualifiers = "w800dp-h600dp-xxhdpi")
    fun theSideColumnFoldsToAStripAndEachOfItsNumbersOpensItAtItsPart() {
        val account = UsageAccount(UsageProvider.Claude, 2, "login-2", true, UsageState.Ok, listOf(UsageWindow("7d", null, 604_800, 58, null)), null)
        val work = WorkStatusItem(WorkItemKind.Work, "w1", "main", "Work", WorkItemState.Running, "2026-12-29T00:00:00.000Z")
        state.value = state.value.copy(
            usage = UsageView(supported = true, usage = Usage(listOf(account), "2026-12-29T00:00:00.000Z")), workStatus = WorkStatus(1, listOf(work), listOf(work, null, null, null, null, null)),
            models = ModelInfo(current = ModelChoice("anthropic-subscription", "opus", "Opus")),
        )
        show()
        val wide = inputWidth()
        rule.onNodeWithTag("side-fold").assertIsDisplayed().assertHeightIsAtLeast(44.dp).assertContentDescriptionEquals("Fold the side column")
            .assert(SemanticsMatcher.keyIsDefined(SemanticsActions.Collapse)).performClick()
        verifyFolded(wide)
        rule.onNodeWithTag("side-usage").assertContentDescriptionEquals("Usage: 42% left. The weekly limit of Claude account 2 (the pinned account), which the default agent's model uses")
        rule.onNodeWithTag("side-works").assertContentDescriptionEquals("Works: 1").performClick()
        rule.onNodeWithTag("side-strip").assertDoesNotExist()
        rule.onNodeWithTag("work-status-diagram").assertIsDisplayed()
        rule.onNodeWithTag("work-status-caption").assertIsDisplayed()

        rule.onNodeWithTag("side-fold").performScrollTo().performClick()
        rule.onNodeWithTag("side-usage").performClick()
        rule.onNodeWithTag("usage-title").assertIsDisplayed()

        // The fold stays over the pages, and the button of the strip opens the column too.
        rule.onNodeWithTag("side-fold").performClick()
        open(AppPage.More)
        rule.onNodeWithTag("side-strip").assertDoesNotExist()
        open(AppPage.Inbox)
        rule.onNodeWithTag("side-strip").assertIsDisplayed()
        rule.onNodeWithTag("side-unfold").assertHeightIsAtLeast(44.dp).assertContentDescriptionEquals("Unfold the side column")
            .assert(SemanticsMatcher.keyIsDefined(SemanticsActions.Expand)).performClick()
        rule.onNodeWithTag("side-column").assertIsDisplayed()
    }

    @Test
    @Config(qualifiers = "w800dp-h600dp-xxhdpi")
    fun theColumnOfAGatewayWithoutTheUsageFoldsToo() {
        state.value = state.value.copy(usage = UsageView(supported = false))
        show()
        val wide = inputWidth()
        rule.onNodeWithTag("usage-panel").assertDoesNotExist()
        rule.onNodeWithTag("side-fold").assertIsDisplayed().performClick()
        verifyFolded(wide)
        rule.onNodeWithTag("side-usage").assertDoesNotExist()
        rule.onNodeWithTag("side-works").assertContentDescriptionEquals("Works: 0")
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
