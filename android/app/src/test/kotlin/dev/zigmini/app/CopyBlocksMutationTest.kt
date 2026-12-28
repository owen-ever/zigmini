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
 * Mutation run for the copyable blocks of a chat answer, local only like [PairingStatusMutationTest]: each run picks [MUTANTS]
 * bytecode mutants of `codeAt` and `quoteAt` at random (ZGW_MUTATION_SEED replays, ZGW_MUTANTS=all runs every mutant) and runs
 * the guards of [CopyBlocksGuardTest] on each. A surviving mutant fails the run; log: build/mutation/copy-blocks.txt.
 */
class CopyBlocksMutationTest {
    @Test
    fun seededCodeMutantsOfTheCopyableBlocksAreKilledByTheGuardTests() {
        val seed = testSeed("copyBlocksMutants", env = "ZGW_MUTATION_SEED")
        val all = CopyBlocksMutator.all()
        val (excluded, candidates) = all.partition { CopyBlocksMutator.excludedReason(it) != null }
        val chosen = if (System.getenv("ZGW_MUTANTS") == "all") candidates else candidates.shuffled(Random(seed)).take(MUTANTS)
        copyBlocksGuards(copyBlocksOf(CopyBlocksMutator.original))
        val log = StringBuilder("seed=$seed mutants=${all.size} excluded=${excluded.size} chosen=${chosen.size}\n")
        for (mutant in excluded) log.append("excluded ${mutant.id}: ${CopyBlocksMutator.excludedReason(mutant)}\n")
        val survivors = mutableListOf<String>()
        val pool = Executors.newCachedThreadPool { Thread(it).apply { isDaemon = true } }
        try {
            for (mutant in chosen) {
                val run = pool.submit { copyBlocksGuards(copyBlocksOf(CopyBlocksMutator.bytesOf(mutant))) }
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
        File("build/mutation").apply { mkdirs() }.resolve("copy-blocks.txt").writeText(log.toString())
        assertTrue("seed=$seed: surviving mutants $survivors (replay: ZGW_MUTATION_SEED=$seed)", chosen.isNotEmpty() && survivors.isEmpty())
    }

    private companion object {
        const val MUTANTS = 12
    }
}
