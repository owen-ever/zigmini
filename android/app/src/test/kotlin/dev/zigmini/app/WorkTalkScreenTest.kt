package dev.zigmini.app

import androidx.activity.ComponentActivity
import androidx.compose.runtime.Composable
import androidx.compose.runtime.MutableState
import androidx.compose.runtime.mutableStateOf
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertIsNotDisplayed
import androidx.compose.ui.test.assertIsNotEnabled
import androidx.compose.ui.test.assertTextContains
import androidx.compose.ui.test.assertTextEquals
import androidx.compose.ui.test.getBoundsInRoot
import androidx.compose.ui.test.junit4.StateRestorationTester
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performTextInput
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.test.swipeDown
import dev.zigmini.app.ui.AppActions
import dev.zigmini.app.ui.Hand
import dev.zigmini.app.ui.TalkActions
import dev.zigmini.app.ui.WorkDetailView
import dev.zigmini.app.ui.ZigApp
import dev.zigmini.app.ui.ZigTheme
import dev.zigmini.core.ChatState
import dev.zigmini.core.GatewaySocket
import dev.zigmini.core.WorkChatState
import dev.zigmini.core.WorkDelivery
import dev.zigmini.core.WorkItemKind
import dev.zigmini.core.WorkItemState
import dev.zigmini.core.WorkSendFailure
import dev.zigmini.core.WorkSendResult
import dev.zigmini.core.WorkStatus
import dev.zigmini.core.WorkStatusItem
import dev.zigmini.core.WorkStopKind
import dev.zigmini.core.parseEnvelope
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import java.time.Instant

/** The conversation of a work over the work page, on a phone and on an unfolded one (improvement 883). */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], qualifiers = "w390dp-h844dp-xxhdpi")
class WorkTalkScreenTest {
    @get:Rule val rule = createAndroidComposeRule<ComponentActivity>()

    private val opened = mutableListOf<String>()
    private val written = mutableListOf<String>()
    private val sent = mutableListOf<Boolean>()
    private val stopped = mutableListOf<WorkStopKind>()
    private val cleared = mutableListOf<String>()
    private val again = mutableListOf<String>()
    private var closed = 0

    private val state: MutableState<UiState> = mutableStateOf(UiState())
    private val actions = AppActions(
        dismissWorkSlot = { cleared += it },
        talk = TalkActions(
            open = { opened += it }, close = { closed++ }, write = { written += it }, send = { sent += it; true }, stop = { stopped += it },
            showDetail = { shown -> state.value = state.value.copy(talk = state.value.talk.copy(detail = shown)) }, retry = { again += it },
        ),
    )

    private fun at(minutesAgo: Long) = Instant.now().minusSeconds(minutesAgo * 60).toString()

    private fun page(rows: String = "", state: String = "running", answering: Boolean = false): WorkChatState<Attachment> {
        val ended = state == "completed"
        return WorkChatState<Attachment>().opened(ID).accepted(parseEnvelope(
            """{"conv":"work:$ID","type":"work.chat.page","data":{"workId":"$ID","rows":[$rows],"before":null,"live":null,"work":{"id":"$ID","title":"여행 사진 정리","state":"$state",
            "ended":$ended,"answering":$answering,"canWrite":true,"refusal":null,"clearable":$ended,"updatedAt":"${at(1)}"}}}""",
        )!!)
    }

    private fun show(chat: WorkChatState<Attachment>, restorer: StateRestorationTester? = null, change: (UiState) -> UiState = { it }) {
        val card = WorkStatusItem(WorkItemKind.Work, ID, "main", "여행 사진 정리", chat.work?.state ?: WorkItemState.Running, at(1))
        state.value = change(UiState(
            screen = Screen.Chat, page = AppPage.Work, connection = GatewaySocket.State.OPEN, chat = ChatState(omo = "ready"),
            workStatus = WorkStatus(1, listOf(card)), workTalks = true, talk = WorkTalk(chat), workDetail = WorkDetailView(ID),
        ))
        val content = @Composable { ZigTheme { ZigApp(state.value, actions, keyboardOpen = false) } }
        if (restorer == null) rule.setContent(content) else restorer.setContent(content)
    }

    private fun longPage() = page((0..39).joinToString(",") { """{"id":"r$it","at":"${at(60L - it)}","type":"instruction","seq":$it,"text":"words $it"}""" })

