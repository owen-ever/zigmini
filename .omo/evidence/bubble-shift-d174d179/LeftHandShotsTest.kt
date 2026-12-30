package dev.zigmini.app

import android.graphics.Bitmap
import android.graphics.Canvas
import androidx.activity.ComponentActivity
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.unit.Density
import dev.zigmini.app.ui.AppActions
import dev.zigmini.app.ui.Hand
import dev.zigmini.app.ui.ImageLoader
import dev.zigmini.app.ui.LocalImageLoader
import dev.zigmini.app.ui.ThemeChoice
import dev.zigmini.app.ui.ZigApp
import dev.zigmini.app.ui.ZigTheme
import dev.zigmini.core.ActionRequest
import dev.zigmini.core.ChatItem
import dev.zigmini.core.ChatState
import dev.zigmini.core.GatewaySocket
import dev.zigmini.core.MessageReference
import dev.zigmini.core.Question
import dev.zigmini.core.QuestionOption
import dev.zigmini.core.UiLanguage
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import java.io.File

/** Work d174d179: the pictures of the left hand, before and after its long bubbles begin beside the scroll buttons. Copied beside the app's tests for one run. */
private class HandScene(val name: String, val items: List<ChatItem>, val hand: Hand = Hand.Left, val dark: Boolean = false, val lowSpec: Boolean = false, val fontScale: Float = 1f, val down: Int = 0)

@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], qualifiers = "w416dp-h900dp-xxhdpi")
class LeftHandShotsTest {
    @get:Rule val rule = createAndroidComposeRule<ComponentActivity>()

    private fun user(seq: Long, at: String, text: String, images: List<String> = emptyList(), references: List<MessageReference> = emptyList()) =
        ChatItem.User("u$seq", "2026-12-30T$at:00.000Z", text, false, images, sourceSeq = seq, references = references)

    private fun bot(seq: Long, at: String, text: String) = ChatItem.Bot("b$seq", "2026-12-30T$at:00.000Z", text, false, sourceSeq = seq)

    private val older = List(8) { "지난주에 옮긴 폴더 ${it + 1}번을 다시 확인했습니다." }.joinToString("\n\n")
    private val before = listOf(user(1, "10:20", "지난주 폴더도 확인해 줘"), bot(2, "10:21", older), user(3, "10:23", "사진 정리는 어디까지 됐어?"), bot(4, "10:24", "**사진을 모두 정리했습니다.** 폴더 9개에 214장이 있습니다."))
    private val words = "좋아. 날짜가 없는 사진 3장은 폴더 하나로 모으고, 그건 지우지 말고 그대로 둬. 끝나면 드라이브에 올려 두고 나한테 알려 줘"
    private val long = before + user(5, "10:26", words)
    private val brief = before + user(5, "10:26", "고마워")
    private val photo = before + user(5, "10:26", words, listOf("photo.png"), listOf(MessageReference(4, "assistant", "사진을 모두 정리했습니다.")))
    private val chip = before + user(5, "10:26", "이 폴더 말이야", references = listOf(MessageReference(4, "assistant", "사진을 모두 정리했습니다. 폴더 9개에 214장이 있습니다.")))
    private val answer = before + bot(5, "10:25", List(6) { "폴더 ${it + 1}번에는 여행 사진과 가족 사진이 함께 있어서 날짜 순서로 다시 나누고 이름을 새로 붙였습니다." }.joinToString("\n\n"))
    private val card = before + ChatItem.Action(
        "q5", "2026-12-30T10:25:00.000Z",
        ActionRequest(
            actionId = "q5", method = "question", title = "파일 확인",
            questions = listOf(Question(id = "q", question = "어떤 파일부터 볼까요? 먼저 볼 것을 하나 고르세요.", options = listOf(QuestionOption("문서", "보고서와 회의록"), QuestionOption("사진", "여행 사진 214장")))),
        ),
        resolved = null,
    )

