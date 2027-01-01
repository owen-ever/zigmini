package dev.zigmini.app

import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
import kotlin.random.Random

/** Local only, like [HeaderLayoutMutationTest]: seeded code mutants of the thinking level's rules against [ThinkingLevelGuardTest]'s guards. */
class ThinkingLevelMutationTest {
    @Test fun mutantsOfTheOfferedLevelsAreKilled() = run("offered", OfferedLevelsMutator)
    @Test fun mutantsOfTheReplacedLevelAreKilled() = run("replaced", ReplacedLevelMutator)
    @Test fun mutantsOfTheLevelsWidthAreKilled() = run("width", LevelWidthMutator)
    @Test fun mutantsOfTheTightHeadAreKilled() = run("tight", TightHeadMutator)
    @Test fun mutantsOfTheLevelsNamesAreKilled() = run("names", LevelNameMutator)

    private fun run(name: String, mutator: LevelMutator) {
        val seed = testSeed("thinkingLevelMutants", env = "ZGW_MUTATION_SEED")
        val all = mutator.all()
        val (excluded, candidates) = all.partition { mutator.excludedReason(it) != null }
        val chosen = if (System.getenv("ZGW_MUTANTS") == "all") candidates else candidates.shuffled(Random(seed)).take(MUTANTS)
        mutator.guard(mutator.original)
        val log = StringBuilder("seed=$seed mutants=${all.size} excluded=${excluded.size} chosen=${chosen.size}\n")
        for (mutant in excluded) log.append("excluded ${mutant.id}: ${mutator.excludedReason(mutant)}\n")
        val survivors = mutableListOf<String>()
        for (mutant in chosen) {
            val result = try {
                mutator.guard(mutator.bytesOf(mutant))
                survivors += mutant.id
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
        File("build/mutation").apply { mkdirs() }.resolve("thinking-level-$name.txt").writeText(log.toString())
        assertTrue("no empty mutation run", chosen.isNotEmpty())
        assertTrue("seed=$seed survivors=$survivors", survivors.isEmpty())
    }

    private companion object {
        const val MUTANTS = 16
    }
}
