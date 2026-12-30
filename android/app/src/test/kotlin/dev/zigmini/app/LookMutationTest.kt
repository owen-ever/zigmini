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
 * Mutation run for the rules of the look (work 52664c6d), local only like [SendModeMutationTest]: each run picks [MUTANTS]
 * code mutants of `ui/Look.kt` (`themeChoiceOf`, `darkThemeOf`, `nightModeOf`), of `ui/Buttons.kt` (`buttonLook`, `buttonStates`) and of
 * the low-spec pill colours of `ZigSend` (`plainFill`, `plainLine`) at random (ZGW_MUTATION_SEED replays a run;
 * ZGW_MUTANTS=all runs every mutant) and runs the guards of [LookGuardTest] against each. A surviving mutant fails the run;
 * the log goes to build/mutation/look.txt.
 */
class LookMutationTest {
    /** One mutant with the guards that watch its class. */
    private class Watched(val id: String, val excluded: String?, val guards: () -> Unit)

    @Test
    fun seededCodeMutantsOfTheLookRulesAreKilledByTheGuardTests() {
        val seed = testSeed("lookMutants", env = "ZGW_MUTATION_SEED")
        val random = Random(seed)
        val all = LookChoiceMutator.all().map { mutant ->
            Watched(mutant.id, LookChoiceMutator.excludedReason(mutant)) { lookChoiceGuards(LookChoiceMutator.bytesOf(mutant)) }
        } + ButtonLookMutator.all().map { mutant ->
            Watched(mutant.id, ButtonLookMutator.excludedReason(mutant)) { buttonLookGuards(ButtonLookMutator.bytesOf(mutant)) }
        } + PlainPillMutator.all().map { mutant ->
            Watched(mutant.id, PlainPillMutator.excludedReason(mutant)) { plainPillGuards(PlainPillMutator.bytesOf(mutant)) }
        }
        val (excluded, candidates) = all.partition { it.excluded != null }
        val shuffled = candidates.shuffled(random)
        val chosen = if (System.getenv("ZGW_MUTANTS") == "all") shuffled else shuffled.take(MUTANTS)
        lookChoiceGuards(LookChoiceMutator.original)
        buttonLookGuards(ButtonLookMutator.original)
        plainPillGuards(PlainPillMutator.original)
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
        File("build/mutation").apply { mkdirs() }.resolve("look.txt").writeText(log.toString())
        assertTrue("no empty mutation run", chosen.isNotEmpty())
        assertTrue("seed=$seed: surviving mutants $survivors (replay: ZGW_MUTATION_SEED=$seed)", survivors.isEmpty())
    }

    private companion object {
        const val MUTANTS = 20
    }
}
