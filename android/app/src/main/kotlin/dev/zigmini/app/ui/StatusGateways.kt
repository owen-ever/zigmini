package dev.zigmini.app.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.width
import androidx.compose.material3.DropdownMenuItem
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
 * Improvement 173: the work page shows the gateways only when there is a choice to make. With one gateway the header already
 * names it.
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
        connection == GatewaySocket.State.CONNECTING -> "gateway.activeConnecting"
        else -> "gateway.activeClosed"
    },
    lang,
)

/** The connection in the one row of the gateway in use. After a switch the app connects first, which is no lost connection. */
internal fun statusGatewayWord(connection: GatewaySocket.State, lang: UiLanguage): String = I18n.t(
    StatusGatewaysStrings,
    when (connection) {
        GatewaySocket.State.OPEN -> "gateway.open"
        GatewaySocket.State.CONNECTING -> "gateway.connecting"
        GatewaySocket.State.CLOSED, GatewaySocket.State.UNAUTHORIZED -> "gateway.closed"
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

/** Wide enough for a name beside the chip, and narrow enough to leave the edges of a small phone free. */
internal val GATEWAY_LIST_WIDTH = 320.dp

/** Five gateways and a half: the cut row says that the list goes on. */
private val GATEWAY_LIST_HEIGHT = 305.dp

/**
 * The gateway in use as one row, on the work page and on the screen of a gateway that cannot be reached (improvement 959): ten
 * gateways take the room of two. A press opens the list of them all, and a press there switches the chat with [onSelect].
 */
@Composable
internal fun StatusGatewayPicker(state: UiState, onSelect: (String) -> Unit, modifier: Modifier = Modifier) {
    val inUse = state.gateways.firstOrNull { it.gatewayId == state.activeGateway }
    if (inUse == null || !statusGatewaysShown(state.gateways.size)) return
    Picker(
        inUse.name ?: inUse.baseUrl,
        dot = when (state.connection) {
            GatewaySocket.State.OPEN -> Zig.ok
            GatewaySocket.State.CONNECTING -> Zig.icon
            GatewaySocket.State.CLOSED, GatewaySocket.State.UNAUTHORIZED -> Zig.danger
        },
        tag = "status-gateways",
        modifier = modifier,
        state = statusGatewayWord(state.connection, LocalUiLanguage.current),
        enabled = !state.busy,
        listHeight = GATEWAY_LIST_HEIGHT,
    ) { close ->
        for (entry in state.gateways) {
            val active = entry.gatewayId == state.activeGateway
            DropdownMenuItem(
                text = { GatewayLabel(entry, state) },
                trailingIcon = if (active) ({ InUseChip() }) else null,
                enabled = !state.busy,
                contentPadding = PaddingValues(horizontal = 14.dp, vertical = 8.dp),
                onClick = {
                    close()
                    statusSwitchTarget(entry.gatewayId, state.activeGateway)?.let(onSelect)
                },
                modifier = Modifier.width(GATEWAY_LIST_WIDTH).semantics { selected = active }.testTag("status-gateway-${entry.gatewayId}"),
            )
        }
    }
}
