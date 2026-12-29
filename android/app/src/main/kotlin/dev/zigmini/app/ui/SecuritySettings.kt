package dev.zigmini.app.ui

import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.IconButton
import androidx.compose.material3.Switch
import androidx.compose.material3.SwitchDefaults
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.foundation.background
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.zigmini.app.UiState
import dev.zigmini.core.GatewayApi
import dev.zigmini.core.GatewayException
import dev.zigmini.core.GatewayJson
import dev.zigmini.core.GatewaySocket
import dev.zigmini.core.UiLanguage
import dev.zigmini.core.strings.SettingsStrings
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.longOrNull
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import okhttp3.HttpUrl
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody

/*
 * Improvement 250: the web's security and verification settings on the phone. The gateway owns every value: the
 * engine-message check (`/api/settings/security-check`, event `security-check.updated`), the output check
 * (`/api/settings/repo-security-check`, `repo-security-check.updated`) and formal verification with one switch and one
 * Install action per tool (`/api/settings/formal-verification/tools/<id>[/install]`, `formal-verification.updated`).
 * Bug 259: a tool switch only chooses whether checks use the installed tool; only the Install action installs it. The app
 * shows what the gateway answers and asks it to change; the gateway may refuse a change from the app port (403).
 */

const val ENGINE_CHECK_PATH = "api/settings/security-check"
const val OUTPUT_CHECK_PATH = "api/settings/repo-security-check"
const val FORMAL_PATH = "api/settings/formal-verification"

object SettingId {
    const val ENGINE = "engine"
    const val OUTPUT = "output"
    const val FORMAL = "formal"
    fun tool(id: String) = "formal:$id"
    fun install(id: String) = "formal-install:$id"
}

/** What a formal tool row offers next to its switch: the Install button, the "Installing…" line, or nothing. */
enum class FormalInstallAction { INSTALL, INSTALLING }

/** Bug 259: a tool that is not installed or failed to install offers Install; an install that runs shows "Installing…". */
internal fun formalInstallAction(status: String): FormalInstallAction? = when (status) {
    "not_installed", "failed" -> FormalInstallAction.INSTALL
    "installing" -> FormalInstallAction.INSTALLING
    else -> null
}

data class FormalTool(val id: String, val label: String, val description: String, val enabled: Boolean, val status: String, val error: String?)
/** [revision] grows with every change the gateway publishes (bug 259); null from a gateway without it. */
data class FormalSettings(val enabled: Boolean, val busy: Boolean, val error: String?, val tools: List<FormalTool>, val revision: Long? = null)

/** Null values are not known yet; [saving] holds the [SettingId]s whose change the gateway has not answered. */
data class SecuritySettingsState(
    val engineCheck: Boolean? = null,
    val outputCheck: Boolean? = null,
    val formal: FormalSettings? = null,
    val saving: Set<String> = emptySet(),
    val error: String? = null,
)

/** `{ "enabled": true | false }` of a setting answer or event; null for anything else. */
internal fun settingEnabledOf(json: JsonElement?): Boolean? {
    val value = (json as? JsonObject)?.get("enabled") as? JsonPrimitive ?: return null
    if (value.isString) return null
    return value.booleanOrNull
}

private fun JsonObject.text(key: String): String? = (this[key] as? JsonPrimitive)?.takeIf { it.isString }?.content

internal fun formalToolOf(json: JsonElement): FormalTool? {
    val obj = json as? JsonObject ?: return null
    val id = obj.text("id")?.takeIf { it.isNotBlank() } ?: return null
    val enabled = settingEnabledOf(obj) ?: return null
    return FormalTool(
        id = id,
        label = obj.text("label")?.takeIf { it.isNotBlank() } ?: id,
        description = obj.text("description").orEmpty(),
        enabled = enabled,
        status = obj.text("status") ?: "off",
        error = obj.text("error")?.takeIf { it.isNotBlank() },
    )
}

/** The formal verification state the gateway answers and broadcasts; null when `enabled` or `tools` is malformed. */
internal fun formalSettingsOf(json: JsonElement?): FormalSettings? {
    val obj = json as? JsonObject ?: return null
    val enabled = settingEnabledOf(obj) ?: return null
    val tools = obj["tools"] as? JsonArray ?: return null
    val busy = (obj["busy"] as? JsonPrimitive)?.takeIf { !it.isString }?.booleanOrNull == true
    val revision = (obj["revision"] as? JsonPrimitive)?.longOrNull
    return FormalSettings(enabled, busy, obj.text("error")?.takeIf { it.isNotBlank() }, tools.mapNotNull(::formalToolOf), revision)
}

