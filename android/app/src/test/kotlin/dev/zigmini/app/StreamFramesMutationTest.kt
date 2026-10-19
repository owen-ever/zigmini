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
 * Mutation run for the bug 119 live frame rules, local only like [ChatOrderMutationTest]: each run picks [MUTANTS] code
 * mutants of `streamFrameOf`, `mergeDelta` and `DeltaBuffer` at random (ZGW_MUTATION_SEED replays a run; ZGW_MUTANTS=all runs
 * every mutant) and runs the guards of [StreamFramesGuardTest] against each. A surviving mutant fails the run; the log goes
 * to build/mutation/stream-frames.txt.
 */
class StreamFramesMutationTest {
    private class Candidate(val id: String, val excluded: String?, val guards: () -> Unit)

    @Test
    fun seededCodeMutantsOfTheLiveFrameRulesAreKilledByTheGuardTests() {
        val seed = testSeed("streamFrameMutants", env = "ZGW_MUTATION_SEED")
        val random = Random(seed)
        val frames = StreamFramesMutator.all().map { mutant ->
            Candidate(mutant.id, StreamFramesMutator.excludedReason(mutant)) {
                val bytes = StreamFramesMutator.bytesOf(mutant)
                guardFrameKinds(StreamFramesMutator.kindOf(bytes))
                guardMerge(StreamFramesMutator.mergeOf(bytes))
            }
        }
        val buffers = DeltaBufferMutator.all().map { mutant ->
            Candidate(mutant.id, DeltaBufferMutator.excludedReason(mutant)) { guardBuffer(DeltaBufferMutator.bufferOf(DeltaBufferMutator.bytesOf(mutant))) }
        }
        val all = frames + buffers
        val (excluded, candidates) = all.partition { it.excluded != null }
        val chosen = if (System.getenv("ZGW_MUTANTS") == "all") candidates else candidates.shuffled(random).take(MUTANTS)
        guardFrameKinds(StreamFramesMutator.kindOf(StreamFramesMutator.original))
        guardMerge(StreamFramesMutator.mergeOf(StreamFramesMutator.original))
        guardBuffer(DeltaBufferMutator.bufferOf(DeltaBufferMutator.original))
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
        File("build/mutation").apply { mkdirs() }.resolve("stream-frames.txt").writeText(log.toString())
        assertTrue("seed=$seed: surviving mutants $survivors (replay: ZGW_MUTATION_SEED=$seed)", survivors.isEmpty())
    }

    private companion object {
        const val MUTANTS = 16
    }
}
