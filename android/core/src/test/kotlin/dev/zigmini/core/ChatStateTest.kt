package dev.zigmini.core

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull
import kotlin.test.assertTrue

private fun env(type: String, data: String, conv: String = MAIN_CONV) =
    parseEnvelope("""{"v":1,"id":"x","ts":"2026-09-26T06:00:00.000Z","conv":"$conv","type":"$type","data":$data}""")!!

class ChatStateTest {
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
}
