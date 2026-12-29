package dev.zigmini.app

import android.app.Application
import android.content.Context
import android.os.Looper
import android.view.WindowManager
import androidx.activity.ComponentActivity
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.ViewRootForTest
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertIsEnabled
import androidx.compose.ui.test.assertIsNotEnabled
import androidx.compose.ui.test.click
import androidx.compose.ui.test.getUnclippedBoundsInRoot
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.longClick
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performTextInput
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.unit.Density
import androidx.lifecycle.ViewModelStore
import dev.zigmini.app.ui.AppActions
import dev.zigmini.app.ui.SEND_MODE_OPEN_MS
import dev.zigmini.app.ui.ZigApp
import dev.zigmini.app.ui.ZigTheme
import dev.zigmini.core.ChatItem
import dev.zigmini.core.ChatState
import dev.zigmini.core.GatewaySocket
import dev.zigmini.core.SlashCommand
import kotlinx.coroutines.Dispatchers
import okhttp3.OkHttpClient
import okhttp3.Protocol
import okhttp3.Response
import okhttp3.ResponseBody.Companion.toResponseBody
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt

/** The app as it starts with a hand kept on the phone, on a chat where every button has its place: an answer is written, voice is on and the skills are there. */
internal class KeptHand {
    private val app: Application = RuntimeEnvironment.getApplication()
    private val models = ViewModelStore()

    /** The app has no gateway, so the model asks nothing; a request that is made anyway is answered here and never leaves the test. */
    private val http = OkHttpClient.Builder().addInterceptor { chain ->
        Response.Builder().request(chain.request()).protocol(Protocol.HTTP_1_1).code(404).message("fixture").body("".toResponseBody()).build()
    }.build()

    /** [word]: what the phone keeps, null for one where no hand was ever picked. */
    fun started(word: String?): UiState {
        app.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString("hand", word).commit()
        val model = AppModel(app, null, GatewayStore(app, testKey), http, Dispatchers.Unconfined)
        models.put("model", model)
        shadowOf(Looper.getMainLooper()).idle()
        val long = List(24) { "답의 ${it + 1}번째 줄입니다." }.joinToString("\n\n")
        val items = listOf(
            ChatItem.User("u1", "2026-12-30T01:10:00.000Z", "이번 주에 바뀐 점을 정리해 줘", false, sourceSeq = 1), ChatItem.Bot("b2", "2026-12-30T01:10:05.000Z", long, false, sourceSeq = 2),
            ChatItem.User("u3", "2026-12-30T01:11:00.000Z", "조금 더 자세히", false, sourceSeq = 3), ChatItem.Bot("b4", "2026-12-30T01:11:05.000Z", long, false, sourceSeq = 4),
        )
        return model.ui.value.copy(
            screen = Screen.Chat, connection = GatewaySocket.State.OPEN, chat = ChatState(items = items, omo = "ready", running = true), voiceAvailable = true,
            sendModes = true, commands = listOf(SlashCommand("skill:ultrawork", "", "skill"), SlashCommand("skill:mass-ulw", "", "skill")),
        )
    }

    fun close() {
        models.clear()
        http.dispatcher.executorService.shutdownNow()
        http.connectionPool.evictAll()
    }
}

