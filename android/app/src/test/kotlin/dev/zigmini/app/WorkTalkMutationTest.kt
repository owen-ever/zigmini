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
 * The mutation run of a work's conversation, like [WorkDetailMutationTest]: each run picks [MUTANTS] bytecode mutants of its state, its
 * readers and its rows at random (ZGW_MUTATION_SEED replays; ZGW_MUTANTS=all runs every mutant, a number N takes N) and runs the guards
 * of [WorkTalkGuardTest] on each. A surviving mutant fails the run; log: build/mutation/work-talk.txt.
 */
class WorkTalkMutationTest {
    @Test
    fun seededCodeMutantsOfAWorksConversationAreKilledByTheGuardTests() {
        val seed = testSeed("workTalkMutants", env = "ZGW_MUTATION_SEED")
        val all = talkMutants()
        val (excluded, candidates) = all.partition { it.excluded != null }
        val wanted = System.getenv("ZGW_MUTANTS")
        val chosen = if (wanted == "all") candidates else candidates.shuffled(Random(seed)).take(wanted?.toIntOrNull() ?: MUTANTS)
        checkTalkClasses()
        val log = StringBuilder("seed=$seed mutants=${all.size} excluded=${excluded.size} candidates=${candidates.size} chosen=${chosen.size}\n")
        for (mutant in excluded) log.append("excluded ${mutant.id}: ${mutant.excluded}\n")
        val survivors = mutableListOf<String>()
        val pool = Executors.newCachedThreadPool { Thread(it).apply { isDaemon = true } }
        try {
            for (mutant in chosen) {
                val run = pool.submit { mutant.guards() }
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
        File("build/mutation").apply { mkdirs() }.resolve("work-talk.txt").writeText(log.toString())
        assertEquals("every mutant has a name of its own", all.size, all.map { it.id }.distinct().size)
        for (part in listOf("WorkChatState.paged", "WorkChatKt.workChatRowOf", "WorkTalkPageKt.talkItems")) assertTrue("$part has mutants", candidates.any { it.id.startsWith(part) })
        assertTrue("seed=$seed: surviving mutants $survivors (replay: ZGW_MUTATION_SEED=$seed)", survivors.isEmpty())
    }

    private companion object {
        const val MUTANTS = 30
    }
}
