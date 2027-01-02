package dev.zigmini.app

import android.content.ClipData
import android.content.ClipboardManager
import androidx.activity.ComponentActivity
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.platform.LocalViewConfiguration
import androidx.compose.ui.platform.ViewConfiguration
import androidx.compose.ui.test.TouchInjectionScope
import androidx.compose.ui.test.getUnclippedBoundsInRoot
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.performScrollToIndex
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.test.swipeDown
import androidx.compose.ui.unit.dp
import dev.zigmini.app.ui.AppActions
import dev.zigmini.app.ui.ZigApp
import dev.zigmini.app.ui.ZigTheme
import dev.zigmini.core.Bookmark
import dev.zigmini.core.ChatItem
import dev.zigmini.core.ChatState
import dev.zigmini.core.GatewaySocket
import dev.zigmini.core.UiLanguage
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.float
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.long
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import kotlin.math.abs
import kotlin.math.cos
import kotlin.math.sin

/** One way of a finger over the glass: the time in ms and the place in dp, both from where it came down. It [does] one thing in the chat. */
private class FingerPath(val name: String, val does: String, val points: List<Triple<Long, Float, Float>>, val gapMs: Long = 1_000, val from: Pair<Float, Float> = 0f to 0f) {
    constructor(name: String, ms: Int, steps: Int, at: (Float) -> Pair<Float, Float>) :
        this(name, "made up", (0..steps).map { step -> at(step / steps.toFloat()).let { (x, y) -> Triple(ms * step / steps.toLong(), x, y) } })
}