    private fun assertLastWordsShown(shown: Boolean) {
        val last = rule.onNodeWithText("words 39")
        if (shown) last.assertIsDisplayed() else last.assertIsNotDisplayed()
    }

    private fun back() = rule.runOnUiThread { rule.activity.onBackPressedDispatcher.onBackPressed() }

    @Test
    fun aPressOnAFinishedCardOpensItsConversationAndEmptiesNothing() {
        val card = WorkStatusItem(WorkItemKind.Work, ID, "main", "여행 사진 정리", WorkItemState.Completed, at(1))
        show(WorkChatState()) { it.copy(workStatus = WorkStatus(1, listOf(card)), workDetail = null) }
        rule.onNodeWithTag("work-status-item").performClick()
        rule.runOnIdle {
            assertEquals(listOf(ID), opened)
            assertEquals(emptyList<String>(), cleared)
        }
    }

    @Test
    fun onAPhoneTheDetailCoversTheConversationAndBackLeadsFromTheOneToTheOther() {
        show(page())
        rule.onNodeWithTag("work-talk-title").assertTextEquals("여행 사진 정리")
        rule.onNodeWithTag("work-detail").assertDoesNotExist()
        rule.onNodeWithTag("work-talk-details").performClick()
        rule.onNodeWithTag("work-detail").assertIsDisplayed()
        rule.onNodeWithTag("work-detail-stop").performClick()
        rule.onNodeWithTag("work-detail-stop").assertIsNotEnabled()
        rule.onNodeWithTag("work-detail-stop-yes").performClick()
        rule.runOnIdle { assertEquals(listOf(WorkStopKind.Work), stopped) }
        back()
        rule.onNodeWithTag("work-detail").assertDoesNotExist()
        rule.runOnIdle { assertEquals("the conversation is still open", 0, closed) }
        back()
        rule.runOnIdle { assertEquals(1, closed) }
    }

    @Test
    @Config(qualifiers = "w805dp-h967dp-xhdpi")
    fun onAnUnfoldedPhoneTheDetailStandsBesideTheConversation() {
        show(page()) { it.copy(talk = it.talk.copy(detail = true)) }
        rule.onNodeWithTag("work-talk-details").assertDoesNotExist()
        rule.onNodeWithTag("work-detail-back").assertDoesNotExist()
        val rows = rule.onNodeWithTag("work-talk-rows").getBoundsInRoot()
        val detail = rule.onNodeWithTag("work-detail").getBoundsInRoot()
        assertTrue("$rows $detail", rows.right <= detail.left)
        // What was open over the conversation is beside it now, so the phone that closes again shows the conversation.
        rule.runOnIdle { assertEquals(false, state.value.talk.detail) }
    }

    @Test
    fun anEndedWorkSaysWhatATextDoesAndCanBeReopenedAndItsSlotEmptied() {
        show(page(state = "completed"))
        rule.onNodeWithTag("work-talk-said").assertExists()
        rule.onNodeWithTag("work-talk-clear").performClick()
        rule.onNodeWithTag("work-talk-input").performTextInput("one more thing")
        rule.onNodeWithTag("work-talk-reopen").performClick()
        rule.onNodeWithTag("work-talk-input").performTextInput("a question")
        rule.onNodeWithTag("work-talk-send").performClick()
        rule.runOnIdle {
            assertEquals(listOf(ID), cleared)
            assertEquals(listOf(true, false), sent)
            assertEquals("the field was empty again after the first text", "a question", written.last())
        }
    }

    @Test
    fun theRowsSpeakAsTheWorkAndAStepShowsAllOfWhatCameOut() {
        show(page(
            """{"id":"i","at":"${at(9)}","type":"instruction","seq":1,"text":"사진을 날짜별로 나누세요."},
            {"id":"t","at":"${at(8)}","type":"tool","itemId":"t","name":"bash","summary":"ls photos","status":"completed","output":"first\nsecond\nthird","lines":3},
            {"id":"a","at":"${at(7)}","type":"answer","itemId":"a","text":"폴더 셋을 만들었습니다.","ends":true}""", answering = true,
        ))
        rule.onNodeWithText("Instruction from main").assertExists()
        rule.onNodeWithText("Command · Done").assertExists()
        rule.onNodeWithText("first and 2 more lines").assertExists()
        rule.onNodeWithTag("work-talk-output").assertDoesNotExist()
        rule.onNodeWithTag("work-talk-step").performClick()
        rule.onNodeWithTag("work-talk-output").assertTextContains("third", substring = true)
        assertEquals("the step and the answer are one reply under one name", 1, rule.onAllNodesWithText("zigmini (6e0f1a2b)").fetchSemanticsNodes().size)
        rule.onNodeWithTag("work-talk-stop-answer").performClick()
        rule.runOnIdle { assertEquals(listOf(WorkStopKind.Answer), stopped) }
    }

