package dev.zigmini.core

import java.net.URI

sealed interface AnswerPart {
    data class Text(val text: String) : AnswerPart
    data class Image(val alt: String, val url: String) : AnswerPart
}

private val IMAGE = Regex("""!\[([^\]\n]*)]\(\s*<?([^)\s>]+)>?(?:\s+"[^"]*")?\s*\)""")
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

fun splitImages(text: String): List<AnswerPart> {
    val parts = mutableListOf<AnswerPart>()
    var at = 0
    for (m in IMAGE.findAll(text)) {
        val before = text.substring(at, m.range.first).trim('\n')
        if (before.isNotBlank()) parts += AnswerPart.Text(before)
        parts += AnswerPart.Image(m.groupValues[1], m.groupValues[2])
        at = m.range.last + 1
    }
    val rest = text.substring(at).trim('\n')
    if (rest.isNotBlank() || parts.isEmpty()) parts += AnswerPart.Text(rest)
    return parts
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
