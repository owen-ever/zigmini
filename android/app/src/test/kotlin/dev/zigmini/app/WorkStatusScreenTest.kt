package dev.zigmini.app

import android.graphics.Bitmap
import android.graphics.Canvas
import androidx.activity.ComponentActivity
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.Recomposer
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.MotionDurationScale
import androidx.compose.ui.test.ExperimentalTestApi
import androidx.compose.ui.test.assert
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertIsNotSelected
import androidx.compose.ui.test.assertIsSelected
import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.assertTextContains
import androidx.compose.ui.test.assertTextEquals
import androidx.compose.ui.test.getBoundsInRoot
import androidx.compose.ui.test.getUnclippedBoundsInRoot
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.test.longClick
import androidx.compose.ui.test.click
import dev.zigmini.app.ui.AppActions
import dev.zigmini.app.ui.ZigApp
import dev.zigmini.app.ui.ZigTheme
import dev.zigmini.app.ui.LocalUiLanguage
import dev.zigmini.app.ui.geometry
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.text.TextLayoutResult
import kotlin.random.Random
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.width
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.unit.Density
import androidx.compose.ui.unit.dp
import dev.zigmini.app.ui.WorkStatusPanel
import dev.zigmini.app.ui.shotNodes
import dev.zigmini.app.ui.HUB_R
import dev.zigmini.app.ui.CHIP_H
import dev.zigmini.app.ui.orbitPoint
import dev.zigmini.app.ui.orbitRadius
import kotlin.math.hypot
import dev.zigmini.app.ui.sampleIcon
import dev.zigmini.app.ui.HubMotion
import dev.zigmini.app.ui.incomingReports
import dev.zigmini.app.ui.IncomingReports
import dev.zigmini.core.ChatState
import dev.zigmini.core.DecisionsPage
import dev.zigmini.core.GatewaySocket
import dev.zigmini.core.WorkItemState
import dev.zigmini.core.WorkItemKind
import dev.zigmini.core.WorkStatus
import dev.zigmini.core.WorkStatusItem
import dev.zigmini.core.WorkModel
import dev.zigmini.core.ChildWorkModel
import dev.zigmini.core.HeavyCapacity
import dev.zigmini.core.HeavyEstimate
import dev.zigmini.core.HeavyUse
import dev.zigmini.core.HeavyWorkStatus
import dev.zigmini.core.UiLanguage
import dev.zigmini.core.I18n
import dev.zigmini.core.strings.WorkStatusUiStrings
import androidx.compose.ui.geometry.Offset
import dev.zigmini.core.parseEnvelope
import android.content.ClipboardManager
import androidx.compose.ui.semantics.Role
import dev.zigmini.app.ui.workIdCopied
import org.robolectric.shadows.ShadowToast
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import java.io.File
import java.time.Instant

@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], qualifiers = "w390dp-h844dp-xxhdpi")
class WorkStatusScreenTest {
    private val motionScale = object : MotionDurationScale { override val scaleFactor = 1f }
    @OptIn(ExperimentalTestApi::class)
    @get:Rule val rule = createAndroidComposeRule<ComponentActivity>(effectContext = motionScale)

    private fun shoot(name: String) {
        rule.waitForIdle()
        val view = rule.activity.window.decorView
        val bitmap = Bitmap.createBitmap(view.width, view.height, Bitmap.Config.ARGB_8888)
        view.draw(Canvas(bitmap))
        val dir = File("build/screenshots").apply { mkdirs() }
        File(dir, "$name.png").outputStream().use { bitmap.compress(Bitmap.CompressFormat.PNG, 100, it) }
    }

    private fun model() = AppModel(
        rule.activity.application,
        AppModelTestHooks(
            initialState = UiState(screen = Screen.Chat, connection = GatewaySocket.State.OPEN, chat = ChatState(omo = "ready")),
            decisions = { _, _ -> DecisionsPage() },
            answerDecision = { _, _ -> error("answer is not used") },
        ),
    )

    /** [keyboardOpen]: the short screen of a test is the room an open keyboard leaves, so the bar is not there. */
    private fun setContent(model: AppModel, keyboardOpen: Boolean = false) = rule.setContent {
        ZigTheme {
            val state by model.ui.collectAsState()
            ZigApp(state, AppActions(openPage = model::openPage), keyboardOpen)
        }
    }

    private fun ago(minutes: Long) = Instant.now().minusSeconds(minutes * 60 + 10).toString()

    private fun item(kind: String, id: String, title: String, state: String, minutes: Long) =
        """{"kind":"$kind","id":"$id","conv":"main","title":"$title","state":"$state","updatedAt":"${ago(minutes)}"}"""

    private val items = listOf(
        item("work", "w1", "로그인 화면 리팩터링", "running", 3),
        item("session", "main", "main", "running", 0),
        item("work", "w2", "결제 웹훅 점검 — 실패한 재시도와 서명 검증 로그를 모아 원인 정리", "waiting_input", 12),
        item("work", "w3", "STT 지연 조사", "waiting", 40),
        item("work", "w4", "백업 검증", "unknown", 75),
        item("work", "w5", "릴리스 빌드", "failed", 130),
        item("work", "w6", "문서 번역", "completed", 600),
        item("work", "w7", "온보딩 문구 다듬기", "cancelled", 3000),
    )

    private fun snapshot(rev: Long, vararg list: String) = parseEnvelope(
        """{"v":1,"id":"s","ts":"2026-10-03T00:00:00.000Z","conv":"*","type":"state.snapshot","data":{"conversations":[],"workStatus":{"rev":$rev,"items":[${list.joinToString(",")}]}}}""",
    )!!

    private fun frame(rev: Long, vararg list: String) = parseEnvelope(
        """{"v":1,"id":"f","ts":"2026-10-03T00:00:00.000Z","conv":"*","type":"work.status","data":{"rev":$rev,"items":[${list.joinToString(",")}]}}""",
    )!!

    private val assignedModel = WorkModel("test-provider", "claude-opus-5-5", "high", "2026-10-01T03:14:00Z")

    @Test
    fun heavyMarksStayInTheWorkCardAndBelowTheHubAndOpenDetails() {
        val held = HeavyWorkStatus(
            listOf(HeavyUse("test", "bun test", null, listOf("test-1", "total-2")), HeavyUse("mutation", null, null)),
            listOf(HeavyUse("omo-check", null, null)),
        )
        val waited = HeavyWorkStatus(emptyList(), listOf(HeavyUse("android", "gradle test", "2020-01-01T00:00:00Z")))
        val work = WorkStatusItem(WorkItemKind.Work, "w1", "main", "Work", WorkItemState.Running, ago(3), heavy = held)
        val main = work.copy(kind = WorkItemKind.Session, id = "main", title = "Main", heavy = waited)
        val east = work.copy(id = "w2", heavy = null)
        val slots = listOf(null, null, work, east, null, null)
        rule.setContent {
            ZigTheme {
                Box(Modifier.width(320.dp)) {
                    WorkStatusPanel(WorkStatus(1, listOf(main, work, east), slots, queued = 1))
                }
            }
        }
        val cards = rule.onAllNodesWithTag("work-status-item")
        val card = cards[0]
        val publisher = rule.onNodeWithTag("work-status-publisher")
        val mark = rule.onNodeWithTag("work-status-heavy-holding", useUnmergedTree = true)
        val waiting = rule.onNodeWithTag("work-status-heavy-waiting", useUnmergedTree = true)
        mark.assertIsDisplayed().assertTextEquals("test +2")
        waiting.assertIsDisplayed().assertTextEquals("android")
        publisher.assert(SemanticsMatcher.keyNotDefined(SemanticsActions.OnLongClick))
        waiting.assert(SemanticsMatcher.keyIsDefined(SemanticsActions.OnLongClick))
        val cardBounds = card.getBoundsInRoot()
        val stateBounds = rule.onAllNodesWithTag("work-status-chip", useUnmergedTree = true)[0].getBoundsInRoot()
        val markBounds = mark.getBoundsInRoot()
        val waitingBounds = waiting.getBoundsInRoot()
        val diagram = rule.onNodeWithTag("work-status-diagram").getBoundsInRoot()
        val hub = geometry((diagram.right - diagram.left).value, slots)
        assertTrue(markBounds.top >= stateBounds.bottom && markBounds.right <= cardBounds.right && markBounds.bottom <= cardBounds.bottom)
        assertEquals(diagram.left.value + hub.cx, (waitingBounds.left.value + waitingBounds.right.value) / 2, 1f)
        assertTrue(waitingBounds.top.value >= diagram.top.value + hub.cy + orbitRadius(HUB_R))
        assertTrue(waitingBounds.left >= cardBounds.right && waitingBounds.right <= cards[1].getBoundsInRoot().left)
        assertTrue(waitingBounds.bottom <= rule.onNodeWithTag("work-status-more").getBoundsInRoot().top)
        shoot("work-status-heavy-hub-320")
        card.performTouchInput { longClick() }
        val uses = rule.onAllNodesWithTag("work-status-heavy-use", useUnmergedTree = true)
        uses.assertCountEquals(3)
        uses[0].assertTextEquals("test-1, total-2 · bun test")
        uses[1].assertTextEquals("mutation")
        uses[2].assertTextEquals("omo-check")
        rule.onAllNodesWithTag("work-status-heavy-capacity", useUnmergedTree = true).assertCountEquals(0)
        // The open work bubble covers the hub at this width; a tap on it closes it, as for any other card.
        rule.onNodeWithTag("work-status-name").performClick()
        rule.onNodeWithTag("work-status-name").assertDoesNotExist()
        waiting.performTouchInput { longClick() }
        rule.onNodeWithText(main.title, useUnmergedTree = true).assertIsDisplayed()
        uses.assertCountEquals(1)
        uses[0].assertTextContains("android · gradle test · ", substring = true)
        shoot("work-status-heavy-hub-detail-320")
    }

