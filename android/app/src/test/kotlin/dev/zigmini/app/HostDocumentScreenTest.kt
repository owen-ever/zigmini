package dev.zigmini.app

import androidx.activity.ComponentActivity
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.input.key.Key
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.ExperimentalTestApi
import androidx.compose.ui.test.assertIsEnabled
import androidx.compose.ui.test.assertIsNotEnabled
import androidx.compose.ui.test.assertIsSelected
import androidx.compose.ui.test.assertTextEquals
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performKeyInput
import androidx.compose.ui.test.performTextReplacement
import androidx.compose.ui.test.pressKey
import dev.zigmini.app.ui.AppActions
import dev.zigmini.app.ui.ImageLoader
import dev.zigmini.app.ui.LocalImageLoader
import dev.zigmini.app.ui.ZigApp
import dev.zigmini.app.ui.ZigTheme
import dev.zigmini.core.ChatState
import dev.zigmini.core.GatewaySocket
import dev.zigmini.core.HostDraft
import dev.zigmini.core.HostEntry
import dev.zigmini.core.HostListing
import dev.zigmini.core.HostPicker
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/** Actual Compose node/input consumer tests, not emulator or backend proof. No screenshot mockups. */
@RunWith(RobolectricTestRunner::class)
@OptIn(ExperimentalTestApi::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], qualifiers = "w390dp-h844dp-xxhdpi", shadows = [ChatCopyTest.NoMagnifierPopup::class])
class HostDocumentScreenTest {
    @get:Rule val rule = createAndroidComposeRule<ComponentActivity>()

    private val file = HostEntry("entry-A", "file", "한글 'note'.txt", "Downloads", true, 42)
    private val disabled = HostEntry("blocked", "disabled", "link.txt", "Downloads", false, reason = "symlink")
    private fun state(supported: Boolean = true, open: Boolean = false) = UiState(
        screen = Screen.Chat, connection = GatewaySocket.State.OPEN, hostSupported = supported, chat = ChatState(omo = "disconnected"),
        hostDrafts = mapOf("main" to HostDraft("main", open = open,
            picker = HostPicker("picker-A", emptyList(), "dir-A", 1), listing = HostListing(listOf(file, disabled)))),
    )

    @Test
    fun oldGatewayShowsTheNoticeAndKeepsPhonePicker() {
        var images = 0
        rule.setContent { ZigTheme { ZigApp(state(false), AppActions(pickImages = { images++ })) } }
        // The composer itself has no Mac files button: files are attached by typing "@" or from the clip's menu (work 52664c6d),
        // whose Mac file row waits on a gateway without them while its photo row still opens the phone's picker.
        rule.onNodeWithTag("host-attach").assertDoesNotExist()
        rule.onNodeWithTag("host-unsupported").assertIsDisplayed()
        rule.onNodeWithTag("attach-open").performClick()
        rule.onNodeWithTag("attach-file").assertIsNotEnabled()
        rule.onNodeWithTag("attach").assertIsEnabled().performClick()
        assertEquals(1, images)
    }

    @Test
    fun touchingAFileRemovesOnlyTheQueryAndKeepsQuotedFilenameOutOfText() {
        var state by mutableStateOf(state(open = true))
        var chosen: HostEntry? = null
        rule.setContent { ZigTheme {
            CompositionLocalProvider(LocalImageLoader provides ImageLoader { null }) {
                ZigApp(state, AppActions(selectHostFile = { entry, done ->
                    chosen = entry
                    state = state.copy(hostDrafts = mapOf("main" to state.hostDraft!!.copy(open = false)))
                    done()
                }))
            }
        } }
        rule.onNodeWithTag("input").performTextReplacement("owner  @한글")
        rule.onNodeWithTag("host-entry-blocked").assertIsNotEnabled()
        rule.onNodeWithTag("host-entry-entry-A").assertIsSelected().performClick()
        assertEquals(file, chosen)
        rule.onNodeWithTag("input").assertTextEquals("owner  ")
    }

    @Test
    fun pickingAFolderWritesItsPathIntoTheDraftLikeTheSlashMenu() {
        val folder = HostEntry("dir-docs", "directory", "Documents", "Documents", true)
        val opened = mutableListOf<String>()
        val state = state(open = true).let { it.copy(hostDrafts = mapOf("main" to it.hostDraft!!.copy(listing = HostListing(listOf(folder))))) }
        rule.setContent { ZigTheme { ZigApp(state, AppActions(openHostFiles = { opened += it })) } }
        rule.onNodeWithTag("input").performTextReplacement("see @Doc")
        for (removed in listOf("host-query", "host-root", "host-parent", "host-hidden")) rule.onNodeWithTag(removed).assertDoesNotExist()
        rule.onNodeWithTag("host-entry-dir-docs").performClick()
        rule.onNodeWithTag("input").assertTextEquals("see @Documents/")
        rule.waitForIdle()
        assertEquals(listOf("Doc", "Documents/"), opened)
    }

    @Test
    fun emptyMenuEnterNeverSendsAndEscapeKeepsTheDraft() {
        var state by mutableStateOf(state(open = true).let { it.copy(hostDrafts = mapOf("main" to it.hostDraft!!.copy(listing = HostListing(emptyList())))) })
        var sent = 0
        rule.setContent { ZigTheme { ZigApp(state, AppActions(send = { sent++; true }, closeHostFiles = {
            state = state.copy(hostDrafts = mapOf("main" to state.hostDraft!!.copy(open = false)))
        })) } }
        rule.onNodeWithTag("input").performTextReplacement("owner @missing")
        rule.onNodeWithTag("input").performKeyInput { pressKey(Key.Enter) }
        assertEquals(0, sent)
        rule.onNodeWithTag("input").assertTextEquals("owner @missing")
        rule.onNodeWithTag("input").performKeyInput { pressKey(Key.Escape) }
        rule.onNodeWithTag("input").assertTextEquals("owner @missing")
    }

    @Test
    fun failedDocumentBlocksSendAndExposesLabelledRemoveAndEncodingActions() {
        val document = readyHostDocument().copy(state = "error", error = "encoding_required", readMode = null,
            preparation = dev.zigmini.core.DocumentPreparation(1, "encoding_required"))
        val state = state().let { it.copy(hostDrafts = mapOf("main" to it.hostDraft!!.copy(documents = listOf(document)))) }
        var encoding: String? = null
        rule.setContent { ZigTheme { ZigApp(state, AppActions(prepareHostDocument = { _, value -> encoding = value })) } }
        rule.onNodeWithTag("send-images").assertIsNotEnabled()
        rule.onNodeWithTag("host-remove-${document.id}").assertIsEnabled()
        rule.onNodeWithTag("host-encoding-${document.id}-utf-8").performClick()
        assertEquals("utf-8", encoding)
    }
}
