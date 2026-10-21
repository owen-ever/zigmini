package dev.zigmini.app

import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
import java.util.concurrent.ExecutionException
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import java.util.concurrent.TimeoutException
import kotlin.random.Random

/** Local code mutation, separate from the normal test task. Parent runs the final seeded sample. */
class NotificationSettingsMutationTest {
    @Test fun sampledNotificationCodeMutantsAreKilledByNineGuards() {
        val seed = testSeed("notificationSettingsMutants", env = "ZGW_MUTATION_SEED")
        val random = Random(seed)
        val mutators = listOf(
            NotificationMutator("dev.zigmini.core.NotificationSettingsKt", setOf("notificationModeOf")),
            NotificationMutator("dev.zigmini.core.ReplyNotificationsKt", setOf("replyNotification", "replyNotificationAck")),
        )
        val log = StringBuilder("seed=$seed limit=12 perMutantTimeoutSeconds=2\n")
        val survivors = mutableListOf<String>()
        val pool = Executors.newCachedThreadPool { Thread(it).apply { isDaemon = true } }
        try {
            val candidates = mutators.flatMap { mutator ->
                guardNotifications(mutator.rules(mutator.original))
                mutator.all().mapNotNull { mutant ->
                    val reason = mutator.reason(mutant)
                    if (reason != null) { log.append("excluded ${mutant.id}: $reason\n"); null } else mutator to mutant
                }
            }
            val chosen = if (System.getenv("ZGW_MUTANTS") == "all") candidates else candidates.shuffled(random).take(12)
            log.append("candidates=${candidates.size} chosen=${chosen.size}\n")
            for ((mutator, mutant) in chosen) {
                val run = pool.submit { guardNotifications(mutator.rules(mutator.bytesOf(mutant))) }
                val result = try {
                    run.get(2, TimeUnit.SECONDS)
                    survivors += mutant.id
                    "SURVIVED"
                } catch (e: ExecutionException) {
                    "killed: ${e.cause?.javaClass?.simpleName}"
                } catch (e: TimeoutException) {
                    run.cancel(true)
                    "killed: timeout"
                }
                log.append("${mutant.id} $result\n")
            }
        } finally {
            pool.shutdownNow()
            print(log)
            File("build/mutation").apply { mkdirs() }.resolve("notification-settings.txt").writeText(log.toString())
        }
        assertTrue("seed=$seed surviving mutants=$survivors", survivors.isEmpty())
    }
}
