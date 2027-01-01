package dev.zigmini.app

import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
import kotlin.random.Random

/**
 * Mutation run for the names of the notification channels (bug 1063), local only like [FirstLanguageMutationTest]: up to [MUTANTS] code
 * mutants of `channelNameKey` picked at random (ZGW_MUTATION_SEED replays; ZGW_MUTANTS=all runs every one) against the guards of
 * [NotificationLanguageGuardTest]. A survivor fails the run; log: build/mutation/notification-language.txt.
 */
class NotificationLanguageMutationTest {
    @Test
    fun seededCodeMutantsOfTheChannelNamesAreKilledByTheGuardTests() {
        val seed = testSeed("notificationLanguageMutants", env = "ZGW_MUTATION_SEED")
        val (excluded, candidates) = NotificationLanguageMutator.all().partition { NotificationLanguageMutator.excludedReason(it) != null }
        val chosen = if (System.getenv("ZGW_MUTANTS") == "all") candidates else candidates.shuffled(Random(seed)).take(MUTANTS)
        notificationLanguageGuards(NotificationLanguageMutator.ruleOf(NotificationLanguageMutator.original))
        val log = StringBuilder("seed=$seed excluded=${excluded.size} candidates=${candidates.size} chosen=${chosen.size}\n")
        for (mutant in excluded) log.append("excluded ${mutant.id}: ${NotificationLanguageMutator.excludedReason(mutant)}\n")
        val survivors = mutableListOf<String>()
        for (mutant in chosen) {
            val result = try {
                notificationLanguageGuards(NotificationLanguageMutator.ruleOf(NotificationLanguageMutator.bytesOf(mutant)))
                survivors += mutant.id
                "SURVIVED"
            } catch (e: Throwable) {
                "killed: ${e.javaClass.simpleName}: ${e.message?.lineSequence()?.first()}"
            }
            log.append("${mutant.id} $result\n")
        }
        print(log)
        File("build/mutation").apply { mkdirs() }.resolve("notification-language.txt").writeText(log.toString())
        assertTrue("no empty mutation run", chosen.isNotEmpty())
        assertTrue("seed=$seed: surviving mutants $survivors (replay: ZGW_MUTATION_SEED=$seed)", survivors.isEmpty())
    }

    private companion object {
        const val MUTANTS = 15
    }
}
