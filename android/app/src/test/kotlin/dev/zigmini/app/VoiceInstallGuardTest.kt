package dev.zigmini.app

import dev.zigmini.core.VoiceInstallProgress
import dev.zigmini.core.VoiceInstallStatus
import dev.zigmini.core.VoiceStatusView
import dev.zigmini.core.gibibytes
import dev.zigmini.core.installPercent
import dev.zigmini.core.voiceInstallProgressOf
import dev.zigmini.core.voiceInstallStatusOf
import dev.zigmini.core.voiceStatusViewOf
import dev.zigmini.core.withVoiceProgress
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** The voice status rules of `dev.zigmini.core.VoiceInstallKt` (plan Todo 45): the shipped functions or one code mutant. */
internal class VoiceInstallRule(
    val progress: (JsonElement?) -> VoiceInstallProgress?,
    val status: (JsonObject) -> VoiceInstallStatus?,
    val withProgress: (VoiceInstallStatus, VoiceInstallProgress) -> VoiceInstallStatus,
    val percent: (Int, Int) -> Int,
    val gib: (Long) -> Long,
    /** The status, the voice setting, and whether the gateway runs on Windows. */
    val view: (VoiceInstallStatus?, Boolean, Boolean) -> VoiceStatusView?,
)

internal val shippedVoiceInstall = VoiceInstallRule(
    ::voiceInstallProgressOf, ::voiceInstallStatusOf, ::withVoiceProgress, ::installPercent, ::gibibytes, ::voiceStatusViewOf,
)

private const val GIB = 1024L * 1024 * 1024
private fun obj(text: String): JsonObject = Json.parseToJsonElement(text).jsonObject
private fun running(index: Int, total: Int = 5, message: String = "Python 의존성 설치") = VoiceInstallProgress("running", index, total, message, null)

/** Mutation guard 1: a progress frame needs a known state, numeric index and total, and a string message. */
internal fun guardProgressFrame(rule: VoiceInstallRule) {
    assertEquals(running(3), rule.progress(obj("""{"state":"running","step":"deps","index":3,"total":5,"message":"Python 의존성 설치"}""")))
    assertEquals(
        VoiceInstallProgress("failed", 4, 5, "음성 모델 내려받기", "models_failed"),
        rule.progress(obj("""{"state":"failed","index":4,"total":5,"message":"음성 모델 내려받기","error":"models_failed"}""")),
    )
    for (state in listOf("idle", "done")) assertEquals(state, rule.progress(obj("""{"state":"$state","index":0,"total":5,"message":""}"""))?.state)
    val refused = listOf(
        """{"state":"paused","index":1,"total":5,"message":"m"}""",
        """{"state":1,"index":1,"total":5,"message":"m"}""",
        """{"index":1,"total":5,"message":"m"}""",
        """{"state":"running","index":"1","total":5,"message":"m"}""",
        """{"state":"running","total":5,"message":"m"}""",
        """{"state":"running","index":1,"total":"5","message":"m"}""",
        """{"state":"running","index":1,"message":"m"}""",
        """{"state":"running","index":1,"total":5,"message":1}""",
        """{"state":"running","index":1,"total":5}""",
        "[]",
    )
    for (text in refused) assertNull(text, rule.progress(Json.parseToJsonElement(text)))
    assertNull(rule.progress(null))
    assertNull("a non-string error is left out", rule.progress(obj("""{"state":"failed","index":1,"total":5,"message":"m","error":7}"""))?.error)
}

/** Mutation guard 2: the status answer; installable false needs nothing else, installable true needs installed and a size. */
internal fun guardStatusAnswer(rule: VoiceInstallRule) {
    assertEquals(VoiceInstallStatus(false, false, 0, null), rule.status(obj("""{"installable":false}""")))
    assertEquals(
        VoiceInstallStatus(true, true, 8 * GIB, null),
        rule.status(obj("""{"installable":true,"installed":true,"estimateBytes":${8 * GIB},"progress":{"state":"bad"}}""")),
    )
    assertEquals(
        VoiceInstallStatus(true, false, 0, running(2)),
        rule.status(obj("""{"installable":true,"installed":false,"estimateBytes":0,"progress":{"state":"running","index":2,"total":5,"message":"Python 의존성 설치"}}""")),
    )
    val refused = listOf(
        """{}""",
        """{"installable":"true","installed":true,"estimateBytes":1}""",
        """{"installable":true,"estimateBytes":1}""",
        """{"installable":true,"installed":"false","estimateBytes":1}""",
        """{"installable":true,"installed":false}""",
        """{"installable":true,"installed":false,"estimateBytes":"1"}""",
        """{"installable":true,"installed":false,"estimateBytes":-1}""",
    )
    for (text in refused) assertNull(text, rule.status(obj(text)))
}

