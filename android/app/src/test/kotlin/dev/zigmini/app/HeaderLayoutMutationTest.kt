package dev.zigmini.app

import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
import kotlin.random.Random

/** Existing local Android mutation entry point; compiled instruction mutations, never random input-only tests. */
class HeaderLayoutMutationTest {
    @Test fun seededHeaderSourceInstructionMutationsAreKilled() {
        val seed = testSeed("headerLayoutMutants", env = "ZGW_MUTATION_SEED")
        val mutator = HeaderBudgetMutator
        val all = mutator.all()
        val (excluded, candidates) = all.partition { mutator.excludedReason(it) != null }
        val chosen = candidates.shuffled(Random(seed)).take(20)
        fun guards(budget: HeaderBudget) {
            guardHeaderReservation(budget)
            guardHeaderOptionalControls(budget)
        }
        guards(mutator.budget(mutator.original))
        val log = StringBuilder("seed=$seed mutants=${all.size} excluded=${excluded.size} chosen=${chosen.size}\n")
        for (mutant in excluded) log.append("excluded ${mutant.id}: ${mutator.excludedReason(mutant)}\n")
        val survivors = mutableListOf<String>()
        for (mutant in chosen) {
            val result = try {
                guards(mutator.budget(mutator.bytesOf(mutant)))
                survivors.add(mutant.id)
                "SURVIVED"
            } catch (e: AssertionError) {
                "killed: ${e.message}"
            } catch (e: RuntimeException) {
                "killed: ${e.javaClass.simpleName}: ${e.message}"
            }
            log.append("${mutant.id} $result\n")
        }
        log.append("survivors=${survivors.size}\n")
        print(log)
        File("build/mutation").apply { mkdirs() }.resolve("header-layout.txt").writeText(log.toString())
        assertTrue("no empty mutation run", chosen.isNotEmpty())
        assertTrue("seed=$seed survivors=$survivors", survivors.isEmpty())
    }
}
