package dev.zigmini.app

import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.view.Gravity
import android.view.WindowManager
import android.view.inspector.WindowInspector
import androidx.activity.ComponentActivity
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertIsNotDisplayed
import androidx.compose.ui.test.assertTextEquals
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onChildren
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import dev.zigmini.app.ui.AppActions
import dev.zigmini.app.ui.ZigApp
import dev.zigmini.app.ui.ZigTheme
import dev.zigmini.core.ActivityState
import dev.zigmini.core.ChatState
import dev.zigmini.core.ConversationActivity
import dev.zigmini.core.DecisionsPage
import dev.zigmini.core.ForcePreview
import dev.zigmini.core.GatewayJson
import dev.zigmini.core.GatewaySocket
import dev.zigmini.core.ModelChoice
import dev.zigmini.core.ModelInfo
import dev.zigmini.core.SessionForce
import dev.zigmini.core.UiLanguage
import dev.zigmini.core.forcePreviewOf
import dev.zigmini.core.parseEnvelope
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import java.io.File
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter

/** A turn is running; one subtask moves over; two eval cells and one tool call stop; a goal and two todo items are open. */
private const val SAMPLE = """{"available":true,"reason":null,"scheduled":null,"turnRunning":true,"dialogs":0,"questions":0,"waitMs":300000,
"carry":{"works":2,"decisions":1,"goal":{"objective":"릴리스 노트 초안을 끝낸다","status":"active"},
"todos":[{"phase":"Draft","content":"변경 목록 정리","status":"in_progress"},{"phase":"Draft","content":"검토 요청","status":"pending"}],
"children":[{"id":"st_01","label":"문서 조사","startedAt":"2026-12-18T01:00:00.000Z"}]},
"cut":{"cells":[{"id":"cell-1","label":"build watch"},{"id":"cell-2"}],"terminals":[],"monitors":[],
"tools":[{"id":"call-1","name":"web_search","args":"{\"query\":\"notes\"}"}],"inProcess":[],"other":[]},
"unknown":[]}"""

/** Every line the dialog has, with a goal of several rows: more than a narrow phone shows at once. */
private const val LONG = """{"available":true,"reason":null,"scheduled":{"requestedAt":"2026-12-18T01:05:00.000Z","waitUntil":null},"turnRunning":true,
"dialogs":1,"questions":2,"waitMs":300000,
"carry":{"works":3,"decisions":2,"goal":{"objective":"릴리스 노트 초안을 끝내고, 바뀐 화면마다 캡처를 붙이고, 검토 의견을 모두 반영한 다음 운영자에게 최종본을 보낸다. 중간에 막히면 원인을 기록하고 다음 항목으로 넘어간다. 남은 항목은 다음 세션에서 이어서 한다.","status":"active"},
"todos":[{"phase":"Draft","content":"a","status":"pending"},{"phase":"Draft","content":"b","status":"pending"},{"phase":"Review","content":"c","status":"pending"}],
"children":[{"id":"st_01","label":"문서 조사"},{"id":"st_02","label":"화면 캡처"},{"id":"st_03","label":"번역 검토"},{"id":"st_04","label":"링크 확인"}]},
"cut":{"cells":[{"id":"cell-1","label":"build watch"},{"id":"cell-2"},{"id":"cell-3"},{"id":"cell-4"}],"terminals":[{"id":"bash-1","label":"dev server"}],
"monitors":[{"id":"mon-1","label":"ci"},{"id":"mon-2"}],"tools":[{"id":"call-1","name":"web_search","args":"{}"},{"id":"call-2","name":"read","args":"{}"}],
"inProcess":[{"id":"task-1","label":"요약"}],"other":[{"id":"bg-1"}]},
"unknown":["terminals"]}"""

private val SAMPLE_LINES = listOf(
    "화면 기록은 그대로 남습니다. 새 세션은 인계 메모를 받고 일을 이어서 합니다.",
    "언제 바꾸나요",
    "지금 차례가 진행 중입니다. 이 차례가 끝나면 바로 바꿉니다.",
    "새 세션으로 넘어가는 것",
    "최근 대화 일부",
    "열린 작업 2개",
    "열린 결정 1개",
    "끝나지 않은 목표: 릴리스 노트 초안을 끝낸다",
    "끝나지 않은 할 일 2개",
    "계속 도는 하위 작업 1개(새 세션에 다시 연결): 문서 조사",
    "이전 세션이 닫힐 때 멈추는 것",
    "eval 셀 2개: build watch, cell-2",
    "결과 없는 도구 호출 1개: web_search",
    "게이트웨이는 이 일들이 끝나기를 최대 5분 기다린 뒤 이전 세션을 닫습니다.",
)

private const val PREVIEW_FRAME = """{"type":"conversation.force.preview","conv":"main"}"""
private const val FORCE_FRAME = """{"type":"conversation.rotate","conv":"main","force":true}"""