/**
 * The formal state to show (bug 259): the answer to an Install request can arrive after the events of an install that
 * already ended, so [incoming] with a lower revision than [current] keeps [current]. A state without a revision replaces it.
 */
internal fun newerFormal(current: FormalSettings?, incoming: FormalSettings): FormalSettings {
    val shown = current?.revision ?: return incoming
    val next = incoming.revision ?: return incoming
    return if (next < shown) current else incoming
}

/** The [SettingsStrings] key for a refused change: the app port may not change it (403), or a tool install runs (409). */
internal fun settingRefusalKey(status: Int): String? = when (status) {
    403 -> "settings.error.forbidden"
    409 -> "settings.error.busy"
    else -> null
}

internal fun switchUsable(connected: Boolean, known: Boolean, saving: Boolean): Boolean = connected && known && !saving

internal fun SecuritySettingsState.withEnabled(id: String, enabled: Boolean): SecuritySettingsState = when (id) {
    SettingId.ENGINE -> copy(engineCheck = enabled)
    SettingId.OUTPUT -> copy(outputCheck = enabled)
    else -> this
}

private val SETTINGS_JSON = "application/json".toMediaType()

private fun GatewayApi.formalUrl(toolId: String?): HttpUrl = base.newBuilder().addPathSegments(FORMAL_PATH)
    .apply { if (toolId != null) addPathSegment("tools").addPathSegment(toolId) }.build()

private fun GatewayApi.settingsRequest(url: HttpUrl, auth: Map<String, String>): Request.Builder =
    Request.Builder().url(url).header("User-Agent", userAgent).apply { auth.forEach { (name, value) -> header(name, value) } }

private fun parseJson(body: String?): JsonElement? = runCatching { GatewayJson.parseToJsonElement(body.orEmpty()) }.getOrNull()

private fun refusal(code: Int, json: JsonElement?): GatewayException =
    GatewayException(code, ((json as? JsonObject)?.get("error") as? JsonPrimitive)?.takeIf { it.isString }?.content ?: "http_$code")

private fun enabledBody(enabled: Boolean) = buildJsonObject { put("enabled", enabled) }.toString().toRequestBody(SETTINGS_JSON)

/** `GET` of an `{enabled}` setting at [path]; null when the gateway does not know it (an older gateway) or answers something else. */
fun GatewayApi.settingEnabled(path: String, auth: Map<String, String>): Boolean? =
    http.newCall(settingsRequest(base.newBuilder().addPathSegments(path).build(), auth).get().build()).execute().use { res ->
        if (!res.isSuccessful) null else settingEnabledOf(parseJson(res.body?.string()))
    }

/** `PUT {enabled}` at [path]: the saved value, or a [GatewayException] with the gateway's error when it refuses. */
fun GatewayApi.saveSettingEnabled(path: String, enabled: Boolean, auth: Map<String, String>): Boolean =
    http.newCall(settingsRequest(base.newBuilder().addPathSegments(path).build(), auth).put(enabledBody(enabled)).build()).execute().use { res ->
        val json = parseJson(res.body?.string())
        if (!res.isSuccessful) throw refusal(res.code, json)
        settingEnabledOf(json) ?: throw GatewayException(res.code, "malformed_setting")
    }

fun GatewayApi.formalSettings(auth: Map<String, String>): FormalSettings? =
    http.newCall(settingsRequest(formalUrl(null), auth).get().build()).execute().use { res ->
        if (!res.isSuccessful) null else formalSettingsOf(parseJson(res.body?.string()))
    }

private fun GatewayApi.formalState(request: Request): FormalSettings =
    http.newCall(request).execute().use { res ->
        val json = parseJson(res.body?.string())
        if (!res.isSuccessful) throw refusal(res.code, json)
        formalSettingsOf(json) ?: throw GatewayException(res.code, "malformed_formal_verification")
    }

/** `PUT {enabled}` of one tool's switch (whether checks use the installed tool): the gateway's new state. */
fun GatewayApi.saveFormal(toolId: String, enabled: Boolean, auth: Map<String, String>): FormalSettings =
    formalState(settingsRequest(formalUrl(toolId), auth).put(enabledBody(enabled)).build())

/** `POST` (no body) of one tool's Install action: the gateway's state with that tool installing; progress arrives as events. */
fun GatewayApi.installFormal(toolId: String, auth: Map<String, String>): FormalSettings =
    formalState(
        settingsRequest(formalUrl(toolId).newBuilder().addPathSegment("install").build(), auth)
            .post(ByteArray(0).toRequestBody(null)).build(),
    )

