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
 * Mutation run for the GAP-12 persona conversation filter in `ChatState.apply`, local only like [ChatOrderMutationTest]: each run
 * picks [MUTANTS] code mutants of `apply` at random (ZGW_MUTATION_SEED replays a run; ZGW_MUTANTS=all runs every mutant) and runs
 * the four guards of [PersonaConversationGuardTest] against each one. A surviving mutant fails the run; the log goes to
 * build/mutation/persona-conversation.txt.
 */
class PersonaConversationMutationTest {
    @Test
    fun seededCodeMutantsOfThePersonaFilterAreKilledByTheGuardTests() {
        val seed = testSeed("personaConversationMutants", env = "ZGW_MUTATION_SEED")
        val random = Random(seed)
        val all = PersonaApplyMutator.all()
        val (excluded, candidates) = all.partition { PersonaApplyMutator.excludedReason(it) != null }
        val chosen = if (System.getenv("ZGW_MUTANTS") == "all") candidates else candidates.shuffled(random).take(MUTANTS)
        fun guards(apply: PersonaApply) {
            guardPersonaEventsAreDropped(apply)
            guardMainEventsAreShown(apply)
            guardOmoStatusIsGlobal(apply)
            guardMainFramesKeepTheirPlace(apply)
        }
        guards(PersonaApplyMutator.applyOf(PersonaApplyMutator.original))
        val log = StringBuilder("seed=$seed mutants=${all.size} excluded=${excluded.size} chosen=${chosen.size}\n")
        for (mutant in excluded) log.append("excluded ${mutant.id}: ${PersonaApplyMutator.excludedReason(mutant)}\n")
        val survivors = mutableListOf<String>()
        val pool = Executors.newCachedThreadPool { Thread(it).apply { isDaemon = true } }
        try {
            for (mutant in chosen) {
                val run = pool.submit { guards(PersonaApplyMutator.applyOf(PersonaApplyMutator.bytesOf(mutant))) }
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
        File("build/mutation").apply { mkdirs() }.resolve("persona-conversation.txt").writeText(log.toString())
        assertTrue("seed=$seed: surviving mutants $survivors (replay: ZGW_MUTATION_SEED=$seed)", survivors.isEmpty())
    }

    private companion object {
        const val MUTANTS = 12
    }
}
