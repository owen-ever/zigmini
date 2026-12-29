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
 * The mutation run of the frame's rules (work 52664c6d), like [StatusGatewaysMutationTest]: each run picks [MUTANTS] bytecode
 * mutants of the rule functions of Pages.kt at random (ZGW_MUTATION_SEED replays, ZGW_MUTANTS=all runs every mutant) and runs
 * the seven guards of [PagesGuardTest] on each. A surviving mutant fails the run; log: build/mutation/pages.txt.
 */
class PagesMutationTest {
    @Test
    fun seededCodeMutantsOfThePageRulesAreKilledByTheGuardTests() {
        val seed = testSeed("pagesMutants", env = "ZGW_MUTATION_SEED")
        val random = Random(seed)
        val all = PagesMutator.all()
        val (excluded, candidates) = all.partition { PagesMutator.excludedReason(it) != null }
        val chosen = if (System.getenv("ZGW_MUTANTS") == "all") candidates else candidates.shuffled(random).take(MUTANTS)
        fun guards(rule: PageRule) {
            guardRailAndBar(rule)
            guardSideColumn(rule)
            guardSwitchBeside(rule)
            guardBack(rule)
            guardFrameScreen(rule)
            guardGatewayPlaces(rule)
            guardBadge(rule)
            guardDetailBack(rule)
        }
        guards(pageRuleOf(PagesMutator.original))
        val log = StringBuilder("seed=$seed mutants=${all.size} excluded=${excluded.size} chosen=${chosen.size}\n")
        for (mutant in excluded) log.append("excluded ${mutant.id}: ${PagesMutator.excludedReason(mutant)}\n")
        val survivors = mutableListOf<String>()
        val pool = Executors.newCachedThreadPool { Thread(it).apply { isDaemon = true } }
        try {
            for (mutant in chosen) {
                val rule = pageRuleOf(PagesMutator.bytesOf(mutant))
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
        File("build/mutation").apply { mkdirs() }.resolve("pages.txt").writeText(log.toString())
        assertTrue("no empty mutation run", chosen.isNotEmpty())
        assertTrue("seed=$seed: surviving mutants $survivors (replay: ZGW_MUTATION_SEED=$seed)", survivors.isEmpty())
    }

    private companion object {
        const val MUTANTS = 24
    }
}
