package dev.zigmini.app

import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Paint
import android.os.SystemClock
import android.view.KeyEvent
import android.view.MotionEvent
import android.view.View
import android.view.WindowManager
import android.view.inspector.WindowInspector
import androidx.activity.ComponentActivity
import androidx.compose.runtime.mutableStateOf
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.assert
import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.assertHasClickAction
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertIsEnabled
import androidx.compose.ui.test.assertIsNotDisplayed
import androidx.compose.ui.test.assertIsNotEnabled
import androidx.compose.ui.test.assertIsNotSelected
import androidx.compose.ui.test.assertIsSelected
import androidx.compose.ui.test.assertTextContains
import androidx.compose.ui.test.assertTextEquals
import androidx.compose.ui.test.getBoundsInRoot
import androidx.compose.ui.test.hasAnyAncestor
import androidx.compose.ui.test.hasTestTag
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.AndroidComposeTestRule
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.test.performSemanticsAction
import androidx.compose.ui.text.TextLayoutResult
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.height
import androidx.compose.ui.unit.width
import dev.zigmini.app.ui.AppActions
import dev.zigmini.app.ui.ThemeChoice
import dev.zigmini.app.ui.ZigApp
import dev.zigmini.app.ui.ZigColors
import dev.zigmini.app.ui.ZigTheme
import dev.zigmini.core.ChatState
import dev.zigmini.core.GatewayEntry
import dev.zigmini.core.GatewaySocket
import dev.zigmini.core.ResourceRead
import dev.zigmini.core.Resources
import dev.zigmini.core.UiLanguage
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
import java.io.File
import kotlin.math.abs

private const val BOX = "status-gateways"

private fun gateway(number: Int, name: String) = GatewayEntry(number.toString(16).repeat(32).take(32), "https://gateway-$number.example", number.toLong(), name = name)

private val home = gateway(1, "지그")
private val office = gateway(2, "오피스")
private val lab = gateway(3, "작업실")

/** The work page with [entries], of which the first one is in use. */
private fun workPage(vararg entries: GatewayEntry) = UiState(
    screen = Screen.Chat, page = AppPage.Work, connection = GatewaySocket.State.OPEN, chat = ChatState(omo = "ready"),
    workStatus = WorkStatus(1, emptyList()), gateways = entries.toList(), activeGateway = entries.first().gatewayId,
)

/** What shows the gateways, for the guards below: the app itself, or a mutant of the row alone. [picked] are the gateways it was asked to switch to. */
internal class GatewayStage(val rule: AndroidComposeTestRule<*, *>, val picked: MutableList<String>, val show: (UiState) -> Unit) {
    fun box() = rule.onNodeWithTag(BOX)
    fun row(entry: GatewayEntry) = rule.onNodeWithTag("status-gateway-${entry.gatewayId}")
}

/** Mutation guard: the gateway in use is one row, and a press on it opens the list, which marks that gateway. */
internal fun guardTheRowOpensTheList(stage: GatewayStage) = with(stage) {
    show(workPage(home, office, lab))
    box().assertTextEquals("지그", "Connected")
    for (entry in listOf(home, office, lab)) row(entry).assertDoesNotExist()
    box().performClick()
    row(home).assertIsDisplayed().assertIsSelected().assertTextContains("In use · connected")
    for (entry in listOf(office, lab)) row(entry).assertIsDisplayed().assertIsNotSelected().assertTextContains("Tap to switch")
}

/** Mutation guard: a press on another gateway switches to it once, one on the gateway in use changes nothing, and both close the list. */
internal fun guardAPickSwitchesOnce(stage: GatewayStage) = with(stage) {
    picked.clear()
    show(workPage(home, office, lab))
    for ((entry, asked) in listOf(home to emptyList<String>(), office to listOf(office.gatewayId))) {
        box().performClick()
        row(entry).performClick()
        row(entry).assertDoesNotExist()
        rule.runOnIdle { assertEquals(asked, picked) }
    }
}

/** Mutation guard: while the app asks a gateway for its state, neither the row nor its open list takes a press. */
internal fun guardABusyAppTakesNoPress(stage: GatewayStage) = with(stage) {
    picked.clear()
    val page = workPage(home, office)
    show(page)
    box().assertIsEnabled().performClick()
    row(office).assertIsEnabled()
    show(page.copy(busy = true))
    box().assertIsNotEnabled()
    row(office).assertIsNotEnabled().performClick()
    rule.runOnIdle { assertEquals(emptyList<String>(), picked) }
}

