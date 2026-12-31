package dev.zigmini.app

import android.content.ClipboardManager
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import androidx.activity.ComponentActivity
import androidx.compose.foundation.text.selection.LocalTextClassifierCoroutineContext
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.semantics.SemanticsNode
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.SemanticsNodeInteraction
import androidx.compose.ui.test.hasAnyAncestor
import androidx.compose.ui.test.hasTestTag
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.longClick
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.TextLayoutResult
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.Density
import androidx.compose.ui.unit.TextUnit
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.unit.toSize
import dev.zigmini.app.ui.AppActions
import dev.zigmini.app.ui.ImageLoader
import dev.zigmini.app.ui.LocalImageLoader
import dev.zigmini.app.ui.ThemeChoice
import dev.zigmini.app.ui.WorkDetailView
import dev.zigmini.app.ui.ZigApp
import dev.zigmini.app.ui.ZigTheme
import dev.zigmini.core.ChatItem
import dev.zigmini.core.ChatState
import dev.zigmini.core.DecisionsPage
import dev.zigmini.core.GatewaySocket
import dev.zigmini.core.Outbox
import dev.zigmini.core.OutboxEntry
import dev.zigmini.core.OutboxState
import dev.zigmini.core.WorkChatState
import dev.zigmini.core.WorkItemKind
import dev.zigmini.core.WorkItemState
import dev.zigmini.core.WorkSendFailure
import dev.zigmini.core.WorkSendResult
import dev.zigmini.core.WorkStatus
import dev.zigmini.core.WorkStatusItem
import dev.zigmini.core.frameOf
import dev.zigmini.core.nextToSend
import dev.zigmini.core.parseEnvelope
import dev.zigmini.core.retried
import kotlinx.coroutines.Dispatchers
import kotlinx.serialization.json.JsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import java.io.File
import java.time.Instant

private const val WORK = "6e0f1a2b-0000-4000-8000-000000000001"

/** Longer than the widest bubble (560dp), so it scrolls sideways on every screen. */
private const val CODE = "bun run check --only android --report build/report.txt --with-a-long-option one --and-one-more-option two"
private const val LONG_CELL = "화면을 다시 그리고 좁은 폰과 펼친 폰에서 모두 읽어 봅니다"
private const val SAMPLE = "# 할 일\n\n- **먼저** `bun test` 실행\n- 그다음 정리\n\n```sh\n$CODE\n```\n\n" +
    "| 이름 | 하는 일 | 확인 | 메모 |\n|---|---|---|---|\n| 웹 | $LONG_CELL | $LONG_CELL. | $LONG_CELL! |\n\n마지막 줄\n그 아래 줄"
private const val OPENING = "할 일\n\n• 먼저 bun test 실행\n• 그다음 정리\n"
private const val ENDING = "\n마지막 줄\n그 아래 줄"
private val SHOWN = listOf(OPENING, CODE, "이름", "하는 일", "확인", "메모", "웹", LONG_CELL, "$LONG_CELL.", "$LONG_CELL!", ENDING)

/** My own message as Markdown, in the chat and in the conversation of a work: the marks, the room it takes, and what a copy gives. */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], qualifiers = "w390dp-h844dp-xhdpi", shadows = [ChatCopyTest.NoMagnifierPopup::class])
class MyBubbleMarkdownScreenTest {
    @get:Rule val rule = createAndroidComposeRule<ComponentActivity>()

    private var state by mutableStateOf(UiState())
    private var theme by mutableStateOf(ThemeChoice.Light)
    private val loaded = mutableListOf<String>()

    private fun mine(text: String, id: Long = 1) = ChatItem.User("u$id", "2026-12-30T01:10:00.000Z", text, false, sourceSeq = id)

    private fun entry(id: String, text: String, state: OutboxState) = OutboxEntry(id, "main", text, emptyList(), emptyList(), null, 1_767_057_060_000, state)

    private fun chat(vararg items: ChatItem, outbox: List<OutboxEntry> = emptyList()) = UiState(
        screen = Screen.Chat, serverUrl = "http://127.0.0.1:8701", connection = GatewaySocket.State.OPEN,
        chat = ChatState(items = items.toList(), omo = "ready"), outbox = Outbox(outbox),
    )

    private fun show(first: UiState, fontScale: Float = 1f) {
        state = first
        val photo = Bitmap.createBitmap(40, 20, Bitmap.Config.ARGB_8888).apply { eraseColor(Color.GREEN) }.asImageBitmap()
        rule.setContent {
            CompositionLocalProvider(
                LocalTextClassifierCoroutineContext provides Dispatchers.Unconfined,
                LocalDensity provides Density(LocalDensity.current.density, fontScale),
                LocalImageLoader provides ImageLoader { loaded += it; photo },
            ) { ZigTheme(theme) { ZigApp(state, AppActions(), keyboardOpen = false) } }
        }
        rule.waitForIdle()
    }

