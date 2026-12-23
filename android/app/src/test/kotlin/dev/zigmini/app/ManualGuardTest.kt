package dev.zigmini.app

import dev.zigmini.core.UiLanguage
import dev.zigmini.core.ManualLang
import dev.zigmini.core.ManualResult
import dev.zigmini.core.manualBody
import dev.zigmini.core.manualResultOf
import dev.zigmini.core.otherManualLang
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/** The manual rules of `dev.zigmini.core.ManualKt`: the shipped functions or one code mutant. */
internal class ManualRule(
    val result: (Int, String) -> ManualResult,
    val body: (String) -> String,
    val other: (ManualLang) -> ManualLang,
    /** The call that leaves the language out, as the gateway client does. */
    val resultWithoutLanguage: (Int, String) -> ManualResult,
)

internal val shippedManual = ManualRule({ status, text -> manualResultOf(status, text, UiLanguage.KO) }, ::manualBody, ::otherManualLang, { status, text -> manualResultOf(status, text) })

/** Mutation guard 1: only a 2xx answer with text is the manual; a 404 (an older gateway or no file) is missing; the rest fail. */
internal fun guardManualResult(rule: ManualRule) {
    for (status in listOf(200, 299)) assertEquals("$status", ManualResult.Loaded("# 설명서"), rule.result(status, "# 설명서"))
    assertEquals(ManualResult.Loaded("# 설명서"), rule.result(200, "English | [한국어](manual.ko.md)\n\n# 설명서"))
    for (text in listOf("", "  \n ")) for (status in listOf(200, 299)) assertEquals("$status", ManualResult.Missing, rule.result(status, text))
    for (status in listOf(199, 300)) assertEquals("$status", ManualResult.Failed("매뉴얼을 불러오지 못했습니다 (HTTP $status)"), rule.result(status, ""))
    assertEquals(ManualResult.Missing, rule.result(404, "not found"))
    assertEquals(ManualResult.Failed("Could not load the manual (HTTP 500)"), rule.resultWithoutLanguage(500, "# T"))
    for (status in listOf(199, 300, 401, 403, 405, 500, 503)) {
        assertEquals("$status", ManualResult.Failed("매뉴얼을 불러오지 못했습니다 (HTTP $status)"), rule.result(status, "# 설명서"))
    }
}

/** Mutation guard 2: only a first line with a language link is dropped, with the blank lines after it. */
internal fun guardManualBody(rule: ManualRule) {
    assertEquals("# T\nx", rule.body("English | [한국어](manual.ko.md)\n\n# T\nx"))
    assertEquals("# T", rule.body("[English](manual.md) | 한국어\r\n\r\n# T"))
    assertEquals("", rule.body("[English](manual.md) | 한국어"))
    assertEquals("only line breaks are trimmed", "\u0000 # T", rule.body("[English](manual.md) | 한국어\n\u0000 # T"))
    assertEquals("# T\n[a](manual.md)", rule.body("# T\n[a](manual.md)"))
    assertEquals("intro\n\n# T", rule.body("intro\n\n# T"))
    assertEquals("see manual.md\n# T", rule.body("see manual.md\n# T"))
    for (first in listOf("[English](MANUAL.md) | 한국어", "English | [한국어](MANUAL.KO.MD)")) assertEquals(first, "$first\n# T", rule.body("$first\n# T"))
}

/** Mutation guard 3: the switch always offers the other language. */
internal fun guardOtherLang(rule: ManualRule) {
    assertEquals(ManualLang.En, rule.other(ManualLang.Ko))
    assertEquals(ManualLang.Ko, rule.other(ManualLang.En))
}

internal fun manualGuards(rule: ManualRule) {
    guardManualResult(rule)
    guardManualBody(rule)
    guardOtherLang(rule)
}

private const val MANUAL_TARGET = "dev.zigmini.core.ManualKt"
private val MANUAL_TARGETS = setOf("manualResultOf", "manualBody", "otherManualLang")

internal fun isManualTarget(name: String) = MANUAL_TARGETS.any { name == it || name.startsWith("$it$") }

private val MANUAL_EQUIVALENT: Map<Regex, String> by lazy {
    mapOf(
        Regex(Regex.escape("manualBody@ICONST_2#") + "[01]:2to[13]") to
            "default mask of contains(ignoreCase): the stub reads only the ignoreCase bit, and the passed false equals the default false",
        Regex(Regex.escape("manualBody@ICONST_0#") + "[01]:0to1") to
            "ignoreCase placeholder of contains\$default: the mask marks it defaulted, so the stub replaces any passed value with false",
        Regex(Regex.escape("manualResultOf\$default@ICONST_4#0:4to5")) to
            "default mask of lang: bit 1 stands for status, which has no default, so no caller can set it",
    ) +
    nullReturns(MANUAL_TARGET, ::isManualTarget) + defaultMasks(MANUAL_TARGET, ::isManualTarget) +
        zeroTestedSites(MANUAL_TARGET, ::isManualTarget) + illTypedBooleanArguments(MANUAL_TARGET, ::isManualTarget)
}

internal object ManualMutator : CodeMutator(MANUAL_TARGET, ::isManualTarget, MANUAL_EQUIVALENT)

private fun callStatic(method: java.lang.reflect.Method, vararg args: Any?): Any? = try {
    method.invoke(null, *args)
} catch (e: java.lang.reflect.InvocationTargetException) {
    throw e.targetException
}

/** [bytes] as `ManualKt` in its own loader, called through reflection. */
internal fun manualRuleOf(bytes: ByteArray): ManualRule {
    val methods = ManualMutator.load(bytes).declaredMethods.associateBy { it.name }
    fun m(name: String) = methods.getValue(name).also { it.isAccessible = true }
    return ManualRule(
        { status, text -> callStatic(m("manualResultOf"), status, text, UiLanguage.KO) as ManualResult },
        { callStatic(m("manualBody"), it) as String },
        { callStatic(m("otherManualLang"), it) as ManualLang },
        { status, text -> callStatic(m("manualResultOf\$default"), status, text, null, 4, null) as ManualResult },
    )
}

class ManualGuardTest {
    @Test fun only2xxTextIsTheManualA404IsMissingAndTheRestFail() = guardManualResult(shippedManual)

    @Test fun onlyAFirstLineWithALanguageLinkIsDropped() = guardManualBody(shippedManual)

    @Test fun theSwitchOffersTheOtherLanguage() = guardOtherLang(shippedManual)

    /** Mutation guard: the mutator finds candidates in every rule, so the run cannot pass by mutating nothing. */
    @Test fun everyRuleHasCandidateMutants() {
        val candidates = ManualMutator.all().filter { ManualMutator.excludedReason(it) == null }
        for (name in MANUAL_TARGETS) assertTrue(name, candidates.any { it.method.startsWith("$name(") })
    }

    @Test fun theUnmutatedClassLoadedApartPassesEveryGuard() = manualGuards(manualRuleOf(ManualMutator.original))
}
