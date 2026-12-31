package dev.zigmini.app

import android.graphics.Bitmap
import android.graphics.Canvas
import androidx.activity.ComponentActivity
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.mutableStateOf
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.test.assertTextContains
import androidx.compose.ui.test.assertTextEquals
import androidx.compose.ui.test.getBoundsInRoot
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performClick
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.height
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleOwner
import androidx.lifecycle.LifecycleRegistry
import androidx.lifecycle.compose.LocalLifecycleOwner
import dev.zigmini.app.ui.AppActions
import dev.zigmini.app.ui.RESOURCE_LOOK_MS
import dev.zigmini.app.ui.ThemeChoice
import dev.zigmini.app.ui.WorkDetailView
import dev.zigmini.app.ui.ZigApp
import dev.zigmini.app.ui.ZigColors
import dev.zigmini.app.ui.ZigTheme
import dev.zigmini.core.Amount
import dev.zigmini.core.ChatState
import dev.zigmini.core.GatewayEntry
import dev.zigmini.core.GatewaySocket
import dev.zigmini.core.ResourceRead
import dev.zigmini.core.Resources
import dev.zigmini.core.UiLanguage
import dev.zigmini.core.WorkItemKind
import dev.zigmini.core.WorkItemState
import dev.zigmini.core.WorkStatus
import dev.zigmini.core.WorkStatusItem
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

private val home = GatewayEntry("1".repeat(32), "https://home.example", 1, name = "서재")
private val office = GatewayEntry("2".repeat(32), "https://office.example", 2, name = "작업실")
private const val VALUES = "status-resources"

/** What the computer of a gateway uses on the work page (improvement 953): when the app asks, what stands still, and what the bars and the words say. */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], qualifiers = "w390dp-h844dp-xxhdpi")
class ResourceMetersScreenTest {
    @get:Rule val rule = createAndroidComposeRule<ComponentActivity>()

    private class Front : LifecycleOwner {
        val registry = LifecycleRegistry.createUnsafe(this)
        override val lifecycle: Lifecycle get() = registry
    }

    private val front = Front()
    private val ui = mutableStateOf(page())
    private var looks = 0
    private var forgets = 0

    private fun page(vararg reads: Pair<GatewayEntry, ResourceRead>) = UiState(
        screen = Screen.Chat, page = AppPage.Work, connection = GatewaySocket.State.OPEN, chat = ChatState(omo = "ready"),
        workStatus = WorkStatus(1, listOf(WorkStatusItem(WorkItemKind.Work, "w1", "main", "문서", WorkItemState.Waiting, "2026-12-31T00:00:00.000Z"))),
        gateways = listOf(home, office), activeGateway = home.gatewayId, resources = reads.associate { (entry, read) -> entry.gatewayId to read },
    )

    private fun start(first: UiState = page()) {
        front.registry.currentState = Lifecycle.State.RESUMED
        ui.value = first
        val actions = AppActions(readResources = { looks++ }, forgetResources = { forgets++ })
        rule.setContent { CompositionLocalProvider(LocalLifecycleOwner provides front) { ZigTheme(ThemeChoice.Light) { ZigApp(ui.value, actions) } } }
        rule.waitForIdle()
    }

    private fun show(state: UiState) {
        rule.runOnUiThread { ui.value = state }
        rule.waitForIdle()
    }

    private fun later(ms: Long) {
        rule.mainClock.advanceTimeBy(ms)
        rule.waitForIdle()
    }

    @Test
    fun theGatewaysAreAskedWhileTheWorkPageShowsAndNeitherBehindSomethingElseNorInTheBackground() {
        start()
        assertEquals("the page asks as soon as it shows", 1, looks)
        for (count in 2..3) {
            later(RESOURCE_LOOK_MS)
            assertEquals("and then once in each interval", count, looks)
        }
        assertEquals("nothing is forgotten meanwhile", 0, forgets)
        fun away(what: String, leave: () -> Unit, back: () -> Unit) {
            val asked = looks
            val forgotten = forgets
            leave()
            later(1_000)
            assertEquals("$what: the values are forgotten", forgotten + 1, forgets)
            later(4 * RESOURCE_LOOK_MS)
            assertEquals("$what: nothing is asked", asked, looks)
            back()
            later(100)
            assertEquals("$what: the way back asks at once", asked + 1, looks)
        }
        away("another page", { show(page().copy(page = AppPage.Chat)) }, { show(page()) })
        away("the detail of a work over the page", { show(page().copy(workDetail = WorkDetailView("w1"))) }, { show(page()) })
        fun lifecycle(state: Lifecycle.State) = rule.runOnUiThread { front.registry.currentState = state }
        away("the background", { lifecycle(Lifecycle.State.CREATED) }, { lifecycle(Lifecycle.State.RESUMED) })
    }

    @Test
    fun aConnectionThatEndsOrComesBackAsksAtOnceAndForgetsNothing() {
        start()
        show(page().copy(connection = GatewaySocket.State.CLOSED))
        assertEquals(2, looks)
        show(page())
        assertEquals(3 to 0, looks to forgets)
    }

