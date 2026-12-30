package dev.zigmini.app

import androidx.activity.ComponentActivity
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshots.Snapshot
import androidx.compose.ui.MotionDurationScale
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.test.assertIsEnabled
import androidx.compose.ui.test.assertIsNotEnabled
import androidx.compose.ui.test.click
import androidx.compose.ui.test.getBoundsInRoot
import androidx.compose.ui.test.getUnclippedBoundsInRoot
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performTextInput
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.unit.dp
import dev.zigmini.app.ui.AppActions
import dev.zigmini.app.ui.UsageView
import dev.zigmini.app.ui.ZigApp
import dev.zigmini.app.ui.ZigTheme
import dev.zigmini.core.ChatItem
import dev.zigmini.core.ChatState
import dev.zigmini.core.GatewaySocket
import dev.zigmini.core.UiLanguage
import dev.zigmini.core.Usage
import dev.zigmini.core.UsageSide
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/**
 * How the side of the unfolded phone opens and closes (work 52664c6d, ui/SideColumn.kt): the test's clock goes frame by frame. The
 * column is 364dp wide and the strip 72dp, on a screen of 800dp.
 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], qualifiers = "w800dp-h967dp-xxhdpi")
class SideMotionScreenTest {
    /** Android's switch for animations. */
    private var animations = 1f
    @get:Rule val rule = createAndroidComposeRule<ComponentActivity>(effectContext = object : MotionDurationScale { override val scaleFactor get() = animations })

    private val sent = mutableListOf<String>()
    private val sides = mutableListOf<UsageSide>()
    private var state by mutableStateOf(
        UiState(
            screen = Screen.Chat, connection = GatewaySocket.State.OPEN, uiLanguage = UiLanguage.EN, usage = UsageView(supported = true, usage = Usage(emptyList(), null)),
            chat = ChatState(items = (1..3).flatMap { n ->
                val words = List(30) { "Sentence $it of answer $n, long enough to need another line in a narrow chat." }.joinToString("\n\n")
                listOf(
                    ChatItem.User("u$n", "2026-12-29T08:0$n:00.000Z", "question $n", voice = false, sourceSeq = n.toLong()),
                    ChatItem.Bot("b$n", "2026-12-29T08:0$n:30.000Z", words, streaming = false, sourceSeq = 10L + n),
                )
            }),
        ),
    )

    private fun open(lowSpec: Boolean = false) {
        state = state.copy(lowSpec = lowSpec)
        val actions = AppActions(setSideFolded = { state = state.copy(sideFolded = it) }, setUsageSide = { sides += it }, send = { text -> sent.add(text) })
        rule.setContent { ZigTheme(lowSpec = state.lowSpec) { ZigApp(state, actions) } }
        rule.waitForIdle()
    }

    /** One step of the clock, with what a press changed. */
    private fun frame() {
        Snapshot.sendApplyNotifications()
        rule.mainClock.advanceTimeByFrame()
    }

    private fun there(tag: String) = rule.onAllNodesWithTag(tag).fetchSemanticsNodes().isNotEmpty()
    private fun edge(): Float = rule.onNodeWithTag("side").getBoundsInRoot().left.value
    private fun field(): Float = rule.onNodeWithTag("input").getBoundsInRoot().let { (it.right - it.left).value }

    /** Presses with the clock held and goes to the first frame that has the other look. */
    private fun turn(button: String, other: String) {
        rule.mainClock.autoAdvance = false
        rule.onNodeWithTag(button).performClick()
        var frames = 0
        while (!there(other)) {
            frame()
            check(++frames < 10) { "no $other" }
        }
    }

    /** The edge and the width of the field on every frame of the way, and some after it. */
    private fun way(button: String, other: String): List<Pair<Float, Float>> {
        turn(button, other)
        return listOf(edge() to field()) + List(20) {
            frame()
            edge() to field()
        }
    }

    private fun verifyGlide(steps: List<Pair<Float, Float>>, from: Float, to: Float, millis: Int) {
        val edges = steps.map { it.first }
        assertEquals("it begins where it stood", from, edges.first(), 12f)
        val middle = edges[millis / 2 / 16]
        assertTrue("half way through it is on its way: $middle", minOf(from, to) + 5 < middle && middle < maxOf(from, to) - 5)
        assertTrue("it never goes back: $edges", edges.zipWithNext().all { (a, b) -> if (to > from) b >= a else b <= a })
        assertEquals("it has arrived after ${millis}ms: $edges", to, edges[millis / 16 + 2], 0.5f)
        assertTrue("and not before: $edges", edges[millis / 16 - 2] != to)
        assertEquals("the chat takes its new width once: ${steps.map { it.second }}", 1, steps.map { it.second }.distinct().size)
    }

    @Test
    fun theColumnGlidesShutAndOpenWhileTheChatTakesItsNewWidthOnce() {
        open()
        val wide = field() + 292f
        val shut = way("side-fold", "side-strip")
        verifyGlide(shut, 436f, 728f, 180)
        assertEquals(wide, shut.last().second, 1f)
        assertEquals("only the strip is left", listOf(false, true), listOf(there("side-column"), there("side-strip")))
        verifyGlide(way("side-unfold", "side-column"), 728f, 436f, 240)
        assertEquals("only the column is left", listOf(true, false), listOf(there("side-column"), there("side-strip")))
        // Nothing asks for another frame: the screen comes to rest by itself.
        rule.mainClock.autoAdvance = true
        rule.waitForIdle()
    }

    @Test
    fun inTheLowSpecLookAndWithAnimationsOffItChangesAtOnce() {
        open(lowSpec = true)
        assertEquals(setOf(728f), way("side-fold", "side-strip").map { it.first }.toSet())
        state = state.copy(lowSpec = false, sideFolded = false)
        rule.mainClock.autoAdvance = true
        rule.waitForIdle()
        animations = 0f
        assertEquals(setOf(728f), way("side-fold", "side-strip").drop(2).map { it.first }.toSet())
    }

    @Test
    fun aSecondPressOnTheWayTurnsBackFromThere() {
        open()
        turn("side-fold", "side-strip")
        repeat(5) { frame() }
        val turned = edge()
        assertTrue("on its way: $turned", turned > 470f && turned < 720f)
        rule.onNodeWithTag("side-unfold").performClick()
        val edges = List(20) {
            frame()
            edge()
        }
        assertTrue("it goes on from $turned without a jump: $edges", (listOf(turned) + edges).zipWithNext().all { (a, b) -> b - a < 60f && a - b < 60f })
        assertEquals(436f, edges.last(), 0.5f)
        // The other way round the strip that leaves still shows at the place of the button.
        rule.mainClock.autoAdvance = true
        rule.onNodeWithTag("side-fold").performClick()
        rule.waitForIdle()
        turn("side-unfold", "side-column")
        repeat(5) { frame() }
        assertTrue("on its way back: ${edge()}", edge() > 440f && edge() < 720f)
        rule.onNodeWithTag("side-fold").performClick()
        repeat(20) { frame() }
        assertEquals(728f, edge(), 0.5f)
    }

    @Test
    fun whatClosesTakesNoPressAndTheChatStaysInUse() {
        open()
        val word = rule.onNodeWithTag("usage-side-used").getBoundsInRoot()
        turn("side-fold", "side-strip")
        assertFalse("TalkBack does not find it any more", there("side-column"))
        rule.onRoot().performTouchInput { click(Offset(((word.left + word.right) / 2).toPx(), ((word.top + word.bottom) / 2).toPx())) }
        rule.mainClock.autoAdvance = true
        rule.waitForIdle()
        assertEquals(emptyList<UsageSide>(), sides)
        rule.onNodeWithTag("input").performTextInput("sent on the way")
        turn("side-unfold", "side-column")
        rule.onNodeWithContentDescription("Send").performClick()
        assertEquals(listOf("sent on the way"), sent)
    }

    @Test
    fun theChatKeepsItsEndOrTheWordsThatWereRead() {
        open()
        for (button in listOf("side-fold", "side-unfold")) {
            rule.onNodeWithTag(button).performClick()
            rule.waitForIdle()
            rule.onNodeWithTag("nav-down").assertIsNotEnabled()
        }
        // Up into an earlier answer.
        rule.onNodeWithTag("messages").performTouchInput {
            down(center)
            moveBy(Offset(0f, viewConfiguration.touchSlop))
            repeat(8) { moveBy(Offset(0f, 300.dp.toPx())) }
            advanceEventTime(300)
            up()
        }
        rule.waitForIdle()
        rule.onNodeWithTag("nav-down").assertIsEnabled()
        val top = rule.onNodeWithTag("messages").getBoundsInRoot().top
        /** The answer at the top of the list, and which part of it has gone by. */
        fun read(): Pair<String, Float> = listOf("b1", "b2", "b3").firstNotNullOf { key ->
            if (!there("reference-message-$key")) return@firstNotNullOf null
            val box = rule.onNodeWithTag("reference-message-$key").getUnclippedBoundsInRoot()
            if (box.top <= top && box.bottom > top) key to (top - box.top) / (box.bottom - box.top) else null
        }
        val before = read()
        assertTrue("inside an answer: $before", before.second > 0.05f)
        for ((button, other) in listOf("side-fold" to "side-strip", "side-unfold" to "side-column")) {
            turn(button, other)
            // Already on the first frame of the new width: the words must not jump and come back.
            for (at in 0..20) {
                val now = read()
                assertEquals("the same answer on frame $at after $button", before.first, now.first)
                assertEquals("the same part of it on frame $at after $button", before.second, now.second, 0.02f)
                frame()
            }
        }
    }
}
