package dev.zigmini.app

import dev.zigmini.core.Amount
import dev.zigmini.core.GatewayJson
import dev.zigmini.core.ResourceMeter
import dev.zigmini.core.ResourceRead
import dev.zigmini.core.Resources
import dev.zigmini.core.UiLanguage
import dev.zigmini.core.resourceMeters
import dev.zigmini.core.resourceNote
import dev.zigmini.core.resourcesOf
import dev.zigmini.core.resourcesSaid
import kotlinx.serialization.json.JsonElement
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test
import java.lang.reflect.InvocationTargetException

/** What the app makes of a computer's values (improvement 953): the shipped functions of `ResourcesKt`, or a code mutant of one of them. */
internal class ResourceRules(
    val parse: (JsonElement?) -> Resources?,
    val meters: (Resources?, UiLanguage) -> List<ResourceMeter>,
    val note: (ResourceRead?, UiLanguage) -> String?,
    val said: (ResourceRead?, UiLanguage) -> String,
)

internal val shippedResources = ResourceRules(::resourcesOf, ::resourceMeters, ::resourceNote, ::resourcesSaid)

internal const val GIBIBYTE = 1L shl 30
internal val BUSY = Resources(0.324, Amount((15.6 * GIBIBYTE).toLong(), 24 * GIBIBYTE), Amount(620_400_000_000, 994_662_584_320), (1.2 * GIBIBYTE).toLong())

/** Mutation guard 1: a value the gateway could not read, or in a form the app does not know, is left out and takes no other with it. */
internal fun guardResourcesParse(rules: ResourceRules) {
    fun parse(text: String) = rules.parse(GatewayJson.parseToJsonElement(text))
    assertNull(rules.parse(null))
    assertNull(parse("[]"))
    assertEquals(Resources(null, null, null, null), parse("""{"at":null,"cpu":null,"memory":null,"disk":null,"diskWrites":null,"engine":null}"""))
    assertEquals(
        Resources(0.25, Amount(3, 4), Amount(0, 1), 0),
        parse("""{"cpu":{"share":0.25},"memory":{"usedBytes":3,"totalBytes":4},"disk":{"usedBytes":0,"totalBytes":1},"engine":{"usedBytes":0}}"""),
    )
    assertEquals(
        Resources(null, null, Amount(4, 4), null),
        parse("""{"cpu":{"share":"0.5"},"memory":{"usedBytes":5,"totalBytes":0},"disk":{"usedBytes":9,"totalBytes":4},"engine":{"usedBytes":-1}}"""),
    )
    assertEquals(
        Resources(1.0, null, null, null),
        parse("""{"cpu":{"share":1.5},"memory":{"usedBytes":"5","totalBytes":9},"disk":{"usedBytes":5},"engine":7}"""),
    )
    assertEquals(0.0, parse("""{"cpu":{"share":-0.5}}""")?.cpu)
    assertEquals("more than any number is no share, and the greatest number still is one", listOf(null, 1.0), listOf("1e999", "1.7976931348623157e308").map { parse("""{"cpu":{"share":$it}}""")?.cpu })
}

/** Mutation guard 2: each value stands with its whole in few digits, and its bar is its share of that whole. */
internal fun guardResourceMeters(rules: ResourceRules) {
    fun values(resources: Resources) = rules.meters(resources, UiLanguage.KO).map { it.value }
    val meters = rules.meters(BUSY, UiLanguage.KO)
    assertEquals(listOf("CPU" to "32%", "RAM" to "15.6/24GB", "디스크" to "620/995GB", "엔진" to "1.2/24GB"), meters.map { it.name to it.value })
    for ((share, meter) in listOf(0.324f, 0.65f, 0.62373f, 0.05f).zip(meters)) assertEquals(meter.name, share, meter.share!!, 0.0001f)
    assertEquals(listOf("CPU", "RAM", "Disk", "Engine"), rules.meters(BUSY, UiLanguage.EN).map { it.name })
    assertEquals(listOf("32%", "15.6/24GB", "620/995GB", "-"), values(BUSY.copy(engine = null)))
    assertEquals("without the memory the engine has nothing to stand against", listOf("-", "-", "620/995GB", "-"), values(BUSY.copy(cpu = null, memory = null)))
    assertEquals(listOf(null, null, null, null), rules.meters(Resources(null, null, null, 5), UiLanguage.KO).map { it.share })
    assertEquals("before the first answer the names stand alone", listOf("CPU", "RAM", "디스크", "엔진").map { ResourceMeter(it, "", null) }, rules.meters(null, UiLanguage.KO))

    fun ram(used: Double, total: Double) = values(BUSY.copy(memory = Amount((used * GIBIBYTE).toLong(), (total * GIBIBYTE).toLong())))[1]
    assertEquals(
        listOf("9.8/16GB", "3/8GB", "3.4/7.9GB", "9.9/9.9GB", "61.2/64GB", "122/128GB", "0.5/1TB"),
        listOf(ram(9.8, 15.8), ram(3.0, 8.0), ram(3.4, 7.9), ram(9.9, 9.94), ram(61.2, 64.0), ram(122.4, 128.0), ram(500.0, 1_024.0)),
    )
    fun disk(used: Long, total: Long) = values(BUSY.copy(disk = Amount(used, total)))[2]
    assertEquals(
        listOf("1.8/2TB", "0.5/1TB", "500/999GB", "99.9/256GB", "100/256GB", "0/500GB"),
        listOf(
            disk(1_830_000_000_000, 2_000_398_934_016), disk(500_000_000_000, 1_000_000_000_000), disk(500_000_000_000, 999_000_000_000),
            disk(99_940_000_000, 256_060_514_304), disk(99_960_000_000, 256_060_514_304), disk(0, 500_107_862_016),
        ),
    )
    assertEquals(listOf("0%", "100%"), listOf(0.004, 0.996).map { values(BUSY.copy(cpu = it))[0] })
    assertEquals("an engine never fills more than its computer has", 1f, rules.meters(BUSY.copy(engine = 30 * GIBIBYTE), UiLanguage.KO)[3].share)
}

