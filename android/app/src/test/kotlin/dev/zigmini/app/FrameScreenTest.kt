package dev.zigmini.app

import android.graphics.Bitmap
import android.graphics.Canvas
import androidx.activity.ComponentActivity
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.ui.ExperimentalComposeUiApi
import androidx.compose.ui.input.InputMode
import androidx.compose.ui.input.InputModeManager
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalInputModeManager
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.assert
import androidx.compose.ui.test.assertContentDescriptionEquals
import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.assertHeightIsAtLeast
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertIsNotFocused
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
import androidx.compose.ui.unit.Density
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.IntRect
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.roundToIntRect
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
import dev.zigmini.core.UiLanguage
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
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import kotlin.math.abs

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

    private val textSize = mutableFloatStateOf(1f)
    private lateinit var inputs: InputModeManager

    /** The item of each page, by the tag it keeps from the button it replaced. */
    private val items = mapOf(AppPage.Chat to "page-chat", AppPage.Inbox to "inbox-open", AppPage.Work to "status-toggle", AppPage.More to "page-more")

    private fun show(keyboardOpen: Boolean = false, lowSpec: Boolean = false) = rule.setContent {
        inputs = LocalInputModeManager.current
        val actions = AppActions(openPage = { state.value = state.value.copy(page = it) }, setSideFolded = { state.value = state.value.copy(sideFolded = it) })
        CompositionLocalProvider(LocalDensity provides Density(LocalDensity.current.density, textSize.floatValue)) {
            ZigTheme(lowSpec = lowSpec) { ZigApp(state.value, actions, keyboardOpen) }
        }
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

    /** The focus goes back to the item of the inbox for a keyboard. Under a finger its line would stay around that item on every page. */
    @OptIn(ExperimentalComposeUiApi::class)
    @Test
    fun aFingerThatGoesFromPageToPageLeavesNoFocusOnTheBar() {
        show()
        rule.runOnIdle { assertTrue(inputs.requestInputMode(InputMode.Touch)) }
        for (page in listOf(AppPage.Inbox, AppPage.More, AppPage.Work, AppPage.Inbox, AppPage.Chat)) {
            rule.onNodeWithTag(items.getValue(page)).performClick()
            rule.runOnIdle { assertEquals(page, state.value.page) }
            for (tag in items.values) rule.onNodeWithTag(tag).assertIsNotFocused()
        }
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

    /** What a button shows, in pixels: the width and the height of its glass, the length of the line around one round corner, and the width and the height of its icon. */
    private fun shown(tag: String): List<Int> {
        rule.waitForIdle()
        val view = rule.activity.window.decorView
        val picture = Bitmap.createBitmap(view.width, view.height, Bitmap.Config.ARGB_8888).also { view.draw(Canvas(it)) }
        val place = rule.onNodeWithTag(tag).fetchSemanticsNode().boundsInWindow.roundToIntRect()
        fun differs(x: Int, y: Int, from: Int) = listOf(16, 8, 0).sumOf { abs((picture.getPixel(x, y) shr it and 255) - (from shr it and 255)) } > 12
        fun boxOf(area: IntRect, from: Int): IntRect {
            val points = (area.top until area.bottom).flatMap { y -> (area.left until area.right).filter { x -> differs(x, y, from) }.map { x -> IntOffset(x, y) } }
            return IntRect(points.minOf { it.x }, points.minOf { it.y }, points.maxOf { it.x } + 1, points.maxOf { it.y } + 1)
        }
        val ground = picture.getPixel(place.left, place.top)
        val glass = boxOf(place, ground)
        val round = with(rule.density) { 12.dp.roundToPx() }
        val corner = (glass.top until glass.top + round).sumOf { y -> (glass.left until glass.left + round).count { x -> differs(x, y, ground) } }
        // Inside the line around the glass, which the round corners bring 3.2dp in.
        val inner = glass.deflate(with(rule.density) { 5.dp.roundToPx() })
        val icon = boxOf(inner, picture.getPixel(inner.left, inner.center.y))
        return listOf(glass.width, glass.height, corner, icon.width, icon.height)
    }

    @Test
    @Config(qualifiers = "w805dp-h967dp-xxhdpi")
    fun theButtonsThatFoldAndUnfoldTheColumnAreOneSizeAndTheHeadStandsInOneLine() {
        // The low-spec look is flat, so every pixel is the ground, the glass, its line or the icon.
        state.value = state.value.copy(uiLanguage = UiLanguage.KO, usage = UsageView(supported = true, usage = Usage(emptyList(), null)))
        show(lowSpec = true)
        fun middle(tag: String) = rule.onNodeWithTag(tag).getBoundsInRoot().let { (it.top + it.bottom).value / 2 }
        for (tag in listOf("usage-title", "usage-side")) assertEquals("$tag and the button share one line", middle("side-fold"), middle(tag), 0.5f)
        val fold = shown("side-fold")
        rule.onNodeWithTag("side-fold").performClick()
        val unfold = shown("side-unfold")
        assertEquals("the glass that unfolds the column, 44 by 40dp", listOf(132, 120), unfold.take(2))
        assertEquals("the glass, its corners and the icon", unfold, fold)
    }

    @Test
    @Config(qualifiers = "w800dp-h967dp-xxhdpi")
    fun theColumnFoldsAndUnfoldsAtOnePlaceInEveryLanguageAndAtEverySizeOfTheText() {
        show()
        fun at(tag: String) = rule.onNodeWithTag(tag).getBoundsInRoot()
        val usage = UsageView(supported = true, usage = Usage(emptyList(), null))
        for (shown in listOf(usage, UsageView(supported = false))) for (lang in UiLanguage.entries) for (size in listOf(1f, 1.3f, 1.5f)) {
            val what = "$lang at $size${if (shown === usage) "" else " without the usage"}"
            textSize.floatValue = size
            state.value = state.value.copy(uiLanguage = lang, usage = shown, sideFolded = false)
            rule.waitForIdle()
            val fold = at("side-fold")
            if (shown === usage) {
                val (title, firstWord, lastWord) = listOf("usage-title", "usage-side-used", "usage-side-left").map(::at)
                assertTrue("$what: the title keeps clear of the button", title.right <= fold.left)
                val oneLine = firstWord.top < fold.bottom
                assertEquals("$what: only large English text needs a second line", lang == UiLanguage.KO || size == 1f, oneLine)
                if (oneLine) assertTrue("$what: the switch keeps clear of the title", firstWord.left >= title.right)
                // The words stand 3dp inside the frame of the switch, and the button 2dp right of its place in the line.
                if (oneLine) assertEquals("$what: the switch ends 10dp before the place of the button", fold.left.value - 2f - 10f - 3f, lastWord.right.value, 0.7f)
                else assertEquals("$what: the switch begins the next line", title.left.value + 3f, firstWord.left.value, 0.5f)
            }
            state.value = state.value.copy(sideFolded = true)
            rule.waitForIdle()
            val unfold = at("side-unfold")
            for ((side, from, to) in listOf(Triple("left", unfold.left, fold.left), Triple("right", unfold.right, fold.right), Triple("top", unfold.top, fold.top))) {
                assertEquals("$what: the $side of the button", from.value, to.value, 0.5f)
            }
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
