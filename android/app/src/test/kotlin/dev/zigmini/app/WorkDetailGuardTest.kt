package dev.zigmini.app

import dev.zigmini.core.DecisionInfo
import dev.zigmini.core.GatewayException
import dev.zigmini.core.GatewayJson
import dev.zigmini.core.WorkDetail
import dev.zigmini.core.WorkItemKind
import dev.zigmini.core.WorkItemState
import dev.zigmini.core.WorkMark
import dev.zigmini.core.WorkReport
import dev.zigmini.core.WorkStatusItem
import dev.zigmini.core.WorkTone
import dev.zigmini.core.askedWork
import dev.zigmini.core.otherProblems
import dev.zigmini.core.workDetailMissing
import dev.zigmini.core.workDetailOf
import dev.zigmini.core.workMarkOf
import dev.zigmini.core.workQuestion
import dev.zigmini.core.workReportToneOf
import dev.zigmini.core.workToneOf
import dev.zigmini.core.workTroubleCounts
import kotlinx.serialization.json.JsonElement
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.IOException
import java.lang.reflect.InvocationTargetException

/** The rules of `dev.zigmini.core.WorkDetailKt`: the shipped functions or one code mutant of them. */
internal class WorkDetailRules(
    val parse: (JsonElement?) -> WorkDetail?,
    val mark: (WorkStatusItem) -> WorkMark,
    val tone: (WorkItemState) -> WorkTone,
    val reportTone: (String?) -> WorkTone,
    val trouble: (List<WorkStatusItem?>) -> List<Pair<WorkItemState, Int>>,
    val others: (List<WorkStatusItem?>, String) -> List<WorkStatusItem>,
    val asked: (DecisionInfo) -> String?,
    val question: (Collection<DecisionInfo>, String) -> DecisionInfo?,
    val missing: (Throwable) -> Boolean,
)

internal val shippedWorkDetail = WorkDetailRules(
    ::workDetailOf, ::workMarkOf, ::workToneOf, ::workReportToneOf, ::workTroubleCounts, ::otherProblems, ::askedWork, ::workQuestion, ::workDetailMissing,
)

private fun work(id: String, state: WorkItemState, minute: Int) =
    WorkStatusItem(WorkItemKind.Work, id, "main", "title $id", state, "2026-12-29T02:%02d:00.000Z".format(minute))

/** Mutation guard 1: an answer without a readable start is none, a malformed report is left out, and the newest report comes first. */
internal fun guardWorkDetailParse(rules: WorkDetailRules) {
    fun parsed(text: String) = rules.parse(GatewayJson.parseToJsonElement(text))
    assertNull(rules.parse(null))
    for (bad in listOf("null", "\"x\"", "[]", "{}", """{"lastActivityAt":"2026-12-29T02:00:00Z"}""", """{"createdAt":5}""", """{"createdAt":"soon"}""")) assertNull(parsed(bad))

    val start = "2026-12-29T01:00:00.000Z"
    assertEquals(WorkDetail(start, null, null, emptyList()), parsed("""{"createdAt":"$start","lastActivityAt":5,"reason":"   ","activity":"x","later":1}"""))
    val reports = listOf(
        "null", "\"x\"", """{"at":5,"summary":"no time"}""", """{"at":"soon","summary":"no time"}""", """{"at":"$start","summary":7}""",
        """{"at":"2026-12-29T01:10:00.000Z","kind":"progress","summary":"second"}""", """{"at":"2026-12-29T01:20:00.000Z","kind":5,"summary":"first"}""",
        """{"at":"2026-12-29T01:05:00.000Z","kind":"new_kind","summary":"third"}""",
    )
    assertEquals(
        WorkDetail(
            start, "2026-12-29T02:00:00.000Z", "the whole reason",
            listOf(WorkReport("2026-12-29T01:20:00.000Z", null, "first"), WorkReport("2026-12-29T01:10:00.000Z", "progress", "second"), WorkReport("2026-12-29T01:05:00.000Z", "new_kind", "third")),
        ),
        parsed("""{"createdAt":"$start","lastActivityAt":"2026-12-29T02:00:00.000Z","reason":"  the whole reason ","activity":[${reports.joinToString(",")}]}"""),
    )
}

