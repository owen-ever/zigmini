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
 * Mutation run for the forced-new-session rules (plan force-rotate-6f7ef2d9), local only like [GatewayUpdateMutationTest]:
 * each run picks [MUTANTS] bytecode mutants of `ForceSessionKt` at random (ZGW_MUTATION_SEED replays a run; ZGW_MUTANTS=all
 * runs every mutant) and runs every guard of [ForceSessionGuardTest] on each. A surviving mutant fails the run; the log goes
 * to build/mutation/force-session.txt.
 */
class ForceSessionMutationTest {
    @Test
    fun seededCodeMutantsOfTheForcedNewSessionRulesAreKilledByTheGuardTests() {
        val seed = testSeed("forceSessionMutants", env = "ZGW_MUTATION_SEED")
        val random = Random(seed)
        val all = ForceSessionMutator.all()
        val (excluded, candidates) = all.partition { ForceSessionMutator.excludedReason(it) != null }
        val shuffled = candidates.shuffled(random)
        val chosen = if (System.getenv("ZGW_MUTANTS") == "all") shuffled else shuffled.take(MUTANTS)
        forceSessionGuards(ForceSessionMutator.rulesOf(ForceSessionMutator.original))
        val log = StringBuilder("seed=$seed mutants=${all.size} excluded=${excluded.size} candidates=${candidates.size} chosen=${chosen.size}\n")
        for (mutant in excluded) log.append("excluded ${mutant.id}: ${ForceSessionMutator.excludedReason(mutant)}\n")
        val survivors = mutableListOf<String>()
        val pool = Executors.newCachedThreadPool { Thread(it).apply { isDaemon = true } }
        try {
            for (mutant in chosen) {
                val rules = ForceSessionMutator.rulesOf(ForceSessionMutator.bytesOf(mutant))
                val run = pool.submit { forceSessionGuards(rules) }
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
        File("build/mutation").apply { mkdirs() }.resolve("force-session.txt").writeText(log.toString())
        assertTrue("seed=$seed: surviving mutants $survivors (replay: ZGW_MUTATION_SEED=$seed)", survivors.isEmpty())
    }

    private companion object {
        const val MUTANTS = 20
    }
}
