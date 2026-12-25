package dev.zigmini.core

import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.jsonObject
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

/** Bug 717: the texts that are not confirmed yet, against a gateway that stores one message per submission id. */
class OutboxTest {
    /** The gateway's side of the contract; [receipts] false is a gateway from before bug 717, which ignores the id. */
    private class Gateway(val receipts: Boolean = true) {
        val stored = mutableListOf<String>()
        private val ids = mutableSetOf<String>()

        fun snapshot() = frame("state.snapshot", if (receipts) """{"capabilities":{"textReceipts":1}}""" else """{"omo":"ready"}""", conv = "*")

        /** Takes [text] and returns its receipt, or null from a gateway that sends none. */
        fun take(text: String): Envelope? {
            val data = parseEnvelope(text)!!.obj
            val id = (data["submissionId"] as? JsonPrimitive)?.content
            if (!receipts || id == null || ids.add(id)) stored += (data["text"] as JsonPrimitive).content
            return if (receipts && id != null) frame("input.receipt", """{"submissionId":"$id","state":"stored","messageSeq":${stored.size}}""") else null
        }
    }

    private fun entry(id: String, text: String = id) = OutboxEntry(id, MAIN_CONV, text, emptyList(), emptyList(), null, 1)

    private fun Outbox.with(vararg ids: String) = copy(entries = entries + ids.map { entry(it) })

    /** Everything that may go out now, in order, and the outbox after it. */
    private fun Outbox.flushed(): Pair<List<String>, Outbox> {
        val frames = mutableListOf<String>()
        var outbox = this
        while (true) {
            val next = outbox.nextToSend() ?: return frames to outbox
            frames += outbox.frameOf(next)
            outbox = outbox.sent(next.id)
        }
    }

    private fun idsOf(frames: List<String>) = frames.map { (parseEnvelope(it)!!.obj["submissionId"] as JsonPrimitive).content }

    @Test
    fun aBreakBeforeTheGatewayTookTheTextStoresItOnceAfterTheReconnect() {
        val gateway = Gateway()
        val (lost, before) = Outbox().opened().after(gateway.snapshot()).with("a").flushed()
        assertEquals(listOf("a"), idsOf(lost))
        val (again, after) = before.offline().opened().after(gateway.snapshot()).flushed()
        assertEquals(lost, again)
        val receipt = gateway.take(again.single())!!
        assertEquals(emptyList(), after.after(receipt).entries)
        assertEquals(listOf("a"), gateway.stored)
    }

    @Test
    fun aBreakAfterTheGatewayStoredTheTextDoesNotStoreItTwice() {
        val gateway = Gateway()
        val (first, before) = Outbox().opened().after(gateway.snapshot()).with("a").flushed()
        gateway.take(first.single()) // its receipt is lost with the connection
        val (again, after) = before.offline().opened().after(gateway.snapshot()).flushed()
        assertEquals(emptyList(), after.after(gateway.take(again.single())!!).entries)
        assertEquals(listOf("a"), gateway.stored)
    }

    @Test
    fun threeTextsAcrossABreakKeepTheirOrderAndTheirIds() {
        val gateway = Gateway()
        val (first, before) = Outbox().opened().after(gateway.snapshot()).with("a", "b", "c").flushed()
        assertEquals(listOf("a", "b", "c"), idsOf(first))
        val confirmed = before.after(gateway.take(first[0])!!)
        val (again, _) = confirmed.offline().opened().after(gateway.snapshot()).flushed()
        assertEquals(listOf("b", "c"), idsOf(again))
        again.forEach { gateway.take(it) }
        assertEquals(listOf("a", "b", "c"), gateway.stored)
    }

    @Test
    fun aTextWrittenBeforeTheSnapshotWaitsBehindTheOlderOnes() {
        val gateway = Gateway()
        val opened = Outbox().opened().after(gateway.snapshot()).with("old").flushed().second.offline().opened()
        assertTrue(opened.queues())
        val (early, waiting) = opened.with("new").flushed()
        assertEquals(emptyList(), early)
        assertEquals(listOf("old", "new"), idsOf(waiting.after(gateway.snapshot()).flushed().first))
    }

