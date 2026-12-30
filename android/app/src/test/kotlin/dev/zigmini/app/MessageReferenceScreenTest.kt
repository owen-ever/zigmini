package dev.zigmini.app

import android.graphics.Bitmap
import android.graphics.Canvas
import androidx.activity.ComponentActivity
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertIsNotEnabled
import androidx.compose.ui.test.assertTextContains
import androidx.compose.ui.test.assert
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.semantics.getOrNull
import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.test.getBoundsInRoot
import androidx.compose.ui.test.getUnclippedBoundsInRoot
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.test.performTextReplacement
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.test.swipeLeft
import androidx.compose.ui.test.swipeRight
import androidx.compose.ui.unit.dp
import dev.zigmini.app.ui.AppActions
import dev.zigmini.app.ui.ImageLoader
import dev.zigmini.app.ui.LocalImageLoader
import dev.zigmini.app.ui.ZigApp
import dev.zigmini.app.ui.ZigTheme
import dev.zigmini.core.ChatItem
import dev.zigmini.core.ChatState
import dev.zigmini.core.DecisionsPage
import dev.zigmini.core.GatewaySocket
import dev.zigmini.core.GatewayException
import dev.zigmini.core.MessageReference
import dev.zigmini.core.reference
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import java.io.File

@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], qualifiers = "w390dp-h844dp-xxhdpi", shadows = [ChatCopyTest.NoMagnifierPopup::class])
class MessageReferenceScreenTest {
    @get:Rule val rule = createAndroidComposeRule<ComponentActivity>()

    private val longText = "긴 메시지 참조를 여러 개 골라도 입력한 초안과 제거 버튼이 화면 안에 남아야 합니다. ".repeat(4)
    private val sources = listOf(
        ChatItem.User("u1", "", longText, false, sourceSeq = 1),
        ChatItem.Bot("b2", "", "완료된 답변 $longText", false, sourceSeq = 2),
        ChatItem.User("u3", "", "", false, listOf("one.png", "two.png"), sourceSeq = 3),
        ChatItem.User("u4", "", "공백없는긴참조".repeat(25), false, sourceSeq = 4),
    )
    private val refs = sources.map { it.reference()!! }

    private fun state(references: List<MessageReference> = emptyList(), items: List<ChatItem> = sources) =
        UiState(screen = Screen.Chat, connection = GatewaySocket.State.OPEN, chat = ChatState(items = items, omo = "ready"),
            referenceConv = "main", draftReferences = references)

    /** [keyboardOpen]: the short screen of a test is the room an open keyboard leaves, so the bar is not there. */
    private fun show(state: UiState, actions: AppActions = AppActions(), keyboardOpen: Boolean = false) {
        rule.setContent {
            ZigTheme {
                CompositionLocalProvider(LocalImageLoader provides ImageLoader { null }) { ZigApp(state, actions, keyboardOpen) }
            }
        }
    }

    private fun shoot(name: String) {
        rule.waitForIdle()
        val view = rule.activity.window.decorView
        val bitmap = Bitmap.createBitmap(view.width, view.height, Bitmap.Config.ARGB_8888)
        view.draw(Canvas(bitmap))
        File("build/screenshots").apply { mkdirs() }.resolve("$name.png").outputStream().use {
            bitmap.compress(Bitmap.CompressFormat.PNG, 100, it)
        }
    }

    private fun captureTags(width: Int, name: String = "message-reference-tags-$width", keyboardOpen: Boolean = false) {
        show(state(refs), keyboardOpen = keyboardOpen)
        rule.onNodeWithTag("input").performTextReplacement("작성 중인 초안")
        val root = rule.onRoot().getBoundsInRoot()
        refs.forEach {
            rule.onNodeWithTag("composer-reference-${it.seq}").performScrollTo()
            val bounds = rule.onNodeWithTag("composer-reference-${it.seq}").getBoundsInRoot()
            assertTrue("tag stays inside ${width}dp root: $bounds", bounds.left >= root.left && bounds.right <= root.right)
            rule.onNodeWithTag("reference-remove-${it.seq}").assertIsDisplayed()
        }
        rule.onNodeWithTag("input").assertIsDisplayed().assertTextContains("작성 중인 초안")
        val input = rule.onNodeWithTag("input").getBoundsInRoot()
        // The field is one line in the card now (work 52664c6d): 16sp on a 22sp line with its 13dp and 10dp, a press of 44dp and more.
        assertTrue("full input height is retained: $input", input.bottom - input.top >= 44.dp && input.bottom <= root.bottom)
        rule.onNodeWithTag("ptt").assertIsDisplayed()
        rule.onNodeWithContentDescription("Send").assertIsDisplayed()
        rule.onNodeWithTag("composer-reference-1").performScrollTo()
        shoot(name)
    }

