package dev.zigmini.app

import android.graphics.Bitmap
import android.graphics.Canvas
import androidx.activity.ComponentActivity
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.width
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.MonotonicFrameClock
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshots.Snapshot
import androidx.compose.ui.ExperimentalComposeUiApi
import androidx.compose.ui.Modifier
import androidx.compose.ui.MotionDurationScale
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.input.InputMode
import androidx.compose.ui.input.InputModeManager
import androidx.compose.ui.input.key.Key
import androidx.compose.ui.platform.LocalInputModeManager
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.test.ExperimentalTestApi
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.assertTextEquals
import androidx.compose.ui.test.click
import androidx.compose.ui.test.hasAnyAncestor
import androidx.compose.ui.test.hasTestTag
import androidx.compose.ui.test.isFocused
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.longClick
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performKeyInput
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.test.pressKey
import androidx.compose.ui.test.requestFocus
import androidx.compose.ui.text.TextLayoutResult
import androidx.compose.ui.unit.dp
import dev.zigmini.app.ui.AppActions
import dev.zigmini.app.ui.WorkStatusPanel
import dev.zigmini.app.ui.ZigApp
import dev.zigmini.app.ui.ZigCrew
import dev.zigmini.app.ui.ZigTheme
import dev.zigmini.app.ui.geometry
import dev.zigmini.app.ui.runFigures
import dev.zigmini.core.ChildWorkModel
import dev.zigmini.core.HeavyUse
import dev.zigmini.core.HeavyWorkStatus
import dev.zigmini.core.WorkItemKind
import dev.zigmini.core.WorkItemState
import dev.zigmini.core.WorkModel
import dev.zigmini.core.WorkStatus
import dev.zigmini.core.WorkStatusItem
import kotlinx.coroutines.withContext
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import java.time.Instant

