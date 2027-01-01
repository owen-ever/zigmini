package dev.zigmini.app

import androidx.activity.ComponentActivity
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.test.assertContentDescriptionEquals
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertTextEquals
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performSemanticsAction
import androidx.compose.ui.text.TextLayoutResult
import androidx.compose.ui.unit.Density
import androidx.compose.ui.unit.toSize
import dev.zigmini.app.ui.AppActions
import dev.zigmini.app.ui.ZigApp
import dev.zigmini.app.ui.ZigTheme
import dev.zigmini.core.ActivityState
import dev.zigmini.core.ChatState
import dev.zigmini.core.ConversationActivity
import dev.zigmini.core.DecisionCounters
import dev.zigmini.core.GatewaySocket
import dev.zigmini.core.InboxState
import dev.zigmini.core.ModelChoice
import dev.zigmini.core.ModelInfo
import dev.zigmini.core.UiLanguage
import dev.zigmini.core.newSessionLabel
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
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

    private fun show(scale: Float, voice: Boolean = true, models: Boolean = true, offline: Boolean = false, actions: AppActions = AppActions(), level: String? = null) {
        val state = UiState(
            screen = Screen.Chat,
            connection = if (offline) GatewaySocket.State.CLOSED else GatewaySocket.State.OPEN,
            chat = ChatState(omo = "ready"),
            voiceAvailable = voice,
            inbox = InboxState(counters = DecisionCounters(pending = 123)),
            models = if (models) ModelInfo(current = choice, thinkingLevel = level, thinkingLevels = listOfNotNull(level, "low".takeIf { level != null }), options = listOf(choice, other)) else null,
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

    /** The head (work 52664c6d): the model, New session and the connection in one row. The inbox and the work status are in the bar under the page. */
    private fun assertHeader(models: Boolean = true, level: Boolean = false) {
        // Unclipped layout coordinates catch controls hidden by clipping and minimum touch-target overflow.
        val tags = (if (models) listOf("model-picker") else emptyList()) + (if (level) listOf("thinking-picker") else emptyList()) + listOf("new-session", "connection-status")
        val rectangles = tags.map { it to bounds(it) }
        val width = rule.activity.resources.displayMetrics.widthPixels.toFloat()
        val press = 44 * rule.density.density
        for ((tag, rect) in rectangles) {
            assertTrue("$tag has positive area: $rect", rect.width > 0 && rect.height > 0)
            assertTrue("$tag stays inside screen: $rect / $width", rect.left >= 0 && rect.right <= width)
            assertTrue("$tag is high enough for a finger: $rect", rect.height >= press)
            if (tag != "connection-status") assertTrue("$tag preserves its minimum control bounds: $rect", rect.width >= press)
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

    /** The longest level stays whole beside a long model; New session and the good connection leave their words to a screen reader. */
    @Test fun largeFontKeepsTheThinkingLevelWholeInTheSameRow() {
        show(1.5f, level = "xhigh")
        assertHeader(level = true)
        assertFalse("the level is whole", ellipsized("Very high"))
        assertTrue("the model keeps its minimum", bounds("model-picker").width >= 64 * rule.density.density)
        rule.onNodeWithTag("new-session").assertContentDescriptionEquals(newSessionLabel(UiLanguage.EN))
        rule.onNodeWithTag("connection-status").assertContentDescriptionEquals("Checking the work state")
    }

    @Test
    @Config(qualifiers = "w320dp-h640dp-xxhdpi")
    fun theSmallestPhoneWithTheLargestFontKeepsOneRowWhileReconnecting() {
        show(2f, offline = true, level = "xhigh")
        assertHeader(level = true)
        rule.onNodeWithTag("connection-status").assertTextEquals("Reconnecting to the gateway")
    }

    @Test fun absentVoiceAndModelKeepRemainingControlsVisible() {
        show(1.5f, voice = false, models = false)
        assertHeader(models = false)
        rule.onNodeWithTag("tts").assertDoesNotExist()
        rule.onNodeWithTag("model-picker").assertDoesNotExist()
    }

    @Test fun absentVoiceKeepsTheModelAndItsReservedWidth() {
        show(1.5f, voice = false)
        assertHeader()
        rule.onNodeWithTag("tts").assertDoesNotExist()
    }

    // The voice switch is on the More page now (MoreScreenTest): with the voice setting on, the head still has no such control.
    @Test fun absentModelKeepsNewSessionAndTheInboxVisible() {
        show(1.5f, models = false)
        assertHeader(models = false)
        rule.onNodeWithTag("tts").assertDoesNotExist()
        rule.onNodeWithTag("model-picker").assertDoesNotExist()
    }

    /** Whether the one line that shows [text] ends in an ellipsis. */
    private fun ellipsized(text: String): Boolean {
        val layouts = mutableListOf<TextLayoutResult>()
        checkNotNull(rule.onNodeWithText(text, useUnmergedTree = true).fetchSemanticsNode().config[SemanticsActions.GetTextLayoutResult].action).invoke(layouts)
        return layouts.single().isLineEllipsized(0)
    }

    @Test fun theModelsNameGetsShorterBeforeAnyControl() {
        show(1.5f)
        val model = bounds("model-picker")
        val session = bounds("new-session")
        assertTrue("the model keeps its minimum: $model", model.width >= 64 * rule.density.density)
        assertTrue("the model stops before New session: $model / $session", model.right < session.left)
        assertTrue("the long name of the model is cut", ellipsized(choice.name))
        assertFalse("New session shows its whole label", ellipsized(newSessionLabel(UiLanguage.EN)))
    }

    /** Work 52664c6d: on a common phone the head has room for the name of a model like this one, in both languages. */
    @Test
    @Config(qualifiers = "w390dp-h844dp-xxhdpi")
    fun aConnectedPhoneShowsTheWholeNameOfAModel() {
        val opus = ModelChoice("anthropic-subscription", "claude-opus", "Claude Opus")
        var lang by mutableStateOf(UiLanguage.EN)
        rule.setContent {
            val state = UiState(
                screen = Screen.Chat, connection = GatewaySocket.State.OPEN, chat = ChatState(omo = "ready"), uiLanguage = lang,
                activity = ConversationActivity(main = true, works = 0, state = ActivityState.Idle, rev = 1), models = ModelInfo(current = opus, options = listOf(opus)),
            )
            ZigTheme { ZigApp(state, AppActions()) }
        }
        for ((next, connected) in listOf(UiLanguage.EN to "Connected", UiLanguage.KO to "연결됨")) {
            lang = next
            rule.onNodeWithTag("connection-status").assertTextEquals(connected)
            assertFalse("$next: the name of the model is whole", ellipsized(opus.name))
            assertFalse("$next: the connection is whole", ellipsized(connected))
        }
    }

    @Test fun reconnectingStatusCannotDisplaceTheOtherControls() {
        show(1.5f, offline = true)
        assertHeader()
        rule.onNodeWithTag("connection-status").assertTextEquals("Reconnecting to the gateway")
    }

    // The inbox and the work status went from the head to the bar with their tags and names; the connection opens the gateway
    // screen of More and, on a long press, the app version there. The voice switch is on the More page (MoreScreenTest).
    @Test fun largeFontControlsKeepTheirActionsAndAccessibleNames() {
        val pages = mutableListOf<AppPage>()
        val more = mutableListOf<MorePage?>()
        var sessions = 0
        var selected: ModelChoice? = null
        show(1.5f, actions = AppActions(
            openPage = { pages += it }, openMore = { more += it }, openNewSession = { sessions++ }, setModel = { selected = it },
        ))
        rule.onNodeWithTag("inbox-open").assertContentDescriptionEquals("Inbox, 123 need a check").performClick()
        rule.onNodeWithTag("connection-status").assertTextEquals("Checking the work state").performClick()
        rule.onNodeWithTag("status-toggle").assertContentDescriptionEquals("Show the work status").performClick()
        rule.onNodeWithTag("new-session").performClick()
        rule.onNodeWithTag("model-picker").performClick()
        rule.onNodeWithText(other.name).performClick()
        assertEquals(listOf(AppPage.Inbox, AppPage.Work), pages)
        assertEquals(listOf<MorePage?>(MorePage.Gateway), more)
        assertEquals(1, sessions)
        assertEquals(other, selected)
        rule.onNodeWithTag("connection-status").performSemanticsAction(SemanticsActions.OnLongClick) { assertTrue(it()) }
        assertEquals(listOf<MorePage?>(MorePage.Gateway, MorePage.Version), more)
    }
}
