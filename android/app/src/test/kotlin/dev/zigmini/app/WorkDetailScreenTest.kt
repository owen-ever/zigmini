package dev.zigmini.app

import androidx.activity.ComponentActivity
import androidx.compose.runtime.MutableState
import androidx.compose.runtime.mutableStateOf
import androidx.compose.ui.test.assertContentDescriptionEquals
import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertTextContains
import androidx.compose.ui.test.assertTextEquals
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.longClick
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.test.performTouchInput
import dev.zigmini.app.ui.AppActions
import dev.zigmini.app.ui.WorkDetailView
import dev.zigmini.app.ui.ZigApp
import dev.zigmini.app.ui.ZigTheme
import dev.zigmini.core.ChatState
import dev.zigmini.core.DecisionInfo
import dev.zigmini.core.GatewayJson
import dev.zigmini.core.GatewaySocket
import dev.zigmini.core.InboxState
import dev.zigmini.core.WorkDetail
import dev.zigmini.core.WorkItemKind
import dev.zigmini.core.WorkItemState
import dev.zigmini.core.WorkModel
import dev.zigmini.core.WorkReport
import dev.zigmini.core.WorkStatus
import dev.zigmini.core.WorkStatusItem
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import java.time.Instant

/** The work page of a phone and the detail of a work over it (work 52664c6d; improvements 564 and 373). */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], qualifiers = "w390dp-h844dp-xxhdpi")
class WorkDetailScreenTest {
    @get:Rule val rule = createAndroidComposeRule<ComponentActivity>()

    private fun ago(minutes: Long) = Instant.now().minusSeconds(minutes * 60 + 10).toString()

    private val running = WorkStatusItem(
        WorkItemKind.Work, "work-running", "main", "로그인 화면 리팩터링", WorkItemState.Running, ago(3),
        model = WorkModel("test-provider", "claude-opus-5-5", "high", "2026-10-01T03:14:00Z"),
    )
    private val failed = WorkStatusItem(WorkItemKind.Work, "work-failed", "main", "릴리스 빌드", WorkItemState.Failed, ago(12), note = "the build stopped")
    private val done = WorkStatusItem(WorkItemKind.Work, "work-done", "main", "문서 번역", WorkItemState.Completed, ago(40))

    private val opened = mutableListOf<String?>()
    private val dismissed = mutableListOf<String>()
    private val inboxAt = mutableListOf<String>()
    private var retries = 0
    private val actions = AppActions(
        openPage = { state.value = pageShown(state.value, it) },
        openWorkDetail = { opened += it }, dismissWorkSlot = { dismissed += it }, openInboxAt = { inboxAt += it }, retryWorkDetail = { retries++ },
    )
    private val state: MutableState<UiState> = mutableStateOf(
        UiState(
            screen = Screen.Chat, page = AppPage.Work, connection = GatewaySocket.State.OPEN, chat = ChatState(omo = "ready"),
            workStatus = WorkStatus(1, listOf(running, failed, done)),
        ),
    )

    private fun show(change: (UiState) -> UiState = { it }) {
        state.value = change(state.value)
        rule.setContent { ZigTheme { ZigApp(state.value, actions) } }
    }

    @Test
    fun theWorkPageCountsTheProblemsAndAPressOnACardOpensItsDetailWhileAFinishedCardStillEmptiesItsSlot() {
        show()
        rule.onNodeWithTag("work-page-title").assertTextEquals("Work status")
        rule.onNodeWithTag("work-count-Failed").assertTextEquals("Failed 1")
        rule.onNodeWithTag("work-count-Broken").assertDoesNotExist()
        rule.onNodeWithTag("work-status-legend").assertExists()
        val cards = rule.onAllNodesWithTag("work-status-item")
        cards[0].performClick()
        cards[2].performClick()
        rule.runOnIdle {
            assertEquals(listOf<String?>("work-running"), opened)
            assertEquals(listOf("work-done"), dismissed)
        }
        cards[1].performTouchInput { longClick() }
        rule.onNodeWithTag("work-status-name").assertIsDisplayed()
        rule.runOnIdle { assertEquals("a long press shows the bubble and opens no detail", 1, opened.size) }
    }

