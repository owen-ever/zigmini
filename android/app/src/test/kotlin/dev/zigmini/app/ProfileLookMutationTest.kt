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
 * Profile look mutation run (bug 630), local only like [AgentProfileMutationTest]: each run picks up to [MUTANTS] bytecode
 * mutants of `profileLook` at random (ZGW_MUTATION_SEED replays; ZGW_MUTANTS=all runs every mutant) and runs
 * [guardProfileLook] on each. A surviving mutant fails the run; log: build/mutation/profile-look.txt.
 */
class ProfileLookMutationTest {
    @Test
    fun seededCodeMutantsOfTheProfileLookAreKilledByTheGuard() {
        val seed = testSeed("profileLookMutants", env = "ZGW_MUTATION_SEED")
        val all = ProfileLookMutator.all()
        val (excluded, candidates) = all.partition { ProfileLookMutator.excludedReason(it) != null }
        val chosen = if (System.getenv("ZGW_MUTANTS") == "all") candidates else candidates.shuffled(Random(seed)).take(MUTANTS)
        assertTrue("profileLook must still offer mutants", candidates.isNotEmpty())
        guardProfileLook(ProfileLookMutator.lookOf(ProfileLookMutator.original))
        val log = StringBuilder("seed=$seed mutants=${all.size} excluded=${excluded.size} candidates=${candidates.size} chosen=${chosen.size}\n")
        for (mutant in excluded) log.append("excluded ${mutant.id}: ${ProfileLookMutator.excludedReason(mutant)}\n")
        val survivors = mutableListOf<String>()
        val pool = Executors.newCachedThreadPool { Thread(it).apply { isDaemon = true } }
        try {
            for (mutant in chosen) {
                val look = ProfileLookMutator.lookOf(ProfileLookMutator.bytesOf(mutant))
                val run = pool.submit { guardProfileLook(look) }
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
        File("build/mutation").apply { mkdirs() }.resolve("profile-look.txt").writeText(log.toString())
        assertTrue("seed=$seed: surviving mutants $survivors (replay: ZGW_MUTATION_SEED=$seed)", survivors.isEmpty())
    }

    private companion object {
        const val MUTANTS = 20
    }
}
