package dev.zigmini.app

import android.graphics.Bitmap
import android.graphics.Canvas
import android.view.WindowManager
import android.view.inspector.WindowInspector
import androidx.activity.ComponentActivity
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.test.assertContentDescriptionEquals
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertIsEnabled
import androidx.compose.ui.test.assertIsNotEnabled
import androidx.compose.ui.test.assertTextContains
import androidx.compose.ui.test.assertTextEquals
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import dev.zigmini.app.ui.AppActions
import dev.zigmini.app.ui.ThemeChoice
import dev.zigmini.app.ui.ZigApp
import dev.zigmini.app.ui.ZigTheme
import dev.zigmini.core.ActivityState
import dev.zigmini.core.ChatState
import dev.zigmini.core.ConversationActivity
import dev.zigmini.core.DecisionsPage
import dev.zigmini.core.GatewayException
import dev.zigmini.core.GatewayJson
import dev.zigmini.core.GatewaySocket
import dev.zigmini.core.ModelChoice
import dev.zigmini.core.ModelInfo
import dev.zigmini.core.UiLanguage
import dev.zigmini.core.parseEnvelope
import kotlinx.coroutines.CompletableDeferred
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import java.io.File

/** The thinking level beside the model in the head of the main chat, through the real [AppModel]. */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], qualifiers = "w390dp-h844dp-xxhdpi")
class ThinkingLevelScreenTest {
    @get:Rule val rule = createAndroidComposeRule<ComponentActivity>()

    private val opus = ModelChoice("anthropic-subscription", "opus", "Claude Opus")
    private val haiku = ModelChoice("anthropic-subscription", "haiku", "Claude Haiku")
    private val high = ModelInfo(current = opus, thinkingLevel = "high", thinkingLevels = listOf("low", "medium", "high", "xhigh"), options = listOf(opus, haiku))

    private val asked = mutableListOf<String>()
    private val saves = ArrayDeque<CompletableDeferred<ModelInfo>>()
    private val reads = ArrayDeque<CompletableDeferred<ModelInfo>>()

    private fun chat(models: ModelInfo = high, conv: String = "main") = UiState(
        screen = Screen.Chat, connection = GatewaySocket.State.OPEN, chat = ChatState(conv = conv, omo = "ready"), models = models,
        activity = ConversationActivity(main = true, works = 0, state = ActivityState.Idle, rev = 1),
    )

    /** Every request to the gateway waits for the test to answer it, in [saves] and [reads]. */
    private fun live() = AppModel(
        rule.activity.application,
        AppModelTestHooks(
            initialState = chat(),
            decisions = { _, _ -> DecisionsPage() },
            answerDecision = { _, _ -> error("answer is not used") },
            models = { CompletableDeferred<ModelInfo>().also { reads += it }.await() },
            setThinkingLevel = { level -> asked += level; CompletableDeferred<ModelInfo>().also { saves += it }.await() },
        ),
    ).also { model ->
        rule.setContent {
            val state by model.ui.collectAsState()
            ZigTheme { ZigApp(state, AppActions(setThinkingLevel = model::setThinkingLevel, dismissNotice = model::dismissNotice)) }
        }
    }

    private fun changed(info: ModelInfo) = parseEnvelope(
        """{"v":1,"id":"m","ts":"2027-01-01T00:00:00.000Z","conv":"*","type":"model.changed","data":${GatewayJson.encodeToString(ModelInfo.serializer(), info)}}""",
    )!!

    private fun assertLevel(name: String) =
        rule.onNodeWithTag("thinking-picker").assertContentDescriptionEquals("Thinking level: $name. A change applies from the next request.")

    /** The notice of a failed request also says when it failed, behind the sentence (NoticeBar). */
    private fun assertFailureIsShown() =
        rule.onNodeWithTag("notice").assertIsDisplayed().assertTextContains("Could not change the thinking level. Please try again.", substring = true)

    private fun pick(name: String) {
        rule.onNodeWithTag("thinking-picker").performClick()
        rule.onNodeWithText(name).performClick()
        rule.waitForIdle()
    }

    @Test fun aPickedLevelIsSentAndTheGatewaysAnswerIsShown() {
        live()
        assertLevel("High")
        rule.onNodeWithTag("thinking-picker").performClick()
        val options = rule.onAllNodesWithTag("thinking-option")
        for ((index, label) in listOf("Low", "Medium", "✓ High", "Very high").withIndex()) options[index].assertTextEquals(label)
        rule.onNodeWithText("Very high").performClick()
        rule.waitForIdle()
        assertEquals(listOf("xhigh"), asked)
        assertLevel("High").assertIsNotEnabled()
        rule.onNodeWithTag("model-picker").assertIsNotEnabled()
        saves.single().complete(high.copy(thinkingLevel = "xhigh"))
        rule.waitForIdle()
        assertLevel("Very high").assertIsEnabled()
        rule.onNodeWithTag("model-picker").assertIsEnabled()
    }

