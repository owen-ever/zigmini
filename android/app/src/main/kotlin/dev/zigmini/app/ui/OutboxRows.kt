package dev.zigmini.app.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.unit.dp
import dev.zigmini.core.OutboxEntry
import dev.zigmini.core.OutboxState
import dev.zigmini.core.strings.ScreensStrings

/** Bug 717: the texts the gateway has not confirmed yet, after the stored messages and in the order they go out. [above] draws what stands over the row at an index. */
internal fun LazyListScope.outboxRows(entries: List<OutboxEntry>, serverUrl: String, actions: AppActions, above: @Composable (Int) -> Unit) {
    itemsIndexed(entries, key = { _, entry -> "outbox:${entry.id}" }) { index, entry ->
        Column {
            above(index)
            OutboxRow(entry, serverUrl, actions)
        }
    }
}

/**
 * One of them, as my message at the right: its bubble is fainter while it goes out, and a text that did not arrive says so
 * in a tag in the attention colours, with its two buttons under the bubble.
 */
@Composable
private fun OutboxRow(entry: OutboxEntry, serverUrl: String, actions: AppActions) {
    val stateText = when (entry.state) {
        OutboxState.Sending -> tr(ScreensStrings, "screens.outbox.sending")
        OutboxState.Failed -> tr(ScreensStrings, "screens.outbox.failed")
        OutboxState.Unknown -> tr(ScreensStrings, "screens.outbox.unknown")
    }
    val sending = entry.state == OutboxState.Sending
    Box(Modifier.testTag("outbox-${entry.id}")) {
        MineRow(LocalProfile.current.userName, clock(entry.createdAt), stateText, mode = entry.mode, attention = !sending) {
            entry.references.forEach { ReferenceTag(it) }
            if (entry.images.isNotEmpty()) UserImages(entry.images, serverUrl)
            if (entry.text.isNotBlank()) Bubble(entry.text, serverUrl, waiting = sending)
            if (!sending) Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                PillButton(tr(ScreensStrings, "screens.outbox.resend"), ButtonKind.Main, modifier = Modifier.testTag("outbox-resend-${entry.id}")) { actions.resendText(entry.id) }
                PillButton(tr(ScreensStrings, "screens.outbox.discard"), ButtonKind.Plain, modifier = Modifier.testTag("outbox-discard-${entry.id}")) { actions.discardText(entry.id) }
            }
        }
    }
}
