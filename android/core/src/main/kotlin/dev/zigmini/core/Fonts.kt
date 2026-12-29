package dev.zigmini.core

import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonElement

// Work 2818469f: the gateway keeps the user's font files and the one pick that the web and every app follow
// (`/api/settings/fonts`, `fonts.updated`). The app only reads the list and picks; the web uploads and deletes.

/** One font file on the gateway. [weights]: the lowest and highest weight of a variable font, null for a font with one weight. */
@Serializable
data class GatewayFont(val id: String, val name: String, val format: String, val size: Long, val weights: List<Int>?)

@Serializable
data class FontLimits(val maxBytes: Long, val maxFonts: Int)

/** [selected]: the id of the picked font, or null for the default font. */
@Serializable
data class GatewayFonts(val selected: String?, val fonts: List<GatewayFont>, val limits: FontLimits) {
    /** The picked font; null shows the default, also when the list does not have the pick. */
    val current: GatewayFont? get() = fonts.firstOrNull { it.id == selected }

    /** The state as text that [gatewayFontsOf] reads back, for the phone's own settings. */
    fun encode(): String = GatewayJson.encodeToString(serializer(), this)
}

private val FONT_ID = Regex("^[0-9a-f]{32}$")
private val FONT_FORMATS = setOf("ttf", "otf")

/** A font id as the gateway makes it; only such an id is used in a request path or a file name. */
fun isFontId(id: String): Boolean = FONT_ID.matches(id)

/** The state in an answer of the fonts API or in a `fonts.updated` event; null when any part of it is malformed. */
fun gatewayFontsOf(json: JsonElement?): GatewayFonts? {
    if (json == null) return null
    val state = runCatching { GatewayJson.decodeFromJsonElement(GatewayFonts.serializer(), json) }.getOrNull() ?: return null
    if (state.selected != null && !isFontId(state.selected)) return null
    if (state.limits.maxBytes < 1) return null
    return if (state.fonts.all(::isUsableFont)) state else null
}

private fun isUsableFont(font: GatewayFont): Boolean =
    isFontId(font.id) && font.name.isNotBlank() && font.format in FONT_FORMATS && isWeightRange(font.weights)

private fun isWeightRange(weights: List<Int>?): Boolean = weights == null || (weights.size == 2 && weights[0] <= weights[1])

/** The weights to load from a variable font: 100 to 900 in steps of 100, each moved into the font's own [range]. */
fun fontWeights(range: List<Int>): List<Int> = (1..9).map { (it * 100).coerceIn(range[0], range[1]) }.distinct()

/** The cache path of gateway [gatewayId]'s font [id] (`<gatewayId>/<id>`), or null when either is unsafe. */
fun fontPath(gatewayId: String, id: String): String? =
    if (isGatewayId(gatewayId) && isFontId(id)) "$gatewayId/$id" else null
