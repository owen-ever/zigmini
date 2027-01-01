package dev.zigmini.app

import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
import kotlin.random.Random

/**
 * Mutation run for the language of the screens (note 1036), local only like [EnrollApprovalMutationTest]: up to [MUTANTS] code mutants of
 * `screenLanguage` picked at random (ZGW_MUTATION_SEED replays; ZGW_MUTANTS=all runs every one) against the guards of
 * [FirstLanguageGuardTest]. A survivor fails the run; log: build/mutation/first-language.txt.
 */
class FirstLanguageMutationTest {
    @Test
    fun seededCodeMutantsOfTheScreenLanguageAreKilledByTheGuardTests() {
        val seed = testSeed("firstLanguageMutants", env = "ZGW_MUTATION_SEED")
        val (excluded, candidates) = FirstLanguageMutator.all().partition { FirstLanguageMutator.excludedReason(it) != null }
        val chosen = if (System.getenv("ZGW_MUTANTS") == "all") candidates else candidates.shuffled(Random(seed)).take(MUTANTS)
        firstLanguageGuards(FirstLanguageMutator.ruleOf(FirstLanguageMutator.original))
        val log = StringBuilder("seed=$seed excluded=${excluded.size} candidates=${candidates.size} chosen=${chosen.size}\n")
        for (mutant in excluded) log.append("excluded ${mutant.id}: ${FirstLanguageMutator.excludedReason(mutant)}\n")
        val survivors = mutableListOf<String>()
        for (mutant in chosen) {
            val result = try {
                firstLanguageGuards(FirstLanguageMutator.ruleOf(FirstLanguageMutator.bytesOf(mutant)))
                survivors += mutant.id
                "SURVIVED"
            } catch (e: Throwable) {
                "killed: ${e.javaClass.simpleName}: ${e.message?.lineSequence()?.first()}"
            }
            log.append("${mutant.id} $result\n")
        }
        print(log)
        File("build/mutation").apply { mkdirs() }.resolve("first-language.txt").writeText(log.toString())
        assertTrue("no empty mutation run", chosen.isNotEmpty())
        assertTrue("seed=$seed: surviving mutants $survivors (replay: ZGW_MUTATION_SEED=$seed)", survivors.isEmpty())
    }

    private companion object {
        const val MUTANTS = 15
    }
}
