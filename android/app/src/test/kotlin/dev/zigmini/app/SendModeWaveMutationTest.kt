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
 * Mutation run for the moving glass of the send mode pills (work 270511de), local only like [SendModeMutationTest]: each
 * run picks [MUTANTS] code mutants at random (ZGW_MUTATION_SEED replays a run; ZGW_MUTANTS=all runs every mutant) from the
 * clock, layer and ring rules of `ui/SendModeWaves.kt`, the frame pacing shared in `ui/ParticleHub.kt` (`frameDue`) and
 * the glass choice of `ui/SendModeGlass.kt` (`sendGlassOf`), and runs the guards of [SendModeWaveGuardTest] against each.
 * A surviving mutant fails the run; the log goes to build/mutation/send-mode-waves.txt.
 */
class SendModeWaveMutationTest {
    /** One mutant with the guards that watch its class. */
    private class Watched(val id: String, val excluded: String?, val guards: () -> Unit)

    @Test
    fun seededCodeMutantsOfTheMovingGlassAreKilledByTheGuardTests() {
        val seed = testSeed("sendModeWaveMutants", env = "ZGW_MUTATION_SEED")
        val random = Random(seed)
        val all = WaveMutator.all().map { mutant ->
            Watched(mutant.id, WaveMutator.excludedReason(mutant)) { waveGuards(WaveMutator.rulesOf(WaveMutator.bytesOf(mutant))) }
        } + FrameMutator.all().map { mutant ->
            Watched(mutant.id, FrameMutator.excludedReason(mutant)) { guardDue(FrameMutator.rulesOf(FrameMutator.bytesOf(mutant))) }
        } + GlassMutator.all().map { mutant ->
            Watched(mutant.id, GlassMutator.excludedReason(mutant)) { guardGlass(GlassMutator.glassOf(GlassMutator.bytesOf(mutant))) }
        }
        val (excluded, candidates) = all.partition { it.excluded != null }
        val shuffled = candidates.shuffled(random)
        val chosen = if (System.getenv("ZGW_MUTANTS") == "all") shuffled else shuffled.take(MUTANTS)
        waveGuards(WaveMutator.rulesOf(WaveMutator.original))
        guardDue(FrameMutator.rulesOf(FrameMutator.original))
        guardGlass(GlassMutator.glassOf(GlassMutator.original))
        val log = StringBuilder("seed=$seed mutants=${all.size} excluded=${excluded.size} chosen=${chosen.size}\n")
        for (mutant in excluded) log.append("excluded ${mutant.id}: ${mutant.excluded}\n")
        val survivors = mutableListOf<String>()
        val pool = Executors.newCachedThreadPool { Thread(it).apply { isDaemon = true } }
        try {
            for (mutant in chosen) {
                val run = pool.submit { mutant.guards() }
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
        File("build/mutation").apply { mkdirs() }.resolve("send-mode-waves.txt").writeText(log.toString())
        assertTrue("no empty mutation run", chosen.isNotEmpty())
        assertTrue("seed=$seed: surviving mutants $survivors (replay: ZGW_MUTATION_SEED=$seed)", survivors.isEmpty())
    }

    private companion object {
        const val MUTANTS = 24
    }
}
