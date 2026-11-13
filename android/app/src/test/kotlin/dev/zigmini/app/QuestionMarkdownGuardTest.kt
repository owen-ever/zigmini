package dev.zigmini.app

import android.graphics.Bitmap
import android.graphics.Canvas
import androidx.activity.ComponentActivity
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.junit4.AndroidComposeTestRule
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.test.ext.junit.rules.ActivityScenarioRule
import dev.zigmini.app.ui.ActionCard
import dev.zigmini.app.ui.AppActions
import dev.zigmini.app.ui.LocalUiLanguage
import dev.zigmini.app.ui.Zig
import dev.zigmini.app.ui.ZigApp
import dev.zigmini.app.ui.ZigTheme
import dev.zigmini.core.ActionRequest
import dev.zigmini.core.ChatItem
import dev.zigmini.core.DecisionCounters
import dev.zigmini.core.DecisionInfo
import dev.zigmini.core.DecisionsPage
import dev.zigmini.core.GatewayJson
import dev.zigmini.core.GatewaySocket
import dev.zigmini.core.InboxState
import dev.zigmini.core.Question
import dev.zigmini.core.QuestionOption
import dev.zigmini.core.UiLanguage
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.JsonPrimitive
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import java.io.File

internal typealias QuestionRule = AndroidComposeTestRule<ActivityScenarioRule<ComponentActivity>, ComponentActivity>

internal fun questionMarkdown(prefix: String) =
    "- **$prefix bold** and `$prefix code`\n\n| $prefix column | value |\n| --- | --- |\n| row | cell |"

internal fun markdownRequest() = ActionRequest(
    actionId = "markdown", method = "question", title = "Choose a plan",
    detail = questionMarkdown("Detail"),
    questions = listOf(Question(
        id = "first", header = "**Header**", question = questionMarkdown("Question"),
        options = listOf(QuestionOption("**Option label**", questionMarkdown("Option"))),
        multiSelect = true, required = false,
    )),
)

internal fun questionDecision(req: ActionRequest, live: Boolean = true) = DecisionInfo(
    id = "markdown-decision", revision = 1, scope = "conv:main", legacyActionId = req.actionId,
    method = "question", bindingState = if (live) "live" else "unknown",
    status = if (live) "pending" else "needs_review", allowedActions = if (live) listOf("answer") else listOf("recheck"),
    payload = GatewayJson.parseToJsonElement(
        """{"title":${JsonPrimitive(req.title)},"detail":${JsonPrimitive(req.detail)},"questions":${GatewayJson.encodeToString(req.questions)}}""",
    ),
)

internal fun questionInbox(decision: DecisionInfo) = InboxState().snapshotRequested().withPage(
    DecisionsPage(listOf(decision), DecisionCounters(pending = 1, unresolved = 1)), reset = true,
)

@Composable
internal fun QuestionCardSurface(req: ActionRequest, actions: AppActions = AppActions(), inbox: InboxState = InboxState()) {
    ZigTheme {
        CompositionLocalProvider(LocalUiLanguage provides UiLanguage.EN) {
            Column(Modifier.fillMaxSize().background(Zig.bg).verticalScroll(rememberScrollState()).padding(12.dp)) {
                ActionCard(ChatItem.Action("card", "", req, null), inbox, true, actions)
            }
        }
    }
}

/** Shared with the real-code mutation run: checks rendering, not parser output or source strings. */
internal fun guardQuestionMarkdown(rule: QuestionRule) {
    rule.onAllNodesWithTag("md-table", useUnmergedTree = true).assertCountEquals(3)
    for (prefix in listOf("Question", "Detail", "Option")) {
        val text = rule.onNodeWithText("\u2022 $prefix bold and $prefix code", useUnmergedTree = true)
            .fetchSemanticsNode().config[SemanticsProperties.Text].single()
        assertTrue("$prefix bold has a bold span", text.spanStyles.any { it.item.fontWeight == FontWeight.Bold })
        assertTrue("$prefix code has a monospace span", text.spanStyles.any { it.item.fontFamily == FontFamily.Monospace })
        assertTrue("raw Markdown is gone", "**" !in text.text && '`' !in text.text)
        rule.onNodeWithText("$prefix column", useUnmergedTree = true).assertExists()
    }
    rule.onNodeWithText("[**Header**]", useUnmergedTree = true).assertExists()
    rule.onNodeWithText("**Option label**", useUnmergedTree = true).assertExists()
}

internal fun captureQuestion(rule: QuestionRule, name: String) {
    rule.waitForIdle()
    val view = rule.activity.window.decorView
    val bitmap = Bitmap.createBitmap(view.width, view.height, Bitmap.Config.ARGB_8888)
    view.draw(Canvas(bitmap))
    val file = File("build/screenshots/question-card-$name.png")
    file.parentFile!!.mkdirs()
    file.outputStream().use { bitmap.compress(Bitmap.CompressFormat.PNG, 100, it) }
    assertTrue("capture is non-empty", file.length() > 10_000)
}

@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], qualifiers = "w390dp-h844dp-xxhdpi")
class QuestionMarkdownGuardTest {
    @get:Rule val rule = createAndroidComposeRule<ComponentActivity>()

    @Test fun liveChatQuestionDetailAndOptionUseChatMarkdown() {
        rule.setContent { QuestionCardSurface(markdownRequest()) }
        guardQuestionMarkdown(rule)
        captureQuestion(rule, "markdown-chat-dark")
    }

    @Test fun readOnlyInboxQuestionDetailAndOptionUseChatMarkdown() {
        val inbox = questionInbox(questionDecision(markdownRequest(), live = false))
        rule.setContent {
            ZigTheme {
                ZigApp(UiState(screen = Screen.Chat, connection = GatewaySocket.State.OPEN, inboxOpen = true,
                    inbox = inbox, uiLanguage = UiLanguage.EN), AppActions())
            }
        }
        guardQuestionMarkdown(rule)
        captureQuestion(rule, "markdown-inbox-dark")
    }
}
