package dev.zigmini.app

import android.graphics.Bitmap
import android.graphics.Canvas
import androidx.activity.ComponentActivity
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.mutableStateOf
import androidx.compose.ui.MotionDurationScale
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import dev.zigmini.app.ui.AppActions
import dev.zigmini.app.ui.LocalZig
import dev.zigmini.app.ui.ThemeChoice
import dev.zigmini.app.ui.ZigApp
import dev.zigmini.app.ui.ZigTheme
import dev.zigmini.core.ChatItem
import dev.zigmini.core.Outbox
import dev.zigmini.core.OutboxEntry
import dev.zigmini.core.OutboxState
import dev.zigmini.core.SendMode
import dev.zigmini.core.UiLanguage
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import java.io.File

/*
 * Evidence tool of work 52664c6d, not a test of the repository: it is copied into a build copy beside RenewalCaptureTest.kt and
 * draws one invented chat with three edges of my message: none, the product's violet one, and a grey one. To build/renewal.
 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], qualifiers = "w390dp-h844dp-xxhdpi")
class BubbleLineCaptureTest {
    private val still = object : MotionDurationScale { override val scaleFactor = 0f }
    @get:Rule val rule = createAndroidComposeRule<ComponentActivity>(effectContext = still)

    private fun all(theme: ThemeChoice) {
        val base = renewalState(UiLanguage.KO).copy(themeChoice = theme)
        val state = mutableStateOf(base)
        val edge = mutableStateOf<Color?>(null)
        rule.setContent {
            ZigTheme(state.value.themeChoice, state.value.lowSpec) {
                CompositionLocalProvider(LocalZig provides LocalZig.current.let { it.copy(bubbleLine = edge.value ?: it.bubbleLine) }) { ZigApp(state.value, AppActions(), keyboardOpen = false) }
            }
        }
        fun shoot(name: String) {
            rule.waitForIdle()
            val view = rule.activity.window.decorView
            val bitmap = Bitmap.createBitmap(view.width, view.height, Bitmap.Config.ARGB_8888)
            view.draw(Canvas(bitmap))
            File("build/renewal").apply { mkdirs() }.resolve("bubble-$name-${theme.wire}.png").outputStream().use { bitmap.compress(Bitmap.CompressFormat.PNG, 100, it) }
        }
        edge.value = Color.Transparent
        shoot("now")
        edge.value = null
        shoot("violet")
        edge.value = if (theme == ThemeChoice.Dark) Color(0xFFFFFFFF).copy(alpha = 0.33f) else Color(0xFF1F2128).copy(alpha = 0.48f)
        shoot("grey")
        edge.value = null
        // What else a message of mine can be: with the tag of a send mode, on its way, and not delivered.
        val first = base.chat.items.indexOfFirst { it is ChatItem.User }
        val marked = base.chat.copy(items = base.chat.items.mapIndexed { i, item -> if (i == first) (item as ChatItem.User).copy(mode = SendMode.Ultra) else item })
        fun waits(id: String, text: String, how: OutboxState) = OutboxEntry(id, marked.conv, text, emptyList(), emptyList(), SendMode.Swarm, 1_766_970_000_000, how)
        state.value = base.copy(chat = marked, outbox = Outbox(listOf(waits("o1", "보내는 중인 글입니다", OutboxState.Sending), waits("o2", "보내지 못한 글입니다", OutboxState.Failed))))
        shoot("states")
        state.value = state.value.copy(lowSpec = true)
        shoot("states-lite")
    }

    @Test fun light() = all(ThemeChoice.Light)
    @Test fun dark() = all(ThemeChoice.Dark)
}
