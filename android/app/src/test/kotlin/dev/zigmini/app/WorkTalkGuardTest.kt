package dev.zigmini.app

import dev.zigmini.app.ui.TalkItem
import dev.zigmini.app.ui.joinsReply
import dev.zigmini.app.ui.talkItems
import dev.zigmini.core.DecisionInfo
import dev.zigmini.core.Envelope
import dev.zigmini.core.GatewayJson
import dev.zigmini.core.WorkChatLive
import dev.zigmini.core.WorkChatPage
import dev.zigmini.core.WorkChatRow
import dev.zigmini.core.WorkChatState
import dev.zigmini.core.WorkChatWork
import dev.zigmini.core.WorkDelivery
import dev.zigmini.core.WorkDraft
import dev.zigmini.core.WorkItemState
import dev.zigmini.core.WorkMessage
import dev.zigmini.core.WorkNoteKind
import dev.zigmini.core.WorkSendFailure
import dev.zigmini.core.WorkSendResult
import dev.zigmini.core.WorkStop
import dev.zigmini.core.WorkStopKind
import dev.zigmini.core.WorkToolStatus
import dev.zigmini.core.parseEnvelope
import kotlinx.serialization.json.jsonObject
import org.junit.Assert.assertEquals
import org.junit.Test
import org.objectweb.asm.ClassReader
import org.objectweb.asm.tree.ClassNode
import org.objectweb.asm.tree.LdcInsnNode
import org.objectweb.asm.tree.MethodInsnNode
import java.lang.reflect.InvocationTargetException

private fun invoke(type: Class<*>, on: Any?, name: String, args: Array<out Any?>): Any? {
    val method = type.declaredMethods.single { it.name == name && !it.isSynthetic }.also { it.isAccessible = true }
    return try { method.invoke(on, *args) } catch (e: InvocationTargetException) { throw e.targetException }
}

/** A [WorkChatState] behind its name only, so that the guards read the shipped class and a code mutant of it in a loader of its own alike. */
internal data class TalkState(private val state: Any) {
    operator fun get(value: String): Any? = invoke(state.javaClass, state, "get" + value.replaceFirstChar { it.uppercase() }, emptyArray())
    fun then(name: String, vararg args: Any?) = TalkState(invoke(state.javaClass, state, name, args)!!)

    fun opened(id: String) = then("opened", id)
    fun page(vararg rows: String, before: String? = null, live: String = "null", work: String = told(), id: String = "a") = then(
        "accepted", frame("page", """{"rows":[${rows.joinToString()}],"before":${before?.let { "\"$it\"" }},"live":$live,"work":$work}""", id),
    )
    fun row(row: String) = then("accepted", frame("row", """{"row":$row}"""))
    fun delta(item: String, text: String, ts: String = at(58)) = then("accepted", frame("delta", """{"itemId":"$item","delta":"$text"}""", ts = ts))
    fun work(work: String) = then("accepted", frame("work", """{"work":$work}"""))
    fun say(text: String, id: String, reopen: Boolean = false) = then("drafted", WorkDraft<String>(text)).then("sent", id, at(59), reopen)

    @Suppress("UNCHECKED_CAST") val rows get() = this["rows"] as List<WorkChatRow>
    @Suppress("UNCHECKED_CAST") val waiting get() = this["waiting"] as List<WorkMessage<String>>
    val ids get() = rows.map { it.id }
    val live get() = this["live"] as WorkChatLive?
    val draft get() = (this["draft"] as WorkDraft<*>).text
    val offers get() = listOf("answering", "canWrite", "canStopAnswer", "canStopWork", "canReopen").filter { this[it] == true }

    companion object {
        fun of(type: Class<*>) = TalkState(type.getDeclaredConstructor().newInstance())
    }
}

private fun at(second: Int) = "2026-01-01T00:00:%02d.000Z".format(second)

private fun frame(type: String, data: String, id: String = "a", ts: String = at(58)): Envelope = parseEnvelope("""{"type":"work.chat.$type","conv":"work:$id","ts":"$ts","data":$data}""")!!

