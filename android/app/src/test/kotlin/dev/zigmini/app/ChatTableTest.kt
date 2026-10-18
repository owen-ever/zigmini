package dev.zigmini.app

import android.content.ClipboardManager
import android.graphics.Bitmap
import android.graphics.Canvas
import androidx.activity.ComponentActivity
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.layout.findRootCoordinates
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.semantics.SemanticsNode
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.test.SemanticsNodeInteraction
import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertIsNotDisplayed
import androidx.compose.ui.test.getBoundsInRoot
import androidx.compose.ui.test.hasAnyDescendant
import androidx.compose.ui.test.hasTestTag
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.longClick
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.performScrollToNode
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.test.swipeDown
import androidx.compose.ui.text.TextLayoutResult
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.height
import androidx.compose.ui.unit.width
import dev.zigmini.app.ui.AppActions
import dev.zigmini.app.ui.ZigApp
import dev.zigmini.app.ui.ZigTheme
import dev.zigmini.core.ChatState
import dev.zigmini.core.GatewaySocket
import dev.zigmini.core.parseEnvelope
import kotlinx.serialization.json.JsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import org.robolectric.shadows.ShadowToast
import java.io.File

/**
 * Markdown tables in zigmini answers on the real chat route (DESIGN.md 5, MarkdownTable): cells against literal text,
 * alignment, column and row geometry, sideways scrolling inside the answer, and selection with auto-copy across cells.
 * Screenshots go to build/screenshots like ScreensTest's.
 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], qualifiers = "w390dp-h844dp-xxhdpi", shadows = [ChatCopyTest.NoMagnifierPopup::class])
class ChatTableTest {
    @get:Rule val rule = createAndroidComposeRule<ComponentActivity>()

    private var ids = 0
    private val references = mutableListOf<Long>()

    private fun env(type: String, data: String) =
        parseEnvelope("""{"v":1,"id":"e${ids++}","seq":$ids,"ts":"2026-10-05T06:10:00.000Z","conv":"main","type":"$type","data":$data}""")!!

    private fun user(text: String) = env("message.user", """{"text":${JsonPrimitive(text)},"trust":"owner"}""")

    private fun answer(text: String) = env("message.final", """{"itemId":"m$ids","text":${JsonPrimitive(text)}}""")

    private fun show(vararg answers: String, filler: Int = 0) {
        val history = (1..filler).flatMap { listOf(user("질문 $it"), answer("답변 $it")) } +
            answers.flatMap { listOf(user("표로 정리해 줘"), answer(it)) }
        val state = UiState(screen = Screen.Chat, connection = GatewaySocket.State.OPEN, chat = ChatState(omo = "ready").withHistory(history))
        rule.setContent { ZigTheme { ZigApp(state, AppActions(addReference = { references.add(it) })) } }
        rule.waitForIdle()
    }

    private fun shoot(name: String) {
        rule.waitForIdle()
        val view = rule.activity.window.decorView
        val bitmap = Bitmap.createBitmap(view.width, view.height, Bitmap.Config.ARGB_8888)
        view.draw(Canvas(bitmap))
        val dir = File("build/screenshots").apply { mkdirs() }
        File(dir, "$name.png").outputStream().use { bitmap.compress(Bitmap.CompressFormat.PNG, 100, it) }
    }

    private fun clipboardText(): String? =
        rule.activity.getSystemService(ClipboardManager::class.java).primaryClip?.getItemAt(0)?.text?.toString()

    private fun textLayout(node: SemanticsNodeInteraction): TextLayoutResult {
        val layouts = mutableListOf<TextLayoutResult>()
        checkNotNull(node.fetchSemanticsNode().config[SemanticsActions.GetTextLayoutResult].action).invoke(layouts)
        return layouts.single()
    }

    private fun SemanticsNode.laidOutBounds(): Rect {
        val coordinates = layoutInfo.coordinates
        return coordinates.findRootCoordinates().localBoundingBoxOf(coordinates, clipBounds = false)
    }

    private fun scrollRange(table: SemanticsNodeInteraction) = table.fetchSemanticsNode().config[SemanticsProperties.HorizontalScrollAxisRange]

    /**
     * Drags the table viewport to its last column: a slow drag past the scroll range that stops, waits and only then lifts,
     * so the end position is the range's end and not a fling's. Returns the range's end.
     */
    private fun dragToEnd(table: SemanticsNodeInteraction): Float {
        val max = scrollRange(table).maxValue()
        table.performTouchInput {
            val travel = max + viewConfiguration.touchSlop + 40f
            // Keep the start clear of the chat's floating navigation controls on the right.
            down(Offset(width / 2f, height / 2f))
            for (step in 1..12) {
                advanceEventTime(16)
                moveTo(Offset(width / 2f - travel * step / 12, height / 2f))
            }
            advanceEventTime(400)
            up()
        }
        rule.waitForIdle()
        return max
    }

    private val koreanTable = """
        배포 현황입니다.

        | 항목 | 상태 | 완료 시각 |
        |:-----|:----:|-----:|
        | 게이트웨이 | 완료 | 09:10 |
        | 앱 | **진행 중** | `beta.9` |

        파이프 a | b 는 표가 아닙니다.
    """.trimIndent()

    private val wideTable = """
        단계별 진행 상황입니다.

        | 단계 | 담당 | 상태 | 설명 | 시작 | 종료 |
        |---|---|---|---|---|---|
        | 1 | 게이트웨이 | 완료 | 컨테이너를 다시 올리고 헬스체크까지 확인한 뒤 브리지를 다시 시작했습니다. | 09:00 | 09:12 |
        | 2 | 안드로이드 | 진행 중 | 표 렌더링과 가로 스크롤을 넣는 중입니다. | 09:20 | - |
    """.trimIndent()

    private val fencedAndEscaped = """
        코드 안의 표는 그대로입니다.
        ```
        | 코드 | 안 |
        | --- | --- |
        ```
        | 머리만 | 있음 |
        | 열 | 값 |
        | --- | --- |
        | 파이프 \| 기호 | ok |
        | 하나만 |
        | 과잉 | 셀 | 추가 |
        끝.
    """.trimIndent()

    private val asciiTable = "Intro words here.\n\n| name | note |\n| --- | --- |\n| alpha beta | gamma delta |\n| epsilon | zeta |"

    @Test
    fun aMarkdownTableRendersAsAlignedCellsAndPipeTextStaysText() {
        show(koreanTable)
        rule.onAllNodesWithTag("md-table").assertCountEquals(1)
        rule.onNodeWithText("배포 현황입니다.").assertIsDisplayed()
        rule.onNodeWithText("파이프 a | b 는 표가 아닙니다.").assertIsDisplayed()
        val header = rule.onAllNodesWithTag("md-table-header").assertCountEquals(3)
        val cells = rule.onAllNodesWithTag("md-table-cell").assertCountEquals(6)
        for (text in listOf("항목", "상태", "완료 시각", "게이트웨이", "완료", "09:10", "앱", "진행 중", "beta.9")) rule.onNodeWithText(text).assertIsDisplayed()
        assertEquals("a three-column table fits the body at 390dp", 0f, scrollRange(rule.onNodeWithTag("md-table")).maxValue(), 0f)
        val rows = (header.fetchSemanticsNodes() + cells.fetchSemanticsNodes()).map { it.laidOutBounds() }.chunked(3)
        assertEquals(3, rows.size)
        for (row in rows) assertEquals("a row's cells start on one line: $row", 1, row.map { it.top }.toSet().size)
        for (c in 0 until 3) {
            assertEquals("column $c shares its left edge", 1, rows.map { it[c].left }.toSet().size)
            assertEquals("column $c shares its right edge", 1, rows.map { it[c].right }.toSet().size)
        }
        for (r in 1 until rows.size) assertTrue("row $r starts where row ${r - 1} ends", rows[r][0].top >= rows[r - 1].maxOf { it.bottom })
        val start = textLayout(rule.onNodeWithText("게이트웨이"))
        assertEquals("start-aligned text begins at the cell's text edge", 0f, start.getLineLeft(0), 1.5f)
        val center = textLayout(rule.onNodeWithText("완료"))
        assertTrue("centered text has room on its left", center.getLineLeft(0) > 2f)
        assertEquals("centered text has equal room on both sides", center.getLineLeft(0), center.size.width - center.getLineRight(0), 2f)
        val end = textLayout(rule.onNodeWithText("09:10"))
        assertTrue("end-aligned text has room on its left", end.getLineLeft(0) > 2f)
        assertEquals("end-aligned text ends at the cell's text edge", end.size.width.toFloat(), end.getLineRight(0), 1.5f)
        shoot("chat-table")
    }

    @Test
    fun aWideTableScrollsSidewaysInsideTheAnswerWithoutWideningTheChat() {
        show(wideTable, filler = 12)
        val messages = rule.onNodeWithTag("messages").getBoundsInRoot()
        val table = rule.onNodeWithTag("md-table")
        val viewport = table.getBoundsInRoot()
        assertTrue("the table viewport ($viewport) stays inside the chat list ($messages)", viewport.left >= messages.left && viewport.right <= messages.right)
        val gridWidth = rule.onNodeWithTag("md-table-grid").fetchSemanticsNode().size.width
        val viewportWidth = table.fetchSemanticsNode().size.width
        assertTrue("the grid ($gridWidth px) is wider than its viewport ($viewportWidth px)", gridWidth > viewportWidth)
        val range = scrollRange(table)
        assertEquals(0f, range.value(), 0f)
        assertTrue("the table has somewhere to scroll", range.maxValue() > 0f)
        val long = rule.onNodeWithText("컨테이너를", substring = true)
        val cap = with(rule.density) { 220.dp.roundToPx() }
        assertTrue("the long cell is no wider than the 220dp cap", long.fetchSemanticsNode().size.width <= cap)
        assertTrue("the long cell wraps inside its column", textLayout(long).lineCount > 1)
        rule.onNodeWithText("종료").assertIsNotDisplayed()
        val introTop = rule.onNodeWithText("단계별 진행 상황입니다.").getBoundsInRoot().top
        shoot("chat-table-wide")
        val max = dragToEnd(table)
        assertEquals("scrolled to the last column", max, scrollRange(table).value(), 1f)
        rule.onNodeWithText("종료").assertIsDisplayed()
        rule.onNodeWithText("단계").assertIsNotDisplayed()
        assertEquals("a sideways drag does not move the chat list", introTop, rule.onNodeWithText("단계별 진행 상황입니다.").getBoundsInRoot().top)
        assertNull("a sideways drag copies nothing", clipboardText())
        assertEquals(0, ShadowToast.shownToastCount())
        shoot("chat-table-wide-scrolled")
        table.performTouchInput { swipeDown(startY = centerY, endY = centerY + 200f, durationMillis = 800) }
        rule.waitForIdle()
        assertTrue("a vertical drag on the table scrolls the chat list", rule.onNodeWithText("단계별 진행 상황입니다.").getBoundsInRoot().top > introTop)
        assertEquals("the vertical drag leaves the table where it was", max, scrollRange(table).value(), 1f)
        assertNull(clipboardText())
        assertTrue("table horizontal and vertical scrolling add no references", references.isEmpty())
    }

    @Test
    @Config(qualifiers = "w320dp-h640dp-xxhdpi")
    fun tablesStayInsideTheNarrowestPhoneAndTheWideOneStillScrolls() {
        show(koreanTable, wideTable)
        val list = rule.onNodeWithTag("messages")
        val messages = list.getBoundsInRoot()
        val korean = hasTestTag("md-table") and hasAnyDescendant(hasText("항목"))
        val wide = hasTestTag("md-table") and hasAnyDescendant(hasText("단계"))
        for (matcher in listOf(korean, wide)) {
            list.performScrollToNode(matcher)
            val viewport = rule.onNode(matcher).getBoundsInRoot()
            assertTrue("the table viewport ($viewport) stays inside the chat list ($messages)", viewport.left >= messages.left && viewport.right <= messages.right)
        }
        list.performScrollToNode(wide)
        val table = rule.onNode(wide)
        assertTrue("the wide table scrolls on the narrow phone", scrollRange(table).maxValue() > 0f)
        rule.onNodeWithText("종료").assertIsNotDisplayed()
        shoot("chat-table-narrow")
        val max = dragToEnd(table)
        assertEquals(max, scrollRange(table).value(), 1f)
        rule.onNodeWithText("종료").assertIsDisplayed()
        shoot("chat-table-narrow-scrolled")
    }

    @Test
    fun fencedTablesHeaderOnlyLinesAndEscapedPipesStayExact() {
        show(fencedAndEscaped)
        rule.onAllNodesWithTag("md-table").assertCountEquals(1)
        rule.onAllNodesWithTag("md-table-header").assertCountEquals(2)
        rule.onAllNodesWithTag("md-table-cell").assertCountEquals(6)
        rule.onNodeWithText("파이프 | 기호").assertIsDisplayed()
        rule.onNodeWithText("하나만").assertIsDisplayed()
        rule.onAllNodesWithText("추가").assertCountEquals(0)
        rule.onAllNodesWithText("코드").assertCountEquals(0)
        rule.onAllNodesWithText("머리만").assertCountEquals(0)
        rule.onNodeWithText("| 코드 | 안 |", substring = true).assertIsDisplayed()
        rule.onNodeWithText("| --- | --- |", substring = true).assertIsDisplayed()
        rule.onNodeWithText("| 머리만 | 있음 |", substring = true).assertIsDisplayed()
        rule.onNodeWithText("끝.").assertIsDisplayed()
        shoot("chat-table-fence")
    }

    @Test
    fun streamingCursorDoesNotBecomeATableCellAndDisappearsWhenTheAnswerFinishes() {
        val text = "| name | note |\n| --- | --- |\n| alpha | beta |"
        var chat by mutableStateOf(ChatState(omo = "ready").apply(env("message.delta", """{"itemId":"live","delta":${JsonPrimitive(text)}}""")))
        rule.setContent { ZigTheme { ZigApp(UiState(screen = Screen.Chat, connection = GatewaySocket.State.OPEN, chat = chat), AppActions()) } }
        rule.onNodeWithText("beta").assertIsDisplayed()
        rule.onNodeWithText(" ▍").assertIsDisplayed()
        rule.onAllNodesWithTag("md-table-cell").assertCountEquals(2)
        shoot("chat-table-streaming")
        rule.runOnIdle { chat = chat.apply(env("message.final", """{"itemId":"live","text":${JsonPrimitive(text)}}""")) }
        rule.onNodeWithText(" ▍").assertDoesNotExist()
        rule.onNodeWithText("beta").assertIsDisplayed()
    }

    @Test
    fun longPressOnATableCellCopiesItsWordAndSaysSo() {
        show(asciiTable)
        rule.onNodeWithText("alpha beta").performTouchInput { longClick(Offset(8.dp.toPx() + 4f, height / 2f)) }
        rule.waitForIdle()
        assertEquals("alpha", clipboardText())
        assertEquals("Android 13+ shows only its own notice (bug 84)", 0, ShadowToast.shownToastCount())
        assertTrue("table selection adds no reference", references.isEmpty())
    }

    @Test
    fun dragSelectingFromTheIntroIntoTheTableCopiesTheTextAndTheCellsWhenTheFingerLifts() {
        show(asciiTable)
        assertNull(clipboardText())
        val intro = rule.onNodeWithText("Intro words here.").getBoundsInRoot()
        val cell = rule.onNodeWithText("gamma delta").getBoundsInRoot()
        val (start, end) = with(rule.density) {
            Offset(intro.left.toPx() + 4f, (intro.top + intro.height / 2).toPx()) to
                Offset((cell.left + cell.width / 2).toPx(), (cell.top + cell.height / 2).toPx())
        }
        rule.onRoot().performTouchInput {
            down(start)
            advanceEventTime(viewConfiguration.longPressTimeoutMillis + 100)
            for (step in 1..10) moveTo(start + (end - start) * (step / 10f))
            up()
        }
        rule.waitForIdle()
        val copied = clipboardText()
        assertTrue(
            "copied <$copied> runs from the intro through the header into the second row",
            copied != null && copied.startsWith("Intro words here.") && copied.contains("alpha beta") && copied.contains("gamma"),
        )
        assertEquals("Android 13+ shows only its own notice (bug 84)", 0, ShadowToast.shownToastCount())
        assertTrue("selection through the table adds no reference", references.isEmpty())
    }

    @Test
    fun dragSelectingAcrossTwoCellsCopiesBothWhenTheFingerLifts() {
        show(asciiTable)
        val first = rule.onNodeWithText("alpha beta").getBoundsInRoot()
        val second = rule.onNodeWithText("gamma delta").getBoundsInRoot()
        val (start, end) = with(rule.density) {
            Offset((first.left + 8.dp).toPx() + 4f, (first.top + first.height / 2).toPx()) to
                Offset((second.left + second.width / 2).toPx(), (second.top + second.height / 2).toPx())
        }
        rule.onRoot().performTouchInput {
            down(start)
            advanceEventTime(viewConfiguration.longPressTimeoutMillis + 100)
            for (step in 1..10) moveTo(start + (end - start) * (step / 10f))
            up()
        }
        rule.waitForIdle()
        val copied = clipboardText()
        assertTrue("copied <$copied> starts in the first cell and reaches the second", copied != null && copied.startsWith("alpha beta") && copied.contains("gamma"))
        assertEquals("Android 13+ shows only its own notice (bug 84)", 0, ShadowToast.shownToastCount())
        assertTrue("selection across cells adds no reference", references.isEmpty())
    }
}