    private fun shoot(size: String, scenes: List<HandScene>) {
        var scene by mutableStateOf(scenes.first())
        val picture = Bitmap.createBitmap(400, 240, Bitmap.Config.ARGB_8888).apply { eraseColor(android.graphics.Color.rgb(120, 160, 170)) }.asImageBitmap()
        rule.setContent {
            ZigTheme(if (scene.dark) ThemeChoice.Dark else ThemeChoice.Light, scene.lowSpec) {
                CompositionLocalProvider(LocalDensity provides Density(LocalDensity.current.density, scene.fontScale), LocalImageLoader provides ImageLoader { picture }) {
                    key(scene.name) {
                        ZigApp(
                            UiState(
                                screen = Screen.Chat, serverUrl = "http://127.0.0.1:8701", connection = GatewaySocket.State.OPEN, uiLanguage = UiLanguage.KO, agentName = "지그",
                                voiceAvailable = true, hand = scene.hand, chat = ChatState(items = scene.items, omo = "ready"),
                            ),
                            AppActions(), keyboardOpen = false,
                        )
                    }
                }
            }
        }
        for (next in scenes) {
            scene = next
            rule.waitForIdle()
            if (next.down != 0) rule.onNodeWithTag("messages").performTouchInput {
                down(center)
                repeat(10) { moveBy(Offset(0f, next.down * density / 10f)) }
                advanceEventTime(300)
                up()
            }
            rule.waitForIdle()
            val view = rule.activity.window.decorView
            val shot = Bitmap.createBitmap(view.width, view.height, Bitmap.Config.ARGB_8888).also { view.draw(Canvas(it)) }
            File("build/screenshots/left-hand").apply { mkdirs() }.resolve("$size-${next.name}.png").outputStream().use { shot.compress(Bitmap.CompressFormat.PNG, 100, it) }
            val chat = rule.onNodeWithTag("messages").fetchSemanticsNode().boundsInRoot
            val up = rule.onNodeWithTag("nav-up").fetchSemanticsNode().boundsInRoot
            val d = rule.density.density
            println("PLACE $size-${next.name} density=$d chat=${chat.left / d}..${chat.right / d} up=${up.left / d}..${up.right / d} y=${up.top / d}..${up.bottom / d}")
        }
    }

    @Test
    fun folded() = shoot(
        "folded",
        listOf(
            HandScene("long", long), HandScene("long-dark", long, dark = true), HandScene("long-up", long, down = 48), HandScene("brief", brief), HandScene("brief-up", brief, down = 40),
            HandScene("photo", photo), HandScene("photo-up", photo, down = 130), HandScene("chip", chip), HandScene("chip-up", chip, down = 62),
            HandScene("long-lite", long, lowSpec = true), HandScene("long-big", long, fontScale = 2f), HandScene("brief-big", brief, fontScale = 2f),
            HandScene("answer", answer), HandScene("answer-dark", answer, dark = true), HandScene("card", card), HandScene("card-up", card, down = 90),
            HandScene("right-long", long, Hand.Right), HandScene("right-photo", photo, Hand.Right), HandScene("right-brief", brief, Hand.Right), HandScene("right-big", long, Hand.Right, fontScale = 2f),
        ),
    )

    @Test
    @Config(qualifiers = "w932dp-h704dp-420dpi")
    fun unfolded() = shoot("unfolded", listOf(HandScene("long", long), HandScene("long-dark", long, dark = true), HandScene("long-big", long, fontScale = 2f), HandScene("photo", photo), HandScene("right-long", long, Hand.Right)))

    @Test
    @Config(qualifiers = "w320dp-h640dp-xxhdpi")
    fun narrow() = shoot("narrow", listOf(HandScene("long", long), HandScene("long-big", long, fontScale = 2f), HandScene("right-long", long, Hand.Right), HandScene("right-big", long, Hand.Right, fontScale = 2f)))
}
