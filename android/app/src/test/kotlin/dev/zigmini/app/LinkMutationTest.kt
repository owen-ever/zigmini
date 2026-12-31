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
 * Mutation run for the links and the pictures in chat texts, local only like [PairingStatusMutationTest]: each run picks [MUTANTS]
 * bytecode mutants at random (ZGW_MUTATION_SEED replays, ZGW_MUTANTS=all runs every mutant), once of the address rules in core, once
 * of the text with its links and once of the pictures of an answer, and runs the guards of [LinkGuardTest] or
 * [AnswerPictureGuardTest] on each. A surviving mutant fails the run; logs: build/mutation/web-address.txt, link-text.txt and
 * answer-picture.txt.
 */
class LinkMutationTest {
    @Test
    fun seededCodeMutantsOfTheAddressRulesAreKilledByTheGuardTests() = run("web-address", WebAddressMutator, ::webAddressGuards)

    @Test
    fun seededCodeMutantsOfTheLinkedTextAreKilledByTheGuardTests() = run("link-text", LinkTextMutator, ::linkTextGuards)

    @Test
    fun seededCodeMutantsOfTheAnswerPicturesAreKilledByTheGuardTests() = run("answer-picture", AnswerPictureMutator, ::answerPictureGuards)

    private fun run(name: String, mutator: CodeMutator, guards: (ByteArray) -> Unit) {
        val seed = testSeed("${name}Mutants", env = "ZGW_MUTATION_SEED")
        val all = mutator.all()
        val (excluded, candidates) = all.partition { mutator.excludedReason(it) != null }
        val chosen = if (System.getenv("ZGW_MUTANTS") == "all") candidates else candidates.shuffled(Random(seed)).take(MUTANTS)
        guards(mutator.original)
        val log = StringBuilder("seed=$seed mutants=${all.size} excluded=${excluded.size} chosen=${chosen.size}\n")
        for (mutant in excluded) log.append("excluded ${mutant.id}: ${mutator.excludedReason(mutant)}\n")
        val survivors = mutableListOf<String>()
        val pool = Executors.newCachedThreadPool { Thread(it).apply { isDaemon = true } }
        try {
            for (mutant in chosen) {
                val run = pool.submit { guards(mutator.bytesOf(mutant)) }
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
        File("build/mutation").apply { mkdirs() }.resolve("$name.txt").writeText(log.toString())
        assertTrue("seed=$seed: surviving mutants $survivors (replay: ZGW_MUTATION_SEED=$seed)", chosen.isNotEmpty() && survivors.isEmpty())
    }

    private companion object {
        const val MUTANTS = 12
    }
}
