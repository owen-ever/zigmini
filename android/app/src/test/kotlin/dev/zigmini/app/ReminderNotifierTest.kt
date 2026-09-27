package dev.zigmini.app

import android.app.Notification
import android.app.NotificationManager
import dev.zigmini.core.ClientMessages
import dev.zigmini.core.parseEnvelope
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class ReminderNotifierTest {
    private val app = RuntimeEnvironment.getApplication()
    private val notifier = ReminderNotifier(app).also { it.ensureChannels() }
    private val shadow = shadowOf(app.getSystemService(NotificationManager::class.java))
    private val sent = mutableListOf<String>()

    private fun reminder(id: String, title: String) = parseEnvelope(
        """{"v":1,"id":"e-$id","ts":"2026-09-28T05:50:00.000Z","conv":"*","type":"reminder","data":{"id":"$id","title":"$title","start":"2026-09-28T15:00:00.000+09:00","end":null,"allDay":false,"minutesBefore":10,"note":"보험증 챙기기"}}""",
    )!!

    private fun titles() = shadow.allNotifications.map { it.extras.getCharSequence(Notification.EXTRA_TITLE).toString() }

    @Test
    fun aReminderPostsOneNotificationAndIsAcked() {
        assertTrue(notifier.handle(reminder("rem-1", "치과 예약")) { sent += it; true })
        assertEquals(listOf("치과 예약"), titles())
        assertEquals(listOf(ClientMessages.reminderAck("rem-1")), sent)
    }

    @Test
    fun aResentReminderReplacesItsNotification() {
        notifier.handle(reminder("rem-1", "치과 예약")) { sent += it; true }
        notifier.handle(reminder("rem-1", "치과 예약 (변경)")) { sent += it; true }
        assertEquals(listOf("치과 예약 (변경)"), titles())
        notifier.handle(reminder("rem-2", "회의")) { sent += it; true }
        assertEquals(setOf("치과 예약 (변경)", "회의"), titles().toSet())
        assertEquals(3, sent.size)
    }

    @Test
    fun otherEnvelopesAreIgnored() {
        val notice = parseEnvelope("""{"type":"notice","conv":"main","data":{"message":"hi"}}""")!!
        assertFalse(notifier.handle(notice) { sent += it; true })
        assertEquals(0, shadow.allNotifications.size)
        assertEquals(emptyList<String>(), sent)
    }
}
