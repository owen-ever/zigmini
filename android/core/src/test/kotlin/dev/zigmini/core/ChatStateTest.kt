package dev.zigmini.core

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull
import kotlin.test.assertTrue

private fun env(type: String, data: String, conv: String = MAIN_CONV) =
    parseEnvelope("""{"v":1,"id":"x","ts":"2026-09-26T06:00:00.000Z","conv":"$conv","type":"$type","data":$data}""")!!

private fun stored(seq: Int, type: String, data: String) =
    parseEnvelope("""{"v":1,"id":"h$seq","seq":$seq,"ts":"2026-09-26T06:00:00.000Z","conv":"$MAIN_CONV","type":"$type","data":$data}""")!!

class ChatStateTest {
    // Bug 91: '상태 확인', an inbox answer or a delete sent ZGW_DECISION_COMMAND to main as a user message the chat showed.
    @Test
    fun decisionInboxCommandsToMainAreNotChatMessages() {
        val command = { seq: Int, op: String ->
            stored(seq, "message.user", """{"text":"ZGW_DECISION_COMMAND {}","src":{"channel":"web","adapter":"decision-inbox"},"trust":"owner","decision_id":"d1","decision_operation":"$op"}""")
        }
        val history = listOf(stored(1, "message.user", """{"text":"진짜 메시지"}"""), command(2, "recheck"), command(3, "answer"), command(4, "cancel"))
        val s = ChatState().withHistory(history)
        assertEquals(listOf("u1"), s.items.map { it.key })
        assertEquals(listOf(false, true, true, true), history.map { it.isDecisionCommand })
        val live = s.apply(command(5, "recheck"))
        assertEquals(listOf("u1"), live.items.map { it.key })
        assertEquals(false, stored(6, "message.final", """{"itemId":"m","decision_operation":"recheck"}""").isDecisionCommand)
    }

    @Test
    fun olderPagesKeepItemKeysStableAndAStreamingAnswer() {
        val newer = listOf(stored(11, "message.user", """{"text":"둘"}"""), stored(12, "notice", """{"message":"n"}"""))
        val older = listOf(stored(9, "message.user", """{"text":"하나"}"""), stored(10, "message.final", """{"itemId":"m1","text":"답"}"""))
        val live = ChatState().withHistory(newer).apply(env("message.delta", """{"itemId":"m2","delta":"스트리밍"}"""))
        val merged = live.rebuiltFrom(older + newer)
        assertEquals(listOf("u9", "m1", "u11", "n12", "m2"), merged.items.map { it.key })
        assertEquals(live.items.map { it.key }, merged.items.takeLast(3).map { it.key })
        assertEquals("""{"type":"history.get","conv":"main","before":9,"limit":100}""", ClientMessages.historyGet(MAIN_CONV, before = 9, limit = 100))
        val page = parseEnvelope("""{"type":"history","conv":"main","data":{"conv":"main","mode":"before","hasMore":false,"events":[{"seq":3,"type":"notice","conv":"main","ts":"","data":{}}]}}""")!!.historyPage()
        assertEquals(HistoryPage("main", "before", page.events, hasMore = false, reset = false), page)
        assertEquals(3L, page.events.single().seq)
    }

    // Bug 880: only a page that the gateway made while an answer was being written has one.
    @Test
    fun aHistoryPageCarriesTheAnswerThatIsBeingWritten() {
        fun page(live: String) = parseEnvelope("""{"type":"history","conv":"main","ts":"t9","data":{"conv":"main","mode":"latest","events":[]$live}}""")!!.historyPage()
        assertEquals(LiveAnswer("m1", "앞부분", "t9"), page(""","live":{"itemId":"m1","text":"앞부분"}""").live)
        assertNull(page("").live)
    }

    /** Bug 880: the row stands under everything stored, grows with the next piece, outlives an older page and ends with its final. */
    @Test
    fun theAnswerOfAPageGrowsAtTheEndUntilItsFinal() {
        val page = listOf(stored(5, "message.user", """{"text":"둘"}"""))
        val older = listOf(stored(3, "message.user", """{"text":"하나"}"""))
        val opened = ChatState().withHistory(page).writing(LiveAnswer("m1", "앞부분", "t"), ChatState())
            .apply(stored(6, "notice", """{"message":"n"}""")).apply(env("message.delta", """{"itemId":"m1","delta":" 뒷부분"}"""))
        assertEquals(listOf("u5", "n6", "m1"), opened.items.map { it.key })
        assertEquals(ChatItem.Bot("m1", "t", "앞부분 뒷부분", streaming = true), opened.items.last())
        assertEquals(opened.items.last(), opened.rebuiltFrom(older + page).items.last())
        val done = opened.apply(stored(7, "message.final", """{"itemId":"m1","text":"다 쓴 답"}"""))
        assertEquals(ChatItem.Bot("m1", "t", "다 쓴 답", streaming = false, sourceSeq = 7), done.items.last())
        assertEquals(3, done.items.size)
    }