    /** Whatever the gateway says, and before it says anything, what stands below the values stays where it is. */
    private fun guardThePageStandsStill() {
        start()
        fun below() = rule.onNodeWithTag("work-status").getBoundsInRoot().top.value
        val first = below()
        for (read in listOf(ResourceRead.Known(BUSY), ResourceRead.Known(Resources(null, null, null, null)), ResourceRead.Old, ResourceRead.Lost)) {
            show(page(home to read))
            assertEquals("$read", first, below(), 0.01f)
        }
    }

    @Test fun noAnswerMovesThePage() = guardThePageStandsStill()

    @Test @Config(fontScale = 1.5f) fun noAnswerMovesThePageWithLargeText() = guardThePageStandsStill()

    private fun valuesHeight() = rule.onNodeWithTag(VALUES).getBoundsInRoot().height

    @Test
    fun theFourValuesStandInOneLine() {
        start(page(home to ResourceRead.Known(BUSY)))
        assertTrue("one line: ${valuesHeight()}", valuesHeight() in 38.dp..46.dp)
    }

    @Test
    @Config(fontScale = 1.5f)
    fun theFourValuesTakeTwoLinesWithLargeText() {
        start(page(home to ResourceRead.Known(BUSY)))
        assertTrue("two lines: ${valuesHeight()}", valuesHeight() in 112.dp..136.dp)
    }

    @Test
    fun aRowOfTheOpenListKeepsTheHeightItOpenedWith() {
        fun row() = rule.onNodeWithTag("status-gateway-${office.gatewayId}")
        fun height() = row().getBoundsInRoot().height.value
        start()
        rule.onNodeWithTag("status-gateways").performClick()
        val open = height()
        show(page(office to ResourceRead.Lost))
        row().assertTextContains("Can't connect")
        assertEquals("an answer that comes late moves nothing", open, height(), 0.01f)
        rule.onNodeWithTag("status-gateway-${home.gatewayId}").performClick()
        rule.onNodeWithTag("status-gateways").performClick()
        assertTrue("a list that opens later is as short as in the mockup: ${height()} of $open", height() < open - 20f)
    }

    /** The lengths of the filled bars under the row of the gateway in use, in pixels from left to right. */
    private fun bars(): List<Int> {
        val place = rule.onNodeWithTag(VALUES).fetchSemanticsNode().boundsInWindow
        val base = rule.activity.window.decorView
        val bitmap = Bitmap.createBitmap(base.width, base.height, Bitmap.Config.ARGB_8888)
        rule.runOnIdle { base.draw(Canvas(bitmap)) }
        // A bar is 4dp high at the bottom of the values, so its middle is 2dp above.
        val y = (place.bottom - 2 * rule.density.density).toInt()
        val filled = (place.left.toInt() until place.right.toInt()).map { bitmap.getPixel(it, y) == ZigColors.Light.accentInk.toArgb() }
        return filled.fold(listOf(0)) { runs, on -> if (on) runs.dropLast(1) + (runs.last() + 1) else if (runs.last() > 0) runs + 0 else runs }.filter { it > 0 }
    }

    @Test
    fun eachBarIsAsLongAsItsShareAndAMissingValueHasNone() {
        start(page(home to ResourceRead.Known(Resources(0.5, Amount(3 * GIBIBYTE, 4 * GIBIBYTE), Amount(0, 100), null))))
        // 354dp less three gaps of 10dp, shared 0.7 : 1 : 1.12 : 1.
        val unit = 324f * rule.density.density / 3.82f
        val wanted = listOf(0.7f * 0.5f * unit, 0.75f * unit, 1.12f * 0.02f * unit)
        val seen = bars()
        assertEquals("three of the four values are known: $seen", wanted.size, seen.size)
        for ((length, bar) in wanted.zip(seen)) assertEquals("$seen", length, bar.toFloat(), 4f)
        show(page())
        assertEquals("before the first answer no bar is filled", emptyList<Int>(), bars())
    }

    @Test
    fun aScreenReaderHearsTheValuesUnderTheRowAndWithTheNameInTheList() {
        val korean = page(home to ResourceRead.Known(BUSY), office to ResourceRead.Old).copy(uiLanguage = UiLanguage.KO)
        val said = "CPU 32% 사용, RAM 24GB 가운데 15.6GB 사용, 디스크 995GB 가운데 620GB 사용, 엔진이 RAM 24GB 가운데 1.2GB 사용"
        start(korean)
        rule.onNodeWithTag(VALUES).assertTextEquals(said)
        rule.onNodeWithTag("status-gateways").performClick()
        rule.onNodeWithTag("status-gateway-${home.gatewayId}").assertTextEquals("서재", "사용 중 · 연결됨", "사용 중", said)
        rule.onNodeWithTag("status-gateway-${office.gatewayId}").assertTextEquals("작업실", "눌러서 전환", "업데이트하면 보입니다")
    }
}
