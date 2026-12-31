package dev.zigmini.app

import android.content.ClipboardManager
import android.content.Intent
import android.text.Spanned
import android.text.style.URLSpan
import androidx.activity.ComponentActivity
import androidx.compose.foundation.text.selection.LocalTextClassifierCoroutineContext
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.platform.ViewRootForTest
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.test.SemanticsNodeInteraction
import androidx.compose.ui.test.TouchInjectionScope
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertIsEnabled
import androidx.compose.ui.test.assertIsNotEnabled
import androidx.compose.ui.test.click
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.longClick
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.test.swipeDown
import androidx.compose.ui.text.TextLayoutResult
import androidx.compose.ui.unit.dp
import dev.zigmini.app.ui.AppActions
import dev.zigmini.app.ui.ZigApp
import dev.zigmini.app.ui.ZigTheme
import dev.zigmini.core.ActionRequest
import dev.zigmini.core.ChatItem
import dev.zigmini.core.ChatState
import dev.zigmini.core.GatewaySocket
import dev.zigmini.core.ManualLang
import dev.zigmini.core.ManualView
import dev.zigmini.core.Outbox
import dev.zigmini.core.OutboxEntry
import dev.zigmini.core.Question
import dev.zigmini.core.QuestionOption
import kotlinx.coroutines.Dispatchers
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

private const val GITHUB = "https://github.com/Dicklesworthstone"
private const val FLYWHEEL = "https://agent-flywheel.com/"
private const val ASKED = "$GITHUB 여기 주인장 조사좀 해봐"
private const val SECTION = "먼저 [모델 계정](#모델-계정)에 로그인합니다."
private const val SECTION_SHOWN = "먼저 모델 계정에 로그인합니다."

/** Web addresses in the chat open in the browser like on the web page, and selecting, copying and swiping go on as before. */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], qualifiers = "w390dp-h844dp-xxhdpi", shadows = [ChatCopyTest.NoMagnifierPopup::class])
class ChatLinkTest {
    @get:Rule val rule = createAndroidComposeRule<ComponentActivity>()
    private val references = mutableListOf<Long>()

    private fun show(vararg items: ChatItem, outbox: Outbox = Outbox()) {
        val state = UiState(screen = Screen.Chat, connection = GatewaySocket.State.OPEN, chat = ChatState(items = items.toList(), omo = "ready"), outbox = outbox)
        rule.setContent {
            CompositionLocalProvider(LocalTextClassifierCoroutineContext provides Dispatchers.Unconfined) {
                ZigTheme { ZigApp(state, AppActions(addReference = { references += it })) }
            }
        }
        rule.waitForIdle()
    }

    private fun user(text: String) = ChatItem.User("u1", "", text, false, sourceSeq = 1)

    private fun bot(text: String, precomment: Boolean = false) = ChatItem.Bot("b2", "", text, false, sourceSeq = 2, precomment = precomment)

    /** The middle of [part] in the text of this node. */
    private fun SemanticsNodeInteraction.middleOf(part: String): Offset {
        val layouts = mutableListOf<TextLayoutResult>()
        fetchSemanticsNode().config[SemanticsActions.GetTextLayoutResult].action!!(layouts)
        val layout = layouts.single()
        return layout.getBoundingBox(layout.layoutInput.text.text.indexOf(part) + part.length / 2).center
    }

    private fun tap(shown: String, part: String) {
        val node = rule.onNodeWithText(shown, useUnmergedTree = true)
        val at = node.middleOf(part)
        node.performTouchInput { click(at) }
        rule.waitForIdle()
    }

    /** The address the browser was asked to open since the last call, or null. */
    private fun opened(): String? = shadowOf(rule.activity).nextStartedActivity?.let {
        assertEquals(Intent.ACTION_VIEW, it.action)
        it.dataString
    }

    private fun clipboardText(): String? =
        rule.activity.getSystemService(ClipboardManager::class.java).primaryClip?.getItemAt(0)?.text?.toString()

    @Test
    fun tappingAnAddressInMyMessageOpensItAndTheWordsBesideItDoNothing() {
        show(user(ASKED))
        tap(ASKED, "주인장")
        assertNull(opened())
        tap(ASKED, GITHUB)
        assertEquals(GITHUB, opened())
        assertNull("one tap opens it once", opened())
        assertNull("a tap copies nothing", clipboardText())
        assertTrue("a tap adds no reference", references.isEmpty())
    }

