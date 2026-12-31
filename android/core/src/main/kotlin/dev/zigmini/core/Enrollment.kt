package dev.zigmini.core

import kotlinx.serialization.Serializable
import okhttp3.HttpUrl.Companion.toHttpUrl
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull
import java.net.URLDecoder
import java.security.MessageDigest

/**
 * One gateway the app is enrolled with (improvements 88, 89). Each gateway keeps its own address, credential, settings and
 * chat state; nothing of one gateway is sent to another. [legacyCookie]: the entry was moved from the single-gateway setup
 * and also sends the old `zgw_device` cookie until the gateway answers `GET /api/gateway` (a gateway from before QR
 * enrollment knows only the cookie). [name] is the agent name the enrollment QR carried, for the gateway list.
 */
@Serializable
data class GatewayEntry(
    val gatewayId: String,
    val baseUrl: String,
    val addedAt: Long,
    val legacyCookie: Boolean = false,
    val name: String? = null,
    /** The agent icon version last read from this gateway's profile (improvement 87); the icon cache keeps that version. */
    val icon: String? = null,
    /** The computer's fingerprint from a version 2 enrollment text ([pinOf]); null for an address the phone's normal check covers. */
    val pin: String? = null,
)

/** The saved gateways and the active one's id (null when there is none). */
@Serializable
data class GatewayList(val entries: List<GatewayEntry> = emptyList(), val active: String? = null) {
    val activeEntry: GatewayEntry? get() = entries.firstOrNull { it.gatewayId == active }

    /** Adds [entry], or replaces the entry with the same id (a new enrollment of that gateway), and makes it active. */
    fun with(entry: GatewayEntry): GatewayList {
        val at = entries.indexOfFirst { it.gatewayId == entry.gatewayId }
        val next = if (at < 0) entries + entry else entries.toMutableList().also { it[at] = entry }
        return GatewayList(next, entry.gatewayId)
    }

    /** Drops gateway [id]; when it was the active one, the first gateway left becomes active. */
    fun without(id: String): GatewayList {
        val next = entries.filter { it.gatewayId != id }
        return GatewayList(next, if (active == id) next.firstOrNull()?.gatewayId else active)
    }

    /** Gateway [id]'s agent [name] and [icon] version from its profile (improvement 87); the list shows them. */
    fun withProfile(id: String, name: String?, icon: String?): GatewayList =
        copy(entries = entries.map { if (it.gatewayId == id) it.copy(name = name, icon = icon) else it })

    fun select(id: String): GatewayList = if (entries.any { it.gatewayId == id }) copy(active = id) else this

    /**
     * The gateway answered `GET /api/gateway`: entry [from] takes the real id [to] and stops sending the cookie. When an
     * entry with id [to] already exists (the same gateway enrolled again by QR), [from] keeps its id and only stops the cookie.
     */
    fun confirm(from: String, to: String): GatewayList {
        val taken = from != to && entries.any { it.gatewayId == to }
        val id = if (taken) from else to
        return GatewayList(
            entries.map { if (it.gatewayId == from) it.copy(gatewayId = id, legacyCookie = false) else it },
            if (active == from) id else active,
        )
    }

    fun encode(): String = GatewayJson.encodeToString(serializer(), this)

    companion object {
        /** The saved list, or an empty one when [text] is missing or unreadable. */
        fun decode(text: String?): GatewayList =
            text?.let { runCatching { GatewayJson.decodeFromString(serializer(), it) }.getOrNull() } ?: GatewayList()
    }
}

/** What an enrollment QR (or a pasted enrollment text) carries. */
data class EnrollPayload(val baseUrl: String, val token: String, val gatewayId: String, val agentName: String?, val pin: String? = null)

private const val ENROLL_PREFIX = "zigmini://enroll?"

