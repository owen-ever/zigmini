package dev.zigmini.app

import dev.zigmini.core.UiLanguage
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

/** The words of the update's row (`VersionNoticeKt`, plan Todo 23 and bug 961): the shipped functions or one code mutant. */
internal class UpdateLineRules(val line: (String, JsonElement?, UiLanguage) -> String?, val id: (JsonElement?) -> String?)

private fun json(text: String) = Json.parseToJsonElement(text)

internal fun guardUpdateLine(rules: UpdateLineRules) {
    val progress = json("""{"id":"u1","from":"1.0.0","to":"1.0.1","phase":"restart","label":"다시 시작하는 중"}""")
    assertEquals("업데이트 중 (1.0.0 → 1.0.1): 다시 시작하는 중", rules.line("update.progress", progress, UiLanguage.KO))
    assertEquals("Updating (1.0.0 → 1.0.1): 다시 시작하는 중", rules.line("update.progress", progress, UiLanguage.EN))
    assertNull(rules.line("version.available", progress, UiLanguage.KO))
    val ends = """"from":"1.0.0","to":"1.0.1","message":"되돌렸습니다""""
    assertNull("a finished update has no row", rules.line("update.result", json("""{"ok":true,$ends}"""), UiLanguage.KO))
    assertEquals("되돌렸습니다", rules.line("update.result", json("""{"ok":false,$ends}"""), UiLanguage.KO))
    assertEquals("업데이트에 실패했습니다: 1.0.0 → 1.0.1", rules.line("update.result", json("""{"ok":false,"from":"1.0.0","to":"1.0.1"}"""), UiLanguage.KO))
    assertEquals("Update failed: 1.0.0 → 1.0.1", rules.line("update.result", json("""{"ok":false,"from":"1.0.0","to":"1.0.1","message":" "}"""), UiLanguage.EN))
    for (bad in listOf("""{"ok":"false",$ends}""", """{$ends}""", """{"ok":false,"to":"1.0.1"}""", """{"ok":false,"from":"1.0.0"}""", "[1]")) {
        assertNull(bad, rules.line("update.result", json(bad), UiLanguage.KO))
    }
    for (bad in listOf("""{"from":"1.0.0","to":"1.0.1"}""", """{"from":"1.0.0","label":"l"}""")) assertNull(bad, rules.line("update.progress", json(bad), UiLanguage.KO))
    assertNull(rules.line("update.progress", null, UiLanguage.KO))
}

internal fun guardUpdateId(rules: UpdateLineRules) {
    assertEquals("u1", rules.id(json("""{"id":"u1","ok":false}""")))
    for (none in listOf(null, JsonNull, json("[1]"), json("{}"), json("""{"id":1}"""), json("""{"id":" "}"""))) assertNull("$none", rules.id(none))
}

internal fun updateLineGuards(rules: UpdateLineRules) {
    guardUpdateLine(rules)
    guardUpdateId(rules)
}

private const val UPDATE_LINE_TARGET = "dev.zigmini.app.VersionNoticeKt"
private fun isUpdateLineTarget(name: String) = name == "updateLineOf" || name == "updateIdOf"

internal object UpdateLineMutator : CodeMutator(
    UPDATE_LINE_TARGET, ::isUpdateLineTarget,
    nullReturns(UPDATE_LINE_TARGET, ::isUpdateLineTarget) + zeroTestedSites(UPDATE_LINE_TARGET, ::isUpdateLineTarget),
) {
    fun rulesOf(bytes: ByteArray): UpdateLineRules {
        val methods = load(bytes).declaredMethods.filter { isUpdateLineTarget(it.name) }.associateBy { it.name }.onEach { it.value.isAccessible = true }
        fun call(name: String, vararg args: Any?) = try {
            methods.getValue(name).invoke(null, *args) as String?
        } catch (e: java.lang.reflect.InvocationTargetException) {
            throw e.targetException
        }
        return UpdateLineRules({ type, data, lang -> call("updateLineOf", type, data, lang) }, { data -> call("updateIdOf", data) })
    }
}

class GatewayUpdateLineGuardTest {
    private val shipped = UpdateLineRules(::updateLineOf, ::updateIdOf)

    @Test fun onlyAStepAndAFailureHaveARowAndItIsInTheAskedLanguage() = guardUpdateLine(shipped)

    @Test fun aResultNamesItsUpdate() = guardUpdateId(shipped)
}
