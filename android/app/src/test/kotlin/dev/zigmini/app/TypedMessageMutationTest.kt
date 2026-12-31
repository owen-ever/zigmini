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
 * Mutation run for the blocks of my own message, local only like [PairingStatusMutationTest]: each run picks [MUTANTS] bytecode
 * mutants of the `typed` rules in `MarkdownKt` at random (ZGW_MUTATION_SEED replays, ZGW_MUTANTS=all runs every mutant) and runs
 * the guards of [TypedMessageGuardTest] on each. The marks inside a line are in [LinkMutationTest], which mutates the function
 * they share with an answer. A surviving mutant fails the run; log: build/mutation/typed-message.txt.
 */
class TypedMessageMutationTest {
    @Test
    fun seededCodeMutantsOfTheTypedRulesAreKilledByTheGuardTests() {
        val seed = testSeed("typedMessageMutants", env = "ZGW_MUTATION_SEED")
        val all = TypedBlocksMutator.all()
        val (excluded, candidates) = all.partition { TypedBlocksMutator.excludedReason(it) != null }
        val chosen = if (System.getenv("ZGW_MUTANTS") == "all") candidates else candidates.shuffled(Random(seed)).take(MUTANTS)
        typedBlocksGuards(typedBlocksOf(TypedBlocksMutator.original))
        val log = StringBuilder("seed=$seed mutants=${all.size} excluded=${excluded.size} chosen=${chosen.size}\n")
        for (mutant in excluded) log.append("excluded ${mutant.id}: ${TypedBlocksMutator.excludedReason(mutant)}\n")
        val survivors = mutableListOf<String>()
        val pool = Executors.newCachedThreadPool { Thread(it).apply { isDaemon = true } }
        try {
            for (mutant in chosen) {
                val run = pool.submit { typedBlocksGuards(typedBlocksOf(TypedBlocksMutator.bytesOf(mutant))) }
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
        File("build/mutation").apply { mkdirs() }.resolve("typed-message.txt").writeText(log.toString())
        assertTrue("seed=$seed: surviving mutants $survivors (replay: ZGW_MUTATION_SEED=$seed)", chosen.isNotEmpty() && survivors.isEmpty())
    }

    private companion object {
        const val MUTANTS = 12
    }
}