/** Mutation guard 3: a progress frame updates an installable status; done means installed; host-managed stays as it is. */
internal fun guardWithProgress(rule: VoiceInstallRule) {
    val idle = VoiceInstallStatus(true, false, 8 * GIB, null)
    assertEquals(idle.copy(progress = running(2)), rule.withProgress(idle, running(2)))
    val done = VoiceInstallProgress("done", 5, 5, "음성 설치 완료", null)
    assertEquals(idle.copy(installed = true, progress = done), rule.withProgress(idle, done))
    val failed = VoiceInstallProgress("failed", 4, 5, "m", "e")
    assertEquals(idle.copy(progress = failed), rule.withProgress(idle, failed))
    val installed = idle.copy(installed = true)
    assertEquals("installed stays installed", installed.copy(progress = failed), rule.withProgress(installed, failed))
    val host = VoiceInstallStatus(false, false, 0, null)
    assertEquals(host, rule.withProgress(host, done))
}

/** Mutation guard 4: the percent counts the finished steps, stays within 0 to 99, and the size rounds to whole GiB. */
internal fun guardPercentAndSize(rule: VoiceInstallRule) {
    val cases = listOf(
        Triple(1, 5, 0), Triple(2, 5, 20), Triple(3, 5, 40), Triple(5, 5, 80), Triple(2, 4, 25), Triple(2, 101, 0),
        Triple(3, 101, 1), Triple(4, 7, 42), Triple(6, 5, 99), Triple(9, 5, 99), Triple(0, 5, 0), Triple(-3, 5, 0),
        Triple(1, 0, 0), Triple(3, 0, 0), Triple(2, -5, 0), Triple(1, 1, 0), Triple(2, 1, 99),
    )
    for ((index, total, want) in cases) assertEquals("$index of $total", want, rule.percent(index, total))
    assertEquals(8L, rule.gib(8 * GIB))
    assertEquals(0L, rule.gib(0))
    assertEquals(2L, rule.gib(GIB + GIB / 2))
    assertEquals(1L, rule.gib(GIB + GIB / 2 - 1))
}

/** Mutation guard 5: the row is not installed (size, last failure), installing (percent, stage), installed on/off or host on/off. */
internal fun guardView(rule: VoiceInstallRule) {
    fun view(status: VoiceInstallStatus?, voiceOn: Boolean) = rule.view(status, voiceOn, false)
    assertNull(view(null, true))
    val host = VoiceInstallStatus(false, false, 0, null)
    assertEquals(VoiceStatusView.HostManaged(true), view(host, true))
    assertEquals(VoiceStatusView.HostManaged(false), view(host, false))
    val idle = VoiceInstallStatus(true, false, 8 * GIB, null)
    assertEquals(VoiceStatusView.NotInstalled(8, null), view(idle, false))
    assertEquals(VoiceStatusView.NotInstalled(8, null), view(idle.copy(progress = VoiceInstallProgress("idle", 0, 5, "", null)), true))
    assertEquals(VoiceStatusView.Installing(40, "Python 의존성 설치"), view(idle.copy(progress = running(3)), false))
    assertEquals(VoiceStatusView.NotInstalled(8, "models_failed"), view(idle.copy(progress = VoiceInstallProgress("failed", 4, 5, "모델", "models_failed")), false))
    assertEquals(VoiceStatusView.NotInstalled(8, "모델"), view(idle.copy(progress = VoiceInstallProgress("failed", 4, 5, "모델", null)), false))
    val installed = idle.copy(installed = true)
    assertEquals(VoiceStatusView.Installed(true), view(installed, true))
    assertEquals(VoiceStatusView.Installed(false), view(installed, false))
    assertEquals("installed wins over a stale running frame", VoiceStatusView.Installed(true), view(installed.copy(progress = running(5)), true))
}

/** Mutation guard 6 (bug 1072): a Windows gateway that cannot install voice has no row, whatever its voice setting says; one that can has the row of a Mac. */
internal fun guardWindowsView(rule: VoiceInstallRule) {
    for (voiceOn in listOf(true, false)) {
        assertNull("nothing read yet, voice $voiceOn", rule.view(null, voiceOn, true))
        assertNull("no voice there, voice $voiceOn", rule.view(VoiceInstallStatus(false, false, 0, null), voiceOn, true))
    }
    val idle = VoiceInstallStatus(true, false, 8 * GIB, null)
    assertEquals(VoiceStatusView.NotInstalled(8, null), rule.view(idle, false, true))
    assertEquals(VoiceStatusView.Installing(40, "Python 의존성 설치"), rule.view(idle.copy(progress = running(3)), false, true))
    assertEquals(VoiceStatusView.Installed(true), rule.view(idle.copy(installed = true), true, true))
}