/** The newest enrollment text version [parseEnrollPayload] reads. */
private const val ENROLL_VERSION = 2L
private val TOKEN = Regex("^[A-Za-z0-9_-]{16,128}$")
private val GATEWAY_ID = Regex("^[A-Za-z0-9_-]{1,64}$")

/** A gateway id that is safe to use in file names and Keystore aliases. */
fun isGatewayId(id: String): Boolean = GATEWAY_ID.matches(id)

/** A one-time enrollment token as the gateway issues it (base64url); anything else is never sent. */
fun isEnrollToken(token: String): Boolean = TOKEN.matches(token)

/** One decoded value of an enrollment text; null when it is malformed. The overload that takes a Charset exists only since Android 13 (bug 824). */
fun decodeEnrollValue(value: String): String? = try {
    URLDecoder.decode(value, "UTF-8")
} catch (_: IllegalArgumentException) {
    null
}

/** The decoded fields of a `zigmini://enroll?` text; null for another scheme or a malformed or repeated field. */
private fun enrollFields(text: String): Map<String, String>? {
    val trimmed = text.trim()
    if (!trimmed.startsWith(ENROLL_PREFIX)) return null
    val fields = mutableMapOf<String, String>()
    for (part in trimmed.substring(ENROLL_PREFIX.length).split('&')) {
        val eq = part.indexOf('=')
        if (eq <= 0) return null
        val value = decodeEnrollValue(part.substring(eq + 1)) ?: return null
        if (fields.put(part.substring(0, eq), value) != null) return null
    }
    return fields
}

/** An enrollment text of a later version than this app reads: the app must be updated first. */
fun isNewerEnrollPayload(text: String): Boolean = (enrollFields(text)?.get("v")?.toLongOrNull() ?: 0L) > ENROLL_VERSION

/** A version 1 text that is refused only for its unencrypted home Wi-Fi address: the computer must be updated and make a new one. */
fun isHomeWifiEnrollPayload(text: String): Boolean {
    val payload = readEnrollPayload(text) ?: return false
    return isHomeWifiUrl(payload.baseUrl)
}

/**
 * `zigmini://enroll?v=1&u=<address>&t=<token>&g=<gateway id>&n=<agent name>` (the gateway's `enrollPayload`), or version 2
 * with the computer's fingerprint as `f` and an `https` address. The address of version 1 is `https` or a Tailscale address,
 * which Tailscale encrypts. Null for any other text: another scheme or version, a repeated or missing field, a fingerprint in
 * version 1, an unencrypted home Wi-Fi address ([isHomeWifiUrl]), or an address [isAllowedGatewayUrl] refuses.
 */
fun parseEnrollPayload(text: String): EnrollPayload? {
    val payload = readEnrollPayload(text) ?: return null
    return if (isHomeWifiUrl(payload.baseUrl)) null else payload
}

/** The payload of a well-formed enrollment text, with any address [isAllowedGatewayUrl] takes. */
private fun readEnrollPayload(text: String): EnrollPayload? {
    val fields = enrollFields(text) ?: return null
    val pin = fields["f"]
    when (fields["v"]) {
        "1" -> if (pin != null) return null
        "2" -> if (pin == null || !isPin(pin)) return null
        else -> return null
    }
    val url = fields["u"]?.trim()?.trimEnd('/') ?: return null
    val token = fields["t"] ?: return null
    val id = fields["g"] ?: return null
    if (!isAllowedGatewayUrl(url) || !isEnrollToken(token) || !isGatewayId(id)) return null
    if (pin != null && url.toHttpUrlOrNull()?.isHttps != true) return null
    return EnrollPayload(url, token, id, fields["n"]?.trim()?.takeIf { it.isNotEmpty() }, pin)
}

/**
 * Whether the app may talk to a gateway at [url]: any `https://` address, and `http://` only inside a home or private
 * network: a private IPv4 address (10/8, 172.16/12, 192.168/16), the Tailscale range 100.64/10, a private IPv6
 * address (fc00::/7), a `*.ts.net` name or a `.local` name. Plain HTTP to anything else would send the credential in the clear.
 * It is the rule for a phone that is enrolled already and for an address typed by hand; an enrollment text has a stricter one
 * ([parseEnrollPayload]).
 */
