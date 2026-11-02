package dev.zigmini.core

import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonPrimitive
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull
import kotlin.test.assertFalse

class MessageReferenceTest {
    private fun event(seq: Long, type: String, data: String, conv: String = MAIN_CONV) =
        parseEnvelope("""{"seq":$seq,"type":"$type","conv":"$conv","ts":"","data":$data}""")!!

    @Test
    fun textFramesOmitEmptyReferencesAndSendOnlyStoredSequences() {
        assertFalse(parseEnvelope(ClientMessages.text(MAIN_CONV, "body"))!!.obj.containsKey("references"))
        val data = parseEnvelope(ClientMessages.text(MAIN_CONV, "/new", listOf("uploaded.png"), listOf(1L, 7L, 8L, 10L)))!!.obj
        assertEquals(JsonPrimitive("/new"), data["text"])
        assertEquals(JsonArray(listOf(JsonPrimitive("uploaded.png"))), data["images"])
        assertEquals(JsonArray(listOf(1L, 7L, 8L, 10L).map(::JsonPrimitive)), data["references"])
        assertEquals(JsonPrimitive(""), parseEnvelope(ClientMessages.text(MAIN_CONV, "", references = listOf(7L)))!!.obj["text"])
    }

    @Test
    fun onlyFinalMessagesGiveBotIdentityEvenWhenHistoryOrTurnEndsDeltas() {
        val delta = event(10, "message.delta", """{"itemId":"bot","delta":"part"}""")
        val completed = event(11, "turn.completed", "{}")
        val final = event(12, "message.final", """{"itemId":"bot","text":"answer"}""")
        val streaming = ChatState().apply(delta)
        assertNull(streaming.items.single().reference())
        assertNull((streaming.items.single() as ChatItem.Bot).sourceSeq)
        assertNull(streaming.apply(completed).items.single().reference())
        assertNull(ChatState().withHistory(listOf(delta, completed)).items.single().reference())
        val live = streaming.apply(final).items.single() as ChatItem.Bot
        assertEquals(12L, live.sourceSeq)
        assertEquals(MessageReference(12, "assistant", "answer"), live.reference())
        assertEquals(live, ChatState().withHistory(listOf(delta, final, completed)).items.single())
        assertNull(ChatState().apply(event(13, "message.final", """{"text":"  "}""")).items.single().reference())
        assertNull(ChatItem.Bot("legacy", "", "body", false).reference())
        assertNull(ChatItem.User("legacy", "", "body", false).reference())
    }

    @Test
    fun userIdentityImagesAndSentSnapshotsSurviveLiveAndHistory() {
        val frame = event(20, "message.user", """{"text":"my body","images":["own.png"],"references":[{"seq":3,"role":"user","text":"","images":["one.png","two.png"]},{"seq":4,"role":"assistant","text":"stored reply"}]}""")
        val live = ChatState().apply(frame).items.single() as ChatItem.User
        assertEquals(live, ChatState().withHistory(listOf(frame)).items.single())
        assertEquals(20L, live.sourceSeq)
        assertEquals("my body", live.text)
        assertEquals(listOf("own.png"), live.reference()!!.images)
        assertEquals(listOf(3L, 4L), live.references.map { it.seq })
        assertEquals("[이미지 2장]", live.references[0].preview(UiLanguage.KO))
        assertEquals("[2 images]", live.references[0].preview(UiLanguage.EN))
        assertEquals(MessageReference(4, "assistant", "stored reply"), live.references[1])
        val imageOnly = ChatState().apply(event(21, "message.user", """{"text":"","images":["only.png"]}""")).items.single()
        assertEquals("[이미지 1장]", imageOnly.reference()!!.preview(UiLanguage.KO))
        assertEquals("[1 image]", imageOnly.reference()!!.preview)
        assertNull(ChatState().apply(event(22, "message.user", """{"text":""}""")).items.single().reference())
        assertEquals(emptyList(), ChatState().apply(frame.copy(conv = "other")).items)
    }
}
