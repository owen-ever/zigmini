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
 * Improvement 173 mutation run, like [VoiceAvailabilityMutationTest]: each run picks [MUTANTS] bytecode mutants of the
 * status-screen gateway functions at random (ZGW_MUTATION_SEED replays, ZGW_MUTANTS=all runs every mutant) and runs the
 * four guards of [StatusGatewaysGuardTest] on each. A surviving mutant fails the run; log: build/mutation/status-gateways.txt.
 */
class StatusGatewaysMutationTest {
    @Test
    fun seededCodeMutantsOfTheStatusGatewayRulesAreKilledByTheGuardTests() {
        val seed = testSeed("statusGatewaysMutants", env = "ZGW_MUTATION_SEED")
        val random = Random(seed)
        val all = StatusGatewaysMutator.all() + StatusGatewaysMutator.textMutants()
        val (excluded, candidates) = all.partition { StatusGatewaysMutator.excludedReason(it) != null }
        val chosen = if (System.getenv("ZGW_MUTANTS") == "all") candidates else candidates.shuffled(random).take(MUTANTS)
        fun guards(rule: StatusGatewayRule) {
            guardStatusGatewaysShown(rule)
            guardStatusSwitchTarget(rule)
            guardStatusGatewayLine(rule)
            guardStatusGatewayWord(rule)
        }
        guards(statusGatewayRuleOf(StatusGatewaysMutator.original))
        val log = StringBuilder("seed=$seed mutants=${all.size} excluded=${excluded.size} chosen=${chosen.size}\n")
        for (mutant in excluded) log.append("excluded ${mutant.id}: ${StatusGatewaysMutator.excludedReason(mutant)}\n")
        val survivors = mutableListOf<String>()
        val pool = Executors.newCachedThreadPool { Thread(it).apply { isDaemon = true } }
        try {
            for (mutant in chosen) {
                val rule = statusGatewayRuleOf(StatusGatewaysMutator.bytesOf(mutant))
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
        File("build/mutation").apply { mkdirs() }.resolve("status-gateways.txt").writeText(log.toString())
        assertTrue("seed=$seed: surviving mutants $survivors (replay: ZGW_MUTATION_SEED=$seed)", survivors.isEmpty())
    }

    private companion object {
        const val MUTANTS = 10
    }
}