    @Test
    fun aTextThatFailedSaysWhyAndOneTheSecurityCheckHoldsIsNotSentAgainFromHere() {
        val photo = Attachment("p", ImageBitmap(4, 4), ByteArray(0), "image/jpeg", "p.jpg")
        val chat = page().let { it.drafted(it.draft.copy(text = "one", photos = listOf(photo))).sent("m1", at(2), reopen = false) }
            .let { it.drafted(it.draft.copy(text = "two")).sent("m2", at(1), reopen = false) }
            .answered("m1", WorkSendResult.Failed(WorkSendFailure.Network)).answered("m2", WorkSendResult.Failed(WorkSendFailure.Held))
        show(chat)
        // No scroll button stands in this list, so the words end at the edge of the page and leave no room for one (improvement 919).
        assertEquals(390f - 18f - 16f, rule.onNodeWithText("one").getBoundsInRoot().right.value, 1f)
        assertEquals(2, rule.onAllNodesWithTag("work-talk-failed").fetchSemanticsNodes().size)
        rule.onNodeWithTag("work-talk-retry").performClick()
        rule.runOnIdle { assertEquals(listOf("m1"), again) }
        rule.runOnIdle { state.value = state.value.copy(talk = WorkTalk(chat.retried("m1").answered("m1", WorkSendResult.Taken(WorkDelivery.Waiting)))) }
        rule.onNodeWithTag("work-talk-retry").assertDoesNotExist()
        assertEquals(1, rule.onAllNodesWithTag("work-talk-discard").fetchSemanticsNodes().size)
    }

    @Test
    fun theLeftHandHasSendAtItsSide() {
        show(page()) { it.copy(hand = Hand.Left) }
        val send = rule.onNodeWithTag("work-talk-send").getBoundsInRoot()
        val picture = rule.onNodeWithTag("work-talk-picture").getBoundsInRoot()
        assertTrue("$send $picture", send.right <= picture.left)
    }

    @Test
    fun aConversationThatWasReadUpwardsStartsAtItsEndTheNextTimeAndFollowsIt() {
        show(longPage())
        assertLastWordsShown(true)
        rule.onNodeWithTag("work-talk-rows").performTouchInput { swipeDown() }
        assertLastWordsShown(false)
        rule.runOnIdle { state.value = state.value.copy(talk = state.value.talk.closed(), workDetail = null) }
        rule.onNodeWithTag("work-talk").assertDoesNotExist()
        rule.runOnIdle { state.value = state.value.copy(talk = WorkTalk(longPage(), opening = 1), workDetail = WorkDetailView(ID)) }
        assertLastWordsShown(true)
        val row = """{"row":{"id":"new","at":"${at(0)}","type":"instruction","seq":40,"text":"one more"}}"""
        val more = parseEnvelope("""{"conv":"work:$ID","type":"work.chat.row","data":$row}""")!!
        rule.runOnIdle { state.value = state.value.copy(talk = state.value.talk.copy(chat = state.value.talk.chat.accepted(more))) }
        rule.onNodeWithText("one more").assertIsDisplayed()
    }

    @Test
    fun aPhoneThatFoldsKeepsThePlaceInTheConversation() {
        val restorer = StateRestorationTester(rule)
        show(longPage(), restorer)
        rule.onNodeWithTag("work-talk-rows").performTouchInput { swipeDown() }
        assertLastWordsShown(false)
        restorer.emulateSavedInstanceStateRestore()
        rule.onNodeWithTag("work-talk-rows").assertIsDisplayed()
        assertLastWordsShown(false)
    }

    private companion object {
        const val ID = "6e0f1a2b-0000-4000-8000-000000000001"
    }
}
