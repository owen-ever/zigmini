package dev.zigmini.app

import androidx.activity.ComponentActivity
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.semantics.getOrNull
import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertIsEnabled
import androidx.compose.ui.test.assertIsNotEnabled
import androidx.compose.ui.test.getUnclippedBoundsInRoot
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.height
import androidx.compose.ui.unit.width
import dev.zigmini.app.ui.AppActions
import dev.zigmini.app.ui.ZigApp
import dev.zigmini.app.ui.ZigTheme
import dev.zigmini.core.Bookmark
import dev.zigmini.core.ChatItem
import dev.zigmini.core.ChatState
import dev.zigmini.core.DecisionsPage
import dev.zigmini.core.GatewaySocket
import dev.zigmini.core.UiLanguage
import dev.zigmini.core.parseEnvelope
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/** The one bookmark of the main chat (work f264ccd4): the swipe to the right, the mark in the row, and the button that leads back to it. */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], qualifiers = "w390dp-h844dp-xxhdpi")
class BookmarkScreenTest {
    @get:Rule val rule = createAndroidComposeRule<ComponentActivity>()

    private val at = "2026-12-31T08:00:00.000Z"
    private val talk = listOf(
        ChatItem.User("u1", at, "my question", voice = false, sourceSeq = 1),
        ChatItem.Bot("p1", at, "a note before the work", streaming = false, precomment = true),
        ChatItem.Bot("b2", at, "first answer", streaming = false, sourceSeq = 2),
        ChatItem.Bot("b3", at, "second answer", streaming = false, sourceSeq = 3),
    )
    private var state by mutableStateOf(chat(talk))
    private val asked = mutableListOf<Long?>()
    private val referred = mutableListOf<Long>()

    private fun chat(items: List<ChatItem>, bookmark: Bookmark? = Bookmark(null), conv: String = "main") = UiState(
        screen = Screen.Chat, connection = GatewaySocket.State.OPEN, uiLanguage = UiLanguage.EN,
        chat = ChatState(conv = conv, items = items, omo = "ready"), bookmark = bookmark,
    )

    /** The gateway of this test takes every bookmark at once. */
    private fun open() {
        val actions = AppActions(
            addReference = { referred += it },
            setBookmark = { asked += it; state = state.copy(bookmark = Bookmark(it)) },
            openBookmark = { state = state.copy(focusBookmark = state.bookmark?.seq) },
            focusHandled = { state = state.copy(focusAction = null, focusBookmark = null) },
        )
        rule.setContent { ZigTheme { ZigApp(state, actions, keyboardOpen = false) } }
        rule.waitForIdle()
    }

    /** Pulls message [key] sideways by [dp], to the right with a plus, and lifts the finger unless it [holds]. */
    private fun swipe(key: String, dp: Float, holds: Boolean = false) {
        rule.onNodeWithTag("reference-message-$key").performTouchInput {
            val start = Offset(width * (if (dp > 0) 0.3f else 0.7f), height * 0.5f)
            down(start)
            for (step in 1..10) moveTo(start + Offset(dp.dp.toPx() * step / 10, 0f))
            if (!holds) up()
        }
        rule.waitForIdle()
    }

    private fun place(tag: String) = rule.onNodeWithTag(tag).getUnclippedBoundsInRoot()

    private fun assertTakesAFinger(tag: String) = place(tag).let {
        assertEquals("$tag is 44dp wide", 44f, it.width.value, 0.01f)
        assertEquals("$tag is 44dp high", 44f, it.height.value, 0.01f)
    }

    private fun words(text: String) = rule.onNodeWithText(text, substring = true).getUnclippedBoundsInRoot()

    private fun talkBack(seq: Long) = rule.onNodeWithTag("reference-action-$seq").fetchSemanticsNode().config.getOrNull(SemanticsActions.CustomActions).orEmpty()

    @Test fun aSwipeToTheRightMarksAndTheSameAgainRemovesTheMark() {
        open()
        swipe("u1", 60f)
        assertEquals(listOf<Long?>(1), asked)
        rule.onNodeWithTag("bookmark-1").assertIsDisplayed()
        swipe("u1", 60f)
        assertEquals(listOf<Long?>(1, null), asked)
        rule.onNodeWithTag("bookmark-1").assertDoesNotExist()
        assertEquals("no reference came with it", emptyList<Long>(), referred)
    }

    @Test fun aNewMarkTakesThePlaceOfTheOldOne() {
        open()
        swipe("u1", 60f)
        swipe("b2", 60f)
        assertEquals(listOf<Long?>(1, 2), asked)
        rule.onNodeWithTag("bookmark-1").assertDoesNotExist()
        rule.onNodeWithTag("bookmark-2").assertIsDisplayed()
    }

