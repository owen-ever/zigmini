package dev.zigmini.core

import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive

// Improvement 87: the app shows the active gateway's agent profile (name and icon) wherever it shows Zig, and the user's
// nickname on the user's own messages. The gateway keeps the profile (`GET /api/profile`, `profile.updated`); the icon is
// served at `/api/profile/icon?v=<version>`. The launcher name and icon stay "지그미니".

/** The agent name shown while the gateway has given none (offline, older gateway). */
const val DEFAULT_AGENT_NAME = "지그"

/** The user's name shown while the gateway has given no nickname. */
const val DEFAULT_USER_NAME = "나"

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

/** The agent's name as the app shows it: the profile's name, or [DEFAULT_AGENT_NAME]. */
fun agentDisplayName(name: String?): String = cleanName(name) ?: DEFAULT_AGENT_NAME

/** The user's name as the app shows it: the profile's nickname, or [DEFAULT_USER_NAME]. */
fun userDisplayName(nickname: String?): String = cleanName(nickname) ?: DEFAULT_USER_NAME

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

/** The connection notification's title: the agent's name when the gateway gave one, else the app's name "지그미니". */
fun connectionTitle(agentName: String?): String = "${cleanName(agentName) ?: "지그미니"} 연결 유지 중"

/** The icon cache path of gateway [gatewayId]'s icon [version] (`<gatewayId>/<version>`), or null when either is unsafe. */
fun profileIconPath(gatewayId: String, version: String): String? =
    if (isGatewayId(gatewayId) && isIconVersion(version)) "$gatewayId/$version" else null