private fun user(n: Int, second: Int, messageId: String? = null) =
    """{"id":"u$n","at":"${at(second)}","type":"user","text":"text $n","delivery":"sent"${messageId?.let { ""","messageId":"$it"""" }.orEmpty()}}"""

private fun answer(item: String, second: Int) = """{"id":"entry-$item","at":"${at(second)}","type":"answer","itemId":"$item","text":"Done."}"""

private fun step(second: Int, status: String) = """{"id":"step","at":"${at(second)}","type":"tool","name":"read","summary":"a file","status":"$status"}"""

private fun told(state: String = "running", ended: Boolean = false, answering: Boolean = false, canWrite: Boolean = true, id: String = "a") =
    """{"id":"$id","title":"T","state":"$state","ended":$ended,"answering":$answering,"canWrite":$canWrite,"clearable":$ended,"updatedAt":"${at(0)}"}"""

private fun pageOf(vararg rows: String, before: String? = null) =
    WorkChatPage(rows.map { WorkChatRow.Instruction(it, at(1), it) }, before)

/** Mutation guard 1: a row takes the place of the one it renews, a new one goes where its time says, and one that overtook the page is not lost. */
internal fun guardRowsOfTheConversation(none: TalkState) {
    val open = none.opened("a")
    val early = open.row(step(2, "completed")).row(answer("x", 3)).page(user(1, 1), step(2, "inProgress"), live = """{"itemId":"x","text":"Don"}""", before = "c")
    assertEquals(listOf("u1", "step", "entry-x"), early.ids)
    assertEquals(WorkToolStatus.Completed, (early.rows[1] as WorkChatRow.Tool).status)
    assertEquals("c", early["before"])
    assertEquals(null, early.live)
    val again = early.page(user(1, 1))
    assertEquals("the next page is the whole truth", listOf("u1"), again.ids)
    assertEquals(null, again["before"])
    assertEquals("a row between a new opening and its page", listOf("u1", "u9"), again.opened("a").row(user(9, 9)).page(user(1, 1)).ids)

    val three = open.page(step(1, "inProgress"), user(1, 3), user(2, 5))
    assertEquals(listOf("step", "u1", "u2"), three.row(step(9, "completed")).ids)
    assertEquals(at(9), three.row(step(9, "completed")).rows[0].at)
    assertEquals(listOf("u3", "step", "u1", "u2"), three.row(user(3, 0)).ids)
    assertEquals(listOf("step", "u1", "u3", "u2"), three.row(user(3, 3)).ids)
    assertEquals(listOf("step", "u1", "u2", "u3"), three.row(user(3, 6)).ids)
    for (bad in listOf("""{"rows":[]}""", """{"work":${told()}}""")) assertEquals(bad, three, three.then("accepted", frame("page", bad)))
    for (type in listOf("row", "work", "delta", "other")) assertEquals(type, three, three.then("accepted", frame(type, "{}")))
    assertEquals("a delta without its text", three, three.then("accepted", frame("delta", """{"itemId":"x"}""")))
}

/** Mutation guard 2: the pieces of an answer grow until its row is there and never after it. */
internal fun guardLiveAnswer(none: TalkState) {
    val writing = none.opened("a").page().delta("x", "Hel").delta("x", "lo")
    assertEquals(WorkChatLive("x", "Hello", at(58)), writing.live)
    assertEquals("a row of its own keeps it", writing.live, writing.row(user(1, 1)).row(answer("w", 2)).live)
    assertEquals(WorkChatLive("y", "New", at(58)), writing.delta("y", "New").live)
    val done = writing.row(answer("x", 2))
    assertEquals(null, done.live)
    assertEquals(done, done.delta("x", "late"))
    val half = """{"itemId":"x","text":"Hello"}"""
    assertEquals(WorkChatLive("x", "Hello you", at(58)), none.opened("a").delta("x", "lo").page(live = half).delta("x", " you").live)
    assertEquals(null, none.opened("a").page(answer("x", 1), live = half).live)
    assertEquals("the new page says that nothing is written", null, writing.page().live)
}