    @Test
    fun queueAndEstimateLinesAndTheCapacityShowInWorkAndMainDetails() {
        val held = HeavyWorkStatus(
            listOf(HeavyUse("test", "bun test", null, listOf("test-1"), expectedEnd = HeavyEstimate.Unknown, inputChangedAt = "2026-12-22T01:10:00Z")),
            emptyList(),
        )
        val waited = HeavyWorkStatus(emptyList(), listOf(HeavyUse("android", null, null, position = 1, expectedStart = HeavyEstimate.Unknown, prioritized = true)))
        val work = WorkStatusItem(WorkItemKind.Work, "w1", "main", "Work", WorkItemState.Running, ago(3), heavy = held)
        val main = work.copy(kind = WorkItemKind.Session, id = "main", title = "Main", heavy = waited)
        val slots = listOf(null, null, work, null, null, null)
        val capacity = HeavyCapacity(total = 2, used = 1, reason = "memory_low")
        rule.setContent { ZigTheme { Box(Modifier.width(320.dp)) { WorkStatusPanel(WorkStatus(1, listOf(main, work), slots, heavyCapacity = capacity)) } } }
        val headings = rule.onAllNodesWithTag("work-status-heavy-heading", useUnmergedTree = true)
        val uses = rule.onAllNodesWithTag("work-status-heavy-use", useUnmergedTree = true)
        val capacityLines = rule.onAllNodesWithTag("work-status-heavy-capacity", useUnmergedTree = true)
        rule.onAllNodesWithTag("work-status-item")[0].performTouchInput { longClick() }
        headings.assertCountEquals(1)
        headings[0].assertTextEquals("Using a heavy slot: test")
        uses[0].assertTextEquals("test-1 · bun test · no estimate · input changed")
        capacityLines.assertCountEquals(1)
        capacityLines[0].assertTextEquals("Heavy slots 1/2 · low memory")
        shoot("work-status-heavy-eta-320")
        rule.onNodeWithTag("work-status-name").performClick()
        rule.onNodeWithTag("work-status-heavy-waiting", useUnmergedTree = true).performTouchInput { longClick() }
        headings[0].assertTextEquals("Waiting for a heavy slot, position 1: android")
        uses[0].assertTextEquals("android · no estimate · operator priority")
        capacityLines[0].assertTextEquals("Heavy slots 1/2 · low memory")
    }

    @Test
    fun legacyCardsHaveNoHeavyMarksOrPublisherDetailAction() {
        val work = WorkStatusItem(WorkItemKind.Work, "w1", "main", "Work", WorkItemState.Running, ago(3))
        val main = work.copy(kind = WorkItemKind.Session, id = "main")
        rule.setContent { ZigTheme { WorkStatusPanel(WorkStatus(1, listOf(main, work))) } }
        rule.onAllNodesWithTag("work-status-heavy-holding", useUnmergedTree = true).assertCountEquals(0)
        rule.onAllNodesWithTag("work-status-heavy-waiting", useUnmergedTree = true).assertCountEquals(0)
        rule.onNodeWithTag("work-status-publisher").assert(SemanticsMatcher.keyNotDefined(SemanticsActions.OnLongClick))
    }

    private fun showModelWorks(lang: UiLanguage = UiLanguage.EN, extras: Boolean = false, finished: Boolean = false) {
        val work = WorkStatusItem(
            WorkItemKind.Work, "recorded", "main", "Recorded work",
            if (finished) WorkItemState.Completed else WorkItemState.Running, ago(3), model = assignedModel,
            currentModel = if (extras) assignedModel.copy(id = "fallback", thinkingLevel = "low") else null,
            childModels = if (extras && !finished) listOf(
                ChildWorkModel("test-provider", "gpt-6.2-astra", 2),
                ChildWorkModel("test-provider", "other", 1),
            ) else emptyList(),
        )
        val legacy = work.copy(id = "legacy", title = "Legacy work", state = WorkItemState.Running, model = null, currentModel = null, childModels = emptyList())
        rule.setContent {
            ZigTheme {
                ZigApp(
                    UiState(screen = Screen.Chat, page = AppPage.Work, workStatus = WorkStatus(1, listOf(work, legacy)), uiLanguage = lang),
                    AppActions(),
                )
            }
        }
    }

    private fun openModelDetail(index: Int) =
        rule.onAllNodesWithTag("work-status-item")[index].performTouchInput { longClick() }

    @Test
    fun cardsShowOnlyAssignedModelOrNoRecordWithoutExtras() {
        showModelWorks()
        val cards = rule.onAllNodesWithTag("work-status-item")
        cards[0].assertTextContains("claude-opus-5-5").assertTextContains(" · high")
        cards[1].assertTextContains("No record")
        rule.onNodeWithTag("work-status-model-extra", useUnmergedTree = true).assertDoesNotExist()
    }

    @Test
    fun englishCardAndBubbleShowAssignedNowAndGroupedSubModelsWithoutHistory() {
        showModelWorks(extras = true)
        rule.onNodeWithTag("work-status-model-extra", useUnmergedTree = true)
            .assertTextEquals("now fallback · low · sub gpt-6.2-astra ×2, other").assertIsDisplayed()
        shoot("work-model-extra-en")
        openModelDetail(0)
        rule.onNodeWithTag("work-status-model-detail").assertTextEquals(
            "Assigned model", "claude-opus-5-5 · high", "now fallback · low", "sub gpt-6.2-astra ×2, other",
        )
        shoot("work-model-detail-en")
    }

    @Test
    fun koreanCardAndBubbleLocalizeNowAndGroupedSubModels() {
        showModelWorks(UiLanguage.KO, extras = true)
        rule.onNodeWithTag("work-status-model-extra", useUnmergedTree = true)
            .assertTextEquals("지금 fallback · low · 하위 gpt-6.2-astra ×2, other").assertIsDisplayed()
        shoot("work-model-extra-ko")
        openModelDetail(0)
        rule.onNodeWithTag("work-status-model-detail").assertTextEquals(
            "맡긴 모델", "claude-opus-5-5 · high", "지금 fallback · low", "하위 gpt-6.2-astra ×2, other",
        )
        shoot("work-model-detail-ko")
    }

    @Test
    fun detailShowsNoRecordForLegacyWorkInKorean() {
        showModelWorks(UiLanguage.KO)
        openModelDetail(1)
        rule.onNodeWithTag("work-status-model-detail").assertTextEquals("맡긴 모델", "기록 없음")
    }

    @Test
    fun extraModelAndClearHintFitInsideFinishedCard() {
        showModelWorks(extras = true, finished = true)
        val card = rule.onAllNodesWithTag("work-status-item")[0].getUnclippedBoundsInRoot()
        assertEquals(CHIP_H, (card.bottom - card.top).value, 0.01f)
        val lines = listOf(
            "extra" to rule.onNodeWithTag("work-status-model-extra", useUnmergedTree = true),
            "time + clear" to rule.onNodeWithText("3 min ago · Tap to clear", useUnmergedTree = true),
        ).map { (name, node) ->
            val bounds = node.getUnclippedBoundsInRoot()
            val layout = mutableListOf<TextLayoutResult>().also {
                node.fetchSemanticsNode().config[SemanticsActions.GetTextLayoutResult].action?.invoke(it)
            }.single()
            val textBottom = bounds.top + with(rule.density) { layout.getLineBottom(layout.lineCount - 1).toDp() }
            Triple(name, bounds, textBottom)
        }
        println("Finished work card=$card; model extra and time + clear (bounds, text bottom)=$lines")
        for ((name, bounds, textBottom) in lines) {
            assertTrue("$name $bounds (text bottom $textBottom) does not fit within $card",
                bounds.top >= card.top && maxOf(bounds.bottom, textBottom) <= card.bottom &&
                    bounds.left >= card.left && bounds.right <= card.right && bounds.bottom > bounds.top)
        }
    }

