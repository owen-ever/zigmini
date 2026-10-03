package dev.zigmini.app

import android.graphics.Bitmap
import android.graphics.Canvas
import androidx.activity.ComponentActivity
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.assertContentDescriptionEquals
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performTouchInput
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.test.click
import androidx.compose.ui.test.percentOffset
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.assertCountEquals
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.graphics.asImageBitmap
import dev.zigmini.app.ui.AppActions
import dev.zigmini.app.ui.BUSY_CYCLE_MS
import dev.zigmini.app.ui.IDLE_CYCLE_MS
import dev.zigmini.app.ui.ImageLoader
import dev.zigmini.app.ui.LocalImageLoader
import dev.zigmini.app.ui.SWAY_DP
import dev.zigmini.app.ui.ZigApp
import dev.zigmini.app.ui.ZigTheme
import dev.zigmini.core.SlashCommand
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.ui.MotionDurationScale
import androidx.compose.ui.test.assertTextContains
import androidx.compose.ui.test.performTextReplacement
import kotlin.math.PI
import kotlin.math.sin
import dev.zigmini.core.ActionAnswer
import dev.zigmini.core.ModelChoice
import dev.zigmini.core.ModelInfo
import dev.zigmini.core.ChatState
import dev.zigmini.core.GatewaySocket
import dev.zigmini.core.PairingStatus
import dev.zigmini.core.parseEnvelope
import androidx.compose.ui.ExperimentalComposeUiApi
import androidx.compose.ui.test.ExperimentalTestApi
import androidx.compose.ui.test.performTextInput
import dev.zigmini.core.Envelope
import androidx.compose.ui.input.InputMode
import androidx.compose.ui.input.InputModeManager
import androidx.compose.ui.input.key.Key
import androidx.compose.ui.platform.LocalInputModeManager
import androidx.compose.ui.test.assertAll
import androidx.compose.ui.test.assertIsEnabled
import androidx.compose.ui.test.assertIsFocused
import androidx.compose.ui.test.assertIsNotEnabled
import androidx.compose.ui.test.assertIsNotSelected
import androidx.compose.ui.test.assertIsSelected
import androidx.compose.ui.test.assertTextEquals
import androidx.compose.ui.test.getBoundsInRoot
import androidx.compose.ui.test.hasAnyAncestor
import androidx.compose.ui.test.hasClickAction
import androidx.compose.ui.test.hasTestTag
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.isNotEnabled
import androidx.compose.ui.test.performKeyInput
import androidx.compose.ui.test.performScrollToNode
import androidx.compose.ui.test.pressKey
import androidx.compose.ui.unit.height
import dev.zigmini.core.DecisionAnswerRequest
import dev.zigmini.core.DecisionAnswerResult
import dev.zigmini.core.DecisionCounters
import dev.zigmini.core.DecisionInfo
import dev.zigmini.core.DecisionResponse
import dev.zigmini.core.DecisionUpdate
import dev.zigmini.core.DecisionWork
import dev.zigmini.core.DecisionsPage
import dev.zigmini.core.GatewayJson
import dev.zigmini.core.InboxState
import dev.zigmini.core.QuestionAnswer
import dev.zigmini.core.SubmitVia
import dev.zigmini.core.optionLabel
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import java.io.File

@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], qualifiers = "w390dp-h844dp-xxhdpi")
class ScreensTest {
    private val motionScale = object : MotionDurationScale {
        override var scaleFactor by mutableFloatStateOf(1f)
    }
    @OptIn(ExperimentalTestApi::class)
    @get:Rule val rule = createAndroidComposeRule<ComponentActivity>(effectContext = motionScale)

    private fun env(type: String, data: String) =
        parseEnvelope("""{"v":1,"id":"x","ts":"2026-09-26T06:10:00.000Z","conv":"main","type":"$type","data":$data}""")!!

    private val chat = ChatState(omo = "ready").withHistory(
        listOf(
            env("message.user", """{"text":"오늘 할 일 정리해줘","trust":"owner"}"""),
            env("message.final", """{"itemId":"m1","text":"## 오늘 할 일\n- **게이트웨이** 배포 확인\n- `android/build.sh` 로 APK 빌드\n\n끝나면 알려 드릴게요."}"""),
            env("message.user", """{"text":"헤이 지그 쪽지 확인해","trust":"owner-voice"}"""),
            env("turn.started", "{}"),
            env("action.request", """{"actionId":"a1","conv":"main","method":"select","permission":true,"title":"권한 요청: write","detail":"notes/today.md","options":["Allow once","Allow always","Deny"],"deadlineAt":1790406000000}"""),
            env("action.request", """{"actionId":"q1","conv":"main","method":"question","title":"범위","questions":[{"id":"scope","header":"범위","question":"어디까지 진행할까요?","multiSelect":false,"options":[{"label":"MVP"},{"label":"전체"}]}],"deadlineAt":1790406000000}"""),
        ),
    )

    private fun shoot(name: String) {
        rule.waitForIdle()
        val view = rule.activity.window.decorView
        val bitmap = Bitmap.createBitmap(view.width, view.height, Bitmap.Config.ARGB_8888)
        view.draw(Canvas(bitmap))
        val dir = File("build/screenshots").apply { mkdirs() }
        File(dir, "$name.png").outputStream().use { bitmap.compress(Bitmap.CompressFormat.PNG, 100, it) }
    }

    @Test
    fun pairingPendingShowsTheCode() {
        val state = UiState(screen = Screen.Pairing, pairing = PairingStatus(state = "pending", code = "5149", name = "Android · 지그미니 앱", msLeft = 24_000))
        rule.setContent { ZigTheme { ZigApp(state, AppActions()) } }
        rule.onNodeWithTag("code").assertIsDisplayed()
        rule.onNodeWithTag("request").assertDoesNotExist()
        shoot("pairing-pending")
    }

    @Test
    fun pairingLockedDisablesTheRequest() {
        val state = UiState(screen = Screen.Pairing, pairing = PairingStatus(state = "denied", attemptsLeft = 0, locked = true), pairingMessage = "등록 요청이 3번 실패해 잠겼습니다. 맥에서 잠금을 풀어야 다시 요청할 수 있습니다.")
        rule.setContent { ZigTheme { ZigApp(state, AppActions()) } }
        shoot("pairing-locked")
    }

    @Test
    fun chatShowsMessagesCardsAndInterruptWhileRunning() {
        val answers = mutableListOf<ActionAnswer>()
        val state = UiState(screen = Screen.Chat, connection = GatewaySocket.State.OPEN, chat = chat)
        rule.setContent { ZigTheme { ZigApp(state, AppActions(answer = { answers += it })) } }
        rule.onNodeWithTag("interrupt").assertIsDisplayed()
        shoot("chat")
        rule.onAllNodesWithTag("resolved").assertCountEquals(0)
        rule.onNodeWithText("승인").performClick()
        assertEquals(ActionAnswer.Value("a1", "Allow once"), answers.single())
    }

    @Test
    fun answersRenderMarkdown() {
        val answer = ChatState(omo = "ready").withHistory(
            listOf(
                env("message.user", """{"text":"오늘 할 일 정리해줘","trust":"owner"}"""),
                env("message.final", """{"itemId":"m1","text":"## 오늘 할 일\n- **게이트웨이** 배포 확인\n- `android/build.sh` 로 APK 빌드\n> 급한 건 없어요.\n\n끝나면 알려 드릴게요."}"""),
                env("notice", """{"message":"작업을 중단했습니다.","level":"info"}"""),
            ),
        )
        val state = UiState(screen = Screen.Chat, connection = GatewaySocket.State.OPEN, chat = answer)
        rule.setContent { ZigTheme { ZigApp(state, AppActions()) } }
        rule.onNodeWithTag("interrupt").assertDoesNotExist()
        shoot("chat-answer")
    }

    @Test
    fun answerImagesRenderFromTheGatewayHost() {
        val asked = mutableListOf<String>()
        val qr = Bitmap.createBitmap(200, 200, Bitmap.Config.ARGB_8888).apply { eraseColor(android.graphics.Color.WHITE) }.asImageBitmap()
        val loader = ImageLoader { url -> asked += url; if (url.endsWith("qr.png")) qr else null }
        val answer = ChatState(omo = "ready").withHistory(
            listOf(
                env("message.final", """{"itemId":"m1","text":"QR을 찍어 주세요.\n\n![APK 설치 QR](http://127.0.0.1:8702/zigmini-qr.png)\n\n![깨진 그림](http://127.0.0.1:8702/missing.png)\n\n**설치**"}"""),
            ),
        )
        val state = UiState(screen = Screen.Chat, connection = GatewaySocket.State.OPEN, chat = answer, serverUrl = "http://172.30.1.75:8701")
        rule.setContent { ZigTheme { CompositionLocalProvider(LocalImageLoader provides loader) { ZigApp(state, AppActions()) } } }
        rule.waitForIdle()
        rule.onNodeWithTag("chat-image").assertIsDisplayed()
        rule.onNodeWithTag("chat-image-failed").assertIsDisplayed()
        rule.onNodeWithText("설치").assertIsDisplayed()
        assertEquals(setOf("http://172.30.1.75:8702/zigmini-qr.png", "http://172.30.1.75:8702/missing.png"), asked.toSet())
        shoot("chat-image")
    }

    @Test
    fun theHeaderShowsTheModelAndPickingAnotherAsksTheGatewayForIt() {
        val picked = mutableListOf<ModelChoice>()
        val opus = ModelChoice("anthropic-subscription", "claude-opus-5-5", "Claude Opus 5.5")
        val haiku = ModelChoice("anthropic-subscription", "claude-haiku-4-5", "Claude Haiku 4.5")
        val state = UiState(
            screen = Screen.Chat,
            connection = GatewaySocket.State.OPEN,
            chat = ChatState(omo = "ready"),
            models = ModelInfo(current = opus, options = listOf(opus, haiku)),
        )
        rule.setContent { ZigTheme { ZigApp(state, AppActions(setModel = { picked += it })) } }
        rule.onNodeWithTag("model-picker").assertIsDisplayed().performClick()
        rule.onNodeWithText("Claude Haiku 4.5").performClick()
        rule.waitForIdle()
        assertEquals(listOf(haiku), picked)
    }

    @Test
    fun chatImagesCanBeSavedToTheGallery() {
        val saved = mutableListOf<String>()
        val photo = Bitmap.createBitmap(300, 200, Bitmap.Config.ARGB_8888).apply { eraseColor(android.graphics.Color.GRAY) }.asImageBitmap()
        val loader = object : ImageLoader {
            override suspend fun load(url: String) = photo
            override suspend fun save(url: String): Boolean { saved += url; return true }
        }
        val answer = ChatState(omo = "ready").withHistory(
            listOf(env("message.final", """{"itemId":"m1","text":"![캐릭터](/api/media/zig.png)"}""")),
        )
        val state = UiState(screen = Screen.Chat, connection = GatewaySocket.State.OPEN, chat = answer, serverUrl = "http://172.30.1.75:8701")
        rule.setContent { ZigTheme { CompositionLocalProvider(LocalImageLoader provides loader) { ZigApp(state, AppActions()) } } }
        rule.waitForIdle()
        rule.onNodeWithTag("chat-image-save").performClick()
        rule.waitForIdle()
        assertEquals(listOf("http://172.30.1.75:8701/api/media/zig.png"), saved)
    }

