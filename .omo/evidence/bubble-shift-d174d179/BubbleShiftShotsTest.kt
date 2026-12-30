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
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.unit.Density
import dev.zigmini.app.ui.AppActions
import dev.zigmini.app.ui.Hand
import dev.zigmini.app.ui.ThemeChoice
import dev.zigmini.app.ui.ZigApp
import dev.zigmini.app.ui.ZigTheme
import dev.zigmini.core.ChatItem
import dev.zigmini.core.ChatState
import dev.zigmini.core.GatewaySocket
import dev.zigmini.core.UiLanguage
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import java.io.File

private class ShiftScene(val name: String, val items: List<ChatItem>, val theme: ThemeChoice, val hand: Hand = Hand.Right, val lowSpec: Boolean = false, val fontScale: Float = 1f, val down: Int = 0)

@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], qualifiers = "w416dp-h900dp-xxhdpi")
class BubbleShiftShotsTest {
    @get:Rule val rule = createAndroidComposeRule<ComponentActivity>()

    private fun user(seq: Long, at: String, text: String) = ChatItem.User("u$seq", "2026-12-30T$at:00.000Z", text, false, sourceSeq = seq)

    private fun bot(seq: Long, at: String, text: String) = ChatItem.Bot("b$seq", "2026-12-30T$at:00.000Z", text, false, sourceSeq = seq)

    private val older = List(8) { "지난주에 옮긴 폴더 ${it + 1}번을 다시 확인했습니다." }.joinToString("\n\n")
    private val answer = List(6) { "폴더 ${it + 1}번에는 여행 사진과 가족 사진이 함께 있어서 날짜 순서로 다시 나누고 이름을 새로 붙였습니다." }.joinToString("\n\n")
    private val before = listOf(user(1, "10:20", "지난주 폴더도 확인해 줘"), bot(2, "10:21", older), user(3, "10:23", "사진 정리는 어디까지 됐어?"), bot(4, "10:24", "**사진을 모두 정리했습니다.** 폴더 9개에 214장이 있습니다.\n\n지울 사진은 없습니다."))
    private val mine = before + user(5, "10:26", "좋아. 날짜가 없는 사진 3장은 폴더 하나로 모으고, 그건 지우지 말고 그대로 둬. 끝나면 드라이브에 올려 두고 나한테 알려 줘")
    private val brief = before + user(5, "10:26", "고마워")
    private val zigs = before + bot(5, "10:25", answer)
    private val bare = before + bot(5, "10:25", "네.")

    private fun shoot(scenes: List<ShiftScene>, size: String) {
        var scene by mutableStateOf(scenes.first())
        rule.setContent {
            ZigTheme(scene.theme, scene.lowSpec) {
                CompositionLocalProvider(LocalDensity provides Density(LocalDensity.current.density, scene.fontScale)) {
                    key(scene.name) {
                        ZigApp(
                            UiState(
                                screen = Screen.Chat, connection = GatewaySocket.State.OPEN, uiLanguage = UiLanguage.KO, agentName = "지그", voiceAvailable = true,
                                hand = scene.hand, chat = ChatState(items = scene.items, omo = "ready"),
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
                moveBy(Offset.Zero)
                up()
            }
            rule.waitForIdle()
            val view = rule.activity.window.decorView
            val picture = Bitmap.createBitmap(view.width, view.height, Bitmap.Config.ARGB_8888).also { view.draw(Canvas(it)) }
            File("build/screenshots/bubble-shift").apply { mkdirs() }.resolve("$size-${next.name}.png").outputStream().use { picture.compress(Bitmap.CompressFormat.PNG, 100, it) }
            val chat = rule.onNodeWithTag("messages").fetchSemanticsNode().boundsInRoot
            val up = rule.onNodeWithTag("nav-up").fetchSemanticsNode().boundsInRoot
            println("PLACE $size-${next.name} chat=${chat.left / rule.density.density}..${chat.right / rule.density.density} up=${up.left / rule.density.density}..${up.right / rule.density.density} y=${up.top / rule.density.density}")
        }
    }

    private fun both(name: String, items: List<ChatItem>, down: Int = 0) =
        listOf(ThemeChoice.Light, ThemeChoice.Dark).map { ShiftScene("${it.wire}-$name", items, it, down = down) }

    @Test
    fun folded() = shoot(
        both("mine", mine) + both("mine-up", mine, 48) + both("brief", brief) + both("zig", zigs) + both("zig-up", zigs, 60) + both("bare", bare) +
            ShiftScene("light-left", mine, ThemeChoice.Light, Hand.Left) + ShiftScene("light-left-up", mine, ThemeChoice.Light, Hand.Left, down = 48) +
            ShiftScene("light-lite", mine, ThemeChoice.Light, lowSpec = true) + ShiftScene("dark-lite", mine, ThemeChoice.Dark, lowSpec = true) +
            ShiftScene("light-big", mine, ThemeChoice.Light, fontScale = 2f),
        "folded",
    )

    @Test
    @Config(qualifiers = "w932dp-h704dp-420dpi")
    fun unfolded() = shoot(both("mine", mine) + both("zig", zigs) + ShiftScene("light-big", mine, ThemeChoice.Light, fontScale = 2f), "unfolded")

    @Test
    @Config(qualifiers = "w320dp-h640dp-xxhdpi")
    fun narrow() = shoot(both("mine", mine) + ShiftScene("light-big", mine, ThemeChoice.Light, fontScale = 2f), "narrow")
}
