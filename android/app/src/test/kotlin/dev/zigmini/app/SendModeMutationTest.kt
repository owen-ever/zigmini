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
 * Mutation run for the improvement 696 send mode rules, local only like [TurnStatsMutationTest]: each run picks [MUTANTS]
 * code mutants of core `SendMode.kt` (`sendModeOf`, `takesMode`, `offeredModes`, `sendModesSupported`, `sessionChangesAfter`) and of
 * the pill stack in `ui/SendModes.kt` at random (ZGW_MUTATION_SEED replays a run; ZGW_MUTANTS=all runs every mutant) and
 * runs the guards of [SendModeGuardTest] against each. A surviving mutant fails the run; the log goes to
 * build/mutation/send-mode.txt.
 */
class SendModeMutationTest {
    /** One mutant with the guards that watch its class. */
    private class Watched(val id: String, val excluded: String?, val guards: () -> Unit)

    @Test
    fun seededCodeMutantsOfTheSendModeRulesAreKilledByTheGuardTests() {
        val seed = testSeed("sendModeMutants", env = "ZGW_MUTATION_SEED")
        val random = Random(seed)
        val all = SendModeMutator.all().map { mutant ->
            Watched(mutant.id, SendModeMutator.excludedReason(mutant)) { sendModeGuards(SendModeMutator.rulesOf(SendModeMutator.bytesOf(mutant))) }
        } + SendModeStackMutator.all().map { mutant ->
            Watched(mutant.id, SendModeStackMutator.excludedReason(mutant)) { guardStack(SendModeStackMutator.stackOf(SendModeStackMutator.bytesOf(mutant))) }
        }
        val (excluded, candidates) = all.partition { it.excluded != null }
        val shuffled = candidates.shuffled(random)
        val chosen = if (System.getenv("ZGW_MUTANTS") == "all") shuffled else shuffled.take(MUTANTS)
        sendModeGuards(SendModeMutator.rulesOf(SendModeMutator.original))
        guardStack(SendModeStackMutator.stackOf(SendModeStackMutator.original))
        val log = StringBuilder("seed=$seed mutants=${all.size} excluded=${excluded.size} chosen=${chosen.size}\n")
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
        File("build/mutation").apply { mkdirs() }.resolve("send-mode.txt").writeText(log.toString())
        assertTrue("no empty mutation run", chosen.isNotEmpty())
        assertTrue("seed=$seed: surviving mutants $survivors (replay: ZGW_MUTATION_SEED=$seed)", survivors.isEmpty())
    }

    private companion object {
        const val MUTANTS = 24
    }
}