/** Mutation guard 13 (improvement 936): an answer keeps the time it began with when it is done, behind what the user wrote meanwhile, until another work is opened. */
internal fun guardBeginOfAnAnswer(none: TalkState) {
    val writing = none.opened("a").page().delta("x", "Hel", at(20)).delta("x", "lo", at(40))
    assertEquals(at(20), writing.live?.at)
    fun TalkState.times() = rows.map { it.id to it.at }
    val done = writing.row(user(1, 30)).row(answer("x", 50))
    val kept = listOf("u1" to at(30), "entry-x" to at(20))
    assertEquals(kept, done.times())
    assertEquals("the same row again", kept, done.row(answer("x", 50)).times())
    assertEquals("an answer that was not seen being written", kept + ("entry-w" to at(55)), done.row(answer("w", 55)).times())
    assertEquals("the page after a lost connection", kept, done.page(user(1, 30), answer("x", 50)).times())
    assertEquals("a page says the text, not when it began", at(20), writing.page(live = """{"itemId":"x","text":"Hello"}""").live?.at)
    assertEquals(listOf("entry-x" to at(50)), done.opened("b").opened("a").page(answer("x", 50)).times())
}

/** Mutation guard 3: older rows are asked for once, go before the others without doubles, and an answer that was overtaken is dropped. */
internal fun guardOlderRows(none: TalkState) {
    val open = none.opened("a").page(user(3, 3), user(4, 4), before = "c3")
    val asked = open.then("olderAsked")
    assertEquals("c3", asked["asked"])
    assertEquals(asked, asked.then("olderAsked"))
    assertEquals(open, asked.then("olderAnswered", "a", "c3", null))
    val more = asked.then("olderAnswered", "a", "c3", pageOf("first", "u3", before = "c1"))
    assertEquals(listOf("first", "u3", "u4"), more.ids)
    assertEquals("the row that is there is the newer one", at(3), more.rows[1].at)
    assertEquals(listOf("c1", null), listOf(more["before"], more["asked"]))
    val all = more.then("olderAsked").then("olderAnswered", "a", "c1", pageOf())
    assertEquals(null, all["before"])
    assertEquals(all, all.then("olderAsked"))
    assertEquals("another place", asked, asked.then("olderAnswered", "a", "c9", pageOf("x")))
    assertEquals("another work", asked, asked.then("olderAnswered", "b", "c3", pageOf("x")))
    for (renewed in listOf(asked.opened("a"), asked.page(before = "c3"))) assertEquals("nothing is asked any more", null, renewed["asked"])
}

/** Mutation guard 4: a text leaves its draft, waits under the rows of its own work until its row is there, and a failed one goes again with its id. */
internal fun guardTextsOnTheirWay(none: TalkState) {
    val open = none.opened("a").page()
    val sent = open.say(" go on ", "m1")
    assertEquals(listOf(WorkMessage<String>("m1", "a", at(59), "go on", emptyList(), false)), sent.waiting)
    assertEquals("", sent.draft)
    val two = sent.say("more", "m2")
    val failed = two.opened("b").then("answered", "m1", WorkSendResult.Failed(WorkSendFailure.Network)).then("answered", "m2", WorkSendResult.Taken(WorkDelivery.Waiting))
    assertEquals(emptyList<Any>(), failed.waiting)
    val back = failed.opened("a")
    assertEquals(listOf(WorkSendFailure.Network to WorkDelivery.Sending, null to WorkDelivery.Waiting), back.waiting.map { it.failure to it.delivery })
    assertEquals(two.waiting[0], back.then("retried", "m1").waiting[0])
    assertEquals(listOf("m2"), back.then("discarded", "m1").waiting.map { it.id })
    assertEquals(listOf("m2"), two.row(user(1, 1, messageId = "m1")).waiting.map { it.id })
    assertEquals(listOf("m1"), two.page(user(1, 1, messageId = "m2")).waiting.map { it.id })
    assertEquals(listOf("m1", "m2"), two.row(user(1, 1)).waiting.map { it.id })

    val drafts = open.then("drafted", WorkDraft<String>("for a")).opened("b").then("drafted", WorkDraft<String>("for b"))
    assertEquals(listOf("for b", "for a"), listOf(drafts.draft, drafts.then("closed").opened("a").draft))
    assertEquals(none, none.then("drafted", WorkDraft<String>("nowhere")))
    val ended = none.opened("a").page(work = told("completed", ended = true))
    assertEquals(listOf(true, false, false), listOf(ended.say("x", "m", true), ended.say("x", "m"), open.say("x", "m", true)).map { it.waiting.single().reopen })
    val before = none.opened("a").then("drafted", WorkDraft<String>("wait"))
    for (closed in listOf(before, before.page(work = told(canWrite = false)), open.then("drafted", WorkDraft<String>(" \n")))) {
        assertEquals("nothing goes out", closed, closed.then("sent", "m", at(59), false))
    }
}

