package dev.zigmini.app

import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
import java.util.concurrent.ExecutionException
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import java.util.concurrent.TimeoutException
import kotlin.random.Random

/**
 * Improvement 71 mutation run, like [PairingStatusMutationTest]: each run picks [MUTANTS] bytecode mutants of
 * `voiceEnabledOf` and the app's voice-availability functions at random (ZGW_MUTATION_SEED replays, ZGW_MUTANTS=all runs
 * every mutant) and runs the four guards of [VoiceAvailabilityGuardTest] on each. A surviving mutant fails the run; log:
 * build/mutation/voice-availability.txt.
 */
class VoiceAvailabilityMutationTest {
    @Test
    fun seededCodeMutantsOfTheVoiceRulesAreKilledByTheGuardTests() {
        val seed = testSeed("voiceAvailabilityMutants", env = "ZGW_MUTATION_SEED")
        val random = Random(seed)
        val all = VoiceParseMutator.all().map { VoiceParseMutator to it } + VoiceAppMutator.all().map { VoiceAppMutator to it }
        val (excluded, candidates) = all.partition { (m, mutant) -> m.excludedReason(mutant) != null }
        val chosen = if (System.getenv("ZGW_MUTANTS") == "all") candidates else candidates.shuffled(random).take(MUTANTS)
        fun guards(rule: VoiceRule) {
            guardVoiceSettingRead(rule)
            guardVoiceUpdate(rule)
            guardSpeechAndStaleReads(rule)
            guardLastVoiceAnswer(rule)
        }
        guards(voiceRuleOf(VoiceParseMutator.original, VoiceAppMutator.original))
        val log = StringBuilder("seed=$seed mutants=${all.size} excluded=${excluded.size} chosen=${chosen.size}\n")
        for ((m, mutant) in excluded) log.append("excluded ${mutant.id}: ${m.excludedReason(mutant)}\n")
        val survivors = mutableListOf<String>()
        val pool = Executors.newCachedThreadPool { Thread(it).apply { isDaemon = true } }
        try {
            for ((m, mutant) in chosen) {
                val bytes = m.bytesOf(mutant)
                val rule = if (m === VoiceParseMutator) voiceRuleOf(bytes, null) else voiceRuleOf(null, bytes)
                val run = pool.submit { guards(rule) }
                val result = try {
                    run.get(2, TimeUnit.SECONDS)
                    survivors.add(mutant.id)
                    "SURVIVED"
                } catch (e: ExecutionException) {
                    "killed: ${e.cause?.javaClass?.simpleName}: ${e.cause?.message?.lineSequence()?.first()}"
                } catch (e: TimeoutException) {
                    run.cancel(true)
                    "killed: timeout"
                }
                log.append("${mutant.id} $result\n")
            }
        } finally {
            pool.shutdownNow()
        }
        print(log)
        File("build/mutation").apply { mkdirs() }.resolve("voice-availability.txt").writeText(log.toString())
        assertTrue("seed=$seed: surviving mutants $survivors (replay: ZGW_MUTATION_SEED=$seed)", survivors.isEmpty())
    }

    private companion object {
        const val MUTANTS = 12
    }
}
