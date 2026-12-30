package dev.zigmini.app

import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
import kotlin.random.Random

/**
 * Improvement 897 mutation run, local only: a fresh seed picks [MUTANTS] bytecode mutants of the press and of the save that it
 * starts (ZGW_MUTATION_SEED replays, ZGW_MUTANTS=all runs every one) and runs the guards of [ImageSavesGuardTest] on each.
 * A surviving mutant fails the run; log: build/mutation/image-saves.txt.
 */
class ImageSavesMutationTest {
    @Test
    fun seededCodeMutantsOfTheImageSavesAreKilledByTheGuardTests() {
        val seed = testSeed("imageSavesMutants", env = "ZGW_MUTATION_SEED")
        imageSavesGuards(savesOf())
        val all = listOf<Pair<CodeMutator, (ByteArray) -> SavesOn>>(ImageSavesMutator to { savesOf(press = it) }, ImageSaveBodyMutator to { savesOf(body = it) })
            .flatMap { (mutator, load) -> mutator.all().map { Triple(mutator, it, load) } }
        val (excluded, candidates) = all.partition { (mutator, mutant) -> mutator.excludedReason(mutant) != null }
        val chosen = if (System.getenv("ZGW_MUTANTS") == "all") candidates else candidates.shuffled(Random(seed)).take(MUTANTS)
        val log = StringBuilder("seed=$seed mutants=${all.size} excluded=${excluded.size} candidates=${candidates.size} chosen=${chosen.size}\n")
        for ((mutator, mutant) in excluded) log.append("excluded ${mutant.id}: ${mutator.excludedReason(mutant)}\n")
        val survivors = mutableListOf<String>()
        for ((mutator, mutant, load) in chosen) {
            val result = try {
                imageSavesGuards(load(mutator.bytesOf(mutant)))
                survivors.add(mutant.id)
                "SURVIVED"
            } catch (e: Throwable) {
                "killed: ${e.javaClass.simpleName}: ${e.message?.lineSequence()?.first()}"
            }
            log.append("${mutant.id} $result\n")
        }
        print(log)
        File("build/mutation").apply { mkdirs() }.resolve("image-saves.txt").writeText(log.toString())
        assertTrue("seed=$seed: both classes have candidates", chosen.isNotEmpty() && candidates.map { it.first }.toSet().size == 2)
        assertTrue("seed=$seed: surviving mutants $survivors (replay: ZGW_MUTATION_SEED=$seed)", survivors.isEmpty())
    }

    private companion object {
        const val MUTANTS = 12
    }
}