    /** Improvement 936: an answer that began at 18:40:58 and ended at 18:41:20 keeps its first time when it ends and when an older page comes in above it. */
    @Test
    fun anAnswerKeepsTheTimeItBeganWith() {
        fun frame(seq: Int?, time: String, type: String, data: String) =
            parseEnvelope("""{"type":"$type","conv":"main",${seq?.let { """"seq":$it,""" }.orEmpty()}"ts":"2026-12-30T18:$time.000Z","data":$data}""")!!
        val ended = frame(5, "41:20", "message.final", """{"itemId":"m","text":"so far so good"}""")
        val done = ChatState().apply(frame(null, "40:58", "message.delta", """{"itemId":"m","delta":"so far"}""")).apply(ended)
        val older = frame(4, "40:10", "message.user", """{"text":"how far?"}""")
        assertEquals("2026-12-30T18:40:58.000Z", (done.items.single() as ChatItem.Bot).ts)
        assertEquals("2026-12-30T18:40:58.000Z", (done.rebuiltFrom(listOf(older, ended)).items.last() as ChatItem.Bot).ts)
        assertEquals("2026-12-30T18:41:20.000Z", (ChatState().withHistory(listOf(older, ended)).items.last() as ChatItem.Bot).ts)
    }

    @Test
    fun historyRebuildsMessagesCardsAndRunningState() {
        val s = ChatState(lang = UiLanguage.KO).withHistory(
            listOf(
                env("message.user", """{"text":"안녕","trust":"owner-voice"}"""),
                env("turn.started", "{}"),
                env("message.final", """{"itemId":"m1","text":"**반가워요**"}"""),
                env("action.request", """{"actionId":"a1","conv":"main","method":"select","permission":true,"title":"권한 요청: write","options":["Allow once","Deny"],"deadlineAt":5}"""),
                env("action.resolved", """{"actionId":"a1","answer":{"kind":"value","value":"Allow once"},"by":"user"}"""),
                env("action.request", """{"actionId":"q1","conv":"main","method":"question","questions":[{"id":"db","header":"DB","question":"Which?","multiSelect":true,"options":[{"label":"SQLite"},{"label":"Postgres","description":"server"}]}]}"""),
                env("notice", """{"message":"작업을 중단했습니다.","level":"info"}"""),
                env("message.user", """{"text":"다른 대화"}""", conv = "c2"),
            ),
        )
        assertEquals(listOf("User", "Bot", "Action", "Action", "System"), s.items.map { it::class.simpleName })
        // A line of the gateway can be the first row of a day, so it keeps its time.
        assertEquals((s.items[0] as ChatItem.User).ts, (s.items[4] as ChatItem.System).ts)
        assertTrue((s.items[0] as ChatItem.User).voice)
        assertEquals("선택: 승인", (s.items[2] as ChatItem.Action).resolved)
        val question = s.items[3] as ChatItem.Action
        assertNull(question.resolved)
        assertEquals(listOf("SQLite", "Postgres"), question.request.questions.single().options.map { it.label })
        assertEquals(listOf("q1"), s.pendingActions.map { it.key })
        assertTrue(s.running)
        assertEquals("**반가워요**", s.lastAnswer)
    }

    @Test
    fun aPrecommentIsItsOwnLighterMessageAndNeverTheAnswer() {
        val s = ChatState().withHistory(listOf(
            stored(20, "message.user", """{"text":"로그 봐줘"}"""),
            stored(21, "message.precomment", """{"text":"로그를 읽는 중입니다"}"""),
            stored(22, "message.final", """{"itemId":"m1","text":"끝"}"""),
        ))
        assertEquals(listOf("u20", "p21", "m1"), s.items.map { it.key })
        val notice = s.items[1] as ChatItem.Bot
        assertTrue(notice.precomment)
        assertEquals("로그를 읽는 중입니다", notice.text)
        assertNull(notice.reference())
        assertEquals(false, (s.items[2] as ChatItem.Bot).precomment)
        assertEquals("끝", s.lastAnswer)
    }