@Composable
internal fun SecuritySettingsSection(state: UiState, actions: AppActions) {
    val settings = state.securitySettings
    val connected = state.connection == GatewaySocket.State.OPEN
    Column(
        Modifier.fillMaxWidth().clip(RoundedCornerShape(6.dp)).background(Zig.card).padding(12.dp).testTag("security-settings"),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Text(
            tr(SettingsStrings, "settings.section.title"), color = Zig.text, fontSize = 15.sp, fontWeight = FontWeight.SemiBold,
            modifier = Modifier.semantics { heading() },
        )
        LanguageChoice(state.uiLanguage, connected, actions.setUiLanguage)
        state.fonts?.let { FontChoice(it, state.fontSample, connected, actions) }
        SettingSwitch(
            title = tr(SettingsStrings, "settings.engineCheck.title"),
            summary = tr(SettingsStrings, "settings.engineCheck.summary"),
            detail = tr(SettingsStrings, "settings.engineCheck.detail"),
            checked = settings.engineCheck == true,
            enabled = switchUsable(connected, settings.engineCheck != null, SettingId.ENGINE in settings.saving),
            tag = "setting-engine-check",
        ) { actions.setSecuritySetting(SettingId.ENGINE, it) }
        SettingSwitch(
            title = tr(SettingsStrings, "settings.outputCheck.title"),
            summary = tr(SettingsStrings, "settings.outputCheck.summary"),
            detail = tr(SettingsStrings, "settings.outputCheck.detail"),
            checked = settings.outputCheck == true,
            enabled = switchUsable(connected, settings.outputCheck != null, SettingId.OUTPUT in settings.saving),
            tag = "setting-output-check",
        ) { actions.setSecuritySetting(SettingId.OUTPUT, it) }
        if (FORMAL_SETTINGS_SHOWN) FormalSwitches(settings, connected, actions)
        when {
            settings.saving.isNotEmpty() -> Text(tr(SettingsStrings, "settings.saving"), color = Zig.muted, fontSize = 12.sp)
            settings.error != null -> Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Text(
                    settings.error, color = Zig.errorText, fontSize = 12.sp, lineHeight = 17.sp,
                    modifier = Modifier.weight(1f).semantics { liveRegion = LiveRegionMode.Polite }.testTag("security-settings-error"),
                )
                PillButton(
                    tr(SettingsStrings, "settings.retry"), Zig.input, enabled = connected,
                    modifier = Modifier.testTag("security-settings-retry"), onClick = actions.reloadSecuritySettings,
                )
            }
        }
    }
}

/**
 * Bug 377: the formal verification group is hidden. Its text promised checks of concurrent designs, but the repo has no
 * TLA+ model yet, nothing runs `bun run formal:check` on its own, and the switch adds no duty to the session rules.
 * Only the UI is hidden: the API calls, the state and FormalSwitches stay. Improvement 375 (the concurrency test work)
 * sets this back to true, like FORMAL_SETTINGS_SHOWN in web/app.js.
 */
internal const val FORMAL_SETTINGS_SHOWN = false

/** Bug 259: "Formal verification" is only a group title; each tool has its switch and, when not installed, an Install button. */
@Composable
internal fun FormalSwitches(settings: SecuritySettingsState, connected: Boolean, actions: AppActions) {
    val formal = settings.formal
    Text(
        tr(SettingsStrings, "settings.formal.title"), color = Zig.text, fontSize = 14.sp, lineHeight = 19.sp, fontWeight = FontWeight.SemiBold,
        modifier = Modifier.fillMaxWidth().semantics { heading() }.testTag("setting-formal-group"),
    )
    if (formal == null) return
    for (tool in formal.tools) {
        val descriptionKey = "settings.formal.tool.${tool.id}"
        val description = if (descriptionKey in SettingsStrings) tr(SettingsStrings, descriptionKey) else tool.description
        val summaryKey = "settings.formal.toolSummary.${tool.id}"
        val summary = if (summaryKey in SettingsStrings) tr(SettingsStrings, summaryKey) else description
        val statusKey = "settings.formal.status.${tool.status}"
        val status = if (statusKey in SettingsStrings) tr(SettingsStrings, statusKey) else tool.status
        val failure = tool.error?.let { tr(SettingsStrings, "settings.formal.toolFailed", "error" to it) }
        SettingSwitch(
            title = tr(SettingsStrings, "settings.formal.toolTitle", "label" to tool.label, "status" to status),
            summary = failure ?: summary,
            detail = listOfNotNull(description.ifBlank { null }, failure).joinToString("\n\n"),
            checked = tool.enabled,
            enabled = switchUsable(connected, !formal.busy, SettingId.tool(tool.id) in settings.saving),
            tag = "setting-formal-tool-${tool.id}",
            modifier = Modifier.padding(start = 16.dp),
            summaryColor = if (failure != null) Zig.errorText else Zig.muted,
        ) { actions.setFormal(tool.id, it) }
        when (formalInstallAction(tool.status)) {
            FormalInstallAction.INSTALL -> PillButton(
                tr(SettingsStrings, "settings.formal.install"), Zig.input,
                enabled = switchUsable(connected, !formal.busy, SettingId.install(tool.id) in settings.saving),
                modifier = Modifier.padding(start = 16.dp).testTag("setting-formal-install-${tool.id}"),
            ) { actions.installFormal(tool.id) }
            FormalInstallAction.INSTALLING -> Text(
                tr(SettingsStrings, "settings.formal.status.installing"), color = Zig.muted, fontSize = 12.sp,
                modifier = Modifier.padding(start = 16.dp).semantics { liveRegion = LiveRegionMode.Polite }.testTag("setting-formal-installing-${tool.id}"),
            )
            null -> Unit
        }
    }
}