fun isAllowedGatewayUrl(url: String): Boolean {
    val parsed = url.trim().toHttpUrlOrNull() ?: return false
    if (parsed.isHttps) return true
    val host = parsed.host
    if (isTailscaleHost(host) || host.endsWith(".local")) return true
    if (host.contains(':')) return isPrivateIPv6(host)
    val (a, b) = ipv4Octets(host) ?: return false
    return a == 10 || (a == 172 && b in 16..31) || (a == 192 && b == 168)
}

/** Whether [url], which [isAllowedGatewayUrl] took, is an unencrypted address in the home network: neither `https` nor in Tailscale. */
private fun isHomeWifiUrl(url: String): Boolean {
    val parsed = url.toHttpUrl()
    return !parsed.isHttps && !isTailscaleHost(parsed.host)
}

/** How every IPv6 address of Tailscale starts: its /48, in the public documents of Tailscale. */
private val TAILSCALE_IPV6 = listOf("fd7a", "115c", "a1e0", "").joinToString(":")

/** A Tailscale address, whose traffic Tailscale encrypts: a `*.ts.net` name, IPv4 100.64/10 or [TAILSCALE_IPV6]. [host] is as OkHttp writes it. */
private fun isTailscaleHost(host: String): Boolean {
    if (host.endsWith(".ts.net") || host.startsWith(TAILSCALE_IPV6)) return true
    val (a, b) = ipv4Octets(host) ?: return false
    return a == 100 && b in 64..127
}

/** The four numbers of an IPv4 address; null for a name or an IPv6 address. */
private fun ipv4Octets(host: String): List<Int>? {
    val octets = host.split('.').map { it.toIntOrNull() ?: return null }
    return if (octets.size == 4) octets else null
}

/** fc00::/7: the first byte of the address is 0xfc or 0xfd. [host] is an IPv6 literal as OkHttp writes it (no brackets). */
private fun isPrivateIPv6(host: String): Boolean {
    val first = host.substringBefore(':')
    if (first.length != 4) return false
    val value = first.toIntOrNull(16) ?: return false
    return value shr 9 == 0x7e
}

/** The id of a gateway moved from the single-gateway setup before it told its own: the first 16 hex digits of SHA-256 of [baseUrl]. */
fun provisionalGatewayId(baseUrl: String): String =
    MessageDigest.getInstance("SHA-256").digest(baseUrl.trim().trimEnd('/').toByteArray(Charsets.UTF_8))
        .joinToString("") { "%02x".format(it) }.take(16)

/**
 * The first gateway entry for an app that was set up for one gateway: its saved [server] address, when it also has a
 * saved credential. Null when there is nothing to move.
 */
fun legacyGatewayEntry(server: String?, hasCredential: Boolean, now: Long): GatewayEntry? {
    val url = server?.trim()?.trimEnd('/')?.takeIf { it.isNotEmpty() } ?: return null
    if (!hasCredential) return null
    return GatewayEntry(provisionalGatewayId(url), url, now, legacyCookie = true)
}

/** What `POST /api/enroll/exchange` answered. */
sealed interface EnrollAnswer {
    val gatewayId: String
}

/** This phone is enrolled: the new device credential and the gateway's id. */
@Serializable
data class EnrollResult(val deviceId: String, val credential: String, override val gatewayId: String) : EnrollAnswer

/** Someone must allow this phone on the computer, which shows the same [code]; [claim] asks for the outcome. */
@Serializable
data class EnrollPending(val claim: String, val code: String, val msLeft: Long, override val gatewayId: String) : EnrollAnswer

/** `GET /api/gateway`. */
@Serializable
data class GatewayInfo(val gatewayId: String, val agentName: String? = null, val version: String? = null)