    @Test
    fun userBubblesShowTheirPhotosFromTheGatewayMedia() {
        val asked = mutableListOf<String>()
        val photo = Bitmap.createBitmap(400, 300, Bitmap.Config.ARGB_8888).apply { eraseColor(android.graphics.Color.rgb(90, 140, 200)) }.asImageBitmap()
        val loader = ImageLoader { url -> asked += url; if ("/api/media/" in url) photo else null }
        val sent = ChatState(omo = "ready").withHistory(
            listOf(
                env("message.user", """{"text":"이거 봐","trust":"owner","images":["up-20260928T101500-1a2b3c4d.jpg"]}"""),
                env("message.final", """{"itemId":"m1","text":"하늘 사진이네요."}"""),
                env("message.user", """{"text":"","trust":"owner","images":["up-2.jpg"]}"""),
            ),
        )
        val state = UiState(screen = Screen.Chat, connection = GatewaySocket.State.OPEN, chat = sent, serverUrl = "http://172.30.1.75:8701")
        rule.setContent { ZigTheme { CompositionLocalProvider(LocalImageLoader provides loader) { ZigApp(state, AppActions()) } } }
        rule.waitForIdle()
        rule.onAllNodesWithTag("chat-image").assertCountEquals(2)
        rule.onNodeWithText("이거 봐").assertIsDisplayed()
        assertEquals(
            setOf("http://172.30.1.75:8701/api/media/up-20260928T101500-1a2b3c4d.jpg", "http://172.30.1.75:8701/api/media/up-2.jpg"),
            asked.toSet(),
        )
        shoot("chat-user-image")
    }

    @Test
    fun pendingPhotosShowAsRemovableThumbnailsAndSendWithoutText() {
        fun photo(id: String, color: Int) = Attachment(
            id,
            Bitmap.createBitmap(160, 120, Bitmap.Config.ARGB_8888).apply { eraseColor(color) }.asImageBitmap(),
            ByteArray(4),
            "image/jpeg",
            "$id.jpg",
        )
        val idle = chat.apply(env("turn.completed", """{"status":"completed"}"""))
        var state by mutableStateOf(
            UiState(
                screen = Screen.Chat,
                connection = GatewaySocket.State.OPEN,
                chat = idle,
                attachments = listOf(photo("p1", android.graphics.Color.rgb(200, 120, 60)), photo("p2", android.graphics.Color.rgb(60, 160, 110))),
            ),
        )
        val removed = mutableListOf<String>()
        val sentTexts = mutableListOf<String>()
        val actions = AppActions(
            removeAttachment = { id -> removed += id; state = state.copy(attachments = state.attachments.filterNot { it.id == id }) },
            sendWithImages = { text, onSent -> sentTexts += text; onSent() },
            send = { error("text-only send must not run while photos are attached") },
        )
        rule.setContent { ZigTheme { ZigApp(state, actions) } }
        rule.onAllNodesWithTag("attachment").assertCountEquals(2)
        rule.onNodeWithTag("attach").assertIsDisplayed()
        shoot("composer-attachments")
        rule.onAllNodesWithTag("attachment-remove")[0].performClick()
        rule.onAllNodesWithTag("attachment").assertCountEquals(1)
        rule.onNodeWithTag("send-images").performClick()
        assertEquals(listOf("p1"), removed)
        assertEquals(listOf(""), sentTexts)
    }

    @Test
    fun recordingTapSendsAndCancelDiscards() {
        val calls = mutableListOf<String>()
        val idle = chat.apply(env("turn.completed", """{"status":"completed"}"""))
        var state by mutableStateOf(UiState(screen = Screen.Chat, connection = GatewaySocket.State.OPEN, chat = idle))
        val actions = AppActions(pttStart = { calls += "start" }, pttStop = { calls += "stop" }, pttCancel = { calls += "cancel" })
        rule.setContent { ZigTheme { ZigApp(state, actions) } }
        rule.onNodeWithTag("ptt-cancel").assertDoesNotExist()
        rule.onNodeWithTag("ptt").performClick()
        state = state.copy(recording = true)
        rule.onNodeWithTag("ptt-cancel").assertIsDisplayed()
        shoot("recording")
        rule.onNodeWithTag("ptt-cancel").performClick()
        rule.onNodeWithTag("ptt").performClick()
        assertEquals(listOf("start", "cancel", "stop"), calls)
    }

    @Test
    fun memoPanelOpensOverTheChat() {
        val idle = chat.apply(env("turn.completed", """{"status":"completed"}"""))
        val state = UiState(screen = Screen.Chat, connection = GatewaySocket.State.OPEN, chat = idle, memoOpen = true, memoText = "리뷰 프롬프트: 변경 파일 기준으로 버그만 찾아줘")
        rule.setContent { ZigTheme { ZigApp(state, AppActions()) } }
        rule.onNodeWithTag("memo").assertIsDisplayed()
        rule.onNodeWithTag("interrupt").assertDoesNotExist()
        shoot("memo")
    }

    @Test
    fun theMemoOpensWhileTheInputHasFocus() {
        var state by mutableStateOf(UiState(screen = Screen.Chat, connection = GatewaySocket.State.OPEN, chat = chat))
        rule.setContent { ZigTheme { ZigApp(state, AppActions(setMemoOpen = { state = state.copy(memoOpen = it) })) } }
        rule.onNodeWithTag("input").performClick()
        rule.onNodeWithText("쪽지").performClick()
        rule.onNodeWithTag("memo").assertIsDisplayed()
        rule.onNodeWithTag("input").performClick()
        rule.onNodeWithTag("memo").assertDoesNotExist()
    }

    @Test
    fun tappingOutsideTheMemoClosesIt() {
        val calls = mutableListOf<Boolean>()
        val state = UiState(screen = Screen.Chat, connection = GatewaySocket.State.OPEN, chat = chat, memoOpen = true, memoText = "쪽지")
        rule.setContent { ZigTheme { ZigApp(state, AppActions(setMemoOpen = { calls += it })) } }
        rule.onNodeWithTag("memo-scrim").performTouchInput { click(percentOffset(0.5f, 0.05f)) }
        assertEquals(listOf(false), calls)
    }

    // ---- 확인함 (confirmation inbox) ----

    private fun decision(
        id: String,
        revision: Int,
        createdAt: String,
        title: String,
        method: String = "select",
        options: List<String> = emptyList(),
        questions: String = "[]",
        detail: String = "",
        status: String = "pending",
        binding: String = "live",
        allowed: List<String> = listOf("answer"),
        permission: Boolean = false,
        work: DecisionWork? = null,
        deadlineAt: Long? = 1790741400000,
        reason: String? = null,
        answer: String = "null",
        legacy: String? = "card-$id",
    ) = DecisionInfo(
        id = id,
        revision = revision,
        scope = work?.let { "work:${it.id}" } ?: "conv:main",
        workId = work?.id,
        sourceRequestId = "src-$id",
        legacyActionId = legacy,
        method = method,
        permission = permission,
        payload = GatewayJson.parseToJsonElement(
            """{"title":${JsonPrimitive(title)},"detail":${JsonPrimitive(detail)},"options":${JsonArray(options.map { JsonPrimitive(it) })},"questions":$questions}""",
        ),
        bindingState = binding,
        deadlineAt = deadlineAt,
        status = status,
        answer = GatewayJson.parseToJsonElement(answer),
        reason = reason,
        createdAt = createdAt,
        work = work,
        allowedActions = allowed,
    )

    private fun inboxOf(vararg decisions: DecisionInfo, counters: DecisionCounters) =
        InboxState().snapshotRequested().withPage(DecisionsPage(decisions.toList(), counters), reset = true)

    private fun inItem(id: String) = hasAnyAncestor(hasTestTag("decision-$id"))

    private val uuid = Regex("^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$")

    /**
     * AppModel's inbox wiring reduced to the same core calls (begin → remember → settle / applyUpdate), so real Compose
     * clicks drive the real inbox state. Every emitted request is recorded before any guard.
     */
    private class Inbox(initial: UiState) {
        var state by mutableStateOf(
            initial.copy(inbox = initial.inbox.bindDisplayedCards(initial.chat.pendingActions.map { it.request })),
        )
        val sent = mutableListOf<Pair<String, DecisionAnswerRequest>>()
        val answers = mutableListOf<ActionAnswer>()
        val opened = mutableListOf<String>()
        var reloads = 0
        var more = 0
        val actions = AppActions(
            setInboxOpen = { state = state.copy(inboxOpen = it) },
            loadMoreDecisions = {
                more++
                state = state.copy(inboxLoading = true)
            },
            submitDecision = { id, request ->
                sent += id to request
                val decision = state.inbox.items.getValue(id)
                state.inbox.begin(decision, decision.originalActionId, SubmitVia.Http)?.let { state = state.copy(inbox = it.remember(id, request)) }
            },
            confirmLatest = { state = state.copy(inbox = state.inbox.confirmLatest(it)) },
            reloadDecisions = { reloads++ },
            answer = { a ->
                answers += a
                state.inbox.begin(state.inbox.decisionForAction(a.actionId), a.actionId, SubmitVia.Socket)?.let { state = state.copy(inbox = it) }
            },
            openOriginal = { d ->
                opened += d.id
                state = state.copy(inboxOpen = false, focusAction = d.originalActionId)
            },
            focusHandled = { state = state.copy(focusAction = null) },
        )

        fun settle(id: String, result: DecisionAnswerResult?) {
            state = state.copy(inbox = state.inbox.settle(id, result))
        }

        fun update(decision: DecisionInfo, counters: DecisionCounters) {
            state = state.copy(inbox = state.inbox.applyUpdate(DecisionUpdate(decision, counters)))
        }

        /** A live chat frame (the same envelope may arrive again in a history replay). */
        fun chat(e: Envelope) {
            state = state.copy(chat = state.chat.apply(e))
        }

        fun offline() {
            state = state.copy(connection = GatewaySocket.State.CLOSED)
        }

        /** The next page the gateway returned for 더 보기. */
        fun page(page: DecisionsPage) {
            state = state.copy(inboxLoading = false, inbox = state.inbox.withPage(page, reset = false))
        }

        /** AppModel on OPEN: socket answers are dropped, a snapshot is requested and, once it arrives, replaces the list. */
        fun reconnect(page: DecisionsPage) {
            state = state.copy(connection = GatewaySocket.State.OPEN, inboxLoading = true, inbox = state.inbox.dropSocketSubmissions().snapshotRequested())
            state = state.copy(inboxLoading = false, inbox = state.inbox.withPage(page, reset = true))
        }
    }

