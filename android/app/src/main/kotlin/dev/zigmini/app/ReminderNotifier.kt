package dev.zigmini.app

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.util.Log
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import dev.zigmini.core.ClientMessages
import dev.zigmini.core.Envelope
import dev.zigmini.core.QuestionNotification
import dev.zigmini.core.Reminder
import dev.zigmini.core.questionNotification
import dev.zigmini.core.questionNotificationAck
import dev.zigmini.core.reminder
import java.time.LocalDate
import java.time.OffsetDateTime
import java.time.ZoneId
import java.time.format.DateTimeFormatter

/**
 * Turns gateway reminder and work-question envelopes into notifications and acks them. Each item is posted under its
 * stable id as the notification tag, so a re-send replaces the earlier notification instead of adding or buzzing again.
 */
class ReminderNotifier(private val context: Context) {
    private val manager = context.getSystemService(NotificationManager::class.java)

    fun ensureChannels() {
        manager.createNotificationChannels(
            listOf(
                vibratingChannel(CHANNEL_REMINDERS, "일정 알림", NotificationManager.IMPORTANCE_HIGH),
                vibratingChannel(CHANNEL_QUESTIONS, "확인 요청", NotificationManager.IMPORTANCE_HIGH),
                vibratingChannel(CHANNEL_CONNECTION, "연결 유지", NotificationManager.IMPORTANCE_DEFAULT).apply {
                    setShowBadge(false)
                    setSound(null, null)
                },
            ),
        )
    }

    private fun vibratingChannel(id: String, name: String, importance: Int) =
        NotificationChannel(id, name, importance).apply {
            enableVibration(true)
            vibrationPattern = VIBRATION_PATTERN
        }

    /** Posts a supported envelope and acks only after NotificationManager accepts it. */
    fun handle(envelope: Envelope, send: (String) -> Boolean): Boolean {
        envelope.reminder()?.let { reminder ->
            if (!canPost(CHANNEL_REMINDERS) || !postReminder(reminder)) return false
            send(ClientMessages.reminderAck(reminder.id))
            return true
        }
        envelope.questionNotification()?.let { question ->
            if (!canPost(CHANNEL_QUESTIONS) || !postQuestion(question)) return false
            send(questionNotificationAck(question.id))
            return true
        }
        return false
    }

    private fun canPost(channelId: String): Boolean =
        NotificationManagerCompat.from(context).areNotificationsEnabled() &&
            manager.getNotificationChannel(channelId)?.importance != NotificationManager.IMPORTANCE_NONE

    private fun postReminder(reminder: Reminder): Boolean {
        val whenText = describeTime(reminder)
        val body = if (reminder.note.isBlank()) whenText else "$whenText\n${reminder.note}"
        val notification = NotificationCompat.Builder(context, CHANNEL_REMINDERS)
            .setSmallIcon(android.R.drawable.ic_popup_reminder)
            .setContentTitle(reminder.title)
            // An on-time nudge (a routine) says what to do; an event reminder says when it starts.
            .setContentText(if (reminder.minutesBefore == 0 && !reminder.allDay && reminder.note.isNotBlank()) reminder.note else whenText)
            .setStyle(NotificationCompat.BigTextStyle().bigText(body))
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setCategory(NotificationCompat.CATEGORY_REMINDER)
            .setVibrate(VIBRATION_PATTERN)
            .setOnlyAlertOnce(true)
            .setAutoCancel(true)
            .setContentIntent(openApp(reminder.id.hashCode()))
            .build()
        return notify(reminder.id, REMINDER_ID, notification)
    }

    private fun postQuestion(question: QuestionNotification): Boolean {
        val notification = NotificationCompat.Builder(context, CHANNEL_QUESTIONS)
            .setSmallIcon(android.R.drawable.ic_dialog_info)
            .setContentTitle(question.title)
            .setContentText(question.text)
            .setStyle(NotificationCompat.BigTextStyle().bigText(question.text))
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setCategory(NotificationCompat.CATEGORY_MESSAGE)
            .setVibrate(VIBRATION_PATTERN)
            .setOnlyAlertOnce(true)
            .setAutoCancel(true)
            .setContentIntent(openApp(question.id.hashCode()))
            .build()
        return notify(question.id, QUESTION_ID, notification)
    }

    private fun notify(tag: String, id: Int, notification: Notification): Boolean =
        try {
            manager.notify(tag, id, notification)
            true
        } catch (failure: RuntimeException) {
            Log.w(TAG, "could not post notification $tag", failure)
            false
        }

    fun connectionNotification(): Notification =
        NotificationCompat.Builder(context, CHANNEL_CONNECTION)
            .setSmallIcon(android.R.drawable.stat_notify_sync_noanim)
            .setContentTitle("지그미니 연결 유지 중")
            .setOngoing(true)
            .setPriority(NotificationCompat.PRIORITY_DEFAULT)
            .setVibrate(VIBRATION_PATTERN)
            .setOnlyAlertOnce(true)
            .setContentIntent(openApp(0))
            .build()

    private fun openApp(requestCode: Int): PendingIntent =
        PendingIntent.getActivity(
            context,
            requestCode,
            Intent(context, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
        )

    private fun describeTime(r: Reminder, zone: ZoneId = ZoneId.systemDefault()): String {
        val today = LocalDate.now(zone)
        fun dayPrefix(date: LocalDate) = if (date == today) "오늘" else "${date.monthValue}월 ${date.dayOfMonth}일"
        val lead = if (r.minutesBefore > 0) " 시작 (${r.minutesBefore}분 전 알림)" else ""
        if (r.allDay || r.start.length == DATE_ONLY_LENGTH) {
            val date = runCatching { LocalDate.parse(r.start.take(DATE_ONLY_LENGTH)) }.getOrNull() ?: return "${r.start} 종일 일정"
            return "${dayPrefix(date)} 종일 일정"
        }
        val start = runCatching { OffsetDateTime.parse(r.start).atZoneSameInstant(zone) }.getOrNull() ?: return "${r.start}$lead"
        val time = start.format(HOUR_MINUTE)
        val day = start.toLocalDate()
        return if (day == today) "$time$lead" else "${dayPrefix(day)} $time$lead"
    }

    companion object {
        // Channel behavior is immutable after first creation. Versioned ids migrate installs whose legacy channels
        // were created without vibration; Android remains the authority for later user changes and DND behavior.
        const val CHANNEL_REMINDERS = "reminders_v2"
        const val CHANNEL_QUESTIONS = "questions_v1"
        const val CHANNEL_CONNECTION = "connection_v2"
        const val CONNECTION_ID = 1
        const val REMINDER_ID = 2
        const val QUESTION_ID = 3
        private const val TAG = "ReminderNotifier"
        private const val DATE_ONLY_LENGTH = 10
        private val VIBRATION_PATTERN = longArrayOf(0, 250)
        private val HOUR_MINUTE = DateTimeFormatter.ofPattern("HH:mm")
    }
}
