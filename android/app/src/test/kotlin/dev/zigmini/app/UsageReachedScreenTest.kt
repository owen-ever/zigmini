package dev.zigmini.app

import android.graphics.Bitmap
import androidx.activity.ComponentActivity
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.MotionDurationScale
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.unit.dp
import dev.zigmini.app.ui.AppActions
import dev.zigmini.app.ui.UsageView
import dev.zigmini.app.ui.ZigApp
import dev.zigmini.app.ui.ZigTheme
import dev.zigmini.core.GatewaySocket
import dev.zigmini.core.ModelChoice
import dev.zigmini.core.ModelInfo
import dev.zigmini.core.UiLanguage
import dev.zigmini.core.Usage
import dev.zigmini.core.UsageAccount
import dev.zigmini.core.UsageProvider
import dev.zigmini.core.UsageState
import dev.zigmini.core.UsageWindow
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
import java.time.ZoneId
import java.time.format.DateTimeFormatter

private const val WEEK_SAID = "Usage: 42% left. The weekly limit of Claude account 1 (the pinned account), which the default agent's model uses"

/**
 * The mark of a used-up 5-hour limit on the folded side column (improvement 1062, ui/SideColumn.kt). The number there is the week of the default agent's
 * account, so without the mark nobody sees that an account gives nothing for some hours.
 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], qualifiers = "w805dp-h967dp-xhdpi")
class UsageReachedScreenTest {
    @get:Rule val rule = createAndroidComposeRule<ComponentActivity>(effectContext = object : MotionDurationScale { override val scaleFactor = 0f })

    private val start = System.currentTimeMillis()
    private fun inMinutes(minutes: Long) = Instant.ofEpochMilli(start + minutes * 60_000).toString()
    private fun session(used: Int, resetsAt: String?) = UsageWindow("5h", null, 18_000, used, resetsAt)
    private fun account(provider: UsageProvider, number: Int, week: Int, session: UsageWindow?) = UsageAccount(
        provider, number, "login-$number", provider == UsageProvider.Claude && number == 1, UsageState.Ok,
        listOfNotNull(session, UsageWindow("7d", null, 604_800, week, null)), null,
    )
    private fun answer(claude: UsageWindow?, chatGpt: UsageWindow?) = UsageView(
        supported = true, usage = Usage(listOf(account(UsageProvider.Claude, 1, 58, claude), account(UsageProvider.ChatGpt, 2, 16, chatGpt)), null),
    )

    private var state by mutableStateOf(
        UiState(
            screen = Screen.Chat, connection = GatewaySocket.State.OPEN, uiLanguage = UiLanguage.EN, sideFolded = true, lowSpec = true,
            models = ModelInfo(current = ModelChoice("anthropic-subscription", "opus", "Opus")), usage = answer(null, null),
        ),
    )

    private fun show() = rule.setContent { ZigTheme(lowSpec = state.lowSpec) { ZigApp(state, AppActions()) } }

    /** What the eye, the finger and TalkBack get of the tile: the picture of the strip, the place of both tiles and the words. */
    private class Seen(val picture: Bitmap, val tiles: List<Rect>, val said: String)

    private fun seen(): Seen {
        val screen = rule.drawnScreen()
        fun place(tag: String) = rule.onNodeWithTag(tag).fetchSemanticsNode().boundsInRoot
        val strip = place("side-strip")
        val said = rule.onNodeWithTag("side-usage").fetchSemanticsNode().config[SemanticsProperties.ContentDescription].single()
        return Seen(
            Bitmap.createBitmap(screen, strip.left.toInt(), strip.top.toInt(), strip.width.toInt(), strip.height.toInt()),
            listOf("side-usage", "side-works").map { place(it).translate(-strip.left, -strip.top) }, said,
        )
    }

    private fun seen(usage: UsageView): Seen {
        state = state.copy(usage = usage)
        return seen()
    }

    private fun assertPlain(what: String, plain: Seen, now: Seen) {
        assertEquals(what, WEEK_SAID, now.said)
        assertEquals(what, plain.tiles, now.tiles)
        assertTrue("$what: the same picture", plain.picture.sameAs(now.picture))
    }

    @Test
    fun whileNobodyIsAtTheFiveHourLimitTheStripIsWhatItWas() {
        show()
        val plain = seen()
        assertEquals(WEEK_SAID, plain.said)
        assertPlain("a little is left", plain, seen(answer(session(99, inMinutes(60)), session(0, null))))
        assertPlain("the reset has passed", plain, seen(answer(null, session(100, inMinutes(-1)))))
    }

    @Test
    fun anAccountOfAnyProviderAtTheLimitPutsOneMarkInTheCornerAndIsNamed() {
        show()
        val plain = seen()
        val marked = seen(answer(null, session(100, null)))
        assertEquals("$WEEK_SAID. ChatGPT account 2 has used all of its 5-hour limit.", marked.said)
        assertEquals("nothing moves or grows", plain.tiles, marked.tiles)
        val changed = (0 until plain.picture.height).flatMap { y ->
            (0 until plain.picture.width).filter { x -> plain.picture.getPixel(x, y) != marked.picture.getPixel(x, y) }.map { x -> x to y }
        }
        assertTrue("there is a mark", changed.isNotEmpty())
        val tile = plain.tiles.first()
        val corner = with(rule.density) { 18.dp.toPx() }
        assertTrue("only in the upper right corner of the tile", changed.all { (x, y) -> x >= tile.right - corner && x < tile.right && y >= tile.top && y < tile.top + corner })

        val both = seen(answer(session(100, null), session(100, null)))
        assertEquals("$WEEK_SAID. Claude account 1 has used all of its 5-hour limit. ChatGPT account 2 has used all of its 5-hour limit.", both.said)
        assertTrue("one mark for two accounts", marked.picture.sameAs(both.picture))
    }

    @Test
    fun theMarkGoesAwayAtTheResetByTheClockAlone() {
        show()
        val plain = seen()
        // The gateway sends nothing more and nobody touches the screen: from here on only the test's clock moves.
        val reset = inMinutes(10)
        val marked = seen(answer(null, session(100, reset)))
        // The date stands before the clock time when the reset is after midnight.
        val clock = DateTimeFormatter.ofPattern("HH:mm").format(Instant.parse(reset).atZone(ZoneId.systemDefault()))
        assertTrue(marked.said, marked.said.startsWith("$WEEK_SAID. ChatGPT account 2 has used all of its 5-hour limit. It resets at ") && marked.said.endsWith("$clock."))
        assertFalse(plain.picture.sameAs(marked.picture))
        rule.mainClock.advanceTimeBy(60_000)
        assertEquals("before the reset", marked.said, seen().said)
        rule.mainClock.advanceTimeBy(540_000)
        assertPlain("after the reset", plain, seen())
    }
}
