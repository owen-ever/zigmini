package dev.zigmini.core

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull

private fun reminderEnv(data: String, type: String = "reminder") =
    parseEnvelope("""{"v":1,"id":"e1","ts":"2026-09-28T05:50:00.000Z","conv":"*","type":"$type","data":$data}""")!!

class ReminderTest {
    @Test
    fun parsesAFullReminder() {
        val r = reminderEnv(
            """{"id":"rem-1","title":"치과 예약","start":"2026-09-28T15:00:00.000+09:00","end":"2026-09-28T16:00:00.000+09:00","allDay":false,"minutesBefore":10,"note":"보험증 챙기기"}""",
        ).reminder()
        assertEquals(
            Reminder("rem-1", "치과 예약", "2026-09-28T15:00:00.000+09:00", "2026-09-28T16:00:00.000+09:00", allDay = false, minutesBefore = 10, note = "보험증 챙기기"),
            r,
        )
    }

    @Test
    fun parsesAnAllDayReminderWithNullEnd() {
        val r = reminderEnv("""{"id":"rem-2","title":"휴가","start":"2026-09-28","end":null,"allDay":true,"minutesBefore":0,"note":""}""").reminder()
        assertEquals(Reminder("rem-2", "휴가", "2026-09-28", null, allDay = true, minutesBefore = 0, note = ""), r)
    }

    @Test
    fun malformedOrForeignEnvelopesGiveNull() {
        assertNull(reminderEnv("""{"title":"id 없음","start":"2026-09-28"}""").reminder())
        assertNull(reminderEnv("""{"id":"rem-3","start":"2026-09-28"}""").reminder())
        assertNull(reminderEnv("""{"id":"rem-4","title":"시작 없음"}""").reminder())
        assertNull(reminderEnv("\"문자열\"").reminder())
        assertNull(reminderEnv("""{"id":"rem-5","title":"t","start":"2026-09-28"}""", type = "notice").reminder())
    }

    @Test
    fun ackFrame() {
        assertEquals("""{"type":"reminder.ack","data":{"id":"rem-1"}}""", ClientMessages.reminderAck("rem-1"))
    }
}
