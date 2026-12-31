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
 * Mutation run for the bug 166 inbox rules, local only like [ErrorNoticeMutationTest]: each run picks [MUTANTS] code
 * mutants at random (ZGW_MUTATION_SEED replays a run; ZGW_MUTANTS=all runs every mutant) and runs the three guards of
 * [InboxRulesGuardTest] against each one. A surviving mutant fails the run; the log goes to build/mutation/inbox-rules.txt.
 */
class InboxRulesMutationTest {
    @Test
    fun seededCodeMutantsOfTheInboxRulesAreKilledByTheGuardTests() {
        val seed = testSeed("inboxRulesMutants", env = "ZGW_MUTATION_SEED")
        val random = Random(seed)
        val all = InboxRulesMutator.all()
        val (excluded, candidates) = all.partition { InboxRulesMutator.excludedReason(it) != null }
        val chosen = if (System.getenv("ZGW_MUTANTS") == "all") candidates else candidates.shuffled(random).take(MUTANTS)
        fun guards(rule: InboxRule) {
            guardInboxNotice(rule)
            guardInboxFocus(rule)
            guardInboxFocusIndex(rule)
        }
        guards(InboxRulesMutator.ruleOf(InboxRulesMutator.original))
        val log = StringBuilder("seed=$seed mutants=${all.size} excluded=${excluded.size} chosen=${chosen.size}\n")
        for (mutant in excluded) log.append("excluded ${mutant.id}: ${InboxRulesMutator.excludedReason(mutant)}\n")
        val survivors = mutableListOf<String>()
        val pool = Executors.newCachedThreadPool { Thread(it).apply { isDaemon = true } }
        try {
            for (mutant in chosen) {
                val run = pool.submit { guards(InboxRulesMutator.ruleOf(InboxRulesMutator.bytesOf(mutant))) }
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
        File("build/mutation").apply { mkdirs() }.resolve("inbox-rules.txt").writeText(log.toString())
        assertTrue("seed=$seed: surviving mutants $survivors (replay: ZGW_MUTATION_SEED=$seed)", survivors.isEmpty())
    }

    private companion object {
        const val MUTANTS = 12
    }
}
