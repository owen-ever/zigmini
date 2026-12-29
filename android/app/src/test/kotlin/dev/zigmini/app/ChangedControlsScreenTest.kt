package dev.zigmini.app

import android.content.ClipboardManager
import android.content.Context
import androidx.activity.ComponentActivity
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertIsNotEnabled
import androidx.compose.ui.test.assertTextEquals
import androidx.compose.ui.test.hasSetTextAction
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.test.performTextInput
import dev.zigmini.app.ui.AppActions
import dev.zigmini.app.ui.HostDocumentChips
import dev.zigmini.app.ui.HostFileSheet
import dev.zigmini.app.ui.LocalUiLanguage
import dev.zigmini.app.ui.SecuritySettingsSection
import dev.zigmini.app.ui.SecuritySettingsState
import dev.zigmini.app.ui.ZigApp
import dev.zigmini.app.ui.ZigTheme
import dev.zigmini.core.ActionAnswer
import dev.zigmini.core.ActionRequest
import dev.zigmini.core.ChatItem
import dev.zigmini.core.ChatState
import dev.zigmini.core.DecisionCounters
import dev.zigmini.core.DecisionsPage
import dev.zigmini.core.DocumentPreparation
import dev.zigmini.core.GatewaySocket
import dev.zigmini.core.HostDocument
import dev.zigmini.core.HostDraft
import dev.zigmini.core.HostEntry
import dev.zigmini.core.HostListing
import dev.zigmini.core.HostOperation
import dev.zigmini.core.HostSubmission
import dev.zigmini.core.I18n
import dev.zigmini.core.InboxState
import dev.zigmini.core.UiLanguage
import dev.zigmini.core.strings.ScreensStrings
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/** The controls whose look work 52664c6d changed and that no other test presses: each still does what it did. */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], qualifiers = "w390dp-h844dp-xxhdpi")
class ChangedControlsScreenTest {
    @get:Rule val rule = createAndroidComposeRule<ComponentActivity>()

    private val done = mutableListOf<String>()

    private fun show(content: @Composable () -> Unit) = rule.setContent {
        ZigTheme { CompositionLocalProvider(LocalUiLanguage provides UiLanguage.EN) { content() } }
    }

    private fun press(tag: String) = rule.onNodeWithTag(tag).performClick()

    private fun chat(draft: HostDraft? = null) = UiState(
        screen = Screen.Chat, connection = GatewaySocket.State.OPEN, uiLanguage = UiLanguage.EN, hostSupported = true,
        hostDrafts = if (draft == null) emptyMap() else mapOf("main" to draft),
    )

    @Test fun theFilePickerClosesReadsAgainAfterAnErrorAndReadsMore() {
        val file = HostEntry("entry", "file", "notes.txt", "Downloads", true, 42)
        var draft by mutableStateOf(HostDraft("main", open = true, query = "no", listing = HostListing(listOf(file), nextCursor = "next")))
        val actions = AppActions(browseHostFiles = { query, more -> done += "browse $query $more" })
        show { HostFileSheet(chat(draft), actions, null, { done += "pick ${it.name}" }, { done += "close" }) }
        press("host-entry-entry")
        press("host-more")
        press("host-close")
        draft = draft.copy(error = "The folder could not be read.", listing = HostListing(emptyList()))
        rule.onNodeWithTag("host-error").assertTextEquals("The folder could not be read.")
        rule.onNodeWithText("Retry").performClick()
        draft = draft.copy(error = null)
        rule.onNodeWithTag("host-empty").assertIsDisplayed()
        draft = draft.copy(busy = true)
        rule.onNodeWithTag("host-loading").assertIsDisplayed()
        assertEquals(listOf("pick notes.txt", "browse no true", "close", "browse no false"), done)
    }

    @Test fun aDocumentWhoseOutcomeIsUnknownIsTriedAgainInEachOfItsThreeWays() {
        val document = HostDocument("doc", "notes.txt", "txt", 42, null, "ready", 1, DocumentPreparation(1, "ready"), null)
        var draft by mutableStateOf(HostDraft("main", operations = listOf(HostOperation("entry", operationId = "op"))))
        val actions = AppActions(
            retryHostSelection = { done += "selection $it" }, retryHostSubmission = { done += "submission" }, refreshHostDocuments = { done += "status" },
        )
        show { HostDocumentChips(chat(draft), actions) }
        rule.onNodeWithTag("host-selection-pending").assertIsDisplayed()
        press("host-retry-selection-op")
        draft = HostDraft("main", documents = listOf(document), submission = HostSubmission("sub", "{}"))
        press("host-retry-submission")
        draft = HostDraft("main", documents = listOf(document), error = "The state is not known.")
        rule.onNodeWithTag("host-draft-error").assertTextEquals("The state is not known.")
        press("host-refresh-status")
        assertEquals(listOf("selection entry", "submission", "status"), done)
    }

