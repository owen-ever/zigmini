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
 * Mutation run for the rules of the new look of the inbox and of its cards, local only like [InboxRulesMutationTest]: each
 * run picks [MUTANTS] code mutants at random (ZGW_MUTATION_SEED replays a run; ZGW_MUTANTS=all runs every mutant) and runs
 * the four guards of [InboxLookGuardTest] against each one. A surviving mutant fails the run; the log goes to
 * build/mutation/inbox-look.txt.
 */
class InboxLookMutationTest {
    private class Watched(val id: String, val excluded: String?, val look: () -> InboxLook)

    @Test
    fun seededCodeMutantsOfTheLookRulesAreKilledByTheGuardTests() {
        val seed = testSeed("inboxLookMutants", env = "ZGW_MUTATION_SEED")
        val random = Random(seed)
        val all = InboxItemLookMutator.all().map { mutant ->
            Watched(mutant.id, InboxItemLookMutator.excludedReason(mutant)) { InboxItemLookMutator.lookOf(InboxItemLookMutator.bytesOf(mutant)) }
        } + CardLookMutator.all().map { mutant ->
            Watched(mutant.id, CardLookMutator.excludedReason(mutant)) { CardLookMutator.lookOf(CardLookMutator.bytesOf(mutant)) }
        }
        val (excluded, candidates) = all.partition { it.excluded != null }
        val chosen = if (System.getenv("ZGW_MUTANTS") == "all") candidates else candidates.shuffled(random).take(MUTANTS)
        guardInboxLook(InboxItemLookMutator.lookOf(InboxItemLookMutator.original))
        guardInboxLook(CardLookMutator.lookOf(CardLookMutator.original))
        val log = StringBuilder("seed=$seed mutants=${all.size} excluded=${excluded.size} chosen=${chosen.size}\n")
        for (mutant in excluded) log.append("excluded ${mutant.id}: ${mutant.excluded}\n")
        val survivors = mutableListOf<String>()
        val pool = Executors.newCachedThreadPool { Thread(it).apply { isDaemon = true } }
        try {
            for (mutant in chosen) {
                val run = pool.submit { guardInboxLook(mutant.look()) }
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
        File("build/mutation").apply { mkdirs() }.resolve("inbox-look.txt").writeText(log.toString())
        assertTrue("seed=$seed: surviving mutants $survivors (replay: ZGW_MUTATION_SEED=$seed)", survivors.isEmpty())
    }

    private companion object {
        const val MUTANTS = 12
    }
}