/**
 * Forced new session on the chat screen (plan force-rotate-6f7ef2d9): the model menu's entry, the confirm dialog and the
 * status line, rendered in Korean to build/screenshots/force-session-*.png.
 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], qualifiers = "w390dp-h844dp-xxhdpi")
class ForceSessionScreenTest {
    @get:Rule val rule = createAndroidComposeRule<ComponentActivity>()

    private val current = ModelChoice("fixture", "a", "Model A")

    private fun stored(seq: Int, type: String, data: String) =
        parseEnvelope("""{"v":1,"id":"e$seq","seq":$seq,"ts":"2026-12-18T01:00:00.000Z","conv":"main","type":"$type","data":$data}""")!!

    private val history = listOf(
        stored(1, "message.user", """{"text":"릴리스 노트 초안을 써 주세요.","trust":"owner"}"""),
        stored(2, "message.final", """{"itemId":"m2","text":"변경 목록을 모으고 있습니다. 끝나면 초안을 보여 드리겠습니다."}"""),
        stored(3, "turn.started", "{}"),
    )

    private fun chat(conv: String = "main", lang: UiLanguage = UiLanguage.KO, request: ForceRequest? = null, status: SessionForce? = null) = UiState(
        screen = Screen.Chat, connection = GatewaySocket.State.OPEN, uiLanguage = lang,
        chat = if (conv == "main") ChatState(omo = "ready", lang = lang).withHistory(history) else ChatState(conv = conv, omo = "ready", lang = lang),
        activity = ConversationActivity(main = true, works = 0, state = ActivityState.Busy, rev = 1),
        models = ModelInfo(current = current, options = listOf(current, ModelChoice("fixture", "b", "Model B"))),
        forceRequest = request, forceStatus = status,
    )

    private fun show(state: UiState, actions: AppActions = AppActions()) = rule.setContent { ZigTheme { ZigApp(state, actions) } }

    /** The real AppModel behind the screen; only the socket frame is replaced, so each tap runs the model's own rules. */
    private inner class Live(initial: UiState) {
        val frames = mutableListOf<String>()
        val model = AppModel(
            rule.activity.application,
            AppModelTestHooks(initialState = initial, sendFrame = { frames += it; true }, decisions = { _, _ -> DecisionsPage() }, answerDecision = { _, _ -> null }),
        )
        private val actions = AppActions(
            openForceSession = model::openForceSession, confirmForceSession = model::confirmForceSession, closeForceSession = model::closeForceSession,
        )

        fun show() = rule.setContent {
            ZigTheme {
                val state by model.ui.collectAsState()
                ZigApp(state, actions)
            }
        }

        fun receive(type: String, data: String) {
            model.handleEnvelope(parseEnvelope("""{"v":1,"id":"f","ts":"2026-12-18T01:05:00.000Z","conv":"main","type":"$type","data":$data}""")!!)
            rule.waitForIdle()
        }
    }

    private fun dialogLines(): List<String> = rule.onNodeWithTag("force-session-text").onChildren().fetchSemanticsNodes()
        .map { node -> node.config[SemanticsProperties.Text].joinToString("") { it.text } }

    private fun clock(iso: String) = DateTimeFormatter.ofPattern("HH:mm").withZone(ZoneId.systemDefault()).format(Instant.parse(iso))

    /** The activity with its other windows (the menu popup, the dialog) drawn over it where the window manager places them. */
    private fun capture(name: String) {
        rule.waitForIdle()
        val base = rule.activity.window.decorView
        val bitmap = Bitmap.createBitmap(base.width, base.height, Bitmap.Config.ARGB_8888)
        val canvas = Canvas(bitmap)
        base.draw(canvas)
        for (view in WindowInspector.getGlobalWindowViews()) {
            if (view === base || view.width == 0 || view.height == 0) continue
            val params = view.layoutParams as WindowManager.LayoutParams
            val anchored = (params.gravity and Gravity.VERTICAL_GRAVITY_MASK) == Gravity.TOP
            canvas.save()
            if (anchored) {
                canvas.translate(params.x.toFloat(), params.y.toFloat())
            } else {
                canvas.drawColor(Color.argb(0x99, 0, 0, 0))
                canvas.translate((base.width - view.width) / 2f, (base.height - view.height) / 2f)
            }
            view.draw(canvas)
            canvas.restore()
        }
        val file = File("build/screenshots/$name.png")
        file.parentFile!!.mkdirs()
        file.outputStream().use { bitmap.compress(Bitmap.CompressFormat.PNG, 100, it) }
    }

    @Test
    fun theMenuEntryOpensTheDialogAndItsConfirmButtonSendsTheForceFrame() {
        val live = Live(chat())
        live.show()
        rule.onNodeWithTag("force-session").assertDoesNotExist()
        rule.onNodeWithTag("model-picker").performClick()
        rule.onNodeWithTag("force-session").assertIsDisplayed().assertTextEquals("강제 새 세션")
        capture("force-session-entry-ko-390")
        rule.onNodeWithTag("force-session").performClick()
        assertEquals(listOf(PREVIEW_FRAME), live.frames)
        rule.onNodeWithTag("force-session").assertDoesNotExist()
        assertEquals("until the gateway answers the dialog only waits", listOf("불러오는 중…"), dialogLines())
        rule.onNodeWithTag("force-session-confirm").assertDoesNotExist()
        rule.onNodeWithTag("force-session-cancel").assertIsDisplayed()
        capture("force-session-loading-ko-390")
        live.receive("conversation.force.preview", SAMPLE)
        rule.onNodeWithText("강제 새 세션").assertIsDisplayed()
        assertEquals(SAMPLE_LINES, dialogLines())
        rule.onNodeWithTag("force-session-confirm").assertIsDisplayed().assertTextEquals("강제 교체")
        rule.onNodeWithTag("force-session-cancel").assertIsDisplayed().assertTextEquals("취소")
        capture("force-session-dialog-ko-390")
        rule.onNodeWithTag("force-session-confirm").performClick()
        assertEquals(listOf(PREVIEW_FRAME, FORCE_FRAME), live.frames)
        rule.onNodeWithTag("force-session-text").assertDoesNotExist()
    }

    @Test
    fun cancelClosesTheDialogAndSendsNoForceFrame() {
        val live = Live(chat())
        live.show()
        rule.onNodeWithTag("model-picker").performClick()
        rule.onNodeWithTag("force-session").performClick()
        live.receive("conversation.force.preview", SAMPLE)
        rule.onNodeWithTag("force-session-cancel").performClick()
        rule.onNodeWithTag("force-session-text").assertDoesNotExist()
        assertEquals(listOf(PREVIEW_FRAME), live.frames)
    }

    @Test
    fun anUnavailablePreviewShowsOnlyItsReasonAndCancel() {
        var closed = 0
        show(chat(request = ForceRequest("main", ForcePreview(reason = "maintenance"))), AppActions(closeForceSession = { closed++ }))
        assertEquals(listOf("업데이트나 유지보수가 진행 중입니다. 잠시 뒤 다시 시도하세요."), dialogLines())
        rule.onNodeWithTag("force-session-confirm").assertDoesNotExist()
        capture("force-session-unavailable-ko-390")
        rule.onNodeWithTag("force-session-cancel").assertTextEquals("취소").performClick()
        assertEquals(1, closed)
    }

    @Test
    fun aConversationThatIsNotMainHasNoEntry() {
        show(chat(conv = "c-agent"))
        rule.onNodeWithTag("model-picker").performClick()
        rule.onAllNodesWithTag("model-option").assertCountEquals(2)
        rule.onNodeWithTag("force-session").assertDoesNotExist()
    }

    @Test
    fun theEntryAndTheDialogFollowTheUiLanguage() {
        val live = Live(chat(lang = UiLanguage.EN))
        live.show()
        rule.onNodeWithTag("model-picker").performClick()
        rule.onNodeWithTag("force-session").assertTextEquals("Force a new session").performClick()
        live.receive("conversation.force.preview", SAMPLE)
        assertEquals("The transcript on screen stays. The new session gets a handoff note and continues the work.", dialogLines().first())
        rule.onNodeWithTag("force-session-confirm").assertTextEquals("Force change")
        rule.onNodeWithTag("force-session-cancel").assertTextEquals("Cancel")
        capture("force-session-dialog-en-390")
    }

    @Test
    fun theStatusLineFollowsTheLiveSessionForceFrames() {
        val live = Live(chat())
        live.show()
        rule.onNodeWithTag("force-session-status").assertDoesNotExist()
        live.receive("session.force", """{"state":"scheduled","requestedAt":"2026-12-18T01:05:00.000Z"}""")
        rule.onNodeWithTag("force-session-status").assertIsDisplayed().assertTextEquals("강제 교체 예약됨")
        live.receive("session.force", """{"state":"waiting","requestedAt":"2026-12-18T01:05:00.000Z","waitUntil":"2026-12-18T01:10:00.000Z","waiting":["cell-1"]}""")
        rule.onNodeWithTag("force-session-status").assertIsDisplayed()
            .assertTextEquals("강제 교체: 백그라운드 작업을 기다리는 중(${clock("2026-12-18T01:10:00.000Z")}까지)")
        capture("force-session-status-ko-390")
        live.receive("session.force", """{"state":"done","requestedAt":"2026-12-18T01:05:00.000Z"}""")
        rule.onNodeWithTag("force-session-status").assertDoesNotExist()
    }

    @Test
    @Config(qualifiers = "w320dp-h640dp-xxhdpi")
    fun aLongPreviewScrollsInsideTheDialogAndKeepsBothButtonsOnANarrowPhone() {
        show(chat(request = ForceRequest("main", forcePreviewOf(GatewayJson.parseToJsonElement(LONG)))))
        val last = "일부 상태를 읽지 못했습니다: terminals."
        assertEquals(last, dialogLines().last())
        rule.onNodeWithTag("force-session-confirm").assertIsDisplayed()
        rule.onNodeWithTag("force-session-cancel").assertIsDisplayed()
        rule.onNodeWithText(last).assertIsNotDisplayed()
        capture("force-session-dialog-long-ko-320")
        rule.onNodeWithText(last).performScrollTo().assertIsDisplayed()
        rule.onNodeWithTag("force-session-confirm").assertIsDisplayed()
        rule.onNodeWithTag("force-session-cancel").assertIsDisplayed()
        capture("force-session-dialog-long-end-ko-320")
    }
}
