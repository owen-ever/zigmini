package dev.zigmini.app

import dev.zigmini.core.ForceCarry
import dev.zigmini.core.ForceCut
import dev.zigmini.core.ForceDialog
import dev.zigmini.core.ForceDialogLine
import dev.zigmini.core.ForcePreview
import dev.zigmini.core.ForcePreviewGoal
import dev.zigmini.core.ForcePreviewItem
import dev.zigmini.core.ForcePreviewTodo
import dev.zigmini.core.ForcePreviewTool
import dev.zigmini.core.ForceScheduled
import dev.zigmini.core.ForceState
import dev.zigmini.core.NewSessionStep
import dev.zigmini.core.SessionForce
import dev.zigmini.core.UiLanguage
import dev.zigmini.core.canForceSession
import dev.zigmini.core.forcePreviewOf
import dev.zigmini.core.isRotationHeld
import dev.zigmini.core.newSessionDialog
import dev.zigmini.core.newSessionFrame
import dev.zigmini.core.newSessionLabel
import dev.zigmini.core.newSessionStep
import dev.zigmini.core.sessionForceLine
import dev.zigmini.core.sessionForceOf
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonElement
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.lang.reflect.InvocationTargetException
import java.time.ZoneId

/** The New session rules of `dev.zigmini.core.ForceSessionKt` (plan force-rotate-6f7ef2d9, command 2): the shipped functions or one code mutant. */
internal class ForceSessionRules(
    val canForce: (String) -> Boolean,
    val label: (UiLanguage) -> String,
    val preview: (JsonElement?) -> ForcePreview,
    val status: (JsonElement?) -> SessionForce?,
    val dialogOf: (String, ForcePreview?, UiLanguage, ZoneId) -> ForceDialog,
    val statusLine: (SessionForce?, UiLanguage, ZoneId) -> String?,
    val step: (String, ForcePreview?) -> NewSessionStep,
    val frame: (String, ForcePreview?) -> String?,
    val held: (String, String?) -> Boolean,
) {
    /** The dialog of the main conversation, the only one that reads a preview. */
    fun dialog(preview: ForcePreview?, lang: UiLanguage, zone: ZoneId): ForceDialog = dialogOf("main", preview, lang, zone)
}

internal val shippedForceSession = ForceSessionRules(
    ::canForceSession, ::newSessionLabel, ::forcePreviewOf, ::sessionForceOf, ::newSessionDialog, ::sessionForceLine, ::newSessionStep, ::newSessionFrame, ::isRotationHeld,
)

private val UTC: ZoneId = ZoneId.of("UTC")
private val SEOUL: ZoneId = ZoneId.of("Asia/Seoul")

/** A preview of a held change: an unfinished goal holds the plain one; nothing runs and nothing stops. */
private val HELD = ForcePreview(available = true, waitMs = 300_000, blockers = listOf("goal"))

/** A preview with nothing that holds the plain change. */
private val CLEAR = ForcePreview(available = true, waitMs = 300_000)

private const val NOW = "Now."
private const val RECENT = "Part of the recent conversation"
private const val NOTHING = "Nothing stops."
private const val WAIT_5 = "The gateway waits up to 5 min for these to end, then closes the old session."

private const val SAMPLE = """{"available":true,"reason":null,"scheduled":null,"turnRunning":true,"dialogs":0,"questions":0,"waitMs":300000,
"carry":{"works":2,"decisions":1,"goal":{"objective":"릴리스 노트 초안을 끝낸다","status":"active"},
"todos":[{"phase":"Draft","content":"변경 목록 정리","status":"in_progress"},{"phase":"Draft","content":"검토 요청","status":"pending"}],
"children":[{"id":"st_01","label":"문서 조사","startedAt":"2026-12-18T01:00:00.000Z"}]},
"cut":{"cells":[{"id":"cell-1","label":"build watch"},{"id":"cell-2"}],"terminals":[],"monitors":[],
"tools":[{"id":"call-1","name":"web_search","args":"{\"query\":\"notes\"}"}],"inProcess":[],"other":[]},
"unknown":[],"blockers":["main_turn","goal","todo","children","eval_cells","tool_calls"]}"""

private val SAMPLE_PREVIEW = ForcePreview(
    available = true, turnRunning = true, waitMs = 300_000,
    carry = ForceCarry(
        works = 2, decisions = 1, goal = ForcePreviewGoal("릴리스 노트 초안을 끝낸다", "active"),
        todos = listOf(ForcePreviewTodo("Draft", "변경 목록 정리", "in_progress"), ForcePreviewTodo("Draft", "검토 요청", "pending")),
        children = listOf(ForcePreviewItem("st_01", "문서 조사", "2026-12-18T01:00:00.000Z")),
    ),
    cut = ForceCut(
        cells = listOf(ForcePreviewItem("cell-1", "build watch"), ForcePreviewItem("cell-2")),
        tools = listOf(ForcePreviewTool("call-1", "web_search", "{\"query\":\"notes\"}")),
    ),
    blockers = listOf("main_turn", "goal", "todo", "children", "eval_cells", "tool_calls"),
)

private fun json(text: String): JsonElement = Json.parseToJsonElement(text)

