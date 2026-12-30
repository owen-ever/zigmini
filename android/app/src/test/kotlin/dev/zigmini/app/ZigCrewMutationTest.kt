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
 * Mutation runs for the figures of the work status drawing, local only like [PairingStatusMutationTest]: each run picks bytecode
 * mutants at random (ZGW_MUTATION_SEED replays, ZGW_MUTANTS=all runs every mutant) and runs the guards of [ZigCrewGuardTest] or
 * [ZigPoseGuardTest] on each. A surviving mutant fails the run; logs: build/mutation/zig-crew.txt, zig-new-cards.txt, zig-poses.txt.
 */
class ZigCrewMutationTest {
    @Test
    fun seededCodeMutantsOfTheStateRulesAreKilledByTheGuardTests() =
        checkMutants("zig-crew", CrewRuleMutator, CrewRuleMutator.all(), count = 20) { crewGuards(crewRulesOf(it)) }

    @Test
    fun seededCodeMutantsOfTheNewCardsAreKilledByTheGuardTest() =
        checkMutants("zig-new-cards", NewCardsMutator, NewCardsMutator.all(), count = 8) { guardNewCards(newCardsOf(it)) }

    @Test
    fun seededMutantsOfTheNumbersOfThePosesAreKilledByTheGuardTests() =
        checkMutants("zig-poses", PoseMutator, PoseMutator.numbers(), count = 20) { poseGuards(poseRuleOf(it)) }

    private fun checkMutants(name: String, mutator: CodeMutator, all: List<CodeMutator.Mutant>, count: Int, guards: (ByteArray) -> Unit) {
        val seed = testSeed(name, env = "ZGW_MUTATION_SEED")
        val (excluded, candidates) = all.partition { mutator.excludedReason(it) != null }
        val chosen = if (System.getenv("ZGW_MUTANTS") == "all") candidates else candidates.shuffled(Random(seed)).take(count)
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
        File("build/mutation").apply { mkdirs() }.resolve("$name.txt").writeText(log.toString())
        assertTrue("seed=$seed: surviving mutants $survivors (replay: ZGW_MUTATION_SEED=$seed)", survivors.isEmpty())
    }
}
