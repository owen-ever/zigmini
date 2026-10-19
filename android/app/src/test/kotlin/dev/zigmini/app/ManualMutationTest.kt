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
 * Manual mutation run, local only like [GatewayUpdateMutationTest]: each run picks [MUTANTS] bytecode mutants of the
 * `ManualKt` rules at random (ZGW_MUTATION_SEED replays; ZGW_MUTANTS=all runs every mutant, a number N takes N) and runs
 * every guard of [ManualGuardTest] on each. A surviving mutant fails the run; log: build/mutation/manual.txt.
 */
class ManualMutationTest {
    @Test
    fun seededCodeMutantsOfTheManualRulesAreKilledByTheGuardTests() {
        val seed = testSeed("manualMutants", env = "ZGW_MUTATION_SEED")
        val random = Random(seed)
        val all = ManualMutator.all()
        val (excluded, candidates) = all.partition { ManualMutator.excludedReason(it) != null }
        val wanted = System.getenv("ZGW_MUTANTS")
        val chosen = if (wanted == "all") candidates else candidates.shuffled(random).take(wanted?.toIntOrNull() ?: MUTANTS)
        manualGuards(manualRuleOf(ManualMutator.original))
        val log = StringBuilder("seed=$seed mutants=${all.size} excluded=${excluded.size} candidates=${candidates.size} chosen=${chosen.size}\n")
        for (mutant in excluded) log.append("excluded ${mutant.id}: ${ManualMutator.excludedReason(mutant)}\n")
        val survivors = mutableListOf<String>()
        val pool = Executors.newCachedThreadPool { Thread(it).apply { isDaemon = true } }
        try {
            for (mutant in chosen) {
                val rule = manualRuleOf(ManualMutator.bytesOf(mutant))
                val run = pool.submit { manualGuards(rule) }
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
        File("build/mutation").apply { mkdirs() }.resolve("manual.txt").writeText(log.toString())
        assertTrue("seed=$seed: surviving mutants $survivors (replay: ZGW_MUTATION_SEED=$seed)", survivors.isEmpty())
    }

    private companion object {
        const val MUTANTS = 20
    }
}
