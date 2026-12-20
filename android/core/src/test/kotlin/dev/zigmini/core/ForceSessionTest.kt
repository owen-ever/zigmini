package dev.zigmini.core

import dev.zigmini.core.strings.ForceSessionStrings
import java.time.ZoneId
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

/** A turn is running; one subtask moves over; two eval cells and one tool call stop; a goal and two todo items are open. */
private const val SAMPLE = """{"available":true,"reason":null,"scheduled":null,"turnRunning":true,"dialogs":0,"questions":0,"waitMs":300000,
"carry":{"works":2,"decisions":1,"goal":{"objective":"릴리스 노트 초안을 끝낸다","status":"active"},
"todos":[{"phase":"Draft","content":"변경 목록 정리","status":"in_progress"},{"phase":"Draft","content":"검토 요청","status":"pending"}],
"children":[{"id":"st_01","label":"문서 조사","startedAt":"2026-12-18T01:00:00.000Z"}]},
"cut":{"cells":[{"id":"cell-1","label":"build watch"},{"id":"cell-2"}],"terminals":[],"monitors":[],
"tools":[{"id":"call-1","name":"web_search","args":"{\"query\":\"notes\"}"}],"inProcess":[],"other":[]},
"unknown":[],"blockers":["main_turn","goal","todo","children","eval_cells","tool_calls"]}"""

private const val HELD_INTRO =
    "A plain new session waits until these end. Change anyway: the gateway schedules the change, and the new session continues the work with a handoff note."
private const val WHY = "Why it is held"
private const val WHEN = "When"
private const val MOVES = "Moves to the new session"
private const val STOPS = "Stops when the old session closes"
private const val WAIT_5 = "The gateway waits up to 5 min for these to end, then closes the old session."

/** New session (plan force-rotate-6f7ef2d9, command 2): the three client frames, the tolerant readers, the step and the dialog text. */
class ForceSessionTest {
    private val seoul = ZoneId.of("Asia/Seoul")
    private val utc = ZoneId.of("UTC")

    /** A preview of a held change: an unfinished goal holds the plain one; nothing runs and nothing stops. */
    private val held = ForcePreview(available = true, waitMs = 300_000, blockers = listOf("goal"))

    /** A preview with nothing that holds the plain change. */
    private val clear = ForcePreview(available = true, waitMs = 300_000)

    private fun json(text: String) = GatewayJson.parseToJsonElement(text)

    private fun preview(text: String) = forcePreviewOf(json(text))

    private fun items(vararg ids: String) = ids.map { ForcePreviewItem(id = it) }

    /** The dialog's lines as text; a heading starts with "# ". */
    private fun lines(preview: ForcePreview?, lang: UiLanguage = UiLanguage.EN, zone: ZoneId = utc): List<String> =
        newSessionDialog(MAIN_CONV, preview, lang, zone).lines.map { if (it.heading) "# ${it.text}" else it.text }

    /** The lines under [heading], up to the next heading. */
    private fun section(preview: ForcePreview, heading: String, lang: UiLanguage = UiLanguage.EN, zone: ZoneId = utc): List<String> {
        val all = lines(preview, lang, zone)
        val at = all.indexOf("# $heading")
        assertTrue(at >= 0, "$heading is not a heading of $all")
        return all.drop(at + 1).takeWhile { !it.startsWith("# ") }
    }

    @Test fun theThreeClientFramesNameTheConversation() {
        assertEquals("""{"type":"conversation.force.preview","conv":"main"}""", ClientMessages.forcePreview(MAIN_CONV))
        assertEquals("""{"type":"conversation.rotate","conv":"main"}""", ClientMessages.rotate(MAIN_CONV))
        assertEquals("""{"type":"conversation.rotate","conv":"c-agent"}""", ClientMessages.rotate("c-agent"))
        assertEquals("""{"type":"conversation.rotate","conv":"main","force":true}""", ClientMessages.forceRotate(MAIN_CONV))
        assertEquals("""{"type":"conversation.force.preview","conv":"a\"b"}""", ClientMessages.forcePreview("a\"b"))
    }