    private fun captureSent(width: Int) {
        show(state(items = listOf(ChatItem.User("sent", "", "참조를 보낸 본문", false, sourceSeq = 9, references = refs.take(3)))))
        refs.take(3).forEach { rule.onNodeWithTag("sent-reference-${it.seq}").assertIsDisplayed() }
        rule.onNodeWithText("참조를 보낸 본문").assertIsDisplayed()
        shoot("message-reference-sent-$width")
    }

    private fun captureOffline(width: Int) {
        val model = model(state(refs.take(2)).copy(connection = GatewaySocket.State.CLOSED), send = { false })
        showModel(model)
        rule.onNodeWithTag("input").performTextReplacement("연결이 돌아오면 보낼 초안")
        rule.onNodeWithContentDescription("Send").performClick()
        rule.onNodeWithTag("input").assertTextContains("연결이 돌아오면 보낼 초안")
        refs.take(2).forEach { rule.onNodeWithTag("composer-reference-${it.seq}").assertIsDisplayed() }
        assertEquals(2, model.ui.value.references.size)
        assertTrue(model.ui.value.notice != null)
        shoot("message-reference-offline-$width")
    }

    @Test fun tags390() = captureTags(390)
    @Test fun sent390() = captureSent(390)
    @Test fun offline390() = captureOffline(390)
    @Test @Config(qualifiers = "w320dp-h640dp-xxhdpi") fun tags320() = captureTags(320)
    @Test @Config(qualifiers = "w320dp-h640dp-xxhdpi") fun sent320() = captureSent(320)
    @Test @Config(qualifiers = "w320dp-h640dp-xxhdpi") fun offline320() = captureOffline(320)
    @Test @Config(qualifiers = "w390dp-h460dp-xxhdpi")
    fun tagsWithKeyboard() = captureTags(390, "message-reference-tags-keyboard", keyboardOpen = true)

    private fun model(initial: UiState, send: (String) -> Boolean = { true },
        upload: suspend (Attachment) -> String = { it.filename }) =
        AppModel(rule.activity.application, AppModelTestHooks(
            initialState = initial, decisions = { _, _ -> DecisionsPage() }, answerDecision = { _, _ -> null },
            sendFrame = send, upload = upload,
        ))

    private fun showModel(model: AppModel) {
        rule.setContent {
            val ui by model.ui.collectAsState()
            ZigTheme {
                CompositionLocalProvider(LocalImageLoader provides ImageLoader { null }) {
                    ZigApp(ui, AppActions(send = model::sendText, sendWithImages = model::sendWithImages,
                        addReference = model::addReference, removeReference = model::removeReference))
                }
            }
        }
    }

    /** Improvement 33: the "참조" TalkBack actions on the header of the message that has reference [seq]. */
    private fun talkBackActions(seq: Long): List<String> =
        rule.onNodeWithTag("reference-action-$seq").fetchSemanticsNode().config.getOrNull(SemanticsActions.CustomActions)
            .orEmpty().map { it.label }

