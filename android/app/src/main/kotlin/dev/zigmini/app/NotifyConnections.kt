package dev.zigmini.app

import android.graphics.Bitmap
import android.util.Log
import dev.zigmini.core.Envelope
import dev.zigmini.core.GatewayApi
import dev.zigmini.core.GatewayEntry
import dev.zigmini.core.GatewaySocket
import dev.zigmini.core.UiLanguage
import dev.zigmini.core.connectionLine
import dev.zigmini.core.connectionPlan
import dev.zigmini.core.connectionSummary
import dev.zigmini.core.gatewayLabel
import dev.zigmini.core.keepsRunning
import okhttp3.OkHttpClient
import java.util.concurrent.Executor

/** An enrolled gateway to ask besides the one in use, for a notify connection or for its resources: its saved entry and its device credential. */
internal class GatewayTarget(val entry: GatewayEntry, val credential: String) {
    /** Changes when the connection must be opened again: another address, credential, cookie mode or fingerprint. */
    val key: String get() = "${entry.baseUrl}\n$credential\n${entry.legacyCookie}\n${entry.pin}"

    fun api(userAgent: String, http: OkHttpClient = GatewayApi.defaultHttpClient()) =
        GatewayApi(entry.baseUrl, { credential }, userAgent, http, legacyCookie = { entry.legacyCookie }, pin = entry.pin)

    override fun toString() = "GatewayTarget(${entry.gatewayId})"
}

/** What notifications of one gateway show: the title [label] and the agent icon (null: the default icon). */
internal class GatewayProfile(val label: String, val icon: Bitmap?)

/**
 * One notify socket (`role=notify`) per enrolled gateway (improvement 88). A gateway that refuses the device (401) stops
 * only its own socket; the others stay open. [open] builds a socket, [profile] reads a gateway's name and icon after its
 * socket opens and runs on [background].
 */
internal class NotifyConnections(
    private val open: (GatewayTarget, GatewaySocket.Listener) -> GatewaySocket,
    private val profile: (GatewayTarget) -> GatewayProfile,
    private val background: Executor,
    private val listener: Listener,
) {
    interface Listener {
        fun onChanged()
        fun onEnvelope(gatewayId: String, profile: GatewayProfile, envelope: Envelope, send: (String) -> Boolean)
    }

    private class Link(val target: GatewayTarget) {
        var socket: GatewaySocket? = null
        @Volatile var state = GatewaySocket.State.CONNECTING
        @Volatile var profile = GatewayProfile(gatewayLabel(null, target.entry.name, target.entry.baseUrl), null)
    }

    private val links = LinkedHashMap<String, Link>()

    /**
     * Makes the open sockets match [targets]: a removed gateway's socket stops, a new or changed gateway gets a new socket,
     * an unchanged one keeps its socket. A gateway stopped by a 401 is tried once more (it may have been approved since).
     */
    fun sync(targets: List<GatewayTarget>) {
        synchronized(this) {
            links.entries.removeAll { it.value.state == GatewaySocket.State.UNAUTHORIZED }
            val wanted = targets.associateBy { it.entry.gatewayId }
            val plan = connectionPlan(links.mapValues { it.value.target.key }, wanted.mapValues { it.value.key })
            for (id in plan.stop) links.remove(id)?.socket?.stop()
            for (id in plan.start) start(wanted.getValue(id))
        }
        listener.onChanged()
    }

    private fun start(target: GatewayTarget) {
        val id = target.entry.gatewayId
        val link = Link(target)
        links[id] = link
        val socket = runCatching { open(target, linkListener(id, link)) }.getOrElse {
            Log.w(TAG, "no notify connection for gateway $id", it)
            links.remove(id)
            return
        }
        link.socket = socket
        socket.start()
    }

    private fun current(id: String, link: Link) = synchronized(this) { links[id] === link }

    private fun linkListener(id: String, link: Link) = object : GatewaySocket.Listener {
        override fun onState(state: GatewaySocket.State) {
            if (!current(id, link)) return
            link.state = state
            if (state == GatewaySocket.State.OPEN) background.execute { readProfile(id, link) }
            listener.onChanged()
        }

        override fun onEnvelope(envelope: Envelope) {
            if (!current(id, link)) return
            listener.onEnvelope(id, link.profile, envelope) { frame -> link.socket?.send(frame) == true }
        }
    }

    private fun readProfile(id: String, link: Link) {
        val read = runCatching { profile(link.target) }.getOrElse {
            Log.w(TAG, "could not read the profile of gateway $id", it)
            return
        }
        if (!current(id, link)) return
        link.profile = read
        listener.onChanged()
    }

    /** Reconnects every socket that is neither open nor refused, e.g. when the network comes back. */
    fun reconnect() = synchronized(this) {
        links.values.filter { it.state == GatewaySocket.State.CLOSED || it.state == GatewaySocket.State.CONNECTING }
            .forEach { it.socket?.reconnectNow() }
    }

    fun stopAll() = synchronized(this) {
        links.values.forEach { it.socket?.stop() }
        links.clear()
    }

    fun states(): Map<String, GatewaySocket.State> = synchronized(this) { links.mapValues { it.value.state } }

    fun lines(lang: UiLanguage): List<String> = synchronized(this) { links.values.map { connectionLine(it.profile.label, it.state, lang) } }

    fun summary(lang: UiLanguage): String = connectionSummary(states().values, lang)

    fun keepsRunning(): Boolean = keepsRunning(states().values)

    private companion object {
        const val TAG = "NotifyConnections"
    }
}