    private fun page(rows: String = ""): WorkChatState<Attachment> {
        val at = Instant.now().toString()
        return WorkChatState<Attachment>().opened(WORK).accepted(parseEnvelope(
            """{"conv":"work:$WORK","type":"work.chat.page","data":{"workId":"$WORK","rows":[$rows],"before":null,"live":null,"work":{"id":"$WORK","title":"사진 정리","state":"running",
            "ended":false,"answering":false,"canWrite":true,"refusal":null,"clearable":false,"updatedAt":"$at"}}}""",
        )!!)
    }

    private fun work(chat: WorkChatState<Attachment>) = UiState(
        screen = Screen.Chat, page = AppPage.Work, connection = GatewaySocket.State.OPEN, chat = ChatState(omo = "ready"),
        workStatus = WorkStatus(1, listOf(WorkStatusItem(WorkItemKind.Work, WORK, "main", "사진 정리", WorkItemState.Running, Instant.now().toString()))),
        workTalks = true, talk = WorkTalk(chat), workDetail = WorkDetailView(WORK),
    )

    private fun storedInWork(text: String) = page("""{"id":"u","at":"${Instant.now()}","type":"user","text":${JsonPrimitive(text)},"images":[],"delivery":"sent"}""")

    private fun waitingInWork(text: String) = page().let { it.drafted(it.draft.copy(text = text)).sent("m1", Instant.now().toString(), reopen = false) }

    private fun shoot(name: String) {
        for (choice in listOf(ThemeChoice.Light, ThemeChoice.Dark)) {
            theme = choice
            rule.waitForIdle()
            val view = rule.activity.window.decorView
            val bitmap = Bitmap.createBitmap(view.width, view.height, Bitmap.Config.ARGB_8888)
            view.draw(Canvas(bitmap))
            val file = File("build/screenshots").apply { mkdirs() }.resolve("my-bubble-${choice.name.lowercase()}-$name.png")
            file.outputStream().use { bitmap.compress(Bitmap.CompressFormat.PNG, 100, it) }
        }
    }

    private fun layoutOf(node: SemanticsNodeInteraction): TextLayoutResult {
        val layouts = mutableListOf<TextLayoutResult>()
        checkNotNull(node.fetchSemanticsNode().config[SemanticsActions.GetTextLayoutResult].action).invoke(layouts)
        return layouts.single()
    }

    /** How one text looks: its words, its bold and code, and its size. */
    private data class Look(val text: String, val spans: List<AnnotatedString.Range<SpanStyle>>, val size: TextUnit, val line: TextUnit, val weight: FontWeight?)

    /** The looks of the sample inside the node [container]; a text that still has its marks is not found. */
    private fun looksIn(container: String): List<Look> = SHOWN.map { text ->
        val input = layoutOf(rule.onNode(hasText(text) and hasAnyAncestor(hasTestTag(container)), useUnmergedTree = true)).layoutInput
        Look(input.text.text, input.text.spanStyles, input.style.fontSize, input.style.lineHeight, input.style.fontWeight)
    }

    private fun guardMarks(looks: List<Look>) {
        val opening = looks.first()
        fun wordsWith(style: (SpanStyle) -> Boolean) = opening.spans.filter { style(it.item) }.map { opening.text.substring(it.start, it.end) }
        assertEquals("the heading and the bold words", listOf("할 일", "먼저"), wordsWith { it.fontWeight == FontWeight.Bold })
        assertEquals(listOf("bun test"), wordsWith { it.fontFamily == FontFamily.Monospace })
        assertTrue("a heading is no bigger than the text", opening.size == 15.sp && opening.spans.all { it.item.fontSize == TextUnit.Unspecified })
    }

