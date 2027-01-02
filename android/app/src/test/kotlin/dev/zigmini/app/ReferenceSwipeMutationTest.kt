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
 * Mutation run for the left-swipe reference rules, local only like [WorkStatusLayoutMutationTest]: each run picks [MUTANTS]
 * code mutants at random (ZGW_MUTATION_SEED replays a run; ZGW_MUTANTS=all runs every mutant) and runs the six guards of
 * [ReferenceSwipeGuardTest] against each one. A surviving mutant fails the run; the log goes to build/mutation/reference-swipe.txt.
 */
class ReferenceSwipeMutationTest {
    @Test
    fun seededCodeMutantsOfTheSwipeRulesAreKilledByTheGuardTests() {
        val seed = testSeed("referenceSwipeMutants", env = "ZGW_MUTATION_SEED")
        val random = Random(seed)
        val all = ReferenceSwipeMutator.all()
        val (excluded, candidates) = all.partition { ReferenceSwipeMutator.excludedReason(it) != null }
        val chosen = if (System.getenv("ZGW_MUTANTS") == "all") candidates else candidates.shuffled(random).take(MUTANTS)
        fun guards(rule: SwipeRule) {
            guardSwipeDistance(rule)
            guardSwipeCancel(rule)
            guardSwipeOffset(rule)
            guardSwipeStart(rule)
            guardSwipeDirection(rule)
            guardSwipeAction(rule)
        }
        guards(ReferenceSwipeMutator.ruleOf(ReferenceSwipeMutator.original))
        val log = StringBuilder("seed=$seed mutants=${all.size} excluded=${excluded.size} chosen=${chosen.size}\n")
        for (mutant in excluded) log.append("excluded ${mutant.id}: ${ReferenceSwipeMutator.excludedReason(mutant)}\n")
        val survivors = mutableListOf<String>()
        val pool = Executors.newCachedThreadPool { Thread(it).apply { isDaemon = true } }
        try {
            for (mutant in chosen) {
                val run = pool.submit { guards(ReferenceSwipeMutator.ruleOf(ReferenceSwipeMutator.bytesOf(mutant))) }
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
        File("build/mutation").apply { mkdirs() }.resolve("reference-swipe.txt").writeText(log.toString())
        assertTrue("seed=$seed: surviving mutants $survivors (replay: ZGW_MUTATION_SEED=$seed)", survivors.isEmpty())
    }

    private companion object {
        const val MUTANTS = 12
    }
}
