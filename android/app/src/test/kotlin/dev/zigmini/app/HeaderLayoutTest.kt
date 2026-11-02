package dev.zigmini.app

import androidx.activity.ComponentActivity
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.test.assertContentDescriptionEquals
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertTextEquals
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performSemanticsAction
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.unit.Density
import androidx.compose.ui.unit.toSize
import dev.zigmini.app.ui.AppActions
import dev.zigmini.app.ui.ZigApp
import dev.zigmini.app.ui.ZigTheme
import dev.zigmini.core.ChatState
import dev.zigmini.core.DecisionCounters
import dev.zigmini.core.GatewaySocket
import dev.zigmini.core.InboxState
import dev.zigmini.core.ModelChoice
import dev.zigmini.core.ModelInfo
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
@Config(sdk = [35], qualifiers = "w360dp-h640dp-xxhdpi")
class HeaderLayoutTest {
    @get:Rule val rule = createAndroidComposeRule<ComponentActivity>()

    private val choice = ModelChoice("fixture", "long", "Very long model name for header overflow regression")
    private val other = ModelChoice("fixture", "other", "Other model")

    private fun show(scale: Float, voice: Boolean = true, models: Boolean = true, offline: Boolean = false, actions: AppActions = AppActions()) {
        val state = UiState(
            screen = Screen.Chat,
            connection = if (offline) GatewaySocket.State.CLOSED else GatewaySocket.State.OPEN,
            chat = ChatState(omo = "ready"),
            voiceAvailable = voice,
            inbox = InboxState(counters = DecisionCounters(pending = 123)),
            models = if (models) ModelInfo(current = choice, options = listOf(choice, other)) else null,
        )
        rule.setContent {
            val density = LocalDensity.current
            CompositionLocalProvider(LocalDensity provides Density(density.density, scale)) {
                ZigTheme { ZigApp(state, actions) }
            }
        }
    }

    private fun bounds(tag: String): Rect {
        val node = rule.onNodeWithTag(tag).assertIsDisplayed().fetchSemanticsNode()
        return Rect(node.positionInRoot, node.size.toSize())
    }

    private fun assertHeader(models: Boolean = true, voice: Boolean = true) {
        // Unclipped layout coordinates catch controls hidden by clipping and minimum touch-target overflow.
        val tags = listOf("status-toggle", "connection-status", "inbox-open") +
            (if (models) listOf("model-picker") else emptyList()) + (if (voice) listOf("tts") else emptyList())
        val rectangles = tags.map { it to bounds(it) }
        val width = rule.activity.resources.displayMetrics.widthPixels.toFloat()
        for ((tag, rect) in rectangles) {
            assertTrue("$tag has positive area: $rect", rect.width > 0 && rect.height > 0)
            assertTrue("$tag stays inside screen: $rect / $width", rect.left >= 0 && rect.right <= width)
            if (tag in listOf("inbox-open", "tts", "model-picker")) {
                assertTrue("$tag preserves its minimum control bounds: $rect",
                    rect.width >= 40 * rule.density.density && rect.height >= 40 * rule.density.density)
            }
        }
        for ((left, right) in rectangles.zipWithNext()) {
            assertTrue("${left.first} overlaps ${right.first}: ${left.second} / ${right.second}",
                left.second.right <= right.second.left)
            assertTrue("one header row", left.second.top < right.second.bottom && right.second.top < left.second.bottom)
        }
        rule.onNodeWithTag("inbox-badge", useUnmergedTree = true).assertIsDisplayed()
    }

    @Test fun defaultFontKeepsEveryControlInOneRow() {
        show(1f)
        assertHeader()
    }

    @Test fun largeFontKeepsEveryControlInOneRow() {
        show(1.5f)
        assertHeader()
    }

    @Test fun absentVoiceAndModelKeepRemainingControlsVisible() {
        show(1.5f, voice = false, models = false)
        assertHeader(models = false, voice = false)
        rule.onNodeWithTag("tts").assertDoesNotExist()
        rule.onNodeWithTag("model-picker").assertDoesNotExist()
    }

    @Test fun absentVoiceKeepsTheModelAndItsReservedWidth() {
        show(1.5f, voice = false)
        assertHeader(voice = false)
        rule.onNodeWithTag("tts").assertDoesNotExist()
    }

    @Test fun absentModelKeepsVoiceAndInboxVisible() {
        show(1.5f, models = false)
        assertHeader(models = false)
        rule.onNodeWithTag("model-picker").assertDoesNotExist()
    }

    @Test fun reconnectingStatusCannotDisplaceTheOtherControls() {
        show(1.5f, offline = true)
        assertHeader()
        rule.onNodeWithTag("connection-status").assertTextEquals("Reconnecting to the gateway")
    }

    @Test fun largeFontControlsKeepTheirActionsAndAccessibleNames() {
        var voice: Boolean? = null
        var inbox = false
        var gateways = false
        var status = false
        var selected: ModelChoice? = null
        show(1.5f, actions = AppActions(
            setTts = { voice = it }, setInboxOpen = { inbox = it }, setGatewaysOpen = { gateways = it },
            setStatusOpen = { status = it }, setModel = { selected = it },
        ))
        rule.onNodeWithTag("tts").assertContentDescriptionEquals("Voice answers off").performClick()
        rule.onNodeWithTag("inbox-open").assertContentDescriptionEquals("Inbox, 123 need a check").performClick()
        rule.onNodeWithTag("connection-status").assertTextEquals("Checking the work state").performClick()
        rule.onNodeWithTag("status-toggle").performClick()
        rule.onNodeWithTag("model-picker").performClick()
        rule.onNodeWithText(other.name).performClick()
        assertEquals(true, voice)
        assertTrue(inbox && gateways && status)
        assertEquals(other, selected)
        rule.onNodeWithTag("connection-status").performSemanticsAction(SemanticsActions.OnLongClick) { assertTrue(it()) }
        rule.onNodeWithTag("app-version").assertIsDisplayed()
    }
}