/**
 * Bug 1120: a swipe that began sideways holds until the finger lifts, and a scroll stays one. finger-paths.json has what a user's
 * fingers did on the cover screen of a foldable phone: 14 swipes to the left, two to the right, and 23 scrolls, in their order and with their pauses.
 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], qualifiers = "w475dp-h751dp-420dpi")
class SwipeHoldScreenTest {
    @get:Rule val rule = createAndroidComposeRule<ComponentActivity>()

    private val at = "2026-12-31T08:00:00.000Z"
    private val items = List(80) {
        if (it % 2 == 0) ChatItem.User("u$it", at, "question $it ${"with more words ".repeat(12)}", voice = false, sourceSeq = it + 1L)
        else ChatItem.Bot("b$it", at, "answer $it ${"with more words ".repeat(12)}", streaming = false, sourceSeq = it + 1L)
    }
    private val referred = mutableListOf<Long>()
    private val marked = mutableListOf<Long?>()
    private var references by mutableStateOf(true)
    private var bookmarks by mutableStateOf(true)

    /** The phone's own slop and times: those of the test device are wider. */
    private class Phone(private val device: ViewConfiguration, density: Float) : ViewConfiguration by device {
        override val touchSlop = 8f * density
        override val longPressTimeoutMillis = 500L
    }

    private fun open() {
        val actions = AppActions(addReference = { referred += it }, setBookmark = { marked += it })
        rule.setContent {
            CompositionLocalProvider(LocalViewConfiguration provides Phone(LocalViewConfiguration.current, rule.density.density)) {
                ZigTheme {
                    ZigApp(
                        UiState(
                            screen = Screen.Chat, connection = GatewaySocket.State.OPEN, uiLanguage = UiLanguage.EN, chat = ChatState(items = items, omo = "ready"),
                            bookmark = Bookmark(null).takeIf { bookmarks }, sendingImages = !references,
                        ),
                        actions, keyboardOpen = false,
                    )
                }
            }
        }
        rule.waitForIdle()
        toMiddle()
    }

    /** So far from both ends that the list can go either way. */
    private fun toMiddle() {
        rule.onNodeWithTag("messages").performScrollToIndex(12)
        rule.waitForIdle()
        rule.mainClock.advanceTimeBy(1_000)
        referred.clear()
        marked.clear()
    }

    private val paths: List<FingerPath> = Json.parseToJsonElement(javaClass.getResource("/finger-paths.json")!!.readText()).jsonArray.map { it.jsonObject }.map { path ->
        fun numbers(key: String) = path.getValue(key).jsonArray
        FingerPath(
            path.getValue("name").jsonPrimitive.content, path.getValue("does").jsonPrimitive.content,
            numbers("path").map { point -> point.jsonArray.map { it.jsonPrimitive.float }.let { (t, x, y) -> Triple(t.toLong(), x, y) } },
            path.getValue("gap").jsonPrimitive.long, numbers("from").map { it.jsonPrimitive.float }.let { (x, y) -> x to y },
        )
    }
    private val swipes = paths.filter { it.does == "reference" }

    private fun TouchInjectionScope.along(path: FingerPath, from: Offset, way: Float = 1f) {
        down(from)
        path.points.zipWithNext { before, next ->
            moveTo(from + Offset(way * next.second.dp.toPx(), next.third.dp.toPx()), delayMillis = next.first - before.first)
        }
    }

    private fun tag(index: Int) = if (index % 2 == 0) "reference-message-u$index" else "reference-message-b$index"

    private fun top(index: Int = 12) = rule.onNodeWithTag(tag(index)).getUnclippedBoundsInRoot().top.value

    /** The path on message 12, in the middle of its width, where the finger has room to both sides. */
    private fun play(path: FingerPath, way: Float = 1f) {
        rule.onNodeWithTag("reference-message-u12").performTouchInput {
            along(path, Offset(width * (if (way < 0) 0.3f else 0.7f), height / 2f), way)
            up()
        }
        rule.waitForIdle()
    }

    @Test fun everySwipeAddsTheReferenceAndMovesNoList() {
        open()
        val lost = swipes.mapNotNull { path ->
            toMiddle()
            val before = top()
            play(path)
            path.name.takeIf { referred != listOf(13L) || top() != before }
        }
        assertEquals(emptyList<String>(), lost)
    }

    @Test fun theSameSwipesToTheRightSetTheBookmark() {
        open()
        val lost = swipes.mapNotNull { path ->
            toMiddle()
            play(path, way = -1f)
            path.name.takeIf { marked != listOf<Long?>(13) || referred.isNotEmpty() }
        }
        assertEquals(emptyList<String>(), lost)
    }

    /** All of it in one go: a swipe may come while the list still rolls from the scroll before it. */
    @Test fun theSwipesHoldBetweenTheScrollsAsTheyCame() {
        open()
        rule.onNodeWithTag("messages").performScrollToIndex(60)
        rule.waitForIdle()
        rule.mainClock.autoAdvance = false
        val chat = rule.onRoot()
        fun wait(ms: Long) = rule.mainClock.advanceTimeBy(ms, ignoreFrameDuration = true)
        val did = paths.associate { path ->
            referred.clear()
            marked.clear()
            wait(path.gapMs)
            fun TouchInjectionScope.place(x: Float, y: Float) = Offset((path.from.first + x).dp.toPx(), (path.from.second + y).dp.toPx())
            chat.performTouchInput { down(place(0f, 0f)) }
            path.points.zipWithNext { before, next ->
                wait(next.first - before.first)
                chat.performTouchInput { moveTo(place(next.second, next.third), delayMillis = 0) }
            }
            chat.performTouchInput { up() }
            path.name to (if (referred.size == 1 && marked.isEmpty()) "reference" else if (marked.size == 1 && referred.isEmpty()) "bookmark" else "${referred.size} and ${marked.size}")
        }
        val expected = paths.associate { it.name to if (it.does in setOf("scroll", "nothing")) "0 and 0" else it.does }
        assertEquals(emptyMap<String, String>(), did.filter { (name, what) -> expected[name] != what })
    }

    /** Scrolls that lean to a side, and one that bends to the side only after it began. */
    private val leaning = listOf(50f, 60f, 75f).flatMap { angle ->
        listOf(1f, -1f).map { up -> FingerPath("${angle.toInt()} degrees, $up", 160, 20) { it * -90f * cos(Math.toRadians(angle.toDouble())).toFloat() to it * up * 90f * sin(Math.toRadians(angle.toDouble())).toFloat() } }
    } + FingerPath("bends to the left", 240, 30) { (if (it < 0.3f) 0f else (it - 0.3f) * -100f) to minOf(it, 0.4f) * 60f }

    /** Where the message under the finger stands after each move, while the two swipes do something or not. */
    private fun scrolled(path: FingerPath, left: Boolean, right: Boolean): List<Float> {
        references = left
        bookmarks = right
        toMiddle()
        val places = mutableListOf<Float>()
        val list = rule.onNodeWithTag("messages")
        val middle = list.getUnclippedBoundsInRoot().let { (it.top + it.bottom).value / 2 }
        val under = (12..20).last { rule.onAllNodesWithTag(tag(it)).fetchSemanticsNodes().isNotEmpty() && top(it) < middle }
        list.performTouchInput { down(center) }
        path.points.zipWithNext { before, next ->
            list.performTouchInput { moveBy(Offset((next.second - before.second).dp.toPx(), (next.third - before.third).dp.toPx()), delayMillis = next.first - before.first) }
            places += top(under)
        }
        list.performTouchInput { cancel() }
        rule.waitForIdle()
        return places
    }

    /** The list keeps the part of a pixel that it could not show, so two runs may round one place differently. */
    private fun assertSameScroll(path: FingerPath, left: Boolean, right: Boolean) {
        val beside = scrolled(path, left, right)
        assertEquals("${path.name}: no swipe", emptyList<Long>() to emptyList<Long?>(), referred to marked)
        val apart = scrolled(path, left = false, right = false).zip(beside) { without, with -> abs(without - with) * rule.density.density }.max()
        assertTrue("${path.name}: $apart px apart", apart < 1.5f)
        assertTrue("${path.name}: it scrolled", abs(beside.last() - beside.first()) > 10f)
    }

    @Test fun aScrollMovesTheListAsIfThereWereNoSwipe() {
        open()
        for (path in paths.filter { it.does == "scroll" } + leaning) assertSameScroll(path, left = true, right = true)
    }

    @Test fun aSideThatDoesNothingLeavesTheFingerToTheList() {
        open()
        for (way in listOf(-1f, 1f)) {
            val path = FingerPath("sideways and then down, way=$way", 200, 25) { it * way * 40f to it * it * 60f }
            assertSameScroll(path, left = way > 0, right = way < 0)
            assertEquals("${path.name}: the other side holds the list still", 1, scrolled(path, left = way < 0, right = way > 0).distinct().size)
        }
    }

    @Test fun aSwipeThatStopsAMovingListIsStillASwipe() {
        open()
        val straight = FingerPath("straight", 160, 20) { it * -60f to 0f }
        for (way in listOf(1f, -1f)) {
            toMiddle()
            rule.mainClock.autoAdvance = false
            rule.onNodeWithTag("messages").performTouchInput { swipeDown(startY = height * 0.4f, endY = height * 0.6f, durationMillis = 80) }
            rule.mainClock.advanceTimeBy(64)
            val before = top()
            rule.mainClock.advanceTimeBy(64)
            assertTrue("the list still moves", top() > before)
            rule.onNodeWithTag("messages").performTouchInput {
                along(straight, Offset(width * (if (way < 0) 0.3f else 0.7f), height / 2f), way)
                up()
            }
            rule.mainClock.autoAdvance = true
            rule.waitForIdle()
            assertEquals("way=$way", if (way > 0) 1 to 0 else 0 to 1, referred.size to marked.size)
        }
    }

    @Test fun twoPressesAndADragStillSelectWords() {
        open()
        val clipboard = rule.activity.getSystemService(ClipboardManager::class.java)
        for (words in listOf("question 12", "answer 13")) {
            toMiddle()
            clipboard.setPrimaryClip(ClipData.newPlainText("", "nothing"))
            rule.onNodeWithText(words, substring = true).performTouchInput {
                val from = Offset(20.dp.toPx(), 8.dp.toPx())
                down(from)
                up()
                advanceEventTime(60)
                down(from)
                for (step in 1..10) moveTo(from + Offset(60.dp.toPx() * step / 10, 0f))
                up()
            }
            rule.waitForIdle()
            val copied = clipboard.primaryClip?.getItemAt(0)?.text.toString()
            assertTrue("$words: copied <$copied>", copied.contains(words.substringBefore(' ')) && copied != "nothing")
            assertEquals("$words: no swipe", emptyList<Long>() to emptyList<Long?>(), referred to marked)
        }
    }

    @Test fun aSecondFingerEndsTheSwipeAndScrolls() {
        open()
        val list = rule.onNodeWithTag("messages")
        list.performTouchInput {
            along(FingerPath("straight", 160, 20) { it * -60f to 0f }, center)
            down(1, center + Offset(0f, 30.dp.toPx()))
        }
        val before = top()
        list.performTouchInput { for (step in 1..5) moveBy(0, Offset(0f, 12.dp.toPx())) }
        assertTrue("the list scrolls", top() > before + 10f)
        list.performTouchInput {
            up(1)
            up(0)
        }
        rule.waitForIdle()
        assertEquals(emptyList<Long>() to emptyList<Long?>(), referred to marked)
    }
}