private fun items(vararg ids: String) = ids.map { ForcePreviewItem(id = it) }

/** The whole English dialog of a held change: the intro, then each section's lines under its heading, first [why] it is held. */
private fun english(
    whenLines: List<String> = listOf(NOW),
    moves: List<String> = listOf(RECENT),
    stops: List<String> = listOf(NOTHING),
    why: List<String> = listOf("An unfinished goal"),
) = ForceDialog(
    "New session is held",
    listOf(
        ForceDialogLine(
            "A plain new session waits until these end. Change anyway: the gateway schedules the change, and the new session continues the work with a handoff note.",
        ),
    ) +
        ForceDialogLine("Why it is held", true) + why.map { ForceDialogLine(it) } +
        ForceDialogLine("When", true) + whenLines.map { ForceDialogLine(it) } +
        ForceDialogLine("Moves to the new session", true) + moves.map { ForceDialogLine(it) } +
        ForceDialogLine("Stops when the old session closes", true) + stops.map { ForceDialogLine(it) },
    "Change anyway",
    "Cancel",
    danger = true,
)

private fun korean(whenLines: List<String>, moves: List<String>, stops: List<String>, why: List<String> = listOf("끝나지 않은 목표가 있습니다")) = ForceDialog(
    "새 세션이 막혀 있습니다",
    listOf(ForceDialogLine("보통 새 세션은 이 일들이 끝날 때까지 기다립니다. 강제로 바꾸면 게이트웨이가 교체를 예약하고, 새 세션이 인계 메모로 일을 이어서 합니다.")) +
        ForceDialogLine("막힌 이유", true) + why.map { ForceDialogLine(it) } +
        ForceDialogLine("언제 바꾸나요", true) + whenLines.map { ForceDialogLine(it) } +
        ForceDialogLine("새 세션으로 넘어가는 것", true) + moves.map { ForceDialogLine(it) } +
        ForceDialogLine("이전 세션이 닫힐 때 멈추는 것", true) + stops.map { ForceDialogLine(it) },
    "강제로 바꾸기",
    "취소",
    danger = true,
)

/** Mutation guard 1: only the conversation named "main" has the forced change, and the one entry is named in the UI language. */
internal fun guardForceConversation(rules: ForceSessionRules) {
    assertTrue(rules.canForce("main"))
    for (conv in listOf("c-agent", "", "Main", "main ")) assertFalse(conv, rules.canForce(conv))
    assertEquals("New session", rules.label(UiLanguage.EN))
    assertEquals("새 세션", rules.label(UiLanguage.KO))
}

/** Mutation guard 2: every field of a preview is read, and a missing or malformed one is its empty default. */
internal fun guardForcePreviewRead(rules: ForceSessionRules) {
    assertEquals(SAMPLE_PREVIEW, rules.preview(json(SAMPLE)))
    assertEquals(
        ForcePreview(
            reason = "maintenance", scheduled = ForceScheduled("2026-12-18T01:05:00.000Z", "2026-12-18T01:10:00.000Z"),
            dialogs = 1, questions = 2, waitMs = 60_000,
            cut = ForceCut(terminals = items("t1"), monitors = listOf(ForcePreviewItem("m1", "ci")), inProcess = items("p1"), other = items("o1")),
            unknown = listOf("cells", "monitors"),
            blockers = listOf("question", "dialog"),
        ),
        rules.preview(
            json(
                """{"available":false,"reason":"maintenance","scheduled":{"requestedAt":"2026-12-18T01:05:00.000Z","waitUntil":"2026-12-18T01:10:00.000Z"},
                "turnRunning":false,"dialogs":1,"questions":2,"waitMs":60000,"carry":{"works":0,"decisions":0,"goal":null,"todos":[],"children":[]},
                "cut":{"cells":[],"terminals":[{"id":"t1"}],"monitors":[{"id":"m1","label":"ci"}],"tools":[],"inProcess":[{"id":"p1"}],"other":[{"id":"o1"}]},
                "unknown":["cells","monitors"],"blockers":["question","dialog"]}""",
            ),
        ),
    )
    assertEquals(ForcePreview(), rules.preview(null))
    for (text in listOf("null", "[]", "\"x\"", "7", "{}")) assertEquals(text, ForcePreview(), rules.preview(json(text)))
    assertEquals(
        "a quoted boolean or number, a negative count and a value of another shape are malformed",
        ForcePreview(),
        rules.preview(
            json(
                """{"available":"true","reason":5,"scheduled":"soon","turnRunning":1,"dialogs":"3","questions":-2,"waitMs":"300000",
                "carry":[],"cut":"none","unknown":"cells","blockers":"goal"}""",
            ),
        ),
    )
    assertEquals(
        ForcePreview(
            available = true, scheduled = ForceScheduled(), turnRunning = true,
            carry = ForceCarry(decisions = 3, todos = listOf(ForcePreviewTodo(content = "left"))),
            cut = ForceCut(cells = listOf(ForcePreviewItem(), ForcePreviewItem(label = "named")), tools = listOf(ForcePreviewTool(name = "read"))),
            unknown = listOf("cells", "tools"),
            blockers = listOf("goal", "brand_new", ""),
        ),
        rules.preview(
            json(
                """{"available":true,"reason":" ","scheduled":{"requestedAt":7,"waitUntil":8},"turnRunning":true,"dialogs":1.5,"waitMs":-1,
                "carry":{"works":"2","decisions":3,"goal":"ship","todos":[1,null,{"content":"left"},"x"],"children":{"id":"c"}},
                "cut":{"cells":[{"id":7,"label":8},{"label":"named"},null],"tools":[{"name":"read"},"x"],"monitors":"m"},
                "unknown":["cells",3,null,"tools"],"blockers":["goal",7,null,"brand_new","",{"kind":"todo"}]}""",
            ),
        ),
    )
    assertEquals(ForcePreviewGoal("ship", ""), rules.preview(json("""{"carry":{"goal":{"objective":"ship","status":1}}}""")).carry.goal)
}

