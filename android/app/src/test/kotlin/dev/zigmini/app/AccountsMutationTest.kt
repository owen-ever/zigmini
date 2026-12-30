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
 * Local mutation run of the phone accounts rules (./android/build.sh mutation, never part of the normal test run or CI).
 * Each run draws a fresh seed (ZGW_MUTATION_SEED replays one), picks [MUTANTS] bytecode mutants of the `AccountsSettingsKt`
 * rules (ZGW_MUTANTS=all runs every one) and runs the twenty-one guards of [AccountsGuardTest] on each. A surviving mutant
 * fails the run. Log: build/mutation/accounts.txt.
 */
class AccountsMutationTest {
    @Test
    fun seededCodeMutantsOfTheAccountRulesAreKilledByTheGuards() {
        val seed = testSeed("accountsMutants", env = "ZGW_MUTATION_SEED")
        val all = AccountsMutator.all()
        val (excluded, candidates) = all.partition { AccountsMutator.excludedReason(it) != null }
        val chosen = if (System.getenv("ZGW_MUTANTS") == "all") candidates else candidates.shuffled(Random(seed)).take(MUTANTS)
        guardAccounts(AccountsMutator.rules(AccountsMutator.original))
        val log = StringBuilder("seed=$seed mutants=${all.size} excluded=${excluded.size} candidates=${candidates.size} chosen=${chosen.size}\n")
        for (mutant in excluded) log.append("excluded ${mutant.id}: ${AccountsMutator.excludedReason(mutant)}\n")
        val survivors = mutableListOf<String>()
        val pool = Executors.newCachedThreadPool { Thread(it).apply { isDaemon = true } }
        try {
            for (mutant in chosen) {
                val run = pool.submit { guardAccounts(AccountsMutator.rules(AccountsMutator.bytesOf(mutant))) }
                val result = try {
                    run.get(MUTANT_SECONDS, TimeUnit.SECONDS)
                    survivors.add(mutant.id)
                    "SURVIVED"
                } catch (e: ExecutionException) {
                    "killed: ${e.cause?.javaClass?.simpleName}: ${e.cause?.message?.lineSequence()?.firstOrNull()}"
                } catch (e: TimeoutException) {
                    run.cancel(true)
                    "killed: timeout"
                }
                log.append("${mutant.id} $result\n")
            }
        } finally {
            pool.shutdownNow()
            log.append("survivors=${survivors.size}\n")
            print(log)
            File("build/mutation").apply { mkdirs() }.resolve("accounts.txt").writeText(log.toString())
        }
        assertTrue("no empty mutation run", chosen.isNotEmpty())
        assertTrue("seed=$seed: surviving mutants $survivors (replay: ZGW_MUTATION_SEED=$seed)", survivors.isEmpty())
    }

    private companion object {
        const val MUTANTS = 40
        const val MUTANT_SECONDS = 5L
    }
}
