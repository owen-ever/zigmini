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
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertIsNotDisplayed
import androidx.compose.ui.test.assertTextEquals
import androidx.compose.ui.test.hasTestTag
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onChildren
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.text.TextLayoutResult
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
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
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

/**
 * A held change: a turn runs, a goal and two todo items are open, a subtask, two eval cells and a tool call run. The
 * subtask moves over; the eval cells and the tool call stop.
 */
private const val SAMPLE = """{"available":true,"reason":null,"scheduled":null,"turnRunning":true,"dialogs":0,"questions":0,"waitMs":300000,
"carry":{"works":2,"decisions":1,"goal":{"objective":"릴리스 노트 초안을 끝낸다","status":"active"},
"todos":[{"phase":"Draft","content":"변경 목록 정리","status":"in_progress"},{"phase":"Draft","content":"검토 요청","status":"pending"}],
"children":[{"id":"st_01","label":"문서 조사","startedAt":"2026-12-18T01:00:00.000Z"}]},
"cut":{"cells":[{"id":"cell-1","label":"build watch"},{"id":"cell-2"}],"terminals":[],"monitors":[],
"tools":[{"id":"call-1","name":"web_search","args":"{\"query\":\"notes\"}"}],"inProcess":[],"other":[]},
"unknown":[],"blockers":["main_turn","goal","todo","children","eval_cells","tool_calls"]}"""

/** Nothing holds the plain change. */
private const val CLEAR = """{"available":true,"reason":null,"scheduled":null,"turnRunning":false,"dialogs":0,"questions":0,"waitMs":300000,
"carry":{"works":0,"decisions":0,"goal":null,"todos":[],"children":[]},
"cut":{"cells":[],"terminals":[],"monitors":[],"tools":[],"inProcess":[],"other":[]},"unknown":[],"blockers":[]}"""

/** Every kind that holds a change (and one this app does not know) and every line the dialog has, with a goal of several rows. */
private const val LONG = """{"available":true,"reason":null,"scheduled":{"requestedAt":"2026-12-18T01:05:00.000Z","waitUntil":null},"turnRunning":true,
"dialogs":1,"questions":2,"waitMs":300000,
"carry":{"works":3,"decisions":2,"goal":{"objective":"릴리스 노트 초안을 끝내고, 바뀐 화면마다 캡처를 붙이고, 검토 의견을 모두 반영한 다음 운영자에게 최종본을 보낸다. 중간에 막히면 원인을 기록하고 다음 항목으로 넘어간다. 남은 항목은 다음 세션에서 이어서 한다.","status":"active"},
"todos":[{"phase":"Draft","content":"a","status":"pending"},{"phase":"Draft","content":"b","status":"pending"},{"phase":"Review","content":"c","status":"pending"}],
"children":[{"id":"st_01","label":"문서 조사"},{"id":"st_02","label":"화면 캡처"},{"id":"st_03","label":"번역 검토"},{"id":"st_04","label":"링크 확인"}]},
"cut":{"cells":[{"id":"cell-1","label":"build watch"},{"id":"cell-2"},{"id":"cell-3"},{"id":"cell-4"}],"terminals":[{"id":"bash-1","label":"dev server"}],
"monitors":[{"id":"mon-1","label":"ci"},{"id":"mon-2"}],"tools":[{"id":"call-1","name":"web_search","args":"{}"},{"id":"call-2","name":"read","args":"{}"}],
"inProcess":[{"id":"task-1","label":"요약"}],"other":[{"id":"bg-1"}]},
"unknown":["terminals"],
"blockers":["main_turn","dialog","question","goal","todo","children","eval_cells","terminals","tool_calls","in_process_children","other","brand_new"]}"""

private const val HELD_INTRO = "보통 새 세션은 이 일들이 끝날 때까지 기다립니다. 강제로 바꾸면 게이트웨이가 교체를 예약하고, 새 세션이 인계 메모로 일을 이어서 합니다."