/**
 * The figures of the work status drawing on the screen: the dotted Zig, the minis in the cards and the bolts on the links. What is drawn
 * has no node of its own, so the tests look for the colour of the bolt in the picture of the screen, on the test's clock.
 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], qualifiers = "w390dp-h844dp-xxhdpi")
class WorkStatusFiguresTest {
    private val motionScale = object : MotionDurationScale { override var scaleFactor = 1f }
    @OptIn(ExperimentalTestApi::class)
    @get:Rule val rule = createAndroidComposeRule<ComponentActivity>(effectContext = motionScale)

    private var status by mutableStateOf<WorkStatus?>(null)
    private var rev = 0L
    private val now = Instant.now()

    private fun work(id: String, state: WorkItemState, title: String = "문서 번역") =
        WorkStatusItem(WorkItemKind.Work, id, "main", title, state, now.minusSeconds(190).toString())

    /** The board with these cards from the first slot on; [queued] works have no card. */
    private fun board(vararg cards: WorkStatusItem, queued: List<WorkStatusItem> = emptyList()) =
        WorkStatus(++rev, cards.toList() + queued, List(6) { cards.getOrNull(it) })

    private fun change(action: () -> Unit) {
        rule.runOnUiThread {
            action()
            Snapshot.sendApplyNotifications()
        }
        rule.mainClock.advanceTimeByFrame()
        rule.waitForIdle()
    }

    private fun run(ms: Long) {
        rule.mainClock.advanceTimeBy(ms)
        rule.waitForIdle()
    }

    private fun picture(): Bitmap {
        val view = rule.activity.window.decorView
        return Bitmap.createBitmap(view.width, view.height, Bitmap.Config.ARGB_8888).also { view.draw(Canvas(it)) }
    }

    private fun pixels(area: Rect): IntArray {
        val (width, height) = area.width.toInt() to area.height.toInt()
        return IntArray(width * height).also { picture().getPixels(it, 0, width, area.left.toInt(), area.top.toInt(), width, height) }
    }

    /** How many pixels have the colour of the bolt between ([left], [top]) and ([right], [bottom]), in dp of the drawing. */
    private fun gold(left: Float, top: Float, right: Float, bottom: Float): Int {
        val drawing = rule.onNodeWithTag("work-status-diagram").fetchSemanticsNode().boundsInWindow
        val density = rule.density.density
        return pixels(Rect(drawing.left + left * density, drawing.top + top * density, drawing.left + right * density, drawing.top + bottom * density)).count { it == BOLT }
    }

    private val geo by lazy { geometry(GROUND_PHONE_W, List(6) { null }, 1f) }

    /** The bolt between Zig and the cards of the left, of the right, and below Zig: places where neither Zig nor a mini has its own. */
    private fun onTheLeftLinks() = gold(geo.chipW + 3, 60f, geo.cx - 28, geo.cy)
    private fun onTheRightLinks() = gold(geo.cx + 28, 60f, geo.width - geo.chipW - 3, geo.cy)
    private fun belowZig() = gold(geo.cx - 12, geo.cy + 60, geo.cx + 12, geo.cy + 190)
    private fun inTheHub() = gold(geo.cx - 26, geo.cy - 66, geo.cx + 26, geo.cy + 46)

    private fun showPanel(first: WorkStatus?, lowSpec: Boolean = false) {
        status = first
        rule.mainClock.autoAdvance = false
        rule.setContent { ZigTheme(lowSpec = lowSpec) { WorkStatusPanel(status) } }
    }

    @Test
    fun aNewRunningCardGetsABoltAndTheFirstBoardGetsNone() {
        val first = work("a", WorkItemState.Running)
        showPanel(board(first))
        run(1_000)
        assertEquals("the first board", 0, onTheLeftLinks())
        run(2_000)
        change { status = board(first, work("b", WorkItemState.Running)) }
        run(450)
        assertEquals("Zig still holds the bolt", 0, onTheRightLinks())
        run(500)
        assertTrue("the bolt is on its way", onTheRightLinks() > 0)
        assertEquals(0, onTheLeftLinks())
        run(1_000)
        assertEquals("it has landed", 0, onTheRightLinks())
    }

    @Test
    fun aBoltBringsAReportToZigAlongTheLinkOrFromBelow() {
        val done = work("a", WorkItemState.Completed)
        val queued = work("q", WorkItemState.Completed)
        showPanel(board(done, queued = listOf(queued)))
        run(3_000)
        change { status = board(done.copy(reported = 1), queued = listOf(queued.copy(reported = 1))) }
        run(250)
        assertTrue("from the card", onTheLeftLinks() > 0)
        assertTrue("from below the drawing", belowZig() > 0)
        run(3_000)
        assertEquals(0, onTheLeftLinks() + belowZig())
    }

    @Test
    fun withoutAConnectionTheLastCardsStayAndNothingFliesThenOrOnTheFirstBoardAfterIt() {
        val first = work("a", WorkItemState.Running, "로그인 화면")
        showPanel(null)
        run(500)
        rule.onAllNodesWithTag("work-status-item").assertCountEquals(0)
        change { status = board(first) }
        run(3_000)
        change { status = board(first, work("b", WorkItemState.Running)) }
        run(950)
        assertTrue(onTheRightLinks() > 0)
        change { status = null }
        assertEquals("a bolt in the air is gone", 0, onTheRightLinks())
        rule.onAllNodesWithTag("work-status-item").assertCountEquals(2)
        val states = rule.onAllNodesWithTag("work-status-chip", useUnmergedTree = true)
        for (index in 0..1) states[index].assertTextEquals("Checking")
        rule.onNodeWithTag("work-status-caption").assertTextEquals("Checking the work status.")
        run(1_000)
        change { status = board(first.copy(reported = 5), work("b", WorkItemState.Running), work("c", WorkItemState.Running), work("d", WorkItemState.Running)) }
        states[0].assertTextEquals("In progress")
        for (wait in listOf(250L, 700L)) {
            run(wait)
            assertEquals(0, onTheLeftLinks() + onTheRightLinks())
        }
    }

    @Test
    fun aPictureOfTheUsersOwnTakesThePlaceOfTheDottedZigAndGivesItBack() {
        var avatar by mutableStateOf<Bitmap?>(null)
        val own = Bitmap.createBitmap(64, 64, Bitmap.Config.ARGB_8888).apply { eraseColor(0xFF2266AA.toInt()) }
        val shown = board(work("a", WorkItemState.Waiting))
        rule.mainClock.autoAdvance = false
        rule.setContent {
            ZigTheme { ZigApp(UiState(screen = Screen.Chat, page = AppPage.Work, workStatus = shown, agentAvatar = avatar?.asImageBitmap()), AppActions()) }
        }
        run(4_000)
        assertTrue("Zig has its bolt", inTheHub() > 0)
        change { avatar = own }
        run(3_000)
        assertEquals("the picture has none", 0, inTheHub())
        change { avatar = null }
        run(3_000)
        assertTrue("Zig is back", inTheHub() > 0)
    }

    private fun mini(index: Int) = rule.onAllNodesWithTag("work-status-mini", useUnmergedTree = true)[index]

    @Test
    fun aPressOnAMiniIsAPressOnItsCard() {
        val opened = mutableListOf<String>()
        val cleared = mutableListOf<String>()
        var talks by mutableStateOf(true)
        val shown = board(work("a", WorkItemState.Running), work("b", WorkItemState.Completed))
        rule.mainClock.autoAdvance = false
        rule.setContent { ZigTheme { WorkStatusPanel(shown, onDismiss = { cleared += it }, onOpen = { opened += it }, talks = talks) } }
        run(500)
        for (index in 0..1) {
            mini(index).performTouchInput { click(center) }
            run(600)
        }
        assertEquals(listOf("a", "b"), opened)
        mini(1).performTouchInput { longClick(center) }
        run(600)
        rule.onNodeWithTag("work-status-name").assertExists()
        rule.onNodeWithTag("work-status-clear", useUnmergedTree = true).performClick()
        run(600)
        assertEquals(listOf("b"), cleared)
        rule.onNodeWithTag("work-status-name").assertDoesNotExist()
        // A gateway without work chat: the press itself empties the slot of a finished card.
        change { talks = false }
        mini(1).performTouchInput { click(center) }
        run(600)
        assertEquals(listOf("b", "b"), cleared)
        assertEquals(listOf("a", "b"), opened)
    }

    @OptIn(ExperimentalTestApi::class, ExperimentalComposeUiApi::class)
    @Test
    fun theTabKeyGoesFromCardToCardAndEnterOpensTheOneItReached() {
        val opened = mutableListOf<String>()
        lateinit var inputs: InputModeManager
        val shown = board(work("a", WorkItemState.Running), work("b", WorkItemState.Waiting))
        rule.setContent {
            inputs = LocalInputModeManager.current
            ZigTheme { WorkStatusPanel(shown, onOpen = { opened += it }, talks = true) }
        }
        rule.runOnIdle { inputs.requestInputMode(InputMode.Keyboard) }
        rule.onAllNodesWithTag("work-status-item")[0].requestFocus()
        for (key in listOf(Key.Enter, Key.Tab, Key.Enter)) rule.onNode(isFocused()).performKeyInput { pressKey(key) }
        rule.runOnIdle { assertEquals(listOf("a", "b"), opened) }
    }

    /** Everything a card can say at once: a long name and state, the time with a heavy slot, the model and the models of the sub-tasks. */
    @Test
    fun allTheTextOfACardStaysInsideTheCard() {
        val full = work("full", WorkItemState.WaitingInput, "지난해 여행 사진을 날짜와 장소별로 나누고 이름을 붙인 다음 앨범으로 묶기").copy(
            heavy = HeavyWorkStatus(listOf(HeavyUse("mutation", null, null), HeavyUse("test", null, null)), emptyList()),
            model = WorkModel("fixture", "claude-opus-5-5", "high", "2026-12-30T00:00:00Z"),
            childModels = listOf(ChildWorkModel("fixture", "claude-sonnet-5-5", 12)),
        )
        val shown = board(
            full, full.copy(id = "children", state = WorkItemState.Waiting, waitingFor = "children"), full.copy(id = "silent", state = WorkItemState.Unresponsive),
            full.copy(id = "done", state = WorkItemState.Completed), full.copy(id = "english", title = "Sort last year's photos by date and place and name them"),
            full.copy(id = "short", title = "번역"),
        )
        var width by mutableIntStateOf(390)
        rule.setContent { ZigTheme { Box(Modifier.width(width.dp)) { WorkStatusPanel(shown) } } }
        for (screen in listOf(390, 360, 320)) {
            rule.runOnIdle { width = screen }
            rule.waitForIdle()
            val cards = rule.onAllNodesWithTag("work-status-item").fetchSemanticsNodes().map { Rect(it.positionInRoot, androidx.compose.ui.geometry.Size(it.size.width.toFloat(), it.size.height.toFloat())) }
            assertEquals(6, cards.size)
            val texts = rule.onAllNodes(SemanticsMatcher.keyIsDefined(SemanticsActions.GetTextLayoutResult) and hasAnyAncestor(hasTestTag("work-status-item")), useUnmergedTree = true).fetchSemanticsNodes()
            for (node in texts) {
                val words = node.config[SemanticsProperties.Text].joinToString("")
                val layout = mutableListOf<TextLayoutResult>().also { node.config[SemanticsActions.GetTextLayoutResult].action?.invoke(it) }.single()
                val at = node.positionInRoot
                val bottom = at.y + maxOf(node.size.height.toFloat(), layout.getLineBottom(layout.lineCount - 1))
                assertTrue("$screen dp: '$words' ($at to $bottom) stays in one of $cards", node.size.height > 0 && cards.any {
                    at.x >= it.left && at.x + node.size.width <= it.right && at.y >= it.top && bottom <= it.bottom + 0.5f
                })
                if (words == full.title) assertTrue("$screen dp: two lines of the name stay", layout.lineCount >= 2)
            }
        }
    }

    @Test
    fun theFiguresMoveInTheLowSpecLookToo() {
        showPanel(board(work("a", WorkItemState.Running)), lowSpec = true)
        run(3_000)
        val before = pixels(mini(0).fetchSemanticsNode().boundsInWindow)
        run(400)
        assertFalse(before.contentEquals(pixels(mini(0).fetchSemanticsNode().boundsInWindow)))
    }

    @Test
    fun withAnimationsOffTheFiguresStandInTheirPosesAndNoBoltFlies() {
        motionScale.scaleFactor = 0f
        val first = work("a", WorkItemState.Running)
        showPanel(board(first))
        run(500)
        val drawing = rule.onNodeWithTag("work-status-diagram").fetchSemanticsNode().boundsInWindow
        val before = pixels(drawing)
        assertTrue("Zig and the mini are there", before.count { it == BOLT } > 0)
        run(2_000)
        assertArrayEquals(before, pixels(drawing))
        change { status = board(first.copy(reported = 1), work("b", WorkItemState.Running)) }
        for (wait in listOf(250L, 700L)) {
            run(wait)
            assertEquals(0, onTheLeftLinks() + onTheRightLinks())
        }
    }

    @Test
    fun theClockAsksForNoFrameWhileNothingMovesAndForFewOnAQuietBoard() {
        val crew = ZigCrew()
        var asked = 0
        fun show(vararg cards: WorkStatusItem) = crew.update(List(6) { cards.getOrNull(it) }, null, emptySet(), emptyList(), lost = false, still = false, dotted = false)
        fun askedIn(ms: Long): Int {
            val before = asked
            run(ms)
            return asked - before
        }
        rule.mainClock.autoAdvance = false
        rule.setContent {
            LaunchedEffect(Unit) {
                val display = coroutineContext[MonotonicFrameClock]!!
                val counted = object : MonotonicFrameClock {
                    override suspend fun <R> withFrameNanos(onFrame: (Long) -> R): R {
                        asked++
                        return display.withFrameNanos(onFrame)
                    }
                }
                show()
                withContext(counted) { runFigures(crew) { false } }
            }
        }
        assertTrue("Zig comes to rest", askedIn(4_000) > 20)
        assertEquals("a board without a card", 0, askedIn(10_000))
        change { show(work("a", WorkItemState.Running)) }
        assertTrue("a card that works", askedIn(1_000) > 50)
        change { show(work("a", WorkItemState.Waiting)) }
        run(4_000)
        val quiet = askedIn(10_000)
        assertTrue("a card that only breathes asked $quiet times in 10 s", quiet in 70..125)
        change { show() }
        run(4_000)
        assertEquals("the board is empty again", 0, askedIn(10_000))
    }

    /** The clock stands while nobody sees the drawing: a bolt that Zig was to throw meanwhile is thrown once it is back in sight. */
    @Test
    fun outOfSightTheFiguresStandStill() {
        var away by mutableIntStateOf(0)
        val first = work("a", WorkItemState.Running)
        status = board(first)
        rule.mainClock.autoAdvance = false
        rule.setContent { ZigTheme { Box(Modifier.offset(y = away.dp)) { WorkStatusPanel(status) } } }
        run(3_000)
        change { away = 2_000 }
        change { status = board(first, work("b", WorkItemState.Running)) }
        run(3_000)
        change { away = 0 }
        run(950)
        assertTrue(onTheRightLinks() > 0)
    }

    private companion object {
        const val BOLT = 0xFFFFD02E.toInt()
    }
}
