package dev.zigmini.core

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull

private fun questionNotificationEnvelope(data: String, type: String = "question.notification") =
    parseEnvelope("""{"v":1,"id":"event-1","ts":"2026-10-01T01:00:00.000Z","conv":"main","type":"$type","data":$data}""")!!

class QuestionNotificationsTest {
    @Test
    fun parsesQuestionNotificationPayload() {
        val notification = questionNotificationEnvelope(
            """{"id":"question-1","conv":"work-1","actionId":"action-1","title":"확인이 필요합니다","text":"배포를 계속할까요?"}""",
        ).questionNotification()

        assertEquals(
            QuestionNotification(
                id = "question-1",
                conv = "work-1",
                actionId = "action-1",
                title = "확인이 필요합니다",
                text = "배포를 계속할까요?",
            ),
            notification,
        )
    }

    @Test
    fun rejectsMalformedAndForeignEnvelopes() {
        assertNull(questionNotificationEnvelope("""{"conv":"main","actionId":"a1","title":"t","text":"q"}""").questionNotification())
        assertNull(questionNotificationEnvelope("""{"id":"q1","conv":"","actionId":"a1","title":"t","text":"q"}""").questionNotification())
        assertNull(questionNotificationEnvelope("""{"id":"q1","conv":"main","actionId":"","title":"t","text":"q"}""").questionNotification())
        assertNull(questionNotificationEnvelope("\"not an object\"").questionNotification())
        assertNull(
            questionNotificationEnvelope(
                """{"id":"q1","conv":"main","actionId":"a1","title":"t","text":"q"}""",
                type = "notice",
            ).questionNotification(),
        )
    }

    @Test
    fun buildsQuestionNotificationAckFrame() {
        assertEquals(
            """{"type":"question.notification.ack","data":{"id":"question-1"}}""",
            questionNotificationAck("question-1"),
        )
    }
}
