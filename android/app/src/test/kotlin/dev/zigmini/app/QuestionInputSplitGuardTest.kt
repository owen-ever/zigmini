package dev.zigmini.app

import androidx.activity.ComponentActivity
import androidx.compose.ui.test.SemanticsNodeInteraction
import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.assertIsEnabled
import androidx.compose.ui.test.assertIsNotEnabled
import androidx.compose.ui.test.assertTextEquals
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.test.performTextClearance
import androidx.compose.ui.test.performTextInput
import dev.zigmini.app.ui.AppActions
import dev.zigmini.app.ui.ZigApp
import dev.zigmini.app.ui.ZigTheme
import dev.zigmini.core.ActionAnswer
import dev.zigmini.core.ActionRequest
import dev.zigmini.core.GatewaySocket
import dev.zigmini.core.I18n
import dev.zigmini.core.Question
import dev.zigmini.core.QuestionAnswer
import dev.zigmini.core.QuestionOption
import dev.zigmini.core.UiLanguage
import dev.zigmini.core.strings.ScreensStrings
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

internal fun splitRequest() = ActionRequest(
    actionId = "split", method = "question", title = "Release plan",
    questions = listOf(
        Question(
            id = "when", header = "When", question = "When should we ship?",
            options = listOf(QuestionOption("Now", "Ship right away."), QuestionOption("Tomorrow", "Ship tomorrow morning.")),
        ),
        Question(
            id = "where", header = "Where", question = "Who should hear about it?",
            options = listOf(QuestionOption("Web"), QuestionOption("App"), QuestionOption("Mail")), multiSelect = true, required = false,
        ),
    ),
)

internal fun textOnlyRequest() = ActionRequest(
    actionId = "free", method = "question", title = "Name",
    questions = listOf(Question(id = "name", header = "Name", question = "Type a name for the new work.")),
)

private fun hint(key: String) = I18n.t(ScreensStrings, key, UiLanguage.EN)


private fun QuestionRule.choice(index: Int): SemanticsNodeInteraction = onAllNodesWithTag("answer-choice")[index].performScrollTo()
private fun QuestionRule.typed(index: Int): SemanticsNodeInteraction = onAllNodesWithTag("question-text")[index].performScrollTo()

private val WHEN_CHOICES = 0..1
private val WHERE_CHOICES = 2..4

private fun QuestionRule.assertChoices(range: Iterable<Int>, enabled: Boolean) {
    for (i in range) if (enabled) choice(i).assertIsEnabled() else choice(i).assertIsNotEnabled()
}

private fun QuestionRule.assertHints(vararg keys: String) {
    val nodes = onAllNodesWithTag("question-lock-hint", useUnmergedTree = true)
    nodes.assertCountEquals(keys.size)
    keys.forEachIndexed { i, key -> nodes[i].assertTextEquals(hint(key)) }
}

/**
 * The per-question input split on the two-question card of [splitRequest]: a picked choice turns off that question's typed
 * answer (the note stays on), a typed answer turns off that question's choices, and undoing either turns the other back on.
 */