    @Test
    fun theListFollowsThisConnectionsSnapshotAndOnlyNewerFrames() {
        val model = model()
        model.handleEnvelope(frame(9, items[0]))
        assertNull("a frame before this connection's snapshot has no baseline", model.ui.value.workStatus)
        model.handleEnvelope(snapshot(4, items[1]))
        assertEquals(listOf("main"), model.ui.value.workStatus?.items?.map { it.id })
        model.handleEnvelope(snapshot(8, items[0]))
        model.handleEnvelope(frame(4, items[0]))
        model.handleEnvelope(frame(3, items[0]))
        assertEquals("a second snapshot and stale frames change nothing", 4L, model.ui.value.workStatus?.rev)
        model.handleEnvelope(frame(5, items[0], items[1]))
        assertEquals(listOf(WorkItemState.Running, WorkItemState.Running), model.ui.value.workStatus?.items?.map { it.state })

        model.onSocketState(GatewaySocket.State.CLOSED)
        assertNull("offline shows no stale list", model.ui.value.workStatus)
        model.onSocketState(GatewaySocket.State.OPEN)
        model.handleEnvelope(frame(50, items[0]))
        assertNull(model.ui.value.workStatus)
        model.handleEnvelope(snapshot(1, items[6]))
        assertEquals("a restarted gateway's revision 1 is the new baseline", 1L, model.ui.value.workStatus?.rev)
    }

    @Test
    fun theWorkItemSwapsTheChatForTheWorkStatusLikeATabAndBackReturns() {
        val model = model()
        setContent(model)
        model.handleEnvelope(snapshot(1, *items.toTypedArray()))
        rule.onNodeWithTag("input").assertIsDisplayed()
        val toggle = rule.onNodeWithTag("status-toggle")
            .assert(SemanticsMatcher.expectValue(SemanticsProperties.ContentDescription, listOf("Show the work status")))
            .assertIsNotSelected()

        toggle.performClick()
        rule.onNodeWithTag("work-status").assertIsDisplayed()
        rule.onNodeWithTag("input").assertDoesNotExist()
        rule.onNodeWithTag("head-avatar", useUnmergedTree = true).assertIsDisplayed()
        // The work status is a page of the bar (work 52664c6d): its item keeps its name and is the chosen tab.
        rule.onNodeWithTag("status-toggle")
            .assert(SemanticsMatcher.expectValue(SemanticsProperties.ContentDescription, listOf("Show the work status")))
            .assertIsSelected()
        rule.onNodeWithText("로그인 화면 리팩터링").assertIsDisplayed()
        rule.onNodeWithTag("work-status-running").assertDoesNotExist()
        rule.onNodeWithTag("work-status-done").assertDoesNotExist()
        rule.onNodeWithTag("work-status-publisher").assertTextContains("Me").assertTextContains("User")
        rule.onNodeWithTag("work-status-hub").assertIsDisplayed()

        rule.runOnUiThread { rule.activity.onBackPressedDispatcher.onBackPressed() }
        rule.onNodeWithTag("work-status").assertDoesNotExist()
        rule.onNodeWithTag("input").assertIsDisplayed()

        rule.onNodeWithTag("status-toggle").performClick()
        rule.onNodeWithTag("work-status").assertIsDisplayed()
        // The chat's own item leads back, as a second tap on Zig did.
        rule.onNodeWithTag("page-chat").assertIsNotSelected().performClick()
        rule.onNodeWithTag("input").assertIsDisplayed()
    }

    @Test
    fun beforeTheSnapshotAndOfflineTheScreenSaysItIsChecking() {
        val model = model()
        setContent(model)
        rule.onNodeWithTag("status-toggle").performClick()
        rule.onNodeWithTag("work-status-caption").assertTextEquals("Checking the work status.")
        rule.onNodeWithTag("work-status-hub").assertIsDisplayed()
        model.handleEnvelope(snapshot(1))
        rule.onNodeWithTag("work-status-caption").assertTextEquals("No work is running right now.")
        rule.onAllNodesWithTag("work-status-item").assertCountEquals(0)
        rule.onAllNodesWithTag("work-status-empty").assertCountEquals(6)
        shoot("work-status-empty")
    }

    @Test
    fun theStatusScreenIsReadableOnThePhone() = verifyStatusScreen("work-status-390x844")

    @Test
    @Config(qualifiers = "w720dp-h900dp-xxhdpi")
    fun theStatusScreenIsReadableOnTheUnfoldedScreen() = verifyStatusScreen("work-status-720x900")

    @Test
    @Config(qualifiers = "w390dp-h460dp-xxhdpi")
    fun theStatusScreenIsReadableAboveTheKeyboard() = verifyStatusScreen("work-status-keyboard", keyboardOpen = true)

    /**
     * Every state chip says what it means in text; chips stay inside the drawing without overlapping. The work page has its name
     * and the counts of its problems above the drawing (work 52664c6d) and scrolls as a whole; the drawing stands above the bar of
     * a phone and beside the rail of a wide screen.
     */
    private fun verifyStatusScreen(shot: String, keyboardOpen: Boolean = false) {
        val model = model()
        setContent(model, keyboardOpen)
        model.handleEnvelope(snapshot(1, *items.toTypedArray()))
        shoot("$shot-chat")
        // An open keyboard hides the bar, so the page opens there as the model opens it.
        if (keyboardOpen) model.openPage(AppPage.Work) else rule.onNodeWithTag("status-toggle").performClick()
        rule.waitForIdle()
        val root = rule.onNodeWithTag("work-status").getBoundsInRoot()
        if (rule.onAllNodesWithTag("page-bar").fetchSemanticsNodes().isNotEmpty()) {
            val bar = rule.onNodeWithTag("page-bar").getBoundsInRoot()
            assertTrue("the drawing ($root) ends above the bar ($bar)", root.bottom <= bar.top)
        }
        if (rule.onAllNodesWithTag("page-rail").fetchSemanticsNodes().isNotEmpty()) {
            val rail = rule.onNodeWithTag("page-rail").getBoundsInRoot()
            assertTrue("the drawing ($root) starts beside the rail ($rail)", root.left >= rail.right)
        }
        val drawing = rule.onNodeWithTag("work-status-diagram").fetchSemanticsNode().boundsInRoot
        // The dark ground fills the panel. The cards on the drawing's edges keep 8dp to its end, so they never look cut off.
        val ground = root.left.value * rule.density.density
        assertTrue("the drawing at ${drawing.left} has 8dp of its ground from $ground", drawing.left - ground >= 8 * rule.density.density - 1f)
        val rows = rule.onAllNodesWithTag("work-status-item").fetchSemanticsNodes().map { it.boundsInRoot }
        assertEquals("legacy works fill only six fixed slots", 6, rows.size)
        for ((i, bounds) in rows.withIndex()) {
            assertTrue("chip $bounds stays inside the drawing $drawing", bounds.left >= drawing.left - 1f && bounds.right <= drawing.right + 1f &&
                bounds.top >= drawing.top - 1f && bounds.bottom <= drawing.bottom + 1f)
            assertTrue("chip $bounds stays within the screen width", bounds.left >= 0f && bounds.right <= rule.activity.window.decorView.width + 1f)
            for (other in rows.drop(i + 1)) assertTrue("chips $bounds and $other do not overlap", !bounds.overlaps(other))
        }
        val chips = rule.onAllNodesWithTag("work-status-chip", useUnmergedTree = true).fetchSemanticsNodes()
            .map { it.config[SemanticsProperties.Text].joinToString("") { text -> text.text } }
        assertTrue("chips are text labels: $chips", chips.isNotEmpty() && chips.all { it.isNotBlank() })
        assertEquals("In progress", chips.first())
        rule.onNodeWithTag("work-status-caption").assertTextContains("로그인 화면 리팩터링 · In progress · 3 min ago")
        for (title in listOf("로그인 화면 리팩터링", "STT 지연 조사", "백업 검증", "릴리스 빌드", "문서 번역")) {
            assertTrue("the card title '$title' fits its two lines: ${describe(title)}", !overflows(title))
        }
        assertTrue("an over-long title is the one that ellipsizes", overflows("결제 웹훅 점검 — 실패한 재시도와 서명 검증 로그를 모아 원인 정리"))
        shoot(shot)
    }

