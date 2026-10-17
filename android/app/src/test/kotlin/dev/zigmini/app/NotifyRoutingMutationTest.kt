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
 * Notification routing mutation run (improvement 88), local only like [EnrollmentMutationTest]: each run picks [MUTANTS]
 * bytecode mutants of the `NotifyRoutingKt` rules at random (ZGW_MUTATION_SEED replays; ZGW_MUTANTS=all runs every mutant,
 * a number N takes N, and N@K takes N after skipping K of the seeded order) and runs every guard of
 * [NotifyRoutingGuardTest] on each. A surviving mutant fails the run; log: build/mutation/notify-routing.txt.
 */
class NotifyRoutingMutationTest {
    @Test
    fun seededCodeMutantsOfTheNotificationRoutingRulesAreKilledByTheGuardTests() {
        val seed = testSeed("notifyRoutingMutants", env = "ZGW_MUTATION_SEED")
        val random = Random(seed)
        val all = NotifyRoutingMutator.all()
        val (excluded, candidates) = all.partition { NotifyRoutingMutator.excludedReason(it) != null }
        val wanted = System.getenv("ZGW_MUTANTS")
        val (take, skip) = wanted?.split('@')?.let { it[0].toIntOrNull() to (it.getOrNull(1)?.toIntOrNull() ?: 0) } ?: (null to 0)
        val chosen = if (wanted == "all") candidates else candidates.shuffled(random).drop(skip).take(take ?: MUTANTS)
        notifyRoutingGuards(notifyRuleOf(NotifyRoutingMutator.original))
        val log = StringBuilder("seed=$seed mutants=${all.size} excluded=${excluded.size} candidates=${candidates.size} skip=$skip chosen=${chosen.size}\n")
        for (mutant in excluded) log.append("excluded ${mutant.id}: ${NotifyRoutingMutator.excludedReason(mutant)}\n")
        val survivors = mutableListOf<String>()
        val pool = Executors.newCachedThreadPool { Thread(it).apply { isDaemon = true } }
        try {
            for (mutant in chosen) {
                val rule = notifyRuleOf(NotifyRoutingMutator.bytesOf(mutant))
                val run = pool.submit { notifyRoutingGuards(rule) }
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
        File("build/mutation").apply { mkdirs() }.resolve("notify-routing.txt").writeText(log.toString())
        assertTrue("seed=$seed: surviving mutants $survivors (replay: ZGW_MUTATION_SEED=$seed)", survivors.isEmpty())
    }

    private companion object {
        const val MUTANTS = 20
    }
}