    @Test
    fun theInboxSendsThePickedAnswerWithItsRevisionAndSubmissionIdAndDropsItOnceDelivered() {
        val scope = decision(
            "d-scope", 3, "2026-09-30T03:40:00.000Z", "범위",
            method = "question",
            questions = """[{"id":"scope","header":"범위","question":"어디까지 진행할까요?","options":[{"label":"MVP"},{"label":"전체"}],"multiSelect":false}]""",
            work = DecisionWork("w1", "로그인 화면 리팩터링", "waiting_input"),
        )
        val deploy = decision(
            "d-deploy", 1, "2026-09-30T03:30:00.000Z", "권한 요청: bash",
            detail = "./deploy.sh --dry-run", options = listOf("Allow once", "Allow always", "Deny"), permission = true,
            work = DecisionWork("w2", "배포 스크립트 점검", "waiting_input"),
        )
        val sending = decision(
            "d-sending", 5, "2026-09-30T03:20:00.000Z", "캐시를 비울까요?",
            options = listOf("비우기", "유지"), status = "submitted", allowed = emptyList(), answer = """{"value":"비우기"}""",
        )
        val inbox = Inbox(
            UiState(
                screen = Screen.Chat, connection = GatewaySocket.State.OPEN, chat = chat,
                inbox = inboxOf(scope, deploy, sending, counters = DecisionCounters(pending = 2, submitted = 1, unresolved = 3, required = 3)),
            ),
        )
        rule.setContent { ZigTheme { ZigApp(inbox.state, inbox.actions) } }
        rule.onNodeWithTag("inbox-badge", useUnmergedTree = true).assertTextEquals("2")
        rule.onNodeWithTag("inbox").assertDoesNotExist()
        shoot("chat-inbox-badge")

        rule.onNodeWithTag("inbox-open").performClick()
        rule.onNodeWithTag("inbox").assertIsDisplayed()
        rule.onNodeWithTag("messages").assertDoesNotExist()
        rule.onNode(hasTestTag("decision-submit") and inItem("d-scope")).assertIsNotEnabled()
        rule.onNode(hasText("전체") and inItem("d-scope")).performClick()
        rule.onNode(hasText("전체") and inItem("d-scope")).assertIsSelected()
        shoot("inbox-pending")
        rule.onNodeWithTag("inbox-list").performScrollToNode(hasTestTag("decision-submit") and inItem("d-scope"))
        rule.onNode(hasTestTag("decision-submit") and inItem("d-scope")).assertIsEnabled().performClick()

        val (id, request) = inbox.sent.single()
        assertEquals("d-scope", id)
        assertEquals(3, request.expectedRevision)
        assertTrue(request.submissionId, uuid.matches(request.submissionId))
        assertEquals("answer", request.mode)
        assertEquals(DecisionResponse.Answers(mapOf("scope" to QuestionAnswer(listOf("전체")))), request.response)
        // in flight: a second press sends nothing
        rule.onNode(hasTestTag("decision-submit") and inItem("d-scope")).assertIsNotEnabled().performClick()
        assertEquals(1, inbox.sent.size)

        // submitted, then delivered; the two updates arrive in reverse order and the late one changes nothing
        inbox.settle(
            "d-scope",
            DecisionAnswerResult.Accepted(scope.copy(revision = 4, status = "submitted", allowedActions = emptyList(), submissionId = request.submissionId, answerRoute = "live_response")),
        )
        rule.onAllNodes(hasTestTag("decision-submit") and inItem("d-scope")).assertCountEquals(0)
        inbox.update(scope.copy(revision = 6, status = "delivered"), DecisionCounters(pending = 1, submitted = 1, unresolved = 2, required = 2))
        inbox.update(scope.copy(revision = 5, status = "submitted"), DecisionCounters(pending = 1, submitted = 2, unresolved = 3, required = 3))
        rule.onNodeWithTag("decision-d-scope").assertDoesNotExist()
        rule.onNodeWithTag("decision-d-deploy").assertIsDisplayed()

        // system back closes the panel; the chat and the server-counted badge come back
        rule.runOnUiThread { rule.activity.onBackPressedDispatcher.onBackPressed() }
        rule.onNodeWithTag("inbox").assertDoesNotExist()
        rule.onNodeWithTag("messages").assertIsDisplayed()
        rule.onNodeWithTag("inbox-badge", useUnmergedTree = true).assertTextEquals("1")
        // closing changed nothing: reopening shows the same list; the top back button closes it too
        rule.onNodeWithTag("inbox-open").performClick()
        rule.onNodeWithTag("decision-d-deploy").assertIsDisplayed()
        rule.onNodeWithTag("decision-d-scope").assertDoesNotExist()
        rule.onNodeWithTag("inbox-back").performClick()
        rule.onNodeWithTag("inbox").assertDoesNotExist()
        assertEquals(1, inbox.sent.size)
    }

    @Test
    fun expiredDecisionsResumeOrAskForAFreshApprovalAndFinishedWorkOffersNoAction() {
        val resume = decision(
            "d-resume", 2, "2026-09-30T03:50:00.000Z", "로그인 유지 방식을 어느 쪽으로 바꿀까요?",
            options = listOf("A안: 세션 유지", "B안: 토큰 갱신"), binding = "expired", reason = "timeout", allowed = listOf("resume", "recheck"),
            work = DecisionWork("w1", "로그인 화면 리팩터링", "waiting_input"), deadlineAt = 1790740800000,
        )
        val approval = decision(
            "d-approval", 5, "2026-09-30T03:45:00.000Z", "권한 요청: bash",
            detail = "rm -rf build/ && ./gradlew assembleRelease", options = listOf("Allow once", "Allow always", "Deny", "Deny with feedback"),
            permission = true, binding = "expired", reason = "timeout", allowed = listOf("request_permission", "recheck"),
            work = DecisionWork("w2", "릴리스 빌드", "waiting_input"), deadlineAt = 1790740500000,
        )
        val stale = decision(
            "d-stale", 4, "2026-09-30T03:40:00.000Z", "테스트 DB를 초기화할까요?",
            method = "confirm", status = "needs_review", binding = "unknown", reason = "owner_disconnected", allowed = listOf("recheck"), deadlineAt = null,
        )
        val done = decision(
            "d-done", 7, "2026-09-30T03:35:00.000Z", "번역 범위",
            method = "question", binding = "expired", allowed = emptyList(), work = DecisionWork("w3", "문서 번역", "completed"),
            questions = """[{"id":"lang","question":"어느 언어까지 번역할까요?","options":[{"label":"영어"},{"label":"일본어"}],"multiSelect":true}]""",
        )
        val inbox = Inbox(
            UiState(
                screen = Screen.Chat, connection = GatewaySocket.State.OPEN, chat = chat, inboxOpen = true,
                inbox = inboxOf(resume, approval, stale, done, counters = DecisionCounters(pending = 3, needsReview = 1, unresolved = 4, required = 4)),
            ),
        )
        rule.setContent { ZigTheme { ZigApp(inbox.state, inbox.actions) } }
        // an expired approval is never offered again: no approval choices, only a fresh request or a recheck
        rule.onAllNodes(hasTestTag("answer-choice") and inItem("d-approval")).assertCountEquals(0)
        for (option in listOf("Allow once", "Allow always", "Deny", "Deny with feedback")) {
            rule.onAllNodes(hasText(optionLabel(option)) and hasClickAction()).assertCountEquals(0)
        }
        shoot("inbox-expired")
        val list = rule.onNodeWithTag("inbox-list")
        list.performScrollToNode(hasTestTag("decision-submit") and inItem("d-approval"))
        rule.onNode(hasTestTag("decision-submit") and inItem("d-approval")).performClick()
        // an expired ordinary question is answered and continued
        list.performScrollToNode(hasText("B안: 토큰 갱신") and inItem("d-resume"))
        rule.onNode(hasText("B안: 토큰 갱신") and inItem("d-resume")).performClick()
        list.performScrollToNode(hasTestTag("decision-submit") and inItem("d-resume"))
        rule.onNode(hasTestTag("decision-submit") and inItem("d-resume")).performClick()
        // a stale or unknown one asks the current owner to recheck
        list.performScrollToNode(hasTestTag("decision-submit") and inItem("d-stale"))
        rule.onNode(hasTestTag("decision-submit") and inItem("d-stale")).performClick()
        // finished work: the original and its history only
        list.performScrollToNode(hasTestTag("decision-original") and inItem("d-done"))
        rule.onAllNodes(hasTestTag("decision-submit") and inItem("d-done")).assertCountEquals(0)
        rule.onAllNodes(hasTestTag("decision-recheck") and inItem("d-done")).assertCountEquals(0)
        rule.onAllNodes(hasTestTag("answer-choice") and inItem("d-done")).assertCountEquals(0)

        val (approvalRequest, resumeRequest, recheckRequest) = inbox.sent.map { it.second }
        assertEquals(listOf("d-approval", "d-resume", "d-stale"), inbox.sent.map { it.first })
        assertEquals(DecisionAnswerRequest(5, approvalRequest.submissionId, "request_permission", null), approvalRequest)
        assertEquals(DecisionAnswerRequest(2, resumeRequest.submissionId, "resume", DecisionResponse.Value("B안: 토큰 갱신")), resumeRequest)
        assertEquals(DecisionAnswerRequest(4, recheckRequest.submissionId, "recheck", null), recheckRequest)
        assertEquals(3, inbox.sent.map { it.second.submissionId }.filter { uuid.matches(it) }.toSet().size)
    }

