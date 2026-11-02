package dev.zigmini.app

import dev.zigmini.app.ui.FormalInstallAction
import dev.zigmini.app.ui.FormalSettings
import dev.zigmini.app.ui.FormalTool
import dev.zigmini.app.ui.formalInstallAction
import dev.zigmini.app.ui.formalSettingsOf
import dev.zigmini.app.ui.settingEnabledOf
import dev.zigmini.app.ui.settingRefusalKey
import dev.zigmini.app.ui.switchUsable
import dev.zigmini.core.GatewayJson
import kotlinx.serialization.json.JsonElement
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test
import java.lang.reflect.InvocationTargetException

internal class SettingRules(
    val enabled: (JsonElement?) -> Boolean?,
    val formal: (JsonElement?) -> FormalSettings?,
    val refusal: (Int) -> String?,
    val usable: (Boolean, Boolean, Boolean) -> Boolean,
    val install: (String) -> FormalInstallAction?,
)
internal val shippedSettings = SettingRules(::settingEnabledOf, ::formalSettingsOf, ::settingRefusalKey, ::switchUsable, ::formalInstallAction)
private fun json(text: String) = GatewayJson.parseToJsonElement(text)
private const val TOOL = """{"id":"tla-tlc","label":"TLA+","description":"desc","enabled":true,"status":"installed","error":null}"""
private fun state(tools: String = "[$TOOL]", busy: String = "false", error: String = "null") =
    json("""{"enabled":true,"busy":$busy,"error":$error,"tools":$tools}""")

internal fun guardEnabledValues(rule: SettingRules) {
    assertEquals(true, rule.enabled(json("""{"enabled":true}""")))
    assertEquals(false, rule.enabled(json("""{"enabled":false}""")))
}
internal fun guardEnabledRejects(rule: SettingRules) {
    assertNull(rule.enabled(null))
    for (data in listOf("null", "[]", "true", "\"true\"", "{}", """{"on":true}""", """{"enabled":"true"}""", """{"enabled":1}""", """{"enabled":null}""", """{"enabled":[true]}""")) {
        assertNull(data, rule.enabled(json(data)))
    }
}
internal fun guardFormalState(rule: SettingRules) {
    assertEquals(
        FormalSettings(true, true, "brew missing", listOf(FormalTool("tla-tlc", "TLA+", "desc", true, "installed", null))),
        rule.formal(json("""{"enabled":true,"busy":true,"error":"brew missing","tools":[$TOOL]}""")),
    )
    assertEquals(FormalSettings(false, false, null, emptyList()), rule.formal(json("""{"enabled":false,"tools":[]}""")))
}
internal fun guardFormalRejects(rule: SettingRules) {
    assertNull(rule.formal(null))
    for (data in listOf("null", "[]", """{"tools":[]}""", """{"enabled":"true","tools":[]}""", """{"enabled":true}""", """{"enabled":true,"tools":{}}""")) {
        assertNull(data, rule.formal(json(data)))
    }
    assertEquals(false, rule.formal(state(busy = "\"true\""))?.busy)
    assertEquals(true, rule.formal(state(busy = "true"))?.busy)
    assertEquals(null, rule.formal(state(error = "\" \""))?.error)
    assertEquals(null, rule.formal(state(error = "5"))?.error)
}
internal fun guardFormalTools(rule: SettingRules) {
    val dropped = listOf(
        """{"label":"x","enabled":true}""", """{"id":"","enabled":true}""", """{"id":" ","enabled":true}""", """{"id":5,"enabled":true}""",
        """{"id":"a"}""", """{"id":"a","enabled":"true"}""", "1", "null",
    )
    assertEquals(emptyList<FormalTool>(), rule.formal(state("[${dropped.joinToString(",")}]"))?.tools)
    val sparse = rule.formal(state("""[{"id":"tool","enabled":false,"label":" ","error":" "},{"id":"t2","enabled":true,"label":7,"description":7,"status":"failed","error":"why"}]"""))
    assertEquals(
        listOf(FormalTool("tool", "tool", "", false, "off", null), FormalTool("t2", "t2", "", true, "failed", "why")),
        sparse?.tools,
    )
}
internal fun guardRefusal(rule: SettingRules) {
    assertEquals("settings.error.forbidden", rule.refusal(403))
    assertEquals("settings.error.busy", rule.refusal(409))
    for (status in listOf(200, 400, 401, 402, 404, 408, 410, 500, 503)) assertNull("$status", rule.refusal(status))
}
internal fun guardUsable(rule: SettingRules) {
    for (connected in listOf(true, false)) for (known in listOf(true, false)) for (saving in listOf(true, false)) {
        assertEquals("connected=$connected known=$known saving=$saving", connected && known && !saving, rule.usable(connected, known, saving))
    }
}
/** Bug 259: Install for a tool that is not installed or failed, "Installing…" while it installs, nothing otherwise. */
internal fun guardInstallAction(rule: SettingRules) {
    assertEquals(FormalInstallAction.INSTALL, rule.install("not_installed"))
    assertEquals(FormalInstallAction.INSTALL, rule.install("failed"))
    assertEquals(FormalInstallAction.INSTALLING, rule.install("installing"))
    for (status in listOf("installed", "off", "", "unknown", "Failed", "not installed")) assertNull(status, rule.install(status))
}
internal fun guardSettings(rule: SettingRules) {
    guardEnabledValues(rule); guardEnabledRejects(rule); guardFormalState(rule); guardFormalRejects(rule)
    guardFormalTools(rule); guardRefusal(rule); guardUsable(rule); guardInstallAction(rule)
}

internal val SETTINGS_METHODS = setOf("settingEnabledOf", "text", "formalToolOf", "formalSettingsOf", "settingRefusalKey", "switchUsable", "formalInstallAction")

internal class SettingsMutator : CodeMutator("dev.zigmini.app.ui.SecuritySettingsKt", { it in SETTINGS_METHODS }, emptyMap()) {
    fun rules(bytes: ByteArray): SettingRules {
        val methods = load(bytes).declaredMethods.filter { it.name in SETTINGS_METHODS }.associateBy { it.name }
        fun call(name: String, vararg args: Any?): Any? = try {
            methods.getValue(name).invoke(null, *args)
        } catch (e: InvocationTargetException) {
            throw e.targetException
        }
        return SettingRules(
            { data -> call("settingEnabledOf", data) as Boolean? },
            { data -> call("formalSettingsOf", data) as FormalSettings? },
            { status -> call("settingRefusalKey", status) as String? },
            { connected, known, saving -> call("switchUsable", connected, known, saving) as Boolean },
            { status -> call("formalInstallAction", status) as FormalInstallAction? },
        )
    }
}

class SecuritySettingsGuardTest {
    @Test fun enabledValuesParse() = guardEnabledValues(shippedSettings)
    @Test fun enabledRejectsEverythingButABooleanEnabled() = guardEnabledRejects(shippedSettings)
    @Test fun formalStateParsesTheGatewayAnswer() = guardFormalState(shippedSettings)
    @Test fun formalStateRejectsAMalformedOverallState() = guardFormalRejects(shippedSettings)
    @Test fun formalToolsDropMalformedEntriesAndFillDefaults() = guardFormalTools(shippedSettings)
    @Test fun onlyForbiddenAndBusyHaveTheirOwnWords() = guardRefusal(shippedSettings)
    @Test fun aSwitchTakesATapOnlyWhenConnectedKnownAndIdle() = guardUsable(shippedSettings)
    @Test fun onlyNotInstalledAndFailedToolsOfferInstall() = guardInstallAction(shippedSettings)
}