/** Mutation guard: the row tells the connection in its own words, and the open list in the words of a list. */
internal fun guardTheConnectionIsTold(stage: GatewayStage) = with(stage) {
    val page = workPage(home, office)
    show(page)
    box().performClick()
    for ((connection, word) in listOf(
        GatewaySocket.State.OPEN to "Connected", GatewaySocket.State.CONNECTING to "Connecting…",
        GatewaySocket.State.CLOSED to "Disconnected", GatewaySocket.State.UNAUTHORIZED to "Disconnected",
    )) {
        show(page.copy(connection = connection))
        box().assertTextEquals("지그", word)
        row(home).assertTextContains("In use · ${word.lowercase()}")
        row(office).assertTextContains("Tap to switch")
    }
}

/** Mutation guard: each gateway in the list tells what its own computer uses, or why it does not (improvement 953). */
internal fun guardTheListTellsWhatEachComputerUses(stage: GatewayStage): Unit = with(stage) {
    show(workPage(home, office, lab).copy(resources = mapOf(
        home.gatewayId to ResourceRead.Known(Resources(0.5, null, null, null)), office.gatewayId to ResourceRead.Old,
    )))
    box().performClick()
    row(home).assertTextContains("50% of the CPU used, RAM: no value, Disk: no value, Engine: no value")
    row(office).assertTextContains("Update it to see these")
    row(lab).assertTextContains("Reading what the computer uses")
}