    private fun titleLayouts(title: String) = rule.onAllNodesWithText(title, useUnmergedTree = true).fetchSemanticsNodes().map { node ->
        mutableListOf<TextLayoutResult>().also { node.config[SemanticsActions.GetTextLayoutResult].action?.invoke(it) }.single()
    }

    /** Whether any card title node reading exactly [title] is cut short. */
    private fun overflows(title: String) = titleLayouts(title).also { layouts ->
        if (layouts.isEmpty()) {
            val shown = rule.onAllNodes(SemanticsMatcher.keyIsDefined(SemanticsProperties.Text), useUnmergedTree = true).fetchSemanticsNodes()
                .map { node -> node.config[SemanticsProperties.Text].joinToString("") { it.text } }
            throw AssertionError("the card title '$title' is shown; shown texts: $shown")
        }
    }.any { it.isCutShort() }

    private fun describe(title: String) = titleLayouts(title).joinToString { "lines=${it.lineCount} size=${it.size} max=${it.layoutInput.constraints.maxWidth} " +
        "overflowW=${it.didOverflowWidth} overflowH=${it.didOverflowHeight} lineEnds=${(0 until it.lineCount).map { l -> it.getLineEnd(l) to it.getLineRight(l) }}" }

    @Test
    @Config(qualifiers = "w720dp-h900dp-xxhdpi")
    fun assembledScenesRenderCardsAroundAClearHubWithReadableShortTitles() {
        val seed = testSeed("assembledScenes")
        val random = Random(seed)
        val scene = mutableStateOf(assembleScene(random, 0))
        rule.mainClock.autoAdvance = false
        rule.setContent {
            val s = scene.value
            CompositionLocalProvider(LocalDensity provides Density(s.density, 1f)) {
                ZigTheme { Box(Modifier.width(s.screenDp.dp)) { WorkStatusPanel(WorkStatus(1, s.slots.filterNotNull(), s.slots)) } }
            }
        }
        repeat(6) { k ->
            if (k > 0) {
                rule.runOnIdle { scene.value = assembleScene(random, k) }
                rule.mainClock.advanceTimeByFrame()
                rule.waitForIdle()
            }
            rule.mainClock.advanceTimeBy(500)
            val s = scene.value
            val at = "seed=$seed #$k $s"
            val drawing = rule.onNodeWithTag("work-status-diagram").fetchSemanticsNode().boundsInRoot
            val geo = geometry(drawing.width / s.density, s.slots)
            val hub = Offset(drawing.left + geo.cx * s.density, drawing.top + geo.cy * s.density)
            val works = rule.onAllNodesWithTag("work-status-item").fetchSemanticsNodes()
            val empties = rule.onAllNodesWithTag("work-status-empty").fetchSemanticsNodes()
            assertEquals("$at: this scene's works are drawn", s.slots.count { it != null }, works.size)
            assertEquals("$at: this scene's free slots are drawn", s.slots.count { it == null }, empties.size)
            val cards = (works + empties).map { it.boundsInRoot }
            for ((i, card) in cards.withIndex()) {
                assertTrue("$at card $card inside drawing $drawing", card.left >= drawing.left - 1f && card.right <= drawing.right + 1f && card.top >= drawing.top - 1f && card.bottom <= drawing.bottom + 1f)
                for (other in cards.drop(i + 1)) assertTrue("$at cards $card and $other do not overlap", !card.overlaps(other))
                val dx = maxOf(card.left - hub.x, 0f, hub.x - card.right) / s.density
                val dy = maxOf(card.top - hub.y, 0f, hub.y - card.bottom) / s.density
                assertTrue("$at card $card leaves ${hypot(dx, dy) - orbitRadius(HUB_R)}dp past the ring", hypot(dx, dy) - orbitRadius(HUB_R) >= MIN_CORRIDOR - 0.5f)
            }
            for (work in s.slots.filterNotNull().filter { it.title.split(' ').size <= 2 }) {
                assertTrue("$at short title '${work.title}' fits its card", !overflows(work.title))
            }
        }
    }

    @Test
    fun sixMixedSlotsClearOnlyACompletedOneAndLongPressShowsTheFullName() {
        val fullTitle = "완료한 결제 웹훅 점검: 실패한 재시도와 서명 검증 로그를 모아 원인을 정리했습니다"
        val running = WorkStatusItem(WorkItemKind.Work, "running", "main", "로그인 화면 리팩터링", WorkItemState.Running, ago(3))
        val completed = running.copy(id = "done", title = fullTitle, state = WorkItemState.Completed)
        val failed = running.copy(id = "failed", title = "백업 검증", state = WorkItemState.Failed)
        val other = running.copy(id = "other", title = "STT 지연 조사")
        val slots = listOf(running, completed, null, failed, other, null)
        val dismissed = mutableListOf<String>()
        rule.mainClock.autoAdvance = false
        rule.setContent {
            ZigTheme {
                ZigApp(UiState(screen = Screen.Chat, page = AppPage.Work, workStatus = WorkStatus(4, slots.filterNotNull(), slots, queued = 3)),
                    AppActions(dismissWorkSlot = { dismissed.add(it) }))
            }
        }
        rule.mainClock.advanceTimeBy(240)
        rule.onAllNodesWithTag("work-status-item").assertCountEquals(4)
        rule.onAllNodesWithTag("work-status-empty").assertCountEquals(2)
        rule.onNodeWithTag("work-status-more").assertTextEquals("+3 waiting")
        rule.onAllNodesWithTag("work-status-item")[0].performClick()
        assertTrue(dismissed.isEmpty())
        rule.onAllNodesWithTag("work-status-item")[1].performClick()
        assertEquals(listOf("done"), dismissed)
        shoot("work-status-mixed-390x844")
        rule.onAllNodesWithTag("work-status-item")[2].performClick()
        assertEquals("a failed card is not cleared by a tap (bug 624)", listOf("done"), dismissed)
        rule.onAllNodesWithTag("work-status-item")[1].performTouchInput { longClick() }
        rule.onNodeWithTag("work-status-name").assertTextEquals(fullTitle)
        val bubble = rule.onNodeWithTag("work-status-name").getBoundsInRoot()
        val drawing = rule.onNodeWithTag("work-status-diagram").getBoundsInRoot()
        assertTrue("full name stays inside drawing", bubble.left >= drawing.left && bubble.right <= drawing.right && bubble.top >= drawing.top && bubble.bottom <= drawing.bottom)
        shoot("work-status-name-390x844")
        rule.onAllNodesWithTag("work-status-item")[0].performTouchInput { longClick() }
        rule.onNodeWithTag("work-status-name").assertTextEquals(running.title)
        rule.onNodeWithTag("work-status-publisher").performTouchInput { click() }
        rule.mainClock.advanceTimeByFrame()
        rule.onNodeWithTag("work-status-name").assertDoesNotExist()
    }

    @Test
    fun watcherCardsShowLabelsNotesAndNoneCanBeCleared() = verifyWatcherCards("work-status-watcher-390x844")

    @Test
    @Config(qualifiers = "w320dp-h640dp-xxhdpi")
    fun watcherNotesStayInsideTheNarrowScreen() = verifyWatcherCards("work-status-watcher-320x640")

    @Test
    @Config(qualifiers = "w720dp-h900dp-xxhdpi")
    fun watcherNotesStayInsideTheUnfoldedScreen() = verifyWatcherCards("work-status-watcher-720x900")

