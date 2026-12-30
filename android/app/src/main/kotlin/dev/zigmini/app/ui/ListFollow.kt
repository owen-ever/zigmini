package dev.zigmini.app.ui

import androidx.compose.foundation.gestures.scrollBy
import androidx.compose.foundation.lazy.LazyListState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.MutableState
import androidx.compose.runtime.Stable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.input.nestedscroll.NestedScrollConnection
import androidx.compose.ui.input.nestedscroll.NestedScrollSource
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.unit.dp

/** How far below the screen the end of a conversation may stand and it still follows its end, as in the web page. */
private val FOLLOW_SLACK = 40.dp

/**
 * Whether a conversation follows its end: what comes new scrolls it down. Bug 894: this was guessed from the rows in view, so the next
 * piece of an answer undid the button to the message before. Now the buttons, the user's own hand and a text the user sends decide,
 * and what comes in changes nothing (the web's rule, web/follow.js).
 */
@Stable
internal class ListFollow(private val list: LazyListState, private val slack: Int, state: MutableState<Boolean>) {
    var on by state

    fun atEnd(): Boolean {
        val last = list.layoutInfo.visibleItemsInfo.lastOrNull()
        return last == null || standsAtEnd(last.index, list.layoutInfo.totalItemsCount, last.offset + last.size - list.layoutInfo.viewportEndOffset, slack)
    }

    val hand = object : NestedScrollConnection {
        private var row = 0
        private var offset = 0

        override fun onPreScroll(available: Offset, source: NestedScrollSource): Offset {
            row = list.firstVisibleItemIndex
            offset = list.firstVisibleItemScrollOffset
            return Offset.Zero
        }

        override fun onPostScroll(consumed: Offset, available: Offset, source: NestedScrollSource): Offset {
            // Where the list itself went, not the finger: a diagram inside a message scrolls up and down through here too.
            val moved = listMoved(row, offset, list.firstVisibleItemIndex, list.firstVisibleItemScrollOffset)
            on = followsAfterHand(on, moved, available.y, atEnd())
            return Offset.Zero
        }
    }
}

@Composable
internal fun rememberListFollow(list: LazyListState): ListFollow {
    val on = rememberSaveable { mutableStateOf(true) }
    val slack = with(LocalDensity.current) { FOLLOW_SLACK.roundToPx() }
    return remember(list, slack, on) { ListFollow(list, slack, on) }
}

internal suspend fun LazyListState.toBottom(count: Int) {
    if (count == 0) return
    scrollToItem(count - 1)
    scrollBy(1_000_000f)
}
