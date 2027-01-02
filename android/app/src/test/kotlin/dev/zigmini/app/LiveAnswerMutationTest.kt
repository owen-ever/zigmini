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
 * Mutation run for bug 880, local only like [ChatOrderMutationTest]: each run picks [MUTANTS] code mutants of `ChatState.writing` and
 * `historyPage` at random (ZGW_MUTATION_SEED replays a run; ZGW_MUTANTS=all runs every mutant) and runs the guards of [LiveAnswerGuardTest]
 * against each one. A surviving mutant fails the run; the log goes to build/mutation/live-answer.txt.
 */
class LiveAnswerMutationTest {
    @Test
    fun seededCodeMutantsOfTheLiveAnswerAreKilledByTheGuardTests() {
        val seed = testSeed("liveAnswerMutants", env = "ZGW_MUTATION_SEED")
        fun rowGuards(rows: LiveRows) {
            guardNewScreenGetsTheAnswer(rows)
            guardKnownRowIsReplaced(rows)
            guardPageWithoutAnAnswer(rows)
        }
        rowGuards(LiveRowsMutator.rowsOf(LiveRowsMutator.original))
        guardPageRead(PageReadMutator.readOf(PageReadMutator.original))
        val all = LiveRowsMutator.all().map { it to LiveRowsMutator } + PageReadMutator.all().map { it to PageReadMutator }
        val (excluded, candidates) = all.partition { (mutant, mutator) -> mutator.excludedReason(mutant) != null }
        val chosen = if (System.getenv("ZGW_MUTANTS") == "all") candidates else candidates.shuffled(Random(seed)).take(MUTANTS)
        val log = StringBuilder("seed=$seed mutants=${all.size} excluded=${excluded.size} chosen=${chosen.size}\n")
        for ((mutant, mutator) in excluded) log.append("excluded ${mutant.id}: ${mutator.excludedReason(mutant)}\n")
        val survivors = mutableListOf<String>()
        val pool = Executors.newCachedThreadPool { Thread(it).apply { isDaemon = true } }
        try {
            for ((mutant, mutator) in chosen) {
                val bytes = mutator.bytesOf(mutant)
                val run = pool.submit { if (mutator === PageReadMutator) guardPageRead(PageReadMutator.readOf(bytes)) else rowGuards(LiveRowsMutator.rowsOf(bytes)) }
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
        File("build/mutation").apply { mkdirs() }.resolve("live-answer.txt").writeText(log.toString())
        assertTrue("seed=$seed: surviving mutants $survivors (replay: ZGW_MUTATION_SEED=$seed)", survivors.isEmpty())
    }

    private companion object {
        const val MUTANTS = 12
    }
}