    private fun verifyWatcherCards(shot: String) {
        val model = model()
        val brokenNote = "상태 보고 요청에 응답이 없습니다"
        val unresponsiveNote = "10분 넘게 활동이 없습니다"
        val broken = item("work", "broken", "결제 웹훅 점검과 서명 검증", "broken", 12).dropLast(1) + ""","note":"$brokenNote"}"""
        val unresponsive = item("work", "unresponsive", "백업 검증", "unresponsive", 11).dropLast(1) + ""","note":"$unresponsiveNote"}"""
        model.handleEnvelope(snapshot(1, broken, unresponsive, item("work", "unknown", "상태 확인", "unknown", 10)))
        val dismissed = mutableListOf<String>()
        rule.setContent {
            ZigTheme {
                ZigApp(model.ui.value.copy(page = AppPage.Work), AppActions(dismissWorkSlot = { dismissed.add(it) }))
            }
        }
        rule.onNodeWithText("Broken", useUnmergedTree = true).assertIsDisplayed()
        rule.onNodeWithText("Not responding", useUnmergedTree = true).assertIsDisplayed()
        rule.onNodeWithText("Checking", useUnmergedTree = true).assertIsDisplayed()
        val cards = rule.onAllNodesWithTag("work-status-item")
        cards[0].assert(SemanticsMatcher.expectValue(SemanticsProperties.ContentDescription, listOf(brokenNote)))
        cards[1].assert(SemanticsMatcher.expectValue(SemanticsProperties.ContentDescription, listOf(unresponsiveNote)))
        cards[0].performClick()
        cards[1].performClick()
        cards[2].performClick()
        assertTrue("a broken card is not cleared by a tap (bug 597)", dismissed.isEmpty())
        shoot(shot)
        for ((index, note) in listOf(0 to brokenNote, 1 to unresponsiveNote)) {
            cards[index].performTouchInput { longClick() }
            rule.onNodeWithTag("work-status-name").assertTextContains(note)
            rule.onNodeWithTag("work-status-note", useUnmergedTree = true).assertTextEquals(note).assertIsDisplayed()
            val bubble = rule.onNodeWithTag("work-status-name").getBoundsInRoot()
            val noteBounds = rule.onNodeWithTag("work-status-note", useUnmergedTree = true).getBoundsInRoot()
            val drawing = rule.onNodeWithTag("work-status-diagram").getBoundsInRoot()
            assertTrue("name and note stay inside drawing", bubble.left >= drawing.left && bubble.right <= drawing.right &&
                bubble.top >= drawing.top && bubble.bottom <= drawing.bottom)
            assertTrue("note stays inside name view", noteBounds.left >= bubble.left && noteBounds.right <= bubble.right &&
                noteBounds.top >= bubble.top && noteBounds.bottom <= bubble.bottom)
            shoot("$shot-note-$index")
        }
        cards[2].performTouchInput { longClick() }
        rule.onNodeWithTag("work-status-note", useUnmergedTree = true).assertDoesNotExist()
        rule.onNodeWithTag("work-status-name").assertTextEquals("상태 확인")
    }

    @Test
    fun waitingStoppedAndSilentWorksSayWhichTheyAreInEnglish() = verifyStoppedCards(
        UiLanguage.EN, listOf("Waiting", "Stopped", "Not responding"),
        listOf(
            "Finished its part. Waiting for the work it is bundled with to go into dev: Tour and manual bundle",
            "Stopped 12 min ago. Last report: Fixing the screen",
            "Running, but no record for 14 min",
        ),
    )

    @Test
    fun waitingStoppedAndSilentWorksSayWhichTheyAreInKorean() = verifyStoppedCards(
        UiLanguage.KO, listOf("대기 중", "멈춤", "응답 없음"),
        listOf(
            "맡은 일을 마치고, 함께 묶인 작업이 dev에 들어가기를 기다립니다: 투어와 매뉴얼 묶음",
            "12분 전에 멈췄습니다. 마지막 보고: 화면을 고치는 중",
            "실행 중인데 14분째 기록이 없습니다",
        ),
    )

    /** Bug 765: the feed's `stopped` alone turns "Not responding" into "Stopped"; [words] and [notes] are in card order. */
    private fun verifyStoppedCards(lang: UiLanguage, words: List<String>, notes: List<String>) {
        val model = model()
        fun work(id: String, title: String, state: String, minutes: Long, note: String, extra: String = "") =
            item("work", id, title, state, minutes).dropLast(1) + ""","note":"$note"$extra}"""
        model.handleEnvelope(snapshot(
            1,
            work("waiting", "앱 링크", "waiting", 20, notes[0]),
            work("stopped", "화면 수정", "unresponsive", 12, notes[1], ""","stopped":true"""),
            work("silent", "백업 검증", "unresponsive", 14, notes[2]),
        ))
        rule.setContent { ZigTheme { ZigApp(model.ui.value.copy(page = AppPage.Work, uiLanguage = lang), AppActions()) } }
        val chips = rule.onAllNodesWithTag("work-status-chip", useUnmergedTree = true)
        for ((index, word) in words.withIndex()) chips[index].assertTextEquals(word).assertIsDisplayed()
        rule.onNodeWithTag("work-status-caption").assertTextContains("화면 수정 · ${words[1]}", substring = true)
        shoot("work-status-stopped-${lang.wire}")
        val cards = rule.onAllNodesWithTag("work-status-item")
        for ((index, note) in notes.withIndex()) {
            cards[index].performTouchInput { longClick() }
            rule.onNodeWithTag("work-status-note", useUnmergedTree = true).assertTextEquals(note).assertIsDisplayed()
            shoot("work-status-stopped-${lang.wire}-note-${index + 1}")
        }
    }

    @Test
    fun shotsUseOnlyRunningLinksAndEndAtTheInnerCardEdge() {
        val work = WorkStatusItem(WorkItemKind.Work, "one", "main", "작업", WorkItemState.Running, ago(1))
        val geo = geometry(366f, listOf(work, null, work.copy(id = "done", state = WorkItemState.Completed), work.copy(id = "two"), work.copy(id = "three"), null))
        val shots = shotNodes(geo)
        assertEquals(listOf("one", "two", "three"), shots.map { it.node.item.id })
        assertEquals(listOf(0f, 1f / 3f, 2f / 3f), shots.map { it.phaseOffset })
        for (shot in shots) {
            val node = shot.node
            assertEquals(Offset(node.sx, node.sy), shot.at(0f))
            assertEquals(Offset(node.ex, node.ey), shot.at(0.55f))
            assertEquals(Offset(if (node.x == 0f) node.x + geo.chipW else node.x, node.y + 48f), shot.at(1f))
            assertEquals(shot.phaseOffset, shot.phase(0f))
        }
        assertTrue(shotNodes(geometry(366f, listOf(work.copy(state = WorkItemState.Failed)))).isEmpty())
    }

    @Test
    fun linksStartOnTheInnerRingAndARunningWorksSatelliteTurnsWithIt() {
        val work = WorkStatusItem(WorkItemKind.Work, "one", "main", "작업", WorkItemState.Running, ago(1))
        val geo = geometry(366f, listOf(work, work.copy(id = "idle", state = WorkItemState.Waiting)))
        val ring = orbitRadius(HUB_R)
        assertTrue("the inner ring ($ring) lies outside the old hub-radius ends ($HUB_R)", ring > HUB_R * 1.5f)
        for (node in geo.nodes) {
            assertEquals(ring, hypot(node.sx - geo.cx, node.sy - geo.cy), 0.01f)
            assertEquals(orbitPoint(geo.cx, geo.cy, HUB_R, node.angle), Offset(node.sx, node.sy))
        }
        val turned = geo.orbiting(1.2f)
        val running = turned.nodes.single { it.item.id == "one" }
        val start = orbitPoint(geo.cx, geo.cy, HUB_R, running.angle + 1.2f)
        assertEquals(start, Offset(running.sx, running.sy))
        assertEquals(start, running.at(0f))
        assertTrue("the satellite moved", hypot(running.sx - geo.nodes[0].sx, running.sy - geo.nodes[0].sy) > 10f)
        assertEquals(Offset(geo.nodes[0].ex, geo.nodes[0].ey), running.at(1f))
        val idle = turned.nodes.single { it.item.id == "idle" }
        assertEquals(Offset(geo.nodes[1].sx, geo.nodes[1].sy), Offset(idle.sx, idle.sy))
        assertEquals(running.sx, shotNodes(turned).single().at(0f).x)
    }

    @Test
    fun incomingReportsRequireAnExistingWorkAndAnIncreasingPublishedSequence() {
        val work = WorkStatusItem(WorkItemKind.Work, "one", "main", "보고", WorkItemState.Completed, ago(1), reported = 10)
        val queued = work.copy(id = "queued")
        val session = work.copy(kind = WorkItemKind.Session, id = "main")
        val previous = WorkStatus(4, listOf(work, queued, session), listOf(null, work, null, null, null, null))
        val next = previous.copy(rev = 5, items = listOf(work.copy(reported = 11), queued.copy(reported = 12), session.copy(reported = 99)),
            slots = listOf(null, work.copy(reported = 11), null, null, null, null))
        assertEquals(IncomingReports(listOf(1), 1), incomingReports(previous, next))
        assertEquals(IncomingReports(), incomingReports(null, next))
        assertEquals(IncomingReports(), incomingReports(previous, previous.copy(rev = 5)))
        assertEquals(IncomingReports(), incomingReports(next, previous.copy(rev = 6)))
        val newWork = work.copy(id = "new", reported = 30)
        assertEquals(IncomingReports(), incomingReports(previous, WorkStatus(5, listOf(newWork, session.copy(reported = 99)))))
    }

