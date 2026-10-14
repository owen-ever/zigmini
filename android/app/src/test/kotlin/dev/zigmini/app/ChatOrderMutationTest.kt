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
 * Mutation run for the bug 82 chat row placement rule, local only like [ReferenceSwipeMutationTest]: each run picks [MUTANTS]
 * code mutants of `chatOrderIndex` at random (ZGW_MUTATION_SEED replays a run; ZGW_MUTANTS=all runs every mutant) and runs the
 * three guards of [ChatOrderGuardTest] against each one. A surviving mutant fails the run; the log goes to build/mutation/chat-order.txt.
 */
class ChatOrderMutationTest {
    @Test
    fun seededCodeMutantsOfTheChatOrderRuleAreKilledByTheGuardTests() {
        val seed = testSeed("chatOrderMutants", env = "ZGW_MUTATION_SEED")
        val random = Random(seed)
        val all = ChatOrderMutator.all()
        val (excluded, candidates) = all.partition { ChatOrderMutator.excludedReason(it) != null }
        val chosen = if (System.getenv("ZGW_MUTANTS") == "all") candidates else candidates.shuffled(random).take(MUTANTS)
        fun guards(index: OrderIndex) {
            guardOrderAboveStreamingRow(index)
            guardOrderBetweenRows(index)
            guardOrderTies(index)
        }
        guards(ChatOrderMutator.indexOf(ChatOrderMutator.original))
        val log = StringBuilder("seed=$seed mutants=${all.size} excluded=${excluded.size} chosen=${chosen.size}\n")
        for (mutant in excluded) log.append("excluded ${mutant.id}: ${ChatOrderMutator.excludedReason(mutant)}\n")
        val survivors = mutableListOf<String>()
        val pool = Executors.newCachedThreadPool { Thread(it).apply { isDaemon = true } }
        try {
            for (mutant in chosen) {
                val run = pool.submit { guards(ChatOrderMutator.indexOf(ChatOrderMutator.bytesOf(mutant))) }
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
        File("build/mutation").apply { mkdirs() }.resolve("chat-order.txt").writeText(log.toString())
        assertTrue("seed=$seed: surviving mutants $survivors (replay: ZGW_MUTATION_SEED=$seed)", survivors.isEmpty())
    }

    private companion object {
        const val MUTANTS = 12
    }
}
