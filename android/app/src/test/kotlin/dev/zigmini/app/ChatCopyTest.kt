package dev.zigmini.app

import android.content.ClipboardManager
import android.os.Build
import android.widget.Magnifier
import androidx.activity.ComponentActivity
import androidx.compose.foundation.text.selection.LocalTextClassifierCoroutineContext
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.test.getBoundsInRoot
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.longClick
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollToIndex
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.test.swipeDown
import dev.zigmini.app.ui.AppActions
import dev.zigmini.app.ui.COPIED_TOAST
import dev.zigmini.app.ui.ZigApp
import dev.zigmini.app.ui.ZigTheme
import dev.zigmini.core.ChatState
import dev.zigmini.core.GatewaySocket
import dev.zigmini.core.parseEnvelope
import kotlinx.coroutines.Dispatchers
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.Implementation
import org.robolectric.annotation.Implements
import org.robolectric.shadows.ShadowToast
import org.robolectric.util.ReflectionHelpers

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], qualifiers = "w390dp-h844dp-xxhdpi", shadows = [ChatCopyTest.NoMagnifierPopup::class])
class ChatCopyTest {
    /** Robolectric gives the selection magnifier's popup no Surface, so dismissing it throws; the popup is not under test. */
    @Implements(Magnifier::class)
    class NoMagnifierPopup {
        @Implementation protected fun show(x: Float, y: Float) = Unit
        @Implementation protected fun show(x: Float, y: Float, magnifierX: Float, magnifierY: Float) = Unit
        @Implementation protected fun update() = Unit
        @Implementation protected fun dismiss() = Unit
    }

    @get:Rule val rule = createAndroidComposeRule<ComponentActivity>()
    private val references = mutableListOf<Long>()

    private fun env(type: String, data: String) =
        parseEnvelope("""{"v":1,"id":"x","ts":"2026-10-05T06:10:00.000Z","conv":"main","type":"$type","data":$data}""")!!

    private fun show(vararg events: String) {
        val history = events.mapIndexed { i, e -> (if (i % 2 == 0) env("message.user", """{"text":"$e","trust":"owner"}""") else env("message.final", """{"itemId":"m$i","text":"$e"}""")).copy(seq = i.toLong() + 1) }
        val state = UiState(screen = Screen.Chat, connection = GatewaySocket.State.OPEN, chat = ChatState(omo = "ready").withHistory(history))
        rule.setContent {
            // Smart selection classifies the selection on Dispatchers.IO before the toolbar copies it, so the copy ran on a
            // worker thread that waitForIdle does not wait for (bug 61). Unconfined keeps that work on the test's own thread.
            CompositionLocalProvider(LocalTextClassifierCoroutineContext provides Dispatchers.Unconfined) {
                ZigTheme { ZigApp(state, AppActions(addReference = { references.add(it) })) }
            }
        }
        rule.waitForIdle()
    }

    private fun clipboardText(): String? =
        rule.activity.getSystemService(ClipboardManager::class.java).primaryClip?.getItemAt(0)?.text?.toString()

    @Test
    fun longPressOnAUserMessageCopiesTheWordAndLeavesTheNoticeToAndroid13() {
        show("alpha beta gamma delta", "reply")
        rule.onNodeWithText("alpha beta gamma delta").performTouchInput { longClick(Offset(4f, height / 2f)) }
        rule.waitForIdle()
        assertEquals("alpha", clipboardText())
        // Bug 84: Android 13+ shows its own "copied" notice; a second one from the app was the duplicate.
        assertEquals(0, ShadowToast.shownToastCount())
        assertTrue("selection does not add a reference", references.isEmpty())
    }

    @Test
    fun belowAndroid13TheLongPressCopyAlsoShowsTheAppNotice() {
        val sdk = Build.VERSION.SDK_INT
        ReflectionHelpers.setStaticField(Build.VERSION::class.java, "SDK_INT", Build.VERSION_CODES.S_V2)
        try {
            show("alpha beta gamma delta", "reply")
            rule.onNodeWithText("alpha beta gamma delta").performTouchInput { longClick(Offset(4f, height / 2f)) }
            rule.waitForIdle()
            assertEquals("alpha", clipboardText())
            assertEquals(1, ShadowToast.shownToastCount())
            assertEquals(COPIED_TOAST, ShadowToast.getTextOfLatestToast())
        } finally {
            ReflectionHelpers.setStaticField(Build.VERSION::class.java, "SDK_INT", sdk)
        }
    }

    @Test
    fun dragSelectingAnAnswerCopiesTheSelectedTextWhenTheFingerLifts() {
        val answer = "first second third fourth fifth"
        show("question", answer)
        assertNull(clipboardText())
        rule.onNodeWithText(answer).performTouchInput {
            down(Offset(4f, height / 2f))
            advanceEventTime(viewConfiguration.longPressTimeoutMillis + 100)
            for (step in 1..10) moveTo(Offset(width * step / 10f - 4f, height / 2f))
            up()
        }
        rule.waitForIdle()
        val copied = clipboardText()
        assertTrue("copied <$copied> spans several words of the answer", copied != null && answer.startsWith(copied) && copied.contains("third"))
        assertEquals("Android 13+ shows only its own notice (bug 84)", 0, ShadowToast.shownToastCount())
        assertTrue("selection drag does not add a reference", references.isEmpty())
    }

    @Test
    fun scrollingAndTappingMessagesStillWorkAndCopyNothing() {
        show(*Array(40) { "line $it" })
        // At the top of the list, so that the swipe down leaves it on the screen, however high the list is (bug 1107).
        rule.onNodeWithTag("messages").performScrollToIndex(30)
        val before = rule.onNodeWithText("line 30").getBoundsInRoot().top
        rule.onNodeWithTag("messages").performTouchInput { swipeDown(startY = centerY, endY = centerY + 200f, durationMillis = 800) }
        rule.waitForIdle()
        assertTrue("the list scrolled", rule.onNodeWithText("line 30").getBoundsInRoot().top > before)
        rule.onNodeWithText("line 30").performClick()
        rule.waitForIdle()
        assertNull(clipboardText())
        assertEquals(0, ShadowToast.shownToastCount())
        assertTrue("vertical scroll and tap do not add a reference", references.isEmpty())
    }
}