    @Test
    fun onlyRightToLeftAddsAndSwipeDedupeRemovePreserveTypedDraft() {
        val item = ChatItem.User("u1", "", "source message", false, sourceSeq = 1)
        val model = model(state(items = listOf(item)))
        showModel(model)
        rule.onNodeWithTag("input").performTextReplacement("typed draft")
        rule.onNodeWithTag("reference-message-u1").performTouchInput { swipeRight() }
        rule.runOnIdle { assertTrue(model.ui.value.references.isEmpty()) }
        repeat(2) {
            rule.onNodeWithTag("reference-message-u1").performTouchInput {
                val start = Offset(width * 0.9f, height * 0.85f)
                val end = Offset(width * 0.1f, start.y)
                down(start)
                for (step in 1..10) moveTo(start + (end - start) * (step / 10f))
                up()
            }
            rule.waitForIdle()
        }
        rule.onNodeWithTag("composer-reference-1").assertIsDisplayed()
        rule.runOnIdle { assertEquals("a second swipe on the same message adds nothing", 1, model.ui.value.references.size) }
        rule.onNodeWithTag("input").assertTextContains("typed draft")
        rule.onNodeWithTag("reference-remove-1").performClick()
        rule.onNodeWithTag("composer-reference-1").assertDoesNotExist()
        rule.onNodeWithTag("input").assertTextContains("typed draft")
    }

    /** Patch 34: left of the message text in dp, unclipped so a row moved past the screen edge still measures its offset. */
    private fun textLeftDp(): Float = rule.onNodeWithText("source message").getUnclippedBoundsInRoot().left.value

    /** Puts a finger down on message u1 and moves it left by [leftDp] and down by [downSlops] touch slops, without lifting. */
    private fun holdDrag(leftDp: Float, downSlops: Float = 0f, key: String = "u1") {
        rule.onNodeWithTag("reference-message-$key").performTouchInput {
            val start = Offset(width * 0.9f, height * 0.5f)
            val end = start + Offset(-leftDp.dp.toPx(), downSlops * viewConfiguration.touchSlop)
            down(start)
            for (step in 1..10) moveTo(start + (end - start) * (step / 10f))
        }
        rule.waitForIdle()
    }

    private fun showSource(): AppModel = model(state(items = listOf(ChatItem.User("u1", "", "source message", false, sourceSeq = 1))))
        .also { showModel(it) }

    @Test
    fun messageFollowsLeftDragAndStopsAt64Dp() {
        showSource()
        val rest = textLeftDp()
        holdDrag(20f)
        assertEquals(rest - 20f, textLeftDp(), 1f)
        rule.onNodeWithTag("reference-message-u1").performTouchInput { up() }
        rule.waitForIdle()
        // A second gesture: holding one finger past the long-press time cancels by design, so the clamp needs its own drag.
        holdDrag(120f)
        assertEquals(rest - 64f, textLeftDp(), 1f)
        rule.onNodeWithTag("reference-message-u1").performTouchInput { up() }
    }

    @Test
    fun messageReturnsToRestAfterReleaseAndStillAddsPast40Point8Dp() {
        val model = showSource()
        val rest = textLeftDp()
        holdDrag(50f)
        assertTrue(textLeftDp() < rest - 40f)
        rule.onNodeWithTag("reference-message-u1").performTouchInput { up() }
        rule.waitForIdle()
        assertEquals(rest, textLeftDp(), 0.5f)
        rule.runOnIdle { assertEquals(1, model.ui.value.references.size) }
    }

    @Test
    fun verticalMovementPastSlopReturnsMessageAndDoesNotAdd() {
        val model = showSource()
        val rest = textLeftDp()
        holdDrag(50f, downSlops = 2f)
        assertEquals(rest, textLeftDp(), 0.5f)
        rule.onNodeWithTag("reference-message-u1").performTouchInput { up() }
        rule.waitForIdle()
        assertEquals(rest, textLeftDp(), 0.5f)
        rule.runOnIdle { assertTrue(model.ui.value.references.isEmpty()) }
    }

    /**
     * Bug 64: moves a held finger on message u1 left by [leftDp] in 12 moves spread over 1.5 times the long-press time, wobbling
     * up and down by [wobbleSlops] touch slops, without lifting. A deliberate swipe on a phone takes this long.
     */
    private fun slowDrag(leftDp: Float, wobbleSlops: Float = 0f) {
        rule.onNodeWithTag("reference-message-u1").performTouchInput {
            val start = Offset(width * 0.9f, height * 0.5f)
            val stepMs = viewConfiguration.longPressTimeoutMillis * 3 / 2 / 12
            down(start)
            for (step in 1..12) {
                val wobble = (if (step % 2 == 0) wobbleSlops else -wobbleSlops) * viewConfiguration.touchSlop
                moveTo(start + Offset(-leftDp.dp.toPx() * step / 12, wobble), delayMillis = stepMs)
            }
        }
        rule.waitForIdle()
    }