    @Test
    fun everyInboxItemShowsItsQuestionsAndChoicesInsideTheInboxWithoutOpeningTheOriginal() {
        val questions = """[
            {"id":"scope","header":"범위","question":"어디까지 진행할까요?","multiSelect":false,
             "options":[{"label":"MVP","description":"로그인과 세션 유지만 먼저 바꿉니다"},{"label":"전체","description":"설정 화면과 오류 처리까지 한 번에 바꿉니다"}]},
            {"id":"lang","question":"어느 언어까지 번역할까요?","multiSelect":true,"required":false,
             "options":[{"label":"영어"},{"label":"일본어","description":"용어집이 아직 없습니다"}]}
        ]"""
        val live = decision(
            "d-live", 1, "2026-09-30T03:50:00.000Z", "범위 · 어느 언어까지 번역할까요?", method = "question", questions = questions,
            work = DecisionWork("w1", "로그인 화면 리팩터링", "waiting_input"),
        )
        val stale = decision(
            "d-stale", 4, "2026-09-30T03:40:00.000Z", "범위 · 어느 언어까지 번역할까요?", method = "question", questions = questions,
            status = "needs_review", binding = "unknown", reason = "owner_disconnected", allowed = listOf("recheck"), deadlineAt = null,
        )
        val approval = decision(
            "d-approval", 5, "2026-09-30T03:30:00.000Z", "권한 요청: bash", detail = "rm -rf build/ && ./gradlew assembleRelease",
            options = listOf("Allow once", "Allow always", "Deny"), permission = true, binding = "expired", reason = "timeout",
            allowed = listOf("request_permission", "recheck"), deadlineAt = 1790740500000,
        )
        val inbox = Inbox(
            UiState(
                screen = Screen.Chat, connection = GatewaySocket.State.OPEN, chat = chat, inboxOpen = true,
                inbox = inboxOf(live, stale, approval, counters = DecisionCounters(pending = 2, needsReview = 1, unresolved = 3, required = 3)),
            ),
        )
        rule.setContent { ZigTheme { ZigApp(inbox.state, inbox.actions) } }
        val list = rule.onNodeWithTag("inbox-list")

        // a stale question reads its questions, options and descriptions in place, as tags that cannot be picked
        list.performScrollToNode(hasText("[범위] 어디까지 진행할까요?") and inItem("d-stale"))
        rule.onAllNodes(hasTestTag("decision-choice") and inItem("d-stale")).assertCountEquals(4)
        rule.onAllNodes(hasTestTag("answer-choice") and inItem("d-stale")).assertCountEquals(0)
        rule.onAllNodes(hasText("MVP") and hasClickAction() and inItem("d-stale")).assertCountEquals(0)
        rule.onNode(hasText("[범위] 어디까지 진행할까요?") and inItem("d-stale")).assertIsDisplayed().performClick()
        list.performScrollToNode(hasText("로그인과 세션 유지만 먼저 바꿉니다") and inItem("d-stale"))
        rule.onNode(hasText("로그인과 세션 유지만 먼저 바꿉니다") and inItem("d-stale")).assertIsDisplayed()
        shoot("inbox-stale-choices")
        // tapping the question or a choice only reads it: the inbox stays, nothing is sent and the original is not opened
        rule.onNode(hasText("MVP") and inItem("d-stale")).assertIsDisplayed().performClick()
        list.performScrollToNode(hasText("용어집이 아직 없습니다") and inItem("d-stale"))
        rule.onNode(hasText("용어집이 아직 없습니다") and inItem("d-stale")).assertIsDisplayed()
        rule.onNodeWithTag("inbox").assertIsDisplayed()
        assertTrue(inbox.opened.isEmpty())
        assertTrue(inbox.sent.isEmpty())

        // an expired permission shows its options the same way, still never as buttons
        list.performScrollToNode(hasTestTag("decision-choice") and inItem("d-approval"))
        rule.onAllNodes(hasTestTag("decision-choice") and inItem("d-approval")).assertCountEquals(3)
        rule.onNode(hasText(optionLabel("Allow once")) and inItem("d-approval")).assertIsDisplayed()
        rule.onAllNodes(hasText(optionLabel("Allow once")) and hasClickAction()).assertCountEquals(0)

        // the live form carries the same descriptions on its pills, and picking and sending works as before
        list.performScrollToNode(hasText("MVP") and hasClickAction() and inItem("d-live"))
        rule.onNode(hasText("MVP") and hasClickAction() and inItem("d-live")).assertTextContains("로그인과 세션 유지만 먼저 바꿉니다").performClick()
        rule.onNode(hasText("MVP") and inItem("d-live")).assertIsSelected()
        shoot("inbox-live-descriptions")
        list.performScrollToNode(hasTestTag("decision-submit") and inItem("d-live"))
        rule.onNode(hasTestTag("decision-submit") and inItem("d-live")).assertIsEnabled().performClick()
        val (id, request) = inbox.sent.single()
        assertEquals("d-live", id)
        assertEquals(DecisionAnswerRequest(1, request.submissionId, "answer", DecisionResponse.Answers(mapOf("scope" to QuestionAnswer(listOf("MVP"))))), request)
        assertTrue(inbox.opened.isEmpty())
    }

    @Test
    fun aReadOnlyQuestionWithoutOptionsKeepsItsFullTextInsideTheInbox() {
        val question = "선택지에 없는 요구사항을 자세히 알려 주세요."
        val stale = decision(
            "d-text", 4, "2026-09-30T03:40:00.000Z", "추가 요구사항", method = "question",
            questions = """[{"id":"details","question":"$question","options":[]}]""",
            status = "needs_review", binding = "unknown", reason = "owner_disconnected",
            allowed = listOf("recheck"), deadlineAt = null,
        )
        val inbox = Inbox(
            UiState(
                screen = Screen.Chat, connection = GatewaySocket.State.OPEN, chat = chat, inboxOpen = true,
                inbox = inboxOf(stale, counters = DecisionCounters(needsReview = 1, unresolved = 1, required = 1)),
            ),
        )
        rule.setContent { ZigTheme { ZigApp(inbox.state, inbox.actions) } }

        rule.onNode(hasText(question) and inItem("d-text")).assertIsDisplayed().performClick()
        rule.onNodeWithTag("inbox").assertIsDisplayed()
        rule.onAllNodes(hasTestTag("answer-choice") and inItem("d-text")).assertCountEquals(0)
        assertTrue(inbox.opened.isEmpty())
        assertTrue(inbox.sent.isEmpty())
        shoot("inbox-stale-free-text")
    }

    @Test
    fun aConflictKeepsTheLostAnswerOnlyAsAReferenceUntilTheLatestChoicesAreReconfirmed() {
        val live = decision(
            "d-live", 2, "2026-09-30T03:40:00.000Z", "어느 브랜치에 병합할까요?",
            options = listOf("main", "release/0.7"), work = DecisionWork("w1", "결제 모듈 수정", "waiting_input"),
        )
        val inbox = Inbox(
            UiState(
                screen = Screen.Chat, connection = GatewaySocket.State.OPEN, chat = chat, inboxOpen = true,
                inbox = inboxOf(live, counters = DecisionCounters(pending = 1, unresolved = 1, required = 1)),
            ),
        )
        rule.setContent { ZigTheme { ZigApp(inbox.state, inbox.actions) } }
        rule.onNode(hasText("release/0.7") and inItem("d-live")).performClick()
        rule.onNode(hasTestTag("decision-submit") and inItem("d-live")).performClick()
        val lost = inbox.sent.single().second
        assertEquals(2, lost.expectedRevision)

        // another device answered first and the question gained a choice: 409 with the latest decision
        val latest = live.copy(
            revision = 3,
            payload = GatewayJson.parseToJsonElement("""{"title":"어느 브랜치에 병합할까요?","options":["main","release/0.7","hotfix/0.7.1"],"questions":[]}"""),
        )
        inbox.settle("d-live", DecisionAnswerResult.Conflict("decision_conflict", latest))
        rule.onNode(hasTestTag("decision-reference") and inItem("d-live")).assertIsDisplayed()
        rule.onAllNodes(hasTestTag("answer-choice") and inItem("d-live")).assertCountEquals(3).assertAll(isNotEnabled())
        rule.onNode(hasTestTag("decision-submit") and inItem("d-live")).assertIsNotEnabled()
        shoot("inbox-conflict")
        rule.onNode(hasText("hotfix/0.7.1") and inItem("d-live")).performClick()
        rule.onNode(hasTestTag("decision-submit") and inItem("d-live")).performClick()
        assertEquals(1, inbox.sent.size)

        rule.onNode(hasTestTag("decision-reconfirm") and inItem("d-live")).performClick()
        rule.onNode(hasTestTag("decision-reference") and inItem("d-live")).assertDoesNotExist()
        // the lost pick is not carried over: nothing is selected and nothing can be sent yet
        rule.onNode(hasText("release/0.7") and inItem("d-live")).assertIsNotSelected()
        rule.onNode(hasTestTag("decision-submit") and inItem("d-live")).assertIsNotEnabled()
        rule.onNode(hasText("hotfix/0.7.1") and inItem("d-live")).performClick()
        rule.onNode(hasTestTag("decision-submit") and inItem("d-live")).performClick()
        val (id, again) = inbox.sent.last()
        assertEquals("d-live", id)
        assertEquals(3, again.expectedRevision)
        assertEquals(DecisionResponse.Value("hotfix/0.7.1"), again.response)
        assertNotEquals(lost.submissionId, again.submissionId)
        assertEquals(2, inbox.sent.size)
    }

    @Test
    fun offlineNothingIsSentAndAFailedAnswerKeepsItsPickAndSubmissionIdForTheRetry() {
        val live = decision("d-live", 1, "2026-09-30T03:40:00.000Z", "로그 보관 기간을 90일로 늘릴까요?", method = "confirm")
        val inbox = Inbox(
            UiState(
                screen = Screen.Chat, connection = GatewaySocket.State.CLOSED, chat = chat, inboxOpen = true,
                inbox = inboxOf(live, counters = DecisionCounters(pending = 1, unresolved = 1, required = 1)),
            ),
        )
        rule.setContent { ZigTheme { ZigApp(inbox.state, inbox.actions) } }
        rule.onNodeWithTag("inbox-offline").assertIsDisplayed()
        rule.onNode(hasText("예") and inItem("d-live")).assertIsNotEnabled().performClick()
        rule.onNode(hasTestTag("decision-submit") and inItem("d-live")).assertIsNotEnabled().performClick()
        assertTrue(inbox.sent.isEmpty())
        shoot("inbox-offline")

        // reconnected, but the list request failed: the error offers a retry
        inbox.state = inbox.state.copy(connection = GatewaySocket.State.OPEN, inboxError = "게이트웨이 오류 503: decision_unavailable")
        rule.onNodeWithTag("inbox-offline").assertDoesNotExist()
        rule.onNodeWithTag("inbox-retry").performClick()
        assertEquals(1, inbox.reloads)

        // the gateway could not take the answer (503), then did not reply at all: the pick stays and the id is reused
        rule.onNode(hasText("예") and inItem("d-live")).performClick()
        rule.onNode(hasTestTag("decision-submit") and inItem("d-live")).performClick()
        inbox.settle("d-live", DecisionAnswerResult.Unavailable(503, "decision_unavailable"))
        rule.onNode(hasTestTag("decision-failure") and inItem("d-live")).assertIsDisplayed()
        rule.onNode(hasText("예") and inItem("d-live")).assertIsSelected()
        shoot("inbox-error")
        rule.onNode(hasTestTag("decision-submit") and inItem("d-live")).performClick()
        inbox.settle("d-live", null)
        rule.onNode(hasTestTag("decision-submit") and inItem("d-live")).performClick()
        assertEquals(3, inbox.sent.size)
        assertEquals(1, inbox.sent.map { it.second.submissionId }.toSet().size)
        assertEquals(DecisionResponse.Confirmed(true), inbox.sent.last().second.response)
    }

    @Test
    @Config(qualifiers = "w390dp-h460dp-xxhdpi")
    fun longQuestionsScrollInsideThePanelAndTheSendStaysReachableAboveTheKeyboard() {
        val options = (1..6).map { "선택지 $it: 공개 API와 내부 구현을 함께 바꾸고 회귀 테스트까지 갱신합니다" }
        val long = decision(
            "d-long", 1, "2026-09-30T03:40:00.000Z",
            "리팩터링 범위를 어디까지 넓힐까요? 공개 API 호환성과 테스트 갱신 여부에 따라 일정이 크게 달라집니다",
            method = "question",
            detail = (1..14).joinToString("\n") { "src/module$it/Service.kt: 인터페이스 변경 영향 확인 필요" },
            questions = """[{"id":"range","question":"범위를 골라 주세요","options":[${options.joinToString(",") { """{"label":${JsonPrimitive(it)}}""" }}],"multiSelect":false}]""",
            work = DecisionWork("w9", "결제·인증·알림 모듈의 공통 클라이언트 계층 정리와 오래된 재시도 로직 제거", "waiting_input"),
        )
        val other = decision("d-other", 1, "2026-09-30T03:30:00.000Z", "배포할까요?", options = listOf("배포", "보류"))
        val inbox = Inbox(
            UiState(
                screen = Screen.Chat, connection = GatewaySocket.State.OPEN, chat = chat, inboxOpen = true,
                inbox = inboxOf(long, other, counters = DecisionCounters(pending = 2, unresolved = 2, required = 2)),
            ),
        )
        rule.setContent { ZigTheme { ZigApp(inbox.state, inbox.actions) } }
        shoot("inbox-long")
        rule.onNode(hasTestTag("decision-detail-toggle") and inItem("d-long")).assertIsDisplayed()
        val list = rule.onNodeWithTag("inbox-list")
        list.performScrollToNode(hasText(options[5]) and inItem("d-long"))
        rule.onNode(hasText(options[5]) and inItem("d-long")).performClick()
        list.performScrollToNode(hasTestTag("decision-submit") and inItem("d-long"))
        rule.onNode(hasTestTag("decision-submit") and inItem("d-long")).assertIsDisplayed().performClick()
        // the panel's own header stays put while its list scrolls
        rule.onNodeWithTag("inbox-back").assertIsDisplayed()
        shoot("inbox-long-scrolled")
        assertEquals(DecisionResponse.Answers(mapOf("range" to QuestionAnswer(listOf(options[5])))), inbox.sent.single().second.response)
    }

