package dev.zigmini.core

import java.net.URI

private val LOOPBACK = setOf("127.0.0.1", "localhost", "0.0.0.0", "::1", "[::1]")
private const val MEDIA_PATH = "/api/media/"

/** True when [url] is on the gateway server itself, the only place the device cookie may be sent. */
fun isServerUrl(url: String, serverUrl: String): Boolean {
    fun origin(u: String) = runCatching {
        val uri = URI(u.trim())
        val scheme = uri.scheme?.lowercase() ?: return@runCatching null
        val port = if (uri.port != -1) uri.port else if (scheme == "https") 443 else 80
        Triple(scheme, uri.host?.lowercase() ?: return@runCatching null, port)
    }.getOrNull()
    val a = origin(url) ?: return false
    return a == origin(serverUrl)
}

/**
 * Where the phone should fetch an image from. The agent runs on the Mac, so its links often
 * point at the Mac's loopback (http://127.0.0.1:8702/qr.png); on the phone that would be the
 * phone itself, so loopback hosts become the gateway server's host. The gateway's own images
 * (/api/media/...) go to the configured server as-is, since the Mac's port is not the phone's.
 * Relative links resolve against the server. Anything that is not http(s) is refused (null).
 */
fun resolveImageUrl(url: String, serverUrl: String): String? {
    val server = runCatching { URI(serverUrl.trim()) }.getOrNull() ?: return null
    val target = runCatching { server.resolve(url.trim()) }.getOrNull() ?: return null
    val scheme = target.scheme?.lowercase()
    if (scheme != "http" && scheme != "https") return null
    val host = target.host ?: return null
    if (host.lowercase() !in LOOPBACK) return target.toString()
    if (target.rawPath.startsWith(MEDIA_PATH)) return server.resolve(target.rawPath).toString()
    return runCatching {
        URI(target.scheme, target.rawUserInfo, server.host, target.port, target.rawPath, target.rawQuery, target.rawFragment).toString()
    }.getOrNull()
}
