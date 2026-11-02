package dev.zigmini.app

import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
import java.util.concurrent.ExecutionException
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import java.util.concurrent.TimeoutException
import kotlin.random.Random

/** Local code mutation of the settings parsers and switch rules (./android/build.sh mutation), never part of the normal test run. */
class SecuritySettingsMutationTest {
    @Test fun sampledSettingsCodeMutantsAreKilledBySevenGuards() {
        val seed = testSeed("securitySettingsMutants", env = "ZGW_MUTATION_SEED")
        val random = Random(seed)
        val mutator = SettingsMutator()
        val log = StringBuilder("seed=$seed limit=12 perMutantTimeoutSeconds=2\n")
        val survivors = mutableListOf<String>()
        val pool = Executors.newCachedThreadPool { Thread(it).apply { isDaemon = true } }
        try {
            guardSettings(mutator.rules(mutator.original))
            val candidates = mutator.all().filter { mutant ->
                val reason = mutator.excludedReason(mutant)
                if (reason != null) log.append("excluded ${mutant.id}: $reason\n")
                reason == null
            }
            val chosen = if (System.getenv("ZGW_MUTANTS") == "all") candidates else candidates.shuffled(random).take(12)
            log.append("candidates=${candidates.size} chosen=${chosen.size}\n")
            for (mutant in chosen) {
                val run = pool.submit { guardSettings(mutator.rules(mutator.bytesOf(mutant))) }
                val result = try {
                    run.get(2, TimeUnit.SECONDS)
                    survivors += mutant.id
                    "SURVIVED"
                } catch (e: ExecutionException) {
                    "killed: ${e.cause?.javaClass?.simpleName}"
                } catch (e: TimeoutException) {
                    run.cancel(true)
                    "killed: timeout"
                }
                log.append("${mutant.id} $result\n")
            }
        } finally {
            pool.shutdownNow()
            print(log)
            File("build/mutation").apply { mkdirs() }.resolve("security-settings.txt").writeText(log.toString())
        }
        assertTrue("seed=$seed surviving mutants=$survivors", survivors.isEmpty())
    }
}
