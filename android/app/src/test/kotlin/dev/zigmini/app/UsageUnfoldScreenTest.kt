package dev.zigmini.app

import androidx.activity.ComponentActivity
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshots.Snapshot
import androidx.compose.ui.MotionDurationScale
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.click
import androidx.compose.ui.test.getUnclippedBoundsInRoot
import androidx.compose.ui.test.hasAnyAncestor
import androidx.compose.ui.test.hasScrollAction
import androidx.compose.ui.test.hasTestTag
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performSemanticsAction
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import dev.zigmini.app.ui.AppActions
import dev.zigmini.app.ui.UsageView
import dev.zigmini.app.ui.WorkDetailView
import dev.zigmini.app.ui.ZigApp
import dev.zigmini.app.ui.ZigTheme
import dev.zigmini.core.GatewayEntry
import dev.zigmini.core.GatewaySocket
import dev.zigmini.core.UiLanguage
import dev.zigmini.core.Usage
import dev.zigmini.core.UsageAccount
import dev.zigmini.core.UsageFailure
import dev.zigmini.core.UsageProvider
import dev.zigmini.core.UsageState
import dev.zigmini.core.UsageWindow
import dev.zigmini.core.WorkStatus
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import kotlin.math.abs

private const val BELOW = "status-gateways"

