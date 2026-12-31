package dev.zigmini.app

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.graphics.Bitmap
import android.graphics.drawable.BitmapDrawable
import android.graphics.drawable.Icon
import android.media.AudioManager
import dev.zigmini.core.ClientMessages
import dev.zigmini.core.NotifyTarget
import dev.zigmini.core.gatewayChannelId
import dev.zigmini.core.gatewayNotificationId
import dev.zigmini.core.parseEnvelope
import dev.zigmini.core.questionNotificationAck
import dev.zigmini.core.replyNotificationAck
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
    private val gw = NotifyGateway("a".repeat(32), "지그", null)
    private val reminders = gatewayChannelId(ReminderNotifier.CHANNEL_REMINDERS, gw.id)
    private val questions = gatewayChannelId(ReminderNotifier.CHANNEL_QUESTIONS, gw.id)

    private fun reminder(id: String, title: String) = parseEnvelope(
        """{"v":1,"id":"e-$id","ts":"2026-09-28T05:50:00.000Z","conv":"*","type":"reminder","data":{"id":"$id","title":"$title","start":"2026-09-28T15:00:00.000+09:00","end":null,"allDay":false,"minutesBefore":10,"note":"보험증 챙기기"}}""",
    )!!

    private fun question(id: String, title: String, text: String = "계속할까요?", actionId: String = "action-$id") = parseEnvelope(
        """{"v":1,"id":"e-$id","ts":"2026-10-01T01:00:00.000Z","conv":"main","type":"question.notification","data":{"id":"$id","conv":"main","actionId":"$actionId","title":"$title","text":"$text"}}""",
    )!!

    private fun reply(id: String, work: Boolean = false) = parseEnvelope(
        """{"type":"reply.notification","conv":"*","data":{"id":"$id","conv":"main","title":"새 답장","text":"완료했습니다"${if (work) ""","workId":"work-fixture"""" else ""}}}""",
    )!!

    @Test fun aReplyUsesTheSilentChannelAndOpensChat() {
        assertTrue(notifier.handle(gw, reply("reply-main")) { sent += it; true })
        val posted = shadow.allNotifications.single()
        assertVibratingChannel(posted, questions)
        assertEquals("새 답장\n완료했습니다", posted.extras.getCharSequence(Notification.EXTRA_BIG_TEXT).toString())
        assertEquals(NotifyTarget(gw.id, "chat", "reply-main"), ReminderNotifier.notifyTargetOf(shadowOf(posted.contentIntent).savedIntent))
        assertEquals(listOf(replyNotificationAck("reply-main")), sent)
    }

    @Test fun lostAckDismissalAndNotifierRestartReackWithoutPostingAgain() {
        assertTrue(notifier.handle(gw, reply("lost-ack")) { sent += it; false })
        app.getSystemService(NotificationManager::class.java).cancelAll()
        assertTrue(ReminderNotifier(app).handle(gw, reply("lost-ack")) { sent += it; true })
        assertTrue(shadow.allNotifications.isEmpty())
        assertEquals(listOf(replyNotificationAck("lost-ack"), replyNotificationAck("lost-ack")), sent)
    }

    @Test fun identicalReplyTextStillPostsDistinctMainAndWorkOccurrencesPerGateway() {
        val other = NotifyGateway("b".repeat(32), "오피스", null)
        assertTrue(notifier.handle(gw, reply("one")) { true })
        assertTrue(notifier.handle(gw, reply("two", work = true)) { true })
        assertTrue(notifier.handle(other, reply("one")) { true })
        assertEquals(3, shadow.allNotifications.size)
        app.getSystemService(NotificationManager::class.java).cancelAll()
        assertTrue(ReminderNotifier(app).handle(other, reply("one")) { true })
        assertTrue(shadow.allNotifications.isEmpty())
    }

    @Test fun aBlockedReplyChannelDoesNotPostPersistOrAck() {
        val manager = app.getSystemService(NotificationManager::class.java)
        manager.createNotificationChannel(NotificationChannel(questions, "blocked", NotificationManager.IMPORTANCE_NONE))
        assertFalse(notifier.handle(gw, reply("blocked")) { sent += it; true })
        assertTrue(sent.isEmpty())
        assertTrue(shadow.allNotifications.isEmpty())
        assertFalse(app.getSharedPreferences("reply-receipts-${gw.id}", 0).contains("blocked"))
    }

    @Test fun chatFramesDoNotPostAndRemovingAGatewayClearsItsReceipts() {
        assertFalse(notifier.handle(gw, parseEnvelope("""{"type":"message.final","conv":"main","data":{"text":"reply"}}""")!!) { true })
        notifier.handle(gw, reply("forgotten")) { true }
        notifier.forgetGateway(gw.id)
        assertFalse(app.getSharedPreferences("reply-receipts-${gw.id}", 0).contains("forgotten"))
        assertTrue(notifier.handle(gw, reply("forgotten")) { true })
    }

    /** Each notification's item title: the start of its text (the notification title is the gateway's name). */
    private fun titles() = shadow.allNotifications.map { it.extras.getCharSequence(Notification.EXTRA_TEXT).toString().substringBefore(" · ") }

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
            assertTrue(notifier.handle(gw, reminder("mode-reminder-$mode", "reminder-$mode")) { true })
            assertTrue(notifier.handle(gw, question("mode-question-$mode", "question-$mode")) { true })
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
            NotificationChannel(ReminderNotifier.CHANNEL_REMINDERS, "single-gateway reminders", NotificationManager.IMPORTANCE_HIGH),
            NotificationChannel(ReminderNotifier.CHANNEL_QUESTIONS, "single-gateway questions", NotificationManager.IMPORTANCE_HIGH),
        ).forEach { channel ->
            channel.vibrationPattern = longArrayOf(0, 250)
            manager.createNotificationChannel(channel)
        }

        notifier.ensureChannels()
        assertTrue(notifier.handle(gw, reminder("rem-1", "치과 예약")) { true })
        assertTrue(notifier.handle(gw, question("q-1", "확인")) { true })

        assertNull("the shared single-gateway reminder channel is gone", manager.getNotificationChannel(ReminderNotifier.CHANNEL_REMINDERS))
        assertNull("the shared single-gateway question channel is gone", manager.getNotificationChannel(ReminderNotifier.CHANNEL_QUESTIONS))
        listOf(reminders, questions, ReminderNotifier.CHANNEL_CONNECTION).forEach { id ->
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
        assertTrue(notifier.handle(gw, reminder("rem-1", "치과 예약")) { sent += it; true })
        assertEquals(listOf("치과 예약"), titles())
        assertEquals(listOf(ClientMessages.reminderAck("rem-1")), sent)
        val posted = shadow.allNotifications.single()
        assertVibratingChannel(posted, reminders)
        assertEquals("지그", posted.extras.getCharSequence(Notification.EXTRA_TITLE).toString())
        assertTrue(posted.flags and Notification.FLAG_ONLY_ALERT_ONCE != 0)
    }

    @Test
    fun aResentReminderReplacesItsNotification() {
        notifier.handle(gw, reminder("rem-1", "치과 예약")) { sent += it; true }
        notifier.handle(gw, reminder("rem-1", "치과 예약 (변경)")) { sent += it; true }
        assertEquals(listOf("치과 예약 (변경)"), titles())
        notifier.handle(gw, reminder("rem-2", "회의")) { sent += it; true }
        assertEquals(setOf("치과 예약 (변경)", "회의"), titles().toSet())
        assertEquals(3, sent.size)
    }

    @Test
    fun aResentQuestionReplacesItsNotificationAndRetriesAck() {
        assertTrue(notifier.handle(gw, question("question-1", "확인이 필요합니다")) { sent += it; false })
        assertTrue(notifier.handle(gw, question("question-1", "확인이 필요합니다 (변경)")) { sent += it; true })

        assertEquals(listOf("확인이 필요합니다 (변경)"), titles())
        assertEquals(
            listOf(questionNotificationAck("question-1"), questionNotificationAck("question-1")),
            sent,
        )
        val posted = shadow.allNotifications.single()
        assertEquals("확인이 필요합니다 (변경)\n계속할까요?", posted.extras.getCharSequence(Notification.EXTRA_BIG_TEXT).toString())
        assertVibratingChannel(posted, questions)
        assertTrue(posted.flags and Notification.FLAG_ONLY_ALERT_ONCE != 0)
        assertNotNull(posted.contentIntent)
    }

    /** The gateway announces every inbox card that waits for the user in the question envelope. */
    @Test
    fun everyKindOfWaitingInboxCardPostsOneNotificationThatOpensIt() {
        val cards = listOf(
            Triple("dialog-git-1", "Git security check", "The push to demo-orchard waits for your choice"),
            Triple("dialog-run-1", "Run permission", "Run the build script in demo-harbor"),
            Triple("decision-proposal-1", "Schedule proposal", "Check demo-orchard every morning"),
            Triple("work-broken-1", "Broken work", "The work in demo-harbor stopped answering"),
            Triple("held-message-1", "Held message", "A message to demo-orchard waits for you"),
        )
        cards.forEachIndexed { index, (actionId, title, text) ->
            val id = "question:$actionId"
            sent.clear()
            assertTrue(actionId, notifier.handle(gw, question(id, title, text, actionId)) { sent += it; true })

            assertEquals("$actionId adds one notification", index + 1, shadow.allNotifications.size)
            val posted = shadow.getNotification(id, gatewayNotificationId(gw.id, ReminderNotifier.QUESTION_ID))
            assertNotNull(actionId, posted)
            assertEquals(title, posted.extras.getCharSequence(Notification.EXTRA_TEXT).toString())
            assertEquals("$title\n$text", posted.extras.getCharSequence(Notification.EXTRA_BIG_TEXT).toString())
            assertEquals(listOf(questionNotificationAck(id)), sent)
            assertEquals(NotifyTarget(gw.id, "question", actionId), ReminderNotifier.notifyTargetOf(shadowOf(posted.contentIntent).savedIntent))
        }
    }

    /** Main's newer git security card takes the place of the older one under the same notification id. */
    @Test
    fun aReplacedInboxCardKeepsOneNotificationThatOpensTheNewCardAndAlertsOnce() {
        val id = "question:dialog-git-1"
        assertTrue(notifier.handle(gw, question(id, "Git security check", "The push to demo-orchard waits", "dialog-git-1")) { true })
        assertTrue(notifier.handle(gw, question(id, "New git security check", "The push to demo-harbor waits", "dialog-git-2")) { true })

        val posted = shadow.allNotifications.single()
        assertEquals("New git security check", posted.extras.getCharSequence(Notification.EXTRA_TEXT).toString())
        assertEquals("New git security check\nThe push to demo-harbor waits", posted.extras.getCharSequence(Notification.EXTRA_BIG_TEXT).toString())
        assertEquals(NotifyTarget(gw.id, "question", "dialog-git-2"), ReminderNotifier.notifyTargetOf(shadowOf(posted.contentIntent).savedIntent))
        assertTrue(posted.flags and Notification.FLAG_ONLY_ALERT_ONCE != 0)
    }

    @Test
    fun aBlockedQuestionChannelDoesNotPostOrAck() {
        val manager = app.getSystemService(NotificationManager::class.java)
        manager.createNotificationChannel(NotificationChannel(questions, "blocked", NotificationManager.IMPORTANCE_NONE))

        assertFalse(notifier.handle(gw, question("question-1", "확인")) { sent += it; true })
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
        assertFalse(notifier.handle(gw, notice) { sent += it; true })
        assertEquals(0, shadow.allNotifications.size)
        assertEquals(emptyList<String>(), sent)
    }

    @Test
    fun everyGatewayHasItsOwnChannelsIdsTitleAndIcon() {
        val other = NotifyGateway("b".repeat(32), "바리", Bitmap.createBitmap(8, 8, Bitmap.Config.ARGB_8888).apply { eraseColor(0xFF2266AA.toInt()) })
        assertTrue(notifier.handle(gw, question("question:same", "확인")) { true })
        assertTrue(notifier.handle(other, question("question:same", "확인")) { true })
        assertTrue(notifier.handle(other, reminder("question:same", "회의")) { true })

        val posted = shadow.allNotifications
        assertEquals("the same item id of two gateways and two kinds stays three notifications", 3, posted.size)
        assertEquals(
            setOf(questions, gatewayChannelId(ReminderNotifier.CHANNEL_QUESTIONS, other.id), gatewayChannelId(ReminderNotifier.CHANNEL_REMINDERS, other.id)),
            posted.map { it.channelId }.toSet(),
        )
        val ids = listOf(
            gatewayNotificationId(gw.id, ReminderNotifier.QUESTION_ID),
            gatewayNotificationId(other.id, ReminderNotifier.QUESTION_ID),
            gatewayNotificationId(other.id, ReminderNotifier.REMINDER_ID),
        )
        assertEquals("no id is shared, and none is the connection id", 4, (ids + ReminderNotifier.CONNECTION_ID).toSet().size)
        ids.forEach { id -> assertNotNull("notification $id", shadow.getNotification("question:same", id)) }
        val fromOther = shadow.getNotification("question:same", ids[1])
        assertEquals("바리", fromOther.extras.getCharSequence(Notification.EXTRA_TITLE).toString())
        for (id in listOf(ids[1], ids[2])) {
            val own = shadow.getNotification("question:same", id).getLargeIcon()
            assertEquals("the gateway's agent icon is the large icon", Icon.TYPE_BITMAP, own.type)
            assertTrue("it is that bitmap", other.icon!!.sameAs((own.loadDrawable(app) as BitmapDrawable).bitmap))
        }
        val builtIn = shadow.getNotification("question:same", ids[0]).getLargeIcon()
        assertEquals("without an icon of its own, the built-in Zig", Icon.TYPE_RESOURCE, builtIn.type)
        assertEquals(R.drawable.zigmini_profile, builtIn.resId)
        val manager = app.getSystemService(NotificationManager::class.java)
        assertEquals("바리", manager.getNotificationChannelGroup(other.id).name.toString())
        assertEquals(other.id, manager.getNotificationChannel(gatewayChannelId(ReminderNotifier.CHANNEL_QUESTIONS, other.id)).group)
    }

    /** Improvement 933: a question calls with its own drawing of Zig; everything else has the plain one. */
    @Test
    fun theSmallIconSaysWhetherZigAsks() {
        fun smallIconOf(envelope: dev.zigmini.core.Envelope): Int {
            app.getSystemService(NotificationManager::class.java).cancelAll()
            assertTrue(notifier.handle(gw, envelope) { true })
            return shadow.allNotifications.single().smallIcon.resId
        }
        assertEquals(R.drawable.ic_notify_zig_call, smallIconOf(question("small-question", "확인")))
        assertEquals(R.drawable.ic_notify_zig, smallIconOf(reminder("small-reminder", "회의")))
        assertEquals(R.drawable.ic_notify_zig, smallIconOf(reply("small-reply")))
        assertEquals(R.drawable.ic_notify_zig, notifier.connectionNotification().smallIcon.resId)
    }

    @Test
    fun aTapCarriesTheGatewayAndTheItem() {
        val other = NotifyGateway("b".repeat(32), "바리", null)
        notifier.handle(gw, question("question:1", "확인")) { true }
        notifier.handle(other, reminder("rem-1", "회의")) { true }

        fun targetOf(notification: Notification) = ReminderNotifier.notifyTargetOf(shadowOf(notification.contentIntent).savedIntent)
        val question = shadow.getNotification("question:1", gatewayNotificationId(gw.id, ReminderNotifier.QUESTION_ID))
        val reminder = shadow.getNotification("rem-1", gatewayNotificationId(other.id, ReminderNotifier.REMINDER_ID))
        assertEquals("a question tap names its action id", NotifyTarget(gw.id, "question", "action-question:1"), targetOf(question))
        assertEquals(NotifyTarget(other.id, "reminder", "rem-1"), targetOf(reminder))
        assertTrue("two items never share one pending intent", question.contentIntent != reminder.contentIntent)
        assertNull("the connection notification only opens the app", targetOf(notifier.connectionNotification()))
    }

    @Test
    fun theConnectionNotificationListsEveryGateway() {
        val notification = notifier.connectionNotification(summary = "게이트웨이 2곳 중 1곳 연결됨", lines = listOf("지그 · 연결됨", "바리 · 인증 거부, 다시 등록하세요"))

        assertEquals("게이트웨이 2곳 중 1곳 연결됨", notification.extras.getCharSequence(Notification.EXTRA_TEXT).toString())
        assertEquals(
            listOf("지그 · 연결됨", "바리 · 인증 거부, 다시 등록하세요"),
            notification.extras.getCharSequenceArray(Notification.EXTRA_TEXT_LINES)!!.map { it.toString() },
        )
        assertTrue(notification.flags and Notification.FLAG_ONGOING_EVENT != 0)
    }
}