/**
 * The buttons of the chat for the left hand (improvement 900): with the hand that the phone keeps they stand as the mirror image of the
 * ones for the right hand, a press at the new place does the work, and nothing leaves its page or covers another button.
 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], qualifiers = "w390dp-h844dp-xxhdpi")
class HandScreenTest {
    @get:Rule val rule = createAndroidComposeRule<ComponentActivity>()
    private val kept = KeptHand()

    /** The tools from the edge of the hand on, the scroll buttons, and what comes out over the send button. */
    private val tools = listOf("send", "interrupt", "ptt", "attach-open", "memo-open")
    private val scroll = listOf("nav-up", "nav-down")
    private val pills = listOf("send-mode-ultra", "send-mode-swarm")
    private val bubble = "send-mode-help"

    @After fun close() = kept.close()

    private fun show(actions: AppActions = AppActions(), fontScale: Float = 1f, state: () -> UiState) {
        rule.setContent {
            ZigTheme {
                CompositionLocalProvider(LocalDensity provides Density(LocalDensity.current.density, fontScale)) { ZigApp(state(), actions, keyboardOpen = false) }
            }
        }
    }

    private fun type() = rule.onNodeWithTag("input").performTextInput("고쳐 줘")

    private fun dp(value: Int): Float = value * rule.density.density

    private fun place(tag: String): Rect = rule.onNodeWithTag(tag).assertIsDisplayed().fetchSemanticsNode().boundsInRoot

    /** The left and the right edge of the clip's menu in the window: the menu is a window of its own, and its place is in what it asks the system for. */
    private fun menu(): Pair<Int, Int> {
        val node = rule.onNodeWithTag("attach-menu").assertIsDisplayed().fetchSemanticsNode()
        val window = (node.root as ViewRootForTest).view.rootView.layoutParams as WindowManager.LayoutParams
        // The tag stands inside the room that the panel keeps around its rows, the same at both sides.
        val rows = node.boundsInRoot
        return window.x to window.x + (rows.left + rows.right).roundToInt()
    }

    /** Every button of both hands on one screen; [rail]: the menu of a wide screen stands at the left of the chat. */
    private fun verifyBothHands(fontScale: Float, rail: Boolean = false) {
        val right = kept.started(null)
        val left = kept.started("left")
        var state by mutableStateOf(right)
        show(fontScale = fontScale) { state }
        type()
        rule.onNodeWithTag("send-mode-ultra").performTouchInput { longClick() }
        val all = tools + scroll + pills + bubble
        val page = place("messages")
        val before = all.associateWith(::place)
        assertEquals("send ends 28dp before the edge, as before", page.right - dp(28), before.getValue("send").right, 1f)
        assertEquals("the memo begins 28dp after the edge, as before", page.left + dp(28), before.getValue("memo-open").left, 1f)
        for (tag in scroll + pills) assertEquals("$tag ends 16dp before the edge, as before", page.right - dp(16), before.getValue(tag).right, 1f)

        state = left
        val now = all.associateWith(::place)
        for (tag in all) {
            val (was, stands) = before.getValue(tag) to now.getValue(tag)
            assertEquals("$tag: the left edge is where the right one was, from the other side", page.right - was.right, stands.left - page.left, 1f)
            assertEquals("$tag: the right edge is where the left one was, from the other side", was.left - page.left, page.right - stands.right, 1f)
            assertEquals("$tag keeps its height", was.top to was.bottom, stands.top to stands.bottom)
        }
        val row = tools.map(now::getValue)
        for ((i, pair) in row.zipWithNext().withIndex()) assertTrue("${tools[i]} stands 8dp or more before ${tools[i + 1]}: $pair", pair.first.right + dp(8) <= pair.second.left + 1f)
        for (tag in tools + scroll) assertTrue("$tag is a 44dp press: ${now[tag]}", now.getValue(tag).let { it.width >= dp(44) - 1f && it.height >= dp(44) - 1f })
        for (tag in scroll) for (pill in pills) assertTrue("$tag stands clear above $pill", now.getValue(tag).bottom <= now.getValue(pill).top)
        for (pill in pills) assertTrue("$pill stands clear above send", now.getValue(pill).bottom <= now.getValue("send").top)
        val menus = rule.onAllNodesWithTag("page-rail").fetchSemanticsNodes()
        assertEquals(if (rail) 1 else 0, menus.size)
        for (tag in all) for (menu in menus) assertTrue("$tag stands clear of the menu at the left", menu.boundsInRoot.right <= now.getValue(tag).left)

        val clip = now.getValue("attach-open")
        rule.onNodeWithTag("attach-open").performClick()
        val window = rule.activity.window.decorView.width
        val (menuLeft, menuRight) = menu()
        assertEquals("the menu ends with the clip, or begins with the window", max(clip.right - (menuRight - menuLeft), 0f), menuLeft.toFloat(), 1f)
        assertTrue("the menu stays inside the window: $menuLeft to $menuRight of $window", menuLeft >= 0 && menuRight <= window)
        state = right
        val wasClip = before.getValue("attach-open")
        assertEquals("the right hand's menu begins with the clip, or ends with the window", min(wasClip.left, window - (menuRight - menuLeft).toFloat()), menu().first.toFloat(), 1f)
    }

    @Test
    @Config(qualifiers = "w360dp-h780dp-xxhdpi")
    fun theLeftHandMirrorsTheButtonsOnANarrowPhone() = verifyBothHands(1f)

    @Test
    @Config(qualifiers = "w360dp-h780dp-xxhdpi")
    fun theLeftHandMirrorsTheButtonsOnANarrowPhoneWithLargeText() = verifyBothHands(1.5f)

    @Test
    fun theLeftHandMirrorsTheButtonsOnAPhone() = verifyBothHands(1f)

    @Test
    fun theLeftHandMirrorsTheButtonsOnAPhoneWithLargeText() = verifyBothHands(1.5f)

    @Test
    @Config(qualifiers = "w932dp-h704dp-xhdpi")
    fun theLeftHandMirrorsTheButtonsBesideTheMenuOfAnUnfoldedPhone() = verifyBothHands(1f, rail = true)

    @Test
    @Config(qualifiers = "w932dp-h704dp-xhdpi")
    fun theLeftHandMirrorsTheButtonsOfAnUnfoldedPhoneWithLargeText() = verifyBothHands(1.5f, rail = true)

    @Test
    fun aPressWhereAButtonOfTheLeftHandStandsDoesItsWork() {
        val calls = mutableListOf<String>()
        val state = kept.started("left")
        val actions = AppActions(
            send = { calls += "send $it"; true }, sendMode = { text, mode, sent -> calls += "${mode.code} $text"; sent() }, interrupt = { calls += "stop" },
            pttStart = { calls += "talk" }, setMemoOpen = { calls += "memo $it" }, pickImages = { calls += "photos" },
        )
        show(actions) { state }
        fun press(x: Float, row: String) {
            val y = place(row).center.y
            rule.onRoot().performTouchInput { click(Offset(x, y)) }
            rule.waitForIdle()
        }
        val width = place("messages").right
        // The card stands 16dp from the edge with 12dp inside it, a tool is 44dp wide, and 8dp stand between two tools.
        type()
        press(dp(50), "send")
        press(dp(102), "interrupt")
        press(dp(154), "ptt")
        type()
        press(dp(39), "send-mode-ultra")
        type()
        press(dp(39), "send-mode-swarm")
        press(width - dp(50), "memo-open")
        assertEquals(listOf("send 고쳐 줘", "stop", "talk", "ultra 고쳐 줘", "swarm 고쳐 줘", "memo true"), calls)
        press(place("memo-open").left - dp(30), "attach-open")
        rule.onNodeWithTag("attach").performClick()
        assertEquals("photos", calls.last())
    }

    @Test
    fun theScrollButtonOfTheLeftHandGoesToTheMessageBefore() {
        val state = kept.started("left")
        show { state }
        rule.onNodeWithTag("nav-down").assertIsNotEnabled()
        val y = place("nav-up").center.y
        rule.onRoot().performTouchInput { click(Offset(dp(38), y)) }
        rule.onNodeWithTag("nav-down").assertIsEnabled()
    }

    @Test
    fun aSwipeThatEndsOnTheScrollButtonsStillRefersToTheMessage() {
        val referred = mutableListOf<Long>()
        val state = kept.started("left")
        show(AppActions(addReference = { referred += it })) { state }
        val y = place("nav-up").center.y
        rule.onRoot().performTouchInput {
            down(Offset(dp(300), y))
            repeat(6) { moveBy(Offset(-dp(45), 0f)) }
            up()
        }
        rule.runOnIdle { assertEquals("the message under the finger, once", listOf(4L), referred) }
        rule.onNodeWithTag("nav-down").assertIsNotEnabled()
    }

    @Test
    fun aPillOfTheLeftHandGrowsFromItsLeftEdge() {
        val ready = kept.started("left")
        var state by mutableStateOf(ready.copy(commands = null))
        show { state }
        type()
        rule.waitForIdle()
        rule.mainClock.autoAdvance = false
        state = ready
        rule.mainClock.advanceTimeUntil { pills.all { rule.onAllNodesWithTag(it).fetchSemanticsNodes().isNotEmpty() } }
        rule.mainClock.advanceTimeBy(120)
        val early = pills.map { rule.onNodeWithTag(it).getUnclippedBoundsInRoot() }
        rule.mainClock.advanceTimeBy(SEND_MODE_OPEN_MS + 200L)
        val rest = pills.map { rule.onNodeWithTag(it).getUnclippedBoundsInRoot() }
        for ((i, pill) in pills.withIndex()) {
            assertEquals("$pill on its way", 16f, early[i].left.value, 0.5f)
            assertEquals("$pill at rest", 16f, rest[i].left.value, 0.5f)
            assertTrue("$pill gets wider to the right: ${early[i]}, ${rest[i]}", early[i].right.value < rest[i].right.value - 8f)
        }
    }
}
