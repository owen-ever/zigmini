package dev.zigmini.app

import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
import kotlin.random.Random

/**
 * Mutation run for what is in the way of the camera (improvement 1064), local only like [FirstLanguageMutationTest]: up to [MUTANTS] code mutants of
 * `cameraHelpOf` picked at random (ZGW_MUTATION_SEED replays; ZGW_MUTANTS=all runs every one) against the guards of [CameraHelpGuardTest]. A survivor
 * fails the run; log: build/mutation/camera-help.txt.
 */
class CameraHelpMutationTest {
    @Test
    fun seededCodeMutantsOfTheCameraRuleAreKilledByTheGuardTests() {
        val seed = testSeed("cameraHelpMutants", env = "ZGW_MUTATION_SEED")
        val (excluded, candidates) = CameraHelpMutator.all().partition { CameraHelpMutator.excludedReason(it) != null }
        val chosen = if (System.getenv("ZGW_MUTANTS") == "all") candidates else candidates.shuffled(Random(seed)).take(MUTANTS)
        cameraHelpGuards(CameraHelpMutator.ruleOf(CameraHelpMutator.original))
        val log = StringBuilder("seed=$seed excluded=${excluded.size} candidates=${candidates.size} chosen=${chosen.size}\n")
        for (mutant in excluded) log.append("excluded ${mutant.id}: ${CameraHelpMutator.excludedReason(mutant)}\n")
        val survivors = mutableListOf<String>()
        for (mutant in chosen) {
            val result = try {
                cameraHelpGuards(CameraHelpMutator.ruleOf(CameraHelpMutator.bytesOf(mutant)))
                survivors += mutant.id
                "SURVIVED"
            } catch (e: Throwable) {
                "killed: ${e.javaClass.simpleName}: ${e.message?.lineSequence()?.first()}"
            }
            log.append("${mutant.id} $result\n")
        }
        print(log)
        File("build/mutation").apply { mkdirs() }.resolve("camera-help.txt").writeText(log.toString())
        assertTrue("no empty mutation run", chosen.isNotEmpty())
        assertTrue("seed=$seed: surviving mutants $survivors (replay: ZGW_MUTATION_SEED=$seed)", survivors.isEmpty())
    }

    private companion object {
        const val MUTANTS = 15
    }
}
