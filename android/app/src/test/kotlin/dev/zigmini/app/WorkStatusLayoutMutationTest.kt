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
 * Mutation run for the work-status layout. Not part of the regular test run or CI: Gradle excludes `*MutationTest` unless
 * `-PzgwMutation` is set, and `./android/build.sh mutation [seed]` runs it locally before a dev merge.
 */
class WorkStatusLayoutMutationTest {
    /**
     * Each run picks [MUTANTS] code mutants of the layout at random (ZGW_MUTATION_SEED replays a run; ZGW_MUTANTS=all runs every
     * mutant) and runs the two guard tests of [WorkStatusLayoutGuardTest] against each one; a mutant the guards let through fails the run. The seed, the
     * mutants and their results are printed and written to build/mutation/work-status-layout.txt.
     */
    @Test
    fun seededCodeMutantsOfTheLayoutAreKilledByTheGuardTests() {
        val seed = testSeed("layoutCodeMutants", env = "ZGW_MUTATION_SEED")
        val random = Random(seed)
        val all = LayoutMutator.all()
        val (excluded, candidates) = all.partition { LayoutMutator.excludedReason(it) != null }
        val chosen = if (System.getenv("ZGW_MUTANTS") == "all") candidates else candidates.shuffled(random).take(MUTANTS)
        val scenes = guardScenes(random, extra = 12)
        fun guards(layout: Layout) {
            guardCorridor(layout)
            guardSlots(layout, scenes)
        }
        guards(LayoutMutator.layoutOf(LayoutMutator.original))
        val log = StringBuilder("seed=$seed mutants=${all.size} excluded=${excluded.size} chosen=${chosen.size}\n")
        for (mutant in excluded) log.append("excluded ${mutant.id}: ${LayoutMutator.excludedReason(mutant)}\n")
        val survivors = mutableListOf<String>()
        val pool = Executors.newCachedThreadPool { Thread(it).apply { isDaemon = true } }
        try {
            for (mutant in chosen) {
                val run = pool.submit { guards(LayoutMutator.layoutOf(LayoutMutator.bytesOf(mutant))) }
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
        File("build/mutation").apply { mkdirs() }.resolve("work-status-layout.txt").writeText(log.toString())
        assertTrue("seed=$seed: surviving mutants $survivors (replay: ZGW_MUTATION_SEED=$seed)", survivors.isEmpty())
    }

    private companion object {
        const val MUTANTS = 20
    }
}
