package dev.zigmini.app

import dev.zigmini.app.ui.FormalInstallAction
import dev.zigmini.app.ui.FormalSettings
import dev.zigmini.app.ui.FormalTool
import dev.zigmini.app.ui.formalInstallAction
import dev.zigmini.app.ui.formalSettingsOf
import dev.zigmini.app.ui.newerFormal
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
    val newer: (FormalSettings?, FormalSettings) -> FormalSettings,
)
internal val shippedSettings = SettingRules(::settingEnabledOf, ::formalSettingsOf, ::settingRefusalKey, ::switchUsable, ::formalInstallAction, ::newerFormal)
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
/** Bug 259: the revision is read, and a state older than the shown one never replaces it. */
internal fun guardFormalRevision(rule: SettingRules) {
    assertEquals(7L, rule.formal(json("""{"enabled":true,"revision":7,"tools":[]}"""))?.revision)
    assertNull(rule.formal(json("""{"enabled":true,"tools":[]}"""))?.revision)
    assertNull(rule.formal(json("""{"enabled":true,"revision":true,"tools":[]}"""))?.revision)
    fun at(revision: Long?) = FormalSettings(true, false, null, emptyList(), revision)
    val shown = at(7)
    assertEquals(listOf(shown, at(7), at(8)), listOf(5L, 7L, 8L).map { rule.newer(shown, at(it)) })
    assertEquals(at(null), rule.newer(shown, at(null)))
    val sameRevision = FormalSettings(false, true, null, emptyList(), 7)
    assertEquals("a state with the same revision is the newer read", sameRevision, rule.newer(shown, sameRevision))
    assertEquals(at(3), rule.newer(at(null), at(3)))
    assertEquals(at(3), rule.newer(null, at(3)))
}
internal fun guardSettings(rule: SettingRules) {
    guardEnabledValues(rule); guardEnabledRejects(rule); guardFormalState(rule); guardFormalRejects(rule)
    guardFormalTools(rule); guardRefusal(rule); guardUsable(rule); guardInstallAction(rule); guardFormalRevision(rule)
}

internal val SETTINGS_METHODS = setOf("settingEnabledOf", "text", "formalToolOf", "formalSettingsOf", "settingRefusalKey", "switchUsable", "formalInstallAction", "newerFormal")

/**
 * Equivalent mutants the generic rules miss (seen with ZGW_MUTANTS=all, bug 259 work). The early exits `?: return null`
 * and `if (value.isString) return null` already push ACONST_NULL before ARETURN, so returnNull changes nothing. Each
 * `takeIf { it.isNotBlank() }` pushes ICONST_1 for "not blank" that reaches IFEQ through GOTO/NOP or an unnamed spilled
 * int slot (istore/iload); IFEQ only asks whether it is zero, so 1 and 2 take the same branch. In formalSettingsOf the
 * `== true` of busy passes ICONST_1 to Boolean.valueOf(Z), which tests it with IFEQ, so 2 still gives TRUE.
 */
internal val SETTINGS_EQUIVALENT = mapOf(
    Regex("settingEnabledOf@ARETURN#[01]:returnNull") to "these two early exits already push ACONST_NULL before ARETURN",
    Regex("formalToolOf@ARETURN#[0-2]:returnNull") to "these three early exits already push ACONST_NULL before ARETURN",
    Regex("formalSettingsOf@ARETURN#[0-2]:returnNull") to "these three early exits already push ACONST_NULL before ARETURN",
    Regex("formalToolOf@ICONST_1#[0-2]:1to2") to "isNotBlank true reaches IFEQ through GOTO/NOP or an unnamed istore/iload slot; both 1 and 2 are nonzero",
    Regex("formalSettingsOf@ICONST_1#2:1to2") to "isNotBlank true of error reaches IFEQ through an unnamed istore/iload slot; both 1 and 2 are nonzero",
    Regex("formalSettingsOf@ICONST_1#1:1to2") to "the true of busy == true goes to Boolean.valueOf(Z), which tests it with IFEQ; 2 still gives TRUE",
)
internal class SettingsMutator : CodeMutator("dev.zigmini.app.ui.SecuritySettingsKt", { it in SETTINGS_METHODS }, SETTINGS_EQUIVALENT) {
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
            { current, incoming -> call("newerFormal", current, incoming) as FormalSettings },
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
