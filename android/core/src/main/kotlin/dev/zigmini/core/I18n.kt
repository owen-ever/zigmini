package dev.zigmini.core

import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody

/** The gateway-wide UI language (`/api/settings/language`, `ui-language.updated`). */
enum class UiLanguage(val wire: String) {
    EN("en"),
    KO("ko");

    companion object {
        fun fromWire(value: String?): UiLanguage? = entries.firstOrNull { it.wire == value }
    }
}

/**
 * The language of the screens: [saved], which the gateway in use has told, or before it has told one that of the [phone] (its language
 * code), so that somebody who just installed the app can read the enrollment. English where zigmini does not have the phone's.
 */
fun screenLanguage(saved: String?, phone: String): UiLanguage = UiLanguage.fromWire(saved) ?: UiLanguage.fromWire(phone) ?: UiLanguage.EN

/**
 * Dictionaries are split per area as `Map<key, Pair<en, ko>>` in `strings/<Area>Strings.kt`; callers pass the map, so
 * no central registry exists. A missing or blank string falls back to English, then to the key.
 */
object I18n {
    fun t(dict: Map<String, Pair<String, String>>, key: String, lang: UiLanguage, vararg params: Pair<String, String>): String {
        val entry = dict[key]
        val chosen = when (lang) {
            UiLanguage.EN -> entry?.first
            UiLanguage.KO -> entry?.second
        }
        val text = chosen?.takeIf { it.isNotBlank() } ?: entry?.first?.takeIf { it.isNotBlank() } ?: key
        return fill(text, params)
    }

    private fun fill(text: String, params: Array<out Pair<String, String>>): String {
        if (params.isEmpty()) return text
        val values = params.toMap()
        return PLACEHOLDER.replace(text) { match -> values[match.groupValues[1]] ?: match.value }
    }

    /** The keys of [dict] whose English or Korean string is blank; a dictionary test expects none. */
    fun blankKeys(dict: Map<String, Pair<String, String>>): List<String> =
        dict.filter { (_, value) -> value.first.isBlank() || value.second.isBlank() }.keys.sorted()

    private val PLACEHOLDER = Regex("""\{(\w+)\}""")
}

/** `{ "language": "en" | "ko" }` of the language API or the `ui-language.updated` event; null when malformed. */
fun uiLanguageOf(json: JsonElement?): UiLanguage? = UiLanguage.fromWire((json as? JsonObject)?.str("language"))

/** The answer of the language API. [windows]: the gateway runs on a Windows PC; a Mac leaves the field out (src/ui-language.ts). */
data class GatewayLanguage(val language: UiLanguage, val windows: Boolean)

fun gatewayLanguageOf(json: JsonElement?): GatewayLanguage? =
    uiLanguageOf(json)?.let { GatewayLanguage(it, (json as? JsonObject)?.get("windows") == JsonPrimitive(true)) }

private val LANGUAGE_JSON = "application/json".toMediaType()
private const val LANGUAGE_PATH = "api/settings/language"

private fun GatewayApi.languageRequest(auth: Map<String, String>): Request.Builder =
    Request.Builder().url(base.newBuilder().addPathSegments(LANGUAGE_PATH).build()).header("User-Agent", userAgent)
        .apply { auth.forEach { (name, value) -> header(name, value) } }

/**
 * `GET /api/settings/language`, or null when the gateway does not know the setting (an older gateway, 404) or answers
 * something else. [auth] carries the device credential headers; GatewayApi keeps its own credential private.
 */
fun GatewayApi.uiLanguage(auth: Map<String, String>): GatewayLanguage? =
    http.newCall(languageRequest(auth).get().build()).execute().use { res ->
        if (!res.isSuccessful) return null
        gatewayLanguageOf(runCatching { GatewayJson.parseToJsonElement(res.body?.string().orEmpty()) }.getOrNull())
    }

/** `PUT /api/settings/language`: the saved language, or a [GatewayException] when the gateway refuses. */
fun GatewayApi.saveUiLanguage(lang: UiLanguage, auth: Map<String, String>): UiLanguage {
    val payload = buildJsonObject { put("language", lang.wire) }.toString().toRequestBody(LANGUAGE_JSON)
    return http.newCall(languageRequest(auth).put(payload).build()).execute().use { res ->
        val json = runCatching { GatewayJson.parseToJsonElement(res.body?.string().orEmpty()) }.getOrNull()
        if (!res.isSuccessful) throw GatewayException(res.code, (json as? JsonObject)?.str("error") ?: "http_${res.code}")
        uiLanguageOf(json) ?: throw GatewayException(res.code, "malformed_language")
    }
}
