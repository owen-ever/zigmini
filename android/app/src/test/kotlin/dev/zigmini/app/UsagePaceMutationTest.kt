package dev.zigmini.app

import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
import kotlin.random.Random

/**
 * The mutation run of where a usage mark and its bubble stand (improvement 904), local only like [MemoLayoutMutationTest]: each run
 * picks [MUTANTS] bytecode mutants of `ui/UsageKt` at random (ZGW_MUTATION_SEED replays; ZGW_MUTANTS=all runs every mutant) and runs
 * every guard of [UsagePaceGuardTest] on each. A surviving mutant fails the run; log: build/mutation/usage-pace.txt.
 */
class UsagePaceMutationTest {
    @Test
    fun seededCodeMutantsOfThePlaceOfAMarkAndItsBubbleAreKilledByTheGuardTests() {
        val seed = testSeed("usagePaceMutants", env = "ZGW_MUTATION_SEED")
        val all = PaceMutator.all()
        val (excluded, candidates) = all.partition { PaceMutator.excludedReason(it) != null }
        val chosen = if (System.getenv("ZGW_MUTANTS") == "all") candidates else candidates.shuffled(Random(seed)).take(MUTANTS)
        paceGuards(PaceMutator.rulesOf(PaceMutator.original))
        val log = StringBuilder("seed=$seed mutants=${all.size} excluded=${excluded.size} candidates=${candidates.size} chosen=${chosen.size}\n")
        for (mutant in excluded) log.append("excluded ${mutant.id}: ${PaceMutator.excludedReason(mutant)}\n")
        val survivors = mutableListOf<String>()
        for (mutant in chosen) {
            val result = try {
                paceGuards(PaceMutator.rulesOf(PaceMutator.bytesOf(mutant)))
                survivors.add(mutant.id)
                "SURVIVED"
            } catch (e: Throwable) {
                "killed: ${e.javaClass.simpleName}: ${e.message?.lineSequence()?.first()}"
            }
            log.append("${mutant.id} $result\n")
        }
        print(log)
        File("build/mutation").apply { mkdirs() }.resolve("usage-pace.txt").writeText(log.toString())
        assertTrue("seed=$seed: candidates exist", candidates.isNotEmpty())
        assertTrue("seed=$seed: surviving mutants $survivors (replay: ZGW_MUTATION_SEED=$seed)", survivors.isEmpty())
    }

    private companion object {
        const val MUTANTS = 16
    }
}