    @Test
    fun slowLeftDragPastTheLongPressTimeKeepsFollowingAndAdds() {
        val model = showSource()
        val rest = textLeftDp()
        slowDrag(50f, wobbleSlops = 0.4f)
        assertEquals("the row still follows the finger after the long-press time", rest - 50f, textLeftDp(), 1f)
        rule.onNodeWithTag("reference-message-u1").performTouchInput { up() }
        rule.waitForIdle()
        assertEquals(rest, textLeftDp(), 0.5f)
        rule.runOnIdle { assertEquals(listOf(1L), model.ui.value.references.map { it.seq }) }
    }

    @Test
    fun fingerHeldStillPastTheLongPressTimeThenMovedLeftDoesNotAdd() {
        val model = showSource()
        val rest = textLeftDp()
        rule.onNodeWithTag("reference-message-u1").performTouchInput {
            val start = Offset(width * 0.9f, height * 0.5f)
            down(start)
            advanceEventTime(viewConfiguration.longPressTimeoutMillis + 50)
            for (step in 1..10) moveTo(start + Offset(-50.dp.toPx() * step / 10, 0f))
        }
        rule.waitForIdle()
        assertEquals("a long press is not a swipe", rest, textLeftDp(), 0.5f)
        rule.onNodeWithTag("reference-message-u1").performTouchInput { up() }
        rule.waitForIdle()
        rule.runOnIdle { assertTrue(model.ui.value.references.isEmpty()) }
    }

    @Test
    fun aMessageArrivingDuringTheDragKeepsTheDragAndStillAdds() {
        val model = showSource()
        val rest = textLeftDp()
        holdDrag(30f)
        rule.runOnIdle {
            model.handleEnvelope(dev.zigmini.core.parseEnvelope("""{"seq":5,"type":"message.user","conv":"main","data":{"text":"new message"}}""")!!)
        }
        rule.onNodeWithText("new message").assertIsDisplayed()
        assertEquals("recomposition keeps the drag", rest - 30f, textLeftDp(), 1f)
        rule.onNodeWithTag("reference-message-u1").performTouchInput {
            for (step in 1..5) moveBy(Offset(-4.dp.toPx(), 0f))
            up()
        }
        rule.runOnIdle { assertEquals(listOf(1L), model.ui.value.references.map { it.seq }) }
    }

    @Test
    fun aReplyThatScrollsTheListDuringTheDragStillAdds() {
        val items = List(12) { ChatItem.User("u${it + 1}", "", "scroll message $it $longText", false, sourceSeq = it + 1L) }
        val model = model(state(items = items))
        showModel(model)
        rule.waitForIdle()
        holdDrag(30f, key = "u12")
        rule.runOnIdle {
            model.handleEnvelope(dev.zigmini.core.parseEnvelope(
                """{"seq":20,"type":"message.final","conv":"main","data":{"itemId":"r20","text":"reply $longText"}}""")!!)
        }
        rule.waitForIdle()
        rule.onNodeWithTag("reference-message-u12").performTouchInput {
            for (step in 1..5) moveBy(Offset(-4.dp.toPx(), 0f))
            up()
        }
        rule.runOnIdle { assertEquals(listOf(12L), model.ui.value.references.map { it.seq }) }
    }

    /**
     * Drags one finger left by [leftDp] and down by [downDp] plus [downSlops] touch slops over message [key] in 10 moves (160ms,
     * inside the long-press time). The slop comes from the test device's view configuration.
     */
    private fun dragOverMessage(leftDp: Float, downDp: Float = 0f, downSlops: Float = 0f, key: String = "u1", items: List<ChatItem> = listOf(
        ChatItem.User("u1", "", "source message", false, sourceSeq = 1))): AppModel {
        val model = model(state(items = items))
        showModel(model)
        rule.onNodeWithTag("reference-message-$key").performTouchInput {
            val start = Offset(width * 0.9f, height * 0.5f)
            val end = start + Offset(-leftDp.dp.toPx(), downDp.dp.toPx() + downSlops * viewConfiguration.touchSlop)
            down(start)
            for (step in 1..10) moveTo(start + (end - start) * (step / 10f))
            up()
        }
        rule.waitForIdle()
        return model
    }

