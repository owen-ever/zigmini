package dev.zigmini.app

import android.os.Looper
import androidx.activity.ComponentActivity
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.ui.test.getBoundsInRoot
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performClick
import dev.zigmini.app.ui.AppActions
import dev.zigmini.app.ui.ZigApp
import dev.zigmini.app.ui.ZigTheme
import dev.zigmini.core.ChatState
import dev.zigmini.core.DecisionsPage
import dev.zigmini.core.GatewaySocket
import dev.zigmini.core.HostDraft
import dev.zigmini.core.I18n
import dev.zigmini.core.UiLanguage
import dev.zigmini.core.parseEnvelope
import dev.zigmini.core.strings.ChatPageStrings
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import org.robolectric.shadows.ShadowToast

/**
 * Bug 1067: only the `state.snapshot` of a connection says whether its gateway takes files. One gateway through its connections: the composer never
 * speaks of it by itself, and a press on the file row calls it a refusal only once the gateway has said so.
 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], qualifiers = "w390dp-h844dp-xxhdpi", shadows = [ChatCopyTest.NoMagnifierPopup::class])
class FilesRefusalScreenTest {
    @get:Rule val rule = createAndroidComposeRule<ComponentActivity>()

    private val chosen = listOf(readyHostDocument())
    private val opened = mutableListOf<String>()
    private val model = AppModel(RuntimeEnvironment.getApplication(), AppModelTestHooks(
        initialState = UiState(screen = Screen.Chat, chat = ChatState(omo = "ready"), hostDrafts = mapOf("main" to HostDraft("main", documents = chosen))),
        decisions = { _, _ -> DecisionsPage() }, answerDecision = { _, _ -> null }, sendFrame = { true }, hostStatus = { chosen.single() },
    ))

    private fun snapshot(capabilities: String) = model.receive(parseEnvelope("""{"type":"state.snapshot","conv":"*","data":{"capabilities":$capabilities}}""")!!)

    /** The life of a gateway's connections, and the sentence that a press on the file row says in each part; null where it opens the files. */
    private val life = listOf<Triple<String, String?, () -> Unit>>(
        Triple("connecting for the first time", "waiting") { model.onSocketState(GatewaySocket.State.CONNECTING) },
        Triple("open, before its snapshot", "waiting") { model.onSocketState(GatewaySocket.State.OPEN) },
        Triple("takes files", null) { snapshot("""{"hostFileAttachments":1}""") },
        Triple("lost", "waiting") { model.onSocketState(GatewaySocket.State.CLOSED) },
        Triple("connecting again", "waiting") { model.onSocketState(GatewaySocket.State.CONNECTING) },
        Triple("open again, before its snapshot", "waiting") { model.onSocketState(GatewaySocket.State.OPEN) },
        Triple("takes files again", null) { snapshot("""{"hostFileAttachments":1}""") },
        Triple("back as an older version", "unsupported") {
            model.onSocketState(GatewaySocket.State.CLOSED)
            model.onSocketState(GatewaySocket.State.OPEN)
            snapshot("{}")
        },
    )

    private fun settle() {
        shadowOf(Looper.getMainLooper()).idle()
        rule.waitForIdle()
    }

    private fun show() = rule.setContent {
        val state by model.ui.collectAsState()
        ZigTheme { ZigApp(state, AppActions(openHostFiles = { opened += it })) }
    }

    @Test
    fun nothingComesUnderTheToolsAndTheChosenFilesStay() {
        show()
        val places = life.associate { (part, _, change) ->
            rule.runOnUiThread(change)
            settle()
            assertEquals("$part: the chosen files", chosen, model.ui.value.hostDraft!!.documents)
            part to rule.onNodeWithTag("attach-open").getBoundsInRoot().bottom
        }
        assertEquals("the tools stand where they stand with files", life.associate { it.first to places.getValue("takes files") }, places)
    }

    @Test
    fun aPressCallsItARefusalOnlyOnceTheGatewaySaidSo() {
        show()
        for ((part, says, change) in life) {
            rule.runOnUiThread(change)
            settle()
            opened.clear()
            ShadowToast.reset()
            rule.onNodeWithTag("attach-open").performClick()
            rule.onNodeWithTag("attach-file").performClick()
            settle()
            assertEquals(part, says?.let { I18n.t(ChatPageStrings, "chatPage.clip.file.$it", UiLanguage.EN) }, ShadowToast.getTextOfLatestToast())
            assertEquals("$part: the files open", if (says == null) listOf("") else emptyList<String>(), opened)
        }
    }
}
