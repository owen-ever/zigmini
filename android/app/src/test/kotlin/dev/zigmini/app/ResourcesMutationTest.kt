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
 * The mutation run of what the app makes of a computer's values (improvement 953), like [UsageMutationTest]: each run picks [MUTANTS] bytecode
 * mutants of the `ResourcesKt` rules at random (ZGW_MUTATION_SEED replays; ZGW_MUTANTS=all runs every mutant) and runs every guard of
 * [ResourcesGuardTest] on each. A surviving mutant fails the run; log: build/mutation/resources.txt.
 */
class ResourcesMutationTest {
    @Test
    fun seededCodeMutantsOfTheResourceRulesAreKilledByTheGuardTests() {
        val seed = testSeed("resourcesMutants", env = "ZGW_MUTATION_SEED")
        val random = Random(seed)
        val all = ResourcesMutator.all()
        val (excluded, candidates) = all.partition { ResourcesMutator.excludedReason(it) != null }
        val chosen = if (System.getenv("ZGW_MUTANTS") == "all") candidates else candidates.shuffled(random).take(MUTANTS)
        resourceGuards(ResourcesMutator.rulesOf(ResourcesMutator.original))
        val log = StringBuilder("seed=$seed mutants=${all.size} excluded=${excluded.size} candidates=${candidates.size} chosen=${chosen.size}\n")
        for (mutant in excluded) log.append("excluded ${mutant.id}: ${ResourcesMutator.excludedReason(mutant)}\n")
        val survivors = mutableListOf<String>()
        val pool = Executors.newCachedThreadPool { Thread(it).apply { isDaemon = true } }
        try {
            for (mutant in chosen) {
                val rules = ResourcesMutator.rulesOf(ResourcesMutator.bytesOf(mutant))
                val run = pool.submit { resourceGuards(rules) }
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
        File("build/mutation").apply { mkdirs() }.resolve("resources.txt").writeText(log.toString())
        assertTrue("seed=$seed: surviving mutants $survivors (replay: ZGW_MUTATION_SEED=$seed)", survivors.isEmpty())
    }

    private companion object {
        const val MUTANTS = 20
    }
}