    @Test
    fun theChatCardAndTheInboxShareOneSubmission() {
        // the chat fixture's permission card a1 is this decision
        val permission = decision(
            "d-a1", 2, "2026-09-26T06:10:00.000Z", "권한 요청: write",
            detail = "notes/today.md", options = listOf("Allow once", "Allow always", "Deny"), permission = true, legacy = "a1",
        )
        val inbox = Inbox(
            UiState(
                screen = Screen.Chat, connection = GatewaySocket.State.OPEN, chat = chat,
                inbox = inboxOf(permission, counters = DecisionCounters(pending = 1, unresolved = 1, required = 1)),
            ),
        )
        rule.setContent { ZigTheme { ZigApp(inbox.state, inbox.actions) } }
        rule.onNodeWithText(optionLabel("Allow once")).performClick()
        assertEquals(listOf<ActionAnswer>(ActionAnswer.Value("a1", "Allow once")), inbox.answers)
        // while it is in flight the card is inert and the inbox cannot send the same decision
        rule.onNodeWithTag("card-gate").assertIsDisplayed()
        rule.onNodeWithText(optionLabel("Allow once")).assertIsNotEnabled().performClick()
        assertEquals(1, inbox.answers.size)
        rule.onNodeWithTag("inbox-open").performClick()
        rule.onAllNodes(hasTestTag("answer-choice") and inItem("d-a1")).assertCountEquals(3).assertAll(isNotEnabled())
        rule.onNode(hasTestTag("decision-submit") and inItem("d-a1")).assertIsNotEnabled().performClick()
        // the gateway's update is the socket answer's receipt: submitted, so neither side offers it again
        inbox.update(permission.copy(revision = 3, status = "submitted", allowedActions = emptyList()), DecisionCounters(submitted = 1, unresolved = 1, required = 1))
        rule.onAllNodes(hasTestTag("decision-submit") and inItem("d-a1")).assertCountEquals(0)
        rule.onNodeWithTag("inbox-back").performClick()
        rule.onNodeWithText(optionLabel("Allow once")).assertIsNotEnabled()
        rule.onNodeWithTag("card-open-inbox").assertIsDisplayed()
        assertTrue(inbox.sent.isEmpty())
        assertEquals(1, inbox.answers.size)
    }

    @Test
    fun theOriginalLinkClosesTheInboxAndBringsTheCardIntoView() {
        val events = mutableListOf(env("action.request", """{"actionId":"old-q","conv":"main","method":"select","title":"예전 질문","options":["A","B"],"deadlineAt":1790406000000}"""))
        repeat(30) { i ->
            events += env("message.user", """{"text":"메시지 $i","trust":"owner"}""")
            events += env("message.final", """{"itemId":"m$i","text":"답 $i"}""")
        }
        val old = decision(
            "d-old", 3, "2026-09-26T06:10:00.000Z", "예전 질문",
            options = listOf("A", "B"), binding = "expired", allowed = listOf("resume", "recheck"), legacy = "old-q",
        )
        val inbox = Inbox(
            UiState(
                screen = Screen.Chat, connection = GatewaySocket.State.OPEN, chat = ChatState(omo = "ready").withHistory(events),
                inbox = inboxOf(old, counters = DecisionCounters(pending = 1, unresolved = 1, required = 1)),
            ),
        )
        rule.setContent { ZigTheme { ZigApp(inbox.state, inbox.actions) } }
        // the chat opens at its newest message, far below the card
        rule.onNodeWithText("답 29").assertIsDisplayed()
        rule.onNodeWithTag("inbox-open").performClick()
        rule.onNode(hasTestTag("decision-original") and inItem("d-old")).performClick()
        assertEquals(listOf("d-old"), inbox.opened)
        rule.onNodeWithTag("inbox").assertDoesNotExist()
        rule.onNodeWithTag("action-old-q").assertIsDisplayed()
        assertNull(inbox.state.focusAction)
    }

    @Test
    fun aReconnectReplacesTheListWithTheServerSnapshotAndFreesAnUnansweredSocketSubmission() {
        // the chat fixture's permission card a1 is this decision; d-b is answered elsewhere while the app is offline
        val permission = decision(
            "d-a1", 1, "2026-09-26T06:10:00.000Z", "권한 요청: write",
            detail = "notes/today.md", options = listOf("Allow once", "Allow always", "Deny"), permission = true, legacy = "a1",
        )
        val b = decision("d-b", 1, "2026-09-30T03:30:00.000Z", "캐시를 비울까요?", options = listOf("비우기", "유지"))
        val inbox = Inbox(
            UiState(
                screen = Screen.Chat, connection = GatewaySocket.State.OPEN, chat = chat,
                inbox = inboxOf(permission, b, counters = DecisionCounters(pending = 2, unresolved = 2, required = 2)),
            ),
        )
        rule.setContent { ZigTheme { ZigApp(inbox.state, inbox.actions) } }
        // the card answer goes out over the socket and its slot stays taken until the gateway says something
        rule.onNodeWithText(optionLabel("Allow once")).performClick()
        assertEquals(1, inbox.answers.size)
        rule.onNodeWithTag("card-gate").assertIsDisplayed()

        // the connection drops before any reply: the inbox says so and sends nothing
        inbox.offline()
        rule.onNodeWithTag("inbox-open").performClick()
        rule.onNodeWithTag("inbox-offline").assertIsDisplayed()
        rule.onNode(hasText("비우기") and inItem("d-b")).assertIsNotEnabled()
        rule.onNode(hasTestTag("decision-submit") and inItem("d-b")).assertIsNotEnabled()

        // reconnected: the snapshot is the truth. d-b was answered elsewhere, d-c is new, and a1 never got the socket answer
        val c = decision("d-c", 1, "2026-09-30T03:50:00.000Z", "배포할까요?", options = listOf("배포", "보류"))
        inbox.reconnect(DecisionsPage(listOf(c, permission), DecisionCounters(pending = 2, unresolved = 2, required = 2)))
        rule.onNodeWithTag("inbox-offline").assertDoesNotExist()
        rule.onNodeWithTag("decision-d-b").assertDoesNotExist()
        rule.onNodeWithTag("decision-d-c").assertIsDisplayed()
        rule.onNodeWithTag("decision-d-a1").assertIsDisplayed()
        rule.onNode(hasTestTag("decision-submit") and inItem("d-c")).assertIsNotEnabled()
        shoot("inbox-reconnect")
        assertTrue(inbox.sent.isEmpty())

        // back in the chat the card is answerable again: a socket answer with no receipt is not treated as delivered
        rule.onNodeWithTag("inbox-back").performClick()
        rule.onNodeWithTag("inbox-badge", useUnmergedTree = true).assertTextEquals("2")
        rule.onNodeWithTag("card-gate").assertDoesNotExist()
        rule.onNodeWithText(optionLabel("Allow once")).assertIsEnabled().performClick()
        assertEquals(listOf(ActionAnswer.Value("a1", "Allow once"), ActionAnswer.Value("a1", "Allow once")), inbox.answers)
    }

    @Test
    fun moreAsksForTheNextPageOnceAndAppendsItBelowTheFirst() {
        val newest = decision("d-1", 1, "2026-09-30T03:50:00.000Z", "첫 페이지 질문", options = listOf("A", "B"))
        val page1 = DecisionsPage(listOf(newest), DecisionCounters(pending = 2, unresolved = 2, required = 2), nextCursor = "c1")
        val inbox = Inbox(
            UiState(
                screen = Screen.Chat, connection = GatewaySocket.State.OPEN, chat = chat, inboxOpen = true,
                inbox = InboxState().snapshotRequested().withPage(page1, reset = true),
            ),
        )
        rule.setContent { ZigTheme { ZigApp(inbox.state, inbox.actions) } }
        rule.onNodeWithTag("inbox-list").performScrollToNode(hasTestTag("inbox-more"))
        rule.onNodeWithTag("inbox-more").assertIsEnabled().performClick()
        // while the page is on its way a second press asks for nothing
        rule.onNodeWithTag("inbox-more").assertIsNotEnabled().performClick()
        assertEquals(1, inbox.more)

        val older = decision("d-0", 1, "2026-09-30T03:10:00.000Z", "이전 페이지 질문", options = listOf("A", "B"))
        inbox.page(DecisionsPage(listOf(older), DecisionCounters(pending = 2, unresolved = 2, required = 2)))
        rule.onNodeWithTag("inbox-list").performScrollToNode(hasTestTag("decision-d-0"))
        rule.onNodeWithTag("decision-d-0").assertIsDisplayed()
        rule.onAllNodesWithTag("inbox-more").assertCountEquals(0)
        val first = rule.onNodeWithTag("decision-d-1").getBoundsInRoot()
        val second = rule.onNodeWithTag("decision-d-0").getBoundsInRoot()
        assertTrue("the older page goes below the first: $first $second", first.bottom <= second.top)
    }

