package dev.zigmini.app

import android.graphics.Bitmap
import android.graphics.Canvas
import androidx.activity.ComponentActivity
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithText
import dev.zigmini.app.ui.AppActions
import dev.zigmini.app.ui.ZigApp
import dev.zigmini.app.ui.ZigTheme
import dev.zigmini.core.ChatState
import dev.zigmini.core.GatewayJson
import dev.zigmini.core.GatewaySocket
import dev.zigmini.core.parseEnvelope
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import java.io.File

/** Display fixtures only. Candidate-dependent execution and image inspection belong to task 7. */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], qualifiers = "w390dp-h844dp-xxhdpi")
class CompactionNoticeScreenTest {
    @get:Rule val rule = createAndroidComposeRule<ComponentActivity>()

    private fun shoot(name: String) {
        rule.waitForIdle()
        val view = rule.activity.window.decorView
        val bitmap = Bitmap.createBitmap(view.width, view.height, Bitmap.Config.ARGB_8888)
        view.draw(Canvas(bitmap))
        val dir = File("build/screenshots").apply { mkdirs() }
        File(dir, "$name.png").outputStream().use { bitmap.compress(Bitmap.CompressFormat.PNG, 100, it) }
        bitmap.recycle()
    }

    @Test
    @Config(qualifiers = "w390dp-h844dp-notnight-xxhdpi")
    fun compactionNoticesRenderInLightModeAndHistoryReplay() = renderCompactionNotices(false)

    @Test
    @Config(qualifiers = "w390dp-h844dp-night-xxhdpi")
    fun compactionNoticesRenderInDarkModeAndHistoryReplay() = renderCompactionNotices(true)

    private fun renderCompactionNotices(theme: Boolean) {
        // Given: the same public envelopes used by the gateway display fixture.
        val fixture = GatewayJson.parseToJsonElement(
            File("../core/src/test/resources/compaction-envelopes.json").readText(),
        ).jsonObject
        var chat by mutableStateOf(ChatState(omo = "ready"))
        rule.setContent {
            ZigTheme {
                ZigApp(UiState(screen = Screen.Chat, connection = GatewaySocket.State.OPEN, chat = chat), AppActions())
            }
        }
        for ((scenario, values) in fixture) {
            val envelopes = values.jsonArray.map { requireNotNull(parseEnvelope(it.toString())) }
            val messages = values.jsonArray.map { it.jsonObject.getValue("data").jsonObject.getValue("message").jsonPrimitive.content }
            // When: live events or a reconnect history replace the same chat state.
            rule.runOnIdle {
                chat = envelopes.fold(ChatState(omo = "ready")) { state, envelope -> state.apply(envelope) }
            }
            for (message in messages) {
                rule.onNodeWithText(message, substring = true).assertIsDisplayed()
                rule.onAllNodesWithText(message, substring = true).assertCountEquals(1)
            }
            assertFalse(chat.toString().contains("PRIVATE_FIXTURE"))
            rule.onAllNodesWithText("PRIVATE_FIXTURE", substring = true).assertCountEquals(0)
            shoot("compaction-$scenario-${if (theme) "dark" else "light"}")
            rule.runOnIdle { chat = ChatState(omo = "ready").withHistory(envelopes) }
            // Then: replay has the same messages once, without a renderer-specific fixture.
            for (message in messages) rule.onAllNodesWithText(message, substring = true).assertCountEquals(1)
            assertEquals(envelopes.size, chat.items.size)
            shoot("compaction-$scenario-reconnect-${if (theme) "dark" else "light"}")
        }
    }
}