/** Mutation guard 3: a gateway without values says why, and a screen reader hears what each bar means. */
internal fun guardResourceWords(rules: ResourceRules) {
    val known = ResourceRead.Known(BUSY)
    assertNull(rules.note(known, UiLanguage.KO))
    assertNull(rules.note(null, UiLanguage.KO))
    for ((read, words) in listOf(ResourceRead.Old to ("Update it to see these" to "업데이트하면 보입니다"), ResourceRead.Lost to ("Can't connect" to "연결할 수 없음"))) {
        assertEquals(words, rules.note(read, UiLanguage.EN) to rules.note(read, UiLanguage.KO))
        assertEquals(words, rules.said(read, UiLanguage.EN) to rules.said(read, UiLanguage.KO))
    }
    assertEquals("컴퓨터가 쓰는 자원을 읽는 중", rules.said(null, UiLanguage.KO))
    assertEquals("CPU 32% 사용, RAM 24GB 가운데 15.6GB 사용, 디스크 995GB 가운데 620GB 사용, 엔진이 RAM 24GB 가운데 1.2GB 사용", rules.said(known, UiLanguage.KO))
    assertEquals(
        "32% of the CPU used, 15.6GB of 24GB RAM used, 620GB of 995GB disk space used, The engine uses 1.2GB of 24GB RAM", rules.said(known, UiLanguage.EN),
    )
    assertEquals("CPU 값 없음, RAM 24GB 가운데 15.6GB 사용, 디스크 값 없음, 엔진 값 없음", rules.said(ResourceRead.Known(BUSY.copy(cpu = null, disk = null, engine = null)), UiLanguage.KO))
}

internal fun resourceGuards(rules: ResourceRules) {
    guardResourcesParse(rules)
    guardResourceMeters(rules)
    guardResourceWords(rules)
}

private const val RESOURCES_TARGET = "dev.zigmini.core.ResourcesKt"
private val RESOURCES_TARGETS = setOf(
    "part", "bytes", "amountOf", "resourcesOf", "short", "shortTotal", "inUnits", "resourceLines", "resourceMeters", "resourceNote", "resourcesSaid",
)

/** Mutants that no input tells from the code. */
private val RESOURCES_EQUIVALENT = mapOf(
    Regex("short@IFGE#0:boundary") to "exactly 1,000 tenths leave no tenth over, so the test after it takes the same branch",
    Regex("shortTotal@IFLT#0:boundary") to "9.95 is said as 10 both ways: ten times it is 99.5, which rounds to 100 tenths",
    Regex("resourcesSaid@BIPUSH#0:62to63") to "the default joinToString separator is the same comma-space that is passed",
)

private fun isResourcesTarget(name: String) = name.substringBefore('$') in RESOURCES_TARGETS

internal object ResourcesMutator : CodeMutator(
    RESOURCES_TARGET, ::isResourcesTarget,
    RESOURCES_EQUIVALENT + nullReturns(RESOURCES_TARGET, ::isResourcesTarget) + joinToStringLimits(RESOURCES_TARGET, ::isResourcesTarget) + unseenByAnyInput(RESOURCES_TARGET, ::isResourcesTarget),
) {
    @Suppress("UNCHECKED_CAST")
    fun rulesOf(bytes: ByteArray): ResourceRules {
        val methods = load(bytes).declaredMethods.associateBy { it.name }
        fun call(name: String, vararg args: Any?): Any? =
            try { methods.getValue(name).invoke(null, *args) } catch (e: InvocationTargetException) { throw e.targetException }
        return ResourceRules(
            { call("resourcesOf", it) as Resources? },
            { resources, lang -> call("resourceMeters", resources, lang) as List<ResourceMeter> },
            { read, lang -> call("resourceNote", read, lang) as String? },
            { read, lang -> call("resourcesSaid", read, lang) as String },
        )
    }
}

class ResourcesGuardTest {
    @Test fun aValueThatWasNotReadTakesNoOtherWithIt() = guardResourcesParse(shippedResources)

    @Test fun eachValueStandsWithItsWholeInFewDigits() = guardResourceMeters(shippedResources)

    @Test fun aScreenReaderHearsWhatTheBarsMeanAndWhyThereAreNone() = guardResourceWords(shippedResources)
}
