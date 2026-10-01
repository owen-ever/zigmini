package dev.zigmini.app

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.media.AudioManager
import dev.zigmini.core.ClientMessages
import dev.zigmini.core.parseEnvelope
import dev.zigmini.core.questionNotificationAck
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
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

    private fun question(id: String, title: String, text: String = "계속할까요?") = parseEnvelope(
        """{"v":1,"id":"e-$id","ts":"2026-10-01T01:00:00.000Z","conv":"main","type":"question.notification","data":{"id":"$id","conv":"main","actionId":"action-$id","title":"$title","text":"$text"}}""",
    )!!

    private fun titles() = shadow.allNotifications.map { it.extras.getCharSequence(Notification.EXTRA_TITLE).toString() }

    private fun assertVibratingChannel(notification: Notification, expectedChannel: String) {
        assertEquals(expectedChannel, notification.channelId)
        val channel = app.getSystemService(NotificationManager::class.java).getNotificationChannel(notification.channelId)
        assertNull(channel.sound)
        assertTrue(channel.shouldVibrate())
        assertTrue(channel.importance >= NotificationManager.IMPORTANCE_DEFAULT)
        assertNull(channel.vibrationPattern)
    }

    @Test
    fun everyNotificationIsVibrationOnlyInSoundAndVibrateModes() {
        val audio = app.getSystemService(AudioManager::class.java)
        val manager = app.getSystemService(NotificationManager::class.java)
        for (mode in listOf(AudioManager.RINGER_MODE_NORMAL, AudioManager.RINGER_MODE_VIBRATE)) {
            audio.ringerMode = mode
            assertEquals(mode, audio.ringerMode)
            assertTrue(notifier.handle(reminder("mode-reminder-$mode", "reminder-$mode")) { true })
            assertTrue(notifier.handle(question("mode-question-$mode", "question-$mode")) { true })
            (shadow.allNotifications + notifier.connectionNotification()).forEach { notification ->
                val channel = manager.getNotificationChannel(notification.channelId)
                assertNull("No notification sound in ringer mode $mode", channel.sound)
                assertTrue("Vibration remains enabled in ringer mode $mode", channel.shouldVibrate())
                assertNull("Use the platform default vibration in ringer mode $mode", channel.vibrationPattern)
                assertEquals(Notification.GROUP_ALERT_ALL, notification.groupAlertBehavior)
            }
        }
    }

    @Test
    fun versionedChannelsMigrateLegacyChannelsAndRequestVibration() {
        val manager = app.getSystemService(NotificationManager::class.java)
        listOf(
            NotificationChannel("reminders_v2", "beta.3 reminders", NotificationManager.IMPORTANCE_HIGH),
            NotificationChannel("questions_v1", "beta.3 questions", NotificationManager.IMPORTANCE_HIGH),
            NotificationChannel("connection_v2", "beta.3 connection", NotificationManager.IMPORTANCE_DEFAULT).apply {
                setSound(null, null)
            },
        ).forEach { channel ->
            channel.vibrationPattern = longArrayOf(0, 250)
            manager.createNotificationChannel(channel)
        }

        notifier.ensureChannels()

        listOf(
            ReminderNotifier.CHANNEL_REMINDERS,
            ReminderNotifier.CHANNEL_QUESTIONS,
            ReminderNotifier.CHANNEL_CONNECTION,
        ).forEach { id ->
            val channel = manager.getNotificationChannel(id)
            assertNotNull(channel)
            assertNull("$id must never play sound", channel.sound)
            assertTrue("$id should request vibration", channel.shouldVibrate())
            assertTrue("$id must allow vibration alerts", channel.importance >= NotificationManager.IMPORTANCE_DEFAULT)
            assertNull("$id should use the platform default vibration", channel.vibrationPattern)
        }
        assertTrue(ReminderNotifier.CHANNEL_REMINDERS != "reminders_v2")
        assertTrue(ReminderNotifier.CHANNEL_QUESTIONS != "questions_v1")
        assertTrue(ReminderNotifier.CHANNEL_CONNECTION != "connection_v2")
    }

    @Test
    fun aReminderPostsOneNotificationAndIsAcked() {
        assertTrue(notifier.handle(reminder("rem-1", "치과 예약")) { sent += it; true })
        assertEquals(listOf("치과 예약"), titles())
        assertEquals(listOf(ClientMessages.reminderAck("rem-1")), sent)
        val posted = shadow.allNotifications.single()
        assertVibratingChannel(posted, ReminderNotifier.CHANNEL_REMINDERS)
        assertTrue(posted.flags and Notification.FLAG_ONLY_ALERT_ONCE != 0)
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
    fun aResentQuestionReplacesItsNotificationAndRetriesAck() {
        assertTrue(notifier.handle(question("question-1", "확인이 필요합니다")) { sent += it; false })
        assertTrue(notifier.handle(question("question-1", "확인이 필요합니다 (변경)")) { sent += it; true })

        assertEquals(listOf("확인이 필요합니다 (변경)"), titles())
        assertEquals(
            listOf(questionNotificationAck("question-1"), questionNotificationAck("question-1")),
            sent,
        )
        val posted = shadow.allNotifications.single()
        assertEquals("계속할까요?", posted.extras.getCharSequence(Notification.EXTRA_TEXT))
        assertVibratingChannel(posted, ReminderNotifier.CHANNEL_QUESTIONS)
        assertTrue(posted.flags and Notification.FLAG_ONLY_ALERT_ONCE != 0)
        assertNotNull(posted.contentIntent)
    }

    @Test
    fun aBlockedQuestionChannelDoesNotPostOrAck() {
        val manager = app.getSystemService(NotificationManager::class.java)
        manager.deleteNotificationChannel(ReminderNotifier.CHANNEL_QUESTIONS)
        manager.createNotificationChannel(
            NotificationChannel(ReminderNotifier.CHANNEL_QUESTIONS, "blocked", NotificationManager.IMPORTANCE_NONE),
        )

        assertFalse(notifier.handle(question("question-1", "확인")) { sent += it; true })
        assertEquals(emptyList<Notification>(), shadow.allNotifications)
        assertEquals(emptyList<String>(), sent)
    }

    @Test
    fun persistentConnectionNotificationRequestsVibrationOnlyOnce() {
        val notification = notifier.connectionNotification()

        assertVibratingChannel(notification, ReminderNotifier.CHANNEL_CONNECTION)
        assertTrue(notification.flags and Notification.FLAG_ONLY_ALERT_ONCE != 0)
        assertTrue(notification.flags and Notification.FLAG_ONGOING_EVENT != 0)
    }

    @Test
    fun otherEnvelopesAreIgnored() {
        val notice = parseEnvelope("""{"type":"notice","conv":"main","data":{"message":"hi"}}""")!!
        assertFalse(notifier.handle(notice) { sent += it; true })
        assertEquals(0, shadow.allNotifications.size)
        assertEquals(emptyList<String>(), sent)
    }
}
