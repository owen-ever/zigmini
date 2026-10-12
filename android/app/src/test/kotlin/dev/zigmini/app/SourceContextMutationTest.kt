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
 * Improvement 37 mutation run, local only like [PairingStatusMutationTest]: each run picks [MUTANTS] bytecode mutants of
 * `sourceContext` at random (ZGW_MUTATION_SEED replays, ZGW_MUTANTS=all runs every mutant) and runs [guardSourceContext]
 * on each. A surviving mutant fails the run; log: build/mutation/source-context.txt.
 */
class SourceContextMutationTest {
    @Test
    fun seededCodeMutantsOfTheContextParserAreKilledByTheGuardTest() {
        val seed = testSeed("sourceContextMutants", env = "ZGW_MUTATION_SEED")
        val all = SourceContextMutator.all()
        val (excluded, candidates) = all.partition { SourceContextMutator.excludedReason(it) != null }
        val chosen = if (System.getenv("ZGW_MUTANTS") == "all") candidates else candidates.shuffled(Random(seed)).take(MUTANTS)
        guardSourceContext(sourceContextOf(SourceContextMutator.original))
        val log = StringBuilder("seed=$seed mutants=${all.size} excluded=${excluded.size} chosen=${chosen.size}\n")
        for (mutant in excluded) log.append("excluded ${mutant.id}: ${SourceContextMutator.excludedReason(mutant)}\n")
        val survivors = mutableListOf<String>()
        val pool = Executors.newCachedThreadPool { Thread(it).apply { isDaemon = true } }
        try {
            for (mutant in chosen) {
                val parse = sourceContextOf(SourceContextMutator.bytesOf(mutant))
                val run = pool.submit { guardSourceContext(parse) }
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
        File("build/mutation").apply { mkdirs() }.resolve("source-context.txt").writeText(log.toString())
        assertTrue("seed=$seed: surviving mutants $survivors (replay: ZGW_MUTATION_SEED=$seed)", survivors.isEmpty())
    }

    private companion object {
        const val MUTANTS = 12
    }
}
