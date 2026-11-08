package dev.zigmini.core

import com.sun.net.httpserver.HttpServer
import java.net.InetSocketAddress
import java.security.MessageDigest
import java.util.concurrent.LinkedBlockingQueue
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonObject
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertFailsWith
import kotlin.test.assertNull
import kotlin.test.assertTrue

private const val ID = "00000000-0000-4000-8000-000000000001"
private const val GRANT = "10000000-0000-4000-8000-000000000001"
private const val DRAFT = "20000000-0000-4000-8000-000000000001"
private val SHA = "a".repeat(64)
private fun document(state: String = "ready", revision: Long = 3) =
    HostDocument(ID, "note.txt", "txt", 1, SHA, state, revision, DocumentPreparation(1, "ready"), "text")
private fun ownerJson(marker: String = "", text: String = "[Attached: note.txt]", chip: String = """
    {"id":"$ID","grantId":"$GRANT","name":"note.txt","format":"txt","bytes":1,"sha256":"$SHA","readMode":"text","future":1}
""") = """{"type":"message.user","seq":1,"conv":"main","data":{"text":"$text",$marker"attachments":[$chip],"future":true}}"""

class HostDocumentContractTest {
    @Test
    fun command12InitialStatusesKeepTruthfulNullDigestAndPreparationZero() {
        val initial = """{"id":"$ID","name":"note.txt","format":"txt","bytes":1,"state":"snapshotting","revision":1,"sha256":null,"readMode":null,"preparation":{"revision":0,"state":"pending"},"future":1}"""
        val doc = GatewayJson.decodeFromString(HostDocument.serializer(), initial)
        assertNull(doc.sha256)
        assertNull(doc.readMode)
        assertEquals(0L, doc.preparation.revision)
        assertFalse(doc.ready)
        val failed = GatewayJson.decodeFromString(HostDocument.serializer(), initial.replace("snapshotting", "error").replace("pending", "encoding_required"))
        assertFalse(failed.ready)
    }

    @Test
    fun readyAdmissionRequiresCompleteDigestPreparationRouteAndMetadata() {
        val good = document()
        assertTrue(good.ready)
        for (bad in listOf(
            good.copy(sha256 = null), good.copy(sha256 = "short"), good.copy(readMode = null),
            good.copy(readMode = "guessed"), good.copy(preparation = DocumentPreparation(0, "ready")),
            good.copy(preparation = DocumentPreparation(1, "pending")), good.copy(state = "bound"),
            good.copy(state = "error"), good.copy(bytes = 0), good.copy(bytes = 10485761), good.copy(revision = 0),
            good.copy(id = "../other"), good.copy(format = "exe"),
        )) assertFalse(bad.ready, bad.toString())
    }

    @Test
    fun queryPreservesSurroundingTextAndTreatsEmailsEscapesQuotesAsLiterals() {
        for (literal in listOf("name@example", "\\@path", "@@", "\"@file\"", "'@file'", "x@file", "hi @two words"))
            assertNull(hostQuery(literal, literal.length), literal)
        val text = "앞  @한글 뒤"
        val query = hostQuery(text, 6)!!
        assertEquals("한글", query.query)
        assertEquals("앞   뒤", removeHostQuery(text, query))
        assertNull(hostQuery("@file", 5, composing = true))
        assertNull(hostQuery("@file", -1))
        assertNull(hostQuery("@" + "a".repeat(201), 202))
    }

    @Test
    fun onlyServerFallbackMarkerWithValidDocumentChipsHidesStoredLabel() {
        fun text(json: String) = (ChatState().apply(parseEnvelope(json)!!).items.single() as ChatItem.User).text
        assertEquals("[Attached: note.txt]", text(ownerJson()))
        assertEquals("", text(ownerJson(""""attachmentFallback":true,""")))
        assertEquals("[Attached: note.txt]", text(ownerJson(""""attachmentFallback":"true",""")))
        assertEquals("[Attached: note.txt]", text(ownerJson(""""attachmentFallback":true,""", chip = """{"name":"note.txt"}""")))
        val user = ChatState().apply(parseEnvelope(ownerJson(text = "owner body"))!!).items.single() as ChatItem.User
        assertEquals("owner body", user.text)
        assertEquals(ID, user.reference()!!.documents.single().id)
    }

