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
 * Bug 979 mutation run, local only like [OutboxMutationTest]: a fresh seed picks bytecode mutants of the rules of core `MemoState.kt`,
 * of [MemoSync] with its suspending bodies, and of the memo's cursor (ZGW_MUTATION_SEED replays, ZGW_MUTANTS=all runs every one) and
 * runs the guards of [MemoGuardTest] on each. A surviving mutant fails the run; log: build/mutation/memo.txt.
 */
class MemoMutationTest {
    private class Target(val name: String, val count: Int, val mutants: List<Pair<CodeMutator, CodeMutator.Mutant>>, val guard: (CodeMutator, ByteArray) -> Unit)

    private fun CodeMutator.mutants() = all().map { this to it }

    @Test
    fun seededCodeMutantsOfTheMemoAreKilledByTheGuardTests() {
        val seed = testSeed("memoMutants", env = "ZGW_MUTATION_SEED")
        val random = Random(seed)
        val syncNames = memoSyncMutators.entries.associate { (name, mutator) -> mutator to name }
        val targets = listOf(
            Target("MemoState", 16, MemoStateMutator.mutants()) { _, bytes -> memoStateGuards(MemoStateMutator.rulesOf(bytes)) },
            Target("MemoSync", 16, memoSyncMutators.values.flatMap { it.mutants() }) { mutator, bytes -> memoSyncGuards(memoSyncOf(syncNames.getValue(mutator) to bytes)) },
            Target("cursor", 4, MemoCursorMutator.mutants()) { _, bytes -> guardCursorStaysAtItsWords(MemoCursorMutator.fieldOf(bytes)) },
        )
        val log = StringBuilder("seed=$seed mutants=${targets.sumOf { it.mutants.size }}\n")
        val survivors = mutableListOf<String>()
        val pool = Executors.newCachedThreadPool { Thread(it).apply { isDaemon = true } }
        try {
            for (target in targets) {
                val (excluded, candidates) = target.mutants.partition { (mutator, mutant) -> mutator.excludedReason(mutant) != null }
                val chosen = candidates.shuffled(random).let { if (System.getenv("ZGW_MUTANTS") == "all") it else it.take(target.count) }
                assertTrue("seed=$seed: ${target.name} has candidates", chosen.isNotEmpty())
                for (mutator in target.mutants.map { it.first }.toSet()) target.guard(mutator, mutator.original)
                log.append("${target.name}: excluded=${excluded.size} candidates=${candidates.size} chosen=${chosen.size}\n")
                for ((mutator, mutant) in excluded) log.append("excluded ${target.name} ${syncNames[mutator].orEmpty()} ${mutant.id}: ${mutator.excludedReason(mutant)}\n")
                for ((mutator, mutant) in chosen) {
                    val id = "${syncNames[mutator] ?: target.name} ${mutant.id}"
                    val run = pool.submit { target.guard(mutator, mutator.bytesOf(mutant)) }
                    val result = try {
                        run.get(5, TimeUnit.SECONDS)
                        survivors.add(id)
                        "SURVIVED"
                    } catch (e: ExecutionException) {
                        "killed: ${e.cause?.javaClass?.simpleName}: ${e.cause?.message?.lineSequence()?.first()}"
                    } catch (e: TimeoutException) {
                        run.cancel(true)
                        "killed: timeout"
                    }
                    log.append("$id $result\n")
                }
            }
        } finally {
            pool.shutdownNow()
        }
        print(log)
        File("build/mutation").apply { mkdirs() }.resolve("memo.txt").writeText(log.toString())
        assertTrue("seed=$seed: surviving mutants $survivors (replay: ZGW_MUTATION_SEED=$seed)", survivors.isEmpty())
    }
}
