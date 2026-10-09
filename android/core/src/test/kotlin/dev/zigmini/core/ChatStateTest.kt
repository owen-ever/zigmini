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

    @Test
    fun historyRebuildsMessagesCardsAndRunningState() {
        val s = ChatState().withHistory(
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
        assertEquals("답변: SQLite, Postgres / 직접 / 끝", resolvedLabel(answered))
        val timedOut = parseEnvelope("""{"type":"x","data":{"actionId":"a","by":"timeout","answer":{"kind":"cancel","reason":"기한이 지나 자동으로 취소했습니다."}}}""")!!.obj
        assertEquals("취소됨 (기한 만료) · 기한이 지나 자동으로 취소했습니다.", resolvedLabel(timedOut))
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
    fun deviceCookieIsReadOnlyFromAWellFormedSetCookie() {
        val value = "0123456789abcdef." + "a".repeat(64)
        assertEquals(value, parseDeviceCookie("zgw_device=$value; Path=/; HttpOnly; SameSite=Strict; Max-Age=34560000"))
        assertNull(parseDeviceCookie("zgw_device=short.secret; Path=/"))
        assertNull(parseDeviceCookie("other=$value"))
        assertEquals("0123456789abcdef", deviceIdOf(value))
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
}
