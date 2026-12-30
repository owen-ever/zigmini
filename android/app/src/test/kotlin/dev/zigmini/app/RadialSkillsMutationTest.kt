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
 * Mutation run for the radial skill buttons, local only like [HandMutationTest]: each run picks [MUTANTS] code mutants of the rule
 * functions and of the menu's presses in `ui/RadialSkills.kt` at random (ZGW_MUTATION_SEED replays a run; ZGW_MUTANTS=all runs every
 * mutant) and runs the guards of [RadialSkillsGuardTest] against each one. A surviving mutant fails the run; the log goes to
 * build/mutation/radial-skills.txt.
 */
class RadialSkillsMutationTest {
    /** One mutant with the guards that watch its class. */
    private class Watched(val id: String, val excluded: String?, val guards: () -> Unit)

    @Test
    fun seededCodeMutantsOfTheRadialRulesAreKilledByTheGuardTests() {
        val seed = testSeed("radialMutants", env = "ZGW_MUTATION_SEED")
        val all = RadialMutator.all().map { mutant ->
            Watched(mutant.id, RadialMutator.excludedReason(mutant)) { radialGuards(RadialMutator.rules(RadialMutator.bytesOf(mutant))) }
        } + RadialMenuMutator.all().map { mutant ->
            Watched("menu.${mutant.id}", RadialMenuMutator.excludedReason(mutant)) { RadialMenuMutator.bytesOf(mutant).let { bytes -> menuGuards { plain -> RadialMenuMutator.menu(bytes, plain) } } }
        }
        val (excluded, candidates) = all.partition { it.excluded != null }
        val chosen = if (System.getenv("ZGW_MUTANTS") == "all") candidates else candidates.shuffled(Random(seed)).take(MUTANTS)
        radialGuards(RadialMutator.rules(RadialMutator.original))
        menuGuards { RadialMenuMutator.menu(RadialMenuMutator.original, it) }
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
        File("build/mutation").apply { mkdirs() }.resolve("radial-skills.txt").writeText(log.toString())
        assertTrue("no empty mutation run", chosen.isNotEmpty())
        assertTrue("seed=$seed: surviving mutants $survivors (replay: ZGW_MUTATION_SEED=$seed)", survivors.isEmpty())
    }

    private companion object {
        const val MUTANTS = 40
    }
}
