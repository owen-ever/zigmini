package dev.zigmini.app

import dev.zigmini.app.ui.HeavySlotMark
import dev.zigmini.app.ui.HeavyTextContext
import dev.zigmini.core.HeavyCapacity
import dev.zigmini.core.HeavyUse
import dev.zigmini.core.UiLanguage
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
import kotlin.random.Random

private object HeavySlotMutator : CodeMutator("dev.zigmini.app.ui.WorkStatusKt", { it == "heavySlotMark" }, emptyMap())

private val heavyTextMethods = setOf("heavyUseLines", "heavyEstimateText", "heavyCapacityLine")

private const val ONE_MORE_NULL = "listOfNotNull gets an array with one more place, which stays null and is filtered out"

/** Checked against javap -c on the compiled class. */
private val heavyTextEquivalent = mapOf(
    Regex("heavyEstimateText@ICONST_2#0:2to3") to ONE_MORE_NULL,
    Regex("heavyUseLines@ICONST_5#0:5to6") to ONE_MORE_NULL,
    Regex("heavyCapacityLine@ICONST_3#0:3to4") to ONE_MORE_NULL,
    Regex("heavyUseLines@BIPUSH#0:62to63") to "the default joinToString separator is the same comma-space that the slots line passes",
) + joinToStringLimits("dev.zigmini.app.ui.WorkStatusKt") { it in heavyTextMethods }

private object HeavyTextMutator : CodeMutator("dev.zigmini.app.ui.WorkStatusKt", { it in heavyTextMethods }, heavyTextEquivalent)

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

    @Test(timeout = 20_000)
    fun seededDetailTextMutantsAreKilledByTheGuards() {
        fun exercise(bytes: ByteArray) {
            val methods = HeavyTextMutator.load(bytes).declaredMethods
            val lines = methods.single { it.name == "heavyUseLines" }
            val capacity = methods.single { it.name == "heavyCapacityLine" }
            @Suppress("UNCHECKED_CAST") // reflection returns Any; heavyUseLines is declared to return List<String>
            val useText: HeavyUseText = { use: HeavyUse, holding: Boolean, context: HeavyTextContext -> lines.invoke(null, use, holding, context) as List<String> }
            val capacityText: HeavyCapacityText = { value: HeavyCapacity, lang: UiLanguage -> capacity.invoke(null, value, lang) as String }
            guardFullHoldingAndWaitingLines(useText)
            guardUnknownBareAndOldLines(useText)
            guardCapacityLine(capacityText)
            guardGrowthLine(capacityText)
        }

        exercise(HeavyTextMutator.original)
        val seed = testSeed("heavyTextMutants", env = "ZGW_MUTATION_SEED")
        val (excluded, candidates) = HeavyTextMutator.all().partition { HeavyTextMutator.excludedReason(it) != null }
        val chosen = if (System.getenv("ZGW_MUTANTS") == "all") candidates else candidates.shuffled(Random(seed)).take(12)
        assertTrue(chosen.isNotEmpty())
        val survivors = mutableListOf<String>()
        val log = buildString {
            appendLine("seed=$seed mutants=${excluded.size + candidates.size} excluded=${excluded.size} chosen=${chosen.size}")
            for (mutant in excluded) appendLine("excluded ${mutant.id}: ${HeavyTextMutator.excludedReason(mutant)}")
            for (mutant in chosen) {
                val failure = runCatching { exercise(HeavyTextMutator.bytesOf(mutant)) }.exceptionOrNull()
                if (failure == null) survivors += mutant.id
                appendLine("${mutant.id} ${failure?.let { "killed: ${it.javaClass.simpleName}" } ?: "SURVIVED"}")
            }
        }
        print(log)
        File("build/mutation").apply { mkdirs() }.resolve("heavy-slot-text.txt").writeText(log)
        assertTrue("seed=$seed: surviving mutants $survivors", survivors.isEmpty())
    }
}