/** Mutation guard 3: a `session.force` frame is read by its state, and a state this app does not know is nothing. */
internal fun guardSessionForceRead(rules: ForceSessionRules) {
    assertEquals(
        SessionForce(ForceState.Waiting, "2026-12-18T01:05:00.000Z", "2026-12-18T01:10:00.000Z", listOf("cell-1", "call-1"), "m"),
        rules.status(
            json("""{"state":"waiting","requestedAt":"2026-12-18T01:05:00.000Z","waitUntil":"2026-12-18T01:10:00.000Z","waiting":["cell-1",2,"call-1"],"message":"m"}"""),
        ),
    )
    assertEquals(SessionForce(ForceState.Scheduled), rules.status(json("""{"state":"scheduled","requestedAt":5,"waitUntil":null,"waiting":"x","message":7}""")))
    assertEquals(SessionForce(ForceState.Done), rules.status(json("""{"state":"done"}""")))
    assertEquals(SessionForce(ForceState.Failed, message = "engine"), rules.status(json("""{"state":"failed","message":"engine"}""")))
    for (text in listOf("null", "[]", "{}", """{"state":"paused"}""", """{"state":7}""", """{"state":"Scheduled"}""")) assertNull(text, rules.status(json(text)))
    assertNull(rules.status(null))
}

/** Mutation guard 4: each cause of a delay has its own line, they show together in order, and without any the change is now. */
internal fun guardForceWhen(rules: ForceSessionRules) {
    fun dialog(preview: ForcePreview) = rules.dialog(preview, UiLanguage.EN, UTC)
    val turn = "A turn is running now. The session changes right after this turn ends."
    assertEquals(english(), dialog(HELD))
    assertEquals(english(whenLines = listOf(turn)), dialog(HELD.copy(turnRunning = true)))
    assertEquals(english(whenLines = listOf("2 open confirmations or questions must close first.")), dialog(HELD.copy(dialogs = 2)))
    assertEquals(english(whenLines = listOf("1 open confirmations or questions must close first.")), dialog(HELD.copy(questions = 1)))
    assertEquals(english(whenLines = listOf("3 open confirmations or questions must close first.")), dialog(HELD.copy(dialogs = 1, questions = 2)))
    val scheduled = HELD.copy(scheduled = ForceScheduled("2026-12-18T01:05:00.000Z"))
    assertEquals(english(whenLines = listOf("A forced change is already scheduled (requested 01:05).")), dialog(scheduled))
    assertEquals(
        english(whenLines = listOf("A forced change is already scheduled (requested 01:05).", turn, "3 open confirmations or questions must close first.")),
        dialog(scheduled.copy(turnRunning = true, dialogs = 1, questions = 2)),
    )
    assertEquals(
        "the time is shown in the phone's zone",
        korean(listOf("강제 교체가 이미 예약되어 있습니다(요청 10:05)."), listOf("최근 대화 일부"), listOf("멈추는 일이 없습니다.")),
        rules.dialog(scheduled, UiLanguage.KO, SEOUL),
    )
    assertEquals(
        "a time the app cannot read is shown as the gateway sent it",
        english(whenLines = listOf("A forced change is already scheduled (requested soon).")),
        dialog(HELD.copy(scheduled = ForceScheduled("soon"))),
    )
}

