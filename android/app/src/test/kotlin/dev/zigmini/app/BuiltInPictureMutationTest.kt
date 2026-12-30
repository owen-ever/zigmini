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
 * Built-in picture mutation run (improvement 933), local only like [ProfileLookMutationTest]: each run picks up to [MUTANTS]
 * bytecode mutants of `builtInPicture` at random (ZGW_MUTATION_SEED replays; ZGW_MUTANTS=all runs every mutant) and runs
 * [guardBuiltInPicture] on each. A surviving mutant fails the run; log: build/mutation/built-in-picture.txt.
 */
class BuiltInPictureMutationTest {
    @Test
    fun seededCodeMutantsOfTheBuiltInPictureAreKilledByTheGuard() {
        val seed = testSeed("builtInPictureMutants", env = "ZGW_MUTATION_SEED")
        val all = BuiltInPictureMutator.all()
        val (excluded, candidates) = all.partition { BuiltInPictureMutator.excludedReason(it) != null }
        val chosen = if (System.getenv("ZGW_MUTANTS") == "all") candidates else candidates.shuffled(Random(seed)).take(MUTANTS)
        assertTrue("builtInPicture must still offer mutants", candidates.isNotEmpty())
        guardBuiltInPicture(BuiltInPictureMutator.pictureOf(BuiltInPictureMutator.original))
        val log = StringBuilder("seed=$seed mutants=${all.size} excluded=${excluded.size} candidates=${candidates.size} chosen=${chosen.size}\n")
        for (mutant in excluded) log.append("excluded ${mutant.id}: ${BuiltInPictureMutator.excludedReason(mutant)}\n")
        val survivors = mutableListOf<String>()
        val pool = Executors.newCachedThreadPool { Thread(it).apply { isDaemon = true } }
        try {
            for (mutant in chosen) {
                val picture = BuiltInPictureMutator.pictureOf(BuiltInPictureMutator.bytesOf(mutant))
                val run = pool.submit { guardBuiltInPicture(picture) }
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
        File("build/mutation").apply { mkdirs() }.resolve("built-in-picture.txt").writeText(log.toString())
        assertTrue("seed=$seed: surviving mutants $survivors (replay: ZGW_MUTATION_SEED=$seed)", survivors.isEmpty())
    }

    private companion object {
        const val MUTANTS = 20
    }
}
