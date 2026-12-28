package dev.zigmini.app

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
import kotlin.random.Random

/**
 * Mutation run of the fingerprint check, local only like [EnrollmentMutationTest]: every run kills each mutant that skips a
 * comparison, and [MUTANTS] more picked at random per class (ZGW_MUTATION_SEED replays; ZGW_MUTANTS=all runs every one).
 * A surviving mutant fails the run; log: build/mutation/pinned-client.txt.
 */
class PinnedClientMutationTest {
    @Test
    fun codeMutantsOfTheFingerprintCheckAreKilledByTheGuardTests() {
        val seed = testSeed("pinnedClientMutants", env = "ZGW_MUTATION_SEED")
        val random = Random(seed)
        val log = StringBuilder("seed=$seed\n")
        val survivors = mutableListOf<String>()
        var skipped = 0
        for (mutator in PIN_MUTATORS) {
            pinGuards(mutator.ruleOf(mutator.load(mutator.original)))
            val (excluded, candidates) = mutator.all().partition { mutator.excludedReason(it) != null }
            for (mutant in excluded) log.append("excluded ${mutant.id}: ${mutator.excludedReason(mutant)}\n")
            val chosen = if (System.getenv("ZGW_MUTANTS") == "all") candidates else candidates.shuffled(random).take(MUTANTS)
            val skips = mutator.skippedChecks().also { skipped += it.size }
            for (mutant in skips + chosen) {
                val result = try {
                    pinGuards(mutator.ruleOf(mutator.load(mutator.bytesOf(mutant))))
                    survivors += mutant.id
                    "SURVIVED"
                } catch (e: Throwable) {
                    "killed: ${e.javaClass.simpleName}: ${e.message?.lineSequence()?.first()}"
                }
                log.append("${mutant.id} $result\n")
            }
        }
        print(log)
        File("build/mutation").apply { mkdirs() }.resolve("pinned-client.txt").writeText(log.toString())
        assertEquals("both handshake checks and the host name check", 3, skipped)
        assertTrue("seed=$seed: surviving mutants $survivors (replay: ZGW_MUTATION_SEED=$seed)", survivors.isEmpty())
    }

    private companion object {
        const val MUTANTS = 8
    }
}
