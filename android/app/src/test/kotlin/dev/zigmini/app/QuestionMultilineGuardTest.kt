package dev.zigmini.app

import androidx.activity.ComponentActivity
import androidx.compose.ui.input.key.Key
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.test.ExperimentalTestApi
import androidx.compose.ui.test.SemanticsNodeInteraction
import androidx.compose.ui.test.hasSetTextAction
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performKeyInput
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.test.performTextInput
import androidx.compose.ui.test.performTextReplacement
import androidx.compose.ui.test.pressKey
import dev.zigmini.app.ui.AppActions
import dev.zigmini.app.ui.ZigApp
import dev.zigmini.app.ui.ZigTheme
import dev.zigmini.core.ActionAnswer
import dev.zigmini.core.ActionRequest
import dev.zigmini.core.DecisionInfo
import dev.zigmini.core.GatewayJson
import dev.zigmini.core.GatewaySocket
import dev.zigmini.core.I18n
import dev.zigmini.core.QuestionAnswer
import dev.zigmini.core.UiLanguage
import dev.zigmini.core.strings.ScreensStrings
import kotlinx.serialization.json.JsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

private fun lines(count: Int) = (1..count).joinToString("\n") { "line $it" }

private fun SemanticsNodeInteraction.text(): String = fetchSemanticsNode().config[SemanticsProperties.EditableText].text

private fun SemanticsNodeInteraction.heightWith(text: String): Float {
    performTextReplacement(text)
    return fetchSemanticsNode().boundsInRoot.height
}

internal fun guardGrowsThenScrolls(field: () -> SemanticsNodeInteraction) {
    val one = field().heightWith(lines(1))
    val three = field().heightWith(lines(3))
    val eight = field().heightWith(lines(8))
    val fourteen = field().heightWith(lines(14))
    assertTrue("three lines ($three) are taller than one ($one)", three > one)
    assertTrue("eight lines ($eight) are taller than three ($three)", eight > three)
    assertEquals("past eight lines the field scrolls instead of growing", eight, fourteen, 0.5f)
    assertEquals(lines(14), field().text())
}

@OptIn(ExperimentalTestApi::class)
private fun SemanticsNodeInteraction.typeLines(first: String, second: String) {
    performTextInput(first)
    performKeyInput { pressKey(Key.Enter) }
    performTextInput(second)
}

private fun inputDecision(method: String) = DecisionInfo(
    id = "input-decision", revision = 1, scope = "conv:main", legacyActionId = "input-action",
    method = method, bindingState = "live", status = "pending", allowedActions = listOf("answer"),
    payload = GatewayJson.parseToJsonElement("""{"title":${JsonPrimitive("Release note")}}"""),
)

@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], qualifiers = "w390dp-h844dp-xxhdpi")
class QuestionMultilineGuardTest {
    @get:Rule val rule = createAndroidComposeRule<ComponentActivity>()

    private fun typed(index: Int) = rule.onAllNodesWithTag("question-text")[index].performScrollTo()
    private fun comment() = rule.onNodeWithTag("answer-comment").performScrollTo()

    @Test fun enterInATypedAnswerMakesANewLineAndTheLinesAreSent() {
        val sent = mutableListOf<ActionAnswer>()
        rule.setContent { QuestionCardSurface(textOnlyRequest(), AppActions(answer = { sent += it })) }
        typed(0).typeLines("first line", "second line")
        assertEquals("first line\nsecond line", typed(0).text())
        comment().typeLines("note 1", "note 2")
        assertEquals("note 1\nnote 2", comment().text())
        rule.onNodeWithText(I18n.t(ScreensStrings, "screens.send", UiLanguage.EN)).performScrollTo().performClick()
        rule.waitForIdle()
        assertEquals(
            listOf(ActionAnswer.Questions("free", mapOf("name" to QuestionAnswer(emptyList(), "first line\nsecond line")), "note 1\nnote 2")),
            sent,
        )
    }

    @Test fun pastedLinesKeepTheirBreaksInTheTypedAnswer() {
        rule.setContent { QuestionCardSurface(splitRequest()) }
        typed(1).performTextInput("Web\nApp")
        assertEquals("Web\nApp", typed(1).text())
    }

    @Test fun chatCardFieldsGrowThenScroll() {
        rule.setContent { QuestionCardSurface(textOnlyRequest()) }
        guardGrowsThenScrolls { typed(0) }
        guardGrowsThenScrolls { comment() }
    }

    @Test fun chatCardInputAnswerGrowsThenScrolls() {
        rule.setContent { QuestionCardSurface(ActionRequest(actionId = "input-action", method = "input", title = "Release note")) }
        guardGrowsThenScrolls { rule.onNode(hasSetTextAction()).performScrollTo() }
    }

    private fun showInbox(method: String) {
        val inbox = questionInbox(inputDecision(method))
        rule.setContent {
            ZigTheme {
                ZigApp(UiState(screen = Screen.Chat, connection = GatewaySocket.State.OPEN, page = AppPage.Inbox, inbox = inbox,
                    uiLanguage = UiLanguage.EN), AppActions())
            }
        }
    }

    private fun inboxAnswer() = rule.onNodeWithTag("answer-text").performScrollTo()

    @Test fun inboxInputAnswerGrowsThenScrolls() {
        showInbox("input")
        guardGrowsThenScrolls { inboxAnswer() }
    }

    @Test fun inboxEditorAnswerScrollsPastEightLines() {
        showInbox("editor")
        val field = { inboxAnswer() }
        val four = field().heightWith(lines(4))
        val eight = field().heightWith(lines(8))
        assertTrue("eight lines ($eight) are taller than the editor's first four ($four)", eight > four)
        assertEquals("past eight lines the editor scrolls instead of growing", eight, field().heightWith(lines(14)), 0.5f)
    }

    /** Display evidence of a long typed answer on the chat card; not an assertion. */
    @Test fun capturesALongTypedAnswer() {
        rule.setContent { QuestionCardSurface(splitRequest()) }
        typed(1).performTextReplacement(lines(12))
        comment().performTextReplacement(lines(3))
        captureQuestion(rule, "multiline-long-answer")
    }
}
