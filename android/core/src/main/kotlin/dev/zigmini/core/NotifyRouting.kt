package dev.zigmini.core

import dev.zigmini.core.strings.NotifyRoutingStrings
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull

/*
 * Notifications from every enrolled gateway (improvement 88): one notify connection per gateway, notification channels
 * and ids per gateway, and a tap that switches the app to the gateway the notification came from.
 */

const val ITEM_QUESTION = "question"
const val ITEM_REMINDER = "reminder"
const val ITEM_CHAT = "chat"

/** What a notification tap opens: the gateway to switch to, the kind of item and its id (null for the chat). */
data class NotifyTarget(val gatewayId: String, val itemType: String, val itemId: String?)

/** Which notify connections to stop and which to start; see [connectionPlan]. */
data class ConnectionPlan(val stop: Set<String>, val start: Set<String>)

/** The channel id of notification kind [kind] (a versioned base id such as `questions_v2`) for gateway [gatewayId]. */
fun gatewayChannelId(kind: String, gatewayId: String): String = "$kind.$gatewayId"

/**
 * The notification id of kind [kind] (2..7) for gateway [gatewayId]: the low 28 bits of the id's hash above three bits
 * that hold the kind. Two kinds of one gateway never share an id, and no gateway's id is 1, the foreground connection
 * notification. Each item is posted with its own id as the tag, so one gateway's items replace only their own copy.
 */
fun gatewayNotificationId(gatewayId: String, kind: Int): Int {
    require(kind in 2..7) { "notification kind $kind is outside 2..7" }
    return ((gatewayId.hashCode() and 0x0FFFFFFF) shl 3) + kind
}

/**
 * The tap target that notification intent extras carry, or null when the gateway id is missing or malformed, the item
 * type is unknown, or a question has no id. A null target only opens the app.
 */
fun notifyTarget(gatewayId: String?, itemType: String?, itemId: String?): NotifyTarget? {
    if (gatewayId == null || !isGatewayId(gatewayId)) return null
    val item = itemId?.takeIf { it.isNotBlank() }
    return when (itemType) {
        ITEM_QUESTION -> item?.let { NotifyTarget(gatewayId, ITEM_QUESTION, it) }
        ITEM_REMINDER, ITEM_CHAT -> NotifyTarget(gatewayId, itemType, item)
        else -> null
    }
}

/** The name notifications of a gateway show: its agent name, else the name its enrollment QR carried, else its host. */
fun gatewayLabel(agentName: String?, entryName: String?, baseUrl: String): String =
    agentName?.trim()?.takeIf { it.isNotEmpty() }
        ?: entryName?.trim()?.takeIf { it.isNotEmpty() }
        ?: baseUrl.toHttpUrlOrNull()?.host
        ?: baseUrl

/** One line of the foreground notification: a gateway's label and its connection state. */
fun connectionLine(label: String, state: GatewaySocket.State, lang: UiLanguage = UiLanguage.EN): String = label + " · " + I18n.t(
    NotifyRoutingStrings,
    when (state) {
        GatewaySocket.State.OPEN -> "connection.open"
        GatewaySocket.State.CONNECTING -> "connection.connecting"
        GatewaySocket.State.CLOSED -> "connection.closed"
        GatewaySocket.State.UNAUTHORIZED -> "connection.unauthorized"
    },
    lang,
)

/** The foreground notification's summary: how many of the gateways are connected. */
fun connectionSummary(states: Collection<GatewaySocket.State>, lang: UiLanguage = UiLanguage.EN): String =
    I18n.t(NotifyRoutingStrings, "connection.summary", lang,
        "open" to states.count { it == GatewaySocket.State.OPEN }.toString(), "total" to states.size.toString())

/**
 * The notify connections to stop and to start so that the running ones ([running]: gateway id to connection key) match
 * the wanted ones ([wanted]). A gateway whose key changed (another address or credential) is stopped and started again;
 * a gateway with the same key keeps its connection.
 */
fun connectionPlan(running: Map<String, String>, wanted: Map<String, String>): ConnectionPlan =
    ConnectionPlan(
        running.filter { (id, key) -> wanted[id] != key }.keys,
        wanted.filter { (id, key) -> running[id] != key }.keys,
    )

/** The connection service keeps running while one gateway can still deliver: one that did not refuse the device (401). */
fun keepsRunning(states: Collection<GatewaySocket.State>): Boolean = states.any { it != GatewaySocket.State.UNAUTHORIZED }