    @Test
    fun streamingDeltasMergeIntoOneAnswerThatTheFinalReplaces() {
        var s = ChatState().apply(env("turn.started", "{}"))
        s = s.apply(env("message.delta", """{"itemId":"m9","delta":"반"}"""))
        s = s.apply(env("message.delta", """{"itemId":"m9","delta":"가워"}"""))
        assertEquals(ChatItem.Bot("m9", s.items.single().let { (it as ChatItem.Bot).ts }, "반가워", streaming = true), s.items.single())
        s = s.apply(env("message.final", """{"itemId":"m9","text":"반가워요!"}"""))
        s = s.apply(env("turn.completed", """{"status":"completed"}"""))
        assertEquals("반가워요!", (s.items.single() as ChatItem.Bot).text)
        assertEquals(false, (s.items.single() as ChatItem.Bot).streaming)
        assertEquals(false, s.running)
    }

    @Test
    fun questionAnswersAndTimeoutsReadLikeTheWebCard() {
        val answered = parseEnvelope("""{"type":"x","data":{"actionId":"q","by":"user","answer":{"kind":"question","answers":{"db":{"selected":["SQLite","Postgres"]},"n":{"selected":[],"text":"직접"}},"comment":"끝"}}}""")!!.obj
        assertEquals("답변: SQLite, Postgres / 직접 / 끝", resolvedLabel(answered, UiLanguage.KO))
        assertEquals("Answer: SQLite, Postgres / 직접 / 끝", resolvedLabel(answered))
        val timedOut = parseEnvelope("""{"type":"x","data":{"actionId":"a","by":"timeout","answer":{"kind":"cancel","reason":"기한이 지나 자동으로 취소했습니다."}}}""")!!.obj
        assertEquals("취소됨 (기한 만료) · 기한이 지나 자동으로 취소했습니다.", resolvedLabel(timedOut, UiLanguage.KO))
        assertEquals("Cancelled (expired) · 기한이 지나 자동으로 취소했습니다.", resolvedLabel(timedOut))
    }

    @Test
    fun actionFramesMatchTheGatewayActionAnswerShape() {
        assertEquals(
            """{"type":"input.action","conv":"main","data":{"actionId":"q1","answers":{"db":{"selected":["SQLite"],"text":"메모"}},"comment":""}}""",
            ClientMessages.action(MAIN_CONV, ActionAnswer.Questions("q1", mapOf("db" to QuestionAnswer(listOf("SQLite"), "메모")), "")),
        )
        assertEquals("""{"type":"input.action","conv":"main","data":{"actionId":"a1","cancel":true}}""", ClientMessages.action(MAIN_CONV, ActionAnswer.Cancel("a1")))
        assertEquals("""{"type":"input.interrupt","conv":"main","data":{}}""", ClientMessages.interrupt(MAIN_CONV))
    }

    @Test
    fun theDeviceIdIsTheFirstPartOfTheCredential() {
        assertEquals("0123456789abcdef", deviceIdOf("0123456789abcdef." + "a".repeat(64)))
    }

    @Test
    fun activityIsReadStrictlyFromSnapshotsAndUpdatesAndLeavesTheChatAlone() {
        val snapshot = env(
            "state.snapshot",
            """{"omo":"ready","activity":{"main":{"main":false,"works":1,"state":"busy","rev":7,"since":"later-field"},"c2":{"main":true,"works":0,"state":"idle","rev":8}}}""",
            conv = "*",
        )
        assertEquals(ActivitySnapshot(ConversationActivity(main = false, works = 1, state = ActivityState.Busy, rev = 7)), snapshot.snapshotActivity("main"))
        assertEquals(ActivitySnapshot(ConversationActivity(main = true, works = 0, state = ActivityState.Idle, rev = 8)), snapshot.snapshotActivity("c2"))
        assertEquals(ActivitySnapshot(null), snapshot.snapshotActivity("c3"))
        assertNull(snapshot.activityUpdate())
        // an older gateway's snapshot has no activity at all
        assertEquals(ActivitySnapshot(null), env("state.snapshot", """{"omo":"ready"}""", conv = "*").snapshotActivity("main"))
        assertNull(env("state.snapshot", """[]""", conv = "*").snapshotActivity("main"))
        assertNull(
            env(
                "state.snapshot",
                """{"activity":{"main":{"main":"false","works":1,"state":"busy","rev":7}}}""",
                conv = "*",
            ).snapshotActivity("main"),
        )
        assertEquals(
            ConversationActivity(main = true, works = 2, state = ActivityState.Unknown, rev = 9),
            env("activity.updated", """{"main":true,"works":2,"state":"unknown","rev":9}""").activityUpdate(),
        )
        for (malformed in listOf(
            """{"main":"true","works":1,"state":"busy","rev":7}""",
            """{"main":false,"works":-1,"state":"busy","rev":7}""",
            """{"main":false,"works":1.5,"state":"busy","rev":7}""",
            """{"main":false,"works":"1","state":"busy","rev":7}""",
            """{"main":false,"works":1,"state":"running","rev":7}""",
            """{"main":false,"works":1,"state":"busy","rev":7.5}""",
            """{"main":false,"works":1,"state":"busy","rev":-1}""",
            """{"main":false,"works":1,"state":"busy"}""",
            """[]""",
        )) assertNull(env("activity.updated", malformed).activityUpdate(), malformed)
        // only the two activity frames read as activity, and neither moves the chat's own running state
        assertNull(env("turn.started", """{"main":true,"works":1,"state":"busy","rev":1}""").activityUpdate())
        val chat = ChatState(omo = "ready")
        assertEquals(chat, chat.apply(env("activity.updated", """{"main":true,"works":1,"state":"busy","rev":1}""")))
        assertEquals(chat, chat.apply(snapshot))
    }