/** Mutation guard 2: a detail is read again for another work and when the work changed its state, changed at all or reported, and for nothing else. */
internal fun guardWorkMark(rules: WorkDetailRules) {
    val before = work("a", WorkItemState.Running, 5)
    val mark = rules.mark(before)
    assertEquals(mark, rules.mark(before.copy(title = "renamed", note = "a note")))
    for (after in listOf(before.copy(id = "b"), before.copy(state = WorkItemState.Waiting), before.copy(updatedAt = "2026-12-29T02:06:00.000Z"), before.copy(reported = 1))) {
        assertNotEquals(mark, rules.mark(after))
    }
}

/** Mutation guard 3: a failed and a broken work are a danger, a silent one and one that waits for an answer a warning, a running one is fine; any other state or kind of report is plain. */
internal fun guardWorkTone(rules: WorkDetailRules) {
    val states = mapOf(
        WorkItemState.Failed to WorkTone.Danger, WorkItemState.Broken to WorkTone.Danger, WorkItemState.Unresponsive to WorkTone.Warn,
        WorkItemState.WaitingInput to WorkTone.Warn, WorkItemState.Running to WorkTone.Ok,
    )
    for (state in WorkItemState.entries) assertEquals("$state", states[state] ?: WorkTone.Plain, rules.tone(state))
    val kinds = mapOf("failed" to WorkTone.Danger, "observation" to WorkTone.Warn, "question" to WorkTone.Warn, "waiting" to WorkTone.Warn, "completed" to WorkTone.Ok)
    for (kind in listOf("failed", "observation", "question", "waiting", "completed", "progress", "cancelled", "new_kind", "", null)) {
        assertEquals("$kind", kind?.let { kinds[it] } ?: WorkTone.Plain, rules.reportTone(kind))
    }
}

/** Mutation guard 4: the head counts the failed, the broken and the silent works of the board, in that order, and leaves out a state without a work. */
internal fun guardTroubleCounts(rules: WorkDetailRules) {
    assertEquals(emptyList<Any>(), rules.trouble(emptyList()))
    assertEquals(emptyList<Any>(), rules.trouble(listOf(null, work("a", WorkItemState.Running, 1), work("b", WorkItemState.Completed, 2), null)))
    assertEquals(listOf(WorkItemState.Broken to 1), rules.trouble(listOf(work("a", WorkItemState.Broken, 1))))
    val board = listOf(
        work("a", WorkItemState.Unresponsive, 1), null, work("b", WorkItemState.Failed, 2), work("c", WorkItemState.Running, 3),
        work("d", WorkItemState.Failed, 4), work("e", WorkItemState.Broken, 5),
    )
    assertEquals(listOf(WorkItemState.Failed to 2, WorkItemState.Broken to 1, WorkItemState.Unresponsive to 1), rules.trouble(board))
}

/** Mutation guard 5: the other problems are the failed, broken and silent works of the board except the one on screen, in the order of the board. */
internal fun guardOtherProblems(rules: WorkDetailRules) {
    val failed = work("failed", WorkItemState.Failed, 1)
    val broken = work("broken", WorkItemState.Broken, 2)
    val silent = work("silent", WorkItemState.Unresponsive, 3)
    val board = listOf(
        silent, null, work("running", WorkItemState.Running, 4), failed, work("waiting", WorkItemState.WaitingInput, 5), broken, work("done", WorkItemState.Completed, 6),
    )
    assertEquals(listOf(silent, failed, broken), rules.others(board, "running"))
    assertEquals(listOf(silent, broken), rules.others(board, "failed"))
    assertEquals(listOf(failed, broken), rules.others(board, "silent"))
    assertEquals(emptyList<Any>(), rules.others(listOf(failed, null), "failed"))
    assertEquals(emptyList<Any>(), rules.others(emptyList(), "failed"))
}

/** Mutation guard 6: a question is about the work it names, the gateway's card about a broken work about the work its payload names, and the detail leads to the first such question. */
internal fun guardWorkQuestion(rules: WorkDetailRules) {
    fun decision(id: String, workId: String? = null, payload: String = "null") =
        DecisionInfo(id = id, revision = 1, workId = workId, payload = GatewayJson.parseToJsonElement(payload))
    val own = decision("own", workId = "w1")
    val broken = decision("broken", payload = """{"kind":"work_broken","workId":"w2"}""")
    val both = decision("both", workId = "w3", payload = """{"kind":"work_broken","workId":"w9"}""")
    val other = decision("other", payload = """{"kind":"other","workId":"w4"}""")
    val unnamed = decision("unnamed", payload = """{"kind":"work_broken","workId":5}""")
    val plain = decision("plain")
    assertEquals(listOf("w1", "w2", "w3", null, null, null), listOf(own, broken, both, other, unnamed, plain).map(rules.asked))
    val inbox = listOf(plain, other, own, broken, both, decision("second", workId = "w1"))
    assertEquals(own, rules.question(inbox, "w1"))
    assertEquals(broken, rules.question(inbox, "w2"))
    assertEquals(both, rules.question(inbox, "w3"))
    assertNull(rules.question(inbox, "w4"))
    assertNull(rules.question(inbox, "w9"))
    assertNull(rules.question(emptyList(), "w1"))
}