/** Mutation guard 5: what moves to the new session, each line only for its own count or value. */
internal fun guardForceCarry(rules: ForceSessionRules) {
    fun dialog(carry: ForceCarry) = rules.dialog(HELD.copy(carry = carry), UiLanguage.EN, UTC)
    assertEquals(english(moves = listOf(RECENT, "Open works: 1")), dialog(ForceCarry(works = 1)))
    assertEquals(english(moves = listOf(RECENT, "Open decisions: 4")), dialog(ForceCarry(decisions = 4)))
    assertEquals(english(moves = listOf(RECENT, "Unfinished todo items: 1")), dialog(ForceCarry(todos = listOf(ForcePreviewTodo()))))
    assertEquals(
        "a goal is shown as written, braces included",
        english(moves = listOf(RECENT, "Unfinished goal: keep {count} and {objective}")),
        dialog(ForceCarry(goal = ForcePreviewGoal("keep {count} and {objective}"))),
    )
    assertEquals(
        english(moves = listOf(RECENT, "Subtasks that keep running: 1 (reconnected to the new session): research")),
        dialog(ForceCarry(children = listOf(ForcePreviewItem("st_01", "research")))),
    )
    val all = ForceCarry(
        works = 2, decisions = 1, goal = ForcePreviewGoal("Ship the notes", "active"),
        todos = listOf(ForcePreviewTodo("Draft", "list", "pending"), ForcePreviewTodo("Draft", "review", "pending")),
        children = items("a", "b"),
    )
    assertEquals(
        english(
            moves = listOf(
                RECENT, "Open works: 2", "Open decisions: 1", "Unfinished goal: Ship the notes", "Unfinished todo items: 2",
                "Subtasks that keep running: 2 (reconnected to the new session): a, b",
            ),
        ),
        dialog(all),
    )
    assertEquals(
        korean(
            listOf("바로 바꿉니다."),
            listOf("최근 대화 일부", "열린 작업 2개", "열린 결정 1개", "끝나지 않은 목표: Ship the notes", "끝나지 않은 할 일 2개", "계속 도는 하위 작업 2개(새 세션에 다시 연결): a, b"),
            listOf("멈추는 일이 없습니다."),
        ),
        rules.dialog(HELD.copy(carry = all), UiLanguage.KO, UTC),
    )
}

/** Mutation guard 6: what stops, and the wait note exactly when the gateway waits: for monitors alone it does not. */
internal fun guardForceCut(rules: ForceSessionRules) {
    fun dialog(cut: ForceCut, waitMs: Long = 300_000, unknown: List<String> = emptyList()) =
        rules.dialog(HELD.copy(cut = cut, waitMs = waitMs, unknown = unknown), UiLanguage.EN, UTC)
    val one = items("a")
    val tool = listOf(ForcePreviewTool("call-1", "read", "{}"))
    assertEquals(english(stops = listOf("Eval cells: 1: a", WAIT_5)), dialog(ForceCut(cells = one)))
    assertEquals(english(stops = listOf("Background terminals: 2: a, b", WAIT_5)), dialog(ForceCut(terminals = items("a", "b"))))
    assertEquals(english(stops = listOf("Tool calls without a result: 1: read", WAIT_5)), dialog(ForceCut(tools = tool)))
    assertEquals(english(stops = listOf("Subtasks inside the main session: 1: a", WAIT_5)), dialog(ForceCut(inProcess = one)))
    assertEquals(english(stops = listOf("Other background work: 1: a", WAIT_5)), dialog(ForceCut(other = one)))
    assertEquals(english(stops = listOf("Monitors: 1: a")), dialog(ForceCut(monitors = one)))
    // the gateway waits for the sum of these kinds: a second kind beside the eval cells keeps the note
    assertEquals(english(stops = listOf("Eval cells: 1: a", "Background terminals: 1: a", WAIT_5)), dialog(ForceCut(cells = one, terminals = one)))
    assertEquals(english(stops = listOf("Eval cells: 1: a", "Tool calls without a result: 1: read", WAIT_5)), dialog(ForceCut(cells = one, tools = tool)))
    assertEquals(english(stops = listOf("Eval cells: 1: a", "Subtasks inside the main session: 1: a", WAIT_5)), dialog(ForceCut(cells = one, inProcess = one)))
    assertEquals(english(stops = listOf("Eval cells: 1: a", "Other background work: 1: a", WAIT_5)), dialog(ForceCut(cells = one, other = one)))
    val all = ForceCut(items("c"), items("t"), items("m"), listOf(ForcePreviewTool(name = "read")), items("p"), items("o"))
    assertEquals(
        korean(
            listOf("바로 바꿉니다."),
            listOf("최근 대화 일부"),
            listOf(
                "eval 셀 1개: c", "백그라운드 터미널 1개: t", "감시 1개: m", "결과 없는 도구 호출 1개: read", "main 안에서 도는 하위 작업 1개: p", "다른 백그라운드 작업 1개: o",
                "게이트웨이는 이 일들이 끝나기를 최대 2분 기다린 뒤 이전 세션을 닫습니다.",
            ),
        ),
        rules.dialog(HELD.copy(cut = all, waitMs = 120_000), UiLanguage.KO, UTC),
    )
    assertEquals(
        english(stops = listOf("Eval cells: 1: a", "The gateway waits up to 1.5 min for these to end, then closes the old session.")),
        dialog(ForceCut(cells = one), waitMs = 90_000),
    )
    assertEquals(
        english(stops = listOf("Eval cells: 1: a", "The gateway waits up to 0.5 min for these to end, then closes the old session.")),
        dialog(ForceCut(cells = one), waitMs = 30_000),
    )
    assertEquals(
        english(stops = listOf("Eval cells: 1: a", "The gateway waits up to 10 min for these to end, then closes the old session.")),
        dialog(ForceCut(cells = one), waitMs = 600_000),
    )
    assertEquals(
        english(stops = listOf("Eval cells: 1: a", "The gateway waits up to 9.5 min for these to end, then closes the old session.")),
        dialog(ForceCut(cells = one), waitMs = 570_000),
    )
    assertEquals(english(stops = listOf(NOTHING, "Some state could not be read: cells, tools.")), dialog(ForceCut(), unknown = listOf("cells", "tools")))
    assertEquals(english(stops = listOf("Monitors: 1: a", "Some state could not be read: cells.")), dialog(ForceCut(monitors = one), unknown = listOf("cells")))
}

