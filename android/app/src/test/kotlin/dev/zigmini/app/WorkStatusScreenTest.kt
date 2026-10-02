package dev.zigmini.app

import android.graphics.Bitmap
import android.graphics.Canvas
import androidx.activity.ComponentActivity
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.assert
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertIsNotSelected
import androidx.compose.ui.test.assertIsSelected
import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.assertTextContains
import androidx.compose.ui.test.assertTextEquals
import androidx.compose.ui.test.getBoundsInRoot
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import dev.zigmini.app.ui.AppActions
import dev.zigmini.app.ui.ZigApp
import dev.zigmini.app.ui.ZigTheme
import dev.zigmini.core.ChatState
import dev.zigmini.core.DecisionsPage
import dev.zigmini.core.GatewaySocket
import dev.zigmini.core.WorkItemState
import dev.zigmini.core.parseEnvelope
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
    @get:Rule val rule = createAndroidComposeRule<ComponentActivity>()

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

    private fun setContent(model: AppModel) = rule.setContent {
        ZigTheme {
            val state by model.ui.collectAsState()
            ZigApp(state, AppActions(setStatusOpen = model::setStatusOpen))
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
    fun tappingZigSwapsTheChatForTheWorkStatusLikeATabAndBackReturns() {
        val model = model()
        setContent(model)
        model.handleEnvelope(snapshot(1, *items.toTypedArray()))
        rule.onNodeWithTag("input").assertIsDisplayed()
        val toggle = rule.onNodeWithTag("status-toggle")
            .assert(SemanticsMatcher.expectValue(SemanticsProperties.ContentDescription, listOf("작업 상태 보기")))
            .assertIsNotSelected()

        toggle.performClick()
        rule.onNodeWithTag("work-status").assertIsDisplayed()
        rule.onNodeWithTag("input").assertDoesNotExist()
        rule.onNodeWithTag("head-avatar").assertIsDisplayed()
        rule.onNodeWithTag("status-toggle")
            .assert(SemanticsMatcher.expectValue(SemanticsProperties.ContentDescription, listOf("채팅으로 돌아가기")))
            .assertIsSelected()
        rule.onNodeWithText("로그인 화면 리팩터링").assertIsDisplayed()
        rule.onNodeWithTag("work-status-running").assertTextContains("2").assertTextContains("진행 중")
        rule.onNodeWithTag("work-status-publisher").assertTextContains("MAIN")

        rule.runOnUiThread { rule.activity.onBackPressedDispatcher.onBackPressed() }
        rule.onNodeWithTag("work-status").assertDoesNotExist()
        rule.onNodeWithTag("input").assertIsDisplayed()

        rule.onNodeWithTag("status-toggle").performClick()
        rule.onNodeWithTag("work-status").assertIsDisplayed()
        rule.onNodeWithTag("status-toggle").performClick()
        rule.onNodeWithTag("input").assertIsDisplayed()
    }

    @Test
    fun beforeTheSnapshotAndOfflineTheScreenSaysItIsChecking() {
        val model = model()
        setContent(model)
        rule.onNodeWithTag("status-toggle").performClick()
        rule.onNodeWithTag("work-status-caption").assertTextEquals("작업 상태를 확인하는 중입니다.")
        model.handleEnvelope(snapshot(1))
        rule.onNodeWithTag("work-status-caption").assertTextEquals("지금 하고 있는 작업이 없습니다.")
        rule.onAllNodesWithTag("work-status-item").assertCountEquals(0)
        shoot("work-status-empty")
    }

    @Test
    fun theStatusScreenIsReadableOnThePhone() = verifyStatusScreen("work-status-390x844")

    @Test
    @Config(qualifiers = "w720dp-h900dp-xxhdpi")
    fun theStatusScreenIsReadableOnTheUnfoldedScreen() = verifyStatusScreen("work-status-720x900")

    @Test
    @Config(qualifiers = "w390dp-h460dp-xxhdpi")
    fun theStatusScreenIsReadableAboveTheKeyboard() = verifyStatusScreen("work-status-keyboard")

    /** Every state chip says what it means in text; chips stay inside the drawing without overlapping, below the header. */
    private fun verifyStatusScreen(shot: String) {
        val model = model()
        setContent(model)
        model.handleEnvelope(snapshot(1, *items.toTypedArray()))
        shoot("$shot-chat")
        rule.onNodeWithTag("status-toggle").performClick()
        rule.waitForIdle()
        val root = rule.onNodeWithTag("work-status").getBoundsInRoot()
        val header = rule.onNodeWithTag("tts").getBoundsInRoot().bottom
        assertTrue("the list ($root) starts below the header ($header)", root.top >= header)
        val drawing = rule.onNodeWithTag("work-status-diagram").fetchSemanticsNode().boundsInRoot
        val rows = rule.onAllNodesWithTag("work-status-item").fetchSemanticsNodes().map { it.boundsInRoot }
        assertEquals("every node except the publisher becomes a chip", items.size - 1, rows.size)
        for ((i, bounds) in rows.withIndex()) {
            assertTrue("chip $bounds stays inside the drawing $drawing", bounds.left >= drawing.left - 1f && bounds.right <= drawing.right + 1f &&
                bounds.top >= drawing.top - 1f && bounds.bottom <= drawing.bottom + 1f)
            assertTrue("chip $bounds stays within the screen width", bounds.left >= 0f && bounds.right <= rule.activity.window.decorView.width + 1f)
            for (other in rows.drop(i + 1)) assertTrue("chips $bounds and $other do not overlap", !bounds.overlaps(other))
        }
        val chips = rule.onAllNodesWithTag("work-status-chip").fetchSemanticsNodes()
            .map { it.config[SemanticsProperties.Text].joinToString("") { text -> text.text } }
        assertTrue("chips are text labels: $chips", chips.isNotEmpty() && chips.all { it.isNotBlank() })
        assertEquals("진행 중", chips.first())
        rule.onNodeWithTag("work-status-caption").assertTextContains("로그인 화면 리팩터링 · 진행 중 · 3분 전")
        shoot(shot)
    }

}
