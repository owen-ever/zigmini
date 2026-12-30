package dev.zigmini.app

import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import java.io.File
import kotlin.random.Random

/**
 * Mutation run for the rules of the upright phone (improvement 927), local only like [ChatRowsMutationTest]: each run picks [MUTANTS]
 * code mutants of the functions in `Upright.kt` at random (ZGW_MUTATION_SEED replays a run; ZGW_MUTANTS=all runs every mutant) and runs
 * the guards of [UprightGuardTest] against each one. A surviving mutant fails the run; the log goes to build/mutation/upright.txt.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class UprightMutationTest {
    @Test
    fun seededCodeMutantsOfTheUprightRulesAreKilledByTheGuardTests() {
        val seed = testSeed("uprightMutants", env = "ZGW_MUTATION_SEED")
        val all = UprightMutator.all()
        val (excluded, candidates) = all.partition { UprightMutator.excludedReason(it) != null }
        val chosen = if (System.getenv("ZGW_MUTANTS") == "all") candidates else candidates.shuffled(Random(seed)).take(MUTANTS)
        uprightGuards(UprightMutator.rules(UprightMutator.original))
        val log = StringBuilder("seed=$seed mutants=${all.size} excluded=${excluded.size} chosen=${chosen.size}\n")
        for (mutant in excluded) log.append("excluded ${mutant.id}: ${UprightMutator.excludedReason(mutant)}\n")
        val survivors = mutableListOf<String>()
        for (mutant in chosen) {
            val result = try {
                uprightGuards(UprightMutator.rules(UprightMutator.bytesOf(mutant)))
                survivors.add(mutant.id)
                "SURVIVED"
            } catch (e: Throwable) {
                "killed: ${e.javaClass.simpleName}: ${e.message?.lineSequence()?.first()}"
            }
            log.append("${mutant.id} $result\n")
        }
        print(log)
        File("build/mutation").apply { mkdirs() }.resolve("upright.txt").writeText(log.toString())
        assertTrue("no empty mutation run", chosen.isNotEmpty())
        assertTrue("seed=$seed: surviving mutants $survivors (replay: ZGW_MUTATION_SEED=$seed)", survivors.isEmpty())
    }

    private companion object {
        const val MUTANTS = 20
    }
}
