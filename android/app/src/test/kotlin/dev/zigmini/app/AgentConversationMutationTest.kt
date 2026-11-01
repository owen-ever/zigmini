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
 * Mutation run for the GAP-12 agent conversation filter in `ChatState.apply`, local only like [ChatOrderMutationTest]: each run
 * picks [MUTANTS] code mutants of `apply` at random (ZGW_MUTATION_SEED replays a run; ZGW_MUTANTS=all runs every mutant) and runs
 * the four guards of [AgentConversationGuardTest] against each one. A surviving mutant fails the run; the log goes to
 * build/mutation/agent-conversation.txt.
 */
class AgentConversationMutationTest {
    @Test
    fun seededCodeMutantsOfTheAgentFilterAreKilledByTheGuardTests() {
        val seed = testSeed("agentConversationMutants", env = "ZGW_MUTATION_SEED")
        val random = Random(seed)
        val all = AgentApplyMutator.all()
        val (excluded, candidates) = all.partition { AgentApplyMutator.excludedReason(it) != null }
        val chosen = if (System.getenv("ZGW_MUTANTS") == "all") candidates else candidates.shuffled(random).take(MUTANTS)
        fun guards(apply: AgentApply) {
            guardAgentEventsAreDropped(apply)
            guardMainEventsAreShown(apply)
            guardOmoStatusIsGlobal(apply)
            guardMainFramesKeepTheirPlace(apply)
        }
        guards(AgentApplyMutator.applyOf(AgentApplyMutator.original))
        val log = StringBuilder("seed=$seed mutants=${all.size} excluded=${excluded.size} chosen=${chosen.size}\n")
        for (mutant in excluded) log.append("excluded ${mutant.id}: ${AgentApplyMutator.excludedReason(mutant)}\n")
        val survivors = mutableListOf<String>()
        val pool = Executors.newCachedThreadPool { Thread(it).apply { isDaemon = true } }
        try {
            for (mutant in chosen) {
                val run = pool.submit { guards(AgentApplyMutator.applyOf(AgentApplyMutator.bytesOf(mutant))) }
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
        File("build/mutation").apply { mkdirs() }.resolve("agent-conversation.txt").writeText(log.toString())
        assertTrue("seed=$seed: surviving mutants $survivors (replay: ZGW_MUTATION_SEED=$seed)", survivors.isEmpty())
    }

    private companion object {
        const val MUTANTS = 12
    }
}