@Composable
private fun LanguageChoice(current: UiLanguage, connected: Boolean, choose: (UiLanguage) -> Unit) {
    Column(Modifier.fillMaxWidth().testTag("setting-language"), verticalArrangement = Arrangement.spacedBy(6.dp)) {
        SettingHeader(
            tr(SettingsStrings, "settings.language.title"),
            tr(SettingsStrings, "settings.language.summary"),
            tr(SettingsStrings, "settings.language.detail"),
            "setting-language",
            Modifier.fillMaxWidth(),
        )
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            for (lang in UiLanguage.entries) {
                val chosen = lang == current
                PillButton(
                    tr(SettingsStrings, "settings.language.${lang.wire}"),
                    if (chosen) Zig.accent else Zig.input,
                    enabled = connected,
                    modifier = Modifier.weight(1f).semantics { selected = chosen }.testTag("language-${lang.wire}"),
                ) { if (!chosen) choose(lang) }
            }
        }
    }
}

@Composable
internal fun SettingHeader(title: String, summary: String, detail: String, tag: String, modifier: Modifier, summaryColor: androidx.compose.ui.graphics.Color = Zig.muted) {
    Row(modifier, verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(4.dp)) {
        Column(Modifier.weight(1f)) {
            Text(title, color = Zig.text, fontSize = 14.sp, lineHeight = 19.sp, fontWeight = FontWeight.SemiBold)
            Text(summary, color = summaryColor, fontSize = 12.sp, lineHeight = 17.sp, modifier = Modifier.testTag("$tag-summary"))
        }
        InfoButton(title, detail, tag)
    }
}

@Composable
private fun SettingSwitch(
    title: String,
    summary: String,
    detail: String,
    checked: Boolean,
    enabled: Boolean,
    tag: String,
    modifier: Modifier = Modifier,
    summaryColor: androidx.compose.ui.graphics.Color = Zig.muted,
    onChange: (Boolean) -> Unit,
) {
    Row(modifier.fillMaxWidth().testTag(tag), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        SettingHeader(title, summary, detail, tag, Modifier.weight(1f), summaryColor)
        Switch(
            checked = checked,
            onCheckedChange = onChange,
            enabled = enabled,
            colors = SwitchDefaults.colors(checkedTrackColor = Zig.accent, uncheckedTrackColor = Zig.input, uncheckedBorderColor = Zig.neutral),
            modifier = Modifier.semantics { contentDescription = title }.testTag("$tag-switch"),
        )
    }
}

@Composable
private fun InfoButton(title: String, detail: String, tag: String) {
    var open by rememberSaveable { mutableStateOf(false) }
    val description = tr(SettingsStrings, "settings.info", "name" to title)
    IconButton(onClick = { open = true }, modifier = Modifier.size(40.dp).semantics { contentDescription = description }.testTag("$tag-info")) {
        Box(Modifier.size(22.dp).border(1.dp, Zig.muted, CircleShape).clearAndSetSemantics {}, contentAlignment = Alignment.Center) {
            Text("i", color = Zig.muted, fontSize = 13.sp, fontWeight = FontWeight.Bold)
        }
    }
    if (open) {
        AlertDialog(
            onDismissRequest = { open = false },
            title = { Text(title) },
            text = { Text(detail, modifier = Modifier.testTag("$tag-detail")) },
            confirmButton = {
                TextButton(onClick = { open = false }, modifier = Modifier.testTag("$tag-detail-close")) { Text(tr(SettingsStrings, "settings.close")) }
            },
        )
    }
}