    @Test
    fun aRecheckedQuestionIsReplacedByTheOwnersNewOneWhichIsAnsweredAndContinuedWithAComment() {
        val old = decision(
            "d-old", 4, "2026-09-30T03:40:00.000Z", "테스트 범위",
            method = "question", status = "needs_review", binding = "unknown", reason = "recheck_incomplete", allowed = listOf("recheck"),
            questions = """[{"id":"scope","question":"어디까지 테스트할까요?","options":[{"label":"단위"},{"label":"통합"}],"multiSelect":false}]""",
            work = DecisionWork("w1", "결제 모듈 수정", "waiting_input"), deadlineAt = null,
        )
        val inbox = Inbox(
            UiState(
                screen = Screen.Chat, connection = GatewaySocket.State.OPEN, chat = chat, inboxOpen = true,
                inbox = inboxOf(old, counters = DecisionCounters(needsReview = 1, unresolved = 1, required = 1)),
            ),
        )
        rule.setContent { ZigTheme { ZigApp(inbox.state, inbox.actions) } }
        // a stale question offers no answer form, only the recheck
        rule.onAllNodes(hasTestTag("answer-choice") and inItem("d-old")).assertCountEquals(0)
        rule.onNode(hasTestTag("decision-submit") and inItem("d-old")).performClick()
        val recheck = inbox.sent.single().second
        assertEquals(DecisionAnswerRequest(4, recheck.submissionId, "recheck", null), recheck)
        inbox.settle("d-old", DecisionAnswerResult.Accepted(old.copy(revision = 5, reason = "recheck_requested")))
        rule.onNodeWithTag("decision-d-old").assertIsDisplayed()

        // the owner re-issued the question in a report: the old decision closes, the new one has no engine wait
        val questions = """[{"id":"scope","question":"지금 기준으로 어디까지 테스트할까요?","options":[{"label":"단위"},{"label":"통합"},{"label":"E2E"}],"multiSelect":false}]"""
        val fresh = DecisionInfo(
            id = "d-new", revision = 1, scope = "work:w1", workId = "w1", sourceRequestId = "rep-7", legacyActionId = null, method = "question",
            payload = GatewayJson.parseToJsonElement("""{"title":"테스트 범위 (재확인)","detail":"","options":[],"questions":$questions}"""),
            bindingState = "closed", deadlineAt = null, status = "pending", reason = "report_only", createdAt = "2026-09-30T03:55:00.000Z",
            work = DecisionWork("w1", "결제 모듈 수정", "waiting_input"), allowedActions = listOf("resume", "recheck"),
        )
        inbox.update(fresh, DecisionCounters(pending = 1, unresolved = 1, required = 1))
        inbox.update(old.copy(revision = 6, status = "closed", supersededBy = "d-new", reason = "superseded"), DecisionCounters(pending = 1, unresolved = 1, required = 1))
        // its chat card is pushed live and comes again in a history replay: the chat shows it once, with no deadline
        val card = env(
            "action.request",
            """{"actionId":"work:w1::rep-7","conv":"main","method":"question","title":"테스트 범위 (재확인)","questions":$questions,"createdAt":1790742900000,"deadlineAt":null}""",
        )
        inbox.chat(card)
        inbox.chat(card)

        rule.onNodeWithTag("decision-d-old").assertDoesNotExist()
        rule.onNodeWithTag("decision-d-new").assertIsDisplayed()
        rule.onNode(hasText("답변 대기") and inItem("d-new")).assertIsDisplayed()
        rule.onAllNodes(hasText("기한 만료") and inItem("d-new")).assertCountEquals(0)
        shoot("inbox-replacement")

        // the replacement card in the chat points to the inbox instead of answering by itself
        rule.onNodeWithTag("inbox-back").performClick()
        rule.onAllNodesWithTag("action-work:w1::rep-7").assertCountEquals(1)
        rule.onNodeWithTag("messages").performScrollToNode(hasTestTag("action-work:w1::rep-7"))
        val inCard = hasAnyAncestor(hasTestTag("action-work:w1::rep-7"))
        rule.onNode(hasText("기한 없음 · 질문") and inCard).assertIsDisplayed()
        rule.onAllNodes(hasTestTag("answer-choice") and inCard).assertCountEquals(3).assertAll(isNotEnabled())
        rule.onNode(hasTestTag("card-open-inbox") and inCard).performClick()

        // answered and continued, with a comment, against the new decision's revision
        val list = rule.onNodeWithTag("inbox-list")
        list.performScrollToNode(hasText("E2E") and inItem("d-new"))
        rule.onNode(hasText("E2E") and inItem("d-new")).performClick()
        list.performScrollToNode(hasTestTag("answer-comment") and inItem("d-new"))
        rule.onNode(hasTestTag("answer-comment") and inItem("d-new")).performTextInput("결제 실패 케이스도 포함")
        list.performScrollToNode(hasTestTag("decision-submit") and inItem("d-new"))
        rule.onNode(hasTestTag("decision-submit") and inItem("d-new")).assertIsEnabled().performClick()
        val (id, resume) = inbox.sent.last()
        assertEquals("d-new", id)
        assertEquals(
            DecisionAnswerRequest(1, resume.submissionId, "resume", DecisionResponse.Answers(mapOf("scope" to QuestionAnswer(listOf("E2E"))), "결제 실패 케이스도 포함")),
            resume,
        )
        assertNotEquals(recheck.submissionId, resume.submissionId)
        assertEquals(2, inbox.sent.size)
    }

    @Test
    fun theHeaderKeepsEveryControlOnOneRowAt390dp() = verifyOneRowHeader("chat-header-inbox")

    @Test
    @Config(qualifiers = "w360dp-h780dp-xxhdpi")
    fun theHeaderKeepsEveryControlOnOneRowAt360dp() = verifyOneRowHeader("chat-header-360dp")

    /** Galaxy Z Fold8 (SM-F971N) cover screen, 1248 px wide, at an assumed xxhdpi density. */
    @Test
    @Config(qualifiers = "w416dp-h657dp-xxhdpi")
    fun theHeaderKeepsEveryControlOnOneRowOnTheFoldCoverScreen() = verifyOneRowHeader("chat-header-416dp")

    /** The voice toggle is a speaker / muted speaker icon named by its state, and every control shares one row. */
    private fun verifyOneRowHeader(shot: String) {
        val opus = ModelChoice("anthropic-subscription", "claude-opus-5-5", "Claude Opus 5.5")
        var tts by mutableStateOf(false)
        var connection by mutableStateOf(GatewaySocket.State.OPEN)
        rule.setContent {
            ZigTheme {
                ZigApp(
                    UiState(
                        screen = Screen.Chat,
                        connection = connection,
                        chat = ChatState(omo = "ready"),
                        ttsEnabled = tts,
                        models = ModelInfo(current = opus, options = listOf(opus)),
                        inbox = inboxOf(counters = DecisionCounters(pending = 12, needsReview = 3, unresolved = 15, required = 15)),
                    ),
                    AppActions(setTts = { tts = it }),
                )
            }
        }
        rule.onNodeWithTag("inbox-badge", useUnmergedTree = true).assertTextEquals("15")
        rule.onNodeWithTag("inbox-open").assertContentDescriptionEquals("확인함, 확인 필요 15건")
        rule.onNodeWithTag("tts").assertContentDescriptionEquals("음성 답변 꺼짐")
        assertHeaderOnOneRow("작업 상태 확인 중")
        shoot("$shot-tts-off")
        rule.onNodeWithTag("tts").performClick()
        rule.waitForIdle()
        assertTrue(tts)
        rule.onNodeWithTag("tts").assertContentDescriptionEquals("음성 답변 켜짐")
        assertHeaderOnOneRow("작업 상태 확인 중")
        shoot("$shot-tts-on")
        connection = GatewaySocket.State.CLOSED
        assertHeaderOnOneRow("게이트웨이 재연결 중")
        shoot("$shot-reconnecting")
    }

    private fun assertHeaderOnOneRow(status: String) {
        val width = rule.onRoot().getBoundsInRoot().right
        val bounds = listOf("head-avatar", "inbox-open", "model-picker", "tts").map { rule.onNodeWithTag(it).assertIsDisplayed().getBoundsInRoot() } +
            rule.onNodeWithText(status).assertIsDisplayed().getBoundsInRoot()
        assertTrue("every header control shares one row: $bounds", bounds.maxOf { it.top } < bounds.minOf { it.bottom })
        assertTrue("every header control stays on screen ($width): $bounds", bounds.all { it.right <= width })
        for (i in bounds.indices) for (j in i + 1 until bounds.size) {
            val (a, b) = bounds[i] to bounds[j]
            assertTrue("header controls overlap: $a $b", a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top)
        }
    }

    @OptIn(ExperimentalComposeUiApi::class, ExperimentalTestApi::class)
    @Test
    fun withAKeyboardTheInboxTakesFocusEscapeClosesItAndFocusReturnsToItsButton() {
        lateinit var inputs: InputModeManager
        val inbox = Inbox(
            UiState(
                screen = Screen.Chat, connection = GatewaySocket.State.OPEN, chat = chat,
                inbox = inboxOf(decision("d-live", 1, "2026-09-30T03:40:00.000Z", "배포할까요?", options = listOf("배포", "보류")), counters = DecisionCounters(pending = 1)),
            ),
        )
        rule.setContent {
            inputs = LocalInputModeManager.current
            ZigTheme { ZigApp(inbox.state, inbox.actions) }
        }
        rule.runOnIdle { assertTrue(inputs.requestInputMode(InputMode.Keyboard)) }
        rule.onNodeWithTag("inbox-open").performClick()
        rule.onNodeWithTag("inbox-back").assertIsFocused()
        rule.onNodeWithTag("inbox-back").performKeyInput { pressKey(Key.Escape) }
        rule.onNodeWithTag("inbox").assertDoesNotExist()
        rule.onNodeWithTag("inbox-open").assertIsFocused()
    }

    // ---- slash commands and skills ----

    private val todo = SlashCommand("todo", "Show or edit the todo list", "extension")
    private val frontend = SlashCommand("skill:frontend", "Builds, styles, and polishes web UI and UX.", "skill")
    private val fast = SlashCommand("fast", "Turn fast mode on or off for the current model", "extension")

    @Test
    fun typingASlashListsCommandsAndPickingOneFillsTheDraftWithoutSending() {
        var state by mutableStateOf(UiState(screen = Screen.Chat, connection = GatewaySocket.State.OPEN, chat = chat))
        val sent = mutableListOf<String>()
        var loads = 0
        val actions = AppActions(
            send = { sent += it; true },
            loadCommands = {
                loads++
                state = state.copy(commands = listOf(todo, frontend, fast))
            },
        )
        rule.setContent { ZigTheme { ZigApp(state, actions) } }
        rule.onNodeWithTag("slash-menu").assertDoesNotExist()
        rule.onNodeWithTag("input").performTextInput("/")
        // the first "/" asks for the list once; everything shows, skills first, the first row highlighted
        rule.onNodeWithTag("slash-menu").assertIsDisplayed()
        assertEquals(1, loads)
        rule.onAllNodesWithTag("slash-item").assertCountEquals(3)
        rule.onAllNodesWithTag("slash-item")[0].assertIsSelected()
        rule.onNodeWithText("/skill:frontend").assertIsDisplayed()
        rule.onNodeWithText("스킬").assertIsDisplayed()
        shoot("slash-menu")
        // typing narrows the list; a tap fills the draft with the command and a space, and sends nothing
        rule.onNodeWithTag("input").performTextInput("fr")
        rule.onAllNodesWithTag("slash-item").assertCountEquals(1)
        rule.onNodeWithText("/skill:frontend").performClick()
        rule.onNodeWithTag("slash-menu").assertDoesNotExist()
        rule.onNodeWithTag("input").assertTextContains("/skill:frontend ")
        assertTrue(sent.isEmpty())
        // 전송 sends the command text as an ordinary message and clears the draft
        rule.onNodeWithText("전송").performClick()
        assertEquals(listOf("/skill:frontend "), sent)
        rule.onNodeWithTag("input").performTextInput("/zzz")
        rule.onAllNodesWithTag("slash-item").assertCountEquals(0)
        rule.onNodeWithTag("slash-note").assertIsDisplayed()
        assertEquals(1, loads)
    }

