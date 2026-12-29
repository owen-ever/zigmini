package dev.zigmini.app

import androidx.activity.ComponentActivity
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.assert
import androidx.compose.ui.test.assertContentDescriptionEquals
import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertIsNotSelected
import androidx.compose.ui.test.assertIsSelected
import androidx.compose.ui.test.assertTextEquals
import androidx.compose.ui.test.getBoundsInRoot
import androidx.compose.ui.test.hasAnyAncestor
import androidx.compose.ui.test.hasTestTag
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.test.performScrollToNode
import dev.zigmini.app.ui.AppActions
import dev.zigmini.app.ui.ZigApp
import dev.zigmini.app.ui.ZigTheme
import dev.zigmini.core.DecisionResponse
import dev.zigmini.core.GatewaySocket
import dev.zigmini.core.InboxState
import dev.zigmini.core.QuestionAnswer
import dev.zigmini.core.UiLanguage
import dev.zigmini.core.asActionRequest
import dev.zigmini.core.toJson
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/** The new look of the inbox page and of the question cards (work 52664c6d): what a user sees and hears of it, on the real screens. */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], qualifiers = "w390dp-h844dp-xxhdpi")
class InboxLookScreenTest {
    @get:Rule val rule = createAndroidComposeRule<ComponentActivity>()

    private fun showInbox() {
        val inbox = questionInbox(questionDecision(splitRequest()))
        rule.setContent {
            ZigTheme {
                ZigApp(UiState(screen = Screen.Chat, connection = GatewaySocket.State.OPEN, page = AppPage.Inbox, inbox = inbox, uiLanguage = UiLanguage.EN), AppActions())
            }
        }
    }

    @Test fun theInboxIsAPageWithItsTitleItsCountsAndNoBackArrowOfItsOwn() {
        showInbox()
        rule.onNodeWithTag("inbox-title").assertTextEquals("Inbox").assert(SemanticsMatcher.keyIsDefined(SemanticsProperties.Heading))
        rule.onNodeWithText("Delivering 0", substring = true).assertIsDisplayed()
        rule.onAllNodesWithTag("inbox-back").assertCountEquals(0)
        rule.onNodeWithTag("page-bar").assertIsDisplayed()
    }

    @Test fun anItemHasItsStateChipAtTheEndOfItsHeadAndItsFactsAsAQuietList() {
        showInbox()
        val item = rule.onNodeWithTag("decision-markdown-decision").getBoundsInRoot()
        val chip = rule.onNodeWithTag("decision-status").assertTextEquals("Needs a check").getBoundsInRoot()
        assertTrue("the chip $chip stands in the right half of the item $item", chip.left > (item.left + item.right) / 2 && chip.right <= item.right)
        rule.onNodeWithTag("inbox-list").performScrollToNode(hasTestTag("decision-meta"))
        val inMeta = hasAnyAncestor(hasTestTag("decision-meta"))
        // A fact reads as one row: its name with its value.
        rule.onNode(hasText("Kind") and hasText("Question") and inMeta).assertIsDisplayed()
        rule.onNode(hasText("Deadline") and hasText("None") and inMeta).assertIsDisplayed()
        rule.onNode(hasText("State") and hasText("Waiting for an answer") and inMeta).assertIsDisplayed()
        rule.onNode(hasText("Waiting because") and inMeta).assertIsDisplayed()
    }

    @Test fun aChosenChoiceHasACheckMarkIsSelectedAndMovesNoWord() {
        rule.setContent { QuestionCardSurface(splitRequest()) }
        val choice = rule.onAllNodesWithTag("answer-choice")[0].performScrollTo()
        val before = rule.onNodeWithText("Now", useUnmergedTree = true).getBoundsInRoot()
        rule.onAllNodesWithTag("choice-mark", useUnmergedTree = true).assertCountEquals(0)
        choice.performClick()
        rule.onAllNodesWithTag("choice-mark", useUnmergedTree = true).assertCountEquals(1)
        rule.onAllNodesWithTag("answer-choice")[0].assertIsSelected()
        rule.onAllNodesWithTag("answer-choice")[1].assertIsNotSelected()
        assertEquals("the pick moved no word", before, rule.onNodeWithText("Now", useUnmergedTree = true).getBoundsInRoot())
    }

    @Test fun aCardThatWaitsSaysSoInItsHeadAndLeadsToItsItemInTheInbox() {
        val req = splitRequest()
        val decision = questionDecision(req)
        val opened = mutableListOf<String>()
        rule.setContent { QuestionCardSurface(req, AppActions(openInboxAt = { opened += it }), questionInbox(decision)) }
        rule.onNodeWithText("Answer needed · Release plan").assertIsDisplayed()
        rule.onNodeWithTag("card-open-inbox").assertContentDescriptionEquals("In the inbox").performClick()
        assertEquals(listOf(decision.id), opened)
    }

    @Test fun aCardWithoutADecisionHasItsTitleAloneInItsHead() {
        rule.setContent { QuestionCardSurface(splitRequest()) }
        rule.onNodeWithText("Release plan").assertIsDisplayed()
        rule.onAllNodesWithTag("card-open-inbox").assertCountEquals(0)
    }

    @Test fun anAnsweredCardSaysItsStateAndItsAnswerInOneQuietLine() {
        val delivered = questionDecision(splitRequest()).copy(
            status = "delivered", bindingState = "closed", allowedActions = emptyList(),
            answer = DecisionResponse.Answers(mapOf("when" to QuestionAnswer(listOf("Now")))).toJson(),
        )
        val card = delivered.asActionRequest()
        rule.setContent { QuestionCardSurface(card, inbox = InboxState().applyDetail(delivered).bindDisplayedCards(listOf(card))) }
        // Nothing can be answered any more: the head is the title alone and has no link to the inbox.
        rule.onNodeWithText("Release plan").assertIsDisplayed()
        rule.onAllNodesWithTag("card-open-inbox").assertCountEquals(0)
        val state = rule.onNodeWithTag("card-state").assertTextEquals("The answer was delivered.").getBoundsInRoot()
        val answer = rule.onNodeWithText("My answer: Now").assertIsDisplayed().getBoundsInRoot()
        assertEquals("the state and the answer share one line", state.top, answer.top)
        assertTrue("the answer $answer follows the state $state", answer.left >= state.right)
    }
}