/** Mutation guard 5: a stop is asked for once, a refused one comes back, and a taken one stays until the work says that it is over. */
internal fun guardStops(none: TalkState) {
    val busy = none.opened("a").page(work = told(answering = true))
    val answer = busy.then("stopAsked", "s1", WorkStopKind.Answer)
    assertEquals(WorkStop("s1", WorkStopKind.Answer), answer["stopping"])
    assertEquals(answer, answer.then("stopAsked", "s2", WorkStopKind.Answer))
    assertEquals(answer, answer.then("stopAnswered", "old", false))
    assertEquals(busy, answer.then("stopAnswered", "s1", false))
    val taken = answer.then("stopAnswered", "s1", true)
    assertEquals(WorkStop("s1", WorkStopKind.Answer, taken = true), taken["stopping"])
    assertEquals(taken["stopping"], taken.work(told(answering = true))["stopping"])
    assertEquals(null, taken.work(told())["stopping"])
    val whole = answer.then("stopAsked", "s3", WorkStopKind.Work)
    assertEquals("s3", (whole["stopping"] as WorkStop).id)
    assertEquals(whole["stopping"], whole.work(told())["stopping"])
    assertEquals(null, whole.work(told("cancelled", ended = true))["stopping"])
    val page = told(answering = true)
    assertEquals("a stop without an answer stays over a new page", answer["stopping"], answer.page(work = page)["stopping"])
    assertEquals("a taken one that changed nothing may be asked for again", null, taken.page(work = page)["stopping"])
}

/** Mutation guard 6: what the conversation offers is what the gateway would take. */
internal fun guardOffers(none: TalkState) {
    val open = none.opened("a")
    fun offers(work: String) = open.page(work = work).offers
    assertEquals(emptyList<String>(), open.offers)
    assertEquals(listOf("canWrite", "canStopWork"), offers(told()))
    assertEquals(listOf("answering", "canWrite", "canStopAnswer", "canStopWork"), offers(told(answering = true)))
    assertEquals(listOf("canStopWork"), offers(told(canWrite = false)))
    assertEquals(listOf("canWrite", "canReopen"), offers(told("completed", ended = true)))
    assertEquals(emptyList<String>(), offers(told("completed", ended = true, canWrite = false)))
    val asking = open.page(work = told("waiting_input", answering = true))
    assertEquals("its question waits for the user", listOf("canWrite", "canStopWork"), asking.offers)
    assertEquals(listOf("answering", "canWrite", "canStopAnswer", "canStopWork"), asking.delta("x", "One").offers)
    val busy = open.page(work = told(answering = true))
    assertEquals(listOf("answering", "canWrite", "canStopWork"), busy.then("stopAsked", "s", WorkStopKind.Answer).offers)
    assertEquals(listOf("answering", "canWrite"), busy.then("stopAsked", "s", WorkStopKind.Work).offers)
}

/** Mutation guard 7: another work starts empty, the same one keeps what is on screen, and frames of a work that is not open change nothing. */
internal fun guardOneWorkAtATime(none: TalkState) {
    val open = none.opened("a").page(user(1, 1), work = told(answering = true)).delta("x", "half")
    assertEquals("a", open["workId"])
    assertEquals("T", (open["work"] as WorkChatWork).title)
    val again = open.opened("a")
    assertEquals(listOf(open.ids, open.live, open["work"]), listOf(again.ids, again.live, again["work"]))
    assertEquals(none.opened("b"), open.opened("b"))
    assertEquals(none, open.then("closed"))
    assertEquals(open, open.page(user(9, 9), id = "b"))
    assertEquals("nothing is open", none, none.row(user(1, 1)))
}

