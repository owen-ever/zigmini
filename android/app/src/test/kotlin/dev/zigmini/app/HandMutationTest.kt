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
 * Mutation run for the rules of the hand (improvement 900), local only like [ChatRowsMutationTest]: each run picks [MUTANTS] code
 * mutants of `handOf`, `handX`, `handCorner`, `clipMenuX` and `mineRoom` in `ui/Hand.kt` at random (ZGW_MUTATION_SEED replays a run;
 * ZGW_MUTANTS=all runs every mutant) and runs the guards of [HandGuardTest] against each one. A surviving mutant fails the run;
 * the log goes to build/mutation/hand.txt.
 */
class HandMutationTest {
    @Test
    fun seededCodeMutantsOfTheHandRulesAreKilledByTheGuardTests() {
        val seed = testSeed("handMutants", env = "ZGW_MUTATION_SEED")
        val all = HandMutator.all()
        val (excluded, candidates) = all.partition { HandMutator.excludedReason(it) != null }
        val chosen = if (System.getenv("ZGW_MUTANTS") == "all") candidates else candidates.shuffled(Random(seed)).take(MUTANTS)
        handGuards(HandMutator.rules(HandMutator.original))
        val log = StringBuilder("seed=$seed mutants=${all.size} excluded=${excluded.size} chosen=${chosen.size}\n")
        for (mutant in excluded) log.append("excluded ${mutant.id}: ${HandMutator.excludedReason(mutant)}\n")
        val survivors = mutableListOf<String>()
        val pool = Executors.newCachedThreadPool { Thread(it).apply { isDaemon = true } }
        try {
            for (mutant in chosen) {
                val run = pool.submit { handGuards(HandMutator.rules(HandMutator.bytesOf(mutant))) }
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
        File("build/mutation").apply { mkdirs() }.resolve("hand.txt").writeText(log.toString())
        assertTrue("no empty mutation run", chosen.isNotEmpty())
        assertTrue("seed=$seed: surviving mutants $survivors (replay: ZGW_MUTATION_SEED=$seed)", survivors.isEmpty())
    }

    private companion object {
        const val MUTANTS = 20
    }
}