    @Test fun onlyTheMainConversationCanBeForced() {
        assertTrue(canForceSession(MAIN_CONV))
        for (conv in listOf("c-agent", "", "Main", "main ")) assertFalse(canForceSession(conv), conv)
        assertEquals("New session", newSessionLabel())
        assertEquals("새 세션", newSessionLabel(UiLanguage.KO))
    }

    @Test fun aPreviewIsReadFieldByField() {
        assertEquals(
            ForcePreview(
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
            ),
            preview(SAMPLE),
        )
        assertEquals(
            ForcePreview(
                reason = "maintenance", scheduled = ForceScheduled("2026-12-18T01:05:00.000Z", "2026-12-18T01:10:00.000Z"),
                dialogs = 1, questions = 2, waitMs = 60_000,
                cut = ForceCut(terminals = items("t1"), monitors = listOf(ForcePreviewItem("m1", "ci")), inProcess = items("p1"), other = items("o1")),
                unknown = listOf("cells", "monitors"),
                blockers = listOf("question", "dialog"),
            ),
            preview(
                """{"available":false,"reason":"maintenance","scheduled":{"requestedAt":"2026-12-18T01:05:00.000Z","waitUntil":"2026-12-18T01:10:00.000Z"},
                "turnRunning":false,"dialogs":1,"questions":2,"waitMs":60000,"carry":{"works":0,"decisions":0,"goal":null,"todos":[],"children":[]},
                "cut":{"cells":[],"terminals":[{"id":"t1"}],"monitors":[{"id":"m1","label":"ci"}],"tools":[],"inProcess":[{"id":"p1"}],"other":[{"id":"o1"}]},
                "unknown":["cells","monitors"],"blockers":["question","dialog"]}""",
            ),
        )
    }