internal fun voiceInstallGuards(rule: VoiceInstallRule) {
    guardProgressFrame(rule)
    guardStatusAnswer(rule)
    guardWithProgress(rule)
    guardPercentAndSize(rule)
    guardView(rule)
    guardWindowsView(rule)
}

private const val VOICE_INSTALL_TARGET = "dev.zigmini.core.VoiceInstallKt"
private val VOICE_INSTALL_TARGETS = setOf(
    "voiceInstallProgressOf", "voiceInstallStatusOf", "withVoiceProgress", "installPercent", "gibibytes", "voiceStatusViewOf", "number", "text",
)

private fun isVoiceInstallTarget(name: String) = VOICE_INSTALL_TARGETS.any { name == it || name.startsWith("$it$") }

/** Equivalent mutants, derived with the enrollment rules (Todo 44): literal `return null` sites and mask flips outside every default. */
private val VOICE_INSTALL_EQUIVALENT: Map<Regex, String> by lazy {
    nullReturns(VOICE_INSTALL_TARGET, ::isVoiceInstallTarget) + defaultMasks(VOICE_INSTALL_TARGET, ::isVoiceInstallTarget)
}

internal object VoiceInstallMutator : CodeMutator(VOICE_INSTALL_TARGET, ::isVoiceInstallTarget, VOICE_INSTALL_EQUIVALENT)

class VoiceInstallEquivalenceTest {
    /** Mutation guard: only literal null returns are excluded; a return that other paths reach with a value stays a candidate. */
    @Test fun onlyReturnsOfNullAreExcluded() {
        val returns = VoiceInstallMutator.all().filter { it.id.contains("@ARETURN#") }
        val excluded = returns.filter { VoiceInstallMutator.excludedReason(it) != null }
        assertTrue(excluded.toString(), excluded.isNotEmpty())
        for (shared in listOf("number@ARETURN#0:returnNull", "text@ARETURN#0:returnNull")) {
            assertTrue("$shared is a candidate", returns.any { it.id == shared && VoiceInstallMutator.excludedReason(it) == null })
        }
        for (method in listOf("voiceInstallProgressOf(", "voiceInstallStatusOf(", "voiceStatusViewOf(")) {
            assertTrue("$method keeps a non-null return", returns.any { VoiceInstallMutator.excludedReason(it) == null && it.method.startsWith(method) })
        }
    }
}

private fun callStatic(method: java.lang.reflect.Method, vararg args: Any?): Any? = try {
    method.invoke(null, *args)
} catch (e: java.lang.reflect.InvocationTargetException) {
    throw e.targetException
}

/** [bytes] as `VoiceInstallKt` in its own loader, called through reflection. */
internal fun voiceInstallRuleOf(bytes: ByteArray): VoiceInstallRule {
    val methods = VoiceInstallMutator.load(bytes).declaredMethods.filter { !it.isSynthetic }.associateBy { it.name }
    fun m(name: String) = methods.getValue(name).also { it.isAccessible = true }
    return VoiceInstallRule(
        { callStatic(m("voiceInstallProgressOf"), it) as VoiceInstallProgress? },
        { callStatic(m("voiceInstallStatusOf"), it) as VoiceInstallStatus? },
        { status, progress -> callStatic(m("withVoiceProgress"), status, progress) as VoiceInstallStatus },
        { index, total -> callStatic(m("installPercent"), index, total) as Int },
        { callStatic(m("gibibytes"), it) as Long },
        { status, on, windows -> callStatic(m("voiceStatusViewOf"), status, on, windows) as VoiceStatusView? },
    )
}

class VoiceInstallGuardTest {
    @Test fun aProgressFrameNeedsAKnownStateNumbersAndAMessage() = guardProgressFrame(shippedVoiceInstall)

    @Test fun theStatusAnswerIsHostManagedOrInstalledWithASize() = guardStatusAnswer(shippedVoiceInstall)

    @Test fun aFinishedInstallCountsAsInstalledAndHostManagedTakesNoProgress() = guardWithProgress(shippedVoiceInstall)

    @Test fun thePercentCountsFinishedStepsAndTheSizeRoundsToWholeGib() = guardPercentAndSize(shippedVoiceInstall)

    @Test fun theRowShowsNotInstalledInstallingInstalledOrHostManaged() = guardView(shippedVoiceInstall)

    @Test fun aWindowsGatewayHasARowOnlyOnceItCanInstallVoice() = guardWindowsView(shippedVoiceInstall)

    @Test fun theUnmutatedClassLoadedApartPassesEveryGuard() = voiceInstallGuards(voiceInstallRuleOf(VoiceInstallMutator.original))
}