    @Test
    fun submissionCarriesOnlyAttachmentIdsAndNeverDraftOrAuthorityFields() {
        val frame = ClientMessages.text("A", "", listOf("one.jpg"), listOf(9), listOf(ID), DRAFT)
        val data = GatewayJson.parseToJsonElement(frame).jsonObject["data"]!!.jsonObject
        assertEquals(setOf("text", "images", "references", "attachments", "submissionId"), data.keys)
        assertEquals("""["$ID"]""", data["attachments"].toString())
        assertFailsWith<IllegalArgumentException> { ClientMessages.text("A", "", attachments = listOf(ID)) }
        assertFailsWith<IllegalArgumentException> { ClientMessages.text("A", "", attachments = listOf(ID, ID), submissionId = DRAFT) }
        assertFalse(ClientMessages.hello("test", notifyOnly = true).contains("hostFileAttachments"))
    }

    @Test
    fun updatesCannotResurrectRemovedTerminalOrAnotherDraftAttachment() {
        val ready = document()
        val draft = HostDraft("A", DRAFT, documents = listOf(ready))
        fun event(conv: String = "A", draftId: String = DRAFT, revision: Int = 4, preparation: Int = 2) =
            parseEnvelope("""{"type":"attachment.updated","conv":"$conv","data":{"draftId":"$draftId","attachmentId":"$ID","revision":$revision,"state":"error","preparation":{"revision":$preparation,"state":"encoding_required"},"readMode":null,"error":"encoding_required"}}""")!!
        val failed = draft.apply(event())
        assertEquals("encoding_required", failed.documents.single().error)
        assertFalse(failed.canSend)
        assertEquals(draft, draft.apply(event(conv = "B")))
        assertEquals(draft, draft.apply(event(draftId = "other")))
        assertEquals(draft, draft.apply(event(revision = 3)))
        val discarded = draft.copy(documents = listOf(ready.copy(state = "discarded")))
        assertEquals(discarded, discarded.apply(event()))
        assertTrue(draft.copy(documents = emptyList()).apply(event()).documents.isEmpty())
        val newer = draft.copy(documents = listOf(ready.copy(preparation = DocumentPreparation(3, "ready"))))
        assertEquals(newer, newer.apply(event(preparation = 2)))
    }

    @Test
    fun statusCannotRewriteImmutableOriginalMetadataOrRegressRevision() {
        val draft = HostDraft("A", DRAFT, documents = listOf(document()))
        for (bad in listOf(document(revision = 2), document().copy(sha256 = "b".repeat(64)),
            document().copy(name = "different"), document().copy(bytes = 2), document().copy(format = "pdf")))
            assertEquals(draft, draft.withStatus(bad))
        val initial = document().copy(sha256 = null, readMode = null, state = "snapshotting", preparation = DocumentPreparation(0, "pending"))
        assertTrue(draft.copy(documents = listOf(initial)).withStatus(document(revision = 4)).documents.single().ready)
    }

    @Test
    fun unresolvedOperationsAndAnyFailedMemberBlockWholeDraft() {
        val ready = document()
        val draft = HostDraft("A", DRAFT, documents = listOf(ready))
        assertTrue(draft.canSend)
        assertFalse(draft.copy(operations = listOf(HostOperation("entry"))).canSend)
        assertFalse(draft.copy(preparationOperation = HostPreparationOperation(ID, ready.revision, "cp949")).canSend)
        assertFalse(draft.copy(discardOperation = HostDiscardOperation(ID, ready.revision)).canSend)
        assertFalse(draft.copy(error = "device_revoked").canSend)
        assertFalse(draft.copy(documents = listOf(ready, ready.copy(id = "00000000-0000-4000-8000-000000000002", state = "error"))).canSend)
        assertFalse(draft.copy(documents = listOf(ready, ready)).canSend)
    }

