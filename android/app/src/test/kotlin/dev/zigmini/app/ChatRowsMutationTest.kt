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
 * Mutation run for the rules of the chat's rows (work 52664c6d), local only like [ChatOrderMutationTest]: each run picks
 * [MUTANTS] code mutants of the rules of the rows and of the fade in `ui/ChatScreen.kt` at random (ZGW_MUTATION_SEED replays a run;
 * ZGW_MUTANTS=all runs every mutant) and runs the guards of [ChatRowsGuardTest] against each one. A surviving mutant
 * fails the run; the log goes to build/mutation/chat-rows.txt.
 */
class ChatRowsMutationTest {
    @Test
    fun seededCodeMutantsOfTheChatRowRulesAreKilledByTheGuardTests() {
        val seed = testSeed("chatRowsMutants", env = "ZGW_MUTATION_SEED")
        val all = ChatRowsMutator.all()
        val (excluded, candidates) = all.partition { ChatRowsMutator.excludedReason(it) != null }
        val chosen = if (System.getenv("ZGW_MUTANTS") == "all") candidates else candidates.shuffled(Random(seed)).take(MUTANTS)
        chatRowsGuards(ChatRowsMutator.rules(ChatRowsMutator.original))
        val log = StringBuilder("seed=$seed mutants=${all.size} excluded=${excluded.size} chosen=${chosen.size}\n")
        for (mutant in excluded) log.append("excluded ${mutant.id}: ${ChatRowsMutator.excludedReason(mutant)}\n")
        val survivors = mutableListOf<String>()
        val pool = Executors.newCachedThreadPool { Thread(it).apply { isDaemon = true } }
        try {
            for (mutant in chosen) {
                val run = pool.submit { chatRowsGuards(ChatRowsMutator.rules(ChatRowsMutator.bytesOf(mutant))) }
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
        File("build/mutation").apply { mkdirs() }.resolve("chat-rows.txt").writeText(log.toString())
        assertTrue("no empty mutation run", chosen.isNotEmpty())
        assertTrue("seed=$seed: surviving mutants $survivors (replay: ZGW_MUTATION_SEED=$seed)", survivors.isEmpty())
    }

    private companion object {
        const val MUTANTS = 20
    }
}
