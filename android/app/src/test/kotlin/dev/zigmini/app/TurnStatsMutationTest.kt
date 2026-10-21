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
 * Mutation run for the improvement 183 answer statistics rules, local only like [ChatOrderMutationTest]: each run picks
 * [MUTANTS] code mutants of `TurnStats.kt` at random (ZGW_MUTATION_SEED replays a run; ZGW_MUTANTS=all runs every mutant) and
 * runs the guards of [TurnStatsGuardTest] against each. A surviving mutant fails the run; the log goes to build/mutation/turn-stats.txt.
 */
class TurnStatsMutationTest {
    @Test
    fun seededCodeMutantsOfTheAnswerStatisticsRulesAreKilledByTheGuardTests() {
        val seed = testSeed("turnStatsMutants", env = "ZGW_MUTATION_SEED")
        val random = Random(seed)
        val all = TurnStatsMutator.all()
        val (excluded, candidates) = all.partition { TurnStatsMutator.excludedReason(it) != null }
        val shuffled = candidates.shuffled(random)
        val chosen = if (System.getenv("ZGW_MUTANTS") == "all") shuffled else shuffled.take(MUTANTS)
        guardTurnStats(TurnStatsMutator.rulesOf(TurnStatsMutator.original))
        val log = StringBuilder("seed=$seed mutants=${all.size} excluded=${excluded.size} chosen=${chosen.size}\n")
        for (mutant in excluded) log.append("excluded ${mutant.id}: ${TurnStatsMutator.excludedReason(mutant)}\n")
        val survivors = mutableListOf<String>()
        val pool = Executors.newCachedThreadPool { Thread(it).apply { isDaemon = true } }
        try {
            for (mutant in chosen) {
                val run = pool.submit { guardTurnStats(TurnStatsMutator.rulesOf(TurnStatsMutator.bytesOf(mutant))) }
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
        File("build/mutation").apply { mkdirs() }.resolve("turn-stats.txt").writeText(log.toString())
        assertTrue("seed=$seed: surviving mutants $survivors (replay: ZGW_MUTATION_SEED=$seed)", survivors.isEmpty())
    }

    private companion object {
        const val MUTANTS = 16
    }
}
