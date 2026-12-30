package dev.zigmini.app

import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.onNodeWithTag
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/** The mark goes up and down in the rail of a wide screen (improvement 939), by all that [PageMarkScreen] asks of it. */
class PageRailScreenTest : PageMarkScreen(wide = 700) {
    override fun mark(): Float {
        val (first, last) = place("page-chat") to place("page-more")
        // Beside the words, where nothing but the mark stands on the ground of the page. Under the items the rail is empty.
        val column = column(first.left + px(4))
        val ground = column.getPixel(0, (last.bottom + px(40)).toInt())
        val marked = ((first.top - px(6)).toInt() until (last.bottom + px(6)).toInt()).filter { differs(column.getPixel(0, it), ground) }
        return ((marked.first() + marked.last() + 1) / 2f - first.center.y) / ((last.center.y - first.center.y) / 3)
    }

    /** How far the mark reaches over the item with [tag] and under it, in px. Its own shadow counts. */
    private fun reach(tag: String): Pair<Float, Float> {
        val item = place(tag)
        val column = column(item.center.x)
        val ground = column.getPixel(0, (place("page-more").bottom + px(40)).toInt())
        val marked = ((item.top - px(6)).toInt() until (item.bottom + px(6)).toInt()).filter { differs(column.getPixel(0, it), ground) }
        return item.top - marked.first() to marked.last() + 1 - item.bottom
    }

    @Test
    fun anotherWidthLargerTextAndAFoldMoveNothingAndTheMarkFitsAHigherItem() {
        show()
        verifyWay(wayTo(AppPage.Work), 0f, 2f)
        width = 640
        verifyStill(2f)
        val (over, under) = reach("status-toggle")
        assertTrue("it covers its item: $over, $under", over in -1f..px(3) && under in -1f..px(3))
        textSize = 1.5f
        verifyStill(2f)
        // The words of this size are as wide as the item, so the mark is looked for at its own item only.
        textSize = 2f
        repeat(4) {
            frame()
            assertTrue("the item is higher than its least height", place("status-toggle").height > px(54) + 1)
            val (above, below) = reach("status-toggle")
            assertEquals("over the higher item", over, above, 1.5f)
            assertEquals("under the higher item", under, below, 1.5f)
        }
        textSize = 1f
        // Folded, the bar stands in the place of the rail, and another page is chosen there.
        width = 390
        frame()
        rule.onNodeWithTag("page-bar").assertIsDisplayed()
        state = state.copy(page = AppPage.Chat)
        frame()
        width = 700
        verifyStill(0f)
    }
}
