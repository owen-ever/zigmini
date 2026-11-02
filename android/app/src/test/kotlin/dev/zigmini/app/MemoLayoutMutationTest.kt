package dev.zigmini.app

import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
import kotlin.random.Random

/**
 * Memo bottom-row mutation run, local only like [AppUpdateMutationTest]: each run picks [MUTANTS] bytecode mutants of
 * `MemoLayoutKt` at random (ZGW_MUTATION_SEED replays; ZGW_MUTANTS=all runs every mutant) and runs every guard of
 * [MemoLayoutGuardTest] on each. A surviving mutant fails the run; log: build/mutation/memo-layout.txt.
 */
class MemoLayoutMutationTest {
    @Test
    fun seededCodeMutantsOfTheMemoLayoutAreKilledByTheGuardTests() {
        val seed = testSeed("memoLayoutMutants", env = "ZGW_MUTATION_SEED")
        val all = MemoLayoutMutator.all()
        val (excluded, candidates) = all.partition { MemoLayoutMutator.excludedReason(it) != null }
        val chosen = if (System.getenv("ZGW_MUTANTS") == "all") candidates else candidates.shuffled(Random(seed)).take(MUTANTS)
        memoLayoutGuards(memoLayoutRuleOf(MemoLayoutMutator.original))
        val log = StringBuilder("seed=$seed mutants=${all.size} excluded=${excluded.size} candidates=${candidates.size} chosen=${chosen.size}\n")
        for (mutant in excluded) log.append("excluded ${mutant.id}: ${MemoLayoutMutator.excludedReason(mutant)}\n")
        val survivors = mutableListOf<String>()
        for (mutant in chosen) {
            val result = try {
                memoLayoutGuards(memoLayoutRuleOf(MemoLayoutMutator.bytesOf(mutant)))
                survivors.add(mutant.id)
                "SURVIVED"
            } catch (e: Throwable) {
                "killed: ${e.javaClass.simpleName}: ${e.message?.lineSequence()?.first()}"
            }
            log.append("${mutant.id} $result\n")
        }
        print(log)
        File("build/mutation").apply { mkdirs() }.resolve("memo-layout.txt").writeText(log.toString())
        assertTrue("seed=$seed: candidates exist", candidates.isNotEmpty())
        assertTrue("seed=$seed: surviving mutants $survivors (replay: ZGW_MUTATION_SEED=$seed)", survivors.isEmpty())
    }

    private companion object {
        const val MUTANTS = 10
    }
}
