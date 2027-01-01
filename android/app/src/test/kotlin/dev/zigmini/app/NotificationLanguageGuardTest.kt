package dev.zigmini.app

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test
import java.lang.reflect.InvocationTargetException

/** Which name a channel has (ReminderNotifier.kt): the shipped function or one code mutant, channel id -> key of its name. */
internal typealias ChannelNameRule = (String) -> String?

/** Mutation guard 1: a channel of the app is known by its kind, with any gateway's id behind it or none. */
internal fun guardNamedChannels(rule: ChannelNameRule) {
    for ((kind, key) in listOf("connection_v3" to "channel.connection", "reminders_v3" to "channel.reminders", "questions_v2" to "channel.questions")) {
        for (id in listOf(kind, "$kind.${"a".repeat(32)}", "$kind.gw-1")) assertEquals(id, key, rule(id))
    }
}

/** Mutation guard 2: a channel of an earlier version or of somebody else has no name of ours, so its own stays. */
internal fun guardOtherChannels(rule: ChannelNameRule) {
    for (id in listOf("reminders_v2", "questions_v1.gw-1", "connection", "miscellaneous", "gw-1.reminders_v3", "")) assertNull(id, rule(id))
}

internal fun notificationLanguageGuards(rule: ChannelNameRule) {
    guardNamedChannels(rule)
    guardOtherChannels(rule)
}

internal object NotificationLanguageMutator : CodeMutator(
    "dev.zigmini.app.ReminderNotifierKt", { it == "channelNameKey" },
    mapOf(
        Regex("channelNameKey@ICONST_2#0:2to3") to
            "the default-argument mask of substringBefore: bit 2 (the text for a missing delimiter) stays set, and bit 1 is the delimiter, which has no default to fill in",
    ),
) {
    /** [bytes] as `ReminderNotifierKt` in its own loader, called through reflection. */
    fun ruleOf(bytes: ByteArray): ChannelNameRule {
        val method = load(bytes).declaredMethods.single { it.name == "channelNameKey" }
        return { id ->
            try {
                method.invoke(null, id) as String?
            } catch (e: InvocationTargetException) {
                throw e.targetException
            }
        }
    }
}

class NotificationLanguageGuardTest {
    @Test fun everyChannelOfTheAppHasTheNameOfItsKind() = guardNamedChannels(::channelNameKey)

    @Test fun anotherChannelHasNone() = guardOtherChannels(::channelNameKey)

    @Test fun theUnmutatedClassLoadedApartPassesEveryGuard() =
        notificationLanguageGuards(NotificationLanguageMutator.ruleOf(NotificationLanguageMutator.original))
}