/** Mutation guard 7: only a 404 without an error of the gateway's own is a gateway that has no detail; a work that is gone and any other failure are not. */
internal fun guardWorkDetailMissing(rules: WorkDetailRules) {
    assertTrue(rules.missing(GatewayException(404, "http_404")))
    val others = listOf(
        GatewayException(404, "work_not_found"), GatewayException(500, "http_500"), GatewayException(200, "malformed_work_detail"),
        IOException("down"), IllegalStateException("http_404"),
    )
    for (cause in others) assertFalse("$cause", rules.missing(cause))
}

internal fun workDetailGuards(rules: WorkDetailRules) {
    guardWorkDetailParse(rules)
    guardWorkMark(rules)
    guardWorkTone(rules)
    guardTroubleCounts(rules)
    guardOtherProblems(rules)
    guardWorkQuestion(rules)
    guardWorkDetailMissing(rules)
}

private const val WORK_DETAIL_TARGET = "dev.zigmini.core.WorkDetailKt"

/** The rules and the readers under them. The functions that only word a time are tested in core (WorkDetailApiTest). */
private val WORK_DETAIL_TARGETS = setOf(
    "text", "time", "workReportOf", "workDetailOf", "workDetailMissing", "workMarkOf", "workToneOf", "workReportToneOf", "workTroubleCounts",
    "otherProblems", "askedWork", "workQuestion",
)

private fun isWorkDetailTarget(name: String) = name.substringBefore('$') in WORK_DETAIL_TARGETS

internal object WorkDetailMutator : CodeMutator(
    WORK_DETAIL_TARGET, ::isWorkDetailTarget,
    nullReturns(WORK_DETAIL_TARGET, ::isWorkDetailTarget) + unseenByAnyInput(WORK_DETAIL_TARGET, ::isWorkDetailTarget),
) {
    /** [bytes] as `WorkDetailKt` in its own loader, called through reflection. */
    @Suppress("UNCHECKED_CAST")
    fun rulesOf(bytes: ByteArray): WorkDetailRules {
        val methods = load(bytes).declaredMethods.associateBy { it.name }
        fun call(name: String, vararg args: Any?): Any? =
            try { methods.getValue(name).also { it.isAccessible = true }.invoke(null, *args) } catch (e: InvocationTargetException) { throw e.targetException }
        return WorkDetailRules(
            { call("workDetailOf", it) as WorkDetail? },
            { call("workMarkOf", it) as WorkMark },
            { call("workToneOf", it) as WorkTone },
            { call("workReportToneOf", it) as WorkTone },
            { call("workTroubleCounts", it) as List<Pair<WorkItemState, Int>> },
            { slots, shown -> call("otherProblems", slots, shown) as List<WorkStatusItem> },
            { call("askedWork", it) as String? },
            { decisions, workId -> call("workQuestion", decisions, workId) as DecisionInfo? },
            { call("workDetailMissing", it) as Boolean },
        )
    }
}

class WorkDetailGuardTest {
    @Test fun aMalformedAnswerIsNoneAndTheNewestReportComesFirst() = guardWorkDetailParse(shippedWorkDetail)

    @Test fun aDetailIsReadAgainWhenTheWorkMovedOn() = guardWorkMark(shippedWorkDetail)

    @Test fun aStateAndAReportHaveTheToneOfWhatTheySay() = guardWorkTone(shippedWorkDetail)

    @Test fun theHeadCountsTheWorksWithAProblemByState() = guardTroubleCounts(shippedWorkDetail)

    @Test fun theOtherProblemsAreThoseOfTheBoardExceptTheOneOnScreen() = guardOtherProblems(shippedWorkDetail)

    @Test fun aDetailLeadsToTheQuestionThatAsksAboutItsWork() = guardWorkQuestion(shippedWorkDetail)

    @Test fun onlyAnOlderGatewayHasNoDetailToGive() = guardWorkDetailMissing(shippedWorkDetail)

    @Test fun theUnmutatedClassLoadedApartPassesEveryGuard() = workDetailGuards(WorkDetailMutator.rulesOf(WorkDetailMutator.original))
}
