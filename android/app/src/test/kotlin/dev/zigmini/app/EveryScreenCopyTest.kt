package dev.zigmini.app

import android.content.ClipData
import android.content.ClipboardManager
import androidx.activity.ComponentActivity
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.selection.LocalTextClassifierCoroutineContext
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.semantics.SemanticsNode
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.semantics.getOrNull
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.SemanticsNodeInteraction
import androidx.compose.ui.test.hasTestTag
import androidx.compose.ui.test.isDisplayed
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.longClick
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.text.TextLayoutResult
import androidx.compose.ui.text.TextRange
import androidx.compose.ui.text.input.PasswordVisualTransformation
import dev.zigmini.app.ui.AppActions
import dev.zigmini.app.ui.CopyOnSelectWindow
import dev.zigmini.app.ui.SecretField
import dev.zigmini.app.ui.SecuritySettingsState
import dev.zigmini.app.ui.ZigApp
import dev.zigmini.app.ui.ZigTheme
import dev.zigmini.core.ChatState
import dev.zigmini.core.GatewayEntry
import dev.zigmini.core.GatewaySocket
import dev.zigmini.core.ManualLang
import dev.zigmini.core.ManualView
import dev.zigmini.core.ModelChoice
import dev.zigmini.core.ModelInfo
import dev.zigmini.core.NotificationMode
import dev.zigmini.core.parseEnvelope
import kotlinx.coroutines.Dispatchers
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/**
 * A long press copies the words under the finger on every screen, and on nothing that is pressed. The screens are read from
 * their semantics, so words and buttons that a screen gets later are held to the same rule.
 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], qualifiers = "w390dp-h844dp-xxhdpi", shadows = [ChatCopyTest.NoMagnifierPopup::class])
class EveryScreenCopyTest {
    @get:Rule val rule = createAndroidComposeRule<ComponentActivity>()
    private var state by mutableStateOf(UiState())
    private var turn by mutableIntStateOf(0)

    private val home = GatewayEntry("a".repeat(32), "https://home.example", 1, name = "Home")
    private val office = GatewayEntry("b".repeat(32), "https://office.example", 2, name = "Office")

    private fun env(seq: Long, type: String, data: String) =
        parseEnvelope("""{"v":1,"id":"x$seq","ts":"2026-12-30T06:10:00.000Z","conv":"main","type":"$type","data":$data}""")!!.copy(seq = seq)

    private val open = UiState(
        screen = Screen.Chat, connection = GatewaySocket.State.OPEN, activeGateway = home.gatewayId, gateways = listOf(home, office),
        notificationMode = NotificationMode.INBOX_ONLY, securitySettings = SecuritySettingsState(engineCheck = true, outputCheck = false),
        chat = ChatState(omo = "ready").withHistory(listOf(
            env(1, "message.user", """{"text":"alpha beta gamma","trust":"owner"}"""),
            env(2, "message.final", """{"itemId":"m1","text":"delta epsilon zeta\n\neta theta iota"}"""),
        )),
    )
    private fun more(page: MorePage?) = open.copy(page = AppPage.More, morePage = page)

    private val screens = mapOf(
        "chat" to open,
        // Without messages, which would lie out of reach under the memo.
        "memo" to open.copy(memoOpen = true, memoText = "alpha beta gamma", chat = ChatState(omo = "ready")),
        "inbox" to open.copy(page = AppPage.Inbox, inbox = questionInbox(questionDecision(splitRequest()))),
        "work" to open.copy(page = AppPage.Work),
        "more" to more(null),
        "gateway" to more(MorePage.Gateway),
        "language" to more(MorePage.Language),
        "security" to more(MorePage.Security),
        "version" to more(MorePage.Version),
        "manual" to more(MorePage.Manual).copy(manual = ManualView(ManualLang.En, text = "# The manual\n\nHow the memo is copied.")),
        "first installation" to UiState(screen = Screen.Pairing),
    )

    /** Draws the app anew, so a menu or a dialog that a press opened is gone. */
    private fun show(next: UiState) {
        val first = turn == 0
        state = next
        turn++
        if (first) rule.setContent {
            // As in ChatCopyTest: the phone's own look at the selection stays on the thread of the test.
            CompositionLocalProvider(LocalTextClassifierCoroutineContext provides Dispatchers.Unconfined) {
                ZigTheme { key(turn) { ZigApp(state, AppActions()) } }
            }
        }
        rule.waitForIdle()
    }

    private val clipboard get() = rule.activity.getSystemService(ClipboardManager::class.java)

    /** What is on the clipboard since the last look, or null. */
    private fun copied(): String? {
        rule.waitForIdle()
        return clipboard.primaryClip?.getItemAt(0)?.text?.toString().also { clipboard.clearPrimaryClip() }
    }

    private fun SemanticsNodeInteraction.pressLong(x: Float = 4f) = performTouchInput { longClick(Offset(x, height / 2f)) }

    /** The middle of the first letter, in the node. */
    private fun SemanticsNode.firstLetter(): Offset {
        val layouts = mutableListOf<TextLayoutResult>()
        config[SemanticsActions.GetTextLayoutResult].action!!(layouts)
        return layouts.single().getBoundingBox(layouts.single().layoutInput.text.indexOfFirst(Char::isLetterOrDigit)).center
    }

    private fun SemanticsNode.within(what: (SemanticsNode) -> Boolean): Boolean = what(this) || parent?.within(what) == true

    /** The words that a node draws. What only TalkBack hears has no layout. */
    private fun SemanticsNode.words(): String? = config.getOrNull(SemanticsProperties.Text)?.joinToString("") { it.text }
        ?.takeIf { text -> text.any(Char::isLetter) && SemanticsActions.GetTextLayoutResult in config }

    private fun SemanticsNode.pressed(): Boolean = within { SemanticsActions.OnClick in it.config || SemanticsActions.SetText in it.config }

    /** The nodes with words, those that are pressed or those that are not. The edge of the screen may cut a line: then a finger cannot reach its letters. */
    private fun wordsOf(pressed: Boolean): List<SemanticsNodeInteraction> {
        val asked = SemanticsMatcher("words, pressed: $pressed") { it.words() != null && it.pressed() == pressed }
        val all = rule.onAllNodes(asked, useUnmergedTree = true)
        return all.fetchSemanticsNodes().indices.map { all[it] }.filter {
            val node = it.fetchSemanticsNode()
            it.isDisplayed() && node.boundsInRoot.contains(node.positionInRoot + node.firstLetter())
        }
    }

    @Test
    fun aLongPressCopiesTheWordUnderTheFingerOnEveryScreen() {
        val wrong = mutableListOf<String>()
        for ((name, screen) in screens) {
            show(screen)
            val count = wordsOf(pressed = false).size
            assertTrue("the screen $name has words that are not pressed", count > 0)
            for (at in 0 until count) {
                show(screen)
                val node = wordsOf(pressed = false)[at]
                val words = node.fetchSemanticsNode().words()!!
                node.performTouchInput { longClick(node.fetchSemanticsNode().firstLetter()) }
                val copied = copied()
                if (copied.isNullOrBlank() || copied !in words) wrong += "$name: a long press on <$words> copied <$copied>"
            }
        }
        assertEquals(emptyList<String>(), wrong)
    }

    /** A button that copies something by its own purpose, as the memo's Copy, still does; its name is what must not be copied. */
    @Test
    fun aLongPressOnWhatIsPressedNeverCopiesItsName() {
        val wrong = mutableListOf<String>()
        for ((name, screen) in screens) {
            show(screen)
            for (at in 0 until wordsOf(pressed = true).size) {
                show(screen)
                val node = wordsOf(pressed = true)[at]
                val words = node.fetchSemanticsNode().words()!!
                node.pressLong()
                val copied = copied()
                if (copied != null && copied in words) wrong += "$name: a long press on <$words> copied <$copied>"
            }
        }
        assertEquals(emptyList<String>(), wrong)
    }

    /** The list that a picker opens is a window of its own: none of its words is copied, and the words of the page behind it still are. */
    @Test
    fun whileAPickerIsOpenOnlyTheWordsOfThePageAreCopied() {
        val opus = ModelChoice("anthropic-subscription", "claude-opus-5-5", "Claude Opus 5.5")
        val haiku = ModelChoice("anthropic-subscription", "claude-haiku-4-5", "Claude Haiku 4.5")
        val pickers = mapOf(
            "model-picker" to open.copy(models = ModelInfo(current = opus, options = listOf(opus, haiku))),
            "status-gateways" to screens.getValue("work"),
        )
        fun SemanticsNodeInteraction.inTheList() = fetchSemanticsNode().within { SemanticsProperties.IsPopup in it.config }
        val wrong = mutableListOf<String>()
        for ((tag, screen) in pickers) {
            fun words(): List<SemanticsNodeInteraction> {
                show(screen)
                rule.onNodeWithTag(tag).performClick()
                rule.waitForIdle()
                return wordsOf(pressed = false) + wordsOf(pressed = true).filter { it.inTheList() }
            }
            val inList = words().map { it.inTheList() }
            assertTrue("$tag opens a list over words of the page", true in inList && false in inList)
            for (at in inList.indices) {
                val node = words()[at]
                val words = node.fetchSemanticsNode().words()!!
                node.performTouchInput { longClick(node.fetchSemanticsNode().firstLetter()) }
                val copied = copied()
                val right = if (inList[at]) copied == null else !copied.isNullOrBlank() && copied in words
                if (!right) wrong += "$tag, in the list: ${inList[at]}: a long press on <$words> copied <$copied>"
            }
        }
        assertEquals(emptyList<String>(), wrong)
    }

    @Test
    fun aDragOverTheMemoCopiesWhatItSelectedAndLeavesItSelected() {
        show(screens.getValue("memo"))
        val memo = rule.onNodeWithTag("memo")
        fun range() = memo.fetchSemanticsNode().config[SemanticsProperties.TextSelectionRange]
        memo.performTouchInput { longClick(Offset(60f, 40f)) }
        assertEquals("alpha", copied())
        assertEquals(TextRange(0, 5), range())
        memo.performTouchInput {
            down(Offset(60f, 40f))
            advanceEventTime(viewConfiguration.longPressTimeoutMillis + 100)
            for (step in 1..10) moveTo(Offset(60f + step * 40f, 40f))
            up()
        }
        val words = copied()
        assertTrue("copied <$words>", words != null && words.startsWith("alpha beta") && "alpha beta gamma".startsWith(words))
        assertEquals(TextRange(0, words!!.length), range())
    }

    @Test
    fun wordsBesideAFieldThatHasTheFocusAreCopiedToo() {
        show(screens.getValue("first installation"))
        rule.onNodeWithTag("server").performClick()
        val hint = wordsOf(pressed = false).last()
        val words = hint.fetchSemanticsNode().words()!!
        hint.pressLong()
        val copied = copied()
        assertTrue("copied <$copied> of <$words>", !copied.isNullOrBlank() && copied in words)
    }

    @Test
    fun aSecretIsNotCopied() {
        rule.setContent {
            CompositionLocalProvider(LocalTextClassifierCoroutineContext provides Dispatchers.Unconfined) {
                ZigTheme {
                    CopyOnSelectWindow {
                        Column {
                            BasicTextField("plain words", {}, Modifier.testTag("plain"))
                            BasicTextField("hidden words", {}, Modifier.testTag("hidden"), visualTransformation = PasswordVisualTransformation())
                            SecretField { BasicTextField("shown secret", {}, Modifier.testTag("shown")) }
                        }
                    }
                }
            }
        }
        for ((tag, expected) in listOf("plain" to "plain", "hidden" to null, "shown" to null)) {
            rule.onNodeWithTag(tag).pressLong()
            assertEquals(tag, expected, copied())
        }
    }

    @Test
    fun aDialogHasWordsToCopyAndButtonsToPress() {
        show(screens.getValue("security"))
        val info = SemanticsMatcher("an info button") { it.config.getOrNull(SemanticsProperties.TestTag)?.endsWith("-info") == true }
        val tag = rule.onAllNodes(info).fetchSemanticsNodes().first().config[SemanticsProperties.TestTag].removeSuffix("-info")
        rule.onNodeWithTag("$tag-info").performClick()
        val detail = rule.onNodeWithTag("$tag-detail")
        val words = detail.fetchSemanticsNode().words()!!
        detail.performTouchInput { longClick(Offset(4f, 8f)) }
        assertEquals(words.split(" ").first(), copied())
        // The words of the page under it are not reached for, and the dialog still closes with its button.
        rule.onNode(hasTestTag("$tag-detail-close")).pressLong(20f)
        assertNull(copied())
        show(screens.getValue("security"))
        rule.onNodeWithTag("$tag-info").performClick()
        rule.onNodeWithTag("$tag-detail-close").performClick()
        rule.onNodeWithTag("$tag-detail").assertDoesNotExist()
    }

    @Test
    @Config(qualifiers = "w1000dp-h800dp-xhdpi")
    fun aSelectionNeverTakesTheWordsOfTheNextColumn() {
        show(screens.getValue("inbox"))
        val side = rule.onNodeWithTag("side").fetchSemanticsNode()
        val beside = mutableListOf<String>()
        fun read(node: SemanticsNode) { node.words()?.let(beside::add); node.children.forEach(::read) }
        read(rule.onNodeWithTag("side", useUnmergedTree = true).fetchSemanticsNode())
        assertTrue("the side column has words", beside.isNotEmpty())
        // The rail has the same word on its button.
        val title = wordsOf(pressed = false).first { it.fetchSemanticsNode().words() == "Inbox" }
        title.performTouchInput {
            down(Offset(4f, height / 2f))
            advanceEventTime(viewConfiguration.longPressTimeoutMillis + 100)
            for (step in 1..12) moveTo(Offset(4f, height / 2f + step * 50f))
            up()
        }
        val copied = copied()
        assertTrue("copied <$copied>", copied != null && copied.contains("Inbox") && copied.lines().size > 1)
        for (words in beside) assertFalse("<$words> of the column at ${side.positionInRoot.x} px", copied!!.lines().contains(words))
    }

    @Test
    fun whatWasOnTheClipboardStaysWhenNothingIsSelected() {
        show(screens.getValue("memo").copy(memoText = ""))
        clipboard.setPrimaryClip(ClipData.newPlainText("kept", "kept words"))
        rule.onNodeWithTag("memo").performTouchInput { longClick(Offset(60f, 40f)) }
        assertEquals("the hint of an empty field is no text of the page", "kept words", copied())
    }
}