/** Mutation guard 7: a count line names at most three of its items, by label, else id; a tool call by its tool. */
internal fun guardForceNames(rules: ForceSessionRules) {
    fun cells(list: List<ForcePreviewItem>) = rules.dialog(HELD.copy(cut = ForceCut(cells = list)), UiLanguage.EN, UTC).lines.let { it[it.size - 2].text }
    assertEquals("Eval cells: 3: a, b, c", cells(items("a", "b", "c")))
    assertEquals("Eval cells: 4: a, b, c…", cells(items("a", "b", "c", "d")))
    assertEquals("Eval cells: 3: watch, id-2, id-3", cells(listOf(ForcePreviewItem("id-1", "watch"), ForcePreviewItem("id-2", " "), ForcePreviewItem("id-3"))))
    assertEquals("an item without a name is counted but not listed", english(stops = listOf("Eval cells: 1", WAIT_5)),
        rules.dialog(HELD.copy(cut = ForceCut(cells = listOf(ForcePreviewItem()))), UiLanguage.EN, UTC))
    assertEquals("Eval cells: 2: a", cells(listOf(ForcePreviewItem(), ForcePreviewItem("a"))))
    val tools = listOf("read", "write", "edit", "bash").mapIndexed { i, name -> ForcePreviewTool("call-$i", name, "{}") }
    assertEquals(
        english(stops = listOf("Tool calls without a result: 4: read, write, edit…", WAIT_5)),
        rules.dialog(HELD.copy(cut = ForceCut(tools = tools)), UiLanguage.EN, UTC),
    )
    assertEquals(
        english(moves = listOf(RECENT, "Subtasks that keep running: 4 (reconnected to the new session): a, b, c…")),
        rules.dialog(HELD.copy(carry = ForceCarry(children = items("a", "b", "c", "d"))), UiLanguage.EN, UTC),
    )
}

/** Mutation guard 8: a preview that does not allow the change, or none yet, offers only Cancel under one line. */
internal fun guardForceClosed(rules: ForceSessionRules) {
    val reasons = listOf(
        "engine_not_ready" to ("The engine is not ready. Try again later." to "엔진이 아직 준비되지 않았습니다. 잠시 뒤 다시 시도하세요."),
        "maintenance" to ("An update or maintenance is running. Try again later." to "업데이트나 유지보수가 진행 중입니다. 잠시 뒤 다시 시도하세요."),
    )
    for ((reason, text) in reasons) {
        val closed = ForcePreview(reason = reason, turnRunning = true, carry = ForceCarry(works = 3), cut = ForceCut(cells = items("a")), blockers = listOf("goal"))
        assertEquals(reason, ForceDialog("New session", listOf(ForceDialogLine(text.first)), null, "Cancel"), rules.dialog(closed, UiLanguage.EN, UTC))
        assertEquals(reason, ForceDialog("새 세션", listOf(ForceDialogLine(text.second)), null, "취소"), rules.dialog(closed, UiLanguage.KO, UTC))
    }
    assertEquals(
        "a reason this app does not know is shown as the gateway named it",
        ForceDialog("New session", listOf(ForceDialogLine("engine_restarting")), null, "Cancel"),
        rules.dialog(ForcePreview(reason = "engine_restarting"), UiLanguage.EN, UTC),
    )
    assertEquals(ForceDialog("New session", emptyList(), null, "Cancel"), rules.dialog(ForcePreview(), UiLanguage.EN, UTC))
    assertEquals(ForceDialog("New session", listOf(ForceDialogLine("Loading…")), null, "Cancel"), rules.dialog(null, UiLanguage.EN, UTC))
    assertEquals(ForceDialog("새 세션", listOf(ForceDialogLine("불러오는 중…")), null, "취소"), rules.dialog(null, UiLanguage.KO, UTC))
}

/** Mutation guard 9: the sample preview reads as one dialog, the same lines in both languages. */
internal fun guardForceSample(rules: ForceSessionRules) {
    assertEquals(
        korean(
            listOf("지금 차례가 진행 중입니다. 이 차례가 끝나면 바로 바꿉니다."),
            listOf("최근 대화 일부", "열린 작업 2개", "열린 결정 1개", "끝나지 않은 목표: 릴리스 노트 초안을 끝낸다", "끝나지 않은 할 일 2개", "계속 도는 하위 작업 1개(새 세션에 다시 연결): 문서 조사"),
            listOf("eval 셀 2개: build watch, cell-2", "결과 없는 도구 호출 1개: web_search", "게이트웨이는 이 일들이 끝나기를 최대 5분 기다린 뒤 이전 세션을 닫습니다."),
            why = listOf("차례가 진행 중입니다", "끝나지 않은 목표가 있습니다", "끝나지 않은 할 일이 있습니다", "하위 작업이 돌고 있습니다", "eval 셀이 돌고 있습니다", "결과를 기다리는 도구 호출이 있습니다"),
        ),
        rules.dialog(SAMPLE_PREVIEW, UiLanguage.KO, SEOUL),
    )
    assertEquals(
        english(
            listOf("A turn is running now. The session changes right after this turn ends."),
            listOf(
                RECENT, "Open works: 2", "Open decisions: 1", "Unfinished goal: 릴리스 노트 초안을 끝낸다", "Unfinished todo items: 2",
                "Subtasks that keep running: 1 (reconnected to the new session): 문서 조사",
            ),
            listOf("Eval cells: 2: build watch, cell-2", "Tool calls without a result: 1: web_search", WAIT_5),
            why = listOf("A turn is running", "An unfinished goal", "Unfinished todo items", "Subtasks are running", "Eval cells are running", "A tool call has no result yet"),
        ),
        rules.dialog(SAMPLE_PREVIEW, UiLanguage.EN, UTC),
    )
}