    @Test
    fun whenOmoCommandsCannotBeLoadedTheMenuSaysSoAndOffersARetry() {
        var state by mutableStateOf(
            UiState(screen = Screen.Chat, connection = GatewaySocket.State.OPEN, chat = chat, commandsError = "게이트웨이 오류 503: omo_not_ready"),
        )
        var loads = 0
        rule.setContent { ZigTheme { ZigApp(state, AppActions(loadCommands = { loads++ })) } }
        rule.onNodeWithTag("input").performTextInput("/")
        rule.runOnIdle { assertEquals(1, loads) }
        rule.onNodeWithTag("slash-note").assertIsDisplayed()
        rule.onNodeWithTag("slash-retry").performClick()
        rule.runOnIdle { assertEquals(2, loads) }
        state = state.copy(commands = listOf(todo), commandsError = null)
        rule.onNodeWithTag("slash-retry").assertDoesNotExist()
        rule.onAllNodesWithTag("slash-item").assertCountEquals(1)
    }

    @OptIn(ExperimentalTestApi::class)
    @Test
    fun theKeysMoveTheHighlightEnterPicksAndEscapeClosesTheMenu() {
        val state = UiState(screen = Screen.Chat, connection = GatewaySocket.State.OPEN, chat = chat, commands = listOf(todo, frontend, fast))
        val sent = mutableListOf<String>()
        rule.setContent { ZigTheme { ZigApp(state, AppActions(send = { sent += it; true })) } }
        val input = rule.onNodeWithTag("input")
        input.performTextInput("/")
        input.performKeyInput { pressKey(Key.DirectionDown) }
        rule.onAllNodesWithTag("slash-item")[1].assertIsSelected()
        input.performKeyInput { pressKey(Key.DirectionUp) }
        rule.onAllNodesWithTag("slash-item")[0].assertIsSelected()
        input.performKeyInput { pressKey(Key.DirectionUp) }
        rule.onAllNodesWithTag("slash-item")[2].assertIsSelected()
        input.performKeyInput { pressKey(Key.Enter) }
        rule.onNodeWithTag("slash-menu").assertDoesNotExist()
        input.assertTextContains("/todo ")
        assertTrue(sent.isEmpty())
        // Escape closes the menu for this draft; the next keystroke brings it back
        input.performTextReplacement("/f")
        rule.onNodeWithTag("slash-menu").assertIsDisplayed()
        input.performKeyInput { pressKey(Key.Escape) }
        rule.onNodeWithTag("slash-menu").assertDoesNotExist()
        input.performTextInput("a")
        rule.onNodeWithTag("slash-menu").assertIsDisplayed()
        rule.onAllNodesWithTag("slash-item").assertCountEquals(1)
    }

    // ---- memo photos ----

    @Test
    fun theMemoShowsItsPhotosAndRefusesAThirdInPlainSight() = verifyMemoPhotos("")

    @Test
    @Config(qualifiers = "w932dp-h704dp-420dpi")
    fun memoPhotosFitTheUnfoldedScreen() = verifyMemoPhotos("-fold-inner")

    private fun verifyMemoPhotos(suffix: String) {
        val photo = Bitmap.createBitmap(160, 120, Bitmap.Config.ARGB_8888).apply { eraseColor(android.graphics.Color.rgb(60, 160, 110)) }.asImageBitmap()
        val loader = ImageLoader { url -> if ("/api/media/" in url) photo else null }
        val idle = chat.apply(env("turn.completed", """{"status":"completed"}"""))
        var state by mutableStateOf(
            UiState(
                screen = Screen.Chat, connection = GatewaySocket.State.OPEN, chat = idle, serverUrl = "http://172.30.1.75:8701",
                memoOpen = true, memoText = "리뷰 프롬프트", memoImages = listOf("up-1.jpg"),
            ),
        )
        val removed = mutableListOf<String>()
        var picks = 0
        val actions = AppActions(removeMemoImage = { removed += it }, pickMemoImages = { picks++ })
        rule.setContent { ZigTheme { CompositionLocalProvider(LocalImageLoader provides loader) { ZigApp(state, actions) } } }
        rule.waitForIdle()
        rule.onAllNodesWithTag("memo-image").assertCountEquals(1)
        rule.onNodeWithTag("memo-full").assertDoesNotExist()
        rule.onNodeWithTag("memo-attach").assertIsEnabled().performClick()
        assertEquals(1, picks)
        // a photo on its way shows as a pending tile and already counts against the limit
        state = state.copy(memoUploads = listOf(Attachment("p2", photo, ByteArray(4), "image/jpeg", "p2.jpg")), memoImagesBusy = true)
        rule.onNodeWithTag("memo-upload").assertIsDisplayed()
        rule.onNodeWithTag("memo-attach").assertIsNotEnabled()
        shoot("memo-photos-uploading$suffix")
        // saved: two photos, the attach control is inert and says why; a tap opens nothing
        state = state.copy(memoUploads = emptyList(), memoImages = listOf("up-1.jpg", "up-2.jpg"), memoImagesBusy = false)
        rule.onAllNodesWithTag("memo-image").assertCountEquals(2)
        rule.onNodeWithTag("memo-full").assertIsDisplayed()
        rule.onNodeWithTag("memo-attach").assertIsNotEnabled().performClick()
        assertEquals(1, picks)
        shoot("memo-photos-full$suffix")
        // removing one asks the model by name; the text is untouched
        rule.onAllNodesWithTag("memo-image-remove")[0].performClick()
        assertEquals(listOf("up-1.jpg"), removed)
        rule.onNodeWithTag("memo").assertTextContains("리뷰 프롬프트")
    }

    // ---- Zig's bounce ----

    @Test
    @Config(qualifiers = "w932dp-h704dp-420dpi")
    fun slashCommandsFitTheUnfoldedScreen() {
        val state = UiState(screen = Screen.Chat, connection = GatewaySocket.State.OPEN, chat = chat, commands = listOf(todo, frontend, fast))
        rule.setContent { ZigTheme { ZigApp(state, AppActions()) } }
        rule.onNodeWithTag("input").performTextInput("/")
        rule.onNodeWithTag("slash-menu").assertIsDisplayed()
        rule.onAllNodesWithTag("slash-item").assertCountEquals(3)
        shoot("slash-menu-fold-inner")
    }

    @Test
    fun disabledSystemMotionKeepsZigStillUntilMotionIsEnabled() {
        rule.mainClock.autoAdvance = false
        motionScale.scaleFactor = 0f
        rule.setContent { ZigTheme { ZigApp(UiState(screen = Screen.Chat, connection = GatewaySocket.State.OPEN, chat = chat), AppActions()) } }
        rule.mainClock.advanceTimeByFrame()
        val initial = rule.onNodeWithTag("head-avatar").getBoundsInRoot()
        rule.mainClock.advanceTimeBy(500)
        assertEquals(initial, rule.onNodeWithTag("head-avatar").getBoundsInRoot())
        motionScale.scaleFactor = 1f
        rule.mainClock.advanceTimeBy(250)
        assertNotEquals(initial.left, rule.onNodeWithTag("head-avatar").getBoundsInRoot().left)
    }

    private fun turn(type: String, seq: Long) = Envelope(
        type = type,
        conv = "main",
        ts = "2026-10-01T00:00:00.000Z",
        data = GatewayJson.parseToJsonElement("""{"status":"completed"}"""),
        seq = seq,
    )

    /**
     * Drives the real AppModel through a turn of this chat, which the gateway reports as its own activity (main), and reads
     * Zig's position on the test clock: one sway takes IDLE_CYCLE_MS while idle and BUSY_CYCLE_MS while the gateway says
     * busy, and the phase carries over at each change instead of restarting. 중단 follows the chat's own turn.
     */
    @Test
    fun zigSwaysTwiceAsFastWhileATurnRunsAndSettlesBackWhenItEnds() {
        rule.mainClock.autoAdvance = false
        val opus = ModelChoice("anthropic-subscription", "claude-opus-5-5", "Claude Opus 5.5")
        val model = AppModel(
            rule.activity.application,
            AppModelTestHooks(
                initialState = UiState(
                    screen = Screen.Chat,
                    connection = GatewaySocket.State.OPEN,
                    chat = ChatState(omo = "ready"),
                    models = ModelInfo(current = opus, options = listOf(opus)),
                ),
                decisions = { _, _ -> DecisionsPage() },
                answerDecision = { _, _ -> error("answer is not used") },
            ),
        )
        rule.setContent {
            ZigTheme {
                val state by model.ui.collectAsState()
                ZigApp(state, AppActions())
            }
        }
        model.handleEnvelope(snapshot("""{"main":false,"works":0,"state":"idle","rev":1}"""))
        rule.mainClock.advanceTimeByFrame()
        val center = rule.onNodeWithTag("head-avatar").getBoundsInRoot().left.value
        var phase = 0.0
        fun advance(ms: Long, cycleMs: Int) {
            val before = rule.mainClock.currentTime
            rule.mainClock.advanceTimeBy(ms)
            phase += (rule.mainClock.currentTime - before).toDouble() / cycleMs
        }
        fun assertSwing(label: String) {
            val expected = center + SWAY_DP * sin(2 * PI * phase).toFloat()
            val actual = rule.onNodeWithTag("head-avatar").getBoundsInRoot().left.value
            assertEquals("$label: phase $phase", expected, actual, 1f)
        }
        // idle: a quarter cycle later Zig is at the right edge
        advance(500, IDLE_CYCLE_MS)
        assertSwing("idle quarter")
        // a turn starts and the gateway reports it: the same 500ms now cover half a cycle, from the right edge through the center to the left edge
        model.handleEnvelope(turn("turn.started", seq = 1))
        model.handleEnvelope(activity(true, 0, "busy", 2))
        rule.waitForIdle()
        advance(500, BUSY_CYCLE_MS)
        assertSwing("busy half")
        rule.onNodeWithTag("interrupt").assertIsDisplayed()
        // the turn ends: back to the idle speed from where Zig is, not from the start
        model.handleEnvelope(turn("turn.completed", seq = 2))
        model.handleEnvelope(activity(false, 0, "idle", 3))
        rule.waitForIdle()
        advance(500, IDLE_CYCLE_MS)
        assertSwing("idle again, center")
        advance(500, IDLE_CYCLE_MS)
        assertSwing("idle again, right edge")
        rule.onNodeWithTag("interrupt").assertDoesNotExist()
    }

    private fun record(name: String, text: String) {
        val dir = File("build/qa").apply { mkdirs() }
        File(dir, name).writeText(text)
    }

    /** The gateway's `state.snapshot` reply to `hello`; [activity] is the main conversation's entry, or null for an older gateway. */
    private fun snapshot(activity: String?) = parseEnvelope(
        """{"v":1,"id":"s","ts":"2026-10-02T06:00:00.000Z","conv":"*","type":"state.snapshot","data":{"conversations":[{"id":"main","title":"main","threadId":null,"createdAt":"2026-10-02T00:00:00.000Z"}],${activity?.let { """"activity":{"main":$it},""" }.orEmpty()}"approvals":[],"sessionTransitions":[],"omo":"ready","stt":"none"}}""",
    )!!

