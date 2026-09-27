package dev.zigmini.app

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import dev.zigmini.core.ClientMessages
import dev.zigmini.core.Envelope
import dev.zigmini.core.Reminder
import dev.zigmini.core.reminder
import java.time.LocalDate
import java.time.OffsetDateTime
import java.time.ZoneId
import java.time.format.DateTimeFormatter

/**
 * Turns gateway `reminder` envelopes into notifications and acks them. Each reminder is posted under its own id as the
 * notification tag, so a re-send of an unacknowledged reminder replaces the earlier notification instead of adding one.
 */
class ReminderNotifier(private val context: Context) {
    private val manager = context.getSystemService(NotificationManager::class.java)

    fun ensureChannels() {
        manager.createNotificationChannel(
            NotificationChannel(CHANNEL_REMINDERS, "일정 알림", NotificationManager.IMPORTANCE_HIGH),
        )
        manager.createNotificationChannel(
            NotificationChannel(CHANNEL_CONNECTION, "연결 유지", NotificationManager.IMPORTANCE_LOW).apply { setShowBadge(false) },
        )
    }

    /**
     * Posts the reminder in [envelope] (if it is one) and acks it through [send]. Returns true when it was handled.
     * While notifications are blocked the reminder is left unacknowledged, so the gateway re-sends it on the next
     * connect instead of it being lost.
     */
    fun handle(envelope: Envelope, send: (String) -> Boolean): Boolean {
        val reminder = envelope.reminder() ?: return false
        if (!NotificationManagerCompat.from(context).areNotificationsEnabled()) return false
        post(reminder)
        send(ClientMessages.reminderAck(reminder.id))
        return true
    }

    private fun post(reminder: Reminder) {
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
            .setAutoCancel(true)
            .setContentIntent(openApp(reminder.id.hashCode()))
            .build()
        manager.notify(reminder.id, REMINDER_ID, notification)
    }

    fun connectionNotification(): Notification =
        NotificationCompat.Builder(context, CHANNEL_CONNECTION)
            .setSmallIcon(android.R.drawable.stat_notify_sync_noanim)
            .setContentTitle("지그미니 연결 유지 중")
            .setOngoing(true)
            .setPriority(NotificationCompat.PRIORITY_LOW)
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
        const val CHANNEL_REMINDERS = "reminders"
        const val CHANNEL_CONNECTION = "connection"
        const val CONNECTION_ID = 1
        const val REMINDER_ID = 2
        private const val DATE_ONLY_LENGTH = 10
        private val HOUR_MINUTE = DateTimeFormatter.ofPattern("HH:mm")
    }
}
