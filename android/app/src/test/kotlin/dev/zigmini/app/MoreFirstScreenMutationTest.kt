package dev.zigmini.app

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
import java.util.concurrent.ExecutionException
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import java.util.concurrent.TimeoutException
import kotlin.random.Random

/**
 * The mutation run of bug 902, like [PagesMutationTest]: each run picks [MUTANTS] bytecode mutants of the functions that change
 * the state for another page at random (ZGW_MUTATION_SEED replays, ZGW_MUTANTS=all runs every mutant) and runs the
 * guards of [MoreFirstScreenGuardTest] on each. A surviving mutant fails the run; log: build/mutation/more-first-screen.txt.
 */
class MoreFirstScreenMutationTest {
    @Test
    fun seededCodeMutantsOfTheWayToAnotherPageAreKilledByTheGuardTests() {
        val seed = testSeed("moreFirstScreenMutants", env = "ZGW_MUTATION_SEED")
        val all = PageShownMutator.mutants()
        val chosen = if (System.getenv("ZGW_MUTANTS") == "all") all else all.shuffled(Random(seed)).take(MUTANTS)
        PageShownMutator.waysOf(PageShownMutator.original).let { (shown, more) -> moreFirstScreenGuards(shown, more) }
        val log = StringBuilder("seed=$seed mutants=${all.size} excluded=0 chosen=${chosen.size}\n")
        val survivors = mutableListOf<String>()
        val pool = Executors.newCachedThreadPool { Thread(it).apply { isDaemon = true } }
        try {
            for (mutant in chosen) {
                val (shown, more) = PageShownMutator.waysOf(PageShownMutator.bytesOf(mutant))
                val run = pool.submit { moreFirstScreenGuards(shown, more) }
                val result = try {
                    run.get(2, TimeUnit.SECONDS)
                    survivors.add(mutant.id)
                    "SURVIVED"
                } catch (e: ExecutionException) {
                    "killed: ${e.cause?.javaClass?.simpleName}: ${e.cause?.message?.lineSequence()?.first()?.take(120)}"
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
        File("build/mutation").apply { mkdirs() }.resolve("more-first-screen.txt").writeText(log.toString())
        assertEquals("every mutant has a name of its own", all.size, all.map { it.id }.distinct().size)
        for ((function, step) in listOf("pageShown" to "without leftMoreScreen", "pageShown" to "keeps workDetail", "moreShown" to "without pageShown")) {
            assertTrue("$function $step is among the mutants", all.any { it.id.startsWith("$function@") && it.id.endsWith(":$step") })
        }
        assertTrue("seed=$seed: surviving mutants $survivors (replay: ZGW_MUTATION_SEED=$seed)", survivors.isEmpty())
    }

    private companion object {
        const val MUTANTS = 14
    }
}
