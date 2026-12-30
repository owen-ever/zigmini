package dev.zigmini.app.ui

import dev.zigmini.core.strings.NotificationSettingsStrings

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import dev.zigmini.app.UiState
import dev.zigmini.core.GatewaySocket
import dev.zigmini.core.NotificationMode

/** The two notification modes in the order of their rows, each with the key of its name. */
private val NOTIFICATION_ROWS = listOf(NotificationMode.INBOX_ONLY to "notif.inbox", NotificationMode.ALL_REPLIES to "notif.all")

/**
 * Which notifications come, on the language screen of More: two rows to choose from, and under them how the choice stands
 * (saving, reading, or a failure with a way to read again). Separate from the optional gateway picker: this control also
 * appears with one gateway.
 */
@Composable
internal fun NotificationSettingsControl(state: UiState, onSelect: (NotificationMode) -> Unit, onRetry: () -> Unit) {
    val online = state.connection == GatewaySocket.State.OPEN
    val enabled = online && state.notificationMode != null && !state.notificationsLoading && !state.notificationsSaving
    Column(
        Modifier.fillMaxWidth().testTag("notification-settings").semantics { liveRegion = LiveRegionMode.Polite },
        verticalArrangement = Arrangement.spacedBy(4.dp),
    ) {
        MoreGroup(tr(NotificationSettingsStrings, "notif.title")) {
            for ((mode, key) in NOTIFICATION_ROWS) row {
                MoreChoiceRow(tr(NotificationSettingsStrings, key), state.notificationMode == mode, "notification-${mode.wire}", enabled) { onSelect(mode) }
            }
        }
        when {
            state.notificationsSaving -> MoreHint(tr(NotificationSettingsStrings, "notif.saving"))
            state.notificationsLoading -> MoreHint(tr(NotificationSettingsStrings, "notif.loading"))
            state.notificationsError != null -> Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                MoreHint(state.notificationsError, Modifier.weight(1f), Zig.dangerInk)
                PillButton(
                    tr(NotificationSettingsStrings, "notif.retry"), ButtonKind.Plain, enabled = online,
                    modifier = Modifier.testTag("notification-retry"), onClick = onRetry,
                )
            }
        }
    }
}