    @Test
    @Config(qualifiers = "w390dp-h4000dp-xhdpi")
    fun aMessageLooksTheSameWhileItWaitsWhenItFailedAndWhenItIsStored() {
        show(chat(mine(SAMPLE), outbox = listOf(entry("s", SAMPLE, OutboxState.Sending), entry("f", SAMPLE, OutboxState.Failed))))
        val stored = looksIn("reference-message-u1")
        guardMarks(stored)
        assertEquals("while it goes out", stored, looksIn("outbox-s"))
        assertEquals("when it did not arrive", stored, looksIn("outbox-f"))
        rule.runOnIdle { state = work(storedInWork(SAMPLE)) }
        assertEquals("in the conversation of a work", stored, looksIn("work-talk-rows"))
        rule.runOnIdle { state = work(waitingInWork(SAMPLE)) }
        assertEquals("on its way to the work", stored, looksIn("work-talk-rows"))
        rule.runOnIdle { state = work(waitingInWork(SAMPLE).answered("m1", WorkSendResult.Failed(WorkSendFailure.Network))) }
        rule.onNodeWithTag("work-talk-failed", useUnmergedTree = true).assertExists()
        assertEquals("when the work did not get it", stored, looksIn("work-talk-rows"))
    }

    @Test
    @Config(qualifiers = "w390dp-h4000dp-xhdpi")
    fun whatIsNoMarkStaysAsTyped() {
        val texts = listOf("<div>", "~/경로", "2~15", "a_b_c", "#953", "1.2.0", "* 표", "네~~그래요~~", "![중요](메모)", "![x](javascript:alert(1))")
        show(chat(*texts.mapIndexed { index, text -> mine(text, index + 1L) }.toTypedArray()))
        for (text in texts) rule.onNodeWithText(text).assertExists()
    }

    @Test
    fun aPictureStandsBetweenItsLines() {
        show(chat(mine("앞 글\n\n![사진](https://example.com/a.png)\n\n뒤 글")))
        rule.onNodeWithTag("chat-image", useUnmergedTree = true).assertExists()
        assertEquals(listOf("https://example.com/a.png"), loaded.distinct())
        val before = placeOf(rule.onNodeWithText("앞 글\n", useUnmergedTree = true))
        val after = placeOf(rule.onNodeWithText("\n뒤 글", useUnmergedTree = true))
        val picture = placeOf(rule.onNodeWithTag("chat-image", useUnmergedTree = true))
        assertTrue("$before $picture $after", before.bottom <= picture.top && picture.bottom <= after.top)
    }

    /** Where a node lies and how big it is, also where a parent cuts it off. */
    private fun SemanticsNode.place() = Rect(positionInRoot, size.toSize())

    private fun placeOf(node: SemanticsNodeInteraction) = node.fetchSemanticsNode().place()

    private fun tagged(tag: String) = rule.onNodeWithTag(tag, useUnmergedTree = true)

    private fun guardRoom(list: String) {
        val bubble = placeOf(tagged("my-bubble"))
        val page = placeOf(tagged(list))
        assertTrue("the bubble $bubble is on the page $page", bubble.left >= page.left && bubble.right <= page.right)
        val inBubble = hasAnyAncestor(hasTestTag("my-bubble"))
        val texts = rule.onAllNodes(inBubble and SemanticsMatcher.keyIsDefined(SemanticsProperties.Text) and !hasAnyAncestor(hasTestTag("md-table")), useUnmergedTree = true)
            .fetchSemanticsNodes()
        assertTrue(texts.size >= 3)
        for (node in texts + tagged("md-table").fetchSemanticsNode()) {
            val place = node.place()
            assertTrue("$place stays in the bubble $bubble", place.left >= bubble.left && place.right <= bubble.right)
        }
        for (tag in listOf("md-code", "md-table")) {
            val range = tagged(tag).fetchSemanticsNode().config[SemanticsProperties.HorizontalScrollAxisRange]
            assertTrue("$tag scrolls sideways", range.maxValue() > 0f)
        }
        assertEquals("code does not wrap", 1, layoutOf(tagged("md-code")).lineCount)
    }

    private fun guardRoomInTheChat(name: String, fontScale: Float = 1f) {
        show(chat(mine(SAMPLE)), fontScale)
        shoot(name)
        guardRoom("messages")
    }

    @Test
    @Config(qualifiers = "w344dp-h1000dp-xhdpi")
    fun nothingLeavesTheBubbleOnANarrowPhone() = guardRoomInTheChat("w344")

    @Test
    @Config(qualifiers = "w884dp-h1104dp-xhdpi")
    fun nothingLeavesTheBubbleOnAnUnfoldedPhone() = guardRoomInTheChat("w884")

    @Test
    @Config(qualifiers = "w344dp-h1800dp-xhdpi")
    fun nothingLeavesTheBubbleWithLettersTwiceAsBig() = guardRoomInTheChat("font2", fontScale = 2f)

    @Test
    @Config(qualifiers = "w344dp-h1000dp-xhdpi")
    fun nothingLeavesTheBubbleInTheConversationOfAWork() {
        show(work(storedInWork(SAMPLE)))
        shoot("work")
        guardRoom("work-talk-rows")
    }

