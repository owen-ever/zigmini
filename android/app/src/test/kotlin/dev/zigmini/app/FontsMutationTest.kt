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
 * Font rules mutation run (work 2818469f), local only like [ProfileLookMutationTest]: each run picks up to [MUTANTS] bytecode
 * mutants of core `Fonts.kt` at random (ZGW_MUTATION_SEED replays; ZGW_MUTANTS=all runs every mutant) and runs [guardFonts]
 * or [guardCurrentFont] on each. A surviving mutant fails the run; log: build/mutation/fonts.txt.
 */
class FontsMutationTest {
    @Test
    fun seededCodeMutantsOfTheFontRulesAreKilledByTheGuards() {
        val seed = testSeed("fontMutants", env = "ZGW_MUTATION_SEED")
        guardFonts(FontsMutator.rules(FontsMutator.original))
        guardCurrentFont(CurrentFontMutator.current(CurrentFontMutator.original))
        val all = FontsMutator.all().map { FontsMutator to it } + CurrentFontMutator.all().map { CurrentFontMutator to it }
        fun reason(mutator: CodeMutator, mutant: CodeMutator.Mutant) = mutator.excludedReason(mutant) ?: mutator.literalNullReturn(mutant)
        val (excluded, candidates) = all.partition { (mutator, mutant) -> reason(mutator, mutant) != null }
        val chosen = if (System.getenv("ZGW_MUTANTS") == "all") candidates else candidates.shuffled(Random(seed)).take(MUTANTS)
        assertTrue("the font rules must still offer mutants", candidates.isNotEmpty())
        val log = StringBuilder("seed=$seed mutants=${all.size} excluded=${excluded.size} candidates=${candidates.size} chosen=${chosen.size}\n")
        for ((mutator, mutant) in excluded) log.append("excluded ${mutant.id}: ${reason(mutator, mutant)}\n")
        val survivors = mutableListOf<String>()
        val pool = Executors.newCachedThreadPool { Thread(it).apply { isDaemon = true } }
        try {
            for ((mutator, mutant) in chosen) {
                val bytes = mutator.bytesOf(mutant)
                val run = pool.submit {
                    if (mutator === FontsMutator) guardFonts(FontsMutator.rules(bytes)) else guardCurrentFont(CurrentFontMutator.current(bytes))
                }
                val result = try {
                    run.get(2, TimeUnit.SECONDS)
                    survivors.add(mutant.id)
                    "SURVIVED"
                } catch (e: ExecutionException) {
                    "killed: ${e.cause?.javaClass?.simpleName}"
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
        File("build/mutation").apply { mkdirs() }.resolve("fonts.txt").writeText(log.toString())
        assertTrue("seed=$seed: surviving mutants $survivors (replay: ZGW_MUTATION_SEED=$seed)", survivors.isEmpty())
    }

    private companion object {
        const val MUTANTS = 40
    }
}
