package dev.zigmini.app.ui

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
        for ((mode, label) in listOf(NotificationMode.INBOX_ONLY to "확인함 알림만", NotificationMode.ALL_REPLIES to "모든 답장 알림")) {
            PillButton(label, if (state.notificationMode == mode) Zig.accent else Zig.input, enabled = enabled,
                modifier = Modifier.fillMaxWidth().testTag("notification-${mode.wire}").semantics { selected = state.notificationMode == mode }) {
                onSelect(mode)
            }
        }
        when {
            state.notificationsSaving -> Text("저장 중", color = Zig.muted, fontSize = 12.sp)
            state.notificationsLoading -> Text("불러오는 중", color = Zig.muted, fontSize = 12.sp)
            state.notificationsError != null -> {
                Text(state.notificationsError, color = Zig.errorText, fontSize = 12.sp)
                PillButton("다시 시도", Zig.input, enabled = state.connection == GatewaySocket.State.OPEN,
                    modifier = Modifier.testTag("notification-retry"), onClick = onRetry)
            }
        }
    }
}