    @Test
    fun aSmallBlockDoesNotWidenTheBubble() {
        show(chat(mine("```\na\n```\n\n| a | b |\n| - | - |\n| 1 | 2 |\n\n> c")))
        val width = placeOf(tagged("my-bubble")).width / rule.density.density
        assertTrue("the bubble is only as wide as its words: ${width}dp", width < 180f)
    }

    private fun clipboardText(): String? = rule.activity.getSystemService(ClipboardManager::class.java).primaryClip?.getItemAt(0)?.text?.toString()

    /** A long press on the first letter of [first] that is dragged behind the last letter of [last]. */
    private fun selectFrom(first: String, last: String) {
        val (from, to) = listOf(first, last).map { rule.onNodeWithText(it, useUnmergedTree = true) }
        val start = placeOf(from).topLeft + layoutOf(from).getBoundingBox(0).center
        val end = placeOf(to).topLeft + layoutOf(to).getBoundingBox(last.lastIndex).let { Offset(it.right + 6f, it.center.y) }
        rule.onRoot().performTouchInput {
            down(start)
            advanceEventTime(viewConfiguration.longPressTimeoutMillis + 100)
            for (step in 1..10) moveTo(start + (end - start) * (step / 10f))
            up()
        }
        rule.waitForIdle()
    }

    @Test
    fun aSelectionOfAllTheWordsCopiesWhatITypedAndAPartOnlyItsWords() {
        val typed = "# alpha\n- **beta** gamma\n\nlast words"
        val shown = "alpha\n• beta gamma\n\nlast words"
        show(chat(mine(typed)))
        val node = rule.onNodeWithText(shown)
        val beta = layoutOf(node).getBoundingBox(shown.indexOf("beta") + 1).center
        node.performTouchInput { longClick(beta) }
        rule.waitForIdle()
        assertEquals("beta", clipboardText())
        selectFrom(shown, shown)
        assertEquals(typed, clipboardText())
    }

    @Test
    fun aSelectionOverATableCopiesWhatITyped() {
        val typed = "alpha **beta**\n\n| one | two |\n| - | - |\n| three | four |\n\nlast words"
        show(chat(mine(typed)))
        selectFrom("alpha beta\n", "\nlast words")
        assertEquals(typed, clipboardText())
    }

    @Test
    fun theButtonOfACodeBlockCopiesOnlyTheCode() {
        show(chat(mine("```\nx = 1\n```")))
        tagged("md-copy-code").performClick()
        rule.waitForIdle()
        assertEquals("x = 1", clipboardText())
    }

    @Test
    fun aReferenceKeepsTheTypedText() {
        val typed = "# 할 일\n**하나** 정리"
        val model = AppModel(rule.activity.application, AppModelTestHooks(initialState = chat(mine(typed)), decisions = { _, _ -> DecisionsPage() }, answerDecision = { _, _ -> null }))
        rule.setContent {
            val ui by model.ui.collectAsState()
            ZigTheme { ZigApp(ui, AppActions(addReference = model::addReference), keyboardOpen = false) }
        }
        rule.onNodeWithText("할 일\n하나 정리").assertExists()
        rule.onNodeWithTag("reference-message-u1").performTouchInput {
            val start = Offset(width * 0.9f, height * 0.5f)
            down(start)
            for (step in 1..10) moveTo(start - Offset(60.dp.toPx() * step / 10f, 0f))
            up()
        }
        rule.waitForIdle()
        rule.runOnIdle { assertEquals(listOf(typed), model.ui.value.references.map { it.text }) }
    }

    @Test
    fun aSecondSendKeepsTheTypedText() {
        val typed = "# 할 일\n**하나** 정리"
        val frames = mutableListOf<String>()
        state = chat(mine("먼저 보낸 글"), outbox = listOf(entry("f", typed, OutboxState.Failed)))
        val again = { id: String ->
            val next = state.outbox.retried(id)
            frames += next.frameOf(checkNotNull(next.nextToSend()))
            state = state.copy(outbox = next)
        }
        rule.setContent { ZigTheme { ZigApp(state, AppActions(resendText = again), keyboardOpen = false) } }
        rule.onNodeWithText("할 일\n하나 정리").assertExists()
        rule.onNodeWithTag("outbox-resend-f").performClick()
        rule.runOnIdle { assertTrue("$frames", JsonPrimitive(typed).toString() in frames.single()) }
        rule.onNodeWithText("할 일\n하나 정리").assertExists()
    }
}
