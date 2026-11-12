package dev.zigmini.app

import dev.zigmini.core.Envelope
import dev.zigmini.core.GatewayJson
import dev.zigmini.core.hostDocumentsSupported
import dev.zigmini.core.hostUpdateMatches
import dev.zigmini.core.parseEnvelope
import kotlinx.serialization.json.JsonElement
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.lang.reflect.InvocationTargetException

internal typealias HostSupport = (JsonElement?, Boolean) -> Boolean
internal typealias HostMatch = (String, String, String, Long, Envelope) -> Boolean

private fun supportData(value: String) = GatewayJson.parseToJsonElement("""{"capabilities":{"hostFileAttachments":$value}}""")

internal fun guardHostNumericCapability(support: HostSupport) {
    assertTrue(support(supportData("1"), false))
    for (value in listOf("0", "2", "-1", "1.0", "\"1\"", "true", "null", "[]", "{}"))
        assertFalse("wrong capability $value", support(supportData(value), false))
}

internal fun guardHostCapabilityMissing(support: HostSupport) {
    for (data in listOf(null, "null", "[]", "{}", """{"capabilities":null}""", """{"capabilities":1}""",
        """{"capabilities":{}}""")) {
        assertFalse(support(data?.let { GatewayJson.parseToJsonElement(it) }, false))
    }
}

internal fun guardHostNotifyOnly(support: HostSupport) {
    assertFalse(support(supportData("1"), true))
    assertTrue(support(supportData("1"), false))
}

internal fun hostEvent(conv: String = "A", draft: String = "draft-A", id: String = "file-A", revision: Long = 4, type: String = "attachment.updated") =
    parseEnvelope("""{"type":"$type","conv":"$conv","data":{"draftId":"$draft","attachmentId":"$id","revision":$revision}}""")!!

internal fun guardHostConversationAndDraft(match: HostMatch) {
    assertTrue(match("A", "draft-A", "file-A", 3, hostEvent()))
    assertFalse(match("B", "draft-A", "file-A", 3, hostEvent()))
    assertFalse(match("A", "draft-B", "file-A", 3, hostEvent()))
    assertFalse(match("A", "draft-A", "file-A", 3, hostEvent(type = "message.user")))
}

internal fun guardHostAttachmentIdentity(match: HostMatch) {
    assertFalse(match("A", "draft-A", "file-B", 3, hostEvent()))
    assertFalse(match("A", "draft-A", "file-A", 3, hostEvent(id = "")))
    assertTrue(match("A", "draft-A", "file-A", 3, hostEvent()))
}

internal fun guardHostRevision(match: HostMatch) {
    for (revision in listOf(-1L, 0L, 2L, 3L))
        assertFalse(match("A", "draft-A", "file-A", 3, hostEvent(revision = revision)))
    assertTrue(match("A", "draft-A", "file-A", 3, hostEvent(revision = 4)))
    assertTrue(match("A", "draft-A", "file-A", 3, hostEvent(revision = Long.MAX_VALUE)))
    val missing = parseEnvelope("""{"type":"attachment.updated","conv":"A","data":{"draftId":"draft-A","attachmentId":"file-A"}}""")!!
    assertFalse(match("A", "draft-A", "file-A", 3, missing))
    for (value in listOf("\"4\"", "{}", "[]", "null", "true", "4.5")) {
        val malformed = parseEnvelope("""{"type":"attachment.updated","conv":"A","data":{"draftId":"draft-A","attachmentId":"file-A","revision":$value}}""")!!
        assertFalse(match("A", "draft-A", "file-A", 3, malformed))
    }
}

internal object HostDocumentMutator : CodeMutator(
    "dev.zigmini.core.HostDocumentsKt", { it in setOf("hostDocumentsSupported", "hostUpdateMatches") }, emptyMap(),
) {
    fun guard(bytes: ByteArray) {
        val type = load(bytes)
        val support = type.getMethod("hostDocumentsSupported", JsonElement::class.java, Boolean::class.javaPrimitiveType)
        val match = type.getMethod("hostUpdateMatches", String::class.java, String::class.java, String::class.java,
            Long::class.javaPrimitiveType, Envelope::class.java)
        val supportCall: HostSupport = { data, notify -> invokeHost { support.invoke(null, data, notify) as Boolean } }
        val matchCall: HostMatch = { conv, draft, id, rev, event -> invokeHost { match.invoke(null, conv, draft, id, rev, event) as Boolean } }
        guardHostNumericCapability(supportCall)
        guardHostCapabilityMissing(supportCall)
        guardHostNotifyOnly(supportCall)
        guardHostConversationAndDraft(matchCall)
        guardHostAttachmentIdentity(matchCall)
        guardHostRevision(matchCall)
    }
}

private fun <T> invokeHost(call: () -> T): T = try { call() } catch (e: InvocationTargetException) { throw e.targetException }

class HostDocumentGuardTest {
    @Test fun numericCapabilityIsExact() = guardHostNumericCapability(::hostDocumentsSupported)
    @Test fun missingCapabilityStaysDisabled() = guardHostCapabilityMissing(::hostDocumentsSupported)
    @Test fun notifyOnlyCannotEnableHostFiles() = guardHostNotifyOnly(::hostDocumentsSupported)
    @Test fun eventsStayInTheirConversationAndDraft() = guardHostConversationAndDraft(::hostUpdateMatches)
    @Test fun eventsMatchOneAttachmentOnly() = guardHostAttachmentIdentity(::hostUpdateMatches)
    @Test fun onlyStrictlyNewerRevisionsApply() = guardHostRevision(::hostUpdateMatches)
}
