package dev.zigmini.app

import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
import kotlin.random.Random

/**
 * The mutation run of the words of the update's row (bug 961), local only like [GatewayUpdateMutationTest]: each run picks [MUTANTS]
 * bytecode mutants of `updateLineOf` and `updateIdOf` at random (ZGW_MUTATION_SEED replays; ZGW_MUTANTS=all runs every mutant) and runs
 * every guard of [GatewayUpdateLineGuardTest] on each. A surviving mutant fails the run; log: build/mutation/gateway-update-line.txt.
 */
class GatewayUpdateLineMutationTest {
    @Test
    fun seededCodeMutantsOfTheWordsOfTheRowAreKilledByTheGuardTests() {
        val seed = testSeed("gatewayUpdateLineMutants", env = "ZGW_MUTATION_SEED")
        val all = UpdateLineMutator.all()
        val (excluded, candidates) = all.partition { UpdateLineMutator.excludedReason(it) != null }
        val chosen = if (System.getenv("ZGW_MUTANTS") == "all") candidates else candidates.shuffled(Random(seed)).take(MUTANTS)
        updateLineGuards(UpdateLineMutator.rulesOf(UpdateLineMutator.original))
        val log = StringBuilder("seed=$seed mutants=${all.size} excluded=${excluded.size} candidates=${candidates.size} chosen=${chosen.size}\n")
        for (mutant in excluded) log.append("excluded ${mutant.id}: ${UpdateLineMutator.excludedReason(mutant)}\n")
        val survivors = mutableListOf<String>()
        for (mutant in chosen) {
            val result = try {
                updateLineGuards(UpdateLineMutator.rulesOf(UpdateLineMutator.bytesOf(mutant)))
                survivors.add(mutant.id)
                "SURVIVED"
            } catch (e: Throwable) {
                "killed: ${e.javaClass.simpleName}: ${e.message?.lineSequence()?.first()}"
            }
            log.append("${mutant.id} $result\n")
        }
        print(log)
        File("build/mutation").apply { mkdirs() }.resolve("gateway-update-line.txt").writeText(log.toString())
        assertTrue("seed=$seed: candidates exist", candidates.isNotEmpty())
        assertTrue("seed=$seed: surviving mutants $survivors (replay: ZGW_MUTATION_SEED=$seed)", survivors.isEmpty())
    }

    private companion object {
        const val MUTANTS = 20
    }
}
