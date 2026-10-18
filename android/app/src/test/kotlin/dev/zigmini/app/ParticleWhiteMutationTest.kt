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
 * Improvement 36 mutation run, local only like [PairingStatusMutationTest]: each run picks [MUTANTS] bytecode mutants of
 * `keepsIconPoint` at random (ZGW_MUTATION_SEED replays, ZGW_MUTANTS=all runs every mutant) and runs both guards of
 * [ParticleWhiteGuardTest] on each. A surviving mutant fails the run; log: build/mutation/particle-white.txt.
 */
class ParticleWhiteMutationTest {
    @Test
    fun seededCodeMutantsOfTheWhiteThinningRuleAreKilledByTheGuardTests() {
        val seed = testSeed("particleWhiteMutants", env = "ZGW_MUTATION_SEED")
        val random = Random(seed)
        val all = WhiteRuleMutator.all()
        val (excluded, candidates) = all.partition { WhiteRuleMutator.excludedReason(it) != null }
        val chosen = if (System.getenv("ZGW_MUTANTS") == "all") candidates else candidates.shuffled(random).take(MUTANTS)
        whiteGuards(whiteRuleOf(WhiteRuleMutator.original))
        val log = StringBuilder("seed=$seed mutants=${all.size} excluded=${excluded.size} chosen=${chosen.size}\n")
        for (mutant in excluded) log.append("excluded ${mutant.id}: ${WhiteRuleMutator.excludedReason(mutant)}\n")
        val survivors = mutableListOf<String>()
        val pool = Executors.newCachedThreadPool { Thread(it).apply { isDaemon = true } }
        try {
            for (mutant in chosen) {
                val rule = whiteRuleOf(WhiteRuleMutator.bytesOf(mutant))
                val run = pool.submit { whiteGuards(rule) }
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
        File("build/mutation").apply { mkdirs() }.resolve("particle-white.txt").writeText(log.toString())
        assertTrue("seed=$seed: surviving mutants $survivors (replay: ZGW_MUTATION_SEED=$seed)", survivors.isEmpty())
    }

    private companion object {
        const val MUTANTS = 12
    }
}
