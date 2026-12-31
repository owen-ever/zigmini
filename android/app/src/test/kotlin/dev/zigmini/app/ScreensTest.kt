package dev.zigmini.app

import android.graphics.Bitmap
import android.graphics.Canvas
import android.os.Looper
import androidx.activity.ComponentActivity
import androidx.compose.material3.Typography
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.ExperimentalComposeUiApi
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.input.InputMode
import androidx.compose.ui.input.InputModeManager
import androidx.compose.ui.input.key.Key
import androidx.compose.ui.layout.findRootCoordinates
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalInputModeManager
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.semantics.SemanticsNode
import androidx.compose.ui.test.ExperimentalTestApi
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.SemanticsNodeInteraction
import androidx.compose.ui.test.assertAll
import androidx.compose.ui.test.assertContentDescriptionEquals
import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.assertHeightIsAtLeast
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertIsEnabled
import androidx.compose.ui.test.assertIsFocused
import androidx.compose.ui.test.assertIsNotEnabled
import androidx.compose.ui.test.assertIsNotSelected
import androidx.compose.ui.test.assertIsSelected
import androidx.compose.ui.test.assertTextContains
import androidx.compose.ui.test.assertTextEquals
import androidx.compose.ui.test.assertWidthIsAtLeast
import androidx.compose.ui.test.click
import androidx.compose.ui.test.getBoundsInRoot
import androidx.compose.ui.test.getUnclippedBoundsInRoot
import androidx.compose.ui.test.hasAnyAncestor
import androidx.compose.ui.test.hasClickAction
import androidx.compose.ui.test.hasTestTag
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.isEnabled
import androidx.compose.ui.test.isNotEnabled
import androidx.compose.ui.test.isNotSelected
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performKeyInput
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.test.performScrollToNode
import androidx.compose.ui.test.performTextInput
import androidx.compose.ui.test.performTextReplacement
import androidx.compose.ui.test.pressKey
import androidx.compose.ui.text.TextLayoutResult
import androidx.compose.ui.text.style.LineBreak
import androidx.compose.ui.unit.Density
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.height
import dev.zigmini.app.ui.AppActions
import dev.zigmini.app.ui.ImageLoader
import dev.zigmini.app.ui.LocalImageLoader
import dev.zigmini.app.ui.ThemeChoice
import dev.zigmini.app.ui.ZigApp
import dev.zigmini.app.ui.ZigProse
import dev.zigmini.app.ui.ZigTheme
import dev.zigmini.app.ui.clock
import dev.zigmini.core.ActionAnswer
import dev.zigmini.core.ActionRequest
import dev.zigmini.core.ChatState
import dev.zigmini.core.ClientMessages
import dev.zigmini.core.DecisionAnswerRequest
import dev.zigmini.core.DecisionAnswerResult
import dev.zigmini.core.DecisionCounters
import dev.zigmini.core.DecisionInfo
import dev.zigmini.core.DecisionResponse
import dev.zigmini.core.DecisionUpdate
import dev.zigmini.core.DecisionWork
import dev.zigmini.core.DecisionsPage
import dev.zigmini.core.Envelope
import dev.zigmini.core.GatewayEntry
import dev.zigmini.core.GatewayJson
import dev.zigmini.core.GatewaySocket
import dev.zigmini.core.InboxState
import dev.zigmini.core.ModelChoice
import dev.zigmini.core.ModelInfo
import dev.zigmini.core.Outbox
import dev.zigmini.core.OutboxEntry
import dev.zigmini.core.OutboxState
import dev.zigmini.core.QuestionAnswer
import dev.zigmini.core.ServedApp
import dev.zigmini.core.SlashCommand
import dev.zigmini.core.SubmitVia
import dev.zigmini.core.UiLanguage
import dev.zigmini.core.asActionRequest
import dev.zigmini.core.optionLabel
import dev.zigmini.core.parseEnvelope
import dev.zigmini.core.toJson
import java.io.File
import java.io.IOException
import java.time.LocalDate
import java.time.ZoneId
import kotlin.math.abs
import kotlinx.coroutines.CompletableDeferred
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import org.robolectric.shadows.ShadowToast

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
    fun theWaitingScreenShowsTheCodeAndCancel() {
        verifyWaiting("pairing-pending")
    }

    @Test
    @Config(qualifiers = "w320dp-h533dp-xhdpi")
    fun aSmallPhoneShowsTheWholeWaitingScreen() = verifyWaiting("pairing-pending-small")

    /** While the phone waits there is only what to do, the number, the time and Cancel, in both languages; then how it ended. */
    private fun verifyWaiting(name: String) {
        var cancelled = 0
        val gateways = listOf(GatewayEntry("a", "https://192.168.0.7:8702", 1, name = "Zig"), GatewayEntry("b", "https://zig.example.com", 2, name = "Bari"))
        val before = UiState(screen = Screen.Chat, chat = chat, gateways = gateways, activeGateway = "a", page = AppPage.More, morePage = MorePage.Gateway)
        val state = mutableStateOf(before)
        rule.setContent { ZigTheme { ZigApp(state.value, AppActions(cancelEnrollment = { cancelled++ })) } }
        rule.onNodeWithTag("enroll").performScrollTo()
        for ((lang, texts) in listOf(
            UiLanguage.EN to listOf("Look at the computer. If it shows the same number, press Allow there.", "About 10 min left", "Cancel"),
            UiLanguage.KO to listOf("컴퓨터 화면을 보세요. 같은 번호가 보이면 컴퓨터에서 허용을 누르세요.", "남은 시간 약 10분", "취소"),
        )) {
            state.value = before.copy(uiLanguage = lang, enrollWait = EnrollWait("5149", 541_000))
            rule.waitForIdle()
            rule.onNodeWithTag("code").assertIsDisplayed()
            for (text in texts) rule.onNodeWithText(text).assertIsDisplayed()
            for (tag in listOf("gateway-a", "scan", "server", "token", "enroll", "close-gateways", "chat-image")) rule.onNodeWithTag(tag).assertDoesNotExist()
            shoot("$name-${lang.name.lowercase()}")
        }
        rule.onNodeWithTag("enroll-cancel").performClick()
        assertEquals(1, cancelled)
        rule.runOnUiThread { rule.activity.onBackPressedDispatcher.onBackPressed() }
        assertEquals("Back does the same", 2, cancelled)
        state.value = before.copy(enrollWait = EnrollWait("5149", null, "The computer cannot be reached right now."))
        rule.onNodeWithTag("enroll-wait-message").assertIsDisplayed()
        state.value = before.copy(pairingMessage = "The enrollment was denied on the computer.")
        rule.onNodeWithTag("pairing-message").assertIsDisplayed()
        rule.onNodeWithTag("code").assertDoesNotExist()
        rule.onNodeWithTag("gateway-a").assertIsDisplayed()
        state.value = before.copy(screen = Screen.Pairing, page = AppPage.Chat, morePage = null, enrollWait = EnrollWait("5149", 541_000))
        rule.onNodeWithTag("code").assertIsDisplayed()
        rule.onNodeWithTag("scan").assertDoesNotExist()
    }

    @Test
    fun emptyServerShowsAddressEntryAndDisablesEnrollmentUntilATokenIsPasted() {
        val state = UiState(screen = Screen.Pairing, serverUrl = "")
        rule.setContent { ZigTheme { ZigApp(state, AppActions()) } }
        rule.onNodeWithTag("server").assertIsDisplayed()
        rule.onNodeWithTag("scan").assertIsEnabled()
        rule.onNodeWithTag("enroll").assertIsNotEnabled()
        rule.onNodeWithText("Enroll this device").assertIsDisplayed()
    }

    @Test
    fun theReenrollNoticeLeavesTheChatUsableAndOpensTheConnectionScreen() {
        val opened = mutableListOf<MorePage?>()
        val state = UiState(screen = Screen.Chat, connection = GatewaySocket.State.OPEN, chat = chat, reenroll = true)
        rule.setContent { ZigTheme { ZigApp(state, AppActions(openMore = { opened += it })) } }
        rule.onNodeWithTag("reenroll").assertIsDisplayed()
        rule.onNodeWithText("Allow once").performScrollTo().assertIsDisplayed()
        rule.onNodeWithTag("interrupt").assertIsDisplayed()
        shoot("chat-reenroll")
        rule.onNodeWithTag("reenroll-open").performClick()
        assertEquals(listOf<MorePage?>(MorePage.Gateway), opened)
    }

    /** Work 52664c6d: what needs the user stands above the messages in one box, one notice under the other; the error line keeps its own line above the composer. */
    @Test
    fun theNoticesStandAboveTheMessagesOneUnderTheOther() {
        var state by mutableStateOf(
            UiState(
                screen = Screen.Chat, connection = GatewaySocket.State.OPEN, chat = repliedChat(), uiLanguage = UiLanguage.KO, reenroll = true,
                versionNotice = VersionNotice("3.0.2-beta", "3.1.0-beta", updatable = true), updateLine = "업데이트 중 (3.0.2-beta → 3.1.0-beta): 내려받는 중",
                appUpdate = ServedApp(99, "3.1.0-beta", "0123456789abcdef".repeat(4)), notice = "보내지 못했습니다",
            ),
        )
        rule.setContent { ZigTheme { ZigApp(state, AppActions()) } }
        val rows = listOf("reenroll", "version-notice", "update-line", "app-update").map { it to rule.onNodeWithTag(it).assertIsDisplayed().getBoundsInRoot() }
        for ((a, b) in rows.zipWithNext()) assertTrue("${a.first} ${a.second} stands above ${b.first} ${b.second}", a.second.bottom <= b.second.top)
        val messages = rule.onNodeWithTag("messages").getBoundsInRoot()
        assertTrue("every notice stands above the messages $messages: $rows", rows.all { it.second.bottom <= messages.top })
        // each button is a 44dp press, and the new version is said in the language of the screen
        for (tag in listOf("reenroll-open", "version-update", "app-update-download")) {
            rule.onNodeWithTag(tag).assertIsDisplayed().assertHeightIsAtLeast(44.dp).assertWidthIsAtLeast(44.dp)
        }
        rule.onNodeWithText("새 3.1.0-beta 버전이 나왔습니다 (지금 3.0.2-beta).").assertIsDisplayed()
        // the error line is no notice of this kind: it keeps its own line, under the messages
        val error = rule.onNodeWithTag("notice").assertIsDisplayed().getBoundsInRoot()
        assertTrue("the error line $error stands under the messages $messages", error.top >= messages.bottom)
        shoot("chat-notices")
        state = state.copy(reenroll = false, versionNotice = null, updateLine = null, appUpdate = null)
        rule.onNodeWithTag("notices").assertDoesNotExist()
    }

    @Test
    fun chatShowsMessagesCardsAndInterruptWhileRunning() {
        val answers = mutableListOf<ActionAnswer>()
        val state = UiState(screen = Screen.Chat, connection = GatewaySocket.State.OPEN, chat = chat)
        rule.setContent { ZigTheme { ZigApp(state, AppActions(answer = { answers += it })) } }
        rule.onNodeWithTag("interrupt").assertIsDisplayed()
        shoot("chat")
        rule.onAllNodesWithTag("resolved").assertCountEquals(0)
        rule.onNodeWithText("Allow once").performClick()
        assertEquals(ActionAnswer.Value("a1", "Allow once"), answers.single())
    }

    @Test
    fun onlyTheNewestUserMessageShowsReadAndAPrecommentShowsAsANotice() {
        fun stored(seq: Int, type: String, data: String) =
            parseEnvelope("""{"v":1,"id":"s$seq","seq":$seq,"ts":"2026-09-26T06:10:00.000Z","conv":"main","type":"$type","data":$data}""")!!
        val chat = ChatState(omo = "ready").withHistory(listOf(
            stored(1, "message.user", """{"text":"첫 질문","trust":"owner"}"""),
            stored(2, "message.user", """{"text":"두 번째","trust":"owner"}"""),
            stored(3, "message.precomment", """{"text":"로그를 읽는 중입니다"}"""),
        ))
        val state = UiState(screen = Screen.Chat, connection = GatewaySocket.State.OPEN, chat = chat)
        rule.setContent { ZigTheme { ZigApp(state, AppActions()) } }
        // Improvement 33: the header is one merged TalkBack item, so its '읽음' tag is only in the unmerged tree.
        rule.onNodeWithTag("read-u2", useUnmergedTree = true).assertIsDisplayed()
        rule.onNodeWithTag("read-u1", useUnmergedTree = true).assertDoesNotExist()
        rule.onNodeWithTag("precomment-p3").assertIsDisplayed()
        rule.onNodeWithText("Note").assertIsDisplayed()
        shoot("chat-precomment")
    }

    /** Two messages of mine with their replies: the first reply is a notice and an answer, the second an answer alone. */
    private fun repliedChat(): ChatState {
        fun stored(seq: Int, type: String, data: String) =
            parseEnvelope("""{"v":1,"id":"s$seq","seq":$seq,"ts":"2026-09-26T06:10:00.000Z","conv":"main","type":"$type","data":$data}""")!!
        return ChatState(omo = "ready").withHistory(listOf(
            stored(1, "message.user", """{"text":"로그 확인해 줘","trust":"owner"}"""),
            stored(2, "message.precomment", """{"text":"로그를 읽는 중입니다"}"""),
            stored(3, "message.final", """{"itemId":"m3","text":"오류는 없습니다."}"""),
            stored(4, "message.user", """{"text":"고마워","trust":"owner"}"""),
            stored(5, "message.final", """{"itemId":"m5","text":"또 필요하면 말씀하세요."}"""),
        ))
    }

    /** Work 52664c6d: my message is a bubble at the right with its time and Read under it, and the rows of one reply stand under one head at the left. */
    @Test
    fun myMessageStandsAtTheRightAndTheRowsOfOneReplyShareOneHead() {
        val state = UiState(screen = Screen.Chat, connection = GatewaySocket.State.OPEN, chat = repliedChat())
        rule.setContent { ZigTheme { ZigApp(state, AppActions()) } }
        val width = rule.onRoot().getBoundsInRoot().right
        val mine = rule.onNodeWithText("고마워").assertIsDisplayed().getBoundsInRoot()
        val answer = rule.onNodeWithText("오류는 없습니다.").assertIsDisplayed().getBoundsInRoot()
        assertTrue("my message $mine stands at the right of the $width wide screen", width - mine.right < mine.left)
        assertTrue("the answer $answer stands at the left", answer.left < width - answer.right)
        val read = rule.onNodeWithTag("read-u4", useUnmergedTree = true).assertIsDisplayed().getBoundsInRoot()
        assertTrue("Read $read stands under my newest message $mine", read.top >= mine.bottom)
        // The times that show: my two messages and the two heads. The answer under its notice goes on without a head.
        rule.onAllNodesWithText(clock("2026-09-26T06:10:00.000Z"), useUnmergedTree = true).assertCountEquals(4)
        val notice = rule.onNodeWithTag("precomment-p2").assertIsDisplayed().getBoundsInRoot()
        assertTrue("the answer $answer follows its notice $notice", answer.top >= notice.bottom)
        // One day, one line above its first message; a phone shows the picture in both heads (improvement 937).
        rule.onAllNodesWithTag("day-line").assertCountEquals(1)
        rule.onAllNodesWithTag("bot-avatar", useUnmergedTree = true).assertCountEquals(2)
        shoot("chat-replies")
    }

    /** Improvement 901: the date stands in the middle of a line above the first row of each day, also when that row is a line of the gateway or a text that waits. */
    @Test
    fun aLineWithTheDateStandsAboveTheFirstRowOfEachDay() {
        fun noon(day: Int) = LocalDate.of(2025, 12, day).atTime(12, 0).atZone(ZoneId.systemDefault()).toInstant()
        fun event(seq: Int, day: Int, type: String, data: String) =
            parseEnvelope("""{"v":1,"id":"s$seq","seq":$seq,"ts":"${noon(day)}","conv":"main","type":"$type","data":$data}""")!!
        fun waits(id: String, day: Int, text: String) = OutboxEntry(id, "main", text, emptyList(), emptyList(), null, noon(day).toEpochMilli(), OutboxState.Sending)
        val state = UiState(
            screen = Screen.Chat, connection = GatewaySocket.State.OPEN, uiLanguage = UiLanguage.KO,
            chat = ChatState(omo = "ready", lang = UiLanguage.KO).withHistory(listOf(
                event(1, 28, "message.user", """{"text":"사진을 정리해 줘요","trust":"owner"}"""),
                event(2, 28, "message.final", """{"itemId":"b2","text":"네. 정리하겠습니다."}"""),
                event(3, 29, "notice", """{"message":"작업을 중단했습니다.","level":"info"}"""),
                event(4, 29, "message.final", """{"itemId":"b4","text":"사진을 모두 정리했습니다."}"""),
            )),
            outbox = Outbox(listOf(waits("o5", 27, "늦게 가는 글"), waits("o6", 30, "고마워요"))),
        )
        val theme = mutableStateOf(ThemeChoice.Light)
        rule.setContent { ZigTheme(theme.value) { ZigApp(state, AppActions()) } }
        val middle = rule.onRoot().getBoundsInRoot().right / 2
        fun top(text: String) = rule.onNodeWithText(text).assertIsDisplayed().getBoundsInRoot().top
        val lines = listOf("2025년 12월 28일 일요일", "2025년 12월 29일 월요일", "2025년 12월 30일 화요일")
        rule.onAllNodesWithTag("day-line").assertCountEquals(lines.size)
        val order = listOf(lines[0], "사진을 정리해 줘요", "네. 정리하겠습니다.", lines[1], "알림: 작업을 중단했습니다.", "사진을 모두 정리했습니다.", "늦게 가는 글", lines[2], "고마워요")
        assertEquals(order, order.sortedBy { top(it) })
        for (line in lines) {
            val at = rule.onNodeWithText(line).getBoundsInRoot()
            assertTrue("$line stands in the middle: $at", abs((at.left + at.right).value / 2 - middle.value) <= 1f)
        }
        shoot("chat-days-light")
        theme.value = ThemeChoice.Dark
        shoot("chat-days-dark")
    }

    @Test
    @Config(qualifiers = "w720dp-h900dp-xxhdpi")
    fun aWideChatShowsTheAgentsPictureInTheHeadOfEveryReply() {
        val state = UiState(screen = Screen.Chat, connection = GatewaySocket.State.OPEN, chat = repliedChat())
        rule.setContent { ZigTheme { ZigApp(state, AppActions()) } }
        rule.onAllNodesWithTag("bot-avatar", useUnmergedTree = true).assertCountEquals(2)
        shoot("chat-replies-720dp")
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
        val state = UiState(screen = Screen.Chat, connection = GatewaySocket.State.OPEN, chat = answer, serverUrl = "http://redacted75:8701")
        rule.setContent { ZigTheme { CompositionLocalProvider(LocalImageLoader provides loader) { ZigApp(state, AppActions()) } } }
        rule.waitForIdle()
        rule.onNodeWithTag("chat-image").assertIsDisplayed()
        rule.onNodeWithTag("chat-image-failed").assertIsDisplayed()
        rule.onNodeWithText("설치").assertIsDisplayed()
        assertEquals(setOf("http://redacted75:8702/zigmini-qr.png", "http://redacted75:8702/missing.png"), asked.toSet())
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
        val end = CompletableDeferred<Boolean>()
        val photo = Bitmap.createBitmap(300, 200, Bitmap.Config.ARGB_8888).apply { eraseColor(android.graphics.Color.GRAY) }.asImageBitmap()
        val loader = object : ImageLoader {
            override suspend fun load(url: String) = photo
            override suspend fun save(url: String): Boolean { saved += url; return end.await() }
        }
        val answer = ChatState(omo = "ready").withHistory(
            listOf(env("message.final", """{"itemId":"m1","text":"![캐릭터](/api/media/zig.png)"}""")),
        )
        val state = UiState(screen = Screen.Chat, connection = GatewaySocket.State.OPEN, chat = answer, serverUrl = "http://redacted75:8701")
        rule.setContent { ZigTheme { CompositionLocalProvider(LocalImageLoader provides loader) { ZigApp(state, AppActions()) } } }
        rule.waitForIdle()
        rule.onNodeWithTag("chat-image-save").performClick()
        rule.onNodeWithTag("chat-image-save").assertIsNotEnabled().assertTextEquals("…")
        end.complete(true)
        rule.onNodeWithTag("chat-image-save").assertIsEnabled()
        assertEquals("Saved to Photos (Pictures/zigmini)", ShadowToast.getTextOfLatestToast())
        assertEquals(listOf("http://redacted75:8701/api/media/zig.png"), saved)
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
        val state = UiState(screen = Screen.Chat, connection = GatewaySocket.State.OPEN, chat = sent, serverUrl = "http://redacted75:8701")
        rule.setContent { ZigTheme { CompositionLocalProvider(LocalImageLoader provides loader) { ZigApp(state, AppActions()) } } }
        rule.waitForIdle()
        rule.onAllNodesWithTag("chat-image").assertCountEquals(2)
        rule.onNodeWithText("이거 봐").assertIsDisplayed()
        assertEquals(
            setOf("http://redacted75:8701/api/media/up-20260928T101500-1a2b3c4d.jpg", "http://redacted75:8701/api/media/up-2.jpg"),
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
        rule.onNodeWithTag("attach-open").assertIsDisplayed()
        shoot("composer-attachments")
        rule.onAllNodesWithTag("attachment-remove")[0].performClick()
        rule.onAllNodesWithTag("attachment").assertCountEquals(1)
        rule.onNodeWithTag("send-images").performClick()
        assertEquals(listOf("p1"), removed)
        assertEquals(listOf(""), sentTexts)
    }

    @Test
    fun voiceControlsAreLeftOutWhileTheGatewaysVoiceSettingIsOff() {
        val idle = chat.apply(env("turn.completed", """{"status":"completed"}"""))
        var state by mutableStateOf(
            UiState(screen = Screen.Chat, connection = GatewaySocket.State.OPEN, chat = idle, ttsEnabled = true, recording = true, voiceAvailable = false),
        )
        rule.setContent { ZigTheme { ZigApp(state, AppActions()) } }
        rule.onNodeWithTag("ptt").assertDoesNotExist()
        rule.onNodeWithTag("ptt-cancel").assertDoesNotExist()
        rule.onNodeWithTag("input").assertIsDisplayed()
        rule.onNodeWithTag("attach-open").assertIsDisplayed()
        shoot("voice-off")
        // The voice switch is a row of the More page (work 52664c6d): it is left out there too.
        state = state.copy(page = AppPage.More)
        rule.onNodeWithTag("more").assertIsDisplayed()
        rule.onNodeWithTag("tts").assertDoesNotExist()
        state = state.copy(voiceAvailable = true)
        rule.onNodeWithTag("tts").performScrollTo().assertIsDisplayed()
        state = state.copy(page = AppPage.Chat)
        rule.onNodeWithTag("ptt").assertIsDisplayed()
        rule.onNodeWithTag("ptt-cancel").assertIsDisplayed()
    }

    @Test
    fun recordingTapSendsAndCancelDiscards() {
        val calls = mutableListOf<String>()
        val idle = chat.apply(env("turn.completed", """{"status":"completed"}"""))
        var state by mutableStateOf(UiState(screen = Screen.Chat, connection = GatewaySocket.State.OPEN, chat = idle))
        val actions = AppActions(pttStart = { calls += "start" }, pttStop = { calls += "stop" }, pttCancel = { calls += "cancel" })
        rule.setContent { ZigTheme { ZigApp(state, actions) } }
        rule.onNodeWithTag("ptt-cancel").assertDoesNotExist()
        rule.onNodeWithTag("ptt").assertContentDescriptionEquals("Tap to talk").performClick()
        state = state.copy(recording = true)
        rule.onNodeWithTag("ptt-cancel").assertIsDisplayed()
        // The microphone is an icon now: what it does stays in words, above the tools and as its name.
        rule.onNodeWithTag("composer-status").assertTextEquals("Recording · tap to send")
        rule.onNodeWithTag("ptt").assertContentDescriptionEquals("Recording · tap to send")
        shoot("recording")
        rule.onNodeWithTag("ptt-cancel").performClick()
        rule.onNodeWithTag("ptt").performClick()
        assertEquals(listOf("start", "cancel", "stop"), calls)
    }

    /** Work 52664c6d: the clip opens a menu. Its rows do what the photo button, a typed @ and a typed / do, and one says how a message is referred to. */
    @Test
    fun theClipOpensAMenuForPhotosMacFilesReferencesAndCommands() {
        val calls = mutableListOf<String>()
        val idle = chat.apply(env("turn.completed", """{"status":"completed"}"""))
        val state = UiState(screen = Screen.Chat, connection = GatewaySocket.State.OPEN, chat = idle, hostSupported = true, commands = listOf(todo))
        rule.setContent { ZigTheme { ZigApp(state, AppActions(pickImages = { calls += "photos" }, openHostFiles = { calls += "files:$it" })) } }
        rule.onNodeWithTag("attach-menu").assertDoesNotExist()
        rule.onNodeWithTag("attach-open").assertContentDescriptionEquals("Attach or refer").performClick()
        for (tag in listOf("attach", "attach-file", "attach-ref", "attach-command")) rule.onNodeWithTag(tag).assertIsDisplayed().assertIsEnabled()
        rule.onNodeWithText("Swipe a message to the left.").assertIsDisplayed()
        shoot("composer-clip-menu")
        rule.onNodeWithTag("attach").performClick()
        rule.onNodeWithTag("attach-menu").assertDoesNotExist()
        rule.onNodeWithTag("attach-open").performClick()
        rule.onNodeWithTag("attach-file").performClick()
        assertEquals(listOf("photos", "files:"), calls)
        // a skill or command: the draft becomes the lone slash that opens the composer's own menu
        rule.onNodeWithTag("attach-open").performClick()
        rule.onNodeWithTag("attach-command").performClick()
        rule.onNodeWithTag("input").assertTextEquals("/")
        rule.onNodeWithTag("slash-menu").assertIsDisplayed()
        // a command is a draft of its own: with words in the draft that row waits, and the reference row only closes the menu
        rule.onNodeWithTag("input").performTextReplacement("보낼 글")
        rule.onNodeWithTag("attach-open").performClick()
        rule.onNodeWithTag("attach-command").assertIsNotEnabled()
        rule.onNodeWithTag("attach-ref").performClick()
        rule.onNodeWithTag("attach-menu").assertDoesNotExist()
        rule.onNodeWithTag("input").assertTextEquals("보낼 글")
    }

    /** The narrowest phone with the largest text while an answer is written: every tool keeps its 44dp press inside the card, side by side. */
    @Test
    @Config(qualifiers = "w320dp-h640dp-xxhdpi")
    fun everyToolOfTheComposerKeepsItsPressOnTheNarrowestPhoneWithLargeText() {
        val state = UiState(screen = Screen.Chat, connection = GatewaySocket.State.OPEN, chat = chat)
        rule.setContent {
            ZigTheme { CompositionLocalProvider(LocalDensity provides Density(LocalDensity.current.density, 1.5f)) { ZigApp(state, AppActions()) } }
        }
        val width = rule.onRoot().getBoundsInRoot().right
        val tools = listOf("memo-open", "attach-open", "ptt", "interrupt", "send").map { it to rule.onNodeWithTag(it).assertIsDisplayed().getBoundsInRoot() }
        for ((tag, box) in tools) {
            assertTrue("$tag $box is a 44dp press", box.right - box.left >= 44.dp && box.bottom - box.top >= 44.dp)
            assertTrue("$tag $box stays inside the $width wide screen", box.left >= 0.dp && box.right <= width)
        }
        for ((a, b) in tools.zipWithNext()) assertTrue("${a.first} ${a.second} stands before ${b.first} ${b.second}", a.second.right <= b.second.left)
        shoot("composer-320-large-text")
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
    fun typingInTheMemoGoesOnAtItsWordsWhenAnotherDevicesWordsGoInAboveThem() {
        var state by mutableStateOf(UiState(screen = Screen.Chat, connection = GatewaySocket.State.OPEN, chat = chat, memoOpen = true))
        rule.setContent { ZigTheme { ZigApp(state, AppActions(editMemo = { state = state.copy(memoText = it) })) } }
        rule.onNodeWithTag("memo").performClick()
        rule.onNodeWithTag("memo").performTextInput("bread")
        assertEquals("bread", state.memoText)
        state = state.copy(memoText = "milk\nbread")
        rule.waitForIdle()
        rule.onNodeWithTag("memo").performTextInput("!")
        assertEquals("milk\nbread!", state.memoText)
    }

    @Test
    fun theMemoOpensWhileTheInputHasFocus() {
        var state by mutableStateOf(UiState(screen = Screen.Chat, connection = GatewaySocket.State.OPEN, chat = chat))
        rule.setContent { ZigTheme { ZigApp(state, AppActions(setMemoOpen = { state = state.copy(memoOpen = it) })) } }
        rule.onNodeWithTag("input").performClick()
        rule.onNodeWithText("Memo").performClick()
        rule.onNodeWithTag("memo").assertIsDisplayed()
        rule.onNodeWithTag("input").assertDoesNotExist()
        rule.onNodeWithTag("memo-close").performClick()
        rule.onNodeWithTag("memo").assertDoesNotExist()
        rule.onNodeWithTag("input").assertIsDisplayed()
    }

    @Test
    fun theOpenMemoHidesTheComposerAndTheAppUpdateAndFillsTheChat() {
        var state by mutableStateOf(
            UiState(
                screen = Screen.Chat, connection = GatewaySocket.State.OPEN, chat = chat, memoText = "첫 줄\n둘째 줄\n셋째 줄",
                appUpdate = ServedApp(99, "0.9.0-beta.3", "0123456789abcdef".repeat(4)),
            ),
        )
        rule.setContent { ZigTheme { ZigApp(state, AppActions(setMemoOpen = { state = state.copy(memoOpen = it) })) } }
        rule.onNodeWithTag("app-update-version").assertIsDisplayed()
        shoot("memo-closed")
        state = state.copy(memoOpen = true)
        rule.onNodeWithTag("app-update-version").assertDoesNotExist()
        rule.onNodeWithTag("input").assertDoesNotExist()
        val memo = rule.onNodeWithTag("memo").assertIsDisplayed().getUnclippedBoundsInRoot()
        assertTrue("memo field ${memo.height} fills the chat", memo.height > 500.dp)
        shoot("memo-open")
        rule.onNodeWithTag("memo-close").performClick()
        rule.onNodeWithTag("input").assertIsDisplayed()
        rule.onNodeWithTag("app-update-version").assertIsDisplayed()
    }

    @Test
    fun backClosesTheMemo() {
        val calls = mutableListOf<Boolean>()
        val state = UiState(screen = Screen.Chat, connection = GatewaySocket.State.OPEN, chat = chat, memoOpen = true, memoText = "쪽지")
        rule.setContent { ZigTheme { ZigApp(state, AppActions(setMemoOpen = { calls += it })) } }
        rule.runOnUiThread { rule.activity.onBackPressedDispatcher.onBackPressed() }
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
            openPage = { state = state.copy(page = it) },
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
                state = state.copy(page = AppPage.Chat, focusAction = d.originalActionId)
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
        rule.onNodeWithTag("page-chat").performClick()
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
                screen = Screen.Chat, connection = GatewaySocket.State.OPEN, chat = chat, page = AppPage.Inbox,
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
                screen = Screen.Chat, connection = GatewaySocket.State.OPEN, chat = chat, page = AppPage.Inbox,
                inbox = inboxOf(live, stale, approval, counters = DecisionCounters(pending = 2, needsReview = 1, unresolved = 3, required = 3)),
            ),
        )
        rule.setContent { ZigTheme { ZigApp(inbox.state, inbox.actions) } }
        val list = rule.onNodeWithTag("inbox-list")

        // a stale question reads its questions, options and descriptions in place, as tags that cannot be picked
        list.performScrollToNode(hasText("어디까지 진행할까요?") and inItem("d-stale"))
        rule.onNode(hasText("[범위]") and inItem("d-stale")).assertIsDisplayed()
        rule.onAllNodes(hasTestTag("decision-choice") and inItem("d-stale")).assertCountEquals(4)
        rule.onAllNodes(hasTestTag("answer-choice") and inItem("d-stale")).assertCountEquals(0)
        rule.onAllNodes(hasText("MVP") and hasClickAction() and inItem("d-stale")).assertCountEquals(0)
        rule.onNode(hasText("어디까지 진행할까요?") and inItem("d-stale")).assertIsDisplayed().performClick()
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
                screen = Screen.Chat, connection = GatewaySocket.State.OPEN, chat = chat, page = AppPage.Inbox,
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
                screen = Screen.Chat, connection = GatewaySocket.State.OPEN, chat = chat, page = AppPage.Inbox,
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
                screen = Screen.Chat, connection = GatewaySocket.State.CLOSED, chat = chat, page = AppPage.Inbox,
                inbox = inboxOf(live, counters = DecisionCounters(pending = 1, unresolved = 1, required = 1)),
            ),
        )
        rule.setContent { ZigTheme { ZigApp(inbox.state, inbox.actions) } }
        rule.onNodeWithTag("inbox-offline").assertIsDisplayed()
        rule.onNode(hasText("Yes") and inItem("d-live")).assertIsNotEnabled().performClick()
        rule.onNode(hasTestTag("decision-submit") and inItem("d-live")).assertIsNotEnabled().performClick()
        assertTrue(inbox.sent.isEmpty())
        shoot("inbox-offline")

        // reconnected, but the list request failed: the error offers a retry
        inbox.state = inbox.state.copy(connection = GatewaySocket.State.OPEN, inboxError = "게이트웨이 오류 503: decision_unavailable")
        rule.onNodeWithTag("inbox-offline").assertDoesNotExist()
        rule.onNodeWithTag("inbox-retry").performClick()
        assertEquals(1, inbox.reloads)

        // the gateway could not take the answer (503), then did not reply at all: the pick stays and the id is reused
        rule.onNode(hasText("Yes") and inItem("d-live")).performClick()
        rule.onNode(hasTestTag("decision-submit") and inItem("d-live")).performClick()
        inbox.settle("d-live", DecisionAnswerResult.Unavailable(503, "decision_unavailable"))
        rule.onNode(hasTestTag("decision-failure") and inItem("d-live")).assertIsDisplayed()
        rule.onNode(hasText("Yes") and inItem("d-live")).assertIsSelected()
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
                screen = Screen.Chat, connection = GatewaySocket.State.OPEN, chat = chat, page = AppPage.Inbox,
                inbox = inboxOf(long, other, counters = DecisionCounters(pending = 2, unresolved = 2, required = 2)),
            ),
        )
        // The short screen is the room an open keyboard leaves: the bar is not there then.
        rule.setContent { ZigTheme { ZigApp(inbox.state, inbox.actions, keyboardOpen = true) } }
        shoot("inbox-long")
        val list = rule.onNodeWithTag("inbox-list")
        list.performScrollToNode(hasTestTag("decision-detail-toggle") and inItem("d-long"))
        rule.onNode(hasTestTag("decision-detail-toggle") and inItem("d-long")).assertIsDisplayed()
        list.performScrollToNode(hasText(options[5]) and inItem("d-long"))
        rule.onNode(hasText(options[5]) and inItem("d-long")).performClick()
        list.performScrollToNode(hasTestTag("decision-submit") and inItem("d-long"))
        rule.onNode(hasTestTag("decision-submit") and inItem("d-long")).assertIsDisplayed().performClick()
        // the panel's own header stays put while its list scrolls
        rule.onNodeWithTag("inbox-title").assertIsDisplayed()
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
        // an id-less card bound by its exact alias answers through the shared HTTP contract: pick, then send (never input.action)
        val inA1 = hasAnyAncestor(hasTestTag("action-a1"))
        rule.onNode(hasText(optionLabel("Allow once")) and hasClickAction() and inA1).performScrollTo().performClick()
        rule.onNode(hasTestTag("decision-submit") and inA1).performScrollTo().assertIsEnabled().performClick()
        val (id, request) = inbox.sent.single()
        assertEquals("d-a1", id)
        assertEquals(DecisionAnswerRequest(2, request.submissionId, "answer", DecisionResponse.Value("Allow once")), request)
        assertTrue(inbox.answers.isEmpty())
        // while it is in flight the card is inert and the inbox cannot send the same decision
        rule.onNode(hasTestTag("card-state") and inA1).assertTextEquals("Sending…")
        rule.onNode(hasTestTag("decision-submit") and inA1).assertIsNotEnabled().performClick()
        rule.onAllNodes(hasTestTag("answer-choice") and inA1).assertCountEquals(3).assertAll(isNotEnabled())
        assertEquals(1, inbox.sent.size)
        rule.onNodeWithTag("inbox-open").performClick()
        rule.onAllNodes(hasTestTag("answer-choice") and inItem("d-a1")).assertCountEquals(3).assertAll(isNotEnabled())
        rule.onNode(hasTestTag("decision-submit") and inItem("d-a1")).assertIsNotEnabled().performClick()
        // the gateway accepted it: submitted, not delivered, so neither side offers it again and both show the answer
        inbox.settle(
            "d-a1",
            DecisionAnswerResult.Accepted(permission.copy(revision = 3, status = "submitted", allowedActions = emptyList(), answer = DecisionResponse.Value("Allow once").toJson())),
        )
        rule.onAllNodes(hasTestTag("decision-submit") and inItem("d-a1")).assertCountEquals(0)
        rule.onNode(hasTestTag("decision-status") and inItem("d-a1")).assertTextEquals("Delivering")
        rule.onNodeWithTag("page-chat").performClick()
        rule.onAllNodes(hasTestTag("decision-submit") and inA1).assertCountEquals(0)
        rule.onAllNodes(hasTestTag("answer-choice") and inA1).assertCountEquals(0)
        rule.onNode(hasText("My answer: Allow once") and inA1).assertIsDisplayed()
        // The decision is not resolved yet: the head of its card links to its inbox item.
        rule.onAllNodes(hasTestTag("card-open-inbox") and inA1).assertCountEquals(1)
        assertEquals(1, inbox.sent.size)
        assertTrue(inbox.answers.isEmpty())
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
    fun aReconnectReplacesTheListWithTheServerSnapshotAndAnUnansweredHttpAnswerIsRetriedAsIs() {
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
        // the bound card's answer goes out over HTTP and holds the decision's slot until the gateway replies
        val inA1 = hasAnyAncestor(hasTestTag("action-a1"))
        rule.onNode(hasText(optionLabel("Allow once")) and hasClickAction() and inA1).performScrollTo().performClick()
        rule.onNode(hasTestTag("decision-submit") and inA1).performScrollTo().performClick()
        val (id, request) = inbox.sent.single()
        assertEquals("d-a1", id)
        assertEquals(DecisionAnswerRequest(1, request.submissionId, "answer", DecisionResponse.Value("Allow once")), request)
        assertTrue(inbox.answers.isEmpty())
        rule.onNode(hasTestTag("card-state") and inA1).assertTextEquals("Sending…")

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
        assertEquals(1, inbox.sent.size)
        // the HTTP answer is still on its way: the snapshot does not free its slot, so neither surface sends d-a1 again
        rule.onAllNodes(hasTestTag("answer-choice") and inItem("d-a1")).assertCountEquals(3).assertAll(isNotEnabled())

        // no reply ever came: the outcome is unknown, so the card keeps the pick and offers the very same request again
        inbox.settle("d-a1", null)
        rule.onNodeWithTag("page-chat").performClick()
        rule.onNodeWithTag("inbox-badge", useUnmergedTree = true).assertTextEquals("2")
        rule.onNode(hasTestTag("decision-failure") and inA1).assertIsDisplayed()
        rule.onNode(hasText(optionLabel("Allow once")) and inA1).assertIsSelected()
        rule.onNode(hasTestTag("decision-submit") and inA1).assertIsEnabled().performClick()
        assertEquals(2, inbox.sent.size)
        assertEquals(inbox.sent[0].second, inbox.sent[1].second)
        assertTrue(inbox.answers.isEmpty())
    }

    @Test
    fun moreAsksForTheNextPageOnceAndAppendsItBelowTheFirst() {
        val newest = decision("d-1", 1, "2026-09-30T03:50:00.000Z", "첫 페이지 질문", options = listOf("A", "B"))
        val page1 = DecisionsPage(listOf(newest), DecisionCounters(pending = 2, unresolved = 2, required = 2), nextCursor = "c1")
        val inbox = Inbox(
            UiState(
                screen = Screen.Chat, connection = GatewaySocket.State.OPEN, chat = chat, page = AppPage.Inbox,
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
                screen = Screen.Chat, connection = GatewaySocket.State.OPEN, chat = chat, page = AppPage.Inbox,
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
        rule.onNode(hasText("Waiting for an answer") and inItem("d-new")).assertIsDisplayed()
        rule.onAllNodes(hasText("Deadline passed") and inItem("d-new")).assertCountEquals(0)
        shoot("inbox-replacement")

        // the replacement card in the chat answers and continues in place with the new decision's own choices
        rule.onNodeWithTag("page-chat").performClick()
        rule.onAllNodesWithTag("action-work:w1::rep-7").assertCountEquals(1)
        rule.onNodeWithTag("messages").performScrollToNode(hasTestTag("action-work:w1::rep-7"))
        val inCard = hasAnyAncestor(hasTestTag("action-work:w1::rep-7"))
        rule.onNode(hasText("No deadline · Question") and inCard).assertIsDisplayed()
        rule.onAllNodes(hasTestTag("answer-choice") and inCard).assertCountEquals(3).assertAll(isEnabled())
        rule.onNode(hasTestTag("decision-submit") and hasText("Answer and continue") and inCard).assertIsNotEnabled()
        rule.onAllNodes(hasTestTag("card-open-inbox") and inCard).assertCountEquals(1)
        assertEquals(1, inbox.sent.size)
        // the inbox offers the same decision; this time it is answered there
        rule.onNodeWithTag("inbox-open").performClick()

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
    fun anInboxItemIsDeletedAfterAnInlineConfirmationThatSaysWhenTheQuestionIsCancelled() {
        val waiting = decision("d-wait", 1, "2026-09-30T03:40:00.000Z", "배포할까요?", options = listOf("배포", "보류"))
        val answered = decision(
            "d-answered", 3, "2026-09-30T03:30:00.000Z", "로그 보관 기간은?", options = listOf("7일", "30일"),
            status = "needs_review", binding = "unknown", allowed = listOf("recheck"),
        ).copy(submissionId = "sub-1", answer = buildJsonObject { put("value", "7일") }, reason = "receipt_unknown")
        val sending = decision("d-sent", 2, "2026-09-30T03:20:00.000Z", "테스트 DB를 비울까요?", options = listOf("예", "아니오"), status = "submitted", allowed = emptyList())
        val dismissed = mutableListOf<String>()
        val state = UiState(
            screen = Screen.Chat, connection = GatewaySocket.State.OPEN, chat = chat, page = AppPage.Inbox,
            inbox = inboxOf(waiting, answered, sending, counters = DecisionCounters(pending = 1, submitted = 1, needsReview = 1, unresolved = 3, required = 3)),
        )
        rule.setContent { ZigTheme { ZigApp(state, AppActions(dismissDecision = { dismissed += it })) } }
        val list = rule.onNodeWithTag("inbox-list")
        list.performScrollToNode(hasTestTag("decision-dismiss") and inItem("d-wait"))
        rule.onNode(hasTestTag("decision-dismiss") and inItem("d-wait")).performClick()
        list.performScrollToNode(hasTestTag("decision-dismiss-confirm") and inItem("d-wait"))
        rule.onNode(hasTestTag("decision-dismiss-confirm") and inItem("d-wait")).assertIsDisplayed()
        rule.onNode(hasText("gets a cancel", substring = true) and inItem("d-wait")).assertIsDisplayed()
        rule.onNode(hasTestTag("decision-dismiss-yes") and inItem("d-wait"), useUnmergedTree = true).assertExists()
        rule.onNode(hasText("Cancel the question and delete") and inItem("d-wait"), useUnmergedTree = true).assertExists()
        shoot("inbox-dismiss-cancel-confirm")
        rule.onNode(hasTestTag("decision-dismiss-no") and inItem("d-wait")).performClick()
        rule.onNode(hasTestTag("decision-dismiss-confirm") and inItem("d-wait")).assertDoesNotExist()
        assertTrue(dismissed.isEmpty())

        list.performScrollToNode(hasTestTag("decision-dismiss") and inItem("d-answered"))
        rule.onNode(hasTestTag("decision-dismiss") and inItem("d-answered")).performClick()
        list.performScrollToNode(hasTestTag("decision-dismiss-yes") and inItem("d-answered"))
        rule.onNode(hasText("The question and answer history stays", substring = true) and inItem("d-answered")).assertIsDisplayed()
        shoot("inbox-dismiss-hide-confirm")
        rule.onNode(hasTestTag("decision-dismiss-yes") and inItem("d-answered")).performClick()
        assertEquals(listOf("d-answered"), dismissed)
        rule.onNode(hasTestTag("decision-dismiss") and inItem("d-sent")).assertDoesNotExist()
    }

    @Test
    fun theHeaderKeepsEveryControlOnOneRowAt390dp() = verifyOneRowHeader("chat-header-inbox")

    @Test
    @Config(qualifiers = "w360dp-h780dp-xxhdpi")
    fun theHeaderKeepsEveryControlOnOneRowAt360dp() = verifyOneRowHeader("chat-header-360dp")

    /** Galaxy Z Fold8 (redacted) cover screen, 1248 px wide, at an assumed xxhdpi density. */
    @Test
    @Config(qualifiers = "w416dp-h657dp-xxhdpi")
    fun theHeaderKeepsEveryControlOnOneRowOnTheFoldCoverScreen() = verifyOneRowHeader("chat-header-416dp")

    /** The head keeps the model, New session and the connection on one row; the inbox says its count in the bar under the page. */
    private fun verifyOneRowHeader(shot: String) {
        val opus = ModelChoice("anthropic-subscription", "claude-opus-5-5", "Claude Opus 5.5")
        var connection by mutableStateOf(GatewaySocket.State.OPEN)
        rule.setContent {
            ZigTheme {
                ZigApp(
                    UiState(
                        screen = Screen.Chat,
                        connection = connection,
                        chat = ChatState(omo = "ready"),
                        models = ModelInfo(current = opus, options = listOf(opus)),
                        inbox = inboxOf(counters = DecisionCounters(pending = 12, needsReview = 3, unresolved = 15, required = 15)),
                    ),
                    AppActions(),
                )
            }
        }
        rule.onNodeWithTag("inbox-badge", useUnmergedTree = true).assertTextEquals("15")
        rule.onNodeWithTag("inbox-open").assertContentDescriptionEquals("Inbox, 15 need a check")
        // The voice switch is a row of the More page now (MoreScreenTest names it and turns it on).
        rule.onNodeWithTag("tts").assertDoesNotExist()
        assertHeaderOnOneRow("Checking the work state")
        shoot("$shot-checking")
        connection = GatewaySocket.State.CLOSED
        assertHeaderOnOneRow("Reconnecting to the gateway")
        shoot("$shot-reconnecting")
    }

    private fun assertHeaderOnOneRow(status: String) {
        val width = rule.onRoot().getBoundsInRoot().right
        // The connection is the node that says [status]: its dot and its word are one control.
        val bounds = listOf("model-picker", "new-session").map { rule.onNodeWithTag(it).assertIsDisplayed().getBoundsInRoot() } +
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
        rule.onNodeWithTag("inbox-title").assertIsFocused()
        rule.onNodeWithTag("inbox-title").performKeyInput { pressKey(Key.Escape) }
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
        rule.onNodeWithText("Skill").assertIsDisplayed()
        shoot("slash-menu")
        // typing narrows the list; a tap fills the draft with the command and a space, and sends nothing
        rule.onNodeWithTag("input").performTextInput("fr")
        rule.onAllNodesWithTag("slash-item").assertCountEquals(1)
        rule.onNodeWithText("/skill:frontend").performClick()
        rule.onNodeWithTag("slash-menu").assertDoesNotExist()
        rule.onNodeWithTag("input").assertTextContains("/skill:frontend ")
        assertTrue(sent.isEmpty())
        // the composer's Send (the question card above has its own Send) sends the command text as an ordinary message and clears the draft
        rule.onNodeWithTag("send").assertContentDescriptionEquals("Send").performClick()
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
                screen = Screen.Chat, connection = GatewaySocket.State.OPEN, chat = idle, serverUrl = "http://redacted75:8701",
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

    // ---- Zig in the header ----

    private fun turn(type: String, seq: Long) = Envelope(
        type = type,
        conv = "main",
        ts = "2026-10-01T00:00:00.000Z",
        data = GatewayJson.parseToJsonElement("""{"status":"completed"}"""),
        seq = seq,
    )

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

    /** [keyboardOpen]: the short screen of a test is the room an open keyboard leaves, so the bar is not there. */
    private fun setContent(model: AppModel, keyboardOpen: Boolean = false) = rule.setContent {
        ZigTheme {
            val state by model.ui.collectAsState()
            ZigApp(state, AppActions(), keyboardOpen)
        }
    }

    /**
     * The work status icon of the bar, which took the place of Zig in the head (work 52664c6d), is in the middle of its item
     * and stands there on every 16 ms test-clock frame of one second.
     */
    private fun assertZigStandsStill(label: String) {
        val item = rule.onNodeWithTag("status-toggle").getBoundsInRoot()
        val place = rule.onNodeWithTag("head-avatar", useUnmergedTree = true).getBoundsInRoot()
        assertEquals("$label: the icon is 20dp wide", 20.dp, place.right - place.left)
        assertEquals("$label: in the middle of its item", (item.left + item.right).value / 2, (place.left + place.right).value / 2, 0.5f)
        val end = rule.mainClock.currentTime + 1000
        while (rule.mainClock.currentTime < end) {
            rule.mainClock.advanceTimeByFrame()
            assertEquals("$label at ${rule.mainClock.currentTime} ms", place, rule.onNodeWithTag("head-avatar", useUnmergedTree = true).getBoundsInRoot())
        }
    }

    /**
     * Zig never moves (improvement 826): not while the gateway is connected, not while a turn or a delegated worker runs, and
     * not when the connection drops. 중단 follows the chat's own turn: a worker alone shows none, and the newest history page
     * with an old finished turn changes nothing.
     */
    @Test
    fun zigStandsStillWhateverTheGatewaySaysAndInterruptFollowsTheChatsOwnTurn() {
        rule.mainClock.autoAdvance = false
        val model = liveModel()
        setContent(model)
        rule.mainClock.advanceTimeByFrame()
        assertZigStandsStill("connected, no activity yet")
        // worker only: the snapshot says busy, the chat's stored turns are all finished
        model.handleEnvelope(snapshot("""{"main":false,"works":1,"state":"busy","rev":7}"""))
        model.handleEnvelope(latestPage(stored(1, "turn.started"), stored(2, "turn.completed")))
        assertZigStandsStill("busy worker")
        rule.onNodeWithTag("interrupt").assertDoesNotExist()
        shoot("busy-worker")
        model.handleEnvelope(activity(false, 0, "idle", 8))
        assertZigStandsStill("idle")
        shoot("idle")
        // main only: a turn of this chat runs, so 중단 shows
        model.handleEnvelope(turn("turn.started", seq = 3))
        model.handleEnvelope(activity(true, 0, "busy", 9))
        assertZigStandsStill("main only")
        rule.onNodeWithTag("interrupt").assertIsDisplayed()
        // both: a worker joins the running turn
        model.handleEnvelope(activity(true, 1, "busy", 10))
        assertZigStandsStill("main and worker")
        rule.onNodeWithTag("interrupt").assertIsDisplayed()
        // the turn ends first: 중단 goes away while the worker still runs
        model.handleEnvelope(turn("turn.completed", seq = 4))
        model.handleEnvelope(activity(false, 1, "busy", 11))
        assertZigStandsStill("worker finishes last")
        rule.onNodeWithTag("interrupt").assertDoesNotExist()
        // the connection drops while the worker still runs
        model.onSocketState(GatewaySocket.State.CLOSED)
        assertZigStandsStill("connection lost")
        rule.onNodeWithText("Reconnecting to the gateway").assertIsDisplayed()
        shoot("connection-lost")
    }

    /** The connected pill says the work state is still being checked until the gateway's projection says busy or idle. */
    @Test
    fun theHeaderSaysItIsCheckingTheWorkStateUntilTheGatewayReportsActivity() {
        val opus = ModelChoice("anthropic-subscription", "claude-opus-5-5", "Claude Opus 5.5")
        val model = liveModel(ModelInfo(current = opus, options = listOf(opus)))
        setContent(model)
        rule.onNodeWithText("Checking the work state").assertIsDisplayed()
        assertHeaderControlsDoNotOverlap("Checking the work state")
        shoot("chat-header-activity-unknown")
        model.handleEnvelope(snapshot("""{"main":false,"works":0,"state":"unknown","rev":1}"""))
        rule.onNodeWithText("Checking the work state").assertIsDisplayed()
        model.handleEnvelope(activity(false, 0, "idle", 2))
        rule.onNodeWithText("Connected").assertIsDisplayed()
        rule.onNodeWithText("Checking the work state").assertDoesNotExist()
        shoot("chat-header-engine-connected")
        model.handleEnvelope(activity(false, 1, "busy", 3))
        rule.onNodeWithText("Connected").assertIsDisplayed()
        assertHeaderControlsDoNotOverlap("Connected")
    }

    private fun assertHeaderControlsDoNotOverlap(status: String) {
        val bounds = listOf("model-picker", "new-session").map { rule.onNodeWithTag(it).assertIsDisplayed().getBoundsInRoot() } +
            rule.onNodeWithText(status).assertIsDisplayed().getBoundsInRoot()
        for (i in bounds.indices) for (j in i + 1 until bounds.size) {
            val (a, b) = bounds[i] to bounds[j]
            assertTrue("header controls overlap: $a $b", a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top)
        }
    }

    @Test
    @Config(qualifiers = "w720dp-h900dp-xxhdpi")
    fun delegatedWorkKeepsTheHeaderReadableOnTheUnfoldedScreen() = verifyDelegatedWorkHeader("busy-worker-720x900")

    @Test
    @Config(qualifiers = "w390dp-h460dp-xxhdpi")
    fun delegatedWorkKeepsTheHeaderReadableAboveTheKeyboard() = verifyDelegatedWorkHeader("busy-worker-keyboard", keyboardOpen = true)

    /** Both header texts fit with the other controls, a worker-only busy shows no 중단, and the composer stays below the header. */
    private fun verifyDelegatedWorkHeader(shot: String, keyboardOpen: Boolean = false) {
        val opus = ModelChoice("anthropic-subscription", "claude-opus-5-5", "Claude Opus 5.5")
        val model = liveModel(ModelInfo(current = opus, options = listOf(opus)))
        setContent(model, keyboardOpen)
        model.handleEnvelope(
            latestPage(
                stored(1, "message.user", """{"text":"릴리스 노트 초안 잡아 줘","trust":"owner"}"""),
                stored(2, "turn.started"),
                stored(3, "message.final", """{"itemId":"m1","text":"작업자에게 맡겼어요. 끝나면 정리해서 드릴게요."}"""),
                stored(4, "turn.completed"),
            ),
        )
        assertHeaderControlsDoNotOverlap("Checking the work state")
        shoot("$shot-checking")
        model.handleEnvelope(snapshot("""{"main":false,"works":1,"state":"busy","rev":7}"""))
        rule.onNodeWithTag("interrupt").assertDoesNotExist()
        assertHeaderControlsDoNotOverlap("Connected")
        val headerBottom = listOf("model-picker", "new-session", "connection-status").maxOf { rule.onNodeWithTag(it).getBoundsInRoot().bottom }
        val input = rule.onNodeWithTag("input").assertIsDisplayed().getBoundsInRoot()
        assertTrue("the composer ($input) starts below the header ($headerBottom)", input.top >= headerBottom)
        shoot(shot)
    }

    // ---- one decision, answered from its chat card or from the inbox (task 5) ----

    private fun decisionUpdate(decision: DecisionInfo, counters: DecisionCounters) = Envelope(
        type = "decision.updated",
        conv = "main",
        ts = "2026-10-02T06:10:00.000Z",
        data = buildJsonObject {
            put("decision", GatewayJson.encodeToJsonElement(DecisionInfo.serializer(), decision))
            put("counters", GatewayJson.encodeToJsonElement(DecisionCounters.serializer(), counters))
        },
        seq = null,
    )

    /** The chat card the gateway emitted for [d]: its action id is the decision's alias and it carries the decision id (B1). */
    private fun card(d: DecisionInfo) =
        env("action.request", GatewayJson.encodeToJsonElement(ActionRequest.serializer(), d.asActionRequest()).toString())

    private fun inCard(actionId: String) = hasAnyAncestor(hasTestTag("action-$actionId"))

    private fun textLayout(node: SemanticsNodeInteraction): TextLayoutResult {
        val layouts = mutableListOf<TextLayoutResult>()
        checkNotNull(node.fetchSemanticsNode().config[SemanticsActions.GetTextLayoutResult].action).invoke(layouts)
        return layouts.single()
    }

    private val q1 = """[{"id":"q1","header":"방식","question":"로그인 유지 방식을 어느 쪽으로 바꿀까요?","multiSelect":false,
        "options":[{"label":"A","description":"A안: 세션 유지 방식을 그대로 둡니다"},{"label":"B","description":"B안: 토큰 갱신으로 바꿉니다"}]}]"""
    private val loginWork = DecisionWork("w1", "로그인 화면 리팩터링", "waiting_input")
    private val dLive = decision("d-live", 1, "2026-10-02T06:00:00.000Z", "로그인 유지 방식", method = "question", questions = q1, work = loginWork)
    private val dResume = decision(
        "d-resume", 2, "2026-10-02T05:50:00.000Z", "로그인 유지 방식 (재개)", method = "question", questions = q1,
        binding = "expired", reason = "timeout", allowed = listOf("resume", "recheck"), work = loginWork, deadlineAt = 1790740800000,
    )
    private val pickA = DecisionResponse.Answers(mapOf("q1" to QuestionAnswer(listOf("A"))))
    private val dialogue = listOf(
        env("message.user", """{"text":"로그인 유지 방식 바꾸는 작업 맡겨 줘","trust":"owner"}"""),
        env("message.final", """{"itemId":"m1","text":"작업자에게 맡겼어요. 질문이 오면 카드로 보여 드릴게요."}"""),
    )

    /**
     * The real AppModel behind the screens, with only the gateway I/O replaced (unresolved page, detail GET, answer POST,
     * socket frame), so every click runs the actual shared detail/submission/review transitions of both surfaces. A reply
     * can be held behind a Deferred so in-flight states are observable.
     */
    private inner class Live(
        events: List<Envelope>,
        private val page: () -> DecisionsPage,
        private val detail: suspend (String) -> DecisionInfo = { error("no decision detail for $it") },
        private val reply: suspend (String, DecisionAnswerRequest) -> DecisionAnswerResult?,
    ) {
        val frames = mutableListOf<String>()
        val requests = mutableListOf<Pair<String, DecisionAnswerRequest>>()
        val detailCalls = mutableListOf<String>()
        val model = AppModel(
            rule.activity.application,
            AppModelTestHooks(
                initialState = UiState(screen = Screen.Chat, connection = GatewaySocket.State.OPEN, chat = ChatState(omo = "ready").withHistory(events)),
                initialHistory = events,
                sendFrame = { frames += it; true },
                decisions = { _, _ -> page() },
                decision = { id -> detailCalls += id; detail(id) },
                answerDecision = { id, request -> requests += id to request; reply(id, request) },
            ),
        )

        /** MainActivity's wiring of the decision actions, plus the detail retry the chat card exposes. */
        val actions = AppActions(
            send = model::sendText,
            answer = model::answer,
            openPage = model::openPage,
            submitDecision = model::submitDecision,
            confirmLatest = model::confirmLatest,
            retryDecisionDetail = model::retryDecisionDetail,
            loadMoreDecisions = model::loadMoreDecisions,
            reloadDecisions = model::reloadDecisions,
            openOriginal = model::openOriginal,
            focusHandled = model::focusHandled,
        )

        /** [keyboardOpen]: the short screen of a test is the room an open keyboard leaves, so the bar is not there. */
        fun show(keyboardOpen: Boolean = false) = rule.setContent {
            ZigTheme {
                val state by model.ui.collectAsState()
                ZigApp(state, actions, keyboardOpen)
            }
        }

        /** Runs what the model posted to the main thread (a released reply, a reloaded page) and lets Compose settle. */
        fun settle() {
            shadowOf(Looper.getMainLooper()).idle()
            rule.waitForIdle()
        }

        fun update(decision: DecisionInfo, counters: DecisionCounters) {
            model.handleEnvelope(decisionUpdate(decision, counters))
            settle()
        }
    }

    /** Scrolls the chat to [matcher] and returns its node; everything on a long card is asserted and tapped in view. */
    private fun chatNode(matcher: SemanticsMatcher): SemanticsNodeInteraction {
        rule.onNodeWithTag("messages").performScrollToNode(matcher)
        return rule.onNode(matcher)
    }

    private fun inboxNode(matcher: SemanticsMatcher): SemanticsNodeInteraction {
        rule.onNodeWithTag("inbox-list").performScrollToNode(matcher)
        return rule.onNode(matcher)
    }

    /**
     * B-CARD: the expired question is answered and continued from its chat card, the live one from the inbox; each is one
     * canonical decision on both surfaces: one HTTP request against the shown revision, one submission id, the pick shown
     * as 전달 중 until the gateway's decision.updated delivers it, then a terminal card and a smaller badge.
     */
    @Test
    fun aQuestionIsAnsweredFromItsChatCardOrTheInboxThroughTheSameDecision() {
        val resumeReply = CompletableDeferred<DecisionAnswerResult?>()
        val liveReply = CompletableDeferred<DecisionAnswerResult?>()
        var page = DecisionsPage(listOf(dLive, dResume), DecisionCounters(pending = 2, unresolved = 2, required = 2))
        val canonical = mapOf(dLive.id to dLive, dResume.id to dResume)
        val live = Live(
            dialogue + card(dResume) + card(dLive),
            page = { page },
            detail = { canonical.getValue(it) },
            reply = { id, _ -> if (id == dResume.id) resumeReply.await() else liveReply.await() },
        )
        live.show()
        // the cards fetched their decisions by id; the unresolved page was not needed for that
        assertEquals(setOf(dLive.id, dResume.id), live.detailCalls.toSet())
        val inResume = inCard("card-d-resume")
        // the expired question answers in place: resume and recheck, the link to its inbox item in its head, and no 원문 보기
        chatNode(hasTestTag("decision-recheck") and inResume).assertIsDisplayed()
        chatNode(hasTestTag("decision-submit") and hasText("Answer and continue") and inResume).assertIsDisplayed().assertIsNotEnabled()
        rule.onAllNodes(hasTestTag("card-open-inbox") and inResume).assertCountEquals(1)
        rule.onAllNodesWithTag("decision-original").assertCountEquals(0)
        chatNode(hasText("A") and hasClickAction() and inResume).assertTextContains("A안: 세션 유지 방식을 그대로 둡니다").performClick()
        rule.onNode(hasText("A") and inResume).assertIsSelected()
        shoot("card")
        chatNode(hasTestTag("decision-submit") and inResume).assertIsEnabled().performClick()

        val (id, request) = live.requests.single()
        assertEquals(dResume.id, id)
        assertEquals(DecisionAnswerRequest(2, request.submissionId, "resume", pickA), request)
        assertTrue(request.submissionId, uuid.matches(request.submissionId))
        // in flight: the card is inert and says so; a second press sends nothing
        rule.onNode(hasTestTag("card-state") and inResume).assertTextEquals("Sending…")
        chatNode(hasTestTag("decision-submit") and inResume).assertIsNotEnabled().performClick()
        rule.onAllNodes(hasTestTag("answer-choice") and inResume).assertCountEquals(2).assertAll(isNotEnabled())
        assertEquals(1, live.requests.size)
        // the inbox holds the same slot: its item is 보내는 중 and cannot send either
        rule.onNodeWithTag("inbox-open").performClick()
        live.settle()
        rule.onNode(hasTestTag("decision-status") and inItem("d-resume")).assertTextEquals("Sending")
        rule.onAllNodes(hasTestTag("answer-choice") and inItem("d-resume")).assertCountEquals(2).assertAll(isNotEnabled())
        inboxNode(hasTestTag("decision-submit") and inItem("d-resume")).assertIsNotEnabled().performClick()
        assertEquals(1, live.requests.size)

        // accepted: 전달 중 with the answer on both surfaces, nothing more to send, and not yet delivered
        val submitted = dResume.copy(
            revision = 3, status = "submitted", allowedActions = emptyList(), submissionId = request.submissionId, submissionMode = "resume",
            answer = pickA.toJson(), answerRoute = "follow_up_command",
        )
        resumeReply.complete(DecisionAnswerResult.Accepted(submitted))
        live.settle()
        rule.onNode(hasTestTag("decision-status") and inItem("d-resume")).assertTextEquals("Delivering")
        inboxNode(hasText("My answer: A") and inItem("d-resume")).assertIsDisplayed()
        rule.onAllNodes(hasTestTag("decision-submit") and inItem("d-resume")).assertCountEquals(0)
        shoot("inbox")
        rule.onNodeWithTag("page-chat").performClick()
        rule.onNodeWithTag("inbox-badge", useUnmergedTree = true).assertTextEquals("2")
        rule.onNode(hasTestTag("card-state") and inResume).assertTextContains("The answer is on its way", substring = true)
        chatNode(hasText("My answer: A") and inResume).assertIsDisplayed()
        rule.onAllNodes(hasTestTag("decision-submit") and inResume).assertCountEquals(0)
        rule.onAllNodes(hasTestTag("answer-choice") and inResume).assertCountEquals(0)
        shoot("submitted")

        // decision.updated is the delivery receipt: the card is terminal, the inbox drops the item, the badge shrinks
        page = DecisionsPage(listOf(dLive), DecisionCounters(pending = 1, unresolved = 1, required = 1))
        live.update(submitted.copy(revision = 4, status = "delivered"), DecisionCounters(pending = 1, unresolved = 1, required = 1))
        rule.onNode(hasTestTag("card-state") and inResume).assertTextContains("The answer was delivered", substring = true)
        chatNode(hasText("My answer: A") and inResume).assertIsDisplayed()
        rule.onAllNodes(hasTestTag("decision-submit") and inResume).assertCountEquals(0)
        rule.onAllNodes(hasTestTag("decision-recheck") and inResume).assertCountEquals(0)
        rule.onNodeWithTag("inbox-badge", useUnmergedTree = true).assertTextEquals("1")
        rule.onNodeWithTag("inbox-open").performClick()
        live.settle()
        rule.onNodeWithTag("decision-d-resume").assertDoesNotExist()

        // the other direction: the live question is answered in the inbox with a pick and a note (the pick turns off its typed answer)
        inboxNode(hasText("B") and hasClickAction() and inItem("d-live")).assertTextContains("B안: 토큰 갱신으로 바꿉니다").performClick()
        inboxNode(hasTestTag("question-text") and inItem("d-live")).assertIsNotEnabled()
        inboxNode(hasTestTag("answer-comment") and inItem("d-live")).performTextInput("C안도 검토")
        inboxNode(hasTestTag("decision-submit") and hasText("Send the answer") and inItem("d-live")).assertIsEnabled().performClick()
        val (liveId, liveRequest) = live.requests.last()
        val pickB = DecisionResponse.Answers(mapOf("q1" to QuestionAnswer(listOf("B"))), "C안도 검토")
        assertEquals(dLive.id, liveId)
        assertEquals(DecisionAnswerRequest(1, liveRequest.submissionId, "answer", pickB), liveRequest)
        assertNotEquals(request.submissionId, liveRequest.submissionId)
        // the chat card holds the same slot while the inbox's request is on its way
        rule.onNodeWithTag("page-chat").performClick()
        val inLive = inCard("card-d-live")
        rule.onNode(hasTestTag("card-state") and inLive).assertTextEquals("Sending…")
        rule.onAllNodes(hasTestTag("answer-choice") and inLive).assertCountEquals(2).assertAll(isNotEnabled())
        rule.onNode(hasTestTag("decision-submit") and inLive).assertIsNotEnabled()
        val liveSubmitted = dLive.copy(
            revision = 2, status = "submitted", allowedActions = emptyList(), submissionId = liveRequest.submissionId, submissionMode = "answer",
            answer = pickB.toJson(), answerRoute = "live_response",
        )
        liveReply.complete(DecisionAnswerResult.Accepted(liveSubmitted))
        live.settle()
        chatNode(hasText("My answer: B / C안도 검토") and inLive).assertIsDisplayed()
        rule.onAllNodes(hasTestTag("decision-submit") and inLive).assertCountEquals(0)
        live.update(liveSubmitted.copy(revision = 3, status = "delivered"), DecisionCounters())
        rule.onNode(hasTestTag("card-state") and inLive).assertTextContains("The answer was delivered", substring = true)
        rule.onAllNodesWithTag("inbox-badge", useUnmergedTree = true).assertCountEquals(0)
        shoot("delivered")
        assertEquals(2, live.requests.size)
        assertTrue("decision-backed cards never use input.action: " + live.frames, live.frames.isEmpty())
        record(
            "task5-card-trace.json",
            Json { prettyPrint = true }.encodeToString(
                JsonObject.serializer(),
                buildJsonObject {
                    put("chatCard", "action-card-d-resume")
                    put("chatRequest", request.toJson())
                    put("inboxItem", "decision-d-live")
                    put("inboxRequest", liveRequest.toJson())
                    put("distinctSubmissionIds", live.requests.map { it.second.submissionId }.toSet().size)
                    put("httpPosts", live.requests.size)
                    put("socketFrames", live.frames.size)
                    put("detailGets", JsonArray(live.detailCalls.map(::JsonPrimitive)))
                    put("finalRevisions", buildJsonObject { put(dResume.id, 4); put(dLive.id, 3) })
                    put("finalBadge", 0)
                },
            ),
        )
    }

    /** B-CARD-FAIL: a card whose decision is unknown reads its question and sends nothing; a failed detail GET offers a retry (B5). */
    @Test
    fun aCardWaitsForItsDecisionAndRetriesAFailedDetailInPlace() {
        val gate = CompletableDeferred<DecisionInfo>()
        var detailCall = 0
        val live = Live(
            dialogue + card(dResume),
            page = { DecisionsPage(counters = DecisionCounters(pending = 1, unresolved = 1, required = 1)) },
            detail = { if (++detailCall == 1) throw IOException("gateway unreachable") else gate.await() },
            reply = { _, _ -> error("nothing may be sent before the decision is known") },
        )
        live.show()
        val inResume = inCard("card-d-resume")
        // failed: the card says so, its choices read as tags, and nothing taps into a send
        chatNode(hasTestTag("card-retry") and inResume).assertIsDisplayed()
        rule.onNode(hasTestTag("card-state") and inResume).assertIsDisplayed()
        rule.onAllNodes(hasTestTag("decision-choice") and inResume).assertCountEquals(2)
        chatNode(hasText("A안: 세션 유지 방식을 그대로 둡니다") and inResume).assertIsDisplayed()
        rule.onAllNodes(hasTestTag("answer-choice") and inResume).assertCountEquals(0)
        rule.onAllNodes(hasTestTag("decision-submit") and inResume).assertCountEquals(0)
        chatNode(hasText("A") and inResume).performClick()
        assertTrue(live.requests.isEmpty())
        assertTrue(live.frames.isEmpty())
        shoot("card-detail-failed")
        // retry: loading, still inert
        chatNode(hasTestTag("card-retry") and inResume).performClick()
        live.settle()
        assertEquals(2, detailCall)
        rule.onNode(hasTestTag("card-state") and inResume).assertTextEquals("Checking…")
        rule.onAllNodesWithTag("card-retry").assertCountEquals(0)
        rule.onAllNodes(hasTestTag("decision-submit") and inResume).assertCountEquals(0)
        chatNode(hasText("A") and inResume).performClick()
        assertTrue(live.requests.isEmpty())
        shoot("card-loading")
        // loaded: the form and the resume controls appear against the loaded decision
        gate.complete(dResume)
        live.settle()
        chatNode(hasTestTag("decision-submit") and hasText("Answer and continue") and inResume).assertIsDisplayed().assertIsNotEnabled()
        rule.onAllNodes(hasTestTag("answer-choice") and inResume).assertCountEquals(2).assertAll(isEnabled())
        rule.onNode(hasTestTag("card-state") and inResume).assertIsDisplayed()
        assertTrue(live.requests.isEmpty())
    }

    /** B-CARD-FAIL: a delivered decision renders its recorded answer from the detail alone; no action.resolved was loaded. */
    @Test
    fun aTerminalDecisionShowsItsDeliveredAnswerFromTheDetailWithoutAnActionResolved() {
        val done = decision(
            "d-done", 5, "2026-10-02T05:30:00.000Z", "로그인 유지 방식", method = "question", questions = q1,
            status = "delivered", binding = "closed", allowed = emptyList(), answer = pickA.toJson().toString(), work = loginWork,
        ).copy(submissionMode = "answer", answerRoute = "live_response")
        val live = Live(
            dialogue + card(done),
            page = { DecisionsPage() },
            detail = { done },
            reply = { _, _ -> error("a terminal decision takes no answer") },
        )
        live.show()
        val inDone = inCard("card-d-done")
        chatNode(hasText("My answer: A") and inDone).assertIsDisplayed()
        rule.onNode(hasTestTag("card-state") and inDone).assertTextContains("The answer was delivered", substring = true)
        rule.onAllNodes(hasTestTag("decision-submit") and inDone).assertCountEquals(0)
        rule.onAllNodes(hasTestTag("decision-recheck") and inDone).assertCountEquals(0)
        rule.onAllNodes(hasTestTag("answer-choice") and inDone).assertCountEquals(0)
        rule.onAllNodes(hasTestTag("decision-choice") and inDone).assertCountEquals(2)
        chatNode(hasText("A안: 세션 유지 방식을 그대로 둡니다") and inDone).assertIsDisplayed()
        rule.onAllNodesWithTag("resolved").assertCountEquals(0)
        chatNode(hasText("A") and inDone).performClick()
        assertTrue(live.requests.isEmpty())
        assertTrue(live.frames.isEmpty())
        shoot("terminal")
    }

    /** B-CARD-FAIL: an expired permission card offers only a fresh approval or a recheck, and neither carries an answer (B7). */
    @Test
    fun anExpiredPermissionCardOnlyAsksForAFreshApprovalOrARecheckWithoutAnAnswer() {
        val permission = decision(
            "d-perm", 3, "2026-10-02T05:40:00.000Z", "권한 요청: bash", detail = "rm -rf build/ && ./gradlew assembleRelease",
            options = listOf("Allow once", "Allow always", "Deny"), permission = true, binding = "expired", reason = "timeout",
            allowed = listOf("request_permission", "recheck"), work = DecisionWork("w2", "릴리스 빌드", "waiting_input"), deadlineAt = 1790740500000,
        )
        val replies = ArrayDeque<DecisionAnswerResult?>(
            listOf(
                DecisionAnswerResult.Accepted(permission.copy(revision = 4, reason = "request_permission_requested")),
                DecisionAnswerResult.Accepted(permission.copy(revision = 5, reason = "recheck_requested")),
            ),
        )
        val live = Live(
            dialogue + card(permission),
            page = { DecisionsPage(listOf(permission), DecisionCounters(pending = 1, unresolved = 1, required = 1)) },
            detail = { permission },
            reply = { _, _ -> replies.removeFirst() },
        )
        live.show()
        val inPerm = inCard("card-d-perm")
        // the old choices read as tags and are never buttons again
        chatNode(hasTestTag("decision-recheck") and inPerm).assertIsDisplayed()
        rule.onAllNodes(hasTestTag("answer-choice") and inPerm).assertCountEquals(0)
        for (option in listOf("Allow once", "Allow always", "Deny")) {
            rule.onAllNodes(hasText(optionLabel(option)) and hasClickAction()).assertCountEquals(0)
        }
        rule.onAllNodes(hasTestTag("decision-choice") and inPerm).assertCountEquals(3)
        rule.onNode(hasTestTag("card-state") and inPerm).assertIsDisplayed()
        shoot("permission")
        chatNode(hasTestTag("decision-submit") and hasText("Ask for a new approval") and inPerm).assertIsEnabled().performClick()
        live.settle()
        chatNode(hasTestTag("decision-recheck") and inPerm).assertIsEnabled().performClick()
        live.settle()
        val (renewal, recheck) = live.requests.map { it.second }
        assertEquals(listOf("d-perm", "d-perm"), live.requests.map { it.first })
        assertEquals(DecisionAnswerRequest(3, renewal.submissionId, "request_permission", null), renewal)
        assertEquals(DecisionAnswerRequest(4, recheck.submissionId, "recheck", null), recheck)
        assertNotEquals(renewal.submissionId, recheck.submissionId)
        assertTrue(live.frames.isEmpty())
    }

    /** B-CARD-FAIL: a replaced card stays read-only and points to its replacement, which is its own fresh decision (B11). */
    @Test
    fun aReplacedCardStaysReadOnlyAndItsReplacementAnswersFresh() {
        val scopeQ = """[{"id":"scope","question":"어디까지 테스트할까요?","options":[{"label":"단위"},{"label":"통합"}],"multiSelect":false}]"""
        val freshQ = """[{"id":"scope","question":"지금 기준으로 어디까지 테스트할까요?","options":[{"label":"단위"},{"label":"통합"},{"label":"E2E"}],"multiSelect":false}]"""
        val payWork = DecisionWork("w1", "결제 모듈 수정", "waiting_input")
        val old = decision(
            "d-old", 6, "2026-09-30T03:40:00.000Z", "테스트 범위", method = "question", questions = scopeQ,
            status = "closed", binding = "unknown", allowed = emptyList(), reason = "superseded", work = payWork, deadlineAt = null,
        ).copy(supersededBy = "d-new")
        val fresh = DecisionInfo(
            id = "d-new", revision = 1, scope = "work:w1", workId = "w1", sourceRequestId = "rep-7", legacyActionId = null, method = "question",
            payload = GatewayJson.parseToJsonElement("""{"title":"테스트 범위 (재확인)","detail":"","options":[],"questions":$freshQ}"""),
            bindingState = "closed", deadlineAt = null, status = "pending", reason = "report_only", createdAt = "2026-09-30T03:55:00.000Z",
            work = payWork, allowedActions = listOf("resume", "recheck"),
        )
        val canonical = mapOf(old.id to old, fresh.id to fresh)
        val live = Live(
            dialogue + card(old) + card(fresh),
            page = { DecisionsPage(listOf(fresh), DecisionCounters(pending = 1, unresolved = 1, required = 1)) },
            detail = { canonical.getValue(it) },
            reply = { _, request ->
                DecisionAnswerResult.Accepted(fresh.copy(revision = 2, status = "submitted", allowedActions = emptyList(), answer = checkNotNull(request.response).toJson()))
            },
        )
        live.show()
        val inOld = inCard("card-d-old")
        val inNew = inCard("work:w1::rep-7")
        // the replaced card: its state, read-only choices, no controls, no answer of its own
        chatNode(hasTestTag("card-replacement") and inOld).assertIsDisplayed()
        chatNode(hasTestTag("card-state") and inOld).assertIsDisplayed()
        rule.onAllNodes(hasTestTag("decision-choice") and inOld).assertCountEquals(2)
        rule.onAllNodes(hasTestTag("answer-choice") and inOld).assertCountEquals(0)
        rule.onAllNodes(hasTestTag("decision-submit") and inOld).assertCountEquals(0)
        rule.onAllNodes(hasTestTag("decision-recheck") and inOld).assertCountEquals(0)
        rule.onAllNodes(hasText("My answer", substring = true) and inOld).assertCountEquals(0)
        shoot("replacement")
        // its link brings the replacement into view
        rule.onNode(hasTestTag("card-replacement") and inOld).performClick()
        live.settle()
        rule.onNodeWithTag("action-work:w1::rep-7").assertIsDisplayed()
        assertNull(live.model.ui.value.focusAction)
        // the replacement is its own decision: a fresh form with its own options, nothing preselected, answered and continued
        rule.onAllNodes(hasTestTag("answer-choice") and inNew).assertCountEquals(3).assertAll(isEnabled() and isNotSelected())
        rule.onNode(hasTestTag("decision-submit") and hasText("Answer and continue") and inNew).assertIsNotEnabled()
        chatNode(hasText("E2E") and hasClickAction() and inNew).performClick()
        chatNode(hasTestTag("decision-submit") and inNew).assertIsEnabled().performClick()
        live.settle()
        val (id, request) = live.requests.single()
        assertEquals(fresh.id, id)
        assertEquals(DecisionAnswerRequest(1, request.submissionId, "resume", DecisionResponse.Answers(mapOf("scope" to QuestionAnswer(listOf("E2E"))))), request)
        chatNode(hasText("My answer: E2E") and inNew).assertIsDisplayed()
        rule.onAllNodes(hasText("My answer", substring = true) and inOld).assertCountEquals(0)
        assertTrue(live.frames.isEmpty())
    }

    /** B-CARD-FAIL: a grouped question sends only once every required question has an answer (B7). */
    @Test
    fun aGroupedQuestionCannotBeSentFromTheCardUntilEveryRequiredAnswerIsPicked() {
        val twoQuestions = """[{"id":"q1","header":"방식","question":"로그인 유지 방식을 어느 쪽으로 바꿀까요?","multiSelect":false,
            "options":[{"label":"A","description":"A안: 세션 유지 방식을 그대로 둡니다"},{"label":"B","description":"B안: 토큰 갱신으로 바꿉니다"}]},
            {"id":"q2","question":"테스트는 어디까지 할까요?","multiSelect":true,"options":[{"label":"단위"},{"label":"통합"}]}]"""
        val grouped = decision("d-two", 1, "2026-10-02T06:00:00.000Z", "로그인 유지 방식과 테스트", method = "question", questions = twoQuestions, work = loginWork)
        val live = Live(
            dialogue + card(grouped),
            page = { DecisionsPage(listOf(grouped), DecisionCounters(pending = 1, unresolved = 1, required = 1)) },
            detail = { grouped },
            reply = { _, request ->
                DecisionAnswerResult.Accepted(grouped.copy(revision = 2, status = "submitted", allowedActions = emptyList(), answer = checkNotNull(request.response).toJson()))
            },
        )
        live.show()
        val inTwo = inCard("card-d-two")
        chatNode(hasText("A") and hasClickAction() and inTwo).performClick()
        // q2 is required too: the send stays inert and says why
        chatNode(hasTestTag("decision-submit") and inTwo).assertIsNotEnabled().performClick()
        chatNode(hasTestTag("decision-hint") and inTwo).assertIsDisplayed()
        // decision prose keeps the inherited body style (tracking, line height) while breaking Korean lines between words
        val hintStyle = textLayout(chatNode(hasTestTag("decision-hint") and inTwo)).layoutInput.style
        val body = Typography().bodyLarge
        assertEquals(body.letterSpacing, hintStyle.letterSpacing)
        assertEquals(body.lineHeight, hintStyle.lineHeight)
        assertEquals(ZigProse.lineBreak, hintStyle.lineBreak)
        assertEquals(LineBreak.WordBreak.Phrase, hintStyle.lineBreak.wordBreak)
        assertTrue(live.requests.isEmpty())
        chatNode(hasText("단위") and hasClickAction() and inTwo).performClick()
        chatNode(hasText("통합") and hasClickAction() and inTwo).performClick()
        rule.onAllNodes(hasTestTag("decision-hint") and inTwo).assertCountEquals(0)
        chatNode(hasTestTag("decision-submit") and inTwo).assertIsEnabled().performClick()
        live.settle()
        val (id, request) = live.requests.single()
        assertEquals(grouped.id, id)
        assertEquals(
            DecisionAnswerRequest(1, request.submissionId, "answer", DecisionResponse.Answers(mapOf("q1" to QuestionAnswer(listOf("A")), "q2" to QuestionAnswer(listOf("단위", "통합"))))),
            request,
        )
        chatNode(hasText("My answer: A / 단위, 통합") and inTwo).assertIsDisplayed()
    }

    /**
     * B-CARD-FAIL: a 409 in the chat keeps the lost answer as a reference and locks the decision on both surfaces; the
     * review in the chat unlocks the same decision in the inbox, where a fresh pick goes out with the new revision and a
     * new submission id, and the lost pick is never replayed (B9).
     */
    @Test
    fun aConflictInTheChatLocksBothSurfacesUntilTheLatestDecisionIsReviewedThere() {
        val merge = decision(
            "d-merge", 2, "2026-10-02T06:00:00.000Z", "어느 브랜치에 병합할까요?", options = listOf("main", "release/0.7"),
            work = DecisionWork("w1", "결제 모듈 수정", "waiting_input"),
        )
        val latest = merge.copy(
            revision = 3,
            payload = GatewayJson.parseToJsonElement("""{"title":"어느 브랜치에 병합할까요?","detail":"","options":["main","release/0.7","hotfix/0.7.1"],"questions":[]}"""),
        )
        var posts = 0
        var page = DecisionsPage(listOf(merge), DecisionCounters(pending = 1, unresolved = 1, required = 1))
        val live = Live(
            dialogue + card(merge),
            page = { page },
            detail = { merge },
            reply = { _, request ->
                if (++posts == 1) {
                    page = DecisionsPage(listOf(latest), DecisionCounters(pending = 1, unresolved = 1, required = 1))
                    DecisionAnswerResult.Conflict("decision_conflict", latest)
                } else {
                    DecisionAnswerResult.Accepted(latest.copy(revision = 4, status = "submitted", allowedActions = emptyList(), answer = checkNotNull(request.response).toJson()))
                }
            },
        )
        live.show()
        val inMerge = inCard("card-d-merge")
        chatNode(hasText("release/0.7") and hasClickAction() and inMerge).performClick()
        chatNode(hasTestTag("decision-submit") and inMerge).performClick()
        live.settle()
        val lost = live.requests.single().second
        assertEquals(DecisionAnswerRequest(2, lost.submissionId, "answer", DecisionResponse.Value("release/0.7")), lost)
        // the chat card: the lost answer for reference, the latest three options shown but locked
        chatNode(hasTestTag("decision-reference") and inMerge).assertIsDisplayed()
        rule.onAllNodes(hasTestTag("answer-choice") and inMerge).assertCountEquals(3).assertAll(isNotEnabled())
        rule.onNode(hasTestTag("decision-submit") and inMerge).assertIsNotEnabled()
        shoot("conflict")
        // the inbox is locked the same way
        rule.onNodeWithTag("inbox-open").performClick()
        live.settle()
        inboxNode(hasTestTag("decision-reference") and inItem("d-merge")).assertIsDisplayed()
        rule.onAllNodes(hasTestTag("answer-choice") and inItem("d-merge")).assertCountEquals(3).assertAll(isNotEnabled())
        rule.onNodeWithTag("page-chat").performClick()
        // the review in the chat: no replay, nothing preselected, and the inbox is unlocked for the same decision
        chatNode(hasTestTag("decision-reconfirm") and inMerge).performClick()
        rule.onAllNodesWithTag("decision-reference").assertCountEquals(0)
        assertEquals(1, live.requests.size)
        rule.onNode(hasText("release/0.7") and inMerge).assertIsNotSelected()
        rule.onNode(hasTestTag("decision-submit") and inMerge).assertIsNotEnabled()
        rule.onNodeWithTag("inbox-open").performClick()
        live.settle()
        rule.onAllNodes(hasTestTag("decision-reference") and inItem("d-merge")).assertCountEquals(0)
        rule.onAllNodes(hasTestTag("answer-choice") and inItem("d-merge")).assertCountEquals(3).assertAll(isEnabled() and isNotSelected())
        rule.onNode(hasTestTag("decision-submit") and inItem("d-merge")).assertIsNotEnabled()
        inboxNode(hasText("hotfix/0.7.1") and inItem("d-merge")).performClick()
        inboxNode(hasTestTag("decision-submit") and inItem("d-merge")).assertIsEnabled().performClick()
        live.settle()
        val again = live.requests.last().second
        assertEquals(DecisionAnswerRequest(3, again.submissionId, "answer", DecisionResponse.Value("hotfix/0.7.1")), again)
        assertNotEquals(lost.submissionId, again.submissionId)
        assertEquals(2, live.requests.size)
        rule.onNode(hasTestTag("decision-status") and inItem("d-merge")).assertTextEquals("Delivering")
        assertTrue(live.frames.isEmpty())
    }

    /**
     * B-CARD-FAIL: the ordinary composer never answers a decision, and an answer that got no reply keeps its pick and is
     * retried with the very same body and submission id; a different answer waits for the explicit review (B7-B8).
     */
    @Test
    fun theComposerNeverAnswersADecisionAndALostReplyIsRetriedWithTheSameRequest() {
        var replies = 0
        val live = Live(
            dialogue + card(dLive),
            page = { DecisionsPage(listOf(dLive), DecisionCounters(pending = 1, unresolved = 1, required = 1)) },
            detail = { dLive },
            reply = { _, request ->
                if (++replies == 1) null
                else DecisionAnswerResult.Accepted(dLive.copy(revision = 2, status = "submitted", allowedActions = emptyList(), answer = checkNotNull(request.response).toJson()))
            },
        )
        live.show()
        // an answer-looking message is an ordinary message
        rule.onNodeWithTag("input").performTextInput("A")
        rule.onNodeWithTag("send").performClick()
        assertEquals(listOf(ClientMessages.text("main", "A")), live.frames)
        assertTrue(live.requests.isEmpty())
        val inLive = inCard("card-d-live")
        chatNode(hasText("A") and hasClickAction() and inLive).performClick()
        chatNode(hasTestTag("decision-submit") and inLive).performClick()
        live.settle()
        // no reply: the failure says so, the pick stays, and a different pick cannot go out until the review
        val first = live.requests.single().second
        chatNode(hasTestTag("decision-failure") and inLive).assertIsDisplayed()
        rule.onNode(hasText("A") and inLive).assertIsSelected()
        chatNode(hasText("B") and hasClickAction() and inLive).performClick()
        chatNode(hasTestTag("decision-submit") and inLive).assertIsNotEnabled().performClick()
        assertEquals(1, live.requests.size)
        chatNode(hasText("A") and hasClickAction() and inLive).performClick()
        chatNode(hasTestTag("decision-submit") and inLive).assertIsEnabled().performClick()
        live.settle()
        assertEquals(2, live.requests.size)
        assertEquals(first, live.requests[1].second)
        chatNode(hasText("My answer: A") and inLive).assertIsDisplayed()
        assertEquals(1, live.frames.size)
    }

    /** B-CARD-FAIL: after a lost reply, the explicit review in the card drops the uncertain answer so a different one can go out. */
    @Test
    fun theReviewInTheCardRetiresAnUncertainAnswerSoADifferentOneCanBeSent() {
        var replies = 0
        val live = Live(
            dialogue + card(dLive),
            page = { DecisionsPage(listOf(dLive), DecisionCounters(pending = 1, unresolved = 1, required = 1)) },
            detail = { dLive },
            reply = { _, request ->
                if (++replies == 1) null
                else DecisionAnswerResult.Accepted(dLive.copy(revision = 2, status = "submitted", allowedActions = emptyList(), answer = checkNotNull(request.response).toJson()))
            },
        )
        live.show()
        val inLive = inCard("card-d-live")
        chatNode(hasText("A") and hasClickAction() and inLive).performClick()
        chatNode(hasTestTag("decision-submit") and inLive).performClick()
        live.settle()
        val first = live.requests.single().second
        chatNode(hasTestTag("decision-reconfirm") and inLive).performClick()
        // reviewed: the form starts empty and the next pick is a new request with a new submission id
        rule.onAllNodesWithTag("decision-failure").assertCountEquals(0)
        rule.onAllNodesWithTag("decision-reconfirm").assertCountEquals(0)
        rule.onNode(hasText("A") and inLive).assertIsNotSelected()
        rule.onNode(hasTestTag("decision-submit") and inLive).assertIsNotEnabled()
        chatNode(hasText("B") and hasClickAction() and inLive).performClick()
        chatNode(hasTestTag("decision-submit") and inLive).assertIsEnabled().performClick()
        live.settle()
        val second = live.requests.last().second
        assertEquals(DecisionAnswerRequest(1, second.submissionId, "answer", DecisionResponse.Answers(mapOf("q1" to QuestionAnswer(listOf("B"))))), second)
        assertNotEquals(first.submissionId, second.submissionId)
        assertEquals(2, live.requests.size)
        chatNode(hasText("My answer: B") and inLive).assertIsDisplayed()
    }

    @Test
    @Config(qualifiers = "w720dp-h900dp-xxhdpi")
    fun theQuestionCardAndTheInboxFitTheUnfoldedScreen() = verifyCardAndInbox("720x900")

    @Test
    @Config(qualifiers = "w390dp-h460dp-xxhdpi")
    fun theQuestionCardAndTheInboxStayUsableAboveTheKeyboard() = verifyCardAndInbox("keyboard", keyboardOpen = true)

    /** Every control of the card and of its inbox item is reachable, option descriptions read whole, and nothing overlaps. */
    private fun verifyCardAndInbox(shot: String, keyboardOpen: Boolean = false) {
        val canonical = mapOf(dLive.id to dLive, dResume.id to dResume)
        val live = Live(
            dialogue + card(dResume) + card(dLive),
            page = { DecisionsPage(listOf(dLive, dResume), DecisionCounters(pending = 2, unresolved = 2, required = 2)) },
            detail = { canonical.getValue(it) },
            reply = { _, _ -> error("the layout check sends nothing") },
        )
        live.show(keyboardOpen)
        val inResume = inCard("card-d-resume")
        chatNode(hasText("A") and hasClickAction() and inResume).assertIsDisplayed().performClick()
        // The layout's own bounds, not what the (keyboard-sized) viewport happens to show: a pill the list clips away reports
        // no visible bounds at all, so sizes come from the layout and reachability is checked by scrolling to each control.
        val card = rule.onNodeWithTag("action-card-d-resume").fetchSemanticsNode().laidOutBounds()
        val choices = rule.onAllNodes(hasTestTag("answer-choice") and inResume).fetchSemanticsNodes().map { it.laidOutBounds() }
        assertEquals(2, choices.size)
        for (b in choices) {
            assertTrue("option pill $b has a size", b.width > 0f && b.height > 0f)
            assertTrue("option pill $b stays inside the card $card", b.left >= card.left && b.right <= card.right)
        }
        assertDisjoint("option pills", choices)
        chatNode(hasText("B안: 토큰 갱신으로 바꿉니다") and inResume).assertIsDisplayed()
        chatNode(hasTestTag("decision-submit") and inResume).assertIsDisplayed()
        chatNode(hasTestTag("decision-recheck") and inResume).assertIsDisplayed()
        val controls = listOf("decision-submit", "decision-recheck").map { rule.onNode(hasTestTag(it) and inResume).fetchSemanticsNode().laidOutBounds() }
        for (b in controls) assertTrue("control $b stays inside the card $card", b.left >= card.left && b.right <= card.right)
        assertDisjoint("card controls", controls)
        shoot("card-$shot")
        // An open keyboard hides the bar, so the inbox opens there as a notification opens it; the rail of the unfolded screen stays.
        if (keyboardOpen) live.model.openPage(AppPage.Inbox) else rule.onNodeWithTag("inbox-open").performClick()
        live.settle()
        inboxNode(hasText("A") and hasClickAction() and inItem("d-resume")).assertIsDisplayed().assertTextContains("A안: 세션 유지 방식을 그대로 둡니다")
        inboxNode(hasTestTag("decision-submit") and inItem("d-resume")).assertIsDisplayed()
        rule.onNodeWithTag("inbox-title").assertIsDisplayed()
        shoot("inbox-$shot")
        assertTrue(live.requests.isEmpty())
    }

    /** Where the layout put a node, in root coordinates, even when the chat list clips it out of the viewport. */
    private fun SemanticsNode.laidOutBounds(): Rect {
        val coordinates = layoutInfo.coordinates
        return coordinates.findRootCoordinates().localBoundingBoxOf(coordinates, clipBounds = false)
    }

    private fun assertDisjoint(label: String, bounds: List<Rect>) {
        for (i in bounds.indices) for (j in i + 1 until bounds.size) {
            val (a, b) = bounds[i] to bounds[j]
            assertTrue("$label overlap: $a $b", a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top)
        }
    }
}
