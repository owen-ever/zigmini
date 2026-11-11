package dev.zigmini.core

import kotlin.test.Test
import kotlin.test.assertTrue
import kotlinx.serialization.json.jsonObject

class HostDocumentsTest {
    @Test
    fun helloAdvertisesHostDocumentsWithoutRemovingExistingIdentity() {
        val hello = GatewayJson.parseToJsonElement(ClientMessages.hello("test")).jsonObject
        val data = hello["data"]!!.jsonObject
        assertTrue(data["capabilities"]?.jsonObject?.get("hostFileAttachments")?.toString() == "1")
        assertTrue(data["client"]?.toString() == "\"android\"")
    }

    @Test
    fun aDocumentOnlyOwnerMessageCanBeReferenced() {
        val message = parseEnvelope("""{"seq":7,"type":"message.user","conv":"main","data":{"text":"","origin":"owner-attachment","attachments":[{"id":"00000000-0000-4000-8000-000000000001","grantId":"10000000-0000-4000-8000-000000000001","name":"note.txt","format":"txt","bytes":1,"sha256":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","readMode":"text"}]}}""")!!
        assertTrue(ChatState().apply(message).items.single().reference() != null)
    }
}
