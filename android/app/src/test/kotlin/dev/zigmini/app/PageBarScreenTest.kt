package dev.zigmini.app

import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.onNodeWithTag
import dev.zigmini.app.ui.ZigColors
import org.junit.Test

/** The mark goes sideways in the bar of a phone (improvement 912), by all that [PageMarkScreen] asks of it. */
class PageBarScreenTest : PageMarkScreen(wide = 390) {
    override fun mark(): Float {
        val bar = place("page-bar")
        // Under the words, where nothing but the mark stands on the ground of the bar, and clear of the bar's own round corners.
        val line = line(bar.bottom - px(4))
        val across = (bar.left + px(8)).toInt() until (bar.right - px(8)).toInt()
        val marked = across.filter { differs(line.getPixel(it, 0), ZigColors.Light.input.toArgb()) }
        val (first, last) = listOf("page-chat", "page-more").map { place(it).center.x }
        return ((marked.first() + marked.last() + 1) / 2f - first) / ((last - first) / 3)
    }

    @Test
    fun aFoldAnUnfoldAndAnotherWidthMoveNothing() {
        show()
        verifyWay(wayTo(AppPage.Work), 0f, 2f)
        for (next in listOf(344, 412)) {
            width = next
            verifyStill(2f)
        }
        // Unfolded, the rail stands in the place of the bar, and another page is chosen there.
        width = 700
        frame()
        rule.onNodeWithTag("page-rail").assertIsDisplayed()
        state = state.copy(page = AppPage.Chat)
        frame()
        width = 390
        verifyStill(0f)
    }
}
