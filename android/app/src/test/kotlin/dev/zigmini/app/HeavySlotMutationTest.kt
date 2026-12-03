package dev.zigmini.app

import dev.zigmini.app.ui.HeavySlotMark
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
import kotlin.random.Random

private object HeavySlotMutator : CodeMutator("dev.zigmini.app.ui.WorkStatusKt", { it == "heavySlotMark" }, emptyMap())

class HeavySlotMutationTest {
    @Test(timeout = 10_000)
    fun seededMarkMutantsAreKilledByTheGuards() {
        fun exercise(bytes: ByteArray) {
            val method = HeavySlotMutator.load(bytes).declaredMethods.single { it.name == "heavySlotMark" }
            val rule: HeavySlotRule = { method.invoke(null, it) as HeavySlotMark? }
            guardHoldingWins(rule)
            guardHoldingAloneCountsOnlyHeldUses(rule)
            guardWaitingUsesItsOwnCount(rule)
        }

        exercise(HeavySlotMutator.original)
        val seed = testSeed("heavySlotMutants", env = "ZGW_MUTATION_SEED")
        val (excluded, candidates) = HeavySlotMutator.all().partition { HeavySlotMutator.excludedReason(it) != null }
        val chosen = if (System.getenv("ZGW_MUTANTS") == "all") candidates else candidates.shuffled(Random(seed)).take(12)
        assertTrue(chosen.isNotEmpty())
        val survivors = mutableListOf<String>()
        val log = buildString {
            appendLine("seed=$seed mutants=${excluded.size + candidates.size} excluded=${excluded.size} chosen=${chosen.size}")
            for (mutant in excluded) appendLine("excluded ${mutant.id}: ${HeavySlotMutator.excludedReason(mutant)}")
            for (mutant in chosen) {
                val bytes = HeavySlotMutator.bytesOf(mutant)
                val failure = runCatching { exercise(bytes) }.exceptionOrNull()
                if (failure == null) survivors += mutant.id
                appendLine("${mutant.id} ${failure?.let { "killed: ${it.javaClass.simpleName}" } ?: "SURVIVED"}")
            }
        }
        print(log)
        File("build/mutation").apply { mkdirs() }.resolve("heavy-slot.txt").writeText(log)
        assertTrue("seed=$seed: surviving mutants $survivors", survivors.isEmpty())
    }
}
