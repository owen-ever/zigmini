package dev.zigmini.app

import android.graphics.Bitmap
import android.graphics.Canvas
import androidx.activity.ComponentActivity
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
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
import dev.zigmini.app.ui.ImageLoader
import dev.zigmini.app.ui.LocalImageLoader
import dev.zigmini.app.ui.ZigApp
import dev.zigmini.app.ui.ZigTheme
import dev.zigmini.core.ActionAnswer
import dev.zigmini.core.ModelChoice
import dev.zigmini.core.ModelInfo
import dev.zigmini.core.ChatState
import dev.zigmini.core.GatewaySocket
import dev.zigmini.core.PairingStatus
import dev.zigmini.core.parseEnvelope
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import org.junit.Assert.assertEquals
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
    @get:Rule val rule = createAndroidComposeRule<ComponentActivity>()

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
}