    @Test
    fun publishedReportsArriveAtZigWithoutReplayingASnapshot() {
        val work = WorkStatusItem(WorkItemKind.Work, "one", "main", "결제 점검 완료", WorkItemState.Completed, ago(1), reported = 10)
        val queued = work.copy(id = "queued", title = "대기 작업 보고")
        val main = work.copy(kind = WorkItemKind.Session, id = "main", state = WorkItemState.Idle, reported = 0)
        val baseline = WorkStatus(4, listOf(work, queued, main), listOf(work, null, null, null, null, null), queued = 1)
        val status = mutableStateOf<WorkStatus?>(baseline)
        rule.mainClock.autoAdvance = false
        rule.setContent { ZigTheme { ZigApp(UiState(screen = Screen.Chat, page = AppPage.Work, workStatus = status.value), AppActions()) } }
        rule.waitForIdle()
        rule.onNodeWithTag("work-status-incoming").assertDoesNotExist()
        rule.onNodeWithTag("work-status-publisher").assertTextContains("Me").assertTextContains("User")
        rule.onNodeWithTag("work-status-hub").assertIsDisplayed()
        rule.runOnIdle {
            status.value = baseline.copy(rev = 5, items = listOf(work.copy(reported = 11), queued.copy(reported = 12), main),
                slots = listOf(work.copy(reported = 11), null, null, null, null, null))
        }
        rule.mainClock.advanceTimeByFrame()
        rule.waitForIdle()
        rule.mainClock.advanceTimeBy(500)
        rule.onNodeWithTag("work-status-incoming").assertExists()
        shoot("work-status-incoming-390x844")
        rule.mainClock.advanceTimeBy(700)
        rule.onNodeWithTag("work-status-report-flash").assertExists()
        shoot("work-status-hub-flash-390x844")
        rule.mainClock.advanceTimeBy(500)
        rule.onNodeWithTag("work-status-incoming").assertDoesNotExist()
        rule.onNodeWithTag("work-status-report-flash").assertDoesNotExist()
        rule.runOnIdle { status.value = null }
        rule.mainClock.advanceTimeByFrame()
        rule.runOnIdle { status.value = baseline.copy(rev = 1) }
        rule.mainClock.advanceTimeByFrame()
        rule.onNodeWithTag("work-status-incoming").assertDoesNotExist()
        rule.onNodeWithTag("work-status-hub").assertIsDisplayed()
    }

    /** The drawing moves for as long as the main agent answers, so a frame that composes it anew costs all that time. */
    @Test
    fun theMovingPictureComposesNothingOnItsFrames() {
        val work = WorkStatusItem(WorkItemKind.Work, "one", "main", "결제 점검 완료", WorkItemState.Completed, ago(1), reported = 10)
        val main = work.copy(kind = WorkItemKind.Session, id = "main", state = WorkItemState.Running, reported = 0)
        val running = work.copy(state = WorkItemState.Running, reported = 0)
        val status = mutableStateOf<WorkStatus?>(WorkStatus(1, listOf(main)))
        rule.mainClock.autoAdvance = false
        rule.setContent { ZigTheme { ZigApp(UiState(screen = Screen.Chat, page = AppPage.Work, workStatus = status.value), AppActions()) } }
        fun composed() = Recomposer.runningRecomposers.value.sumOf { it.changeCount }
        val boards = listOf("only the main agent works" to status.value, "a work runs as well" to WorkStatus(2, listOf(main, running), listOf(running, null, null, null, null, null)))
        for ((name, board) in boards) {
            rule.runOnIdle { status.value = board }
            // By then the figure has formed and no signal is on its way any more.
            rule.mainClock.advanceTimeBy(4_000)
            rule.waitForIdle()
            val before = composed()
            rule.mainClock.advanceTimeBy(1_000)
            rule.waitForIdle()
            assertEquals(name, before, composed())
        }
    }

    @Test
    fun acceptedUserMessagesSendAChevronFromTheUserToZig() {
        val nonce = mutableStateOf(5L)
        rule.mainClock.autoAdvance = false
        rule.setContent {
            ZigTheme {
                ZigApp(UiState(screen = Screen.Chat, page = AppPage.Work, workStatus = WorkStatus(1, emptyList()), userMessageSignal = nonce.value), AppActions())
            }
        }
        rule.waitForIdle()
        rule.onNodeWithTag("work-status-user-signal").assertDoesNotExist()
        rule.runOnIdle { nonce.value = 6 }
        rule.mainClock.advanceTimeByFrame()
        rule.waitForIdle()
        rule.mainClock.advanceTimeBy(400)
        rule.onNodeWithTag("work-status-user-signal").assertExists()
        shoot("work-status-user-signal-390x844")
        rule.mainClock.advanceTimeBy(600)
        rule.onNodeWithTag("work-status-user-signal-flash").assertExists()
        shoot("work-status-user-signal-flash-390x844")
        rule.mainClock.advanceTimeBy(500)
        rule.onNodeWithTag("work-status-user-signal").assertDoesNotExist()
        rule.onNodeWithTag("work-status-user-signal-flash").assertDoesNotExist()
    }

    @Test
    fun particleHubStatesAtThePhoneWidth() = verifyParticleStates("390x844")

    @Test
    @Config(qualifiers = "w320dp-h640dp-xxhdpi")
    fun particleHubStatesAtTheNarrowWidth() = verifyParticleStates("320x640")

    private fun verifyParticleStates(size: String) {
        val running = WorkStatusItem(WorkItemKind.Work, "r", "main", "로그인 화면 리팩터링", WorkItemState.Running, ago(3))
        val main = WorkStatusItem(WorkItemKind.Session, "main", "main", "main", WorkItemState.Running, ago(0))
        val works = listOf(
            running, running.copy(id = "d", title = "문서 번역", state = WorkItemState.Completed), running.copy(id = "w", title = "STT 지연 조사", state = WorkItemState.Waiting),
            running.copy(id = "i", title = "결제 웹훅 점검", state = WorkItemState.WaitingInput), running.copy(id = "f", title = "릴리스 빌드", state = WorkItemState.Failed),
            running.copy(id = "b", title = "백업 검증", state = WorkItemState.Running),
        )
        val status = mutableStateOf(WorkStatus(1, listOf(main) + works, works, queued = 2))
        rule.mainClock.autoAdvance = false
        rule.setContent {
            ZigTheme { ZigApp(UiState(screen = Screen.Chat, page = AppPage.Work, workStatus = status.value, nickname = "재노스"), AppActions()) }
        }
        rule.mainClock.advanceTimeBy(3000)
        rule.onNodeWithTag("work-status-hub").assertIsDisplayed()
        rule.onNodeWithTag("work-status-publisher").assertTextContains("재노스")
        rule.onNodeWithTag("work-status-more").assertTextEquals("+2 waiting")
        shoot("work-status-particles-working-$size")
        status.value = WorkStatus(2, listOf(main.copy(state = WorkItemState.Idle)) + works.map { it.copy(state = WorkItemState.Completed) },
            works.map { it.copy(state = WorkItemState.Completed) }, queued = 0)
        rule.mainClock.advanceTimeBy(3000)
        shoot("work-status-particles-idle-$size")
    }

    @Test
    fun profileNicknameNamesTheUserCard() {
        val model = model()
        setContent(model)
        model.handleEnvelope(snapshot(1, *items.toTypedArray()))
        rule.onNodeWithTag("status-toggle").performClick()
        rule.onNodeWithTag("work-status-publisher").assertTextContains("Me")
        model.handleEnvelope(parseEnvelope("""{"v":1,"id":"p","ts":"2026-10-03T00:00:00.000Z","conv":"*","type":"profile.updated","data":{"nickname":"재노스"}}""")!!)
        rule.onNodeWithTag("work-status-publisher").assertTextContains("재노스")
    }

    @Test
    fun iconSamplingKeepsOpaquePixelsCentredInAUnitSquare() {
        val clear = 0x00FFFFFF
        val white = 0xFFFFFFFF.toInt()
        val cloud = sampleIcon(intArrayOf(white, clear, clear, white), 2, 2)
        assertEquals(4, cloud.count)
        for (i in 0 until cloud.count) {
            assertTrue(cloud.home[i * 2] in -0.5f..0.5f && cloud.home[i * 2 + 1] in -0.5f..0.5f)
            assertEquals(1f, cloud.lum[i], 0.01f)
        }
    }

    @Test
    fun theHubStopsMovingWhenMainRestsAndSettlesForReducedMotion() {
        val motion = HubMotion()
        repeat(200) { motion.step(0.05f, working = true) }
        assertTrue(motion.moving(working = true))
        val spin = motion.spin
        repeat(200) { motion.step(0.05f, working = false) }
        assertTrue("an idle, formed hub stops its loop", !motion.moving(working = false))
        val rest = motion.spin
        motion.step(0.05f, working = false)
        assertEquals(rest, motion.spin, 0f)
        assertTrue(spin > 0f)
        val reduced = HubMotion()
        reduced.settle(working = true)
        assertEquals(1f, reduced.form, 0f)
        assertEquals(1f, reduced.live, 0f)
    }

