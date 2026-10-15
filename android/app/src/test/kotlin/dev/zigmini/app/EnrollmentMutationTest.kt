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
 * Enrollment mutation run (improvements 88, 89), local only like [PairingStatusMutationTest]: each run picks [MUTANTS]
 * bytecode mutants of the `EnrollmentKt` rules at random (ZGW_MUTATION_SEED replays; ZGW_MUTANTS=all runs every mutant,
 * a number N takes N, and N@K takes N after skipping K of the seeded order, so runs of one seed can cover every mutant in
 * bounded slices) and runs every guard of [EnrollmentGuardTest] on each. A surviving mutant fails the run; log:
 * build/mutation/enrollment.txt.
 */
class EnrollmentMutationTest {
    @Test
    fun seededCodeMutantsOfTheEnrollmentRulesAreKilledByTheGuardTests() {
        val seed = testSeed("enrollmentMutants", env = "ZGW_MUTATION_SEED")
        val random = Random(seed)
        val all = EnrollmentMutator.all()
        val (excluded, candidates) = all.partition { EnrollmentMutator.excludedReason(it) != null }
        val wanted = System.getenv("ZGW_MUTANTS")
        val (take, skip) = wanted?.split('@')?.let { it[0].toIntOrNull() to (it.getOrNull(1)?.toIntOrNull() ?: 0) } ?: (null to 0)
        val chosen = if (wanted == "all") candidates else candidates.shuffled(random).drop(skip).take(take ?: MUTANTS)
        enrollmentGuards(enrollRuleOf(EnrollmentMutator.original))
        val log = StringBuilder("seed=$seed mutants=${all.size} excluded=${excluded.size} candidates=${candidates.size} skip=$skip chosen=${chosen.size}\n")
        for (mutant in excluded) log.append("excluded ${mutant.id}: ${EnrollmentMutator.excludedReason(mutant)}\n")
        val survivors = mutableListOf<String>()
        val pool = Executors.newCachedThreadPool { Thread(it).apply { isDaemon = true } }
        try {
            for (mutant in chosen) {
                val rule = enrollRuleOf(EnrollmentMutator.bytesOf(mutant))
                val run = pool.submit { enrollmentGuards(rule) }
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
        File("build/mutation").apply { mkdirs() }.resolve("enrollment.txt").writeText(log.toString())
        assertTrue("seed=$seed: surviving mutants $survivors (replay: ZGW_MUTATION_SEED=$seed)", survivors.isEmpty())
    }

    private companion object {
        const val MUTANTS = 20
    }
}
