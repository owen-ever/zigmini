package dev.zigmini.app.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.foundation.lazy.items
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.zigmini.core.OutboxEntry
import dev.zigmini.core.OutboxState
import dev.zigmini.core.strings.ScreensStrings

/** Bug 717: the texts the gateway has not confirmed yet, after the stored messages and in the order they go out. */
internal fun LazyListScope.outboxRows(entries: List<OutboxEntry>, serverUrl: String, actions: AppActions) {
    items(entries, key = { "outbox:${it.id}" }) { OutboxRow(it, serverUrl, actions) }
}

@Composable
private fun OutboxRow(entry: OutboxEntry, serverUrl: String, actions: AppActions) {
    val userName = LocalProfile.current.userName
    val stateText = when (entry.state) {
        OutboxState.Sending -> tr(ScreensStrings, "screens.outbox.sending")
        OutboxState.Failed -> tr(ScreensStrings, "screens.outbox.failed")
        OutboxState.Unknown -> tr(ScreensStrings, "screens.outbox.unknown")
    }
    Box(Modifier.testTag("outbox-${entry.id}")) {
        MessageRow(userName, { LetterAvatar(userName, Zig.ok) }, clock(entry.createdAt), stateText, mode = entry.mode) {
            entry.references.forEach { ReferenceTag(it) }
            if (entry.images.isNotEmpty()) UserImages(entry.images, serverUrl)
            if (entry.text.isNotBlank()) CopyOnSelect { LinkedText(remember(entry.text) { typedLite(entry.text) }, color = Zig.text, fontSize = 15.sp, lineHeight = 22.sp) }
            if (entry.state != OutboxState.Sending) Row(Modifier.padding(top = 4.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                PillButton(tr(ScreensStrings, "screens.outbox.resend"), Zig.accent, modifier = Modifier.testTag("outbox-resend-${entry.id}")) { actions.resendText(entry.id) }
                PillButton(tr(ScreensStrings, "screens.outbox.discard"), Zig.neutral, modifier = Modifier.testTag("outbox-discard-${entry.id}")) { actions.discardText(entry.id) }
            }
        }
    }
}