    @Test
    fun childrenWaitingReasonIsShownOnTheCardAndCaption() {
        val model = model()
        setContent(model)
        val waiting = item("work", "children", "통합 작업", "waiting", 1).dropLast(1) + ""","waitingFor":"children"}"""
        model.handleEnvelope(snapshot(1, waiting))
        rule.onNodeWithTag("status-toggle").performClick()
        rule.onNodeWithTag("work-status-chip", useUnmergedTree = true).assertTextEquals("Waiting for sub-works")
        rule.onNodeWithTag("work-status-caption").assertTextContains("통합 작업 · Waiting for sub-works", substring = true)
    }

    /** Bug 931: another work took over the rest. The label says so, and the gateway's note is the reason in the hold bubble. */
    @Test
    fun aWorkWhoseRestAnotherWorkTookOverSaysSoInBothLanguages() {
        val model = model()
        val ui = mutableStateOf(model.ui.value)
        rule.setContent { ZigTheme { ZigApp(ui.value, AppActions()) } }
        for ((rev, expected) in listOf(
            Triple(UiLanguage.EN, "Waiting on work", "Another work took over the rest: Tour bundle"),
            Triple(UiLanguage.KO, "다른 작업 대기", "남은 일을 다른 작업이 맡았습니다: 투어 묶음"),
        ).withIndex()) {
            val (lang, label, note) = expected
            val waiting = item("work", "handed", "통합 작업", "waiting", 1).dropLast(1) + ""","waitingFor":"work","note":"$note"}"""
            // The model takes one snapshot; the list changes after it by frames.
            model.handleEnvelope(if (rev == 0) snapshot(1, waiting) else frame(2, waiting))
            ui.value = model.ui.value.copy(page = AppPage.Work, uiLanguage = lang)
            rule.onNodeWithTag("work-status-chip", useUnmergedTree = true).assertTextEquals(label).assertIsDisplayed()
            assertTrue("the label '$label' is not cut: ${describe(label)}", !overflows(label))
            rule.onNodeWithTag("work-status-caption").assertTextContains("통합 작업 · $label", substring = true)
            val card = rule.onNodeWithTag("work-status-item")
            card.performTouchInput { longClick() }
            rule.onNodeWithTag("work-status-note", useUnmergedTree = true).assertTextEquals(note).assertIsDisplayed()
            shoot("work-status-waiting-on-work-${lang.wire}")
            card.performTouchInput { longClick() }
        }
    }

    @Test
    fun aWorkOpenAfterItsLastInstructionSaysThatItWaitsForTheNextOneInEnglish() =
        verifyInstructionWait(UiLanguage.EN, "Report: Finished step 1 of the payment screen")

    @Test
    fun aWorkOpenAfterItsLastInstructionSaysThatItWaitsForTheNextOneInKorean() =
        verifyInstructionWait(UiLanguage.KO, "보고: 결제 화면 1단계를 끝냈습니다")

    /**
     * Bug 767: the feed's `waitingFor: "instruction"` keeps the plain waiting word and puts the app's own text first in the reason
     * line; [report] stands for the watcher's line. A reason the app does not know keeps its card and reads as a plain wait.
     */
    private fun verifyInstructionWait(lang: UiLanguage, report: String) {
        val model = model()
        fun waiting(id: String, title: String, minutes: Long, extra: String) = item("work", id, title, "waiting", minutes).dropLast(1) + extra
        model.handleEnvelope(snapshot(
            1,
            waiting("open", "결제 화면", 5, ""","waitingFor":"instruction"}"""),
            waiting("reported", "앱 링크", 9, ""","waitingFor":"instruction","note":"$report"}"""),
            waiting("newer", "백업 검증", 12, ""","waitingFor":"review","note":"$report"}"""),
            waiting("plain", "문서 번역", 20, ""","waitingFor":7}"""),
            waiting("children", "통합 작업", 30, ""","waitingFor":"children"}"""),
        ))
        assertEquals("the app keeps only the reasons it can say", listOf("instruction", "instruction", null, null, "children"),
            model.ui.value.workStatus!!.slots.take(5).map { it?.waitingFor })
        rule.setContent { ZigTheme { ZigApp(model.ui.value.copy(page = AppPage.Work, uiLanguage = lang), AppActions()) } }
        val word = I18n.t(WorkStatusUiStrings, "workstate.Waiting", lang)
        val line = I18n.t(WorkStatusUiStrings, "ws.waitingForInstruction", lang)
        val chips = rule.onAllNodesWithTag("work-status-chip", useUnmergedTree = true)
        chips.assertCountEquals(5)
        for (index in 0..3) chips[index].assertTextEquals(word).assertIsDisplayed()
        chips[4].assertTextEquals(I18n.t(WorkStatusUiStrings, "workstate.children", lang)).assertIsDisplayed()
        rule.onNodeWithTag("work-status-caption").assertTextContains("결제 화면 · $word", substring = true)
        shoot("work-status-instruction-${lang.wire}")
        val cards = rule.onAllNodesWithTag("work-status-item")
        for ((index, reason) in listOf(line, "$line · $report", report, null).withIndex()) {
            cards[index].assert(
                if (reason == null) SemanticsMatcher.keyNotDefined(SemanticsProperties.ContentDescription)
                else SemanticsMatcher.expectValue(SemanticsProperties.ContentDescription, listOf(reason)),
            )
            cards[index].performTouchInput { longClick() }
            val note = rule.onNodeWithTag("work-status-note", useUnmergedTree = true)
            if (reason == null) {
                rule.onNodeWithTag("work-status-name").assertExists()
                note.assertDoesNotExist()
            } else {
                note.assertTextEquals(reason).assertIsDisplayed()
                val bubble = rule.onNodeWithTag("work-status-name").getBoundsInRoot()
                val noteBounds = note.getBoundsInRoot()
                val drawing = rule.onNodeWithTag("work-status-diagram").getBoundsInRoot()
                assertTrue("the detail stays inside the drawing", bubble.left >= drawing.left && bubble.right <= drawing.right &&
                    bubble.top >= drawing.top && bubble.bottom <= drawing.bottom)
                assertTrue("the reason line stays inside the detail", noteBounds.left >= bubble.left && noteBounds.right <= bubble.right &&
                    noteBounds.top >= bubble.top && noteBounds.bottom <= bubble.bottom)
                shoot("work-status-instruction-${lang.wire}-note-${index + 1}")
            }
            // A second long press on the same card closes its detail, so the next card is free of it.
            cards[index].performTouchInput { longClick() }
            rule.onNodeWithTag("work-status-name").assertDoesNotExist()
        }
    }


    private fun clipboardText(): String? =
        rule.activity.getSystemService(ClipboardManager::class.java).primaryClip?.getItemAt(0)?.text?.toString()

    private fun showSlots(vararg slots: WorkStatusItem?, dismissed: MutableList<String> = mutableListOf()) {
        val board = List(6) { slots.getOrNull(it) }
        rule.mainClock.autoAdvance = false
        rule.setContent {
            ZigTheme {
                ZigApp(UiState(screen = Screen.Chat, page = AppPage.Work, workStatus = WorkStatus(1, board.filterNotNull(), board)),
                    AppActions(dismissWorkSlot = { dismissed.add(it) }))
            }
        }
        rule.mainClock.advanceTimeBy(240)
    }

    @Test
    fun theNameBubbleHasAnIdCopyButtonThatCopiesTheFullWorkId() {
        val id = "3737b255-a03f-45da-89c0-2c289697377a"
        val running = WorkStatusItem(WorkItemKind.Work, id, "main", "로그인 화면 리팩터링", WorkItemState.Running, ago(3))
        showSlots(running)
        rule.onNodeWithTag("work-status-copy-id").assertDoesNotExist()
        rule.onAllNodesWithTag("work-status-item")[0].performTouchInput { longClick() }
        rule.onNodeWithTag("work-status-name").assertTextEquals(running.title)
        val button = rule.onNodeWithTag("work-status-copy-id")
        button.assertTextEquals("Copy ID").assert(SemanticsMatcher.expectValue(SemanticsProperties.Role, Role.Button))
        assertEquals("TalkBack reads the copy as an action", "Copy work ID", button.fetchSemanticsNode().config[SemanticsActions.OnClick].label)
        assertNull(clipboardText())
        button.performClick()
        rule.mainClock.advanceTimeByFrame()
        rule.waitForIdle()
        assertEquals(id, clipboardText())
        // Bug 84: Android 13+ shows its own "copied" notice; the app adds none.
        assertEquals(0, ShadowToast.shownToastCount())
        rule.onNodeWithTag("work-status-name").assertExists()
        shoot("work-status-copy-id-390x844")
    }