/** Mutation guard 10: the status line shows while a change is scheduled or waits, and nothing once it ended. */
internal fun guardForceStatusLine(rules: ForceSessionRules) {
    val waiting = SessionForce(ForceState.Waiting, "2026-12-18T01:05:00.000Z", "2026-12-18T01:10:00.000Z")
    assertEquals("Forced change scheduled", rules.statusLine(SessionForce(ForceState.Scheduled), UiLanguage.EN, UTC))
    assertEquals("강제 교체 예약됨", rules.statusLine(SessionForce(ForceState.Scheduled), UiLanguage.KO, UTC))
    assertEquals("Forced change: waiting for background work (until 01:10)", rules.statusLine(waiting, UiLanguage.EN, UTC))
    assertEquals("강제 교체: 백그라운드 작업을 기다리는 중(10:10까지)", rules.statusLine(waiting, UiLanguage.KO, SEOUL))
    assertEquals("Forced change scheduled", rules.statusLine(waiting.copy(waitUntil = null), UiLanguage.EN, UTC))
    assertEquals("Forced change scheduled", rules.statusLine(waiting.copy(waitUntil = "later"), UiLanguage.EN, UTC))
    assertEquals(
        "a scheduled change does not read the wait time",
        "Forced change scheduled",
        rules.statusLine(SessionForce(ForceState.Scheduled, waitUntil = "2026-12-18T01:10:00.000Z"), UiLanguage.EN, UTC),
    )
    for (ended in listOf(ForceState.Done, ForceState.Failed)) {
        assertNull(ended.name, rules.statusLine(SessionForce(ended, waitUntil = "2026-12-18T01:10:00.000Z"), UiLanguage.EN, UTC))
    }
    assertNull(rules.statusLine(null, UiLanguage.EN, UTC))
}

/** Mutation guard 11: an agent conversation is always the plain change; main waits, is refused, goes plain or is held, and the confirm sends that frame. */
internal fun guardNewSessionStep(rules: ForceSessionRules) {
    assertEquals(NewSessionStep.Plain, rules.step("c-agent", null))
    assertEquals("an agent conversation never reads a preview", NewSessionStep.Plain, rules.step("c-agent", ForcePreview(reason = "maintenance")))
    assertEquals(NewSessionStep.Plain, rules.step("c-agent", HELD))
    assertEquals(NewSessionStep.Loading, rules.step("main", null))
    assertEquals(NewSessionStep.Unavailable, rules.step("main", ForcePreview(reason = "maintenance")))
    assertEquals("a refused preview is unavailable whatever it lists", NewSessionStep.Unavailable, rules.step("main", ForcePreview(blockers = listOf("goal"))))
    assertEquals(NewSessionStep.Plain, rules.step("main", CLEAR))
    assertEquals(NewSessionStep.Held, rules.step("main", HELD))
    assertEquals("a kind this app does not know still holds the change", NewSessionStep.Held, rules.step("main", CLEAR.copy(blockers = listOf("brand_new"))))
    assertEquals("""{"type":"conversation.rotate","conv":"c-agent"}""", rules.frame("c-agent", null))
    assertEquals("""{"type":"conversation.rotate","conv":"c-agent"}""", rules.frame("c-agent", HELD))
    assertNull("nothing is sent before the gateway answers", rules.frame("main", null))
    assertNull("a refused preview has no confirm", rules.frame("main", ForcePreview(reason = "maintenance", blockers = listOf("goal"))))
    assertEquals("""{"type":"conversation.rotate","conv":"main"}""", rules.frame("main", CLEAR))
    assertEquals("""{"type":"conversation.rotate","conv":"main","force":true}""", rules.frame("main", HELD))
}