    @Test
    fun nothingGoesOutTwiceOnOneConnection() {
        val gateway = Gateway()
        val (_, sent) = Outbox().opened().after(gateway.snapshot()).with("a").flushed()
        assertEquals(emptyList(), sent.flushed().first)
        assertEquals(emptyList(), sent.after(gateway.snapshot()).flushed().first)
    }

    @Test
    fun anOlderGatewayGetsTheFramesItAlwaysGotAndNothingTwice() {
        val old = Gateway(receipts = false)
        val (frames, after) = Outbox().opened().with("a").after(old.snapshot()).flushed()
        assertEquals(listOf(ClientMessages.text(MAIN_CONV, "a")), frames)
        assertEquals(emptyList(), after.entries)
        assertFalse(after.queues())
    }

    @Test
    fun aTextTakenByAnEarlierConnectionIsNotResentToAGatewayWithoutReceipts() {
        val (_, sent) = Outbox().opened().after(Gateway().snapshot()).with("a").flushed()
        val downgraded = sent.offline().opened().with("b").after(Gateway(receipts = false).snapshot())
        assertEquals(listOf(OutboxState.Unknown, OutboxState.Sending), downgraded.entries.map { it.state })
        val (frames, after) = downgraded.flushed()
        assertEquals(listOf(ClientMessages.text(MAIN_CONV, "b")), frames)
        assertEquals(listOf("a"), after.entries.map { it.id })
        // even a later gateway with receipts gets it only when the user says so
        val upgraded = after.offline().opened().after(Gateway().snapshot())
        assertEquals(emptyList(), upgraded.flushed().first)
        assertEquals(listOf("a"), idsOf(upgraded.retried("a").flushed().first))
    }

    @Test
    fun aRefusedTextGoesAgainWithItsIdAfterTheWaitingOnesOrLeaves() {
        val gateway = Gateway()
        val (_, sent) = Outbox().opened().after(gateway.snapshot()).with("a", "b").flushed()
        val refused = sent.after(frame("error", """{"message":"invalid_reference","submissionId":"a"}"""))
        assertEquals(listOf(OutboxState.Failed, OutboxState.Sending), refused.entries.map { it.state })
        assertEquals(emptyList(), refused.flushed().first)
        val retried = refused.retried("a")
        assertEquals(listOf("b", "a"), retried.entries.map { it.id })
        assertEquals(listOf("a"), idsOf(retried.flushed().first))
        assertEquals(listOf("b"), refused.removed("a").entries.map { it.id })
    }

    @Test
    fun everyReceiptStateAndTheStoredMessageEndTheWait() {
        val (_, sent) = Outbox().opened().after(Gateway().snapshot()).with("a", "b").flushed()
        for (state in listOf("stored", "done", "held")) {
            assertEquals(listOf("b"), sent.after(frame("input.receipt", """{"submissionId":"a","state":"$state"}""")).entries.map { it.id }, state)
        }
        assertEquals(listOf("a"), sent.after(frame("message.user", """{"text":"b","submissionId":"b"}""")).entries.map { it.id })
    }

    @Test
    fun theFrameCarriesEverythingTheMessageHasAndItsId() {
        val entry = OutboxEntry("s1", MAIN_CONV, "고쳐 줘", listOf("p.jpg"), listOf(MessageReference(7, "user", "앞 글")), SendMode.Ultra, 1)
        val frame = Outbox(receipts = true).frameOf(entry)
        val data = parseEnvelope(frame)!!.obj
        assertEquals(setOf("text", "images", "references", "submissionId", "mode"), data.keys)
        assertEquals(JsonPrimitive("s1"), data["submissionId"])
        assertEquals(JsonArray(listOf(JsonPrimitive("p.jpg"))), data["images"])
        assertEquals(JsonArray(listOf(JsonPrimitive(7L))), data["references"])
        assertEquals(JsonPrimitive("ultra"), data["mode"])
        assertEquals(ClientMessages.text(MAIN_CONV, "고쳐 줘", listOf("p.jpg"), listOf(7L), mode = SendMode.Ultra), Outbox().frameOf(entry))
    }