    private fun ChatState.keys() = items.map { it.key }

    @Test
    fun bug82ReconnectRaceMissedUserMessageGoesAboveTheEarlyStreamingAnswer() {
        val shown = ChatState().withHistory(listOf(stored(12, "message.user", """{"text":"앞 질문"}"""), stored(23, "message.final", """{"itemId":"m1","text":"앞 답"}""")))
        val streaming = shown.apply(env("message.delta", """{"itemId":"m2","delta":"답의 앞"}"""))
        val missed = listOf(
            stored(29, "message.user", """{"text":"질문"}"""),
            stored(35, "turn.started", "{}"),
            stored(39, "message.precomment", """{"text":"안내"}"""),
        ).fold(streaming) { s, e -> s.apply(e, fromHistory = true) }
        assertEquals(listOf("u12", "m1", "u29", "p39", "m2"), missed.keys())
        val done = missed.apply(stored(43, "message.final", """{"itemId":"m2","text":"답"}"""))
        assertEquals(listOf("u12", "m1", "u29", "p39", "m2"), done.keys())
        val answer = done.items.last() as ChatItem.Bot
        assertEquals(ChatItem.Bot("m2", answer.ts, "답", streaming = false, sourceSeq = 43), answer)
        assertTrue((done.items[3] as ChatItem.Bot).precomment)
    }

    @Test
    fun bug82AStoredEventIsAppliedOnceSoReplayedHistoryAddsNoRow() {
        val user = stored(29, "message.user", """{"text":"질문"}""")
        val final = stored(43, "message.final", """{"itemId":"m2","text":"답"}""")
        val once = ChatState().apply(user).apply(final)
        val replayed = listOf(user, final, stored(39, "message.precomment", """{"text":"안내"}"""), user, final)
            .fold(once) { s, e -> s.apply(e, fromHistory = true) }
        assertEquals(listOf("u29", "p39", "m2"), replayed.keys())
        assertEquals("답", replayed.lastAnswer)
        val late = replayed.apply(stored(20, "message.final", """{"itemId":"m0","text":"예전 답"}"""), fromHistory = true)
        assertEquals(listOf("m0", "u29", "p39", "m2"), late.keys())
        assertEquals("답", late.lastAnswer, "a missed older final does not replace the newest answer")
    }

    @Test
    fun bug82FinalMovesTheStreamingRowAboveRowsStoredAfterIt() {
        val s = ChatState().withHistory(listOf(stored(10, "message.user", """{"text":"하나"}""")))
            .apply(env("message.delta", """{"itemId":"m2","delta":"스트"}"""))
            .apply(stored(20, "message.user", """{"text":"둘"}"""))
        assertEquals(listOf("u10", "u20", "m2"), s.keys())
        assertEquals(listOf("u10", "m2", "u20"), s.apply(stored(15, "message.final", """{"itemId":"m2","text":"답"}""")).keys())
    }

    @Test
    fun bug82AnAnswerWithoutFinalKeepsItsPlaceAfterTurnCompleted() {
        val s = ChatState()
            .apply(env("message.delta", """{"itemId":"m2","delta":"끊긴 답"}"""))
            .apply(stored(30, "turn.completed", """{"status":"interrupted"}"""))
            .apply(stored(25, "message.user", """{"text":"놓친 질문"}"""), fromHistory = true)
            .apply(stored(31, "message.user", """{"text":"다음 질문"}"""))
            .apply(env("notice", """{"message":"알림"}"""))
            .apply(stored(28, "message.user", """{"text":"더 놓친 질문"}"""), fromHistory = true)
        assertEquals(listOf("u25", "u28", "m2", "u31", "n-l3"), s.keys())
    }
}
