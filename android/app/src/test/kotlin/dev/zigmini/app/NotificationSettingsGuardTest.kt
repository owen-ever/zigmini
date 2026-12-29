package dev.zigmini.app

import dev.zigmini.core.Envelope
import dev.zigmini.core.GatewayJson
import dev.zigmini.core.NotificationMode
import dev.zigmini.core.ReplyNotification
import dev.zigmini.core.notificationModeOf
import dev.zigmini.core.parseEnvelope
import dev.zigmini.core.replyNotification
import dev.zigmini.core.replyNotificationAck
import kotlinx.serialization.json.JsonElement
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test
import java.lang.reflect.InvocationTargetException

internal class NotificationRules(
    val mode: (JsonElement) -> NotificationMode?,
    val reply: (Envelope) -> ReplyNotification?,
    val ack: (String) -> String,
)
internal val shippedNotifications = NotificationRules(::notificationModeOf, { it.replyNotification() }, ::replyNotificationAck)
private fun json(text: String) = GatewayJson.parseToJsonElement(text)
private fun frame(data: String, type: String = "reply.notification") =
    parseEnvelope("""{"type":"$type","conv":"*","data":$data}""")!!
private const val REPLY = """{"id":"reply","conv":"main","title":"title","text":"text"}"""

internal fun guardInboxMode(rule: NotificationRules) {
    assertEquals(NotificationMode.INBOX_ONLY, rule.mode(json("""{"mode":"inbox-only"}""")))
}
internal fun guardAllRepliesMode(rule: NotificationRules) {
    assertEquals(NotificationMode.ALL_REPLIES, rule.mode(json("""{"mode":"all-replies"}""")))
}
internal fun guardSettingsObject(rule: NotificationRules) {
    for (data in listOf("null", "[]", "1", "\"inbox-only\"", "{}", """{"extra":"inbox-only"}""", """{"mode":"inbox-only","extra":1}""")) {
        assertNull(data, rule.mode(json(data)))
    }
}
internal fun guardSettingsValues(rule: NotificationRules) {
    for (value in listOf("null", "true", "1", "[]", "{}", "\"\"", "\"ALL-REPLIES\"", "\"third\"", "\" inbox-only\"")) {
        assertNull(value, rule.mode(json("""{"mode":$value}""")))
    }
}
internal fun guardMainAndWorkReplies(rule: NotificationRules) {
    assertEquals(ReplyNotification("reply", "main", "title", "text"), rule.reply(frame(REPLY)))
    val work = """{"id":"work-reply","conv":"work:fixture","title":"title","text":"text","workId":"fixture"}"""
    assertEquals(ReplyNotification("work-reply", "work:fixture", "title", "text", "fixture"), rule.reply(frame(work)))
}
internal fun guardReplyIdentity(rule: NotificationRules) {
    for (key in listOf("id", "conv")) for (bad in listOf("null", "1", "false", "[]", "{}", "\"\"", "\" \"")) {
        val data = REPLY.replace("\"$key\":\"${if (key == "id") "reply" else "main"}\"", "\"$key\":$bad")
        assertNull("$key=$bad", rule.reply(frame(data)))
    }
    assertNull(rule.reply(frame("""{"conv":"main","title":"title","text":"text"}""")))
    assertNull(rule.reply(frame("""{"id":"reply","title":"title","text":"text"}""")))
}
internal fun guardReplyContent(rule: NotificationRules) {
    for (key in listOf("title", "text")) {
        for (bad in listOf("null", "1", "true", "[]", "{}", "\"\"", "\" \"")) {
            assertNull("$key=$bad", rule.reply(frame(REPLY.replace("\"$key\":\"$key\"", "\"$key\":$bad"))))
        }
        assertNull(rule.reply(frame(REPLY.replace(",\"$key\":\"$key\"", ""))))
    }
}
internal fun guardReplyEnvelopeAndWork(rule: NotificationRules) {
    for (type in listOf("message.final", "question.notification", "reminder", "reply.notification.ack", "")) {
        assertNull(rule.reply(frame(REPLY, type)))
    }
    for (data in listOf("null", "[]", "1", "{}")) assertNull(rule.reply(frame(data)))
    for (bad in listOf("null", "1", "true", "[]", "{}", "\"\"", "\" \"")) {
        assertNull(rule.reply(frame(REPLY.dropLast(1) + ""","workId":$bad}""")))
    }
}
internal fun guardReplyAck(rule: NotificationRules) {
    assertEquals(json("""{"type":"reply.notification.ack","data":{"id":"reply"}}"""), json(rule.ack("reply")))
    assertEquals(json("""{"type":"reply.notification.ack","data":{"id":"quote\"slash\\"}}"""), json(rule.ack("quote\"slash\\")))
}
internal fun guardNotifications(rule: NotificationRules) {
    guardInboxMode(rule); guardAllRepliesMode(rule); guardSettingsObject(rule); guardSettingsValues(rule)
    guardMainAndWorkReplies(rule); guardReplyIdentity(rule); guardReplyContent(rule); guardReplyEnvelopeAndWork(rule); guardReplyAck(rule)
}