/**
 * How the subscription usage comes and goes (improvement 999): the answer of the gateway comes some time after the page opened, and what stands under
 * the usage makes way for it as for everything else that unfolds (ui/Motion.kt). The test's clock goes frame by frame.
 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], qualifiers = "w390dp-h844dp-xxhdpi")
class UsageUnfoldScreenTest {
    /** Android's switch for animations. */
    private var animations = 1f
    @get:Rule val rule = createAndroidComposeRule<ComponentActivity>(effectContext = object : MotionDurationScale { override val scaleFactor get() = animations })

    private val home = GatewayEntry("1".repeat(32), "https://gateway-1.example", 1, name = "Home")
    private val office = GatewayEntry("2".repeat(32), "https://gateway-2.example", 2, name = "Office")

    private var state by mutableStateOf(
        UiState(
            screen = Screen.Chat, connection = GatewaySocket.State.OPEN, uiLanguage = UiLanguage.EN,
            workStatus = WorkStatus(1, emptyList()), gateways = listOf(home, office), activeGateway = home.gatewayId,
        ),
    )

    private fun week(used: Int, model: String? = null) = UsageWindow(if (model == null) "7d" else "7d $model", model, 604_800, used, null)
    private fun account(provider: UsageProvider, number: Int, vararg windows: UsageWindow) =
        UsageAccount(provider, number, "login-$number", number == 1, UsageState.Ok, windows.toList(), null)

    /** Three rows: the week of two Claude accounts and that of one of its models, and the week of a ChatGPT account. */
    private fun values(used: Int) = UsageView(
        supported = true,
        usage = Usage(listOf(
            account(UsageProvider.Claude, 1, week(used), week(used, "fable")), account(UsageProvider.Claude, 2, week(used)), account(UsageProvider.ChatGpt, 1, week(used)),
        ), null),
    )

    /** The panel asks like in the app: a read begins when it is seen and the gateway has not answered yet. */
    private val actions = AppActions(
        readUsage = { if (state.usage.usage == null && state.usage.supported == null) state = state.copy(usage = state.usage.copy(loading = true)) },
        setSideFolded = { state = state.copy(sideFolded = it) },
    )

    private fun show(page: AppPage = AppPage.Work, usage: UsageView = UsageView()) {
        state = state.copy(page = page, usage = usage)
        rule.setContent { ZigTheme(lowSpec = state.lowSpec) { ZigApp(state, actions) } }
        rule.waitForIdle()
    }

    private fun frame() {
        Snapshot.sendApplyNotifications()
        rule.mainClock.advanceTimeByFrame()
    }

    private fun there(tag: String) = rule.onAllNodesWithTag(tag).fetchSemanticsNodes().isNotEmpty()
    private fun top(tag: String = BELOW) = rule.onNodeWithTag(tag).getUnclippedBoundsInRoot().top.value

    /** [seen] on every frame of [millis] from [change] on. */
    private fun <T> way(millis: Int = 480, seen: () -> T, change: () -> Unit): List<T> {
        rule.mainClock.autoAdvance = false
        change()
        return List(millis / 16) {
            frame()
            seen()
        }
    }

    private fun rest() {
        rule.mainClock.autoAdvance = true
        rule.waitForIdle()
    }

    /** The [steps] go one way from [from] to where they end, in [millis] and without a leap. */
    private fun verifyGlide(what: String, from: Float, steps: List<Float>, millis: Int) {
        val way = listOf(from) + steps
        val to = steps.last()
        val long = abs(to - from)
        assertTrue("$what: it moves: $way", long > 20f)
        assertTrue("$what: one way only: $way", way.zipWithNext().all { (a, b) -> if (to > from) b >= a else b <= a })
        assertTrue("$what: no leap: $way", way.zipWithNext().all { (a, b) -> abs(b - a) < long / 5 })
        assertTrue("$what: not there too early: $way", steps[millis / 16 - 3] != to)
        assertEquals("$what: there after ${millis}ms: $way", to, steps[millis / 16 + 3], 0.5f)
    }

    @Test
    fun theUsageUnfoldsOnceHoweverSoonTheAnswerComes() {
        show(AppPage.Chat)
        for (wait in listOf(100, 500, 3000, 12_000)) {
            state = state.copy(page = AppPage.Chat, usage = UsageView())
            rest()
            rule.mainClock.autoAdvance = false
            state = state.copy(page = AppPage.Work)
            while (!there(BELOW)) frame()
            val first = top()
            assertEquals("$wait ms: nothing moves before the answer", setOf(first), way(wait, ::top) {}.toSet())
            verifyGlide("$wait ms", first, way(seen = ::top) { state = state.copy(usage = values(58)) }, 240)
            rest()
            assertTrue(there("usage-title"))
        }
    }

    @Test
    fun aGatewayWithoutTheUsageMovesNothing() {
        show()
        val first = top()
        val asked = way(200, ::top) { state = state.copy(usage = UsageView(loading = true)) }
        assertEquals(setOf(first), (asked + way(seen = ::top) { state = state.copy(usage = UsageView(supported = false)) }).toSet())
        assertFalse(there("usage-panel"))
    }

    @Test
    fun theUsageOfOneGatewayFoldsAwayAndThatOfTheNextUnfoldsWithItsRows() {
        show(usage = values(58))
        val open = top()
        rule.onAllNodesWithTag("usage-details-claude")[0].performClick()
        rest()
        val details = top()
        val left = way(seen = ::top) { state = state.copy(usage = UsageView(), activeGateway = office.gatewayId) }
        verifyGlide("the one that leaves", details, left, 180)
        assertFalse(there("usage-panel"))
        verifyGlide("the one that comes", left.last(), way(seen = ::top) { state = state.copy(usage = values(20)) }, 240)
        assertEquals(open, top(), 0.5f)
        assertEquals("the rows, not the accounts that were open", listOf(true, false), listOf(there("usage-limit"), there("usage-details")))
        // An answer that comes while the old one still folds away turns it back from there.
        rule.onAllNodesWithTag("usage-details-claude")[0].performClick()
        rest()
        val turned = way(96, ::top) { state = state.copy(usage = UsageView()) }
        val back = way(seen = ::top) { state = state.copy(usage = values(70)) }
        assertTrue("on its way: $turned", turned.last() < details - 40f && turned.last() > left.last() + 5f)
        assertTrue("no leap: $turned $back", (turned + back).zipWithNext().all { (a, b) -> abs(b - a) < (details - left.last()) / 5 })
        assertEquals(open, back.last(), 0.5f)
        assertEquals("the rows again", listOf(true, false), listOf(there("usage-limit"), there("usage-details")))
    }

    @Test
    fun newValuesAndTheWayBackToThePageMoveNothing() {
        show(usage = values(58))
        val first = top()
        assertEquals("a new read", setOf(first), way(seen = ::top) { state = state.copy(usage = values(58).copy(loading = true)) }.toSet())
        assertEquals("its values", setOf(first), way(seen = ::top) { state = state.copy(usage = values(97)) }.toSet())
        state = state.copy(page = AppPage.Chat)
        rest()
        rule.mainClock.autoAdvance = false
        state = state.copy(page = AppPage.Work)
        while (!there(BELOW)) frame()
        assertEquals("the page that opens again", setOf(first), (listOf(top()) + way(seen = ::top) {}).toSet())
    }

    @Test
    fun aReadThatFailsOrIsRefusedUnfoldsItsWordsAndOnlyTheAnswerMovesThePageAgain() {
        show()
        val oneRow = UsageView(supported = true, usage = Usage(listOf(account(UsageProvider.ChatGpt, 1, week(58))), null))
        for (failure in UsageFailure.entries) for ((rows, answer) in listOf("one row" to oneRow, "three rows" to values(58))) {
            val what = "$failure, then $rows"
            state = state.copy(usage = UsageView(loading = true))
            rest()
            assertFalse("$what: the first read shows nothing", there("usage-panel"))
            val failed = UsageView(failure = failure)
            verifyGlide("$what: the words", top(), way(seen = ::top) { state = state.copy(usage = failed) }, 240)
            assertEquals("$what: only a failure is tried again by hand", listOf(true, failure == UsageFailure.Failed), listOf(there("usage-notice"), there("usage-retry")))
            val (from, title) = top() to top("usage-title")
            val again = way(seen = ::top) { if (failure == UsageFailure.Failed) rule.onNodeWithTag("usage-retry").performClick() else actions.readUsage(false) }
            assertTrue("$what: it reads again", state.usage.loading)
            val lost = way(seen = ::top) { state = state.copy(usage = failed) }
            assertEquals("$what: neither a new try nor another failure moves anything", setOf(from), (again + lost).toSet())
            way(200, ::top) { state = state.copy(usage = failed.copy(loading = true)) }
            val steps = way(seen = { top() to top("usage-title") }) { state = state.copy(usage = answer) }
            verifyGlide("$what: the values", from, steps.map { it.first }, 240)
            assertEquals("$what: the title stays", setOf(title), steps.map { it.second }.toSet())
            assertFalse(there("usage-notice"))
        }
    }

    private fun scroll(page: SemanticsMatcher, down: Dp) {
        rule.onNode(page).performSemanticsAction(SemanticsActions.ScrollBy) { it(0f, with(rule.density) { down.toPx() }) }
        rest()
    }

    /** The usage unfolds and folds out of sight above who has scrolled [page] down, and in sight for who is at its start. */
    private fun guardThePlace(page: SemanticsMatcher) {
        for ((what, down) in listOf("in the page" to 60.dp, "at its end" to 5000.dp)) {
            scroll(page, down)
            val place = top("work-status")
            fun still(steps: List<Float>) = assertTrue("$what: $place and then $steps", steps.all { abs(it - place) < 0.5f })
            still(way(seen = { top("work-status") }) { state = state.copy(usage = values(58)) })
            assertTrue("$what: the usage is there", there("usage-panel"))
            still(way(seen = { top("work-status") }) { state = state.copy(usage = UsageView()) })
            rest()
        }
        // At its start the page shows the usage coming.
        scroll(page, (-5000).dp)
        verifyGlide("at the start", top("work-status"), way(seen = { top("work-status") }) { state = state.copy(usage = values(58)) }, 240)
    }

    @Test
    @Config(qualifiers = "w390dp-h560dp-xxhdpi")
    fun whoReadsFurtherDownThePageKeepsHisPlace() {
        show()
        val page = hasScrollAction() and hasAnyAncestor(hasTestTag("work-page"))
        guardThePlace(page)
        // Behind the detail of a work the page goes, and comes back at its place with the usage in it from the start.
        rest()
        scroll(page, 260.dp)
        val place = top("work-status")
        state = state.copy(workDetail = WorkDetailView("w1"))
        rest()
        assertFalse("the page is gone", there("work-page"))
        state = state.copy(workDetail = null)
        rest()
        assertEquals(place, top("work-status"), 0.5f)
    }

    @Test
    @Config(qualifiers = "w800dp-h480dp-xxhdpi")
    fun whoReadsFurtherDownTheSideColumnKeepsHisPlace() {
        show(AppPage.Chat)
        guardThePlace(hasTestTag("side-column"))
    }

    @Test
    fun aPressWhileItUnfoldsReachesOnlyWhatIsSeenThere() {
        show()
        rule.mainClock.autoAdvance = false
        state = state.copy(usage = values(58))
        var hidden = 0
        repeat(14) {
            frame()
            val edge = top()
            val row = rule.onNodeWithTag(BELOW).getUnclippedBoundsInRoot()
            for (index in rule.onAllNodesWithTag("usage-details-claude").fetchSemanticsNodes().indices) {
                val button = rule.onAllNodesWithTag("usage-details-claude")[index].getUnclippedBoundsInRoot()
                val (x, y) = (button.left + button.right) / 2 to (button.top + button.bottom) / 2
                if (y.value <= edge || y in row.top..row.bottom) continue
                hidden++
                rule.onRoot().performTouchInput { click(Offset(x.toPx(), y.toPx())) }
            }
        }
        assertTrue("some buttons lay under the edge on the way", hidden > 0)
        rest()
        assertFalse("none of them took a press", there("usage-details"))

        // A press on the row that moves opens its list, and a finger that the page moves away from presses nothing that came under it.
        state = state.copy(usage = UsageView())
        rest()
        rule.mainClock.autoAdvance = false
        state = state.copy(usage = values(58))
        repeat(4) { frame() }
        rule.onNodeWithTag(BELOW).performTouchInput { down(center) }
        frame()
        rule.onNodeWithTag(BELOW).performTouchInput { up() }
        repeat(20) { frame() }
        assertTrue("the list of the gateways", there("status-gateway-${office.gatewayId}"))
        assertFalse(there("usage-details"))
    }

    @Test
    fun inTheLowSpecLookAndWithAnimationsOffItIsThereAtOnce() {
        state = state.copy(lowSpec = true)
        show()
        val shut = top()
        val lowSpec = way(seen = ::top) { state = state.copy(usage = values(58)) }
        assertTrue("$lowSpec", lowSpec.last() > shut + 40f && lowSpec.drop(1).toSet().size == 1)
        state = state.copy(lowSpec = false, usage = UsageView())
        rest()
        animations = 0f
        val off = way(seen = ::top) { state = state.copy(usage = values(58)) }
        assertEquals("$off", setOf(lowSpec.last()), off.drop(2).toSet())
    }

    @Test
    @Config(qualifiers = "w800dp-h967dp-xxhdpi")
    fun inTheSideColumnItUnfoldsBehindTheButtonThatStaysAndInTheStripItsNumberDoes() {
        show(AppPage.Chat)
        fun fold() = rule.onAllNodesWithTag("side-fold").fetchSemanticsNodes().map { it.boundsInRoot }
        val button = fold()
        val drawing = top("work-status")
        val steps = way(seen = { top("work-status") to fold() }) { state = state.copy(usage = values(58)) }
        verifyGlide("the column", drawing, steps.map { it.first }, 240)
        assertEquals("one button at one place", setOf(button), steps.map { it.second }.toSet())
        for ((from, to) in listOf(UsageView() to values(58), values(58) to UsageView())) {
            state = state.copy(sideFolded = false, usage = from)
            rest()
            way(64, ::fold) { state = state.copy(usage = to) }
            rule.onNodeWithTag("side-fold").performClick()
            rest()
            assertTrue("a press on the way folds the column", state.sideFolded && there("side-strip"))
        }

        assertFalse(there("side-usage"))
        val works = top("side-works")
        verifyGlide("the strip", works, way(seen = { top("side-works") }) { state = state.copy(usage = values(58)) }, 240)
        verifyGlide("the strip, back", top("side-works"), way(seen = { top("side-works") }) { state = state.copy(usage = UsageView()) }, 180)
        assertEquals(works, top("side-works"), 0.5f)
    }
}
