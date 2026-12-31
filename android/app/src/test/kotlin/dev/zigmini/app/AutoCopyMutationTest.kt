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
 * Mutation run for the copy of a selection, local only like [WorkStatusLayoutMutationTest]: each run picks [MUTANTS]
 * code mutants at random of `AutoCopyToolbar.showTextContextMenu` and as many of the rules of `FieldCopies` (ZGW_MUTATION_SEED
 * replays a run; ZGW_MUTANTS=all runs every mutant) and runs the guards of [AutoCopyGuardTest] against each one. A surviving
 * mutant fails the run; the logs go to build/mutation/auto-copy.txt and auto-copy-fields.txt.
 */
class AutoCopyMutationTest {
    @Test
    fun seededCodeMutantsOfTheCopyToolbarAreKilledByTheGuardTests() =
        runMutants("autoCopyMutants", "auto-copy.txt", ToolbarMutator) { toolbarGuards(ToolbarMutator.factoryOf(it)) }

    @Test
    fun seededCodeMutantsOfTheFieldRulesAreKilledByTheGuardTests() =
        runMutants("autoCopyFieldMutants", "auto-copy-fields.txt", FieldsMutator) { fieldGuards(FieldsMutator.rulesOf(it)) }

    private fun runMutants(name: String, file: String, mutator: CodeMutator, guards: (ByteArray) -> Unit) {
        val seed = testSeed(name, env = "ZGW_MUTATION_SEED")
        val random = Random(seed)
        val all = mutator.all()
        val (excluded, candidates) = all.partition { mutator.excludedReason(it) != null }
        val chosen = if (System.getenv("ZGW_MUTANTS") == "all") candidates else candidates.shuffled(random).take(MUTANTS)
        guards(mutator.original)
        val log = StringBuilder("seed=$seed mutants=${all.size} excluded=${excluded.size} chosen=${chosen.size}\n")
        for (mutant in excluded) log.append("excluded ${mutant.id}: ${mutator.excludedReason(mutant)}\n")
        val survivors = mutableListOf<String>()
        val pool = Executors.newCachedThreadPool { Thread(it).apply { isDaemon = true } }
        try {
            for (mutant in chosen) {
                val run = pool.submit { guards(mutator.bytesOf(mutant)) }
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
        File("build/mutation").apply { mkdirs() }.resolve(file).writeText(log.toString())
        assertTrue("seed=$seed: surviving mutants $survivors (replay: ZGW_MUTATION_SEED=$seed)", survivors.isEmpty())
    }

    private companion object {
        const val MUTANTS = 12
    }
}