internal fun guardQuestionInputSplit(rule: QuestionRule) {
    rule.assertChoices(WHEN_CHOICES + WHERE_CHOICES, enabled = true)
    rule.typed(0).assertIsEnabled()
    rule.typed(1).assertIsEnabled()
    rule.assertHints()

    rule.choice(0).performClick()
    rule.typed(0).assertIsNotEnabled()
    rule.typed(1).assertIsEnabled()
    rule.onNodeWithTag("answer-comment").performScrollTo().assertIsEnabled()
    rule.assertChoices(WHEN_CHOICES + WHERE_CHOICES, enabled = true)
    rule.assertHints("screens.answer.lockedByChoice")

    rule.choice(0).performClick()
    rule.typed(0).assertIsEnabled()
    rule.assertHints()

    rule.typed(0).performTextInput("   ")
    rule.assertChoices(WHEN_CHOICES, enabled = true)
    rule.assertHints()
    rule.typed(0).performTextClearance()

    rule.typed(0).performTextInput("Friday")
    rule.assertChoices(WHEN_CHOICES, enabled = false)
    rule.assertChoices(WHERE_CHOICES, enabled = true)
    rule.typed(1).assertIsEnabled()
    rule.assertHints("screens.answer.lockedByText")

    rule.choice(2).performClick()
    rule.choice(3).performClick()
    rule.typed(1).assertIsNotEnabled()
    rule.assertChoices(WHERE_CHOICES, enabled = true)
    rule.assertHints("screens.answer.lockedByText", "screens.answer.lockedByChoice")
    rule.choice(2).performClick()
    rule.typed(1).assertIsNotEnabled()
    rule.choice(3).performClick()
    rule.typed(1).assertIsEnabled()

    rule.typed(0).performTextClearance()
    rule.assertChoices(WHEN_CHOICES, enabled = true)
    rule.assertHints()
}

@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], qualifiers = "w390dp-h844dp-xxhdpi")
class QuestionInputSplitGuardTest {
    @get:Rule val rule = createAndroidComposeRule<ComponentActivity>()

    @Test fun chatCardSplitsChoicesFromTheTypedAnswerPerQuestion() {
        rule.setContent { QuestionCardSurface(splitRequest()) }
        guardQuestionInputSplit(rule)
    }

    @Test fun inboxAnswerFieldsFollowTheSameSplit() {
        val inbox = questionInbox(questionDecision(splitRequest(), live = true))
        rule.setContent {
            ZigTheme {
                ZigApp(UiState(screen = Screen.Chat, connection = GatewaySocket.State.OPEN, page = AppPage.Inbox,
                    inbox = inbox, uiLanguage = UiLanguage.EN), AppActions())
            }
        }
        guardQuestionInputSplit(rule)
    }

    @Test fun aQuestionWithoutChoicesKeepsItsTypedAnswer() {
        rule.setContent { QuestionCardSurface(textOnlyRequest()) }
        rule.typed(0).performTextInput("Release notes")
        rule.typed(0).assertIsEnabled()
        rule.onNodeWithTag("answer-comment").performScrollTo().assertIsEnabled()
        rule.assertHints()
    }

    @Test fun sendingKeepsTheAnswerShape() {
        val sent = mutableListOf<ActionAnswer>()
        rule.setContent { QuestionCardSurface(splitRequest(), AppActions(answer = { sent += it })) }
        rule.choice(1).performClick()
        rule.typed(1).performTextInput("Slack")
        rule.onNodeWithTag("answer-comment").performScrollTo().performTextInput("after lunch")
        rule.onNodeWithText(hint("screens.send")).performScrollTo().performClick()
        rule.waitForIdle()
        assertEquals(
            listOf(ActionAnswer.Questions("split", mapOf("when" to QuestionAnswer(listOf("Tomorrow")), "where" to QuestionAnswer(emptyList(), "Slack")), "after lunch")),
            sent,
        )
    }

    /** Display evidence of the four states (initial, choice picked, answer typed, no-choice question); not an assertion of the rule. */
    @Test fun capturesTheCardStates() {
        rule.setContent { QuestionCardSurface(splitRequest()) }
        captureQuestion(rule, "input-initial")
        rule.choice(0).performClick()
        rule.choice(2).performClick()
        captureQuestion(rule, "input-choice")
        rule.choice(0).performClick()
        rule.choice(2).performClick()
        rule.typed(0).performTextInput("Friday")
        captureQuestion(rule, "input-text")
    }

    @Test fun capturesTheQuestionWithoutChoices() {
        rule.setContent { QuestionCardSurface(textOnlyRequest()) }
        rule.typed(0).performTextInput("Release notes")
        captureQuestion(rule, "input-text-only")
    }
}