    @Test fun aPressOnTheMarkRemovesIt() {
        state = chat(talk, Bookmark(1))
        open()
        for (seq in listOf(1L, 2L)) {
            state = state.copy(bookmark = Bookmark(seq))
            rule.waitForIdle()
            assertTakesAFinger("bookmark-$seq")
            rule.onNodeWithTag("bookmark-$seq").performClick()
            rule.waitForIdle()
            rule.onNodeWithTag("bookmark-$seq").assertDoesNotExist()
        }
        assertEquals(listOf<Long?>(null, null), asked)
    }

    @Test fun aSwipeToTheLeftStillAddsTheReferenceAndLeavesTheMark() {
        state = chat(talk, Bookmark(2))
        open()
        swipe("b2", -60f)
        assertEquals(listOf(2L), referred)
        assertEquals(emptyList<Long?>(), asked)
        rule.onNodeWithTag("bookmark-2").assertIsDisplayed()
    }

    @Test fun duringAnUploadOnlyTheBookmarkWorks() {
        state = chat(talk).copy(sendingImages = true)
        open()
        swipe("b2", -60f)
        swipe("b2", 60f)
        assertEquals(emptyList<Long>(), referred)
        assertEquals(listOf<Long?>(2), asked)
        assertEquals(listOf("Remove the bookmark"), talkBack(2).map { it.label })
    }

    @Test fun theRowFollowsTheFingerToTheRightUpTo64DpAndComesBack() {
        open()
        val rest = words("my question").left
        swipe("u1", 30f, holds = true)
        assertEquals(30f, (words("my question").left - rest).value, 1f)
        rule.onNodeWithTag("reference-message-u1").performTouchInput { up() }
        rule.waitForIdle()
        assertEquals("too short to mark", emptyList<Long?>(), asked)
        swipe("u1", 100f, holds = true)
        assertEquals(64f, (words("my question").left - rest).value, 1f)
        rule.onNodeWithTag("reference-message-u1").performTouchInput { cancel() }
        rule.waitForIdle()
        assertEquals("a gesture that is taken away marks nothing", emptyList<Long?>(), asked)
        assertEquals(rest.value, words("my question").left.value, 0.5f)
    }

    @Test fun aGatewayWithoutTheBookmarkOffersNothing() {
        state = chat(talk, bookmark = null)
        open()
        val rest = words("my question").left
        swipe("u1", 60f, holds = true)
        assertEquals("the row rests", rest.value, words("my question").left.value, 0.5f)
        rule.onNodeWithTag("reference-message-u1").performTouchInput { up() }
        rule.waitForIdle()
        assertEquals(emptyList<Long?>(), asked)
        assertEquals(listOf("Reference"), talkBack(1).map { it.label })
        rule.onNodeWithTag("nav-bookmark").assertDoesNotExist()
        rule.onNodeWithTag("attach-open").performClick()
        rule.onNodeWithTag("attach-ref").assertIsDisplayed()
        rule.onNodeWithTag("attach-bookmark").assertDoesNotExist()
    }

    @Test fun anotherConversationHasNoBookmark() {
        state = chat(talk, Bookmark(1), conv = "other")
        open()
        rule.onNodeWithTag("bookmark-1").assertDoesNotExist()
        rule.onNodeWithTag("nav-bookmark").assertDoesNotExist()
        assertEquals(listOf("Reference"), talkBack(1).map { it.label })
    }

    @Test fun talkBackMarksAndRemovesInTheLanguageOfTheScreen() {
        state = chat(talk).copy(uiLanguage = UiLanguage.KO)
        open()
        assertEquals(listOf("참조", "북마크"), talkBack(3).map { it.label })
        val mark = talkBack(3).last()
        rule.runOnIdle { mark.action() }
        rule.waitForIdle()
        assertEquals(listOf("참조", "북마크 지우기"), talkBack(3).map { it.label })
        rule.onNodeWithContentDescription("북마크한 메시지로").assertIsDisplayed()
        val remove = talkBack(3).last()
        rule.runOnIdle { remove.action() }
        assertEquals(listOf<Long?>(3, null), asked)
    }

    /** The one who marks a message reads it: a mark on mine, on a reply with a head and on one without moves no word of the chat. */
    @Test fun aMarkMovesNothing() {
        state = chat(talk.filter { it.key != "p1" })
        open()
        val texts = listOf("my question", "first answer", "second answer")
        val before = texts.map(::words)
        for (seq in 1L..3L) {
            state = state.copy(bookmark = Bookmark(seq))
            rule.waitForIdle()
            rule.onNodeWithTag("bookmark-$seq").assertIsDisplayed()
            assertEquals("marked $seq", before, texts.map(::words))
        }
    }