    @Test fun missingOrMalformedFieldsBecomeTheirEmptyDefaults() {
        assertEquals(ForcePreview(), forcePreviewOf(null))
        for (text in listOf("null", "[]", "\"x\"", "7", "{}")) assertEquals(ForcePreview(), preview(text), text)
        // a quoted boolean or number, a negative count and a value of another shape are all malformed
        assertEquals(
            ForcePreview(),
            preview(
                """{"available":"true","reason":5,"scheduled":"soon","turnRunning":1,"dialogs":"3","questions":-2,"waitMs":"300000",
                "carry":[],"cut":"none","unknown":"cells","blockers":"goal"}""",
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
            preview(
                """{"available":true,"reason":" ","scheduled":{"requestedAt":7,"waitUntil":8},"turnRunning":true,"dialogs":1.5,"waitMs":-1,
                "carry":{"works":"2","decisions":3,"goal":"ship","todos":[1,null,{"content":"left"},"x"],"children":{"id":"c"}},
                "cut":{"cells":[{"id":7,"label":8},{"label":"named"},null],"tools":[{"name":"read"},"x"],"monitors":"m"},
                "unknown":["cells",3,null,"tools"],"blockers":["goal",7,null,"brand_new","",{"kind":"todo"}]}""",
            ),
        )
        // a goal that is an object keeps the fields it has
        assertEquals(ForcePreviewGoal("ship", ""), preview("""{"carry":{"goal":{"objective":"ship","status":1}}}""").carry.goal)
    }

    @Test fun sessionForceFramesAreReadAndAnUnknownStateIsNothing() {
        assertEquals(
            SessionForce(ForceState.Waiting, "2026-12-18T01:05:00.000Z", "2026-12-18T01:10:00.000Z", listOf("cell-1", "call-1"), "m"),
            sessionForceOf(
                json("""{"state":"waiting","requestedAt":"2026-12-18T01:05:00.000Z","waitUntil":"2026-12-18T01:10:00.000Z","waiting":["cell-1",2,"call-1"],"message":"m"}"""),
            ),
        )
        assertEquals(SessionForce(ForceState.Scheduled), sessionForceOf(json("""{"state":"scheduled","requestedAt":5,"waitUntil":null,"waiting":"x","message":7}""")))
        assertEquals(SessionForce(ForceState.Done), sessionForceOf(json("""{"state":"done"}""")))
        assertEquals(SessionForce(ForceState.Failed, message = "engine"), sessionForceOf(json("""{"state":"failed","message":"engine"}""")))
        for (text in listOf("null", "[]", "{}", """{"state":"paused"}""", """{"state":7}""", """{"state":"Scheduled"}""")) assertNull(sessionForceOf(json(text)), text)
        assertNull(sessionForceOf(null))
    }

    @Test fun theDialogSaysWhenTheSessionChanges() {
        assertEquals(listOf("Now."), section(held, WHEN))
        assertEquals(listOf("바로 바꿉니다."), section(held, "언제 바꾸나요", UiLanguage.KO))
        assertEquals(listOf("A turn is running now. The session changes right after this turn ends."), section(held.copy(turnRunning = true), WHEN))
        assertEquals(listOf("2 open confirmations or questions must close first."), section(held.copy(dialogs = 2), WHEN))
        assertEquals(listOf("1 open confirmations or questions must close first."), section(held.copy(questions = 1), WHEN))
        assertEquals(listOf("3 open confirmations or questions must close first."), section(held.copy(dialogs = 1, questions = 2), WHEN))
        val scheduled = held.copy(scheduled = ForceScheduled("2026-12-18T01:05:00.000Z"))
        assertEquals(listOf("A forced change is already scheduled (requested 01:05)."), section(scheduled, WHEN))
        // every line that applies shows, in this order, and the time is in the phone's zone
        assertEquals(
            listOf(
                "강제 교체가 이미 예약되어 있습니다(요청 10:05).",
                "지금 차례가 진행 중입니다. 이 차례가 끝나면 바로 바꿉니다.",
                "열린 확인 창이나 질문 3개가 먼저 닫혀야 합니다.",
            ),
            section(scheduled.copy(turnRunning = true, dialogs = 1, questions = 2), "언제 바꾸나요", UiLanguage.KO, seoul),
        )
        // a time the app cannot read is shown as the gateway sent it
        assertEquals(listOf("A forced change is already scheduled (requested soon)."), section(held.copy(scheduled = ForceScheduled("soon")), WHEN))
    }

    @Test fun theDialogListsWhatMovesToTheNewSession() {
        assertEquals(listOf("Part of the recent conversation"), section(held, MOVES))
        val carry = ForceCarry(
            works = 2, decisions = 1, goal = ForcePreviewGoal("Ship the notes", "active"),
            todos = listOf(ForcePreviewTodo("Draft", "list", "pending"), ForcePreviewTodo("Draft", "review", "pending")),
            children = listOf(ForcePreviewItem("st_01", "research")),
        )
        assertEquals(
            listOf(
                "Part of the recent conversation", "Open works: 2", "Open decisions: 1", "Unfinished goal: Ship the notes", "Unfinished todo items: 2",
                "Subtasks that keep running: 1 (reconnected to the new session): research",
            ),
            section(held.copy(carry = carry), MOVES),
        )
        assertEquals(
            listOf("최근 대화 일부", "열린 작업 2개", "열린 결정 1개", "끝나지 않은 목표: Ship the notes", "끝나지 않은 할 일 2개", "계속 도는 하위 작업 1개(새 세션에 다시 연결): research"),
            section(held.copy(carry = carry), "새 세션으로 넘어가는 것", UiLanguage.KO),
        )
        // each line shows only for its own count
        assertEquals(listOf("Part of the recent conversation", "Open works: 1"), section(held.copy(carry = ForceCarry(works = 1)), MOVES))
        assertEquals(listOf("Part of the recent conversation", "Open decisions: 4"), section(held.copy(carry = ForceCarry(decisions = 4)), MOVES))
        assertEquals(listOf("Part of the recent conversation", "Unfinished todo items: 1"), section(held.copy(carry = ForceCarry(todos = listOf(ForcePreviewTodo()))), MOVES))
        // a goal is shown as written, braces included
        assertEquals(
            listOf("Part of the recent conversation", "Unfinished goal: keep {count} and {objective}"),
            section(held.copy(carry = ForceCarry(goal = ForcePreviewGoal("keep {count} and {objective}"))), MOVES),
        )
    }

    @Test fun theDialogListsWhatStopsAndTheWaitNoteOnlyWhenTheGatewayWaits() {
        assertEquals(listOf("Nothing stops."), section(held, STOPS))
        assertEquals(listOf("멈추는 일이 없습니다."), section(held, "이전 세션이 닫힐 때 멈추는 것", UiLanguage.KO))
        assertEquals(listOf("Eval cells: 1: a", WAIT_5), section(held.copy(cut = ForceCut(cells = items("a"))), STOPS))
        assertEquals(listOf("Background terminals: 2: a, b", WAIT_5), section(held.copy(cut = ForceCut(terminals = items("a", "b"))), STOPS))
        assertEquals(listOf("Tool calls without a result: 1: read", WAIT_5), section(held.copy(cut = ForceCut(tools = listOf(ForcePreviewTool("call-1", "read", "{}")))), STOPS))
        assertEquals(listOf("Subtasks inside the main session: 1: a", WAIT_5), section(held.copy(cut = ForceCut(inProcess = items("a"))), STOPS))
        assertEquals(listOf("Other background work: 1: a", WAIT_5), section(held.copy(cut = ForceCut(other = items("a"))), STOPS))
        // the gateway does not wait for monitors
        assertEquals(listOf("Monitors: 1: a"), section(held.copy(cut = ForceCut(monitors = items("a"))), STOPS))
        val all = ForceCut(items("c"), items("t"), items("m"), listOf(ForcePreviewTool(name = "read")), items("p"), items("o"))
        assertEquals(
            listOf(
                "eval 셀 1개: c", "백그라운드 터미널 1개: t", "감시 1개: m", "결과 없는 도구 호출 1개: read", "main 안에서 도는 하위 작업 1개: p", "다른 백그라운드 작업 1개: o",
                "게이트웨이는 이 일들이 끝나기를 최대 2분 기다린 뒤 이전 세션을 닫습니다.",
            ),
            section(held.copy(cut = all, waitMs = 120_000), "이전 세션이 닫힐 때 멈추는 것", UiLanguage.KO),
        )
        for ((waitMs, minutes) in listOf(90_000L to "1.5", 30_000L to "0.5", 600_000L to "10", 570_000L to "9.5")) {
            assertEquals(
                "The gateway waits up to $minutes min for these to end, then closes the old session.",
                section(held.copy(cut = ForceCut(cells = items("a")), waitMs = waitMs), STOPS).last(),
            )
        }
        // state the gateway could not read is named after everything else
        assertEquals(listOf("Nothing stops.", "Some state could not be read: cells, tools."), section(held.copy(unknown = listOf("cells", "tools")), STOPS))
        assertEquals(
            listOf("감시 1개: a", "일부 상태를 읽지 못했습니다: cells."),
            section(held.copy(cut = ForceCut(monitors = items("a")), unknown = listOf("cells")), "이전 세션이 닫힐 때 멈추는 것", UiLanguage.KO),
        )
    }

    @Test fun countLinesShowAtMostThreeNames() {
        fun cells(list: List<ForcePreviewItem>) = section(held.copy(cut = ForceCut(cells = list)), STOPS).first()
        assertEquals("Eval cells: 3: a, b, c", cells(items("a", "b", "c")))
        assertEquals("Eval cells: 4: a, b, c…", cells(items("a", "b", "c", "d")))
        // the label names an item; its id only when the label is missing or blank
        assertEquals("Eval cells: 3: watch, id-2, id-3", cells(listOf(ForcePreviewItem("id-1", "watch"), ForcePreviewItem("id-2", " "), ForcePreviewItem("id-3"))))
        // an item without a name is counted but not listed
        assertEquals("Eval cells: 1", cells(listOf(ForcePreviewItem())))
        assertEquals("Eval cells: 2: a", cells(listOf(ForcePreviewItem(), ForcePreviewItem("a"))))
        // a tool call is named by its tool, and subtasks follow the same rule
        val tools = listOf("read", "write", "edit", "bash").mapIndexed { i, name -> ForcePreviewTool("call-$i", name, "{}") }
        assertEquals("Tool calls without a result: 4: read, write, edit…", section(held.copy(cut = ForceCut(tools = tools)), STOPS).first())
        assertEquals(
            "Subtasks that keep running: 4 (reconnected to the new session): a, b, c…",
            section(held.copy(carry = ForceCarry(children = items("a", "b", "c", "d"))), MOVES).last(),
        )
    }

    @Test fun anUnavailablePreviewShowsOnlyItsReasonAndCancel() {
        val reasons = listOf(
            "engine_not_ready" to ("The engine is not ready. Try again later." to "엔진이 아직 준비되지 않았습니다. 잠시 뒤 다시 시도하세요."),
            "maintenance" to ("An update or maintenance is running. Try again later." to "업데이트나 유지보수가 진행 중입니다. 잠시 뒤 다시 시도하세요."),
        )
        for ((reason, text) in reasons) {
            val closed = ForcePreview(reason = reason, turnRunning = true, carry = ForceCarry(works = 3), cut = ForceCut(cells = items("a")), blockers = listOf("goal"))
            assertEquals(ForceDialog("New session", listOf(ForceDialogLine(text.first)), null, "Cancel"), newSessionDialog(MAIN_CONV, closed, UiLanguage.EN, utc), reason)
            assertEquals(ForceDialog("새 세션", listOf(ForceDialogLine(text.second)), null, "취소"), newSessionDialog(MAIN_CONV, closed, UiLanguage.KO, utc), reason)
        }
        // a reason this app does not know is shown as the gateway named it; without a reason there is no line
        assertEquals(listOf("engine_restarting"), lines(ForcePreview(reason = "engine_restarting")))
        assertEquals(emptyList(), lines(ForcePreview()))
    }

    @Test fun untilTheGatewayAnswersTheDialogOnlyWaits() {
        assertEquals(ForceDialog("New session", listOf(ForceDialogLine("Loading…")), null, "Cancel"), newSessionDialog(MAIN_CONV, null, UiLanguage.EN, utc))
        assertEquals(ForceDialog("새 세션", listOf(ForceDialogLine("불러오는 중…")), null, "취소"), newSessionDialog(MAIN_CONV, null, UiLanguage.KO, utc))
    }

    @Test fun theSamplePreviewReadsAsOneDialogInBothLanguages() {
        val sample = preview(SAMPLE)
        assertEquals(
            ForceDialog(
                "새 세션이 막혀 있습니다",
                listOf(
                    ForceDialogLine("보통 새 세션은 이 일들이 끝날 때까지 기다립니다. 강제로 바꾸면 게이트웨이가 교체를 예약하고, 새 세션이 인계 메모로 일을 이어서 합니다."),
                    ForceDialogLine("막힌 이유", heading = true),
                    ForceDialogLine("차례가 진행 중입니다"),
                    ForceDialogLine("끝나지 않은 목표가 있습니다"),
                    ForceDialogLine("끝나지 않은 할 일이 있습니다"),
                    ForceDialogLine("하위 작업이 돌고 있습니다"),
                    ForceDialogLine("eval 셀이 돌고 있습니다"),
                    ForceDialogLine("결과를 기다리는 도구 호출이 있습니다"),
                    ForceDialogLine("언제 바꾸나요", heading = true),
                    ForceDialogLine("지금 차례가 진행 중입니다. 이 차례가 끝나면 바로 바꿉니다."),
                    ForceDialogLine("새 세션으로 넘어가는 것", heading = true),
                    ForceDialogLine("최근 대화 일부"),
                    ForceDialogLine("열린 작업 2개"),
                    ForceDialogLine("열린 결정 1개"),
                    ForceDialogLine("끝나지 않은 목표: 릴리스 노트 초안을 끝낸다"),
                    ForceDialogLine("끝나지 않은 할 일 2개"),
                    ForceDialogLine("계속 도는 하위 작업 1개(새 세션에 다시 연결): 문서 조사"),
                    ForceDialogLine("이전 세션이 닫힐 때 멈추는 것", heading = true),
                    ForceDialogLine("eval 셀 2개: build watch, cell-2"),
                    ForceDialogLine("결과 없는 도구 호출 1개: web_search"),
                    ForceDialogLine("게이트웨이는 이 일들이 끝나기를 최대 5분 기다린 뒤 이전 세션을 닫습니다."),
                ),
                "강제로 바꾸기",
                "취소",
                danger = true,
            ),
            newSessionDialog(MAIN_CONV, sample, UiLanguage.KO, seoul),
        )
        assertEquals(
            listOf(
                HELD_INTRO,
                "# Why it is held",
                "A turn is running",
                "An unfinished goal",
                "Unfinished todo items",
                "Subtasks are running",
                "Eval cells are running",
                "A tool call has no result yet",
                "# When",
                "A turn is running now. The session changes right after this turn ends.",
                "# Moves to the new session",
                "Part of the recent conversation",
                "Open works: 2",
                "Open decisions: 1",
                "Unfinished goal: 릴리스 노트 초안을 끝낸다",
                "Unfinished todo items: 2",
                "Subtasks that keep running: 1 (reconnected to the new session): 문서 조사",
                "# Stops when the old session closes",
                "Eval cells: 2: build watch, cell-2",
                "Tool calls without a result: 1: web_search",
                WAIT_5,
            ),
            lines(sample),
        )
        assertEquals("Change anyway", newSessionDialog(MAIN_CONV, sample, UiLanguage.EN, utc).confirm)
    }

    @Test fun aPreviewWithoutBlockersAndAnAgentConversationGetThePlainConfirm() {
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
        assertEquals(english, newSessionDialog(MAIN_CONV, clear, UiLanguage.EN, utc))
        assertEquals(korean, newSessionDialog(MAIN_CONV, clear, UiLanguage.KO, utc))
        // an agent conversation asks the gateway nothing: it has no preview, and one it never asked for is not read
        assertEquals(english, newSessionDialog("c-agent", null, UiLanguage.EN, utc))
        assertEquals(korean, newSessionDialog("c-agent", held, UiLanguage.KO, utc))
    }

    @Test fun everyKindThatHoldsTheChangeHasItsLineAndAnUnknownKindReadsAsOtherWork() {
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
        val all = held.copy(blockers = kinds.map { it.first })
        assertEquals(kinds.map { it.second.first }, section(all, WHY))
        assertEquals(kinds.map { it.second.second }, section(all, "막힌 이유", UiLanguage.KO))
        // the lines follow the contract's order, whatever order the gateway sent, and each kind shows once
        assertEquals(kinds.map { it.second.first }, section(held.copy(blockers = kinds.map { it.first }.reversed()), WHY))
        assertEquals(listOf("A turn is running", "A question is open"), section(held.copy(blockers = listOf("question", "main_turn", "question")), WHY))
        // a kind this app does not know reads as other work, on the one other line, which comes last
        assertEquals(listOf("An unfinished goal", "Other background work"), section(held.copy(blockers = listOf("brand_new", "goal", "other", "")), WHY))
        // the held dialog names itself, says why first, and its confirm forces the change
        val dialog = newSessionDialog(MAIN_CONV, held, UiLanguage.EN, utc)
        assertEquals("New session is held", dialog.title)
        assertEquals("Change anyway", dialog.confirm)
        assertTrue(dialog.danger)
        assertEquals(listOf(HELD_INTRO, "# Why it is held", "An unfinished goal", "# When"), lines(held).take(4))
        val korean = newSessionDialog(MAIN_CONV, held, UiLanguage.KO, utc)
        assertEquals("새 세션이 막혀 있습니다" to "강제로 바꾸기", korean.title to korean.confirm)
    }

    @Test fun theStepDecidesWhatTheDialogOffersAndWhichFrameItsConfirmSends() {
        assertEquals(NewSessionStep.Plain, newSessionStep("c-agent", null))
        assertEquals(NewSessionStep.Plain, newSessionStep("c-agent", held))
        assertEquals(NewSessionStep.Loading, newSessionStep(MAIN_CONV, null))
        assertEquals(NewSessionStep.Unavailable, newSessionStep(MAIN_CONV, ForcePreview(reason = "maintenance", blockers = listOf("goal"))))
        assertEquals(NewSessionStep.Plain, newSessionStep(MAIN_CONV, clear))
        assertEquals(NewSessionStep.Held, newSessionStep(MAIN_CONV, held))
        assertEquals("""{"type":"conversation.rotate","conv":"c-agent"}""", newSessionFrame("c-agent", null))
        assertNull(newSessionFrame(MAIN_CONV, null))
        assertNull(newSessionFrame(MAIN_CONV, ForcePreview(reason = "maintenance")))
        assertEquals("""{"type":"conversation.rotate","conv":"main"}""", newSessionFrame(MAIN_CONV, clear))
        assertEquals("""{"type":"conversation.rotate","conv":"main","force":true}""", newSessionFrame(MAIN_CONV, held))
    }

    @Test fun aHeldPlainRotateIsKnownByItsErrorCodeForMainOnly() {
        assertTrue(isRotationHeld(MAIN_CONV, "turn_running"))
        assertTrue(isRotationHeld(MAIN_CONV, "rotation_held"))
        for (code in listOf(null, "", "force_agent_unsupported", "Turn_running")) assertFalse(isRotationHeld(MAIN_CONV, code), code.toString())
        for (code in listOf("turn_running", "rotation_held")) assertFalse(isRotationHeld("c-agent", code), code)
    }

    @Test fun theStatusLineShowsScheduledAndWaitingAndNothingOnceTheChangeEnded() {
        val waiting = SessionForce(ForceState.Waiting, "2026-12-18T01:05:00.000Z", "2026-12-18T01:10:00.000Z")
        assertEquals("Forced change scheduled", sessionForceLine(SessionForce(ForceState.Scheduled), UiLanguage.EN, utc))
        assertEquals("강제 교체 예약됨", sessionForceLine(SessionForce(ForceState.Scheduled), UiLanguage.KO, utc))
        assertEquals("Forced change: waiting for background work (until 01:10)", sessionForceLine(waiting, UiLanguage.EN, utc))
        assertEquals("강제 교체: 백그라운드 작업을 기다리는 중(10:10까지)", sessionForceLine(waiting, UiLanguage.KO, seoul))
        // without a time it can read, the line says only that the change is scheduled
        assertEquals("Forced change scheduled", sessionForceLine(waiting.copy(waitUntil = null), UiLanguage.EN, utc))
        assertEquals("Forced change scheduled", sessionForceLine(waiting.copy(waitUntil = "later"), UiLanguage.EN, utc))
        for (ended in listOf(ForceState.Done, ForceState.Failed)) assertNull(sessionForceLine(SessionForce(ended), UiLanguage.EN, utc), ended.name)
        assertNull(sessionForceLine(null, UiLanguage.EN, utc))
    }

    @Test fun theDictionaryHasBothLanguagesAndTheSamePlaceholders() {
        assertEquals(emptyList(), I18n.blankKeys(ForceSessionStrings))
        val placeholder = Regex("""\{(\w+)\}""")
        for ((key, value) in ForceSessionStrings) {
            val en = placeholder.findAll(value.first).map { it.groupValues[1] }.toSet()
            val ko = placeholder.findAll(value.second).map { it.groupValues[1] }.toSet()
            assertEquals(en, ko, key)
        }
    }
}