    @Test
    fun leftSwipeJustShortOfTheNewThresholdDoesNotAdd() {
        val model = dragOverMessage(leftDp = 39f)
        rule.runOnIdle { assertTrue(model.ui.value.references.isEmpty()) }
    }

    @Test
    fun leftSwipeJustPastTheNewThresholdAddsBelowThePrevious48Dp() {
        val model = dragOverMessage(leftDp = 43f)
        rule.runOnIdle { assertEquals(listOf(1L), model.ui.value.references.map { it.seq }) }
    }

    @Test
    fun diagonalSwipePastTheTouchSlopDoesNotAdd() {
        val model = dragOverMessage(leftDp = 80f, downSlops = 1.5f)
        rule.runOnIdle { assertTrue(model.ui.value.references.isEmpty()) }
    }

    @Test
    fun verticalListScrollDoesNotAdd() {
        val items = List(12) { ChatItem.User("u${it + 1}", "", "scroll message $it $longText", false, sourceSeq = it + 1L) }
        val model = dragOverMessage(leftDp = 50f, downDp = 200f, key = "u12", items = items)
        rule.runOnIdle { assertTrue(model.ui.value.references.isEmpty()) }
    }

    @Test
    fun referenceOnlyAndSlashTextEnqueueClearDraftWithoutLocalPicker() {
        val frames = mutableListOf<String>()
        val model = model(state(refs.take(1), items = emptyList()), send = { frames.add(it); true })
        showModel(model)
        rule.onNodeWithContentDescription("Send").performClick()
        rule.runOnIdle { assertEquals(1, frames.size); assertTrue(model.ui.value.references.isEmpty()) }
        // Add another stored source through the actual model, then send the slash body unchanged.
        rule.runOnIdle {
            model.handleEnvelope(dev.zigmini.core.parseEnvelope("""{"seq":1,"type":"message.user","conv":"main","data":{"text":"source"}}""")!!)
            model.addReference(1)
        }
        rule.onNodeWithTag("input").performTextReplacement("/new")
        rule.onNodeWithTag("slash-menu").assertDoesNotExist()
        rule.onNodeWithContentDescription("Send").performClick()
        rule.onNodeWithTag("input").assert(SemanticsMatcher.expectValue(SemanticsProperties.EditableText, AnnotatedString("")))
        rule.runOnIdle {
            assertEquals(2, frames.size)
            assertEquals(kotlinx.serialization.json.JsonPrimitive("/new"), dev.zigmini.core.parseEnvelope(frames.last())!!.obj["text"])
            assertTrue(model.ui.value.references.isEmpty())
        }
    }

    @Test
    fun sendingLocksReferenceControlsAndConversationChangeHidesOldTagsAndDraft() {
        var ui by mutableStateOf(state(refs.take(1), items = listOf(sources.first())).copy(sendingImages = true))
        var changed = false
        rule.setContent { ZigTheme { ZigApp(ui, AppActions(addReference = { changed = true }, removeReference = { changed = true })) } }
        assertEquals("no TalkBack reference action while sending", emptyList<String>(), talkBackActions(1))
        rule.onNodeWithTag("reference-remove-1").assertIsNotEnabled()
        rule.onNodeWithTag("reference-message-u1").performTouchInput { swipeLeft() }
        rule.onNodeWithTag("input").performTextReplacement("old draft")
        rule.runOnIdle { assertTrue(!changed); ui = ui.copy(chat = ChatState(conv = "other"), sendingImages = false) }
        rule.onNodeWithTag("composer-reference-1").assertDoesNotExist()
        rule.onNodeWithTag("input").assert(SemanticsMatcher.expectValue(SemanticsProperties.EditableText, AnnotatedString("")))
    }