/**
 * The gateways on the work page: the one in use in one row that opens the list of them all, as the model in the head of the
 * chat does (improvements 173 and 959).
 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], qualifiers = "w390dp-h844dp-xxhdpi")
class StatusGatewaysScreenTest {
    @get:Rule val rule = createAndroidComposeRule<ComponentActivity>()

    private val theme = mutableStateOf(ThemeChoice.Light)
    private val ui = mutableStateOf<UiState?>(null)
    private val picked = mutableListOf<String>()
    private val stage = GatewayStage(rule, picked) { next ->
        val first = ui.value == null
        rule.runOnUiThread { ui.value = next }
        if (first) rule.setContent { ZigTheme(theme.value) { ui.value?.let { ZigApp(it, AppActions(selectGateway = { id -> picked.add(id) })) } } }
        rule.waitForIdle()
    }

    private fun popup(): View = WindowInspector.getGlobalWindowViews().single { it !== rule.activity.window.decorView && it.width > 0 }

    /** The screen with the open list over it: the list has a window of its own. */
    private fun picture(): Bitmap {
        rule.waitForIdle()
        val base = rule.activity.window.decorView
        val bitmap = Bitmap.createBitmap(base.width, base.height, Bitmap.Config.ARGB_8888)
        rule.runOnIdle {
            val canvas = Canvas(bitmap)
            base.draw(canvas)
            for (view in WindowInspector.getGlobalWindowViews()) {
                if (view === base || view.width == 0) continue
                val at = view.layoutParams as WindowManager.LayoutParams
                canvas.save()
                canvas.translate(at.x.toFloat(), at.y.toFloat())
                view.draw(canvas)
                canvas.restore()
            }
        }
        return bitmap
    }

    private fun capture(name: String) {
        File("build/screenshots").apply { mkdirs() }.resolve("$name.png").outputStream().use { picture().compress(Bitmap.CompressFormat.PNG, 100, it) }
    }

    @Test fun theGatewayInUseStandsInOneRowThatOpensTheList() = guardTheRowOpensTheList(stage)

    @Test fun aPressInTheListSwitchesOnceAndOnTheGatewayInUseChangesNothing() = guardAPickSwitchesOnce(stage)

    @Test fun aBusyAppTakesNoPressOnTheRowAndInItsList() = guardABusyAppTakesNoPress(stage)

    @Test fun theRowAndTheListTellTheConnection() = guardTheConnectionIsTold(stage)

    @Test fun theListTellsWhatEachComputerUses() = guardTheListTellsWhatEachComputerUses(stage)

    @Test
    fun theDotHasTheColourOfTheConnection() {
        val page = workPage(home, office)
        for ((connection, colour) in listOf(
            GatewaySocket.State.OPEN to ZigColors.Light.ok, GatewaySocket.State.CONNECTING to ZigColors.Light.icon, GatewaySocket.State.CLOSED to ZigColors.Light.danger,
        )) {
            stage.show(page.copy(connection = connection))
            val row = stage.box().fetchSemanticsNode().boundsInWindow
            // The dot is 7dp wide at the start of the row; its middle is 3.5dp in.
            val inside = (3.5f * rule.density.density).toInt()
            assertEquals("the dot while $connection", colour.toArgb(), picture().getPixel(row.left.toInt() + inside, row.center.y.toInt()))
        }
    }

    @Test
    fun aPressBesideTheListAndBackCloseItAndPickNothing() {
        stage.show(workPage(home, office))
        val beside: (View) -> Unit = { view ->
            val at = SystemClock.uptimeMillis()
            val down = MotionEvent.obtain(at, at, MotionEvent.ACTION_DOWN, -40f, -40f, 0)
            view.dispatchTouchEvent(down)
            down.recycle()
        }
        val back: (View) -> Unit = { view -> for (action in listOf(KeyEvent.ACTION_DOWN, KeyEvent.ACTION_UP)) view.dispatchKeyEvent(KeyEvent(action, KeyEvent.KEYCODE_BACK)) }
        for (leave in listOf(beside, back)) {
            stage.box().performClick()
            stage.row(office).assertIsDisplayed()
            rule.runOnIdle { leave(popup()) }
            stage.row(office).assertDoesNotExist()
            stage.box().assertIsDisplayed()
        }
        rule.runOnIdle { assertEquals(emptyList<String>(), picked) }
    }

    @Test
    fun tenGatewaysTakeTheRoomOfTwoAndTheListScrollsInItself() {
        val ten = List(10) { gateway(it + 1, "컴퓨터 ${it + 1}") }
        fun below() = rule.onNodeWithTag("work-status").getBoundsInRoot().top
        stage.show(workPage(ten[0], ten[1]))
        val withTwo = below()
        stage.show(workPage(*ten.toTypedArray()))
        assertEquals("the work status stays where it is", withTwo, below())
        assertTrue("one row", stage.box().getBoundsInRoot().height in 44.dp..52.dp)

        stage.box().performClick()
        stage.row(ten.last()).assertIsNotDisplayed().performScrollTo().assertIsDisplayed()
        assertEquals("the page did not move", withTwo, below())
        stage.row(ten.last()).performClick()
        rule.runOnIdle { assertEquals(listOf(ten.last().gatewayId), picked) }
    }

    @Test
    @Config(qualifiers = "w416dp-h657dp-xxhdpi")
    fun tenGatewaysLeaveTryAgainOnTheScreenOfAGatewayThatCannotBeReached() {
        val ten = List(10) { gateway(it + 1, "컴퓨터 ${it + 1}") }
        stage.show(workPage(*ten.toTypedArray()).copy(screen = Screen.Unreachable, connection = GatewaySocket.State.CLOSED, gatewayFailure = GatewayFailure.Reason.Refused))
        rule.onNodeWithTag("gateway-unreachable-retry").assertIsDisplayed()
        stage.box().assertTextEquals("컴퓨터 1", "Disconnected").performClick()
        rule.runOnIdle {
            val list = popup()
            val left = (list.layoutParams as WindowManager.LayoutParams).x
            val right = rule.activity.window.decorView.width - left - list.width
            assertTrue("the list opens in the middle: $left left, $right right", left > 0 && abs(left - right) <= 3)
        }
        stage.row(ten.last()).performScrollTo().performClick()
        rule.runOnIdle { assertEquals(listOf(ten.last().gatewayId), picked) }
    }

    /** A very long name is cut in its row; the state behind it and the arrow stay whole and on the screen. */
    private fun guardLongName(lang: UiLanguage, state: String) {
        val long = gateway(1, "회의실 창가 쪽 책상 위에 놓아둔 오래된 맥 미니 두 번째 컴퓨터")
        stage.show(workPage(long, office).copy(uiLanguage = lang, connection = GatewaySocket.State.CLOSED))
        fun cut(text: String): Boolean {
            val layouts = mutableListOf<TextLayoutResult>()
            rule.onNode(hasText(text) and hasAnyAncestor(hasTestTag(BOX)), useUnmergedTree = true).performSemanticsAction(SemanticsActions.GetTextLayoutResult) { it(layouts) }
            assertEquals("$text stands in one line", 1, layouts.single().lineCount)
            return layouts.single().isLineEllipsized(0)
        }
        assertTrue("the name is cut", cut(long.name!!))
        assertFalse("the state is whole", cut(state))
        val name = rule.onNode(hasText(long.name!!) and hasAnyAncestor(hasTestTag(BOX)), useUnmergedTree = true).getBoundsInRoot()
        assertTrue("some of the name is left: ${name.width}", name.width >= 60.dp)
        val row = stage.box().getBoundsInRoot()
        val screen = rule.activity.resources.configuration.screenWidthDp.dp
        assertTrue("the row ends in the page: $row", row.right <= screen - 18.dp)
    }

    @Test fun aLongNameIsCutAndTheStateIsNot() = guardLongName(UiLanguage.KO, "연결 끊김")

    @Test
    @Config(fontScale = 2f)
    fun aLongNameIsCutAndTheStateIsNotWithLargeText() = guardLongName(UiLanguage.EN, "Disconnected")

    @Test
    fun aScreenReaderHearsTheNameTheStateAndThatTheRowOpensAList() {
        stage.show(workPage(home, office).copy(uiLanguage = UiLanguage.KO))
        stage.box().assertTextEquals("지그", "연결됨").assertHasClickAction()
            .assert(SemanticsMatcher.expectValue(SemanticsProperties.Role, Role.DropdownList))
    }

    /** A picture of the user's own: a white disc on green, which no part of Zig looks like. */
    private fun ownPicture() = Bitmap.createBitmap(96, 96, Bitmap.Config.ARGB_8888).apply {
        eraseColor(0xFF1F7A4D.toInt())
        Canvas(this).drawCircle(48f, 48f, 22f, Paint(Paint.ANTI_ALIAS_FLAG).apply { color = -1 })
    }.asImageBitmap()

    /**
     * Improvement 933: a gateway without a picture of its own shows the built-in Zig, and one with the user's picture keeps it.
     * The row and its open list are captured in both themes at the size of the test that calls this.
     */
    private fun captureThePictures(size: String) {
        stage.show(workPage(home, office).copy(gatewayAvatars = mapOf(office.gatewayId to ownPicture()), uiLanguage = UiLanguage.KO))
        capture("zig-gateways-$size-row")
        stage.box().performClick()
        for ((tag, entry) in listOf("agent-avatar-default" to home, "agent-avatar-custom" to office)) {
            rule.onAllNodes(hasTestTag(tag) and hasAnyAncestor(hasTestTag("status-gateway-${entry.gatewayId}")), useUnmergedTree = true).assertCountEquals(1)
        }
        for (choice in listOf(ThemeChoice.Light, ThemeChoice.Dark)) {
            rule.runOnIdle { theme.value = choice }
            capture("zig-gateways-$size-${choice.wire}")
        }
    }

    @Test
    fun thePhoneListShowsZigBesideAPictureOfTheUsersOwn() = captureThePictures("phone390")

    @Test
    @Config(qualifiers = "w416dp-h657dp-xxhdpi")
    fun theClosedFoldListShowsZigBesideAPictureOfTheUsersOwn() = captureThePictures("fold8-closed")

    @Test
    @Config(qualifiers = "w932dp-h704dp-420dpi")
    fun theOpenFoldListShowsZigBesideAPictureOfTheUsersOwn() = captureThePictures("fold8-open")

    @Test
    fun oneGatewayHasItsRowOnTheWorkPageAndNoneOnTheScreenOfAGatewayThatCannotBeReached() {
        stage.show(workPage(home))
        stage.box().assertTextEquals("지그", "Connected").performClick()
        stage.row(home).assertIsDisplayed().assertIsSelected().performClick()
        rule.onNodeWithTag("status-resources").assertIsDisplayed()
        stage.show(workPage(home).copy(screen = Screen.Unreachable, connection = GatewaySocket.State.CLOSED, gatewayFailure = GatewayFailure.Reason.Refused))
        for (tag in listOf(BOX, "status-resources")) rule.onAllNodesWithTag(tag).assertCountEquals(0)
    }

    @Test
    fun theListOfAGatewayThatCannotBeReachedHasNoValues() {
        stage.show(workPage(home, office).copy(screen = Screen.Unreachable, connection = GatewaySocket.State.CLOSED, gatewayFailure = GatewayFailure.Reason.Refused))
        rule.onAllNodesWithTag("status-resources").assertCountEquals(0)
        stage.box().performClick()
        stage.row(office).assertTextEquals("오피스", "Tap to switch")
    }
}