    @Test fun theSecurityChecksSayThatTheySaveAndAreReadAgainAfterAnError() {
        var settings by mutableStateOf(SecuritySettingsState(engineCheck = true, outputCheck = true, saving = setOf("engine")))
        show { SecuritySettingsSection(chat().copy(securitySettings = settings), AppActions(reloadSecuritySettings = { done += "reload" })) }
        rule.onNodeWithText("Saving…").assertIsDisplayed()
        settings = settings.copy(saving = emptySet(), error = "The setting was not saved.")
        rule.onNodeWithTag("security-settings-error").assertTextEquals("The setting was not saved.")
        press("security-settings-retry")
        assertEquals(listOf("reload"), done)
    }

    @Test fun aGatewayThatRefusesThisPhoneIsTriedAgainOrEnrolledAnew() {
        val state = chat().copy(screen = Screen.Unreachable, connection = GatewaySocket.State.CLOSED, gatewayFailure = GatewayFailure.Reason.Rejected)
        rule.setContent { ZigTheme { ZigApp(state, AppActions(refresh = { done += "again" }, openMore = { done += "more $it" })) } }
        rule.onNodeWithText("Cannot connect to this gateway").assertIsDisplayed()
        rule.onNodeWithText("The gateway didn’t accept this device’s credentials.").assertIsDisplayed()
        press("gateway-unreachable-retry")
        press("gateway-unreachable-enroll")
        assertEquals(listOf("again", "more Gateway"), done)
    }

    @Test fun aChatAtItsTopAsksForTheOlderMessages() {
        val rows = List(3) { ChatItem.Bot("b$it", "2026-12-29T08:0$it:00.000Z", "answer $it", streaming = false) }
        var state by mutableStateOf(chat().copy(chat = ChatState(items = rows)))
        rule.setContent { ZigTheme { ZigApp(state, AppActions(loadOlder = { done += "older" })) } }
        rule.waitForIdle()
        assertEquals("a chat without older messages asks for none", emptyList<String>(), done)
        state = state.copy(hasOlder = true)
        rule.waitForIdle()
        assertEquals(listOf("older"), done.distinct())
    }

    @Test fun aCardWithoutAQuestionInTheInboxIsAnsweredByItsOwnButtonsOnce() {
        val answers = mutableListOf<ActionAnswer>()
        var card by mutableStateOf(ActionRequest("old", method = "select", title = "Color", options = listOf("Red", "Blue")))
        var inbox by mutableStateOf(InboxState())
        rule.setContent { QuestionCardSurface(card, AppActions(answer = { answers += it }), inbox) }
        fun press(text: String) = rule.onNodeWithText(text).performScrollTo().performClick()
        press("Blue")
        press("Cancel")
        card = ActionRequest("sure", method = "confirm", title = "Go on?")
        press("Yes")
        press("No")
        card = ActionRequest("name", method = "input", title = "Name")
        rule.onNode(hasSetTextAction()).performScrollTo().performTextInput("Mina")
        press("Submit")
        val each = listOf(
            ActionAnswer.Value("old", "Blue"), ActionAnswer.Cancel("old"), ActionAnswer.Confirm("sure", true), ActionAnswer.Confirm("sure", false),
            ActionAnswer.Value("name", "Mina"),
        )
        assertEquals(each, answers)
        // While an answer is on its way the buttons stay and do nothing.
        inbox = InboxState(inflightActions = mapOf("name" to "key"))
        rule.onNodeWithTag("card-gate").performScrollTo().assertTextEquals("Sending…")
        rule.onNodeWithText("Submit").assertIsNotEnabled()
    }

    @Test fun theMemoIsCopiedWholeAndSaysSoForAMoment() {
        rule.setContent { ZigTheme { ZigApp(chat().copy(memoOpen = true, memoText = "milk\nbread"), AppActions()) } }
        rule.onNodeWithText("Saved automatically").assertIsDisplayed()
        rule.mainClock.autoAdvance = false
        press("memo-copy")
        rule.mainClock.advanceTimeBy(200)
        rule.onNodeWithTag("memo-copy").assertTextEquals("Copied")
        val clip = (rule.activity.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager).primaryClip!!
        assertEquals("milk\nbread", clip.getItemAt(0).text.toString())
        rule.mainClock.advanceTimeBy(1600)
        rule.onNodeWithTag("memo-copy").assertTextEquals("Copy")
    }

    @Test fun aQuestionOfAKindThisAppDoesNotKnowSaysSoInTheInbox() {
        val inbox = questionInbox(questionDecision(splitRequest()).copy(method = "slider"))
        rule.setContent { ZigTheme { ZigApp(chat().copy(page = AppPage.Inbox, inbox = inbox), AppActions()) } }
        rule.onNodeWithText(I18n.t(ScreensStrings, "screens.unsupported", UiLanguage.EN)).performScrollTo().assertIsDisplayed()
    }

    @Test fun anEmptyInboxSaysThatNothingWaits() {
        val inbox = InboxState().snapshotRequested().withPage(DecisionsPage(emptyList(), DecisionCounters()), reset = true)
        rule.setContent { ZigTheme { ZigApp(chat().copy(page = AppPage.Inbox, inbox = inbox), AppActions()) } }
        rule.onNodeWithText("Nothing waits for an answer.").assertIsDisplayed()
        rule.onNodeWithText("Past answers are in the original chat history.").assertIsDisplayed()
    }
}