    @Test
    fun realHttpClientUsesEnrollmentHeadersExactTokensAndOperationBodies() {
        withHttp { api, replies, seen ->
            replies += 200 to """{"pickerId":"picker-A","rootEntries":[],"currentDirectoryToken":"dir-A","revision":1}""".toByteArray()
            val picker = api.createHostPicker("conv-A", DRAFT)
            replies += 200 to """{"entries":[],"nextCursor":"next-A"}""".toByteArray()
            api.listHostFiles(picker.pickerId, "dir A", "한글", true, "cursor A")
            replies += 202 to """{"attachmentId":"$ID","state":"snapshotting","revision":1}""".toByteArray()
            api.selectHostFile(picker.pickerId, "entry A", DRAFT)
            replies += 200 to "{}".toByteArray()
            api.prepareHostDocument(ID, 3, DRAFT, "cp949")
            replies += 200 to "{}".toByteArray()
            api.discardHostDocument(ID, 4)
            val requests = (1..5).map { seen.remove() }
            assertEquals(listOf("/api/host-file-pickers", "/api/host-file-pickers/picker-A/list",
                "/api/host-file-pickers/picker-A/select", "/api/attachments/$ID/prepare", "/api/attachments/$ID/discard"), requests.map { it.path })
            for (request in requests) {
                assertEquals("POST", request.method)
                assertEquals("Bearer fixture.credential", request.auth)
                assertEquals("zgw_device=fixture.credential", request.cookie)
                assertEquals("zigmini-android/test", request.agent)
                assertEquals("1", request.hostFiles)
            }
            assertEquals("""{"convId":"conv-A","draftId":"$DRAFT"}""", requests[0].body)
            assertEquals("""{"directoryToken":"dir A","query":"한글","showHidden":true,"cursor":"cursor A"}""", requests[1].body)
            assertEquals("""{"entryToken":"entry A","operationId":"$DRAFT"}""", requests[2].body)
            assertEquals("""{"expectedRevision":3,"operationId":"$DRAFT","encoding":"cp949"}""", requests[3].body)
            assertEquals("""{"expectedRevision":4}""", requests[4].body)
        }
    }

    @Test
    fun rawDownloadChecksDigestAndKeepsOriginalBinaryBytesWhileRefusalsStayTyped() {
        withHttp { api, replies, seen ->
            val original = byteArrayOf(0, 1, 0xff.toByte(), 13, 10)
            val sha = MessageDigest.getInstance("SHA-256").digest(original).joinToString("") { "%02x".format(it) }
            replies += 200 to original
            assertTrue(original.contentEquals(api.downloadHostDocument(ID, sha)))
            assertEquals("/api/attachments/$ID/download", seen.remove().path)
            replies += 200 to original
            assertEquals("attachment_digest_mismatch", assertFailsWith<GatewayException> { api.downloadHostDocument(ID, SHA) }.error)
            replies += 403 to """{"error":"device_revoked"}""".toByteArray()
            assertEquals("device_revoked", assertFailsWith<GatewayException> { api.hostDocument(ID) }.error)
            assertFailsWith<IllegalArgumentException> { api.hostDocument("../outside") }
        }
    }
}

private data class SeenHost(val method: String, val path: String, val auth: String?, val cookie: String?, val agent: String?, val hostFiles: String?, val body: String)
private fun withHttp(run: (GatewayApi, LinkedBlockingQueue<Pair<Int, ByteArray>>, LinkedBlockingQueue<SeenHost>) -> Unit) {
    val replies = LinkedBlockingQueue<Pair<Int, ByteArray>>()
    val seen = LinkedBlockingQueue<SeenHost>()
    val server = HttpServer.create(InetSocketAddress("127.0.0.1", 0), 0)
    server.createContext("/") { ex ->
        seen += SeenHost(ex.requestMethod, ex.requestURI.path, ex.requestHeaders.getFirst("Authorization"),
            ex.requestHeaders.getFirst("Cookie"), ex.requestHeaders.getFirst("User-Agent"), ex.requestHeaders.getFirst("X-Zigmini-Host-Files"),
            ex.requestBody.readBytes().toString(Charsets.UTF_8))
        val (code, bytes) = replies.remove()
        ex.responseHeaders.add("Content-Type", "application/octet-stream")
        ex.sendResponseHeaders(code, bytes.size.toLong())
        ex.responseBody.use { it.write(bytes) }
    }
    server.start()
    val api = GatewayApi("http://127.0.0.1:${server.address.port}", { "fixture.credential" }, "zigmini-android/test", legacyCookie = { true })
    try { run(api, replies, seen) } finally { server.stop(0) }
}