    @Test
    fun theDetailShowsTheWorkItsFactsItsReportsAndTheOtherProblems() {
        val detail = WorkDetail(
            ago(120), ago(2), "the whole reason of the state",
            listOf(WorkReport(ago(2), "progress", "Unit tests pass"), WorkReport(ago(30), "observation", "No activity for a while")),
        )
        show { it.copy(workDetail = WorkDetailView("work-running", detail = detail)) }
        rule.onNodeWithTag("work-detail").assertIsDisplayed()
        rule.onNodeWithTag("work-status").assertDoesNotExist()
        rule.onNodeWithTag("work-detail-state").assertTextEquals("In progress")
        rule.onNodeWithTag("work-detail-title").assertTextEquals("로그인 화면 리팩터링")
        rule.onNodeWithTag("work-detail-reason").assertTextEquals("the whole reason of the state")
        rule.onNodeWithTag("work-detail-owner").assertTextContains("Zig")
        rule.onNodeWithTag("work-detail-model").assertTextContains("claude-opus-5-5 · high")
        rule.onNodeWithTag("work-detail-active").assertTextContains("2 min ago")
        rule.onNodeWithTag("work-detail-id").assertTextContains("work-running")
        rule.onNodeWithTag("work-detail-copy-id").assertExists()
        rule.onAllNodesWithTag("work-detail-report").assertCountEquals(2)
        rule.onNodeWithText("1 other problem").assertExists()
        rule.onNodeWithTag("work-detail-inbox").assertDoesNotExist()
        rule.onNodeWithTag("work-detail-problem").performScrollTo().performClick()
        rule.runOnIdle { assertEquals(listOf<String?>("work-failed"), opened) }
    }

    @Test
    fun theButtonLeadsToTheQuestionOfTheInboxThatAsksAboutTheWork() {
        val question = DecisionInfo(
            id = "d-broken", revision = 1, createdAt = "2026-12-29T02:00:00.000Z",
            payload = GatewayJson.parseToJsonElement("""{"kind":"work_broken","workId":"work-failed"}"""),
        )
        show { it.copy(workDetail = WorkDetailView("work-failed"), inbox = InboxState(items = mapOf(question.id to question))) }
        rule.onNodeWithTag("work-detail-state").assertTextEquals("Failed")
        rule.onNodeWithTag("work-detail-reason").assertTextEquals("the build stopped")
        rule.onNodeWithTag("work-detail-inbox").performClick()
        rule.runOnIdle { assertEquals(listOf("d-broken"), inboxAt) }
    }

    @Test
    fun aDetailThatIsReadOneThatFailedAndAnOlderGatewayHaveTheirOwnWords() {
        show { it.copy(workDetail = WorkDetailView("work-running", loading = true)) }
        rule.onNodeWithTag("work-detail-started").assertTextContains("Reading…")
        rule.onNodeWithTag("work-detail-quiet").assertTextEquals("Reading…")
        rule.runOnIdle { state.value = state.value.copy(workDetail = WorkDetailView("work-running", failed = true)) }
        rule.onNodeWithTag("work-detail-started").assertTextContains("Unknown")
        rule.onNodeWithTag("work-detail-failed").assertTextEquals("Could not read the details of this work.")
        rule.onNodeWithTag("work-detail-retry").performScrollTo().performClick()
        rule.runOnIdle { assertEquals(1, retries) }
        // A gateway without the detail: what the board knows stays, and nothing says that a read failed.
        rule.runOnIdle { state.value = state.value.copy(workDetail = WorkDetailView("work-running", supported = false)) }
        rule.onNodeWithTag("work-detail-started").assertDoesNotExist()
        rule.onNodeWithTag("work-detail-activity").assertDoesNotExist()
        rule.onNodeWithTag("work-detail-id").assertTextContains("work-running")
        rule.runOnIdle { state.value = state.value.copy(workStatus = null) }
        rule.onNodeWithTag("work-detail-offline").assertIsDisplayed()
    }

    /** The detail closed with the page that was left, so nothing of it closes before the user's eyes. */
    @Test
    fun theWayBackToTheWorkPageShowsItsFirstScreenFromTheFirstFrameOn() {
        show { it.copy(workDetail = WorkDetailView("work-running")) }
        rule.onNodeWithTag("work-detail").assertIsDisplayed()
        rule.onNodeWithTag("page-chat").performClick()
        rule.onNodeWithTag("work-detail").assertDoesNotExist()
        rule.mainClock.autoAdvance = false
        rule.onNodeWithTag("status-toggle").performClick()
        rule.mainClock.advanceTimeUntil { listOf("work-page", "work-detail").any { rule.onAllNodesWithTag(it).fetchSemanticsNodes().isNotEmpty() } }
        rule.onNodeWithTag("work-page").assertIsDisplayed()
        rule.onNodeWithTag("work-detail").assertDoesNotExist()
    }

    @Test
    fun theArrowAndBackCloseTheDetail() {
        show { it.copy(workDetail = WorkDetailView("work-running")) }
        rule.onNodeWithTag("work-detail-back").assertContentDescriptionEquals("Back").performClick()
        rule.runOnUiThread { rule.activity.onBackPressedDispatcher.onBackPressed() }
        rule.runOnIdle { assertEquals(listOf<String?>(null, null), opened) }
    }
}
