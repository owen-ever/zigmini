package dev.zigmini.app

import androidx.activity.ComponentActivity
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.getUnclippedBoundsInRoot
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performTextInput
import androidx.compose.ui.test.performTextReplacement
import androidx.compose.ui.unit.dp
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
import dev.zigmini.core.SlashCommand
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], qualifiers = "w390dp-h844dp-xxhdpi", shadows = [ChatCopyTest.NoMagnifierPopup::class])
class HostPickerStyleTest {
    @get:Rule val rule = createAndroidComposeRule<ComponentActivity>()

    private val folder = HostEntry("dir", "directory", "Reports", "Reports", true)
    private val file = HostEntry("doc", "file", "note.pdf", "note.pdf", true, 42)

    private fun state(open: Boolean) = UiState(
        screen = Screen.Chat, connection = GatewaySocket.State.OPEN, hostSupported = true, chat = ChatState(omo = "disconnected"),
        commands = listOf(SlashCommand("todo", "Track work", "extension")),
        hostDrafts = mapOf("main" to HostDraft("main", open = open,
            picker = HostPicker("picker-A", emptyList(), "dir-A", 1), listing = HostListing(listOf(folder, file)))),
    )

    private fun render(open: Boolean, change: ((UiState) -> Unit) -> Unit = {}) {
        var state by mutableStateOf(state(open))
        change { state = it }
        rule.setContent { ZigTheme {
            CompositionLocalProvider(LocalImageLoader provides ImageLoader { null }) { ZigApp(state, AppActions()) }
        } }
    }

    @Test
    fun fileSheetOccupiesTheSameFrameAsTheSkillMenu() {
        var set: (UiState) -> Unit = {}
        render(false) { set = it }
        rule.onNodeWithTag("input").performTextInput("/")
        val skill = rule.onNodeWithTag("slash-menu").getUnclippedBoundsInRoot()
        rule.onNodeWithTag("input").performTextReplacement("")
        set(state(true))
        rule.waitForIdle()
        val sheet = rule.onNodeWithTag("host-sheet").getUnclippedBoundsInRoot()
        assertEquals(skill.left, sheet.left)
        assertEquals(skill.right, sheet.right)
        assertEquals(skill.bottom, sheet.bottom)
    }

    @Test
    fun fileSheetFloatsOverTheChatLikeTheSkillMenu() {
        var set: (UiState) -> Unit = {}
        render(false) { set = it }
        val closed = rule.onNodeWithTag("messages").getUnclippedBoundsInRoot()
        set(state(true))
        rule.waitForIdle()
        assertEquals(closed.bottom, rule.onNodeWithTag("messages").getUnclippedBoundsInRoot().bottom)
    }

    @Test
    fun fileRowsKeepTheApprovedTouchHeightAndSkillRowsDoNotGrow() {
        var set: (UiState) -> Unit = {}
        render(false) { set = it }
        rule.onNodeWithTag("input").performTextInput("/")
        val skill = rule.onNodeWithTag("slash-item").getUnclippedBoundsInRoot()
        rule.onNodeWithTag("input").performTextReplacement("")
        set(state(true))
        rule.waitForIdle()
        val row = rule.onNodeWithTag("host-entry-doc").getUnclippedBoundsInRoot()
        println("ROW_HEIGHTS skill=${skill.bottom - skill.top} file=${row.bottom - row.top}")
        assertTrue("file row height ${row.bottom - row.top}", row.bottom - row.top >= 48.dp)
        assertTrue("skill row height ${skill.bottom - skill.top}", skill.bottom - skill.top < 48.dp)
        rule.onNodeWithText("Folder").assertIsDisplayed()
        rule.onNodeWithText("PDF").assertIsDisplayed()
        rule.onNodeWithText("42 B").assertIsDisplayed()
    }
}