private val SAMPLE_LINES = listOf(
    HELD_INTRO,
    "막힌 이유",
    "차례가 진행 중입니다",
    "끝나지 않은 목표가 있습니다",
    "끝나지 않은 할 일이 있습니다",
    "하위 작업이 돌고 있습니다",
    "eval 셀이 돌고 있습니다",
    "결과를 기다리는 도구 호출이 있습니다",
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

/** The reasons of [LONG]: one line per kind in the gateway's order; the unknown kind reads as the last line, which is already there. */
private val ALL_REASONS = listOf(
    "차례가 진행 중입니다",
    "승인 창이 열려 있습니다",
    "질문이 열려 있습니다",
    "끝나지 않은 목표가 있습니다",
    "끝나지 않은 할 일이 있습니다",
    "하위 작업이 돌고 있습니다",
    "eval 셀이 돌고 있습니다",
    "백그라운드 터미널이 돌고 있습니다",
    "결과를 기다리는 도구 호출이 있습니다",
    "main 안에서 하위 작업이 돌고 있습니다",
    "다른 백그라운드 작업이 있습니다",
)

private val PLAIN_LINES = listOf("이 대화의 엔진 세션을 새로 시작할까요?", "화면의 기록은 그대로 남고, 최근 대화 일부를 새 세션에 넘겨 줍니다.")

private const val PREVIEW_FRAME = """{"type":"conversation.force.preview","conv":"main"}"""
private const val ROTATE_FRAME = """{"type":"conversation.rotate","conv":"main"}"""
private const val FORCE_FRAME = """{"type":"conversation.rotate","conv":"main","force":true}"""

/**
 * New session on the chat screen (plan force-rotate-6f7ef2d9, command 2): its button in the chat's head, the plain confirm,
 * the held dialog and the status line of a forced change, rendered to build/screenshots/new-session-*.png and
 * force-session-status-*.png.
 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], qualifiers = "w390dp-h844dp-xxhdpi")
class ForceSessionScreenTest {
    @get:Rule val rule = createAndroidComposeRule<ComponentActivity>()

    private val current = ModelChoice("fixture", "a", "Model A")

    private fun stored(seq: Int, type: String, data: String) =
        parseEnvelope("""{"v":1,"id":"e$seq","seq":$seq,"ts":"2026-12-18T01:00:00.000Z","conv":"main","type":"$type","data":$data}""")!!

    /** The last frame starts a turn: a [busy] conversation shows all three, an idle one the first two. */
    private val history = listOf(
        stored(1, "message.user", """{"text":"릴리스 노트 초안을 써 주세요.","trust":"owner"}"""),
        stored(2, "message.final", """{"itemId":"m2","text":"변경 목록을 모으고 있습니다. 끝나면 초안을 보여 드리겠습니다."}"""),
        stored(3, "turn.started", "{}"),
    )

    private fun chat(
        conv: String = "main",
        lang: UiLanguage = UiLanguage.KO,
        request: NewSessionRequest? = null,
        status: SessionForce? = null,
        busy: Boolean = true,
    ) = UiState(
        screen = Screen.Chat, connection = GatewaySocket.State.OPEN, uiLanguage = lang,
        chat = if (conv == "main") {
            ChatState(omo = "ready", lang = lang).withHistory(if (busy) history else history.dropLast(1))
        } else {
            ChatState(conv = conv, omo = "ready", lang = lang)
        },
        activity = ConversationActivity(main = true, works = 0, state = if (busy) ActivityState.Busy else ActivityState.Idle, rev = 1),
        models = ModelInfo(current = current, options = listOf(current, ModelChoice("fixture", "b", "Model B"))),
        newSessionRequest = request, forceStatus = status,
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
            openNewSession = model::openNewSession, confirmNewSession = model::confirmNewSession, closeNewSession = model::closeNewSession,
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

    private fun dialogLines(): List<String> = rule.onNodeWithTag("new-session-text").onChildren().fetchSemanticsNodes()
        .map { node -> node.config[SemanticsProperties.Text].joinToString("") { it.text } }

    /** True when the dialog line [text] is cut: it has more rows than it shows. */
    private fun isCut(text: String): Boolean {
        val layout = mutableListOf<TextLayoutResult>()
            .also { rule.onNodeWithText(text).fetchSemanticsNode().config[SemanticsActions.GetTextLayoutResult].action?.invoke(it) }.single()
        return layout.didOverflowHeight || (0 until layout.lineCount).any(layout::isLineEllipsized)
    }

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
    fun theHeadsButtonOpensTheHeldDialogAndItsConfirmButtonSendsTheForceFrame() {
        val live = Live(chat())
        live.show()
        // New session stands in the head beside the model (work 52664c6d), no longer at the end of the model menu.
        rule.onNodeWithTag("new-session").assertIsDisplayed().assertTextEquals("새 세션")
        capture("new-session-entry-ko-390")
        rule.onNodeWithTag("new-session").performClick()
        assertEquals(listOf(PREVIEW_FRAME), live.frames)
        assertEquals("until the gateway answers the dialog only waits", listOf("불러오는 중…"), dialogLines())
        rule.onNodeWithTag("new-session-confirm").assertDoesNotExist()
        rule.onNodeWithTag("new-session-cancel").assertIsDisplayed()
        capture("new-session-loading-ko-390")
        live.receive("conversation.force.preview", SAMPLE)
        rule.onNodeWithText("새 세션이 막혀 있습니다").assertIsDisplayed()
        assertEquals(SAMPLE_LINES, dialogLines())
        rule.onNodeWithTag("new-session-confirm").assertIsDisplayed().assertTextEquals("강제로 바꾸기")
        rule.onNodeWithTag("new-session-cancel").assertIsDisplayed().assertTextEquals("취소")
        capture("new-session-held-ko-390")
        rule.onNodeWithTag("new-session-confirm").performClick()
        assertEquals(listOf(PREVIEW_FRAME, FORCE_FRAME), live.frames)
        rule.onNodeWithTag("new-session-text").assertDoesNotExist()
    }

    @Test
    fun aPreviewWithoutBlockersShowsThePlainConfirmAndItsButtonSendsThePlainRotate() {
        val live = Live(chat(busy = false))
        live.show()
        rule.onNodeWithTag("new-session").performClick()
        live.receive("conversation.force.preview", CLEAR)
        assertEquals(PLAIN_LINES, dialogLines())
        rule.onNodeWithText("새 세션이 막혀 있습니다").assertDoesNotExist()
        rule.onNodeWithTag("new-session-confirm").assertIsDisplayed().assertTextEquals("새 세션")
        rule.onNodeWithTag("new-session-cancel").assertIsDisplayed().assertTextEquals("취소")
        capture("new-session-confirm-ko-390")
        rule.onNodeWithTag("new-session-confirm").performClick()
        assertEquals(listOf(PREVIEW_FRAME, ROTATE_FRAME), live.frames)
        rule.onNodeWithTag("new-session-text").assertDoesNotExist()
    }

    @Test
    fun cancelClosesTheDialogAndSendsNoRotateFrame() {
        val live = Live(chat())
        live.show()
        rule.onNodeWithTag("new-session").performClick()
        live.receive("conversation.force.preview", SAMPLE)
        rule.onNodeWithTag("new-session-cancel").performClick()
        rule.onNodeWithTag("new-session-text").assertDoesNotExist()
        assertEquals(listOf(PREVIEW_FRAME), live.frames)
    }

    @Test
    fun anUnavailablePreviewShowsOnlyItsReasonAndCancel() {
        var closed = 0
        show(chat(request = NewSessionRequest("main", ForcePreview(reason = "maintenance", blockers = listOf("main_turn")))), AppActions(closeNewSession = { closed++ }))
        // The title of the dialog; the button of the head behind it has the same words.
        rule.onNode(hasText("새 세션") and !hasTestTag("new-session")).assertIsDisplayed()
        assertEquals(listOf("업데이트나 유지보수가 진행 중입니다. 잠시 뒤 다시 시도하세요."), dialogLines())
        rule.onNodeWithTag("new-session-confirm").assertDoesNotExist()
        capture("new-session-unavailable-ko-390")
        rule.onNodeWithTag("new-session-cancel").assertTextEquals("취소").performClick()
        assertEquals(1, closed)
    }

    @Test
    fun anAgentConversationConfirmsAtOnceAndSendsThePlainRotate() {
        val live = Live(chat(conv = "c-agent"))
        live.show()
        rule.onNodeWithTag("new-session").assertIsDisplayed().assertTextEquals("새 세션").performClick()
        assertEquals("an agent conversation asks the gateway nothing", emptyList<String>(), live.frames)
        assertEquals(PLAIN_LINES, dialogLines())
        rule.onNodeWithTag("new-session-confirm").assertTextEquals("새 세션").performClick()
        assertEquals(listOf("""{"type":"conversation.rotate","conv":"c-agent"}"""), live.frames)
        rule.onNodeWithTag("new-session-text").assertDoesNotExist()
        // The model menu lists the models only: New session went from its end to the head.
        rule.onNodeWithTag("model-picker").performClick()
        rule.onAllNodesWithTag("model-option").assertCountEquals(2)
        rule.onAllNodesWithTag("new-session").assertCountEquals(1)
    }

    @Test
    fun theEntryAndTheHeldDialogFollowTheUiLanguage() {
        val live = Live(chat(lang = UiLanguage.EN))
        live.show()
        rule.onNodeWithTag("new-session").assertTextEquals("New session").performClick()
        live.receive("conversation.force.preview", SAMPLE)
        rule.onNodeWithText("New session is held").assertIsDisplayed()
        assertEquals(
            listOf(
                "A plain new session waits until these end. Change anyway: the gateway schedules the change, and the new session continues the work with a handoff note.",
                "Why it is held",
                "A turn is running",
                "An unfinished goal",
                "Unfinished todo items",
                "Subtasks are running",
                "Eval cells are running",
                "A tool call has no result yet",
                "When",
            ),
            dialogLines().take(9),
        )
        rule.onNodeWithTag("new-session-confirm").assertTextEquals("Change anyway")
        rule.onNodeWithTag("new-session-cancel").assertTextEquals("Cancel")
        capture("new-session-held-en-390")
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
    fun aLongHeldPreviewScrollsInsideTheDialogAndKeepsBothButtonsOnANarrowPhone() {
        show(chat(request = NewSessionRequest("main", forcePreviewOf(GatewayJson.parseToJsonElement(LONG)))))
        val last = "일부 상태를 읽지 못했습니다: terminals."
        val lines = dialogLines()
        assertEquals(listOf(HELD_INTRO, "막힌 이유") + ALL_REASONS + "언제 바꾸나요", lines.take(14))
        assertEquals(last, lines.last())
        assertFalse("the dialog's own words show in full", isCut(HELD_INTRO))
        assertTrue("a long goal under its heading is cut to four rows", isCut(lines.single { it.startsWith("끝나지 않은 목표: ") }))
        rule.onNodeWithTag("new-session-confirm").assertIsDisplayed()
        rule.onNodeWithTag("new-session-cancel").assertIsDisplayed()
        rule.onNodeWithText(last).assertIsNotDisplayed()
        capture("new-session-held-long-ko-320")
        rule.onNodeWithText(last).performScrollTo().assertIsDisplayed()
        rule.onNodeWithTag("new-session-confirm").assertIsDisplayed()
        rule.onNodeWithTag("new-session-cancel").assertIsDisplayed()
        capture("new-session-held-long-end-ko-320")
    }
}