    @Test
    fun addressesOpenFromAnswersTheirTablesNotesAndTextsStillOnTheirWay() {
        show(
            bot("이 글은 [소개]($GITHUB)입니다.\n\n| 이름 | 주소 |\n| - | - |\n| 사이트 | $FLYWHEEL |"),
            bot("먼저 ${FLYWHEEL}를 봅니다", precomment = true).copy(key = "p3"),
            outbox = Outbox(listOf(OutboxEntry("o1", "main", "가는 글 $FLYWHEEL", emptyList(), emptyList(), null, 1_766_451_600_000))),
        )
        tap("이 글은 소개입니다.", "소개")
        assertEquals(GITHUB, opened())
        for (shown in listOf(FLYWHEEL, "먼저 ${FLYWHEEL}를 봅니다", "가는 글 $FLYWHEEL")) {
            tap(shown, FLYWHEEL)
            assertEquals(shown, FLYWHEEL, opened())
        }
    }

    @Test
    fun aLongPressOnAnAddressStillCopiesAndOpensNothing() {
        show(user(ASKED))
        val node = rule.onNodeWithText(ASKED)
        val at = node.middleOf(GITHUB)
        node.performTouchInput { longClick(at) }
        rule.waitForIdle()
        val copied = clipboardText()
        assertTrue("copied <$copied> is a part of the address", !copied.isNullOrEmpty() && copied in GITHUB)
        assertNull(opened())
    }

    @Test
    fun draggingFromAnAddressStillSelectsTheTextBehindIt() {
        show(bot(ASKED))
        val node = rule.onNodeWithText(ASKED)
        val from = node.middleOf(GITHUB)
        val to = node.middleOf("해봐")
        node.performTouchInput {
            down(from)
            advanceEventTime(viewConfiguration.longPressTimeoutMillis + 100)
            for (step in 1..10) moveTo(from + (to - from) * (step / 10f))
            up()
        }
        rule.waitForIdle()
        assertTrue("copied <${clipboardText()}>", clipboardText().orEmpty().contains(" 여기 주인장 조사좀 "))
        assertNull(opened())
    }

    @Test
    fun aLeftSwipeThatStartsOnAnAddressStillAddsTheReference() {
        show(user(ASKED))
        val node = rule.onNodeWithText(ASKED)
        val from = node.middleOf(GITHUB)
        node.performTouchInput {
            down(from)
            for (step in 1..10) moveTo(from - Offset(60.dp.toPx() * step / 10f, 0f))
            up()
        }
        rule.waitForIdle()
        assertEquals(listOf(1L), references)
        assertNull(opened())
    }

    @Test
    fun aSectionLinkShowsItsWordsInAnswersAndTablesAndATapOnItDoesNothing() {
        show(bot("$SECTION\n\n| 할 일 | 절 |\n| - | - |\n| 확인 | [사용 한도](#사용-한도) |\n| 읽기 | [매뉴얼](manual.md) |"))
        for ((shown, part) in listOf(SECTION_SHOWN to "계정", "사용 한도" to "한도")) {
            tap(shown, part)
            assertNull(shown, opened())
        }
        rule.onNodeWithText("[매뉴얼](manual.md)", useUnmergedTree = true).assertIsDisplayed()
        captureQuestion(rule, "links-section")
    }

    @Test
    fun aSectionLinkIsCopiedAndSwipedLikeTheTextAroundIt() {
        show(user(SECTION), bot("| 할 일 | 절 |\n| - | - |\n| 확인 | [사용 한도](#사용-한도) |"))
        // My own message keeps the mark of a section, because the user typed it and the app has no jump to one.
        for ((shown, part) in listOf(SECTION to "계정", "사용 한도" to "한도")) {
            val node = rule.onNodeWithText(shown, useUnmergedTree = true)
            val at = node.middleOf(part)
            node.performTouchInput { longClick(at) }
            rule.waitForIdle()
            val copied = clipboardText().orEmpty()
            assertTrue("copied <$copied> from <$shown>", part in copied && copied in shown)
        }
        assertTrue("a long press adds no reference", references.isEmpty())
        val node = rule.onNodeWithText(SECTION)
        val from = node.middleOf("계정")
        node.performTouchInput {
            down(from)
            for (step in 1..10) moveTo(from - Offset(60.dp.toPx() * step / 10f, 0f))
            up()
        }
        rule.waitForIdle()
        assertEquals(listOf(1L), references)
    }

