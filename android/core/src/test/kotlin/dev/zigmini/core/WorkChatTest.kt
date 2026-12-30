package dev.zigmini.core

import kotlinx.serialization.json.jsonObject
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertSame
import kotlin.test.assertTrue

private typealias Chat = WorkChatState<String>

private fun chatAt(second: Int) = "2026-01-01T00:00:%02d.000Z".format(second)
private const val CHAT_SENT_AT = "2026-01-01T00:01:00.000Z"

private fun userRow(n: Int, second: Int, messageId: String? = null, text: String = "text $n") =
    """{"id":"command-$n","at":"${chatAt(second)}","type":"user","text":"$text","delivery":"waiting"${messageId?.let { ""","messageId":"$it"""" }.orEmpty()}}"""

private fun answerRow(itemId: String, second: Int) = """{"id":"entry-$itemId","at":"${chatAt(second)}","type":"answer","itemId":"$itemId","text":"Done."}"""

private fun toolRow(second: Int, status: String) = """{"id":"call-1","at":"${chatAt(second)}","type":"tool","name":"read","summary":"a file","status":"$status"}"""

private fun workJson(
    id: String = "a", state: String = "running", ended: Boolean = false, answering: Boolean = false, canWrite: Boolean = true, refusal: String? = null,
) = """{"id":"$id","title":"Fixture","state":"$state","stateNote":null,"ended":$ended,"answering":$answering,"canWrite":$canWrite,
    "refusal":${refusal?.let { "\"$it\"" }},"clearable":$ended,"updatedAt":"${chatAt(0)}"}"""

private fun chatFrame(type: String, data: String, id: String = "a") = parseEnvelope("""{"type":"work.chat.$type","conv":"work:$id","ts":"$CHAT_SENT_AT","data":$data}""")!!

private fun Chat.page(vararg rows: String, before: String? = null, live: String? = null, work: String? = null, id: String = "a") = accepted(
    chatFrame("page", """{"workId":"$id","rows":[${rows.joinToString()}],"before":${before?.let { "\"$it\"" }},"live":$live,"work":${work ?: workJson(id)}}""", id),
)

private fun Chat.row(row: String) = accepted(chatFrame("row", """{"row":$row}"""))
private fun Chat.delta(itemId: String, delta: String) = accepted(chatFrame("delta", """{"itemId":"$itemId","delta":"$delta"}"""))
private fun Chat.told(work: String) = accepted(chatFrame("work", """{"work":$work}"""))
private fun Chat.say(text: String, id: String, reopen: Boolean = false) = drafted(WorkDraft(text)).sent(id, CHAT_SENT_AT, reopen)
private fun Chat.ids() = rows.map { it.id }
private fun Chat.waitingIds() = waiting.map { it.id }

private fun openChat(vararg rows: String, work: String? = null, before: String? = null) = Chat().opened("a").page(*rows, work = work, before = before)

private fun pageOf(vararg rows: String) = workChatPageOf(GatewayJson.parseToJsonElement("""{"rows":[${rows.joinToString()}],"before":null}"""))!!

class WorkChatTest {
    @Test fun onlyABooleanTrueOfTheSnapshotOffersWorkChat() {
        fun offered(data: String) = workChatOffered(GatewayJson.parseToJsonElement(data))
        assertTrue(offered("""{"workChat":true}"""))
        for (data in listOf("{}", """{"workChat":false}""", """{"workChat":"true"}""", """{"workChat":1}""", """{"workChat":null}""", "[]")) assertFalse(offered(data), data)
    }

