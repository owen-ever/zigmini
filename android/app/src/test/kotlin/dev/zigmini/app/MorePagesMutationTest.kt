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
 * The mutation run of the rules of the screens of More (work 52664c6d), like [PagesMutationTest]: each run picks [MUTANTS]
 * bytecode mutants at random (ZGW_MUTATION_SEED replays, ZGW_MUTANTS=all runs every mutant) from the update offer and the
 * enrollment rule of Pairing.kt and the provider dot of AccountsSettings.kt, and runs the three guards of
 * [MorePagesGuardTest] on each. A surviving mutant fails the run; log: build/mutation/more-pages.txt.
 */
class MorePagesMutationTest {
    @Test
    fun seededCodeMutantsOfTheMorePageRulesAreKilledByTheGuardTests() {
        val seed = testSeed("morePagesMutants", env = "ZGW_MUTATION_SEED")
        val random = Random(seed)
        val all = GatewayPageMutator.all().map { GatewayPageMutator to it } + AccountsPageMutator.all().map { AccountsPageMutator to it }
        val (excluded, candidates) = all.partition { (mutator, mutant) -> mutator.excludedReason(mutant) != null }
        val chosen = if (System.getenv("ZGW_MUTANTS") == "all") candidates else candidates.shuffled(random).take(MUTANTS)
        fun guards(rule: MorePageRule) {
            guardUpdateOffer(rule)
            guardEnrollReady(rule)
            guardProviderDot(rule)
        }
        guards(morePageRuleOf(GatewayPageMutator.original, AccountsPageMutator.original))
        val log = StringBuilder("seed=$seed mutants=${all.size} excluded=${excluded.size} chosen=${chosen.size}\n")
        for ((mutator, mutant) in excluded) log.append("excluded ${mutant.id}: ${mutator.excludedReason(mutant)}\n")
        val survivors = mutableListOf<String>()
        val pool = Executors.newCachedThreadPool { Thread(it).apply { isDaemon = true } }
        try {
            for ((mutator, mutant) in chosen) {
                val bytes = mutator.bytesOf(mutant)
                val rule = if (mutator === GatewayPageMutator) morePageRuleOf(bytes, null) else morePageRuleOf(null, bytes)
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
        File("build/mutation").apply { mkdirs() }.resolve("more-pages.txt").writeText(log.toString())
        assertTrue("no empty mutation run", chosen.isNotEmpty())
        assertTrue("seed=$seed: surviving mutants $survivors (replay: ZGW_MUTATION_SEED=$seed)", survivors.isEmpty())
    }

    private companion object {
        const val MUTANTS = 16
    }
}