    @Test
    fun completedBotAndImageOnlyUserHaveSwipeAndTalkBackActionButEmptyAndDeltaBotsDoNot() {
        val image = ChatItem.User("image", "", "", false, listOf("one.png"), sourceSeq = 3)
        val completed = ChatItem.Bot("final", "", "completed reply", false, sourceSeq = 4)
        val empty = ChatItem.Bot("empty", "", "", false, sourceSeq = 5)
        val delta = ChatItem.Bot("delta", "", "streaming reply", true)
        show(state(items = listOf(image, completed, empty, delta)))
        rule.onNodeWithTag("reference-message-image").assertIsDisplayed()
        rule.onNodeWithTag("reference-message-final").assertIsDisplayed()
        assertEquals(listOf("Reference"), talkBackActions(3))
        assertEquals(listOf("Reference"), talkBackActions(4))
        rule.onNodeWithTag("reference-message-empty").assertDoesNotExist()
        rule.onNodeWithTag("reference-action-5").assertDoesNotExist()
        rule.onNodeWithTag("reference-message-delta").assertDoesNotExist()
    }

    /** Improvement 33: no reference button on any message; TalkBack's "참조" action on the header adds the reference. */
    @Test
    fun messagesHaveNoReferenceButtonAndTalkBackActionAdds() {
        val model = model(state())
        showModel(model)
        refs.forEach { rule.onNodeWithTag("reference-add-${it.seq}").assertDoesNotExist() }
        rule.onAllNodesWithText("Reference").assertCountEquals(0)
        rule.onNodeWithTag("reference-action-2").assertTextContains("Zig", substring = true)
        val action = rule.onNodeWithTag("reference-action-2").fetchSemanticsNode().config[SemanticsActions.CustomActions].single()
        rule.runOnIdle { assertTrue(action.action()) }
        rule.runOnIdle { assertEquals(listOf(2L), model.ui.value.references.map { it.seq }) }
        rule.onNodeWithTag("composer-reference-2").assertIsDisplayed()
        rule.onNodeWithTag("composer-reference-2").performScrollTo()
        shoot("message-reference-rows-390")
    }

    @Test
    fun upload413RetainsNativeComposerAndShowsSizeGuidance() {
        val photo = Attachment("photo", Bitmap.createBitmap(4, 4, Bitmap.Config.ARGB_8888).asImageBitmap(),
            byteArrayOf(1), "image/png", "photo.png")
        val model = model(state(refs.take(1)).copy(attachments = listOf(photo)),
            send = { error("rejected upload must not enqueue input.text") },
            upload = { throw GatewayException(413, "http_413") })
        showModel(model)
        rule.onNodeWithTag("input").performTextReplacement("이미지 크기를 줄인 뒤 보낼 초안")
        rule.onNodeWithTag("send-images").performClick()
        rule.waitForIdle()
        rule.onNodeWithTag("input").assertTextContains("이미지 크기를 줄인 뒤 보낼 초안")
        rule.onNodeWithTag("composer-reference-1").assertIsDisplayed()
        rule.onNodeWithText(checkNotNull(model.ui.value.notice)).assertIsDisplayed()
        rule.runOnIdle {
            assertEquals(listOf(photo), model.ui.value.attachments)
            assertEquals(refs.take(1), model.ui.value.references)
            assertTrue(!model.ui.value.sendingImages && !model.ui.value.busy)
        }
        shoot("message-reference-upload-413-390")
    }

    @Test
    fun asyncImageEnqueueDoesNotClearTextTypedAfterUploadStarted() {
        val photo = Attachment("photo", Bitmap.createBitmap(4, 4, Bitmap.Config.ARGB_8888).asImageBitmap(), byteArrayOf(1), "image/png", "photo.png")
        var callback: (() -> Unit)? = null
        show(state(refs.take(1), items = emptyList()).copy(attachments = listOf(photo)),
            AppActions(sendWithImages = { text, onSent ->
                assertEquals("upload draft", text)
                callback = onSent
            }))
        rule.onNodeWithTag("input").performTextReplacement("upload draft")
        rule.onNodeWithTag("send-images").performClick()
        rule.onNodeWithTag("input").performTextReplacement("next draft")
        rule.runOnIdle { checkNotNull(callback).invoke() }
        rule.onNodeWithTag("input").assertTextContains("next draft")
    }
}