/** Mutation guard 12: the plain confirm, for an agent conversation and for main when nothing holds the change. */
internal fun guardPlainConfirm(rules: ForceSessionRules) {
    val english = ForceDialog(
        "New session",
        listOf(
            ForceDialogLine("Start a new engine session for this conversation?"),
            ForceDialogLine("The transcript on screen stays, and part of the recent conversation is handed to the new session."),
        ),
        "New session",
        "Cancel",
    )
    val korean = ForceDialog(
        "새 세션",
        listOf(ForceDialogLine("이 대화의 엔진 세션을 새로 시작할까요?"), ForceDialogLine("화면의 기록은 그대로 남고, 최근 대화 일부를 새 세션에 넘겨 줍니다.")),
        "새 세션",
        "취소",
    )
    val busy = CLEAR.copy(turnRunning = true, carry = ForceCarry(works = 3), cut = ForceCut(cells = items("a")))
    assertEquals(english, rules.dialogOf("c-agent", null, UiLanguage.EN, UTC))
    assertEquals(korean, rules.dialogOf("c-agent", null, UiLanguage.KO, UTC))
    assertEquals("an agent conversation never shows a preview", english, rules.dialogOf("c-agent", HELD, UiLanguage.EN, UTC))
    assertEquals(english, rules.dialog(CLEAR, UiLanguage.EN, UTC))
    assertEquals("without blockers the preview's other fields are not shown", english, rules.dialog(busy, UiLanguage.EN, UTC))
    assertEquals(korean, rules.dialog(busy, UiLanguage.KO, UTC))
    assertFalse("the plain confirm forces nothing", rules.dialog(CLEAR, UiLanguage.EN, UTC).danger)
    assertTrue("the confirm of a held change forces it", rules.dialog(HELD, UiLanguage.EN, UTC).danger)
}

/** Mutation guard 13: each kind that holds the change has its own line, once and in the contract's order; a kind this app does not know reads as other work. */
internal fun guardHeldReasons(rules: ForceSessionRules) {
    val kinds = listOf(
        "main_turn" to ("A turn is running" to "차례가 진행 중입니다"),
        "dialog" to ("An approval dialog is open" to "승인 창이 열려 있습니다"),
        "question" to ("A question is open" to "질문이 열려 있습니다"),
        "goal" to ("An unfinished goal" to "끝나지 않은 목표가 있습니다"),
        "todo" to ("Unfinished todo items" to "끝나지 않은 할 일이 있습니다"),
        "children" to ("Subtasks are running" to "하위 작업이 돌고 있습니다"),
        "eval_cells" to ("Eval cells are running" to "eval 셀이 돌고 있습니다"),
        "terminals" to ("Background terminals are running" to "백그라운드 터미널이 돌고 있습니다"),
        "tool_calls" to ("A tool call has no result yet" to "결과를 기다리는 도구 호출이 있습니다"),
        "in_process_children" to ("Subtasks run inside the main session" to "main 안에서 하위 작업이 돌고 있습니다"),
        "other" to ("Other background work" to "다른 백그라운드 작업이 있습니다"),
    )
    fun held(blockers: List<String>) = CLEAR.copy(blockers = blockers)
    for ((kind, text) in kinds) {
        assertEquals(kind, english(why = listOf(text.first)), rules.dialog(held(listOf(kind)), UiLanguage.EN, UTC))
        assertEquals(
            kind,
            korean(listOf("바로 바꿉니다."), listOf("최근 대화 일부"), listOf("멈추는 일이 없습니다."), why = listOf(text.second)),
            rules.dialog(held(listOf(kind)), UiLanguage.KO, UTC),
        )
    }
    assertEquals("every kind shows", english(why = kinds.map { it.second.first }), rules.dialog(held(kinds.map { it.first }), UiLanguage.EN, UTC))
    assertEquals(
        "the lines follow the contract's order, whatever order the gateway sent",
        english(why = kinds.map { it.second.first }),
        rules.dialog(held(kinds.map { it.first }.reversed()), UiLanguage.EN, UTC),
    )
    assertEquals(english(why = listOf("A turn is running", "A question is open")), rules.dialog(held(listOf("question", "main_turn")), UiLanguage.EN, UTC))
    for (unknown in listOf("brand_new", "", "Goal", "goal ", "why")) {
        assertEquals(unknown, english(why = listOf("Other background work")), rules.dialog(held(listOf(unknown)), UiLanguage.EN, UTC))
    }
    assertEquals(
        "a kind shows once, and unknown kinds share the other line, which comes last",
        english(why = listOf("A turn is running", "An unfinished goal", "Other background work")),
        rules.dialog(held(listOf("brand_new", "goal", "other", "goal", "newer", "main_turn")), UiLanguage.EN, UTC),
    )
}

/** Mutation guard 14: a plain rotate the gateway held is known by its error code, for the main conversation only. */
internal fun guardRotationHeld(rules: ForceSessionRules) {
    assertTrue(rules.held("main", "turn_running"))
    assertTrue(rules.held("main", "rotation_held"))
    for (code in listOf(null, "", "force_agent_unsupported", "Turn_running", "rotation_held ", "held")) assertFalse(code.toString(), rules.held("main", code))
    for (code in listOf("turn_running", "rotation_held")) assertFalse(code, rules.held("c-agent", code))
}

internal fun forceSessionGuards(rules: ForceSessionRules) {
    guardForceConversation(rules)
    guardForcePreviewRead(rules)
    guardSessionForceRead(rules)
    guardForceWhen(rules)
    guardForceCarry(rules)
    guardForceCut(rules)
    guardForceNames(rules)
    guardForceClosed(rules)
    guardForceSample(rules)
    guardForceStatusLine(rules)
    guardNewSessionStep(rules)
    guardPlainConfirm(rules)
    guardHeldReasons(rules)
    guardRotationHeld(rules)
}

