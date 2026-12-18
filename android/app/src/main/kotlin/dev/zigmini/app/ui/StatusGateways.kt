package dev.zigmini.app.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.zigmini.app.UiState
import dev.zigmini.core.GatewaySocket
import dev.zigmini.core.I18n
import dev.zigmini.core.UiLanguage
import dev.zigmini.core.agentDisplayName
import dev.zigmini.core.strings.StatusGatewaysStrings

/**
 * Improvement 173: the work status screen (the settings window) lists the enrolled gateways only when there is a choice to make.
 * With one gateway the header already names it, so the list stays hidden.
 */
internal fun statusGatewaysShown(count: Int): Boolean = count > 1

/** The gateway a tap on [tapped] switches the chat to: null for the active gateway, which changes nothing. */
internal fun statusSwitchTarget(tapped: String, active: String?): String? = if (tapped == active) null else tapped

/** The connection line of a gateway row: the app holds the chat connection of the active gateway only. */
internal fun statusGatewayLine(active: Boolean, connection: GatewaySocket.State, lang: UiLanguage = UiLanguage.EN): String = I18n.t(
    StatusGatewaysStrings,
    when {
        !active -> "gateway.switch"
        connection == GatewaySocket.State.OPEN -> "gateway.activeOpen"
        else -> "gateway.activeClosed"
    },
    lang,
)

/** The gateway list of the work status screen; a tap switches the chat with the connection screen's [onSelect]. */
@Composable
internal fun StatusGatewayList(state: UiState, onSelect: (String) -> Unit, modifier: Modifier = Modifier) {
    if (!statusGatewaysShown(state.gateways.size)) return
    Column(modifier.fillMaxWidth().testTag("status-gateways").padding(horizontal = 12.dp, vertical = 4.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
        for (entry in state.gateways) {
            val active = entry.gatewayId == state.activeGateway
            Row(
                Modifier.fillMaxWidth().clip(RoundedCornerShape(6.dp)).background(if (active) Zig.accent.copy(alpha = 0.18f) else Zig.card)
                    .clickable(enabled = !state.busy) { statusSwitchTarget(entry.gatewayId, state.activeGateway)?.let(onSelect) }
                    .semantics { selected = active }
                    .padding(horizontal = 10.dp, vertical = 6.dp)
                    .testTag("status-gateway-${entry.gatewayId}"),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                AgentAvatar(
                    (if (active) state.agentAvatar else null) ?: state.gatewayAvatars[entry.gatewayId],
                    agentDisplayName(entry.name, LocalUiLanguage.current), Modifier, size = 24,
                )
                Text(entry.name ?: entry.baseUrl, color = Zig.text, fontSize = 14.sp, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
                Text(statusGatewayLine(active, state.connection, LocalUiLanguage.current), color = if (active) Zig.text else Zig.muted, fontSize = 12.sp, maxLines = 1)
            }
        }
    }
}