    @Test
    fun theManualShowsTheWordsOfASectionLink() {
        val state = UiState(
            screen = Screen.Chat, connection = GatewaySocket.State.OPEN, chat = ChatState(omo = "ready"), page = AppPage.More, morePage = MorePage.Manual,
            manual = ManualView(ManualLang.Ko, text = SECTION),
        )
        rule.setContent { ZigTheme { ZigApp(state, AppActions()) } }
        rule.onNodeWithText(SECTION_SHOWN, useUnmergedTree = true).assertIsDisplayed()
    }

    /** A place on the lines of a long message of mine: its bubble stands at the right, 38dp from the edge with 20dp inside. */
    private fun TouchInjectionScope.onTheLink() = Offset(width - 84.dp.toPx(), centerY)

    @Test
    fun aTapThatStopsTheMovingListOpensNothing() {
        show(user(List(200) { FLYWHEEL }.joinToString("\n")))
        val list = rule.onNodeWithTag("messages")
        rule.mainClock.autoAdvance = false
        list.performTouchInput { swipeDown(startY = centerY - 200f, endY = centerY + 200f, durationMillis = 60) }
        rule.mainClock.advanceTimeBy(48)
        list.performTouchInput { click(onTheLink()) }
        rule.mainClock.autoAdvance = true
        rule.waitForIdle()
        assertNull(opened())
        list.performTouchInput { click(onTheLink()) }
        rule.waitForIdle()
        assertEquals("the same tap on the resting list opens the address", FLYWHEEL, opened())
    }

    @Test
    fun screenReadersGetTheLinkWithItsMessage() {
        show(user(ASKED))
        val node = rule.onNodeWithText(ASKED).fetchSemanticsNode()
        val info = (node.root as ViewRootForTest).view.accessibilityNodeProvider.createAccessibilityNodeInfo(node.id)!!
        val spoken = info.text as Spanned
        assertEquals("the message is still read as one text", ASKED, spoken.toString())
        assertEquals(listOf(GITHUB), spoken.getSpans(0, spoken.length, URLSpan::class.java).map { it.url })
    }

    @Test
    fun anAddressInAQuestionCardOpensWithoutChoosingItsOption() {
        val req = ActionRequest(
            actionId = "links", method = "question", title = "자료", detail = "설명 $GITHUB",
            questions = listOf(Question(id = "q", question = "어느 쪽입니까? $FLYWHEEL", options = listOf(QuestionOption("첫째", "근거 $GITHUB"), QuestionOption("둘째", "근거 없음")))),
        )
        rule.setContent { QuestionCardSurface(req, inbox = questionInbox(questionDecision(req))) }
        tap("설명 $GITHUB", GITHUB)
        assertEquals(GITHUB, opened())
        tap("어느 쪽입니까? $FLYWHEEL", FLYWHEEL)
        assertEquals(FLYWHEEL, opened())
        tap("근거 $GITHUB", GITHUB)
        assertEquals(GITHUB, opened())
        rule.onNodeWithTag("decision-submit").performScrollTo().assertIsNotEnabled()
        captureQuestion(rule, "links-card")
        tap("근거 $GITHUB", "근거")
        assertNull(opened())
        rule.onNodeWithTag("decision-submit").assertIsEnabled()
        captureQuestion(rule, "links-card-chosen")
    }

    private fun captureChat(name: String) {
        show(
            user(ASKED),
            bot("찾은 곳은 [Dicklesworthstone]($GITHUB)와 ${FLYWHEEL}입니다.\n- **소개:** $GITHUB\n> 인용 $FLYWHEEL\n\n| 이름 | 주소 |\n| - | - |\n| 사이트 | $FLYWHEEL |"),
            bot("먼저 ${FLYWHEEL}를 봅니다", precomment = true).copy(key = "p3"),
            user("코드 `$GITHUB` 는 그대로, ($FLYWHEEL)은 링크").copy(key = "u4", sourceSeq = 4),
        )
        captureQuestion(rule, name)
    }

    @Test
    @Config(qualifiers = "w390dp-h844dp-notnight-xxhdpi")
    fun linksReadableWhileThePhoneIsInLightMode() = captureChat("links-chat-light")

    @Test
    @Config(qualifiers = "w390dp-h844dp-night-xxhdpi")
    fun linksReadableWhileThePhoneIsInDarkMode() = captureChat("links-chat-dark")
}
