package dev.zigmini.app

import android.graphics.Bitmap
import android.graphics.Canvas
import android.os.Looper
import android.view.KeyEvent
import android.view.ViewGroup
import android.view.inputmethod.EditorInfo
import androidx.activity.ComponentActivity
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.size
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.Recomposer
import androidx.compose.runtime.RecomposerInfo
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshots.Snapshot
import androidx.compose.ui.ExperimentalComposeUiApi
import androidx.compose.ui.Modifier
import androidx.compose.ui.MotionDurationScale
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.layer.drawLayer
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.input.InputMode
import androidx.compose.ui.input.InputModeManager
import androidx.compose.ui.input.key.Key
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalInputModeManager
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.test.ExperimentalTestApi
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.assert
import androidx.compose.ui.test.assertContentDescriptionEquals
import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertIsFocused
import androidx.compose.ui.test.assertIsNotEnabled
import androidx.compose.ui.test.assertTextEquals
import androidx.compose.ui.test.click
import androidx.compose.ui.test.getBoundsInRoot
import androidx.compose.ui.test.getUnclippedBoundsInRoot
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.longClick
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performKeyInput
import androidx.compose.ui.test.performSemanticsAction
import androidx.compose.ui.test.performTextInput
import androidx.compose.ui.test.performTextReplacement
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.test.pressKey
import androidx.compose.ui.test.requestFocus
import androidx.compose.ui.text.TextRange
import androidx.compose.ui.unit.Density
import androidx.compose.ui.unit.DpRect
import androidx.compose.ui.unit.dp
import androidx.core.view.allViews
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleOwner
import androidx.lifecycle.LifecycleRegistry
import androidx.lifecycle.compose.LocalLifecycleOwner
import dev.zigmini.app.ui.AppActions
import dev.zigmini.app.ui.Hand
import dev.zigmini.app.ui.ImageLoader
import dev.zigmini.app.ui.LocalImageLoader
import dev.zigmini.app.ui.SendModeBackdrop
import dev.zigmini.app.ui.ThemeChoice
import dev.zigmini.app.ui.WaveClock
import dev.zigmini.app.ui.ZigApp
import dev.zigmini.app.ui.ZigColors
import dev.zigmini.app.ui.ZigTheme
import dev.zigmini.app.ui.rememberSendModeBackdrop
import dev.zigmini.app.ui.rememberWaveClock
import dev.zigmini.app.ui.sendModeBackdrop
import dev.zigmini.core.ChatItem
import dev.zigmini.core.ChatState
import dev.zigmini.core.DecisionsPage
import dev.zigmini.core.GatewaySocket
import dev.zigmini.core.HostDraft
import dev.zigmini.core.I18n
import dev.zigmini.core.SendMode
import dev.zigmini.core.SlashCommand
import dev.zigmini.core.UiLanguage
import dev.zigmini.core.parseEnvelope
import dev.zigmini.core.reference
import dev.zigmini.core.strings.ScreensStrings
import java.io.File
import kotlinx.coroutines.CompletableDeferred
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/**
 * Improvement 696 and the radial skill buttons (work f9bcc04d): the send button opens Plain, Swarm and Ultra while a draft can take a
 * mode, a press on one of them sends through the send button's own path, once, and a press anywhere else only closes them. Captures go
 * to build/screenshots/send-modes-*.png like ScreensTest's; nobody has looked at them until the parent runs this.
 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], qualifiers = "w390dp-h844dp-xxhdpi")
class SendModeScreenTest {
    private val motionScale = object : MotionDurationScale {
        override var scaleFactor by mutableFloatStateOf(1f)
    }
    @OptIn(ExperimentalTestApi::class)
    @get:Rule val rule = createAndroidComposeRule<ComponentActivity>(effectContext = motionScale)

    private val ultra = SlashCommand("skill:ultrawork", "Works until the criteria pass", "skill")
    private val swarm = SlashCommand("skill:mass-ulw", "Runs the parts at the same time", "skill")
    private val asked = ChatItem.User("u1", "2026-12-23T01:10:00.000Z", "결제 화면의 버튼 색이 너무 흐려. 진하게 바꿔 줘.", false, sourceSeq = 1)
    private val answered = ChatItem.Bot("b2", "2026-12-23T01:10:05.000Z", "바꿨습니다. 화면을 새로 고치면 보입니다.", false, sourceSeq = 2)
    private val sample = "로그인 화면을 새로 만들고, 시험까지 끝내 줘."

    private fun base(commands: List<SlashCommand>? = listOf(ultra, swarm), items: List<ChatItem> = listOf(asked, answered)) =
        UiState(screen = Screen.Chat, connection = GatewaySocket.State.OPEN, chat = ChatState(items = items, omo = "ready"), commands = commands, sendModes = true)

    private fun photo(id: String = "photo") = Attachment(
        id, Bitmap.createBitmap(160, 120, Bitmap.Config.ARGB_8888).apply { eraseColor(android.graphics.Color.rgb(60, 160, 110)) }.asImageBitmap(),
        ByteArray(4), "image/jpeg", "$id.jpg",
    )

    /** [keyboardOpen]: the short screen of a test is the room an open keyboard leaves, so the bar is not there. */
    private fun show(
        actions: AppActions = AppActions(), fontScale: Float = 1f, loader: ImageLoader = ImageLoader { null },
        theme: ThemeChoice = ThemeChoice.System, lowSpec: Boolean = false, keyboardOpen: Boolean = false, state: () -> UiState,
    ) {
        rule.setContent {
            ZigTheme(theme, lowSpec) {
                CompositionLocalProvider(LocalImageLoader provides loader, LocalDensity provides Density(LocalDensity.current.density, fontScale)) {
                    ZigApp(state(), actions, keyboardOpen)
                }
            }
        }
    }

    /** The screen on a real model, wired as MainActivity wires the composer. */
    private fun showModel(model: AppModel) {
        rule.setContent {
            val ui by model.ui.collectAsState()
            ZigTheme {
                CompositionLocalProvider(LocalImageLoader provides ImageLoader { null }) {
                    ZigApp(ui, AppActions(send = model::sendText, sendWithImages = model::sendWithImages, sendMode = model::sendWithMode, loadCommands = model::loadCommands))
                }
            }
        }
    }

    private fun model(initial: UiState, send: (String) -> Boolean, upload: suspend (Attachment) -> String = { it.filename }) =
        AppModel(rule.activity.application, AppModelTestHooks(
            initialState = initial, decisions = { _, _ -> DecisionsPage() }, answerDecision = { _, _ -> null }, sendFrame = send, upload = upload,
        ))

    private fun shoot(name: String) {
        rule.waitForIdle()
        val view = rule.activity.window.decorView
        val bitmap = Bitmap.createBitmap(view.width, view.height, Bitmap.Config.ARGB_8888)
        view.draw(Canvas(bitmap))
        File("build/screenshots").apply { mkdirs() }.resolve("$name.png").outputStream().use { bitmap.compress(Bitmap.CompressFormat.PNG, 100, it) }
    }

    private fun type(text: String) = rule.onNodeWithTag("input").performTextInput(text)

    /** What a keyboard does with a word it has not finished: the text stands in the field, underlined. The last syllable of a Korean text always does. */
    private fun compose(text: String) {
        rule.onNodeWithTag("input").performClick()
        rule.waitForIdle()
        rule.runOnUiThread {
            val editor = rule.activity.window.decorView.allViews.first { it.onCheckIsTextEditor() }
            checkNotNull(editor.onCreateInputConnection(EditorInfo())).setComposingText(text, 1)
        }
        rule.waitForIdle()
        assertEquals(text, typed())
    }

    private fun typed(): String = rule.onNodeWithTag("input").fetchSemanticsNode().config[SemanticsProperties.EditableText].text

    private fun textOf(frame: String): String = (parseEnvelope(frame)!!.obj["text"] as JsonPrimitive).content

    private fun modeOf(frame: String): String? = (parseEnvelope(frame)!!.obj["mode"] as? JsonPrimitive)?.content

    private fun label(key: String, lang: UiLanguage = UiLanguage.EN) = I18n.t(ScreensStrings, key, lang)

    /** Presses the send button, which opens the menu where a mode is on offer. */
    private fun unfold(send: String = "send") {
        rule.onNodeWithTag(send).performClick()
        rule.waitForIdle()
    }

    private fun assertMenu(vararg modes: String) {
        for (mode in listOf("plain", "swarm", "ultra")) rule.onNodeWithTag("send-mode-$mode").run { if (mode in modes) assertIsDisplayed() else assertDoesNotExist() }
    }

    private fun box(tag: String) = rule.onNodeWithTag(tag).getUnclippedBoundsInRoot()

    private fun press(at: Offset) = rule.onRoot().performTouchInput { click(at) }

    private fun middle(tag: String): Offset = rule.onNodeWithTag(tag).fetchSemanticsNode().boundsInRoot.center

    @Test
    fun theSendButtonOpensTheMenuOnceTheConversationListsTheSkills() {
        var state by mutableStateOf(base(commands = null))
        var loads = 0
        val sent = mutableListOf<String>()
        show(AppActions(send = { sent += it; false }, loadCommands = { loads++ })) { state }
        rule.runOnIdle { assertEquals(0, loads) }
        type("로")
        rule.runOnIdle { assertEquals("the first words ask for the conversation's list", 1, loads) }
        unfold()
        assertMenu()
        assertEquals("before the list is there the press sends", listOf("로"), sent)
        state = state.copy(commands = listOf(ultra, swarm))
        unfold()
        assertMenu("plain", "swarm", "ultra")
        assertEquals("the press that opens the menu sends nothing", 1, sent.size)
        val (plain, first, second) = listOf("plain", "swarm", "ultra").map { box("send-mode-$it") }
        assertTrue("Swarm $first stands above Ultra $second", first.top < second.top)
        assertTrue("and both above the send button $plain", second.bottom < plain.top)
        assertEquals("Plain stands where the send button is", box("send").let { it.left + it.right }.value, (plain.left + plain.right).value, 1f)
        type("그인 화면")
        rule.runOnIdle { assertEquals(1, loads) }
        assertMenu("plain", "swarm", "ultra")
        rule.onNodeWithTag("input").performTextReplacement("")
        assertMenu()
    }

    @Test
    fun aTapSendsTheDraftWithItsModeAndARefusedSendKeepsTheDraftAsTyped() {
        val frames = mutableListOf<String>()
        var online = false
        showModel(model(base(), send = { frames += it; online }))
        type(sample)
        unfold()
        rule.onNodeWithTag("send-mode-ultra").performClick()
        rule.waitForIdle()
        // offline: the frame was refused. The draft stays as it was typed and can go out again
        assertEquals(sample, typed())
        assertEquals(1, frames.size)
        assertMenu()
        online = true
        unfold()
        rule.onNodeWithTag("send-mode-ultra").assertIsDisplayed().performClick()
        rule.waitForIdle()
        assertEquals("", typed())
        assertMenu()
        // Plain sends without a mode, and Swarm with its own: one frame per tap
        type("그냥 보내기")
        unfold()
        rule.onNodeWithTag("send-mode-plain").performClick()
        rule.waitForIdle()
        type("나눠서 해 줘")
        unfold()
        rule.onNodeWithTag("send-mode-swarm").performClick()
        rule.waitForIdle()
        assertEquals(listOf(sample to "ultra", sample to "ultra", "그냥 보내기" to null, "나눠서 해 줘" to "swarm"), frames.map { textOf(it) to modeOf(it) })
    }

    @Test
    fun aTextTheKeyboardStillComposesGoesOutWithThePress() {
        val sent = mutableListOf<Pair<String, SendMode?>>()
        show(AppActions(send = { sent += it to null; true }, sendMode = { text, mode, done -> sent += text to mode; done() })) { base() }
        for ((tag, mode) in listOf("send-mode-plain" to null, "send-mode-ultra" to SendMode.Ultra, "send-mode-swarm" to SendMode.Swarm)) {
            compose("고쳐 줘")
            unfold()
            assertEquals("opening the menu leaves the word to the keyboard", "고쳐 줘", typed())
            rule.onNodeWithTag(tag).performClick()
            rule.waitForIdle()
            assertEquals("the press on $tag sends the text", "고쳐 줘" to mode, sent.lastOrNull())
            assertEquals("the field is empty after $tag", "", typed())
        }
        assertEquals("each press sent once", 3, sent.size)
    }

    @Test
    fun aTextTheKeyboardStillComposesGoesOutWithAPhoto() {
        val sent = mutableListOf<String>()
        show(AppActions(sendWithImages = { text, done -> sent += text; done() })) { base().copy(attachments = listOf(photo())) }
        compose("고쳐 줘")
        unfold("send-images")
        rule.onNodeWithTag("send-mode-plain").performClick()
        rule.waitForIdle()
        assertEquals(listOf("고쳐 줘"), sent)
        assertEquals("", typed())
    }

    @Test
    fun withAPhotoTheModeGoesOutThroughTheUploadOnce() {
        val frames = mutableListOf<String>()
        val uploaded = CompletableDeferred<String>()
        showModel(model(base().copy(attachments = listOf(photo())), send = { frames += it; true }, upload = { uploaded.await() }))
        type(sample)
        unfold("send-images")
        rule.onNodeWithTag("send-mode-swarm").performClick()
        rule.waitForIdle()
        // the upload runs: the menu is away with the send button's lock, so nothing can go out a second time
        assertMenu()
        rule.onNodeWithTag("send-images").assertIsNotEnabled()
        assertEquals(sample, typed())
        assertTrue(frames.isEmpty())
        uploaded.complete("uploaded.png")
        shadowOf(Looper.getMainLooper()).idle()
        rule.waitForIdle()
        val data = parseEnvelope(frames.single())!!.obj
        assertEquals(JsonPrimitive(sample), data["text"])
        assertEquals(JsonPrimitive("swarm"), data["mode"])
        assertEquals(JsonArray(listOf(JsonPrimitive("uploaded.png"))), data["images"])
        assertEquals("", typed())
    }

    @Test
    fun whereNoModeIsOnOfferThePressSendsAtOnce() {
        var state by mutableStateOf(base())
        val sent = mutableListOf<String>()
        show(AppActions(send = { sent += it; false })) { state }
        fun sends(why: String) {
            val before = sent.size
            unfold()
            assertMenu()
            assertEquals(why, before + 1, sent.size)
        }
        fun opens(vararg modes: String) {
            val before = sent.size
            unfold()
            assertMenu("plain", *modes)
            assertEquals("the menu sends nothing by itself", before, sent.size)
            rule.onNodeWithTag("send-modes-close").performSemanticsAction(SemanticsActions.OnClick)
            rule.waitForIdle()
            assertMenu()
        }
        val input = rule.onNodeWithTag("input")
        input.performTextInput("/")
        rule.onNodeWithTag("slash-menu").assertIsDisplayed()
        sends("the open slash menu")
        input.performTextReplacement("/skill:ultrawork 직접 친 명령")
        sends("a command")
        input.performTextReplacement("고쳐 줘")
        opens("swarm", "ultra")
        state = state.copy(sessionChanges = setOf("main"))
        sends("a session change that runs")
        state = state.copy(sessionChanges = setOf("another conversation"))
        opens("swarm", "ultra")
        state = state.copy(sendModes = false)
        sends("a gateway that reads no mode")
        // each mode on its own: only the listed skill gets its button, in the upper place
        state = state.copy(sendModes = true, commands = listOf(swarm))
        opens("swarm")
        unfold()
        val upper = box("send-mode-swarm")
        rule.onNodeWithTag("send-modes-close").performSemanticsAction(SemanticsActions.OnClick)
        state = state.copy(commands = listOf(ultra))
        unfold()
        assertEquals("a mode alone takes the upper place", upper, box("send-mode-ultra"))
    }

    @Test
    fun theMenuClosesWhenItsReasonGoesAway() {
        var state by mutableStateOf(base())
        val sent = mutableListOf<String>()
        show(AppActions(send = { sent += it; true })) { state }
        fun open() {
            state = base()
            rule.onNodeWithTag("input").performTextReplacement("고쳐 줘")
            unfold()
            assertMenu("plain", "swarm", "ultra")
        }
        open()
        state = state.copy(sessionChanges = setOf("main"))
        assertMenu()
        open()
        state = state.copy(memoOpen = true)
        assertMenu()
        open()
        state = state.copy(page = AppPage.Inbox)
        assertMenu()
        rule.onNodeWithTag("send-modes").assertDoesNotExist()
        state = state.copy(page = AppPage.Chat)
        assertMenu()
        assertTrue("closing sends nothing", sent.isEmpty())
    }

    @Test
    fun aGatewayThatDidNotAnswerSendModesIsNotAskedForItsCommands() {
        var state by mutableStateOf(base(commands = null).copy(sendModes = false))
        var loads = 0
        show(AppActions(loadCommands = { loads++ })) { state }
        type("고쳐 줘")
        rule.runOnIdle { assertEquals(0, loads) }
    }

    @Test
    fun aReferenceAMacDocumentOrAPhotoInTheDraftKeepsTheModes() {
        var state by mutableStateOf(base().copy(referenceConv = "main", draftReferences = listOf(asked.reference()!!)))
        show { state }
        type("이것도 고쳐 줘")
        rule.onNodeWithTag("composer-reference-1").assertIsDisplayed()
        unfold()
        assertMenu("plain", "swarm", "ultra")
        state = state.copy(draftReferences = emptyList(), hostSupported = true, hostDrafts = mapOf("main" to HostDraft("main", documents = listOf(readyHostDocument()))))
        rule.onNodeWithTag("host-chips").assertIsDisplayed()
        assertMenu("plain", "swarm", "ultra")
        state = state.copy(hostDrafts = emptyMap(), attachments = listOf(photo()))
        rule.onNodeWithTag("attachment").assertIsDisplayed()
        assertMenu("plain", "swarm", "ultra")
    }

    @Test
    fun aListThatCouldNotBeReadOffersNothingAndIsAskedAgainWithTheNextDraft() {
        var state by mutableStateOf(base(commands = null).copy(commandsError = "404: http_404"))
        var loads = 0
        show(AppActions(send = { false }, loadCommands = { loads++ })) { state }
        type("고쳐 줘")
        rule.runOnIdle { assertEquals(1, loads) }
        unfold()
        assertMenu()
        rule.onNodeWithTag("notice").assertDoesNotExist()
        type(" 더")
        rule.runOnIdle { assertEquals("the same draft does not ask again", 1, loads) }
        rule.onNodeWithTag("input").performTextReplacement("")
        type("다음 글")
        rule.runOnIdle { assertEquals(2, loads) }
        state = state.copy(commands = listOf(ultra), commandsError = null)
        unfold()
        assertMenu("plain", "ultra")
    }

    /** A draft that takes a mode, with the clock of the screen in the hand of the test. */
    private fun held(actions: AppActions, state: () -> UiState = { base() }) {
        show(actions, state = state)
        type("고쳐 줘")
        rule.waitForIdle()
        rule.mainClock.autoAdvance = false
    }

    @Test
    fun twoQuickPressesOnTheSendButtonSendPlainlyOnce() {
        // From before the menu is drawn to after it has come to rest.
        val sent = mutableListOf<Pair<String, SendMode?>>()
        held(AppActions(send = { sent += it to null; true }, sendMode = { text, mode, done -> sent += text to mode; done() }))
        for ((i, wait) in listOf(0L, 16L, 60L, 120L, 200L, 400L).withIndex()) {
            val at = middle("send")
            press(at)
            if (wait > 0) rule.mainClock.advanceTimeBy(wait)
            assertEquals("the first press sends nothing", i, sent.size)
            press(at)
            assertEquals("$wait ms later the second one sends", List(i + 1) { "고쳐 줘" to null }, sent)
            press(at)
            rule.mainClock.advanceTimeBy(600)
            assertEquals("a third one has nothing to send", i + 1, sent.count { it.first.isNotEmpty() })
            sent.removeAll { it.first.isEmpty() }
            type("고쳐 줘")
            rule.mainClock.advanceTimeBy(600)
        }
    }

    @Test
    fun aButtonOnItsWayTakesThePressWhereItIsSeen() {
        val sent = mutableListOf<Pair<String, SendMode?>>()
        held(AppActions(send = { sent += it to null; true }, sendMode = { text, mode, done -> sent += text to mode; done() }))
        press(middle("send"))
        rule.mainClock.advanceTimeBy(80)
        val place = box("send-mode-swarm")
        press(middle("send-mode-swarm"))
        assertEquals(listOf("고쳐 줘" to SendMode.Swarm), sent)
        rule.mainClock.advanceTimeBy(1000)
        assertMenu()
        type("고쳐 줘")
        press(middle("send"))
        rule.mainClock.advanceTimeBy(1000)
        assertTrue("it was still on its way: $place", place.top > box("send-mode-swarm").top + 2.dp)
    }

    @Test
    fun aPressBesideTheMenuOnlyClosesIt() {
        val calls = mutableListOf<String>()
        show(AppActions(send = { calls += "send"; true }, setMemoOpen = { calls += "memo" }, openPage = { calls += "page" }, openMore = { calls += "more" })) { base() }
        rule.onNodeWithTag("input").performClick()
        type("고쳐 줘")
        for (below in listOf("memo-open", "input", "connection-status", "messages")) {
            val at = middle(below)
            unfold()
            assertMenu("plain", "swarm", "ultra")
            press(at)
            rule.waitForIdle()
            assertMenu()
            assertEquals("the text and its caret stay after a press over $below", TextRange(4), rule.onNodeWithTag("input").fetchSemanticsNode().config[SemanticsProperties.TextSelectionRange])
            rule.onNodeWithTag("input").assertIsFocused()
        }
        assertTrue("nothing under the menu was pressed: $calls", calls.isEmpty())
        press(middle("memo-open"))
        rule.waitForIdle()
        assertEquals("the next press works", listOf("memo"), calls)
    }

    @Test
    fun backOnlyClosesTheMenu() {
        val calls = mutableListOf<String>()
        show(AppActions(send = { calls += "send"; true })) { base() }
        rule.onNodeWithTag("input").performClick()
        type("고쳐 줘")
        unfold()
        rule.runOnUiThread { rule.activity.onBackPressedDispatcher.onBackPressed() }
        rule.waitForIdle()
        assertMenu()
        assertEquals("고쳐 줘", typed())
        rule.onNodeWithTag("input").assertIsFocused()
        assertTrue(calls.isEmpty())
        // The keyboard would take Back first: the menu sees the key before it does.
        unfold()
        val editor = rule.activity.window.decorView.allViews.first { it.onCheckIsTextEditor() }
        rule.runOnUiThread { for (action in listOf(KeyEvent.ACTION_DOWN, KeyEvent.ACTION_UP)) assertTrue(editor.dispatchKeyEventPreIme(KeyEvent(action, KeyEvent.KEYCODE_BACK))) }
        rule.waitForIdle()
        assertMenu()
        rule.runOnUiThread { assertFalse("without the menu the keyboard gets it", editor.dispatchKeyEventPreIme(KeyEvent(KeyEvent.ACTION_DOWN, KeyEvent.KEYCODE_BACK))) }
    }

    @Test
    fun onePressStopsAnAnswerWhileTheMenuIsOpen() {
        // As it is for a user: the app starts, the chat comes, and the gateway's news change it on each of its first frames. The app draws
        // the menu apart from the chat, and one of these frames is the first that has it. What the chat hands over on that frame must
        // reach the menu too: handed over as a piece of screen it was lost for good, so the menu never had a stop button, and the clear
        // layer that closes the menu took the press. Then an answer begins, once before the menu opens and once after.
        var state by mutableStateOf(base(items = emptyList()).copy(screen = Screen.Loading))
        var stops = 0
        fun runs(running: Boolean) { state = state.copy(chat = state.chat.copy(running = running)) }
        show(AppActions(interrupt = { stops++; runs(false) })) { state }
        rule.waitForIdle()
        rule.mainClock.autoAdvance = false
        state = state.copy(screen = Screen.Chat)
        for (seq in 1L..6L) {
            frame()
            state = state.copy(chat = state.chat.copy(items = state.chat.items + asked.copy(key = "u$seq", sourceSeq = seq)))
        }
        rule.mainClock.autoAdvance = true
        type("고쳐 줘")
        for ((i, first) in listOf("answer", "menu").withIndex()) {
            if (first == "menu") unfold()
            runs(true)
            rule.waitForIdle()
            if (first == "answer") unfold()
            val button = rule.onNodeWithTag("interrupt").fetchSemanticsNode().boundsInRoot
            val inTheMenu = rule.onAllNodesWithTag("send-modes-stop").fetchSemanticsNodes().map { it.boundsInRoot }
            press(button.center)
            rule.waitForIdle()
            assertEquals("the $first first: one press stops", i + 1, stops)
            assertEquals("the $first first: it stands where the composer has it", listOf(button), inTheMenu)
            rule.onNodeWithTag("send-modes-stop").assertDoesNotExist()
            assertMenu("plain", "swarm", "ultra")
            rule.onNodeWithTag("send-modes-close").performSemanticsAction(SemanticsActions.OnClick)
            rule.waitForIdle()
        }
    }

    @Test
    fun theMenuBelongsToTheConversationThatShows() {
        var state by mutableStateOf(base())
        val sent = mutableListOf<String>()
        show(AppActions(send = { sent += "${state.chat.conv}: $it"; true })) { state }
        type("고쳐 줘")
        unfold()
        assertMenu("plain", "swarm", "ultra")
        state = state.copy(chat = state.chat.copy(conv = "another"))
        assertMenu()
        rule.onNodeWithTag("input").performTextReplacement("이것도")
        unfold()
        assertMenu("plain", "swarm", "ultra")
        rule.onNodeWithTag("send-mode-plain").performClick()
        assertEquals(listOf("another: 이것도"), sent)
    }

    @Test
    fun theMenuSendsTheDraftAsItIsNowAndNotAsItWasWhenTheChatBegan() {
        var state by mutableStateOf(base())
        val sent = mutableListOf<String>()
        show(AppActions(send = { sent += "text"; true }, sendWithImages = { _, done -> sent += "photo"; done() })) { state }
        type("고쳐 줘")
        state = state.copy(attachments = listOf(photo()))
        unfold("send-images")
        rule.onNodeWithTag("send-mode-plain").performClick()
        assertEquals("the photo that came later goes along", listOf("photo"), sent)
    }

    @OptIn(ExperimentalComposeUiApi::class, ExperimentalTestApi::class)
    @Test
    fun theKeysGoFromPlainToSwarmToUltraAndBackToTheSendButton() {
        val sent = mutableListOf<SendMode>()
        lateinit var inputs: InputModeManager
        rule.setContent {
            inputs = LocalInputModeManager.current
            ZigTheme { CompositionLocalProvider(LocalImageLoader provides ImageLoader { null }) { ZigApp(base(), AppActions(sendMode = { _, mode, done -> sent += mode; done() }), false) } }
        }
        type("고쳐 줘")
        rule.runOnIdle { assertTrue(inputs.requestInputMode(InputMode.Keyboard)) }
        rule.onNodeWithTag("send").requestFocus()
        rule.onNodeWithTag("send").performKeyInput { pressKey(Key.Enter) }
        rule.waitForIdle()
        for (tag in listOf("send-mode-plain", "send-mode-swarm", "send-mode-ultra")) {
            rule.onNodeWithTag(tag).assertIsFocused()
            if (tag != "send-mode-ultra") rule.onNodeWithTag(tag).performKeyInput { pressKey(Key.Tab) }
        }
        rule.onNodeWithTag("send-mode-ultra").performKeyInput { pressKey(Key.Enter) }
        rule.waitForIdle()
        assertEquals(listOf(SendMode.Ultra), sent)
        rule.onNodeWithTag("send").assertIsFocused()
    }

    @Test
    fun aSkillButtonIsANamedButtonThatSaysWhatItDoesAndALongPressShowsIt() {
        val sent = mutableListOf<Pair<String, SendMode>>()
        val state = base().copy(uiLanguage = UiLanguage.KO)
        show(AppActions(sendMode = { text, mode, onSent -> sent += text to mode; onSent() })) { state }
        type("고쳐 줘")
        unfold()
        rule.onNodeWithTag("send-mode-plain").assertContentDescriptionEquals("일반 전송").assert(SemanticsMatcher.expectValue(SemanticsProperties.Role, Role.Button))
        for (mode in listOf("ultra", "swarm")) {
            rule.onNodeWithTag("send-mode-$mode")
                .assertContentDescriptionEquals(label("screens.sendMode.$mode", UiLanguage.KO))
                .assert(SemanticsMatcher.expectValue(SemanticsProperties.Role, Role.Button))
                .assert(SemanticsMatcher.expectValue(SemanticsProperties.StateDescription, label("screens.sendMode.$mode.help", UiLanguage.KO)))
            val box = rule.onNodeWithTag("send-mode-$mode").getBoundsInRoot()
            assertTrue("a 48dp touch target: $box", box.bottom - box.top >= 48.dp && box.right - box.left >= 48.dp)
        }
        rule.onNodeWithTag("send-mode-help").assertDoesNotExist()
        rule.onNodeWithTag("send-mode-ultra").performTouchInput { longClick() }
        val help = rule.onNodeWithTag("send-mode-help").assertIsDisplayed().assertTextEquals(label("screens.sendMode.ultra.help", UiLanguage.KO)).getBoundsInRoot()
        assertTrue("the explanation stands above the buttons", help.bottom <= rule.onNodeWithTag("send-mode-swarm").getBoundsInRoot().top)
        shoot("send-modes-help")
        rule.onNodeWithTag("send-mode-help").performClick()
        rule.onNodeWithTag("send-mode-help").assertDoesNotExist()
        // TalkBack reaches the same explanation through the labelled long-click action
        val action = rule.onNodeWithTag("send-mode-swarm").fetchSemanticsNode().config[SemanticsActions.OnLongClick]
        assertEquals(label("screens.sendMode.showHelp", UiLanguage.KO), action.label)
        rule.onNodeWithTag("send-mode-swarm").performSemanticsAction(SemanticsActions.OnLongClick) { assertTrue(it()) }
        rule.onNodeWithTag("send-mode-help").assertTextEquals(label("screens.sendMode.swarm.help", UiLanguage.KO))
        assertTrue("a long press sends nothing", sent.isEmpty())
        // a send puts the explanation away with the menu
        rule.onNodeWithTag("send-mode-swarm").performClick()
        rule.onNodeWithTag("send-mode-help").assertDoesNotExist()
        assertEquals(listOf("고쳐 줘" to SendMode.Swarm), sent)
    }

    @Test
    fun theMenuStandsOnAPhone() = verifyOnTheScreen("send-modes-390", arc = true)

    @Test
    fun theMenuReadsInKorean() = verifyOnTheScreen("send-modes-ko-390", arc = true, lang = UiLanguage.KO)

    @Test
    @Config(qualifiers = "w320dp-h640dp-xxhdpi")
    fun theMenuFitsTheNarrowestPhoneWithTheLargestText() = verifyOnTheScreen("send-modes-320-large-text", arc = true, fontScale = 2f)

    @Test
    @Config(qualifiers = "w360dp-h420dp-xxhdpi")
    fun theMenuFitsOverAnOpenKeyboardWithTheLargestText() = verifyOnTheScreen("send-modes-keyboard", arc = true, fontScale = 2f, keyboardOpen = true)

    @Test
    @Config(qualifiers = "w844dp-h170dp-xxhdpi")
    fun aScreenTooLowForTheArcShowsTheButtonsInARow() = verifyOnTheScreen("send-modes-row", arc = false, keyboardOpen = true)

    /** What is seen of a scroll button is where its layer draws it, so its place is read through that. */
    @Test
    fun theScrollButtonsStandAboveTheMenuWhileItIsOpen() {
        show { base() }
        type("고쳐 줘")
        rule.waitForIdle()
        val rest = listOf("nav-up", "nav-down").map(::box)
        type(" 더")
        rule.waitForIdle()
        assertEquals("typing moves nothing", rest, listOf("nav-up", "nav-down").map(::box))
        unfold()
        val (up, down) = listOf("nav-up", "nav-down").map(::box)
        val swarm = box("send-mode-swarm")
        assertEquals("6dp above Swarm", 6f, (swarm.top - down.bottom).value, 1f)
        assertEquals("both of them", (rest[0].top - rest[1].top).value, (up.top - down.top).value, 0.5f)
        rule.onNodeWithTag("send-modes-close").performSemanticsAction(SemanticsActions.OnClick)
        rule.waitForIdle()
        assertEquals("and back when it closes", rest, listOf("nav-up", "nav-down").map(::box))
    }

    /** Every button of the menu inside the screen, clear of the others, 48dp or more, and the stop button free. */
    private fun verifyOnTheScreen(shot: String, arc: Boolean, fontScale: Float = 1f, lang: UiLanguage = UiLanguage.EN, keyboardOpen: Boolean = false) {
        var state by mutableStateOf(base().copy(uiLanguage = lang).run { copy(chat = chat.copy(running = true)) })
        show(fontScale = fontScale, keyboardOpen = keyboardOpen) { state }
        type("고쳐 줘")
        for (hand in listOf(Hand.Right, Hand.Left)) {
            state = state.copy(hand = hand)
            rule.waitForIdle()
            unfold()
            val root = rule.onRoot().getBoundsInRoot()
            val boxes = listOf("send-mode-plain", "send-mode-swarm", "send-mode-ultra", "send-modes-stop").associateWith { box(it) }
            for ((tag, it) in boxes) {
                assertTrue("$tag stays inside the screen: $it of $root", it.left >= root.left && it.top >= root.top && it.right <= root.right && it.bottom <= root.bottom)
                if (tag != "send-modes-stop") assertTrue("$tag is a 48dp press: $it", it.right - it.left >= 48.dp && it.bottom - it.top >= 48.dp)
            }
            for ((a, first) in boxes) for ((b, second) in boxes) if (a < b) {
                val apart = first.right <= second.left || second.right <= first.left || first.bottom <= second.top || second.bottom <= first.top
                assertTrue("$a $first is clear of $b $second", apart)
            }
            val (plain, swarm) = boxes.getValue("send-mode-plain") to boxes.getValue("send-mode-swarm")
            assertEquals("on the arc, or level with the send button", arc, plain.top - swarm.top > 60.dp)
            assertEquals("on the side of the other hand", hand == Hand.Right, swarm.left < plain.left)
            shoot("$shot-${hand.wire}")
            rule.onNodeWithTag("send-modes-close").performSemanticsAction(SemanticsActions.OnClick)
            rule.waitForIdle()
        }
    }

    /** A frame of a clock the test holds. A change reaches the composition only with one. */
    private fun frame() {
        Snapshot.sendApplyNotifications()
        rule.mainClock.advanceTimeByFrame()
    }

    /**
     * How many of the next [frames] frames ended with [screen] still waiting for another one: an animation or a clock
     * that runs, or a change that is not shown yet.
     */
    private fun framesAskedFor(screen: RecomposerInfo, frames: Int): Int = (1..frames).count {
        rule.mainClock.advanceTimeByFrame()
        screen.hasPendingWork
    }

    private val buttons = listOf("send-mode-plain", "send-mode-swarm", "send-mode-ultra")

    /** The same places, but for the rounding of a layer. */
    private fun assertPlaces(what: String, expected: List<DpRect>) = expected.zip(buttons.map(::box)).forEachIndexed { i, (was, now) ->
        for ((side, pair) in listOf("left" to (was.left to now.left), "top" to (was.top to now.top), "right" to (was.right to now.right), "bottom" to (was.bottom to now.bottom))) {
            assertEquals("$what: ${buttons[i]} $side", pair.first.value, pair.second.value, 0.5f)
        }
    }

    @Test
    fun theLowSpecMenuStandsAtItsRestFromItsFirstFrameAndMovesNothing() {
        var lowSpec by mutableStateOf(true)
        rule.setContent {
            ZigTheme(lowSpec = lowSpec) { CompositionLocalProvider(LocalImageLoader provides ImageLoader { null }) { ZigApp(base(), AppActions(), false) } }
        }
        type("고쳐 줘")
        rule.waitForIdle()
        rule.mainClock.autoAdvance = false
        val composed = Recomposer.runningRecomposers.value.associateWith { it.changeCount }
        press(middle("send"))
        frame()
        val screen = Recomposer.runningRecomposers.value.single { it.changeCount > (composed[it] ?: -1L) }
        val first = buttons.map(::box)
        repeat(4) { frame() }
        // The caret of the field blinks twice a second. The water asks for 24 frames a second.
        fun moves() = framesAskedFor(screen, 120) > 20
        assertFalse("no way, no water, no ring", moves())
        assertPlaces("they stand where they first stood", first)
        press(Offset(5f, 5f))
        frame()
        assertMenu()
        // The same menu as glass, on the same clock: the water and the ring ask for their frames, and after it has closed nothing does.
        lowSpec = false
        repeat(4) { frame() }
        press(middle("send"))
        rule.mainClock.advanceTimeBy(1000)
        assertPlaces("the glass comes to rest in the same places", first)
        assertTrue("the glass moves", moves())
        press(Offset(5f, 5f))
        rule.mainClock.advanceTimeBy(1000)
        assertMenu()
        assertFalse("a closed menu asks for no frame", moves())
    }

    @Test
    fun withTheSystemsAnimationsOffTheMenuOnlyAppears() {
        motionScale.scaleFactor = 0f
        held(AppActions())
        press(middle("send"))
        repeat(3) { frame() }
        val shown = buttons.map(::box)
        rule.mainClock.advanceTimeBy(1000)
        assertPlaces("at rest from the start", shown)
        press(Offset(5f, 5f))
        repeat(3) { frame() }
        assertMenu()
    }

    /**
     * The message area has no background of its own, so its recording must bring the page colour: a button draws that
     * recording, bent, over the messages, and a recording that is clear between the letters would let the untouched
     * messages show through the bent copy. Here an empty message area stands on red and its recording is drawn again on
     * green: both places must show the page colour, and neither the red nor the green.
     */
    @Test
    fun theRecordedMessageAreaCarriesThePageColourWhereNoMessageStands() {
        var backdrop: SendModeBackdrop? = null
        val page = ZigColors.Dark.bg
        rule.setContent {
            val made = rememberSendModeBackdrop()
            backdrop = made
            Column {
                Box(Modifier.size(40.dp).background(Color.Red).testTag("area")) { Box(Modifier.fillMaxSize().sendModeBackdrop(made, page)) }
                Box(Modifier.size(40.dp).background(Color.Green).drawBehind { made?.let { drawLayer(it.layer) } }.testTag("copy"))
            }
        }
        fun colourAt(tag: String): Int {
            rule.waitForIdle()
            val root = rule.activity.findViewById<ViewGroup>(android.R.id.content).getChildAt(0)
            val bitmap = Bitmap.createBitmap(root.width, root.height, Bitmap.Config.ARGB_8888)
            root.draw(Canvas(bitmap))
            val box = rule.onNodeWithTag(tag).getBoundsInRoot()
            return with(rule.density) { bitmap.getPixel(((box.left + box.right) / 2).roundToPx(), ((box.top + box.bottom) / 2).roundToPx()) }
        }
        // Android 13 and newer have a backdrop; without a button nothing is recorded and the area stays as it is.
        val lens = backdrop!!
        assertEquals("without a button the area is not painted", Color.Red.toArgb(), colourAt("area"))
        rule.runOnUiThread { lens.users = 1 }
        assertEquals("the recording is drawn in place on the page colour", page.toArgb(), colourAt("area"))
        assertEquals("the recording itself is opaque", page.toArgb(), colourAt("copy"))
    }

    /** The clock of a skill button as the button itself makes it, on a screen whose lifecycle the test moves. */
    @Test
    fun theClockOfAButtonStopsInTheBackgroundWithAnimationsOffAndWithoutAButton() {
        val screen = object : LifecycleOwner {
            val registry = LifecycleRegistry.createUnsafe(this)
            override val lifecycle: Lifecycle get() = registry
        }
        screen.registry.currentState = Lifecycle.State.RESUMED
        var present by mutableStateOf(true)
        var clock: WaveClock? = null
        rule.mainClock.autoAdvance = false
        rule.setContent {
            CompositionLocalProvider(LocalLifecycleOwner provides screen) { clock = rememberWaveClock(present) }
        }
        fun time() = clock!!.nanos
        /** How far the clock moves in one second of the screen's time, after the frames that let a change arrive. */
        fun moved(): Long {
            rule.mainClock.advanceTimeBy(100)
            val from = time()
            rule.mainClock.advanceTimeBy(1000)
            return time() - from
        }
        fun assertRuns(state: String) = moved().let { assertTrue("$state: the clock runs in real time, $it ns in a second", it in 850_000_000L..1_050_000_000L) }
        fun assertStands(state: String) = assertEquals("$state: the clock stands", 0L, moved())

        assertRuns("on a started screen")
        screen.registry.currentState = Lifecycle.State.CREATED
        assertStands("in the background")
        screen.registry.currentState = Lifecycle.State.STARTED
        assertRuns("started again")
        motionScale.scaleFactor = 0f
        assertStands("with the system's animations off")
        // Like the work status hub: animations switched back on start the clock again with the next button.
        motionScale.scaleFactor = 1f
        present = false
        Snapshot.sendApplyNotifications()
        assertStands("without a button")
        present = true
        Snapshot.sendApplyNotifications()
        assertRuns("with the next button")
    }

    @Test
    fun aMessageSentWithAModeShowsItsTagInHistoryTooAndATypedSkillCommandHasNone() {
        fun stored(seq: Int, type: String, data: String) =
            parseEnvelope("""{"v":1,"id":"s$seq","seq":$seq,"ts":"2026-12-23T01:10:00.000Z","conv":"main","type":"$type","data":$data}""")!!
        val history = ChatState(omo = "ready").withHistory(listOf(
            stored(1, "message.user", """{"text":"로그인 화면을 새로 만들고, 시험까지 끝내 줘.","trust":"owner","mode":"ultra"}"""),
            stored(2, "message.final", """{"itemId":"m2","text":"울트라 작업을 새로 시작했습니다."}"""),
            stored(3, "message.user", """{"text":"서로 기다리지 않아도 되는 일을 나눠 줘.","trust":"owner","mode":"swarm"}"""),
            stored(4, "message.user", """{"text":"/skill:ultrawork 직접 친 명령","trust":"owner"}"""),
            stored(5, "message.user", """{"text":"그냥 보낸 글","trust":"owner"}"""),
        ))
        val state = UiState(screen = Screen.Chat, connection = GatewaySocket.State.OPEN, chat = history)
        show { state }
        rule.onAllNodesWithTag("send-mode-tag-ultra", useUnmergedTree = true).assertCountEquals(1)
        rule.onAllNodesWithTag("send-mode-tag-swarm", useUnmergedTree = true).assertCountEquals(1)
        rule.onNodeWithText("로그인 화면을 새로 만들고, 시험까지 끝내 줘.").assertIsDisplayed()
        rule.onNodeWithText("서로 기다리지 않아도 되는 일을 나눠 줘.").assertIsDisplayed()
        // a skill command the user typed is no mode send: it stays as typed and gets no tag
        rule.onNodeWithText("/skill:ultrawork 직접 친 명령").assertIsDisplayed()
        shoot("send-modes-tags")
    }

    /** The capture for the contrast check by eye: a white picture behind the buttons in the dark chat. */
    @Test
    @Config(qualifiers = "w390dp-h460dp-xxhdpi")
    fun theMenuOverALightPictureInTheDarkChat() {
        val light = Bitmap.createBitmap(840, 600, Bitmap.Config.ARGB_8888).apply { eraseColor(android.graphics.Color.WHITE) }.asImageBitmap()
        val picture = ChatItem.Bot("b3", "2026-12-23T01:11:00.000Z", "![밝은 그림](/api/media/light.png)", false, sourceSeq = 3)
        val state = base(items = listOf(asked, answered, picture)).copy(serverUrl = "http://127.0.0.1:8701")
        show(loader = ImageLoader { light }, theme = ThemeChoice.Dark, keyboardOpen = true) { state }
        rule.waitForIdle()
        type("고쳐 줘")
        val image = rule.onNodeWithTag("chat-image").assertIsDisplayed().getBoundsInRoot()
        unfold()
        val swarm = rule.onNodeWithTag("send-mode-swarm").assertIsDisplayed().getBoundsInRoot()
        assertTrue("the picture $image lies behind the button $swarm", image.right > swarm.left && image.bottom > swarm.top && image.top < swarm.bottom)
        shoot("send-modes-over-light")
    }
}