    @Test
    fun savedTextsGoFirstWithTheirOldIdsAfterTheAppWasClosed() {
        val gateway = Gateway()
        val (first, sent) = Outbox().opened().after(gateway.snapshot()).with("a", "b").flushed()
        gateway.take(first[0]) // stored, but the app closes before the receipt
        val restored = restoredOutbox(sent.encoded())
        assertEquals(listOf("a", "b"), restored.entries.map { it.id })
        assertEquals(emptyList(), restored.flushed().first)
        val (again, waiting) = restored.opened().with("c").after(gateway.snapshot()).flushed()
        assertEquals(listOf("a", "b", "c"), idsOf(again))
        val confirmed = again.fold(waiting) { outbox, frame -> outbox.after(gateway.take(frame)!!) }
        assertEquals(listOf("a", "b", "c"), gateway.stored)
        assertNull(confirmed.encoded())
    }

    @Test
    fun savedTextsAreNotResentToAGatewayWithoutReceipts() {
        val restored = restoredOutbox(Outbox().with("a").encoded()).opened().after(Gateway(receipts = false).snapshot())
        assertEquals(emptyList(), restored.flushed().first)
        assertEquals(listOf(OutboxState.Unknown), restored.entries.map { it.state })
    }

    @Test
    fun aSavedTextKeepsEverythingWithItsState() {
        val document = MessageDocument("d", "g", "note.txt", "txt", 1, "0", "text")
        val entry = OutboxEntry(
            "s1", MAIN_CONV, "줄\n\"따옴표\"", listOf("p.jpg"), listOf(MessageReference(7, "user", "앞 글", listOf("q.jpg"), listOf(document))),
            SendMode.Swarm, 5, OutboxState.Failed, 3,
        )
        val restored = restoredOutbox(Outbox(listOf(entry), 3, receipts = true).encoded())
        assertEquals(Outbox(listOf(entry.copy(sentOn = 0)), 0, waiting = true), restored)
    }

    @Test
    fun afterTheAppWasClosedOnlyATextStillOnItsWayGoesOutByItself() {
        val gateway = Gateway()
        val states = listOf("refused" to OutboxState.Failed, "sending" to OutboxState.Sending, "unknown" to OutboxState.Unknown)
        val closed = Outbox(states.map { (id, state) -> entry(id).copy(state = state) })
        val (frames, open) = restoredOutbox(closed.encoded()).opened().after(gateway.snapshot()).flushed()
        assertEquals(listOf("sending"), idsOf(frames))
        assertEquals(states, open.entries.map { it.id to it.state })
        val retried = restoredOutbox(open.retried("refused").encoded())
        assertEquals(listOf("sending", "unknown", "refused"), retried.entries.map { it.id })
        assertEquals(OutboxState.Sending, retried.entries.last().state)
    }

    @Test
    fun aSavedCopyWithoutAStateIsOnItsWay() {
        val restored = restoredOutbox("""[{"id":"a","conv":"main","text":"a","images":[],"references":[],"createdAt":1}]""")
        assertEquals(listOf(entry("a").copy(sentOn = 0)), restored.entries)
    }

    @Test
    fun aBrokenSavedCopyIsDroppedAndItsReadableTextsStay() {
        for (broken in listOf(null, "", "{", "{}", "null", "[1,{\"id\":\"x\"}]")) assertEquals(Outbox(), restoredOutbox(broken), broken)
        val saved = Outbox().with("a", "b").encoded()!!
        assertEquals(listOf("a", "b"), restoredOutbox(saved.replaceFirst("[", "[7,")).entries.map { it.id })
    }

    @Test
    fun onlyAChatSocketDeclaresTextReceipts() {
        val declared = GatewayJson.parseToJsonElement(ClientMessages.hello("test")).jsonObject["data"]!!.jsonObject["capabilities"]!!.jsonObject
        assertEquals("1", declared["textReceipts"].toString())
        assertFalse(ClientMessages.hello("test", notifyOnly = true).contains("textReceipts"))
    }

    private companion object {
        fun frame(type: String, data: String, conv: String = MAIN_CONV) = parseEnvelope("""{"type":"$type","conv":"$conv","data":$data}""")!!
    }
}