/** A return-null replacement of an existing literal null return cannot change behavior. */
internal fun CodeMutator.literalNullReturn(mutant: CodeMutator.Mutant): String? {
    if (!mutant.id.endsWith(":returnNull")) return null
    val node = org.objectweb.asm.tree.ClassNode()
    org.objectweb.asm.ClassReader(original).accept(node, 0)
    val method = node.methods.single { it.name + it.desc == mutant.method }
    var previous = method.instructions[mutant.index].previous
    while (previous != null && previous.opcode < 0) previous = previous.previous
    return if (previous?.opcode == org.objectweb.asm.Opcodes.ACONST_NULL) "existing literal null return remains null" else null
}

internal class NotificationMutator(target: String, methods: Set<String>) : CodeMutator(target, { it in methods }, emptyMap()) {
    fun reason(mutant: Mutant): String? = excludedReason(mutant) ?: literalNullReturn(mutant)

    fun rules(bytes: ByteArray): NotificationRules {
        val methods = load(bytes).declaredMethods.associateBy { it.name }
        fun call(name: String, arg: Any): Any? = try {
            methods.getValue(name).invoke(null, arg)
        } catch (e: InvocationTargetException) {
            throw e.targetException
        }
        return NotificationRules(
            if ("notificationModeOf" in methods) { data -> call("notificationModeOf", data) as NotificationMode? } else shippedNotifications.mode,
            if ("replyNotification" in methods) { envelope -> call("replyNotification", envelope) as ReplyNotification? } else shippedNotifications.reply,
            if ("replyNotificationAck" in methods) { id -> call("replyNotificationAck", id) as String } else shippedNotifications.ack,
        )
    }
}

class NotificationSettingsGuardTest {
    @Test fun inboxModeParses() = guardInboxMode(shippedNotifications)
    @Test fun allRepliesModeParses() = guardAllRepliesMode(shippedNotifications)
    @Test fun settingsRequireExactlyTheModeObject() = guardSettingsObject(shippedNotifications)
    @Test fun settingsRejectUnknownAndNonStringModes() = guardSettingsValues(shippedNotifications)
    @Test fun mainAndWorkReplyFieldsArePreserved() = guardMainAndWorkReplies(shippedNotifications)
    @Test fun replyIdentityMustBeNonblankStrings() = guardReplyIdentity(shippedNotifications)
    @Test fun replyContentMustBeNonblankStrings() = guardReplyContent(shippedNotifications)
    @Test fun foreignFramesAndMalformedWorkIdsAreIgnored() = guardReplyEnvelopeAndWork(shippedNotifications)
    @Test fun ackContainsOnlyTheReplyReceipt() = guardReplyAck(shippedNotifications)
}
