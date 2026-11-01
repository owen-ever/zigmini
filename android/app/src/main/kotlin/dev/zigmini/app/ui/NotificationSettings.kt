package dev.zigmini.app.ui

import dev.zigmini.core.strings.NotificationSettingsStrings

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.zigmini.app.UiState
import dev.zigmini.core.GatewaySocket
import dev.zigmini.core.NotificationMode

/** Separate from the optional gateway picker: this control also appears with one gateway. */
@Composable
internal fun NotificationSettingsControl(state: UiState, onSelect: (NotificationMode) -> Unit, onRetry: () -> Unit) {
    val enabled = state.connection == GatewaySocket.State.OPEN && state.notificationMode != null &&
        !state.notificationsLoading && !state.notificationsSaving
    Column(Modifier.fillMaxWidth().testTag("notification-settings").semantics { liveRegion = LiveRegionMode.Polite }
        .padding(horizontal = 12.dp, vertical = 4.dp),
        verticalArrangement = Arrangement.spacedBy(4.dp)) {
        for ((mode, label) in listOf(NotificationMode.INBOX_ONLY to tr(NotificationSettingsStrings, "notif.inbox"), NotificationMode.ALL_REPLIES to tr(NotificationSettingsStrings, "notif.all"))) {
            PillButton(label, if (state.notificationMode == mode) Zig.accent else Zig.input, enabled = enabled,
                modifier = Modifier.fillMaxWidth().testTag("notification-${mode.wire}").semantics { selected = state.notificationMode == mode }) {
                onSelect(mode)
            }
        }
        when {
            state.notificationsSaving -> Text(tr(NotificationSettingsStrings, "notif.saving"), color = Zig.muted, fontSize = 12.sp)
            state.notificationsLoading -> Text(tr(NotificationSettingsStrings, "notif.loading"), color = Zig.muted, fontSize = 12.sp)
            state.notificationsError != null -> {
                Text(state.notificationsError, color = Zig.errorText, fontSize = 12.sp)
                PillButton(tr(NotificationSettingsStrings, "notif.retry"), Zig.input, enabled = state.connection == GatewaySocket.State.OPEN,
                    modifier = Modifier.testTag("notification-retry"), onClick = onRetry)
            }
        }
    }
}