private fun row(body: String) = GatewayJson.parseToJsonElement("""{"id":"r","at":"${at(1)}",$body}""")

/** Reads an answer of the gateway with the function of `WorkChatKt` that has this name. */
internal typealias Reader = (String, Array<out Any?>) -> Any?

/** Mutation guard 8: every kind of row is read with what it carries, and a malformed or unknown one is left out. */
internal fun guardRowsAreRead(read: Reader) {
    fun one(body: String) = read("workChatRowOf", arrayOf(row(body)))
    assertEquals(WorkChatRow.User("r", at(1), "go", listOf("a.png"), WorkDelivery.Refused, "m"), one(""""type":"user","text":"go","images":["a.png",2],"delivery":"refused","messageId":"m""""))
    assertEquals(WorkChatRow.User("r", at(1), "go", emptyList(), WorkDelivery.Unknown, null), one(""""type":"user","text":"go","delivery":"later""""))
    assertEquals(WorkChatRow.Instruction("r", at(1), "do"), one(""""type":"instruction","text":"do""""))
    assertEquals(WorkChatRow.Answer("r", at(1), "i", "yes", true), one(""""type":"answer","itemId":"i","text":"yes","ends":true"""))
    assertEquals(WorkChatRow.Answer("r", at(1), "r", "yes", false), one(""""type":"answer","text":"yes""""))
    assertEquals(WorkChatRow.Tool("r", at(1), "bash", "ls", WorkToolStatus.Failed, "a\nb", 2), one(""""type":"tool","name":"bash","summary":"ls","status":"failed","output":"a\nb","lines":2"""))
    assertEquals(WorkChatRow.Tool("r", at(1), "bash", "", WorkToolStatus.InProgress, null, null), one(""""type":"tool","name":"bash","status":"inProgress","output":" """"))
    assertEquals(WorkChatRow.Note("r", at(1), WorkNoteKind.Error, "boom"), one(""""type":"note","note":"error","text":"boom""""))
    val malformed = listOf(
        """"type":"thought","text":"t"""", """"type":"user"""", """"type":"instruction","text":5""", """"type":"answer"""", """"type":"tool","status":"completed"""",
        """"type":"tool","name":"bash","status":"paused"""", """"type":"note","note":"other"""",
    )
    for (body in malformed) assertEquals(body, null, one(body))
    for (bad in listOf("7", """{"at":"${at(1)}","type":"instruction","text":"t"}""", """{"id":"r","at":"soon","type":"instruction","text":"t"}""", """{"id":"r","type":"instruction","text":"t"}""")) {
        assertEquals(bad, null, read("workChatRowOf", arrayOf(GatewayJson.parseToJsonElement(bad))))
    }
}

/** Mutation guard 9: the work and a page are read or are none, and only a boolean true offers conversations. */
internal fun guardWorkAndPageAreRead(read: Reader) {
    fun of(name: String, text: String) = read(name, arrayOf(GatewayJson.parseToJsonElement(text)))
    assertEquals(
        WorkChatWork("a", "T", WorkItemState.Completed, "why", true, true, true, "folder_missing", true, "now"),
        of("workChatWorkOf", """{"id":"a","title":"T","state":"completed","stateNote":"why","ended":true,"answering":true,"canWrite":true,"refusal":"folder_missing","clearable":true,"updatedAt":"now"}"""),
    )
    assertEquals(WorkChatWork("a", "T", WorkItemState.Unknown, null, false, false, false, null, false, ""), of("workChatWorkOf", """{"id":"a","title":"T","state":"dreaming","stateNote":" "}"""))
    for (bad in listOf("[]", """{"title":"T"}""", """{"id":"a"}""")) assertEquals(bad, null, of("workChatWorkOf", bad))
    assertEquals(WorkChatPage(listOf(WorkChatRow.Instruction("i", at(1), "do")), "c"), of("workChatPageOf", """{"rows":[5,{"id":"i","at":"${at(1)}","type":"instruction","text":"do"}],"before":"c"}"""))
    for (bad in listOf("[]", "{}", """{"rows":5}""")) assertEquals(bad, null, of("workChatPageOf", bad))
    fun live(json: String) = read("workChatLiveOf", arrayOf(GatewayJson.parseToJsonElement(json), at(1)))
    assertEquals(WorkChatLive("x", "Hel", at(1)), live("""{"itemId":"x","text":"Hel"}"""))
    for (bad in listOf("null", """{"text":"Hel"}""", """{"itemId":"x"}""")) assertEquals(bad, null, live(bad))
    assertEquals(true, of("workChatOffered", """{"workChat":true}"""))
    for (none in listOf("{}", """{"workChat":false}""", """{"workChat":"true"}""", "[]")) assertEquals(none, false, of("workChatOffered", none))
}

/** Mutation guard 10: a posted text is taken only with a 2xx, and each refusal has the reason that the app can say. */
internal fun guardSendAnswers(read: Reader) {
    fun of(status: Int, body: String?) = read("workSendResultOf", arrayOf(status, body?.let(GatewayJson::parseToJsonElement)))
    for (status in listOf(200, 299)) assertEquals(WorkSendResult.Taken(WorkDelivery.Waiting), of(status, """{"delivery":"waiting"}"""))
    assertEquals(WorkSendResult.Taken(WorkDelivery.Unknown), of(200, null))
    for (status in listOf(199, 300, 409, 500)) assertEquals("$status", WorkSendResult.Failed(WorkSendFailure.Error), of(status, """{"delivery":"waiting"}"""))
    assertEquals(WorkSendResult.Failed(WorkSendFailure.Error), of(503, null))
    assertEquals(WorkSendResult.Failed(WorkSendFailure.FolderMissing), of(409, """{"error":"folder_missing"}"""))
    val card = """{"id":"h"}"""
    assertEquals(WorkSendResult.Failed(WorkSendFailure.Held, GatewayJson.parseToJsonElement(card).jsonObject), of(422, """{"held":$card}"""))
    assertEquals(WorkSendResult.Failed(WorkSendFailure.Held), of(422, null))
}

/** The rows as they are drawn (`WorkTalkPageKt`): the shipped functions, or one code mutant of them. */
internal class TalkRows(val items: (WorkChatState<Attachment>, List<DecisionInfo>) -> List<TalkItem>, val joins: (TalkItem?, TalkItem) -> Boolean)

private fun asked(second: Int?, id: String = "q") = DecisionInfo(id = id, revision = 1, createdAt = second?.let(::at) ?: "soon")

private fun tool(id: String, second: Int, name: String, status: WorkToolStatus = WorkToolStatus.InProgress) = WorkChatRow.Tool(id, at(second), name, "", status, null, null)

/** Mutation guard 11: a question stands where it was asked, in the place of its own step, the answer that is being written comes last, and the texts on their way after it. */
internal fun guardOrderOfTheItems(rows: TalkRows) {
    val said = listOf(
        WorkChatRow.Instruction("i", at(1), "do"), tool("old", 2, "ask_user_question", WorkToolStatus.Completed), tool("asks", 3, "functions.ask_user_question"),
        tool("reads", 3, "read"), WorkChatRow.Answer("entry", at(5), "item", "yes", true),
    )
    val text = WorkMessage<Attachment>("m", "a", at(0), "go on", emptyList(), false)
    val chat = WorkChatState<Attachment>(workId = "a", rows = said)
    fun keys(chat: WorkChatState<Attachment>, vararg questions: DecisionInfo) = rows.items(chat, questions.toList()).map { it.key }
    assertEquals("without a card its step stays", listOf("i", "old", "asks", "reads", "item"), keys(chat))
    assertEquals(listOf("i", "old", "reads", "question:q", "item"), keys(chat, asked(3)))
    assertEquals(listOf("question:q", "i", "old", "reads", "item"), keys(chat, asked(0)))
    assertEquals("a time that cannot be read", listOf("i", "old", "reads", "item", "question:q"), keys(chat, asked(null)))
    val writing = chat.copy(live = WorkChatLive("next", "Hel", at(9)), messages = listOf(text, text.copy(id = "other", workId = "b")))
    assertEquals(listOf("i", "old", "reads", "item", "question:q", "next", "m"), keys(writing, asked(6)))
    assertEquals(at(9), rows.items(writing, emptyList()).first { it.key == "next" }.at)
}

/** Mutation guard 12: one reply holds what the work says and does until the answer that ends its turn. */
internal fun guardOneReply(rows: TalkRows) {
    val step = TalkItem.Row(tool("t", 1, "read"))
    val onTheWay = TalkItem.Row(WorkChatRow.Answer("a", at(1), "a", "so far", false))
    val last = TalkItem.Row(WorkChatRow.Answer("b", at(1), "b", "done", true))
    val writing = TalkItem.Writing(WorkChatLive("c", "Hel", at(1)))
    val question = TalkItem.Asked(asked(1))
    val main = TalkItem.Row(WorkChatRow.Instruction("i", at(1), "do"))
    val own = TalkItem.Waiting(WorkMessage("m", "a", at(1), "go", emptyList(), false))
    val byWork = listOf(step, onTheWay, last, writing, question)
    for (item in byWork) {
        assertEquals("$item is the first", false, rows.joins(null, item))
        for (before in byWork) assertEquals("$item after $before", before != last, rows.joins(before, item))
        for (other in listOf(main, own)) {
            assertEquals("$item after $other", false, rows.joins(other, item))
            assertEquals("$other after $item", false, rows.joins(item, other))
        }
    }
}

internal fun talkStateGuards(none: TalkState) {
    guardRowsOfTheConversation(none)
    guardLiveAnswer(none)
    guardBeginOfAnAnswer(none)
    guardOlderRows(none)
    guardTextsOnTheirWay(none)
    guardStops(none)
    guardOffers(none)
    guardOneWorkAtATime(none)
}

internal fun talkReaderGuards(read: Reader) {
    guardRowsAreRead(read)
    guardWorkAndPageAreRead(read)
    guardSendAnswers(read)
}

internal fun talkRowsGuards(rows: TalkRows) {
    guardOrderOfTheItems(rows)
    guardOneReply(rows)
}

/** One code mutant of the conversation of a work, with the guards that must see it. [excluded]: why no input can. */
internal class TalkMutant(val id: String, val excluded: String?, val guards: () -> Unit)

private class TalkMutator(
    target: String, private val names: Set<String>, private val proven: Map<Regex, String>, private val run: (Class<*>) -> Unit,
) : CodeMutator(
    target, { it.substringBefore('$') in names },
    nullReturns(target) { it.substringBefore('$') in names } + unseenByAnyInput(target) { it.substringBefore('$') in names } + proven,
) {
    private val short = target.substringAfterLast('.')

    fun check() = run(load(original))

    /**
     * The int constants of [CodeMutator] are used only from 128 on, where they are a status or a mask that says which values a call leaves
     * to their defaults: the small ones are the placeholders of a copy, which no input can observe. In their place a mutant leaves out one
     * value that a copy sets, so the copy keeps the old one. A mask that [proven] names has to be there still: other fields give other masks.
     */
    fun mutants(): List<TalkMutant> {
        val compiled = all()
        for (known in proven.keys) check(compiled.any { known.matches(it.id) }) { "$short has no mutant $known any more: look at its reason again" }
        val node = ClassNode().also { ClassReader(original).accept(it, 0) }
        val copies = node.methods.filter { it.name.substringBefore('$') in names }.flatMap { method ->
            method.instructions.toArray().filterIsInstance<MethodInsnNode>().filter { it.name == "copy\$default" }.flatMap { call ->
                PageShownMutator.valuesSetBy(call).map { (mask, bit, name) ->
                    val index = method.instructions.indexOf(mask)
                    Mutant("${method.name}@$index:keeps $name", method.name + method.desc, index, null) { list, at -> list.set(at, LdcInsnNode(PageShownMutator.intOf(at) or bit)) }
                }
            }
        }
        val others = compiled.filter { "@SIPUSH#" in it.id || !it.id.substringAfterLast(':').matches(Regex("-?\\d+to-?\\d+")) }
        return (copies + others).map { TalkMutant("$short.${it.id}", excludedReason(it)) { run(load(bytesOf(it))) } }
    }
}

private val TALK_MUTATORS = listOf(
    TalkMutator(
        "dev.zigmini.core.WorkChatState",
        setOf(
            "getDraft", "getWaiting", "getAnswering", "getCanWrite", "getCanStopAnswer", "getCanStopWork", "getCanReopen", "opened", "closed", "accepted", "finished", "toldOf", "without",
            "writing", "timed", "with", "paged", "olderAsked", "olderAnswered", "drafted", "sent", "answered", "retried", "discarded", "changed", "stopAsked", "stopAnswered",
        ),
        mapOf(
            Regex("closed@SIPUSH#0:1663to1662") to "bit 1 leaves workId to its default, null; without it the constructor takes the null that the call passes in its place",
            Regex("sent@SIPUSH#0:192to193") to "bit 1 would leave the id of a WorkMessage to its default; it has none, and the constructor reads only the bits 64 and 128",
        ),
    ) { talkStateGuards(TalkState.of(it)) },
    TalkMutator(
        "dev.zigmini.core.WorkChatKt",
        setOf("workChatOffered", "text", "workChatRowOf", "workChatWorkOf", "workChatPageOf", "workChatLiveOf", "workSendResultOf"), emptyMap(),
    ) { type -> talkReaderGuards { name, args -> invoke(type, null, name, args) } },
    TalkMutator("dev.zigmini.app.ui.WorkTalkPageKt", setOf("talkItems", "joinsReply"), emptyMap()) { type ->
        @Suppress("UNCHECKED_CAST")
        talkRowsGuards(TalkRows(
            { chat, questions -> invoke(type, null, "talkItems", arrayOf(chat, questions)) as List<TalkItem> },
            { before, item -> invoke(type, null, "joinsReply", arrayOf(before, item)) as Boolean },
        ))
    },
)

internal fun talkMutants(): List<TalkMutant> = TALK_MUTATORS.flatMap { it.mutants() }

/** The unmutated classes in loaders of their own pass every guard, so a mutant that fails one fails by its change. */
internal fun checkTalkClasses() = TALK_MUTATORS.forEach { it.check() }

class WorkTalkGuardTest {
    private val none = TalkState(WorkChatState<String>())
    private val read: Reader = { name, args -> invoke(Class.forName("dev.zigmini.core.WorkChatKt"), null, name, args) }
    private val rows = TalkRows(::talkItems, ::joinsReply)

    @Test fun aRowRenewsItsOwnOrGoesWhereItsTimeSays() = guardRowsOfTheConversation(none)

    @Test fun theAnswerGrowsUntilItsRowIsThere() = guardLiveAnswer(none)

    @Test fun anAnswerKeepsTheTimeItBeganWith() = guardBeginOfAnAnswer(none)

    @Test fun olderRowsAreAskedForOnceAndGoBeforeTheOthers() = guardOlderRows(none)

    @Test fun aTextWaitsInItsOwnWorkUntilItsRowIsThere() = guardTextsOnTheirWay(none)

    @Test fun aStopStaysUntilTheWorkSaysThatItIsOver() = guardStops(none)

    @Test fun theConversationOffersWhatTheGatewayWouldTake() = guardOffers(none)

    @Test fun oneWorkIsOpenAtATime() = guardOneWorkAtATime(none)

    @Test fun everyKindOfRowIsReadAndAMalformedOneIsLeftOut() = guardRowsAreRead(read)

    @Test fun theWorkAndAPageAreReadOrAreNone() = guardWorkAndPageAreRead(read)

    @Test fun aPostedTextHasTheReasonOfItsRefusal() = guardSendAnswers(read)

    @Test fun aQuestionStandsWhereItWasAsked() = guardOrderOfTheItems(rows)

    @Test fun aReplyEndsWithTheAnswerThatEndsTheTurn() = guardOneReply(rows)

    @Test fun theUnmutatedClassesLoadedApartPassEveryGuard() = checkTalkClasses()
}
