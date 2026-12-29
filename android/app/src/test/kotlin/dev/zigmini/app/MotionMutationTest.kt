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
 * Mutation run for the rules of what opens and closes (work 52664c6d), local only like [ChatOrderMutationTest]: each run picks
 * [MUTANTS] code mutants of the rules in `ui/Motion.kt` (`glideMillis` to `shadowFade`) at random (ZGW_MUTATION_SEED replays a run;
 * ZGW_MUTANTS=all runs every mutant) and runs the guards of [MotionGuardTest] against each one. A surviving mutant fails the
 * run; the log goes to build/mutation/motion.txt.
 */
class MotionMutationTest {
    @Test
    fun seededCodeMutantsOfTheMotionRulesAreKilledByTheGuardTests() {
        val seed = testSeed("motionMutants", env = "ZGW_MUTATION_SEED")
        val all = MotionMutator.all()
        val (excluded, candidates) = all.partition { MotionMutator.excludedReason(it) != null }
        val chosen = if (System.getenv("ZGW_MUTANTS") == "all") candidates else candidates.shuffled(Random(seed)).take(MUTANTS)
        motionGuards(MotionMutator.rules(MotionMutator.original))
        val log = StringBuilder("seed=$seed mutants=${all.size} excluded=${excluded.size} chosen=${chosen.size}\n")
        for (mutant in excluded) log.append("excluded ${mutant.id}: ${MotionMutator.excludedReason(mutant)}\n")
        val survivors = mutableListOf<String>()
        val pool = Executors.newCachedThreadPool { Thread(it).apply { isDaemon = true } }
        try {
            for (mutant in chosen) {
                val run = pool.submit { motionGuards(MotionMutator.rules(MotionMutator.bytesOf(mutant))) }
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
        File("build/mutation").apply { mkdirs() }.resolve("motion.txt").writeText(log.toString())
        assertTrue("no empty mutation run", chosen.isNotEmpty())
        assertTrue("seed=$seed: surviving mutants $survivors (replay: ZGW_MUTATION_SEED=$seed)", survivors.isEmpty())
    }

    private companion object {
        const val MUTANTS = 30
    }
}
