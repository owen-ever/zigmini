package dev.zigmini.core

import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import dev.zigmini.core.strings.AgentProfileStrings

// Improvement 87: the app shows the active gateway's agent profile (name and icon) wherever it shows Zig, and the user's
// nickname on the user's own messages. The gateway keeps the profile (`GET /api/profile`, `profile.updated`); the icon is
// served at `/api/profile/icon?v=<version>`. The launcher name and icon stay "Zigmini" (Korean: 지그미니).
// Bug 630: the name functions below take the UI language with no default. An English default let a caller leave the
// language out, and the Korean screens showed "Me" and "Zig"; now the compiler asks every caller for the language.

/** The agent name shown while the gateway has given none (offline, older gateway). */
fun defaultAgentName(lang: UiLanguage): String = I18n.t(AgentProfileStrings, "profile.agentName", lang)

/** The user's name shown while the gateway has given no nickname. */
fun defaultUserName(lang: UiLanguage): String = I18n.t(AgentProfileStrings, "profile.userName", lang)

/** A gateway's profile: null fields are unknown or unset, and the app shows its defaults for them. */
data class AgentProfile(val nickname: String? = null, val agentName: String? = null, val agentIcon: String? = null)

private val ICON_VERSION = Regex("^[A-Za-z0-9_-]{1,64}$")

/** An icon version that is safe as a cache file name (the gateway sends a base-36 hash). */
fun isIconVersion(version: String): Boolean = ICON_VERSION.matches(version)

/**
 * [current] updated with the fields [data] carries (a `GET /api/profile` body or a `profile.updated` frame). A field left
 * out keeps its value. A name that is null or blank clears it; a name that is not a string is ignored. An icon version that
 * is null, not a string or not [isIconVersion] clears the icon, so the app shows its built-in picture.
 */
fun mergeProfile(current: AgentProfile, data: JsonObject): AgentProfile {
    fun name(key: String, keep: String?): String? = when (val value = data[key]) {
        null -> keep
        JsonNull -> null
        is JsonPrimitive -> if (value.isString) cleanName(value.content) else keep
        else -> keep
    }
    val icon = data["agentIcon"]
    return AgentProfile(
        nickname = name("nickname", current.nickname),
        agentName = name("agentName", current.agentName),
        agentIcon = if (icon == null) current.agentIcon else (icon as? JsonPrimitive)?.takeIf { it.isString }?.content?.takeIf(::isIconVersion),
    )
}

/** The agent's name as the app shows it: the profile's name, or [defaultAgentName]. */
fun agentDisplayName(name: String?, lang: UiLanguage): String = cleanName(name) ?: defaultAgentName(lang)

/** The user's name as the app shows it: the profile's nickname, or [defaultUserName]. */
fun userDisplayName(nickname: String?, lang: UiLanguage): String = cleanName(nickname) ?: defaultUserName(lang)

private fun cleanName(text: String?): String? {
    val name = text?.trim() ?: return null
    return if (name.length == 0) null else name
}

/** The first character (a whole code point) of [name], upper-cased, for a letter avatar; "" for a blank name. */
fun avatarLetter(name: String): String {
    val text = name.trim()
    if (text.isEmpty()) return ""
    return text.substring(0, text.offsetByCodePoints(0, 1)).uppercase()
}

/** The connection notification's title: the agent's name when the gateway gave one, else the app's name. */
fun connectionTitle(agentName: String?, lang: UiLanguage): String =
    I18n.t(AgentProfileStrings, "profile.connectionTitle", lang, "name" to (cleanName(agentName) ?: I18n.t(AgentProfileStrings, "profile.appName", lang)))

/** The icon cache path of gateway [gatewayId]'s icon [version] (`<gatewayId>/<version>`), or null when either is unsafe. */
fun profileIconPath(gatewayId: String, version: String): String? =
    if (isGatewayId(gatewayId) && isIconVersion(version)) "$gatewayId/$version" else null
