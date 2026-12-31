package dev.zigmini.app.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.text.selection.DisableSelection
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.zigmini.app.UiState
import dev.zigmini.core.GatewayEntry
import dev.zigmini.core.GatewaySocket
import dev.zigmini.core.I18n
import dev.zigmini.core.UiLanguage
import dev.zigmini.core.agentDisplayName
import dev.zigmini.core.strings.MorePageStrings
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

/**
 * A gateway on a row, as in the mockup of the gateway screen: the picture of its agent where the mockup has an icon, and its
 * name over the line of its connection. [address] adds its address under them, for a list where gateways are removed.
 */
@Composable
internal fun GatewayLabel(entry: GatewayEntry, state: UiState, modifier: Modifier = Modifier, address: Boolean = false, avatarTag: String? = null) {
    val lang = LocalUiLanguage.current
    val active = entry.gatewayId == state.activeGateway
    Row(modifier, verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(14.dp)) {
        AgentAvatar(
            (if (active) state.agentAvatar else null) ?: state.gatewayAvatars[entry.gatewayId],
            agentDisplayName(entry.name, lang), if (avatarTag == null) Modifier else Modifier.testTag(avatarTag), size = 24,
        )
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(1.dp)) {
            Text(entry.name ?: entry.baseUrl, color = Zig.strong, fontSize = 15.sp, lineHeight = 20.sp, fontWeight = FontWeight.SemiBold, maxLines = 1, overflow = TextOverflow.Ellipsis)
            Text(statusGatewayLine(active, state.connection, lang), color = Zig.muted, fontSize = 12.sp, lineHeight = 17.sp)
            if (address && entry.name != null) Text(entry.baseUrl, color = Zig.muted, fontSize = 12.sp, lineHeight = 17.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
    }
}

/** The chip at the end of the row of the gateway in use. */
@Composable
internal fun InUseChip() {
    MoreChip(tr(MorePageStrings, "more.gateway.inUse"), Zig.okWash, Zig.okInk)
}

/** The gateway list of the work page and of the screen of a gateway that cannot be reached; a tap switches the chat with [onSelect]. */
@Composable
internal fun StatusGatewayList(state: UiState, onSelect: (String) -> Unit, modifier: Modifier = Modifier) {
    if (!statusGatewaysShown(state.gateways.size)) return
    Column(modifier.fillMaxWidth().testTag("status-gateways").padding(horizontal = 18.dp, vertical = 4.dp)) {
        state.gateways.forEachIndexed { index, entry ->
            val active = entry.gatewayId == state.activeGateway
            if (index > 0) MoreLine()
            DisableSelection {
                Row(
                    Modifier.fillMaxWidth().heightIn(min = 56.dp)
                        .pressable(MORE_ROW_CORNER, enabled = !state.busy) { statusSwitchTarget(entry.gatewayId, state.activeGateway)?.let(onSelect) }
                        .semantics { selected = active }.padding(vertical = 8.dp).testTag("status-gateway-${entry.gatewayId}"),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(10.dp),
                ) {
                    GatewayLabel(entry, state, Modifier.weight(1f))
                    if (active) InUseChip()
                }
            }
        }
    }
}