    @Test fun aReplyWithoutAHeadHasTheMarkInTheGapAboveIt() {
        state = chat(talk, Bookmark(3))
        open()
        rule.onAllNodesWithTag("bot-avatar", useUnmergedTree = true).assertCountEquals(1)
        val mark = place("bookmark-3")
        val middle = (mark.top + mark.bottom) / 2
        assertTrue("the mark at $middle is under the answer before, which ends at ${words("first answer").bottom}", middle - 7.dp >= words("first answer").bottom)
        assertTrue("and over its own, which begins at ${words("second answer").top}", middle + 7.dp <= words("second answer").top)
    }

    @Test fun theButtonComesOnlyWithABookmarkAndMovesNothing() {
        open()
        rule.onNodeWithTag("nav-bookmark").assertDoesNotExist()
        val up = place("nav-up")
        val down = place("nav-down")
        state = state.copy(bookmark = Bookmark(1))
        rule.waitForIdle()
        val button = place("nav-bookmark")
        assertTakesAFinger("nav-bookmark")
        assertEquals("6dp above the button up", 6f, (up.top - button.bottom).value, 0.5f)
        assertEquals("in the same column", up.left, button.left)
        assertEquals(up to down, place("nav-up") to place("nav-down"))
        state = state.copy(bookmark = Bookmark(null))
        rule.waitForIdle()
        rule.onNodeWithTag("nav-bookmark").assertDoesNotExist()
        assertEquals(up to down, place("nav-up") to place("nav-down"))
    }

    @Test fun theClipSaysHowToBookmark() {
        open()
        rule.onNodeWithTag("attach-open").performClick()
        rule.onNodeWithText("Bookmark a message").assertIsDisplayed()
        rule.onNodeWithText("Swipe a message to the right.").assertIsDisplayed()
        rule.onNodeWithTag("attach-bookmark").performClick()
        rule.waitForIdle()
        rule.onNodeWithTag("attach-menu").assertDoesNotExist()
        assertEquals("the row only says how", emptyList<Long?>(), asked)
    }

    private fun lines(n: Int) = List(12) { "line $it of message $n" }.joinToString("\n")

    private fun message(n: Int) = ChatItem.User("u$n", at, lines(n), voice = false, sourceSeq = n.toLong())

    /** The marked message is the last one: the list stands at its end after the way there, and still it does not follow. */
    @Test fun atTheEndTheChatStaysAtTheBookmarkWhenAMessageComes() {
        state = chat((1..8).map(::message), Bookmark(8))
        open()
        rule.onNodeWithTag("nav-bookmark").performClick()
        rule.waitForIdle()
        rule.onNodeWithTag("nav-down").assertIsNotEnabled()
        val there = place("reference-message-u8").top
        state = state.copy(chat = state.chat.copy(items = (1..9).map(::message)))
        rule.waitForIdle()
        assertEquals(there, place("reference-message-u8").top)
        rule.onNodeWithTag("nav-down").assertIsEnabled()
    }

    @Test fun aMarkOnTheLastMessageLeavesTheChatAtItsEnd() {
        state = chat((1..8).map(::message))
        open()
        rule.onNodeWithTag("nav-down").assertIsNotEnabled()
        val there = words("line 0 of message 8")
        state = state.copy(bookmark = Bookmark(8))
        rule.waitForIdle()
        rule.onNodeWithTag("nav-down").assertIsNotEnabled()
        assertEquals(there, words("line 0 of message 8"))
    }

    @Test fun aBookmarkFurtherBackIsLoadedAndShownAtTheTopAndStaysThere() {
        val frames = mutableListOf<String>()
        val model = AppModel(rule.activity.application, AppModelTestHooks(
            initialState = chat(emptyList(), bookmark = null), decisions = { _, _ -> DecisionsPage() }, answerDecision = { _, _ -> null }, sendFrame = { frames += it; true },
        ))
        rule.setContent {
            val ui by model.ui.collectAsState()
            ZigTheme { ZigApp(ui, AppActions(openBookmark = model::openBookmark, focusHandled = model::focusHandled, loadOlder = model::loadOlder), keyboardOpen = false) }
        }
        rule.runOnIdle {
            model.receive(parseEnvelope("""{"type":"state.snapshot","conv":"*","data":{"bookmark":40}}""")!!)
            model.receive(bookmarkHistory("latest", 101..130, hasMore = true))
        }
        rule.onNodeWithTag("nav-bookmark").performClick()
        rule.runOnIdle {
            assertEquals(frames.toString(), 1, frames.count { "\"before\":101" in it && "\"limit\":500" in it })
            model.receive(bookmarkHistory("before", 1..100, hasMore = false))
        }
        rule.waitForIdle()
        fun top() = words("message 40").top - place("messages").top
        assertTrue("the message stands at the top: ${top()}", top() in 16.dp..60.dp)
        val there = top()
        rule.runOnIdle { model.receive(parseEnvelope(bookmarkMessage(131))!!) }
        rule.waitForIdle()
        assertEquals("a new message takes nobody away", there, top())
    }
}