    @Test fun aRefusedLevelSaysSoAndReadsTheOneInUseAgain() {
        live()
        pick("Low")
        saves.single().completeExceptionally(GatewayException(400, "unknown_thinking_level"))
        rule.waitForIdle()
        assertFailureIsShown()
        assertLevel("High").assertIsNotEnabled()
        reads.single().complete(high.copy(thinkingLevel = "medium", thinkingLevels = listOf("medium", "high")))
        rule.waitForIdle()
        assertLevel("Medium").assertIsEnabled()
        assertFailureIsShown()
    }

    @Test fun anAnswerOlderThanTheNewestEventIsNotShown() {
        val model = live()
        pick("Low")
        model.handleEnvelope(changed(high.copy(thinkingLevel = "medium")))
        saves.single().complete(high.copy(thinkingLevel = "low"))
        rule.waitForIdle()
        assertLevel("Medium").assertIsEnabled()
    }

    @Test fun aNewConnectionReadsTheLevelAgainAndNothingIsPickedUntilThen() {
        val model = live()
        model.onSocketState(GatewaySocket.State.CLOSED)
        assertLevel("High").assertIsNotEnabled()
        rule.onNodeWithTag("model-picker").assertIsNotEnabled()
        model.onSocketState(GatewaySocket.State.OPEN)
        assertLevel("High").assertIsNotEnabled()
        reads.single().complete(high.copy(thinkingLevel = "low"))
        rule.waitForIdle()
        assertLevel("Low").assertIsEnabled()
    }

    @Test fun aLevelThatTheNewModelCannotUseIsToldOnceAlsoWithoutAPicker() {
        val model = live()
        val other = ModelInfo(current = haiku, thinkingLevel = "off", thinkingLevels = listOf("off"), options = listOf(opus, haiku))
        model.handleEnvelope(changed(other))
        rule.onNodeWithText("The new model doesn't offer the old thinking level. It's Off now.").assertIsDisplayed()
        rule.onNodeWithTag("thinking-picker").assertDoesNotExist()
        model.dismissNotice()
        model.handleEnvelope(changed(other))
        rule.waitForIdle()
        assertNull("the same state again says nothing", model.ui.value.notice)
        assertEquals("the engine's level is kept", emptyList<String>(), asked)
    }

    @Test fun thePickerIsThereOnlyInTheMainChatWithAChoice() {
        var state by mutableStateOf(chat())
        rule.setContent { ZigTheme { ZigApp(state, AppActions()) } }
        rule.onNodeWithTag("thinking-picker").assertIsDisplayed()
        for ((why, hidden) in listOf(
            "an older gateway" to chat(high.copy(thinkingLevels = emptyList())),
            "one level" to chat(high.copy(thinkingLevels = listOf("high"))),
            "an agent" to chat(conv = "agent-1"),
        )) {
            state = hidden
            rule.waitForIdle()
            assertEquals(why, 0, rule.onAllNodesWithTag("thinking-picker").fetchSemanticsNodes().size)
            rule.onNodeWithTag("model-picker").assertIsDisplayed()
            rule.onNodeWithTag("new-session").assertTextEquals("New session")
            rule.onNodeWithTag("connection-status").assertTextEquals("Connected")
        }
    }

    private fun pictures(size: String) {
        var theme by mutableStateOf(ThemeChoice.Light)
        var lang by mutableStateOf(UiLanguage.EN)
        rule.setContent { ZigTheme(theme) { ZigApp(chat().copy(uiLanguage = lang), AppActions()) } }
        for (choice in listOf(ThemeChoice.Light, ThemeChoice.Dark)) for (next in listOf(UiLanguage.EN, UiLanguage.KO)) {
            theme = choice
            lang = next
            val look = "$size-${choice.name.lowercase()}-${next.name.lowercase()}"
            screen("thinking-level-$look")
            rule.onNodeWithTag("thinking-picker").performClick()
            rule.onNodeWithText(if (next == UiLanguage.KO) "매우 높음" else "Very high").assertIsDisplayed()
            screen("thinking-level-$look-open")
            rule.onNodeWithText(if (next == UiLanguage.KO) "✓ 높음" else "✓ High").performClick()
        }
    }

    /** The screen with the list over it, which has a window of its own. */
    private fun screen(name: String) {
        rule.waitForIdle()
        val base = rule.activity.window.decorView
        val picture = Bitmap.createBitmap(base.width, base.height, Bitmap.Config.ARGB_8888)
        val canvas = Canvas(picture).also(base::draw)
        for (view in WindowInspector.getGlobalWindowViews()) {
            if (view === base || view.width == 0) continue
            val at = view.layoutParams as WindowManager.LayoutParams
            canvas.save()
            canvas.translate(at.x.toFloat(), at.y.toFloat())
            view.draw(canvas)
            canvas.restore()
        }
        File("build/screenshots").apply { mkdirs() }.resolve("$name.png").outputStream().use { picture.compress(Bitmap.CompressFormat.PNG, 100, it) }
    }

    @Test fun aPhoneShowsTheLevelInBothThemesAndLanguages() = pictures("phone390")

    @Test @Config(qualifiers = "w720dp-h900dp-xxhdpi")
    fun anOpenFoldShowsTheLevelInBothThemesAndLanguages() = pictures("fold720")
}
