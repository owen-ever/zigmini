package dev.zigmini.app

import androidx.activity.ComponentActivity
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertIsEnabled
import androidx.compose.ui.test.assertIsNotEnabled
import androidx.compose.ui.test.getBoundsInRoot
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.test.performTouchInput
import dev.zigmini.app.ui.AppActions
import dev.zigmini.core.ActionAnswer
import dev.zigmini.core.ActionRequest
import dev.zigmini.core.DecisionAnswerRequest
import dev.zigmini.core.DecisionResponse
import dev.zigmini.core.Question
import dev.zigmini.core.QuestionAnswer
import dev.zigmini.core.QuestionOption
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
@Config(sdk = [35], qualifiers = "w390dp-h844dp-xxhdpi")
class QuestionMarkdownTest {
    @get:Rule val rule = createAndroidComposeRule<ComponentActivity>()

    @Test fun plainTextQuestionDetailAndDescriptionStayLiteral() {
        val req = ActionRequest(actionId = "plain", method = "question", title = "Plain question",
            detail = "Plan details remain readable.",
            questions = listOf(Question("one", question = "Which plan should we use?",
                options = listOf(QuestionOption("Plan A", "Keep the current plan.")))))
        rule.setContent { QuestionCardSurface(req) }
        for (text in listOf(req.title, req.detail, req.questions.single().question, "Plan A", "Keep the current plan.")) {
            rule.onNodeWithText(text, useUnmergedTree = true).assertIsDisplayed()
        }
        rule.onAllNodesWithTag("md-table").assertCountEquals(0)
        captureQuestion(rule, "plain-dark")
    }

    @Test fun permissionDetailStaysLiteralCommandText() {
        val command = "rm -rf **/build && echo `done`"
        val permission = ActionRequest(actionId = "perm", method = "select", permission = true, title = "Permission",
            detail = command, options = listOf("Allow once", "Deny"))
        rule.setContent { QuestionCardSurface(permission) }
        rule.onNodeWithText(command, useUnmergedTree = true).assertIsDisplayed()
        rule.onAllNodesWithTag("md-table").assertCountEquals(0)
    }

    @Test fun optionDescriptionIsSmallerThanTheOptionName() {
        val req = ActionRequest(actionId = "size", method = "question", title = "Sizes",
            questions = listOf(Question("one", question = "Pick", options = listOf(QuestionOption("Plan A", "**Keep** the plan.")))))
        rule.setContent { QuestionCardSurface(req) }
        fun size(text: String): Float {
            val results = mutableListOf<androidx.compose.ui.text.TextLayoutResult>()
            rule.onNodeWithText(text, useUnmergedTree = true).fetchSemanticsNode()
                .config[androidx.compose.ui.semantics.SemanticsActions.GetTextLayoutResult].action!!.invoke(results)
            return results.single().layoutInput.style.fontSize.value
        }
        assertTrue("description is smaller than the name", size("Keep the plan.") < size("Plan A"))
    }

    @Test fun htmlAndScriptAreVisibleLiteralTextOnTheRealCard() {
        val html = "<img src=x onerror=alert(1)>"
        val script = "<script>alert(1)</script>"
        val req = ActionRequest(actionId = "html", method = "question", title = "Literal HTML",
            detail = html, questions = listOf(Question("one", question = script,
                options = listOf(QuestionOption("Keep literal", "$html\n$script")))))
        rule.setContent { QuestionCardSurface(req) }
        for (text in listOf(html, script, "$html\n$script")) {
            val node = rule.onNodeWithText(text, useUnmergedTree = true).assertIsDisplayed()
            assertEquals(text, node.fetchSemanticsNode().config[SemanticsProperties.Text].single().text)
        }
        captureQuestion(rule, "html-script-dark")
    }

    @Test fun markdownOptionsStillSubmitMultipleQuestionAnswers() {
        val req = ActionRequest(actionId = "group", method = "question", title = "Two questions",
            questions = listOf(
                Question("one", question = "**First** plan?", options = listOf(QuestionOption("A", "`first`"))),
                Question("two", question = "**Second** plan?", multiSelect = true,
                    options = listOf(QuestionOption("B", "**second**"), QuestionOption("C", "- third"))),
            ))
        val decision = questionDecision(req)
        val sent = mutableListOf<DecisionAnswerRequest>()
        rule.setContent { QuestionCardSurface(req, AppActions(submitDecision = { _, answer -> sent += answer }), questionInbox(decision)) }
        rule.onNodeWithText("A").performClick()
        rule.onNodeWithTag("decision-submit").assertIsNotEnabled()
        rule.onNodeWithText("B").performClick()
        rule.onNodeWithText("C").performClick()
        rule.onNodeWithTag("decision-submit").assertIsEnabled().performClick()
        assertEquals(DecisionResponse.Answers(mapOf("one" to QuestionAnswer(listOf("A")), "two" to QuestionAnswer(listOf("B", "C")))),
            sent.single().response)
    }

    @Test
    @Config(qualifiers = "w320dp-h700dp-xxhdpi")
    fun wideOptionTableScrollsInsideTheCardAndDoesNotCoverSend() {
        val table = "| first column | second column | third column | last column |\n| --- | --- | --- | --- |\n" +
            "| ${"long text ".repeat(10)} | ${"other text ".repeat(10)} | more text | final cell |"
        val req = ActionRequest(actionId = "wide", method = "question", title = "Wide option",
            questions = listOf(Question("one", question = "Choose the table.",
                options = listOf(QuestionOption("Table option", table)))))
        val sent = mutableListOf<ActionAnswer>()
        rule.setContent { QuestionCardSurface(req, AppActions(answer = { sent += it })) }
        val viewport = rule.onNodeWithTag("md-table", useUnmergedTree = true)
        val card = rule.onNodeWithTag("action-wide").getBoundsInRoot()
        val bounds = viewport.getBoundsInRoot()
        assertTrue("table stays inside card", bounds.left >= card.left && bounds.right <= card.right)
        val range = viewport.fetchSemanticsNode().config[SemanticsProperties.HorizontalScrollAxisRange]
        assertTrue("wide table can scroll", range.maxValue() > 0f)
        val before = range.value()
        viewport.performTouchInput {
            down(Offset(width * 0.8f, height / 2f))
            moveTo(Offset(width * 0.1f, height / 2f), delayMillis = 300)
            up()
        }
        rule.waitForIdle()
        assertTrue("table responds to horizontal drag inside option button", range.value() > before)
        assertTrue("table drag does not select the option", sent.isEmpty())
        rule.onNodeWithText("Table option").performClick()
        val send = rule.onNodeWithText("Submit", useUnmergedTree = false).performScrollTo().assertIsDisplayed()
        assertTrue("Send is below the table, without overlap",
            send.getBoundsInRoot().top >= viewport.getBoundsInRoot().bottom)
        send.performClick()
        assertEquals(listOf("Table option"), (sent.single() as ActionAnswer.Questions).answers.getValue("one").selected)
        captureQuestion(rule, "wide-option-dark")
    }
}