    @Test
    fun belowAndroid13TheIdCopyAlsoShowsTheAppNotice() {
        val sdk = android.os.Build.VERSION.SDK_INT
        org.robolectric.util.ReflectionHelpers.setStaticField(android.os.Build.VERSION::class.java, "SDK_INT", android.os.Build.VERSION_CODES.S_V2)
        try {
            showSlots(WorkStatusItem(WorkItemKind.Work, "old-id", "main", "문서 번역", WorkItemState.Running, ago(2)))
            rule.onAllNodesWithTag("work-status-item")[0].performTouchInput { longClick() }
            rule.onNodeWithTag("work-status-copy-id").performClick()
            rule.mainClock.advanceTimeByFrame()
            rule.waitForIdle()
            assertEquals("old-id", clipboardText())
            assertEquals(workIdCopied(), ShadowToast.getTextOfLatestToast())
        } finally {
            org.robolectric.util.ReflectionHelpers.setStaticField(android.os.Build.VERSION::class.java, "SDK_INT", sdk)
        }
    }

    @Test
    fun copyingAFinishedWorksIdNeitherClearsItsSlotNorClosesTheBubble() {
        val done = WorkStatusItem(WorkItemKind.Work, "done-id", "main", "문서 번역", WorkItemState.Completed, ago(9))
        val dismissed = mutableListOf<String>()
        showSlots(done, dismissed = dismissed)
        rule.onNodeWithText("9 min ago · Tap to clear", useUnmergedTree = true).assertIsDisplayed()
        rule.onAllNodesWithTag("work-status-item")[0].performTouchInput { longClick() }
        rule.onNodeWithTag("work-status-copy-id").performClick()
        rule.mainClock.advanceTimeByFrame()
        rule.waitForIdle()
        assertEquals("done-id", clipboardText())
        assertTrue("copying never clears the slot", dismissed.isEmpty())
        rule.onNodeWithTag("work-status-name").assertExists()
        rule.onAllNodesWithTag("work-status-item")[0].performClick()
        assertEquals("a tap still clears a finished slot", listOf("done-id"), dismissed)
    }

    /** The panel of a gateway with work chat ([talks]) or without it, with [works] in its first slots. */
    private fun showPanel(
        vararg works: WorkStatusItem, talks: Boolean, lang: UiLanguage = UiLanguage.EN,
        opened: MutableList<String> = mutableListOf(), dismissed: MutableList<String> = mutableListOf(),
    ) {
        val slots = List(6) { works.getOrNull(it) }
        rule.mainClock.autoAdvance = false
        rule.setContent {
            CompositionLocalProvider(LocalUiLanguage provides lang) {
                ZigTheme { WorkStatusPanel(WorkStatus(1, works.toList(), slots), onDismiss = { dismissed.add(it) }, onOpen = { opened.add(it) }, talks = talks) }
            }
        }
        rule.mainClock.advanceTimeBy(240)
    }

    private fun stateWork(state: WorkItemState, minutes: Long = 9) =
        WorkStatusItem(WorkItemKind.Work, state.name, "main", "문서 번역", state, ago(minutes))

    private fun settle() {
        rule.mainClock.advanceTimeByFrame()
        rule.waitForIdle()
    }

    @Test
    fun withWorkChatAPressOpensTheWorkInEveryStateAndNeverEmptiesItsSlot() {
        val states = listOf(WorkItemState.Completed, WorkItemState.Cancelled, WorkItemState.Running, WorkItemState.Failed)
        val opened = mutableListOf<String>()
        val dismissed = mutableListOf<String>()
        showPanel(*states.map { stateWork(it) }.toTypedArray(), talks = true, opened = opened, dismissed = dismissed)
        val cards = rule.onAllNodesWithTag("work-status-item")
        for (index in states.indices) {
            val config = cards[index].fetchSemanticsNode().config
            assertEquals("Open conversation", config[SemanticsActions.OnClick].label)
            assertEquals("Show name", config[SemanticsActions.OnLongClick].label)
            cards[index].performClick()
            settle()
        }
        assertEquals(states.map { it.name }, opened)
        assertTrue("a press never empties a slot: $dismissed", dismissed.isEmpty())
    }

    @Test
    fun theBubbleOfACompletedCardEmptiesItsSlot() = verifyClearButton(WorkItemState.Completed, UiLanguage.EN, "Empty the slot", "work-status-clear-bubble-390x844")

    @Test
    fun theBubbleOfACancelledCardEmptiesItsSlot() = verifyClearButton(WorkItemState.Cancelled, UiLanguage.KO, "칸 비우기", "work-status-clear-bubble-ko-390x844")

    private fun verifyClearButton(state: WorkItemState, lang: UiLanguage, word: String, shot: String) {
        val opened = mutableListOf<String>()
        val dismissed = mutableListOf<String>()
        showPanel(stateWork(state), talks = true, lang = lang, opened = opened, dismissed = dismissed)
        rule.onNodeWithTag("work-status-clear").assertDoesNotExist()
        rule.onAllNodesWithTag("work-status-item")[0].performTouchInput { longClick() }
        settle()
        val button = rule.onNodeWithTag("work-status-clear")
        button.assertIsDisplayed().assertTextEquals(word).assert(SemanticsMatcher.expectValue(SemanticsProperties.Role, Role.Button))
        val copy = rule.onNodeWithTag("work-status-copy-id").getBoundsInRoot()
        val clear = button.getBoundsInRoot()
        assertTrue("the button $clear stands beside Copy ID $copy", clear.left >= copy.right && clear.top == copy.top && clear.bottom == copy.bottom)
        assertTrue("the button $clear stays inside the bubble", clear.right <= rule.onNodeWithTag("work-status-name").getBoundsInRoot().right)
        shoot(shot)
        button.performClick()
        settle()
        assertEquals(listOf(state.name), dismissed)
        assertTrue("emptying a slot opens nothing: $opened", opened.isEmpty())
        rule.onNodeWithTag("work-status-name").assertDoesNotExist()
    }

    @Test
    fun theBubbleOfARunningOrFailedCardHasNoClearButton() {
        showPanel(stateWork(WorkItemState.Running), stateWork(WorkItemState.Failed), talks = true)
        for (index in 0..1) {
            rule.onAllNodesWithTag("work-status-item")[index].performTouchInput { longClick() }
            settle()
            rule.onNodeWithTag("work-status-copy-id").assertExists()
            rule.onNodeWithTag("work-status-clear").assertDoesNotExist()
            rule.onNodeWithTag("work-status-name").performClick()
            settle()
        }
    }

    @Test
    fun withoutWorkChatAPressStillEmptiesAFinishedSlotAndTheBubbleHasNoButtonForIt() {
        val opened = mutableListOf<String>()
        val dismissed = mutableListOf<String>()
        showPanel(stateWork(WorkItemState.Completed), stateWork(WorkItemState.Running), talks = false, opened = opened, dismissed = dismissed)
        val cards = rule.onAllNodesWithTag("work-status-item")
        assertEquals("Clear slot", cards[0].fetchSemanticsNode().config[SemanticsActions.OnClick].label)
        cards[0].performTouchInput { longClick() }
        settle()
        rule.onNodeWithTag("work-status-copy-id").assertExists()
        rule.onNodeWithTag("work-status-clear").assertDoesNotExist()
        cards[0].performClick()
        cards[1].performClick()
        settle()
        assertEquals(listOf("Completed"), dismissed)
        assertEquals(listOf("Running"), opened)
    }

    @Test
    fun withWorkChatAFinishedCardSaysItsTimeAndNothingOfEmptyingItsSlot() {
        showPanel(stateWork(WorkItemState.Completed), talks = true)
        rule.onNodeWithText("9 min ago").assertExists()
        rule.onNodeWithText("Tap to clear", substring = true).assertDoesNotExist()
    }
}

/**
 * Whether the text is cut short: more lines than allowed (ellipsized) or a line drawn past the text's own width.
 * [TextLayoutResult.didOverflowWidth] is not used, and so neither is hasVisualOverflow: it compares the text with the widest it was
 * allowed to be, so it reports true for a line that ends well inside its box.
 */
internal fun TextLayoutResult.isCutShort(): Boolean =
    didOverflowHeight || (0 until lineCount).any { line -> isLineEllipsized(line) || getLineRight(line) > size.width + 1f }
