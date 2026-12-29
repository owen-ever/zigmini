package dev.zigmini.app

import android.graphics.Bitmap
import android.graphics.Canvas
import android.os.Looper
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
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.MotionDurationScale
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.layer.drawLayer
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.platform.LocalDensity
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
import androidx.compose.ui.test.assertIsNotDisplayed
import androidx.compose.ui.test.assertIsNotEnabled
import androidx.compose.ui.test.assertTextEquals
import androidx.compose.ui.test.getBoundsInRoot
import androidx.compose.ui.test.getUnclippedBoundsInRoot
import androidx.compose.ui.test.isDisplayed
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.longClick
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performSemanticsAction
import androidx.compose.ui.test.performTextClearance
import androidx.compose.ui.test.performTextInput
import androidx.compose.ui.test.performTextReplacement
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.unit.Density
import androidx.compose.ui.unit.dp
import androidx.core.view.allViews
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleOwner
import androidx.lifecycle.LifecycleRegistry
import androidx.lifecycle.compose.LocalLifecycleOwner
import dev.zigmini.app.ui.AppActions
import dev.zigmini.app.ui.ImageLoader
import dev.zigmini.app.ui.LocalImageLoader
import dev.zigmini.app.ui.SEND_MODE_CLOSE_MS
import dev.zigmini.app.ui.SEND_MODE_OPEN_MS
import dev.zigmini.app.ui.SendModeBackdrop
import dev.zigmini.app.ui.SendModePills
import dev.zigmini.app.ui.ThemeChoice
import dev.zigmini.app.ui.WaveClock
import dev.zigmini.app.ui.ZigApp
import dev.zigmini.app.ui.ZigColors
import dev.zigmini.app.ui.ZigTheme
import dev.zigmini.app.ui.pillShadeAlpha
import dev.zigmini.app.ui.rememberSendModeBackdrop
import dev.zigmini.app.ui.rememberWaveClock
import dev.zigmini.app.ui.sendModeBackdrop
import dev.zigmini.app.ui.sendModeStackDp
import dev.zigmini.core.ChatItem
import dev.zigmini.core.ChatState
import dev.zigmini.core.DecisionsPage
import dev.zigmini.core.GatewaySocket
import dev.zigmini.core.HostDraft
import dev.zigmini.core.I18n
import dev.zigmini.core.MessageReference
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
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/**
 * Improvement 696: Ultra send and Swarm send on the chat screen. The pills come out over the message area while a draft
 * can take a mode, send through the send button's own path and never cover the composer. Captures go to
 * build/screenshots/send-modes-*.png like ScreensTest's; nobody has looked at them until the parent runs this.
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

    @Test
    fun thePillsComeOutOnceTheDraftHoldsWordsAndTheConversationListsTheSkills() {
        var state by mutableStateOf(base(commands = null))
        var loads = 0
        show(AppActions(loadCommands = { loads++; state = state.copy(commands = listOf(ultra, swarm)) })) { state }
        rule.onNodeWithTag("send-mode-ultra").assertDoesNotExist()
        rule.runOnIdle { assertEquals(0, loads) }
        type("로")
        // the first words ask for the conversation's list once; then both stand right-aligned, Ultra above Swarm
        rule.runOnIdle { assertEquals(1, loads) }
        val upper = rule.onNodeWithTag("send-mode-ultra").assertIsDisplayed().getBoundsInRoot()
        val lower = rule.onNodeWithTag("send-mode-swarm").assertIsDisplayed().getBoundsInRoot()
        assertEquals(upper.right, lower.right)
        assertTrue("Ultra $upper stands above Swarm $lower", upper.bottom <= lower.top)
        type("그인 화면")
        rule.runOnIdle { assertEquals(1, loads) }
        rule.onNodeWithTag("input").performTextReplacement("")
        rule.onNodeWithTag("send-mode-ultra").assertDoesNotExist()
        rule.onNodeWithTag("send-mode-swarm").assertDoesNotExist()
    }

    /**
     * On Android 8 the shadow ended in a grey box at the edge of the pill's own layer. So the shadow has a layer that
     * reaches to where it is gone.
     */
    @Test
    fun theShadowOfAPillHasALayerThatHoldsAllOfIt() {
        show { base(commands = listOf(ultra, swarm)) }
        type("고쳐 줘")
        for (mode in listOf("ultra", "swarm")) {
            val touch = rule.onNodeWithTag("send-mode-$mode").getUnclippedBoundsInRoot()
            val layer = rule.onNodeWithTag("send-mode-shade-$mode", useUnmergedTree = true).getUnclippedBoundsInRoot()
            val width = (touch.right - touch.left).value
            // The pill is 46 dp high in the middle of its 48 dp touch height.
            val top = touch.top.value + 1f
            fun shade(x: Float, y: Float) = pillShadeAlpha(x, y, width, 46f, mode == "ultra")
            assertTrue("$mode has a shadow to hold", shade(width / 2, 50f) > 0.1f)
            val edges = listOf(
                shade(layer.left.value - touch.left.value, 23f), shade(layer.right.value - touch.left.value, 23f),
                shade(width / 2, layer.top.value - top), shade(width / 2, layer.bottom.value - top),
            )
            assertTrue("$mode: the shadow is gone at the edges of its layer: $edges", edges.all { it < 1f / 255f })
        }
    }

    @Test
    fun aTapSendsTheDraftWithItsModeAndARefusedSendKeepsTheDraftAsTyped() {
        val frames = mutableListOf<String>()
        var online = false
        showModel(model(base(), send = { frames += it; online }))
        type(sample)
        rule.onNodeWithTag("send-mode-ultra").performClick()
        rule.waitForIdle()
        // offline: the frame was refused. The draft stays as it was typed and can go out again
        assertEquals(sample, typed())
        assertEquals(1, frames.size)
        online = true
        rule.onNodeWithTag("send-mode-ultra").assertIsDisplayed().performClick()
        rule.waitForIdle()
        assertEquals("", typed())
        rule.onNodeWithTag("send-mode-ultra").assertDoesNotExist()
        // the send button still sends without a mode, and Swarm with its own: one frame per tap
        type("그냥 보내기")
        rule.onNodeWithTag("send").performClick()
        type("나눠서 해 줘")
        rule.onNodeWithTag("send-mode-swarm").performClick()
        rule.waitForIdle()
        assertEquals(listOf(sample to "ultra", sample to "ultra", "그냥 보내기" to null, "나눠서 해 줘" to "swarm"), frames.map { textOf(it) to modeOf(it) })
    }

    @Test
    fun aTextTheKeyboardStillComposesGoesOutWithThePress() {
        val sent = mutableListOf<Pair<String, SendMode?>>()
        show(AppActions(send = { sent += it to null; true }, sendMode = { text, mode, done -> sent += text to mode; done() })) { base() }
        for ((tag, mode) in listOf("send" to null, "send-mode-ultra" to SendMode.Ultra, "send-mode-swarm" to SendMode.Swarm)) {
            compose("고쳐 줘")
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
        rule.onNodeWithTag("send-images").performClick()
        rule.waitForIdle()
        assertEquals(listOf("고쳐 줘"), sent)
        assertEquals("", typed())
    }

    @Test
    fun withAPhotoTheModeGoesOutThroughTheUploadOnceAndThePillsWaitLikeTheSendButton() {
        val frames = mutableListOf<String>()
        val uploaded = CompletableDeferred<String>()
        showModel(model(base().copy(attachments = listOf(photo())), send = { frames += it; true }, upload = { uploaded.await() }))
        type(sample)
        rule.onNodeWithTag("send-mode-swarm").performClick()
        rule.waitForIdle()
        // the upload runs: the pills are away with the send button's lock, so nothing can go out a second time
        rule.onNodeWithTag("send-mode-swarm").assertDoesNotExist()
        rule.onNodeWithTag("send-mode-ultra").assertDoesNotExist()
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
    fun noModeIsOfferedForACommandAnOpenMenuARunningSessionChangeOrTheOpenMemo() {
        var state by mutableStateOf(base())
        show { state }
        val input = rule.onNodeWithTag("input")
        input.performTextInput("/")
        rule.onNodeWithTag("slash-menu").assertIsDisplayed()
        rule.onNodeWithTag("send-mode-ultra").assertDoesNotExist()
        input.performTextReplacement("/skill:ultrawork 직접 친 명령")
        rule.onNodeWithTag("send-mode-ultra").assertDoesNotExist()
        input.performTextReplacement("고쳐 줘")
        rule.onNodeWithTag("send-mode-swarm").assertIsDisplayed()
        state = state.copy(sessionChanges = setOf("main"))
        rule.onNodeWithTag("send-mode-swarm").assertDoesNotExist()
        state = state.copy(sessionChanges = setOf("another conversation"))
        rule.onNodeWithTag("send-mode-swarm").assertIsDisplayed()
        state = state.copy(hostDrafts = mapOf("main" to HostDraft("main", open = true)))
        rule.onNodeWithTag("host-sheet").assertExists()
        rule.onNodeWithTag("send-mode-swarm").assertDoesNotExist()
        state = state.copy(hostDrafts = emptyMap(), memoOpen = true)
        rule.onNodeWithTag("send-mode-swarm").assertDoesNotExist()
        // each mode on its own: only the listed skill gets its pill
        state = state.copy(memoOpen = false, commands = listOf(swarm))
        rule.onNodeWithTag("send-mode-swarm").assertIsDisplayed()
        rule.onNodeWithTag("send-mode-ultra").assertDoesNotExist()
    }

    @Test
    fun aGatewayThatDidNotAnswerSendModesIsOfferedNoneAndIsNotAskedForItsCommands() {
        var state by mutableStateOf(base(commands = null).copy(sendModes = false))
        var loads = 0
        show(AppActions(loadCommands = { loads++ })) { state }
        type("고쳐 줘")
        rule.runOnIdle { assertEquals(0, loads) }
        state = state.copy(commands = listOf(ultra, swarm))
        rule.onNodeWithTag("send-mode-ultra").assertDoesNotExist()
        rule.onNodeWithTag("send-mode-swarm").assertDoesNotExist()
        // the snapshot of a gateway that reads the mode brings both out
        state = state.copy(sendModes = true)
        rule.onNodeWithTag("send-mode-ultra").assertIsDisplayed()
        rule.onNodeWithTag("send-mode-swarm").assertIsDisplayed()
    }

    @Test
    fun aReferenceAMacDocumentOrAPhotoInTheDraftKeepsTheModes() {
        var state by mutableStateOf(base().copy(referenceConv = "main", draftReferences = listOf(asked.reference()!!)))
        show { state }
        type("이것도 고쳐 줘")
        rule.onNodeWithTag("composer-reference-1").assertIsDisplayed()
        rule.onNodeWithTag("send-mode-ultra").assertIsDisplayed()
        state = state.copy(draftReferences = emptyList(), hostSupported = true, hostDrafts = mapOf("main" to HostDraft("main", documents = listOf(readyHostDocument()))))
        rule.onNodeWithTag("host-chips").assertIsDisplayed()
        rule.onNodeWithTag("send-mode-swarm").assertIsDisplayed()
        state = state.copy(hostDrafts = emptyMap(), attachments = listOf(photo()))
        rule.onNodeWithTag("attachment").assertIsDisplayed()
        rule.onNodeWithTag("send-mode-swarm").assertIsDisplayed()
    }

    @Test
    fun aListThatCouldNotBeReadOffersNothingAndIsAskedAgainWithTheNextDraft() {
        var state by mutableStateOf(base(commands = null).copy(commandsError = "404: http_404"))
        var loads = 0
        show(AppActions(loadCommands = { loads++ })) { state }
        type("고쳐 줘")
        rule.runOnIdle { assertEquals(1, loads) }
        rule.onNodeWithTag("send-mode-ultra").assertDoesNotExist()
        rule.onNodeWithTag("notice").assertDoesNotExist()
        type(" 더")
        rule.runOnIdle { assertEquals("the same draft does not ask again", 1, loads) }
        rule.onNodeWithTag("input").performTextReplacement("")
        type("다음 글")
        rule.runOnIdle { assertEquals(2, loads) }
        state = state.copy(commands = listOf(ultra), commandsError = null)
        rule.onNodeWithTag("send-mode-ultra").assertIsDisplayed()
        rule.onNodeWithTag("send-mode-swarm").assertDoesNotExist()
    }

    @Test
    fun aPillIsANamedButtonThatSaysWhatItDoesAndALongPressShowsIt() {
        val sent = mutableListOf<Pair<String, SendMode>>()
        val state = base().copy(uiLanguage = UiLanguage.KO)
        show(AppActions(sendMode = { text, mode, onSent -> sent += text to mode; onSent() })) { state }
        type("고쳐 줘")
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
        assertTrue("the explanation stands above the pills", help.bottom <= rule.onNodeWithTag("send-mode-ultra").getBoundsInRoot().top)
        shoot("send-modes-help")
        rule.onNodeWithTag("send-mode-help").performClick()
        rule.onNodeWithTag("send-mode-help").assertDoesNotExist()
        // TalkBack reaches the same explanation through the labelled long-click action
        val action = rule.onNodeWithTag("send-mode-swarm").fetchSemanticsNode().config[SemanticsActions.OnLongClick]
        assertEquals(label("screens.sendMode.showHelp", UiLanguage.KO), action.label)
        rule.onNodeWithTag("send-mode-swarm").performSemanticsAction(SemanticsActions.OnLongClick) { assertTrue(it()) }
        rule.onNodeWithTag("send-mode-help").assertTextEquals(label("screens.sendMode.swarm.help", UiLanguage.KO))
        assertTrue("a long press sends nothing", sent.isEmpty())
        // a send puts the explanation away with the pills
        rule.onNodeWithTag("send-mode-swarm").performClick()
        rule.onNodeWithTag("send-mode-help").assertDoesNotExist()
        assertEquals(listOf("고쳐 줘" to SendMode.Swarm), sent)
    }

    @Test
    fun thePillsStandOverTheMessageAreaAndNeverOverTheComposer() = verifyClearOfTheComposer("send-modes-390", sample)

    @Test
    fun thePillsReadInKorean() = verifyClearOfTheComposer("send-modes-ko-390", sample, lang = UiLanguage.KO)

    @Test
    @Config(qualifiers = "w320dp-h640dp-xxhdpi")
    fun thePillsFitTheNarrowestPhoneWithLargeText() = verifyClearOfTheComposer("send-modes-320-large-text", "고쳐 줘", fontScale = 1.5f)

    @Test
    @Config(qualifiers = "w390dp-h460dp-xxhdpi")
    fun thePillsStayAboveTheComposerWithTheKeyboardUp() = verifyClearOfTheComposer("send-modes-keyboard", "고쳐 줘", reference = false, keyboardOpen = true)

    @Test
    fun thePillsAreEquallyWideInBothLanguages() {
        var lang by mutableStateOf(UiLanguage.EN)
        show { base().copy(uiLanguage = lang) }
        type("고쳐 줘")
        for (next in UiLanguage.entries) {
            lang = next
            val (ultra, swarm) = listOf("ultra", "swarm").map { rule.onNodeWithTag("send-mode-$it").assertIsDisplayed().getBoundsInRoot() }
            assertEquals("$next: left edges", ultra.left.value, swarm.left.value, 0.5f)
            assertEquals("$next: right edges", ultra.right.value, swarm.right.value, 0.5f)
        }
    }

    @Test
    @Config(qualifiers = "w390dp-h460dp-xxhdpi")
    fun theScrollButtonsLeaveAShortScreenToThePillsAndComeBack() {
        // With a photo in the draft the message area has room for the pills or for the scroll buttons, and not for both.
        show(keyboardOpen = true) { base().copy(attachments = listOf(photo())) }
        for (tag in listOf("nav-up", "nav-down")) rule.onNodeWithTag(tag).assertIsDisplayed()
        type("고쳐 줘")
        rule.onNodeWithTag("send-mode-ultra").assertIsDisplayed()
        for (tag in listOf("nav-up", "nav-down")) rule.onNodeWithTag(tag).assertIsNotDisplayed()
        rule.onNodeWithTag("input").performTextClearance()
        for (tag in listOf("nav-up", "nav-down")) rule.onNodeWithTag(tag).assertIsDisplayed()
    }

    /** Both pills, each a 48dp target inside the screen, below the header and above every row of the composer block. */
    private fun verifyClearOfTheComposer(
        shot: String, draft: String, fontScale: Float = 1f, lang: UiLanguage = UiLanguage.EN, reference: Boolean = true, keyboardOpen: Boolean = false,
    ) {
        val state = base().copy(
            uiLanguage = lang, attachments = listOf(photo()),
            referenceConv = "main", draftReferences = if (reference) listOf(asked.reference()!!) else emptyList(),
        )
        show(fontScale = fontScale, keyboardOpen = keyboardOpen) { state }
        type(draft)
        val root = rule.onRoot().getBoundsInRoot()
        val header = rule.onNodeWithTag("connection-status").getBoundsInRoot()
        val rows = (listOf("input", "send-images", "attachment") + if (reference) listOf("reference-count", "composer-reference-1") else emptyList<String>())
            .map { it to rule.onNodeWithTag(it).assertIsDisplayed().getBoundsInRoot() }
        for (mode in listOf("ultra", "swarm")) {
            val node = rule.onNodeWithTag("send-mode-$mode").assertIsDisplayed().assertContentDescriptionEquals(label("screens.sendMode.$mode", lang))
            val pill = node.getBoundsInRoot()
            // whole pixels: the bounds in dp are rounded
            val size = node.fetchSemanticsNode().size
            val target = with(rule.density) { 48.dp.roundToPx() }
            assertTrue("$mode is a 48dp target: $size px of $target", size.height >= target && size.width >= target)
            assertTrue("$mode stays inside the screen: $pill", pill.left >= root.left && pill.right <= root.right)
            assertTrue("$mode $pill stays below the header $header", pill.top >= header.bottom)
            for ((tag, row) in rows) assertTrue("$mode $pill stays above $tag $row", pill.bottom <= row.top)
            // the scroll buttons stand above the pills, or are left out where there is no room for both; never under a pill
            for (tag in listOf("nav-up", "nav-down")) {
                val nav = rule.onNodeWithTag(tag)
                if (nav.isDisplayed()) assertTrue("$tag ${nav.getBoundsInRoot()} is clear of $mode $pill", nav.getBoundsInRoot().bottom <= pill.top)
            }
        }
        shoot(shot)
    }

    @Test
    @Config(qualifiers = "w390dp-h460dp-xxhdpi")
    fun aMessageAreaTooShortForThePillsShowsNoneOverTheHeaderOrTheComposer() {
        val references = (1L..4L).map { MessageReference(it, "user", "참조한 메시지 $it") }
        val state = base().copy(referenceConv = "main", draftReferences = references, attachments = listOf(photo("p1"), photo("p2")))
        show(keyboardOpen = true) { state }
        type("고쳐 줘")
        rule.onNodeWithTag("send-mode-ultra").assertDoesNotExist()
        rule.onNodeWithTag("send-mode-swarm").assertDoesNotExist()
        rule.onNodeWithTag("input").assertIsDisplayed()
        rule.onNodeWithTag("send-images").assertIsDisplayed()
        shoot("send-modes-keyboard-full-composer")
    }

    @Test
    fun theScrollButtonsMoveAboveThePills() {
        var state by mutableStateOf(base(commands = null))
        show { state }
        type("고쳐 줘")
        val before = rule.onNodeWithTag("nav-down").getBoundsInRoot()
        state = state.copy(commands = listOf(ultra, swarm))
        val upper = rule.onNodeWithTag("send-mode-ultra").assertIsDisplayed().getBoundsInRoot()
        val lifted = rule.onNodeWithTag("nav-down").getBoundsInRoot()
        assertEquals(sendModeStackDp(2).toFloat(), (before.top - lifted.top).value, 0.5f)
        assertTrue("the buttons $lifted clear the pills $upper", lifted.bottom <= upper.top)
        state = state.copy(commands = listOf(swarm))
        rule.onNodeWithTag("send-mode-ultra").assertDoesNotExist()
        assertEquals(sendModeStackDp(1).toFloat(), (before.top - rule.onNodeWithTag("nav-down").getBoundsInRoot().top).value, 0.5f)
        state = state.copy(commands = emptyList())
        rule.onNodeWithTag("send-mode-swarm").assertDoesNotExist()
        assertEquals(before, rule.onNodeWithTag("nav-down").getBoundsInRoot())
    }

    /** The top of each pill in dp, with its rise and its growth from the drop. */
    private fun tops() = listOf("ultra", "swarm").map { rule.onNodeWithTag("send-mode-$it").getUnclippedBoundsInRoot().top.value }

    /** A draft that takes a mode on a clock the test moves. The first call of the result hands the conversation its skills and stops at the first frame that has both pills; the next one takes the skills away and runs one frame. */
    private fun heldBack(): () -> Unit {
        var state by mutableStateOf(base(commands = null))
        show { state }
        type("고쳐 줘")
        rule.waitForIdle()
        rule.mainClock.autoAdvance = false
        return {
            if (state.commands == null) {
                state = state.copy(commands = listOf(ultra, swarm))
                rule.mainClock.advanceTimeUntil {
                    listOf("ultra", "swarm").all { rule.onAllNodesWithTag("send-mode-$it").fetchSemanticsNodes().isNotEmpty() }
                }
            } else {
                state = state.copy(commands = emptyList())
                // With the test's clock held, a change reaches the composition only with a frame, and the pills ask for few; the app's own looper hands it on at once.
                Snapshot.sendApplyNotifications()
                rule.mainClock.advanceTimeByFrame()
            }
        }
    }

    @Test
    fun thePillsRiseFromTheSendButtonTheLowerOneFirstAndLeaveFaster() {
        val toggle = heldBack()
        toggle()
        val start = tops()
        rule.mainClock.advanceTimeBy(64)
        val early = tops()
        rule.mainClock.advanceTimeBy(SEND_MODE_OPEN_MS + 200L)
        val rest = tops()
        fun risen(i: Int) = (start[i] - early[i]) / (start[i] - rest[i])
        assertTrue("both start below their rest: $start, $rest", start[0] > rest[0] && start[1] > rest[1])
        assertTrue("Ultra comes from further down", start[0] - rest[0] > start[1] - rest[1])
        assertTrue("Swarm, the lower one, is ahead: ${risen(1)} over ${risen(0)}", risen(1) > risen(0) && risen(1) > 0f)
        rule.mainClock.advanceTimeBy(500)
        assertEquals("at rest they stay", rest, tops())
        // they go back the way they came: late in the way back both are well below their rest, and soon after they are gone,
        // in less time than the rise took
        toggle()
        rule.mainClock.advanceTimeBy(160)
        val leaving = tops()
        assertTrue("on the way back down: $leaving, $rest", leaving[0] > rest[0] + 8f && leaving[1] > rest[1] + 8f)
        rule.mainClock.advanceTimeBy(SEND_MODE_CLOSE_MS + 100L)
        rule.onNodeWithTag("send-mode-ultra").assertDoesNotExist()
        rule.onNodeWithTag("send-mode-swarm").assertDoesNotExist()
    }

    /** Both pills alone at the bottom end of the screen, as they stand over the message area, in the material [lowSpec] says. */
    private fun showPills(modes: () -> List<SendMode>, lowSpec: () -> Boolean) {
        rule.setContent {
            ZigTheme(lowSpec = lowSpec()) { Box(Modifier.fillMaxSize(), contentAlignment = Alignment.BottomEnd) { SendModePills(modes(), send = {}) } }
        }
    }

    private fun pillBoxes() = listOf("ultra", "swarm").map { rule.onNodeWithTag("send-mode-$it").getUnclippedBoundsInRoot() }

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

    @Test
    fun theLowSpecPillsStandAtTheirRestFromTheirFirstFrameAndAskForNoFrame() {
        var lowSpec by mutableStateOf(true)
        var modes by mutableStateOf(emptyList<SendMode>())
        rule.mainClock.autoAdvance = false
        showPills({ modes }, { lowSpec })
        frame()
        val composed = Recomposer.runningRecomposers.value.associateWith { it.changeCount }
        modes = listOf(SendMode.Ultra, SendMode.Swarm)
        Snapshot.sendApplyNotifications()
        rule.mainClock.advanceTimeUntil { listOf("ultra", "swarm").all { rule.onAllNodesWithTag("send-mode-$it").fetchSemanticsNodes().isNotEmpty() } }
        // The recomposer of this screen is the one that just composed the pills; another test may have left one of its own behind.
        val screen = Recomposer.runningRecomposers.value.single { it.changeCount > (composed[it] ?: -1L) }
        // the first frame that has them: no way out of the send button, no drop that widens
        val first = pillBoxes()
        assertTrue("already at their full width: $first", first.all { it.right - it.left > 60.dp })
        repeat(4) { frame() }
        assertEquals("nothing asks for a frame: no water, no ring, no clock", 0, framesAskedFor(screen, 120))
        assertEquals("they stand where they first stood", first, pillBoxes())
        for (mode in listOf("ultra", "swarm")) rule.onAllNodesWithTag("send-mode-shade-$mode", useUnmergedTree = true).assertCountEquals(0)
        // the same pills as glass, on the same clock: the water and the ring ask for their frames
        lowSpec = false
        frame()
        assertTrue("the glass moves", framesAskedFor(screen, 120) > 0)
        for (mode in listOf("ultra", "swarm")) rule.onAllNodesWithTag("send-mode-shade-$mode", useUnmergedTree = true).assertCountEquals(1)
        // and they go as they came: at once
        lowSpec = true
        repeat(4) { frame() }
        modes = emptyList()
        frame()
        rule.onNodeWithTag("send-mode-ultra").assertDoesNotExist()
        rule.onNodeWithTag("send-mode-swarm").assertDoesNotExist()
    }

    @Test
    fun aLowSpecPillHasTheSizeAndThePlaceOfTheGlassOne() {
        var lowSpec by mutableStateOf(false)
        showPills({ listOf(SendMode.Ultra, SendMode.Swarm) }, { lowSpec })
        rule.waitForIdle()
        val glass = pillBoxes()
        lowSpec = true
        rule.waitForIdle()
        assertEquals(glass, pillBoxes())
        // 46 dp pills in the middle of 48 dp touch rows, 8 dp apart: 6 dp between the rows, and one pill every 54 dp
        val (upper, lower) = listOf("ultra", "swarm").map { rule.onNodeWithTag("send-mode-$it").fetchSemanticsNode() }
        val row = with(rule.density) { 48.dp.roundToPx() }
        assertEquals(row, upper.size.height)
        assertEquals(row, lower.size.height)
        assertEquals(with(rule.density) { 6.dp.toPx() }, lower.positionInRoot.y - (upper.positionInRoot.y + upper.size.height), 0.5f)
        assertEquals(with(rule.density) { sendModeStackDp(1).dp.toPx() }, lower.positionInRoot.y - upper.positionInRoot.y, 0.5f)
    }

    @Test
    fun aLowSpecPillIsTheSameNamedButtonAndSendsTheDraftWithItsMode() {
        val sent = mutableListOf<Pair<String, SendMode>>()
        show(AppActions(sendMode = { text, mode, onSent -> sent += text to mode; onSent() }), lowSpec = true) { base() }
        type("고쳐 줘")
        for (mode in listOf("ultra", "swarm")) {
            rule.onNodeWithTag("send-mode-$mode").assertIsDisplayed()
                .assertContentDescriptionEquals(label("screens.sendMode.$mode"))
                .assert(SemanticsMatcher.expectValue(SemanticsProperties.Role, Role.Button))
                .assert(SemanticsMatcher.expectValue(SemanticsProperties.StateDescription, label("screens.sendMode.$mode.help")))
        }
        rule.onNodeWithTag("send-mode-swarm").performTouchInput { longClick() }
        rule.onNodeWithTag("send-mode-help").assertIsDisplayed().assertTextEquals(label("screens.sendMode.swarm.help"))
        assertTrue("a long press sends nothing", sent.isEmpty())
        shoot("send-modes-low-spec")
        rule.onNodeWithTag("send-mode-ultra").performClick()
        assertEquals(listOf("고쳐 줘" to SendMode.Ultra), sent)
    }

    @Test
    fun withTheSystemsAnimationsOffThePillsOnlyAppear() {
        motionScale.scaleFactor = 0f
        val toggle = heldBack()
        toggle()
        // the frame after they are composed ends their way at once
        rule.mainClock.advanceTimeByFrame()
        rule.mainClock.advanceTimeByFrame()
        val shown = listOf("ultra", "swarm").map { rule.onNodeWithTag("send-mode-$it").assertIsDisplayed().getBoundsInRoot() }
        assertTrue("already at their full width: $shown", shown.all { it.right - it.left > 60.dp })
        rule.mainClock.advanceTimeBy(1000)
        assertEquals(shown, listOf("ultra", "swarm").map { rule.onNodeWithTag("send-mode-$it").getBoundsInRoot() })
    }

    /**
     * The message area has no background of its own, so its recording must bring the page colour: a pill draws that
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
        // Android 13 and newer have a backdrop; without a pill nothing is recorded and the area stays as it is.
        val lens = backdrop!!
        assertEquals("without a pill the area is not painted", Color.Red.toArgb(), colourAt("area"))
        rule.runOnUiThread { lens.users = 1 }
        assertEquals("the recording is drawn in place on the page colour", page.toArgb(), colourAt("area"))
        assertEquals("the recording itself is opaque", page.toArgb(), colourAt("copy"))
    }

    /** The clock of a pill as the pill itself makes it, on a screen whose lifecycle the test moves. */
    @Test
    fun theClockOfAPillStopsInTheBackgroundWithAnimationsOffAndWithoutAPill() {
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
        // Like the work status hub: animations switched back on start the clock again with the next pill.
        motionScale.scaleFactor = 1f
        present = false
        Snapshot.sendApplyNotifications()
        assertStands("without a pill")
        present = true
        Snapshot.sendApplyNotifications()
        assertRuns("with the next pill")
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

    /** The capture for the contrast check by eye: a white picture behind the left part of the pills, the dark chat behind the rest. */
    @Test
    @Config(qualifiers = "w390dp-h460dp-xxhdpi")
    fun thePillsOverALightPictureAndTheDarkChat() {
        val light = Bitmap.createBitmap(840, 600, Bitmap.Config.ARGB_8888).apply { eraseColor(android.graphics.Color.WHITE) }.asImageBitmap()
        val picture = ChatItem.Bot("b3", "2026-12-23T01:11:00.000Z", "![밝은 그림](/api/media/light.png)", false, sourceSeq = 3)
        val state = base(items = listOf(asked, answered, picture)).copy(serverUrl = "http://127.0.0.1:8701")
        show(loader = ImageLoader { light }, theme = ThemeChoice.Dark, keyboardOpen = true) { state }
        rule.waitForIdle()
        type("고쳐 줘")
        val image = rule.onNodeWithTag("chat-image").assertIsDisplayed().getBoundsInRoot()
        val lower = rule.onNodeWithTag("send-mode-swarm").assertIsDisplayed().getBoundsInRoot()
        rule.onNodeWithTag("send-mode-ultra").assertIsDisplayed()
        assertTrue("the picture $image lies behind the pill $lower", image.right > lower.left && image.bottom > lower.top && image.top < lower.bottom)
        shoot("send-modes-over-light")
    }
}