private const val FORCE_TARGET = "dev.zigmini.core.ForceSessionKt"

/** Every function of the file. A `$default` bridge only fills in English and the phone's zone; the static initializer only builds constants. */
private fun isForceTarget(name: String) = name != "<clinit>" && !name.endsWith("\$default")

/** Equivalent mutants by site, checked against `javap -c` of the compiled class; a recompile that moves them shows as new survivors. */
private val FORCE_EQUIVALENT_SITES: Map<Regex, String> = mapOf(
    Regex("commaList@ICONST_0#0:0to(?:1|-1)") to "the limit placeholder of joinToString\$default: its mask bit is set, so the default replaces it",
    Regex("commaList@BIPUSH#0:62to63") to "the added mask bit selects the default separator, the same comma and space that is passed",
    Regex("(?:forcePreviewOf|itemsAt|namesOf|cutLines)@BIPUSH#\\d+:10to(?:11|9)") to "the initial capacity hint of a mapped list; its elements are the same",
)

private val FORCE_EQUIVALENT: Map<Regex, String> by lazy {
    FORCE_EQUIVALENT_SITES + nullReturns(FORCE_TARGET, ::isForceTarget) + defaultMasks(FORCE_TARGET, ::isForceTarget) +
        zeroTestedSites(FORCE_TARGET, ::isForceTarget) + illTypedBooleanArguments(FORCE_TARGET, ::isForceTarget)
}

internal object ForceSessionMutator : CodeMutator(FORCE_TARGET, ::isForceTarget, FORCE_EQUIVALENT) {
    /** [bytes] as `ForceSessionKt` in its own loader, called through reflection. */
    fun rulesOf(bytes: ByteArray): ForceSessionRules {
        val methods = load(bytes).declaredMethods.associateBy { it.name }
        fun call(name: String, vararg args: Any?): Any? = try {
            methods.getValue(name).invoke(null, *args)
        } catch (e: InvocationTargetException) {
            throw e.targetException
        }
        return ForceSessionRules(
            { call("canForceSession", it) as Boolean },
            { call("newSessionLabel", it) as String },
            { call("forcePreviewOf", it) as ForcePreview },
            { call("sessionForceOf", it) as SessionForce? },
            { conv, preview, lang, zone -> call("newSessionDialog", conv, preview, lang, zone) as ForceDialog },
            { status, lang, zone -> call("sessionForceLine", status, lang, zone) as String? },
            { conv, preview -> call("newSessionStep", conv, preview) as NewSessionStep },
            { conv, preview -> call("newSessionFrame", conv, preview) as String? },
            { conv, code -> call("isRotationHeld", conv, code) as Boolean },
        )
    }
}

class ForceSessionGuardTest {
    @Test fun onlyTheMainConversationCanBeForced() = guardForceConversation(shippedForceSession)

    @Test fun aPreviewIsReadFieldByFieldAndMalformedFieldsAreEmpty() = guardForcePreviewRead(shippedForceSession)

    @Test fun aSessionForceFrameIsReadByItsState() = guardSessionForceRead(shippedForceSession)

    @Test fun theDialogSaysWhenTheSessionChanges() = guardForceWhen(shippedForceSession)

    @Test fun theDialogListsWhatMovesToTheNewSession() = guardForceCarry(shippedForceSession)

    @Test fun theDialogListsWhatStopsAndTheWaitNoteOnlyWhenTheGatewayWaits() = guardForceCut(shippedForceSession)

    @Test fun countLinesNameAtMostThreeItems() = guardForceNames(shippedForceSession)

    @Test fun aClosedOrUnansweredPreviewOffersOnlyCancel() = guardForceClosed(shippedForceSession)

    @Test fun theSamplePreviewReadsAsOneDialogInBothLanguages() = guardForceSample(shippedForceSession)

    @Test fun theStatusLineShowsOnlyWhileAChangeIsScheduledOrWaits() = guardForceStatusLine(shippedForceSession)

    @Test fun theStepAndTheConfirmFrameFollowTheConversationAndItsPreview() = guardNewSessionStep(shippedForceSession)

    @Test fun thePlainConfirmIsForAnAgentConversationAndForMainWithoutBlockers() = guardPlainConfirm(shippedForceSession)

    @Test fun everyKindThatHoldsTheChangeHasItsLineAndAnUnknownKindReadsAsOtherWork() = guardHeldReasons(shippedForceSession)

    @Test fun aHeldPlainRotateIsKnownByItsErrorCodeForMainOnly() = guardRotationHeld(shippedForceSession)

    /** Mutation guard: an equivalence entry that matches no mutant any more is stale and must be reported, not kept. */
    @Test fun everyEquivalentSiteStillMatchesAMutant() {
        val ids = ForceSessionMutator.all().map { it.id }
        val stale = FORCE_EQUIVALENT_SITES.keys.filter { site -> ids.none { site.matches(it) } }.map { it.pattern }
        assertEquals(emptyList<String>(), stale)
    }

    @Test fun theUnmutatedClassLoadedApartPassesEveryGuard() = forceSessionGuards(ForceSessionMutator.rulesOf(ForceSessionMutator.original))
}