    private fun activity(main: Boolean, works: Int, state: String, rev: Long) = parseEnvelope(
        """{"v":1,"id":"a$rev","ts":"2026-10-02T06:00:00.000Z","conv":"main","type":"activity.updated","data":{"main":$main,"works":$works,"state":"$state","rev":$rev}}""",
    )!!

    private fun stored(seq: Long, type: String, data: String = """{"status":"completed"}""") =
        """{"v":1,"id":"h$seq","ts":"2026-10-02T05:00:00.000Z","conv":"main","type":"$type","seq":$seq,"data":$data}"""

    private fun latestPage(vararg events: String) = parseEnvelope(
        """{"v":1,"id":"p","ts":"2026-10-02T06:00:00.000Z","conv":"main","type":"history","data":{"conv":"main","mode":"latest","hasMore":false,"events":[${events.joinToString(",")}]}}""",
    )!!

    private fun liveModel(models: ModelInfo? = null) = AppModel(
        rule.activity.application,
        AppModelTestHooks(
            initialState = UiState(screen = Screen.Chat, connection = GatewaySocket.State.OPEN, chat = ChatState(omo = "ready"), models = models),
            decisions = { _, _ -> DecisionsPage() },
            answerDecision = { _, _ -> error("answer is not used") },
        ),
    )

    private fun setContent(model: AppModel) = rule.setContent {
        ZigTheme {
            val state by model.ui.collectAsState()
            ZigApp(state, AppActions())
        }
    }

    /**
     * Reads Zig's left edge on every 16 ms test-clock frame and checks it against the literal DESIGN.md motion, not the
     * constants the avatar is built from: ±3dp around [center], one full sway per the period in effect, the phase carrying
     * over at every speed change. Every frame goes to `build/qa/[name]`; [sample] returns the full sways it saw, counted
     * as separate visits to the right edge.
     */
    private inner class SwayOracle(private val center: Float, private val name: String) {
        private var phase = 0.0
        private var atRightEdge = false
        private val rows = StringBuilder("segment,clock_ms,left_dp,top_dp,expected_left_dp\n")

        fun sample(segment: String, periodMs: Int, ms: Long): Int {
            var sways = 0
            val end = rule.mainClock.currentTime + ms
            while (rule.mainClock.currentTime < end) {
                val before = rule.mainClock.currentTime
                rule.mainClock.advanceTimeByFrame()
                phase += (rule.mainClock.currentTime - before).toDouble() / periodMs
                val bounds = rule.onNodeWithTag("head-avatar").getBoundsInRoot()
                val offset = bounds.left.value - center
                val expected = 3.0 * sin(2 * PI * phase)
                rows.append("$segment,${rule.mainClock.currentTime},${bounds.left.value},${bounds.top.value},${center + expected}\n")
                assertEquals("$segment at ${rule.mainClock.currentTime} ms (phase $phase)", expected, offset.toDouble(), 1.0)
                val rightEdge = offset >= 2.5f
                if (rightEdge && !atRightEdge) sways++
                atRightEdge = rightEdge
            }
            return sways
        }

        fun save() = record(name, rows.toString())
    }

    /**
     * The gateway's activity projection, not the chat's own turn, drives Zig: a delegated worker keeps him at the busy speed
     * while no turn runs here (so no 중단 button), and the newest history page with an old finished turn cannot slow him down.
     */
    @Test
    fun delegatedWorkMovesZigAtBusySpeedWithoutAnInterruptAndHistoryCannotStopIt() {
        rule.mainClock.autoAdvance = false
        val model = liveModel()
        setContent(model)
        rule.mainClock.advanceTimeByFrame()
        val zig = SwayOracle(rule.onNodeWithTag("head-avatar").getBoundsInRoot().left.value, "phase.csv")
        // worker only: the snapshot says busy, the chat's stored turns are all finished
        model.handleEnvelope(snapshot("""{"main":false,"works":1,"state":"busy","rev":7}"""))
        model.handleEnvelope(latestPage(stored(1, "turn.started"), stored(2, "turn.completed")))
        assertEquals("busy worker: two sways in 2000 ms", 2, zig.sample("busy-worker", 1000, 2000))
        rule.onNodeWithTag("interrupt").assertDoesNotExist()
        shoot("busy-worker")
        // the worker finished: back to one sway per 2000 ms
        model.handleEnvelope(activity(false, 0, "idle", 8))
        assertEquals("idle: one sway in 2000 ms", 1, zig.sample("idle", 2000, 2000))
        shoot("idle")
        // main only: a turn of this chat runs, so Zig is busy and 중단 shows
        model.handleEnvelope(turn("turn.started", seq = 3))
        model.handleEnvelope(activity(true, 0, "busy", 9))
        assertEquals("main only", 1, zig.sample("main-only", 1000, 1000))
        rule.onNodeWithTag("interrupt").assertIsDisplayed()
        // both: a worker joins the running turn
        model.handleEnvelope(activity(true, 1, "busy", 10))
        assertEquals("main and worker", 1, zig.sample("both", 1000, 1000))
        rule.onNodeWithTag("interrupt").assertIsDisplayed()
        // the turn ends first: 중단 goes away while the worker keeps Zig busy
        model.handleEnvelope(turn("turn.completed", seq = 4))
        model.handleEnvelope(activity(false, 1, "busy", 11))
        assertEquals("worker finishes last", 1, zig.sample("worker-finishes-last", 1000, 1000))
        rule.onNodeWithTag("interrupt").assertDoesNotExist()
        // the worker finishes last: idle again
        model.handleEnvelope(activity(false, 0, "idle", 12))
        assertEquals("idle again", 1, zig.sample("idle-again", 2000, 2000))
        zig.save()
    }

    /** The connected pill says the work state is still being checked until the gateway's projection says busy or idle. */
    @Test
    fun theHeaderSaysItIsCheckingTheWorkStateUntilTheGatewayReportsActivity() {
        val opus = ModelChoice("anthropic-subscription", "claude-opus-5-5", "Claude Opus 5.5")
        val model = liveModel(ModelInfo(current = opus, options = listOf(opus)))
        setContent(model)
        rule.onNodeWithText("작업 상태 확인 중").assertIsDisplayed()
        assertHeaderControlsDoNotOverlap("작업 상태 확인 중")
        shoot("chat-header-activity-unknown")
        model.handleEnvelope(snapshot("""{"main":false,"works":0,"state":"unknown","rev":1}"""))
        rule.onNodeWithText("작업 상태 확인 중").assertIsDisplayed()
        model.handleEnvelope(activity(false, 0, "idle", 2))
        rule.onNodeWithText("omo 연결됨").assertIsDisplayed()
        rule.onNodeWithText("작업 상태 확인 중").assertDoesNotExist()
        model.handleEnvelope(activity(false, 1, "busy", 3))
        rule.onNodeWithText("omo 연결됨").assertIsDisplayed()
        assertHeaderControlsDoNotOverlap("omo 연결됨")
    }

    private fun assertHeaderControlsDoNotOverlap(status: String) {
        val bounds = listOf("head-avatar", "inbox-open", "model-picker", "tts").map { rule.onNodeWithTag(it).assertIsDisplayed().getBoundsInRoot() } +
            rule.onNodeWithText(status).assertIsDisplayed().getBoundsInRoot()
        for (i in bounds.indices) for (j in i + 1 until bounds.size) {
            val (a, b) = bounds[i] to bounds[j]
            assertTrue("header controls overlap: $a $b", a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top)
        }
    }

    /**
     * The system's animation scale stretches both periods alike (2x: a busy sway takes 2000 ms, an idle one 4000 ms), and a
     * gateway socket that is not open holds Zig still at the centre of his column whatever the last activity said.
     */
    @Test
    fun motionScaleStretchesEverySwayAndAClosedGatewayHoldsZigStill() {
        rule.mainClock.autoAdvance = false
        val model = liveModel()
        setContent(model)
        rule.mainClock.advanceTimeByFrame()
        val center = rule.onNodeWithTag("head-avatar").getBoundsInRoot().left.value
        val zig = SwayOracle(center, "motion-scale.csv")
        model.handleEnvelope(snapshot("""{"main":false,"works":1,"state":"busy","rev":1}"""))
        motionScale.scaleFactor = 2f
        assertEquals("busy at scale 2: one sway per 2000 ms", 1, zig.sample("busy-scale2", 2000, 2000))
        model.handleEnvelope(activity(false, 0, "idle", 2))
        assertEquals("idle at scale 2: one sway per 4000 ms", 1, zig.sample("idle-scale2", 4000, 4000))
        motionScale.scaleFactor = 1f
        model.handleEnvelope(activity(false, 1, "busy", 3))
        model.onSocketState(GatewaySocket.State.CLOSED)
        rule.mainClock.advanceTimeByFrame()
        val still = rule.onNodeWithTag("head-avatar").getBoundsInRoot()
        assertEquals("a closed gateway parks Zig at the centre", center, still.left.value, 0.5f)
        rule.mainClock.advanceTimeBy(500)
        assertEquals(still, rule.onNodeWithTag("head-avatar").getBoundsInRoot())
        rule.onNodeWithText("게이트웨이 재연결 중").assertIsDisplayed()
        zig.save()
    }

    @Test
    @Config(qualifiers = "w720dp-h900dp-xxhdpi")
    fun delegatedWorkKeepsTheHeaderReadableOnTheUnfoldedScreen() = verifyDelegatedWorkHeader("busy-worker-720x900")

    @Test
    @Config(qualifiers = "w390dp-h460dp-xxhdpi")
    fun delegatedWorkKeepsTheHeaderReadableAboveTheKeyboard() = verifyDelegatedWorkHeader("busy-worker-keyboard")

    /** Both header texts fit with the other controls, a worker-only busy shows no 중단, and the composer stays below the header. */
    private fun verifyDelegatedWorkHeader(shot: String) {
        val opus = ModelChoice("anthropic-subscription", "claude-opus-5-5", "Claude Opus 5.5")
        val model = liveModel(ModelInfo(current = opus, options = listOf(opus)))
        setContent(model)
        model.handleEnvelope(
            latestPage(
                stored(1, "message.user", """{"text":"릴리스 노트 초안 잡아 줘","trust":"owner"}"""),
                stored(2, "turn.started"),
                stored(3, "message.final", """{"itemId":"m1","text":"작업자에게 맡겼어요. 끝나면 정리해서 드릴게요."}"""),
                stored(4, "turn.completed"),
            ),
        )
        assertHeaderControlsDoNotOverlap("작업 상태 확인 중")
        shoot("$shot-checking")
        model.handleEnvelope(snapshot("""{"main":false,"works":1,"state":"busy","rev":7}"""))
        rule.onNodeWithTag("interrupt").assertDoesNotExist()
        assertHeaderControlsDoNotOverlap("omo 연결됨")
        val headerBottom = listOf("head-avatar", "inbox-open", "model-picker", "tts").maxOf { rule.onNodeWithTag(it).getBoundsInRoot().bottom }
        val input = rule.onNodeWithTag("input").assertIsDisplayed().getBoundsInRoot()
        assertTrue("the composer ($input) starts below the header ($headerBottom)", input.top >= headerBottom)
        shoot(shot)
    }
}
