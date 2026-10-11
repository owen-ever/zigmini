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
 * Bug 51 mutation run, local only like [ReferenceSwipeMutationTest]: each run picks [MUTANTS] bytecode mutants of
 * `pairingStatusOf` and `clearsCredential` at random (ZGW_MUTATION_SEED replays, ZGW_MUTANTS=all runs every mutant) and
 * runs both guards of [PairingStatusGuardTest] on each. A surviving mutant fails the run; log: build/mutation/pairing-status.txt.
 */
class PairingStatusMutationTest {
    @Test
    fun seededCodeMutantsOfThePairingRulesAreKilledByTheGuardTests() {
        val seed = testSeed("pairingStatusMutants", env = "ZGW_MUTATION_SEED")
        val random = Random(seed)
        val all = PairingParseMutator.all().map { PairingParseMutator to it } + PairingDecisionMutator.all().map { PairingDecisionMutator to it }
        val (excluded, candidates) = all.partition { (m, mutant) -> m.excludedReason(mutant) != null }
        val chosen = if (System.getenv("ZGW_MUTANTS") == "all") candidates else candidates.shuffled(random).take(MUTANTS)
        fun guards(rule: PairingRule) {
            guardStatusParsing(rule)
            guardClearDecision(rule)
        }
        guards(pairingRuleOf(PairingParseMutator.original, PairingDecisionMutator.original))
        val log = StringBuilder("seed=$seed mutants=${all.size} excluded=${excluded.size} chosen=${chosen.size}\n")
        for ((m, mutant) in excluded) log.append("excluded ${mutant.id}: ${m.excludedReason(mutant)}\n")
        val survivors = mutableListOf<String>()
        val pool = Executors.newCachedThreadPool { Thread(it).apply { isDaemon = true } }
        try {
            for ((m, mutant) in chosen) {
                val bytes = m.bytesOf(mutant)
                val rule = if (m === PairingParseMutator) pairingRuleOf(bytes, null) else pairingRuleOf(null, bytes)
                val run = pool.submit { guards(rule) }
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
        File("build/mutation").apply { mkdirs() }.resolve("pairing-status.txt").writeText(log.toString())
        assertTrue("seed=$seed: surviving mutants $survivors (replay: ZGW_MUTATION_SEED=$seed)", survivors.isEmpty())
    }

    private companion object {
        const val MUTANTS = 12
    }
}
