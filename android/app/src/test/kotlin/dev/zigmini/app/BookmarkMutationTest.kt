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
 * Mutation runs for the bookmark, local only like [ReferenceSwipeMutationTest]: each run picks [MUTANTS] code mutants at random
 * (ZGW_MUTATION_SEED replays a run; ZGW_MUTANTS=all runs every mutant) and runs the guards of [BookmarkGuardTest] against each one.
 * A surviving mutant fails the run; the logs go to build/mutation/bookmark-swipe.txt and bookmark-state.txt.
 */
class BookmarkMutationTest {
    @Test
    fun seededCodeMutantsOfTheTwoSwipesAreKilledByTheGuardTests() = run("bookmark-swipe", MarkSwipeMutator, MarkSwipeMutator::ruleOf) { rule ->
        guardMarkEnd(rule)
        guardMarkOffset(rule)
        guardMarkActions(rule)
        guardMarkOnTable(rule)
    }

    @Test
    fun seededCodeMutantsOfTheBookmarkStateAreKilledByTheGuardTests() = run("bookmark-state", BookmarkMutator, BookmarkMutator::ruleOf) { rule ->
        guardSnapshot(rule)
        guardEvent(rule)
        guardRow(rule)
        guardOffer(rule)
    }

    private fun <R> run(name: String, mutator: CodeMutator, ruleOf: (ByteArray) -> R, guards: (R) -> Unit) {
        val seed = testSeed(name, env = "ZGW_MUTATION_SEED")
        val all = mutator.all()
        val (excluded, candidates) = all.partition { mutator.excludedReason(it) != null }
        val chosen = if (System.getenv("ZGW_MUTANTS") == "all") candidates else candidates.shuffled(Random(seed)).take(MUTANTS)
        guards(ruleOf(mutator.original))
        val log = StringBuilder("seed=$seed mutants=${all.size} excluded=${excluded.size} chosen=${chosen.size}\n")
        for (mutant in excluded) log.append("excluded ${mutant.id}: ${mutator.excludedReason(mutant)}\n")
        val survivors = mutableListOf<String>()
        val pool = Executors.newCachedThreadPool { Thread(it).apply { isDaemon = true } }
        try {
            for (mutant in chosen) {
                val run = pool.submit { guards(ruleOf(mutator.bytesOf(mutant))) }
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
        File("build/mutation").apply { mkdirs() }.resolve("$name.txt").writeText(log.toString())
        assertTrue("no mutant was chosen", chosen.isNotEmpty())
        assertTrue("seed=$seed: surviving mutants $survivors (replay: ZGW_MUTATION_SEED=$seed)", survivors.isEmpty())
    }

    private companion object {
        const val MUTANTS = 12
    }
}
