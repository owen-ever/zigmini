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
 * AI subscription usage mutation run, local only like [AppUpdateMutationTest]: each run picks [MUTANTS] bytecode mutants of the
 * `UsageKt` rules at random (ZGW_MUTATION_SEED replays; ZGW_MUTANTS=all runs every mutant, a number N takes N, and N@K takes N
 * after skipping K of the seeded order) and runs every guard of [UsageGuardTest] on each. A surviving mutant fails the run;
 * log: build/mutation/usage.txt.
 */
class UsageMutationTest {
    @Test
    fun seededCodeMutantsOfTheUsageRulesAreKilledByTheGuardTests() {
        val seed = testSeed("usageMutants", env = "ZGW_MUTATION_SEED")
        val random = Random(seed)
        val all = UsageMutator.all()
        val (excluded, candidates) = all.partition { UsageMutator.excludedReason(it) != null }
        val wanted = System.getenv("ZGW_MUTANTS")
        val (take, skip) = wanted?.split('@')?.let { it[0].toIntOrNull() to (it.getOrNull(1)?.toIntOrNull() ?: 0) } ?: (null to 0)
        val chosen = if (wanted == "all") candidates else candidates.shuffled(random).drop(skip).take(take ?: MUTANTS)
        usageGuards(UsageMutator.rulesOf(UsageMutator.original))
        val log = StringBuilder("seed=$seed mutants=${all.size} excluded=${excluded.size} candidates=${candidates.size} skip=$skip chosen=${chosen.size}\n")
        for (mutant in excluded) log.append("excluded ${mutant.id}: ${UsageMutator.excludedReason(mutant)}\n")
        val survivors = mutableListOf<String>()
        val pool = Executors.newCachedThreadPool { Thread(it).apply { isDaemon = true } }
        try {
            for (mutant in chosen) {
                val rules = UsageMutator.rulesOf(UsageMutator.bytesOf(mutant))
                val run = pool.submit { usageGuards(rules) }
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
        File("build/mutation").apply { mkdirs() }.resolve("usage.txt").writeText(log.toString())
        assertTrue("seed=$seed: surviving mutants $survivors (replay: ZGW_MUTATION_SEED=$seed)", survivors.isEmpty())
    }

    private companion object {
        const val MUTANTS = 20
    }
}
