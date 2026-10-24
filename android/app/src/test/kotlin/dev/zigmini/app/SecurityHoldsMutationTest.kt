package dev.zigmini.app

import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
import java.util.concurrent.ExecutionException
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import java.util.concurrent.TimeoutException
import kotlin.random.Random

/** Local-only bounded bytecode mutations. The lead runs this suite in the combined mutation phase. */
class SecurityHoldsMutationTest {
    @Test fun seededCodeMutantsAreKilledBySecurityGuards() {
        val seed = testSeed("securityHoldsMutants", env = "ZGW_MUTATION_SEED")
        val all = SecurityHoldsMutator.all()
        val (excluded, candidates) = all.partition { SecurityHoldsMutator.excludedReason(it) != null }
        val wanted = System.getenv("ZGW_MUTANTS")
        val chosen = if (wanted == "all") candidates else candidates.shuffled(Random(seed)).take(wanted?.toIntOrNull() ?: 20)
        securityGuards(SecurityRules(SecurityHoldsMutator.original))
        val log = StringBuilder("seed=$seed mutants=${all.size} excluded=${excluded.size} candidates=${candidates.size} chosen=${chosen.size}\n")
        for (mutant in excluded) log.append("excluded ${mutant.id}: ${SecurityHoldsMutator.excludedReason(mutant)}\n")
        val survivors = mutableListOf<String>()
        val pool = Executors.newCachedThreadPool { Thread(it).apply { isDaemon = true } }
        try {
            for (mutant in chosen) {
                val rule = SecurityRules(SecurityHoldsMutator.bytesOf(mutant))
                val run = pool.submit { securityGuards(rule) }
                val result = try {
                    run.get(2, TimeUnit.SECONDS)
                    survivors += mutant.id
                    "SURVIVED"
                } catch (e: ExecutionException) {
                    "killed: ${e.cause?.javaClass?.simpleName}"
                } catch (_: TimeoutException) {
                    run.cancel(true)
                    "killed: timeout"
                }
                log.append("${mutant.id} $result\n")
            }
        } finally { pool.shutdownNow() }
        print(log)
        File("build/mutation").apply { mkdirs() }.resolve("security-holds.txt").writeText(log.toString())
        assertTrue("seed=$seed surviving mutants $survivors", survivors.isEmpty())
    }
}
