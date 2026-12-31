package dev.zigmini.app

import android.graphics.Bitmap
import android.graphics.Canvas
import androidx.activity.ComponentActivity
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import dev.zigmini.app.ui.AppActions
import dev.zigmini.app.ui.ThemeChoice
import dev.zigmini.app.ui.ZigApp
import dev.zigmini.app.ui.ZigTheme
import dev.zigmini.core.ChatState
import dev.zigmini.core.GatewaySocket
import dev.zigmini.core.UiLanguage
import dev.zigmini.core.parseEnvelope
import kotlinx.serialization.json.JsonPrimitive
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import java.io.File

private const val MINE = "## 여행 정리 계획\n\n- **먼저** 사진 정리\n- 그다음 `report.md` 파일\n\n```sh\nls photos | sort | head -20\n```\n\n" +
    "| 폴더 | 사진 | 상태 |\n|---|---:|---|\n| 첫째 날 | 48 | 끝 |\n| 둘째 날 | 61 | **남음** |\n\n끝나면 알려 줘.\n나머지는 [내일](https://example.com/plan) 해도 돼."
private const val TYPED = "<div>태그</div>, ~/사진, 2~15, a_b_c, #953, 1.2.0\n* 별표\n1. 하나\n1. 또 하나"

/** Pictures of my message for the eye (improvement 963). It is no part of the repository's tests: run-app.sh copies it in and takes it out again. */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
class MyBubbleCaptureTest {
    @get:Rule val rule = createAndroidComposeRule<ComponentActivity>()

    private fun shoot(name: String, theme: ThemeChoice) {
        var id = 0
        fun event(type: String, data: String) = parseEnvelope("""{"v":1,"id":"e${id++}","seq":$id,"ts":"2026-12-31T00:10:00.000Z","conv":"main","type":"$type","data":$data}""")!!
        val history = listOf(
            event("message.user", """{"text":${JsonPrimitive(MINE)},"trust":"owner"}"""),
            event("message.final", """{"itemId":"m1","text":${JsonPrimitive("네, **사진**부터 정리하겠습니다.")}}"""),
            event("message.user", """{"text":${JsonPrimitive(TYPED)},"trust":"owner"}"""),
        )
        val state = UiState(screen = Screen.Chat, uiLanguage = UiLanguage.KO, connection = GatewaySocket.State.OPEN, chat = ChatState(omo = "ready").withHistory(history))
        rule.setContent { ZigTheme(theme) { ZigApp(state, AppActions(), keyboardOpen = false) } }
        rule.waitForIdle()
        val view = rule.activity.window.decorView
        val bitmap = Bitmap.createBitmap(view.width, view.height, Bitmap.Config.ARGB_8888)
        view.draw(Canvas(bitmap))
        File("build/screenshots").apply { mkdirs() }.resolve("my-bubble-show-$name.png").outputStream().use { bitmap.compress(Bitmap.CompressFormat.PNG, 100, it) }
    }

    @Test @Config(sdk = [35], qualifiers = "w416dp-h1060dp-xhdpi") fun folded() = shoot("w416-light", ThemeChoice.Light)

    @Test @Config(sdk = [35], qualifiers = "w416dp-h1060dp-xhdpi") fun foldedDark() = shoot("w416-dark", ThemeChoice.Dark)

    @Test @Config(sdk = [35], qualifiers = "w884dp-h1060dp-xhdpi") fun unfolded() = shoot("w884-light", ThemeChoice.Light)
}