    @Test fun everyKindOfRowIsRead() {
        val at = chatAt(1)
        fun read(body: String) = workChatRowOf(GatewayJson.parseToJsonElement("""{"id":"r","at":"$at",$body}"""))
        assertEquals(
            WorkChatRow.User("r", at, "go", listOf("a.png"), WorkDelivery.Refused, "m"),
            read(""""type":"user","text":"go","images":["a.png",2],"delivery":"refused","messageId":"m""""),
        )
        assertEquals(WorkChatRow.User("r", at, "go", emptyList(), WorkDelivery.Unknown, null), read(""""type":"user","text":"go","delivery":"later""""))
        assertEquals(WorkChatRow.Instruction("r", at, "do"), read(""""type":"instruction","text":"do""""))
        assertEquals(WorkChatRow.Answer("r", at, "i", "yes", true), read(""""type":"answer","itemId":"i","text":"yes","ends":true"""))
        assertEquals(WorkChatRow.Answer("r", at, "r", "yes", false), read(""""type":"answer","text":"yes""""))
        assertEquals(
            WorkChatRow.Tool("r", at, "bash", "ls", WorkToolStatus.Completed, "a\nb", 2),
            read(""""type":"tool","name":"bash","summary":"ls","status":"completed","output":"a\nb","lines":2"""),
        )
        assertEquals(WorkChatRow.Tool("r", at, "bash", "", WorkToolStatus.Failed, null, null), read(""""type":"tool","name":"bash","status":"failed","output":" """"))
        assertEquals(WorkChatRow.Note("r", at, WorkNoteKind.Compacted, null), read(""""type":"note","note":"compacted""""))
        assertEquals(WorkChatRow.Note("r", at, WorkNoteKind.Error, "boom"), read(""""type":"note","note":"error","text":"boom""""))
    }

    @Test fun anUnknownOrMalformedRowIsLeftOut() {
        val at = chatAt(1)
        val bad = listOf(
            """{"id":"x","at":"$at","type":"thought","text":"t"}""", """{"at":"$at","type":"instruction","text":"t"}""", """{"id":"x","type":"instruction","text":"t"}""",
            """{"id":"x","at":"yesterday","type":"instruction","text":"t"}""", """{"id":"x","at":"$at","type":"user"}""", """{"id":"x","at":"$at","type":"instruction","text":5}""",
            """{"id":"x","at":"$at","type":"answer"}""", """{"id":"x","at":"$at","type":"tool","status":"completed"}""",
            """{"id":"x","at":"$at","type":"tool","name":"bash","status":"paused"}""", """{"id":"x","at":"$at","type":"note","note":"other"}""", "7",
        )
        assertEquals(listOf("command-1"), pageOf(*bad.toTypedArray(), userRow(1, 1)).rows.map { it.id })
        val shown = openChat(userRow(1, 1))
        for (row in bad) assertEquals(shown, shown.row(row), row)
    }

    @Test fun theWorkIsReadAndAPageWithoutItOrItsRowsChangesNothing() {
        val told = openChat(work = """{"id":"a","title":"T","state":"dreaming","stateNote":" "}""").work
        assertEquals(WorkChatWork("a", "T", WorkItemState.Unknown, null, false, false, false, null, false, ""), told)
        assertEquals(WorkItemState.WaitingInput, openChat(work = workJson(state = "waiting_input")).work?.state)
        val shown = openChat(userRow(1, 1))
        for (data in listOf("""{"rows":[]}""", """{"rows":[],"work":{"title":"T"}}""", """{"work":${workJson()}}""")) assertEquals(shown, shown.accepted(chatFrame("page", data)), data)
        assertEquals(shown, shown.told("""{"id":"a"}"""))
    }

    @Test fun theOpenAndCloseFramesNameTheWork() {
        assertEquals("""{"type":"work.chat.open","data":{"workId":"a"}}""", workChatOpenFrame("a"))
        assertEquals("""{"type":"work.chat.close","data":{"workId":"a"}}""", workChatCloseFrame("a"))
    }

    @Test fun aFrameOfAnotherWorkAndOneAfterTheCloseChangeNothing() {
        val shown = openChat(userRow(1, 1))
        assertSame(shown, shown.page(userRow(9, 9), id = "b"))
        val closed = shown.closed()
        assertEquals(Chat(), closed)
        assertSame(closed, closed.row(userRow(2, 2)))
        assertSame(closed, closed.delta("x", "late"))
        assertSame(closed, closed.page(userRow(1, 1)))
    }

    @Test fun anotherWorkStartsEmptyAndTheSameOneKeepsItsRowsUntilTheNewPage() {
        val asked = openChat(userRow(1, 1), before = "c", work = workJson(answering = true)).delta("x", "half").olderAsked().stopAsked("s", WorkStopKind.Answer)
        val again = asked.opened("a")
        assertEquals(listOf("command-1"), again.ids())
        assertEquals("half", again.live?.text)
        assertNull(again.asked)
        assertEquals(Chat().opened("b"), asked.opened("b"))
    }

    @Test fun aPageReplacesTheRowsAndTheTextsThatNowHaveOne() {
        val sent = openChat(userRow(1, 1)).say("first", "m1").say("second", "m2")
        val paged = sent.opened("a").page(userRow(2, 2, messageId = "m1"), before = "c2")
        assertEquals(listOf("command-2"), paged.ids())
        assertEquals("c2", paged.before)
        assertEquals(listOf("m2"), paged.waitingIds())
        assertEquals(emptyList(), paged.row(userRow(3, 3, messageId = "m2")).waitingIds())
        assertEquals(listOf("m2"), paged.row(userRow(3, 3)).waitingIds())
    }

    @Test fun aRowThatOvertookThePageWinsOverThePagesCopyAndOnlyUntilThatPage() {
        val early = Chat().opened("a").row(toolRow(2, "completed")).row(answerRow("x", 3))
        val paged = early.page(userRow(1, 1), toolRow(2, "inProgress"), live = """{"itemId":"x","text":"Don"}""")
        assertEquals(listOf("command-1", "call-1", "entry-x"), paged.ids())
        assertEquals(WorkToolStatus.Completed, (paged.rows[1] as WorkChatRow.Tool).status)
        assertNull(paged.live)
        assertEquals(listOf("command-1"), paged.page(userRow(1, 1)).ids())
    }

    @Test fun aKnownRowIsReplacedInItsPlaceAndANewOneLandsByTime() {
        val replaced = openChat(userRow(1, 1), toolRow(3, "inProgress"), userRow(3, 5)).row(toolRow(9, "completed"))
        assertEquals(listOf("command-1", "call-1", "command-3"), replaced.ids())
        assertEquals(chatAt(9), replaced.rows[1].at)
        val placed = openChat(userRow(1, 1), userRow(3, 5)).row(userRow(4, 6)).row(userRow(2, 5)).row(userRow(5, 0))
        assertEquals(listOf("command-5", "command-1", "command-3", "command-2", "command-4"), placed.ids())
    }

    @Test fun deltasGrowTheLiveAnswerUntilItsRowAndNotAfterIt() {
        val writing = openChat().delta("x", "Hel").delta("x", "lo").row(userRow(1, 1))
        assertEquals(WorkChatLive("x", "Hello", CHAT_SENT_AT), writing.live)
        val done = writing.row(answerRow("x", 2))
        assertNull(done.live)
        assertSame(done, done.delta("x", "."))
        assertEquals(WorkChatLive("y", "Next", CHAT_SENT_AT), done.delta("y", "Next").live)
        assertEquals(WorkChatLive("y", "New", CHAT_SENT_AT), writing.delta("y", "New").live)
    }

    @Test fun aPageSetsTheLiveTextUnlessItAlsoHoldsTheFinishedAnswer() {
        val half = """{"itemId":"x","text":"Hello"}"""
        val joined = Chat().opened("a").delta("x", "lo").page(live = half).delta("x", " you")
        assertEquals("Hello you", joined.live?.text)
        assertNull(Chat().opened("a").page(answerRow("x", 1), live = half).live)
    }

    @Test fun olderRowsAreAskedOneAtATimeAndGoBeforeTheOthersWithoutDoubles() {
        val empty = Chat().opened("a")
        assertSame(empty, empty.olderAsked())
        val shown = openChat(userRow(3, 3), userRow(4, 4), before = "c3")
        val asked = shown.olderAsked()
        assertEquals("c3", asked.asked)
        assertSame(asked, asked.olderAsked())
        val failed = asked.olderAnswered("a", "c3", null)
        assertEquals(shown, failed)
        val older = pageOf(userRow(1, 1), userRow(3, 3, text = "old copy")).copy(before = "c1")
        val more = asked.olderAnswered("a", "c3", older)
        assertEquals(listOf("command-1", "command-3", "command-4"), more.ids())
        assertEquals("text 3", (more.rows[1] as WorkChatRow.User).text)
        assertEquals("c1", more.before)
        assertNull(more.asked)
        val last = more.olderAsked().olderAnswered("a", "c1", pageOf())
        assertSame(last, last.olderAsked())
    }

    @Test fun olderRowsThatANewPageOrAnotherWorkOvertookAreDropped() {
        val asked = openChat(userRow(3, 3), before = "c3").olderAsked()
        val stale = pageOf(userRow(2, 2))
        val renewed = asked.opened("a").page(userRow(8, 8), before = "c8").olderAsked()
        assertSame(renewed, renewed.olderAnswered("a", "c3", stale))
        val other = asked.opened("b").page(before = "c3", id = "b").olderAsked()
        assertSame(other, other.olderAnswered("a", "c3", stale))
    }

    @Test fun aSentDraftBecomesAWaitingTextOfItsWorkAndEachWorkKeepsItsDraft() {
        val written = openChat().drafted(WorkDraft(" go on ", listOf("photo")))
        val sent = written.sent("m1", CHAT_SENT_AT, false)
        assertEquals(listOf(WorkMessage("m1", "a", CHAT_SENT_AT, "go on", listOf("photo"), false)), sent.waiting)
        assertEquals(WorkDelivery.Sending, sent.waiting.single().delivery)
        assertTrue(sent.draft.empty)
        val other = sent.drafted(WorkDraft("for a")).closed().opened("b")
        assertTrue(other.draft.empty)
        assertEquals(emptyList(), other.waiting)
        val back = other.drafted(WorkDraft("for b")).opened("a")
        assertEquals("for a", back.draft.text)
        assertEquals(listOf("m1"), back.waitingIds())
        assertEquals("for b", back.opened("b").draft.text)
        assertEquals(Chat(), Chat().drafted(WorkDraft("nowhere")))
    }

    @Test fun nothingIsSentBeforeThePageWhenEmptyOrToAWorkThatCannotBeWritten() {
        val loading = Chat().opened("a").drafted(WorkDraft("wait"))
        assertSame(loading, loading.sent("m", CHAT_SENT_AT, false))
        val closed = loading.page(work = workJson(ended = true, canWrite = false, refusal = "folder_missing"))
        assertSame(closed, closed.sent("m", CHAT_SENT_AT, true))
        assertEquals("folder_missing", closed.work?.refusal)
        assertFalse(closed.canReopen)
        val blank = openChat().drafted(WorkDraft(" \n"))
        assertSame(blank, blank.sent("m", CHAT_SENT_AT, false))
        assertEquals(listOf("m"), openChat().drafted(WorkDraft(photos = listOf("photo"))).sent("m", CHAT_SENT_AT, false).waitingIds())
    }

    @Test fun onlyAnEndedWorkIsReopened() {
        val ended = openChat(work = workJson(ended = true))
        assertTrue(ended.canReopen)
        assertFalse(ended.canStopWork)
        assertTrue(ended.say("more", "m", reopen = true).waiting.single().reopen)
        assertFalse(ended.say("a question", "m").waiting.single().reopen)
        val open = openChat()
        assertFalse(open.canReopen)
        assertFalse(open.say("more", "m", reopen = true).waiting.single().reopen)
    }

    @Test fun theAnswerOfTheGatewayIsReadByItsStatusAndError() {
        fun result(status: Int, body: String) = workSendResultOf(status, GatewayJson.parseToJsonElement(body))
        for (delivery in listOf(WorkDelivery.Waiting, WorkDelivery.Sent, WorkDelivery.Refused, WorkDelivery.Unknown)) {
            assertEquals(WorkSendResult.Taken(delivery), result(200, """{"delivery":"${delivery.name.lowercase()}"}"""))
        }
        assertEquals(WorkSendResult.Taken(WorkDelivery.Unknown), workSendResultOf(200, null))
        val held = GatewayJson.parseToJsonElement("""{"id":"h"}""")
        assertEquals(WorkSendResult.Failed(WorkSendFailure.Held, held.jsonObject), result(422, """{"held":{"id":"h"}}"""))
        assertEquals(WorkSendResult.Failed(WorkSendFailure.FolderMissing), result(409, """{"error":"folder_missing"}"""))
        assertEquals(WorkSendResult.Failed(WorkSendFailure.Error), result(409, """{"error":"held_conflict"}"""))
        assertEquals(WorkSendResult.Failed(WorkSendFailure.Error), workSendResultOf(500, null))
    }

    @Test fun aFailedTextStaysRetriesWithItsIdAndCanBeDiscardedFromAnyWork() {
        val sent = openChat().say("keep me", "m1").say("other", "m2")
        val away = sent.opened("b").answered("m1", WorkSendResult.Failed(WorkSendFailure.Network)).answered("m2", WorkSendResult.Taken(WorkDelivery.Sent))
        val back = away.opened("a")
        assertEquals(listOf(WorkSendFailure.Network, null), back.waiting.map { it.failure })
        assertEquals(listOf(WorkDelivery.Sending, WorkDelivery.Sent), back.waiting.map { it.delivery })
        assertEquals(sent.waiting.first(), back.retried("m1").waiting.first())
        assertEquals(listOf("m2"), back.discarded("m1").waitingIds())
        val taken = back.page(userRow(1, 1, messageId = "m1"))
        assertEquals(listOf("m2"), taken.waitingIds())
        assertEquals(taken, taken.answered("m1", WorkSendResult.Taken(WorkDelivery.Waiting)))
    }

    @Test fun aStopIsOfferedOnceAndARefusedOneComesBack() {
        val answering = openChat(work = workJson(answering = true))
        assertTrue(answering.canStopAnswer && answering.canStopWork)
        val asked = answering.stopAsked("s1", WorkStopKind.Answer)
        assertEquals(WorkStop("s1", WorkStopKind.Answer), asked.stopping)
        assertFalse(asked.canStopAnswer)
        assertTrue(asked.canStopWork)
        assertSame(asked, asked.stopAsked("s2", WorkStopKind.Answer))
        assertSame(asked, asked.stopAnswered("old", false))
        assertTrue(asked.stopAnswered("s1", false).canStopAnswer)
        val bigger = asked.stopAsked("s3", WorkStopKind.Work)
        assertFalse(bigger.canStopWork)
        assertSame(bigger, bigger.stopAnswered("s1", false))
        assertSame(bigger, bigger.stopAsked("s4", WorkStopKind.Work))
        val idle = openChat()
        assertSame(idle, idle.stopAsked("s", WorkStopKind.Answer))
    }

    @Test fun aTakenStopStaysUntilTheWorkSaysThatItIsOver() {
        val answering = openChat(work = workJson(answering = true))
        val answer = answering.stopAsked("s1", WorkStopKind.Answer).stopAnswered("s1", true)
        assertEquals(true, answer.told(workJson(answering = true)).stopping?.taken)
        assertNull(answer.told(workJson()).stopping)
        val work = answering.stopAsked("s2", WorkStopKind.Work).stopAnswered("s2", true)
        assertEquals("s2", work.told(workJson()).stopping?.id)
        assertNull(work.told(workJson(ended = true)).stopping)
    }

    @Test fun aNewPageKeepsAStopWithoutAnAnswerAndOffersATakenOneAgain() {
        val answering = workJson(answering = true)
        val asked = openChat(work = answering).stopAsked("s", WorkStopKind.Answer)
        val waiting = asked.opened("a").page(work = answering)
        assertEquals("s", waiting.stopping?.id)
        assertTrue(waiting.stopAnswered("s", true).opened("a").page(work = answering).canStopAnswer)
    }

    @Test fun aWorkThatWaitsForAnAnswerToItsQuestionIsNotAnsweringUntilTextComes() {
        val asking = openChat(work = workJson(state = "waiting_input", answering = true))
        assertFalse(asking.answering)
        assertFalse(asking.canStopAnswer)
        assertTrue(asking.delta("x", "One ").answering)
        assertTrue(asking.told(workJson(answering = true)).answering)
        assertFalse(asking.told(workJson()).answering)
    }
}
