package dev.zigmini.app

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationChannelGroup
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.drawable.Icon
import android.net.Uri
import android.util.Log
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import dev.zigmini.core.ClientMessages
import dev.zigmini.core.Envelope
import dev.zigmini.core.ITEM_QUESTION
import dev.zigmini.core.ITEM_CHAT
import dev.zigmini.core.ITEM_REMINDER
import dev.zigmini.core.NotifyTarget
import dev.zigmini.core.QuestionNotification
import dev.zigmini.core.Reminder
import dev.zigmini.core.ReplyNotification
import dev.zigmini.core.replyNotification
import dev.zigmini.core.replyNotificationAck
import dev.zigmini.core.gatewayChannelId
import dev.zigmini.core.gatewayNotificationId
import dev.zigmini.core.notifyTarget
import dev.zigmini.core.questionNotification
import dev.zigmini.core.questionNotificationAck
import dev.zigmini.core.reminder
import dev.zigmini.core.I18n
import dev.zigmini.core.UiLanguage
import dev.zigmini.core.connectionTitle
import dev.zigmini.core.strings.ReminderNotifierStrings
import java.time.LocalDate
import java.time.OffsetDateTime
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.time.format.TextStyle
import java.util.Locale

/** The gateway a notification comes from: its id, the title its notifications show and its agent icon. */
internal class NotifyGateway(val id: String, val label: String, val icon: Bitmap?)

/** The channels of the app by the kind their ids start with, and the [ReminderNotifierStrings] key of each one's name. */
private val CHANNEL_NAMES = mapOf(
    ReminderNotifier.CHANNEL_CONNECTION to "channel.connection",
    ReminderNotifier.CHANNEL_REMINDERS to "channel.reminders",
    ReminderNotifier.CHANNEL_QUESTIONS to "channel.questions",
)

/** The key of the name of channel [id], which is a kind alone or `<kind>.<gatewayId>`; null for a channel of another kind. */
internal fun channelNameKey(id: String): String? = CHANNEL_NAMES[id.substringBefore('.')]

/**
 * Turns gateway reminder and work-question envelopes into notifications and acks them. Each item is posted under its
 * stable id as the notification tag, so a re-send replaces the earlier notification instead of adding or buzzing again.
 * Every gateway has its own channels (`<kind>.<gatewayId>`, grouped under the gateway's name) and notification ids
 * (improvement 88); a tap opens the app on that gateway.
 */
class ReminderNotifier(private val context: Context) {
    private val manager = context.getSystemService(NotificationManager::class.java)

    /** The language of channel names, the connection title and reminder times, read anew for every text: it can change while the service runs. */
    private val language: UiLanguage get() = GatewayStore(context).language()

    fun ensureChannels() {
        // The shared reminder and question channels of the single-gateway app; every gateway now has its own.
        manager.deleteNotificationChannel(CHANNEL_REMINDERS)
        manager.deleteNotificationChannel(CHANNEL_QUESTIONS)
        if (manager.getNotificationChannel(CHANNEL_CONNECTION) == null) manager.createNotificationChannel(
            vibratingChannel(CHANNEL_CONNECTION, CHANNEL_CONNECTION, NotificationManager.IMPORTANCE_DEFAULT).apply { setShowBadge(false) },
        )
        nameChannels()
    }

    /**
     * Bug 1063: gives the channels that exist their names in the language of the screens. Each goes back as the system returned it, with
     * another name only, so what the user set for it stays. The system does not return a deleted channel, so none comes back.
     */
    fun nameChannels() {
        val language = language
        for (channel in manager.notificationChannels) {
            val name = I18n.t(ReminderNotifierStrings, channelNameKey(channel.id) ?: continue, language)
            if (channel.name?.toString() == name) continue
            channel.name = name
            manager.createNotificationChannel(channel)
        }
    }

    /** Removes gateway [gatewayId]'s channels and channel group (it was removed from this phone); its notifications go with them. */
    fun forgetGateway(gatewayId: String) {
        manager.deleteNotificationChannel(gatewayChannelId(CHANNEL_REMINDERS, gatewayId))
        manager.deleteNotificationChannel(gatewayChannelId(CHANNEL_QUESTIONS, gatewayId))
        manager.deleteNotificationChannelGroup(gatewayId)
        replyReceipts(gatewayId).edit().clear().commit()
    }

    private fun ensureGatewayChannels(gateway: NotifyGateway) {
        manager.createNotificationChannelGroup(NotificationChannelGroup(gateway.id, gateway.label))
        // Only missing channels are created: an existing channel keeps what the user set for it.
        val missing = listOf(CHANNEL_REMINDERS, CHANNEL_QUESTIONS).filter { manager.getNotificationChannel(gatewayChannelId(it, gateway.id)) == null }
        if (missing.isEmpty()) return
        manager.createNotificationChannels(
            missing.map { kind -> vibratingChannel(gatewayChannelId(kind, gateway.id), kind, NotificationManager.IMPORTANCE_HIGH).apply { group = gateway.id } },
        )
    }

    private fun vibratingChannel(id: String, kind: String, importance: Int) =
        NotificationChannel(id, I18n.t(ReminderNotifierStrings, CHANNEL_NAMES.getValue(kind), language), importance).apply {
            setSound(null, null)
            enableVibration(true)
        }

    /** Posts a supported envelope of [gateway] and acks only after NotificationManager accepts it. */
    internal fun handle(gateway: NotifyGateway, envelope: Envelope, send: (String) -> Boolean): Boolean {
        val reminder = envelope.reminder()
        val question = envelope.questionNotification()
        val reply = envelope.replyNotification()
        if (reminder == null && question == null && reply == null) return false
        ensureGatewayChannels(gateway)
        if (reply != null) return synchronized(REPLY_LOCK) {
            val receipts = replyReceipts(gateway.id)
            if (!receipts.getBoolean(reply.id, false)) {
                val channel = gatewayChannelId(CHANNEL_QUESTIONS, gateway.id)
                if (!canPost(channel)) return@synchronized false
                // Reserve durably before posting: a crash here can lose an alert, but replay never buzzes twice.
                if (!receipts.edit().putBoolean(reply.id, true).commit()) return@synchronized false
                if (!postReply(gateway, channel, reply)) {
                    receipts.edit().remove(reply.id).commit()
                    return@synchronized false
                }
            }
            send(replyNotificationAck(reply.id))
            true
        }
        if (reminder != null) {
            val channel = gatewayChannelId(CHANNEL_REMINDERS, gateway.id)
            if (!canPost(channel) || !postReminder(gateway, channel, reminder)) return false
            send(ClientMessages.reminderAck(reminder.id))
            return true
        }
        if (question != null) {
            val channel = gatewayChannelId(CHANNEL_QUESTIONS, gateway.id)
            if (!canPost(channel) || !postQuestion(gateway, channel, question)) return false
            send(questionNotificationAck(question.id))
            return true
        }
        return false
    }

    private fun replyReceipts(gatewayId: String) =
        context.getSharedPreferences("reply-receipts-$gatewayId", Context.MODE_PRIVATE)

    /** The picture beside the text: the icon the user chose for the agent, else the built-in Zig. */
    private fun picture(gateway: NotifyGateway): Icon =
        gateway.icon?.let(Icon::createWithBitmap) ?: Icon.createWithResource(context, R.drawable.zigmini_profile)

    private fun postReply(gateway: NotifyGateway, channel: String, reply: ReplyNotification): Boolean {
        val notification = NotificationCompat.Builder(context, channel)
            .setSmallIcon(R.drawable.ic_notify_zig)
            .setLargeIcon(picture(gateway))
            .setContentTitle(gateway.label)
            .setContentText(reply.title)
            .setStyle(NotificationCompat.BigTextStyle().bigText("${reply.title}\n${reply.text}"))
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setCategory(NotificationCompat.CATEGORY_MESSAGE)
            .setOnlyAlertOnce(true)
            .setAutoCancel(true)
            .setContentIntent(openItem(NotifyTarget(gateway.id, ITEM_CHAT, reply.id)))
            .build()
        return notify(reply.id, gatewayNotificationId(gateway.id, REPLY_ID), notification)
    }

    private fun canPost(channelId: String): Boolean =
        NotificationManagerCompat.from(context).areNotificationsEnabled() &&
            manager.getNotificationChannel(channelId)?.importance != NotificationManager.IMPORTANCE_NONE

    private fun postReminder(gateway: NotifyGateway, channel: String, reminder: Reminder): Boolean {
        val whenText = describeTime(reminder)
        val body = if (reminder.note.isBlank()) whenText else "$whenText\n${reminder.note}"
        // An on-time nudge (a routine) says what to do; an event reminder says when it starts.
        val detail = if (reminder.minutesBefore == 0 && !reminder.allDay && reminder.note.isNotBlank()) reminder.note else whenText
        val notification = NotificationCompat.Builder(context, channel)
            .setSmallIcon(R.drawable.ic_notify_zig)
            .setLargeIcon(picture(gateway))
            .setContentTitle(gateway.label)
            .setContentText("${reminder.title} · $detail")
            .setStyle(NotificationCompat.BigTextStyle().bigText("${reminder.title}\n$body"))
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setCategory(NotificationCompat.CATEGORY_REMINDER)
            .setOnlyAlertOnce(true)
            .setAutoCancel(true)
            .setContentIntent(openItem(NotifyTarget(gateway.id, ITEM_REMINDER, reminder.id)))
            .build()
        return notify(reminder.id, gatewayNotificationId(gateway.id, REMINDER_ID), notification)
    }

    private fun postQuestion(gateway: NotifyGateway, channel: String, question: QuestionNotification): Boolean {
        val notification = NotificationCompat.Builder(context, channel)
            .setSmallIcon(R.drawable.ic_notify_zig_call)
            .setLargeIcon(picture(gateway))
            .setContentTitle(gateway.label)
            .setContentText(question.title)
            .setStyle(NotificationCompat.BigTextStyle().bigText("${question.title}\n${question.text}"))
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setCategory(NotificationCompat.CATEGORY_MESSAGE)
            .setOnlyAlertOnce(true)
            .setAutoCancel(true)
            .setContentIntent(openItem(NotifyTarget(gateway.id, ITEM_QUESTION, question.actionId)))
            .build()
        return notify(question.id, gatewayNotificationId(gateway.id, QUESTION_ID), notification)
    }

    private fun notify(tag: String, id: Int, notification: Notification): Boolean =
        try {
            manager.notify(tag, id, notification)
            true
        } catch (failure: RuntimeException) {
            Log.w(TAG, "could not post notification $tag", failure)
            false
        }

    /**
     * The one foreground notification. [agentName]: the active gateway's agent name (improvement 87); unknown keeps the
     * app name in the title. [summary] and [lines]: how many gateways are connected and one line per gateway (improvement 88).
     */
    fun connectionNotification(agentName: String? = null, summary: String? = null, lines: List<String> = emptyList()): Notification =
        NotificationCompat.Builder(context, CHANNEL_CONNECTION)
            .setSmallIcon(R.drawable.ic_notify_zig)
            .setContentTitle(connectionTitle(agentName, language))
            .setContentText(summary)
            .setStyle(if (lines.isEmpty()) null else NotificationCompat.InboxStyle().also { style -> lines.forEach(style::addLine) })
            .setOngoing(true)
            .setPriority(NotificationCompat.PRIORITY_DEFAULT)
            .setOnlyAlertOnce(true)
            .setContentIntent(openApp())
            .build()

    private fun openApp(): PendingIntent =
        PendingIntent.getActivity(context, 0, appIntent(), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)

    private fun appIntent() = Intent(context, MainActivity::class.java)
        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP)

    /**
     * The tap of one item's notification. The data URI names the gateway and the item, so the pending intents of two
     * items never count as the same one and never overwrite each other's extras.
     */
    private fun openItem(target: NotifyTarget): PendingIntent {
        val data = Uri.Builder().scheme("zigmini-notify").authority(target.gatewayId).appendPath(target.itemType)
            .appendPath(target.itemId.orEmpty()).build()
        val intent = appIntent().setData(data)
            .putExtra(EXTRA_GATEWAY, target.gatewayId)
            .putExtra(EXTRA_ITEM_TYPE, target.itemType)
            .putExtra(EXTRA_ITEM_ID, target.itemId)
        return PendingIntent.getActivity(context, 0, intent, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
    }

    private fun describeTime(r: Reminder, zone: ZoneId = ZoneId.systemDefault()): String {
        val language = language
        val today = LocalDate.now(zone)
        fun dayPrefix(date: LocalDate) = if (date == today) I18n.t(ReminderNotifierStrings, "reminder.today", language) else I18n.t(
            ReminderNotifierStrings, "reminder.date", language,
            "month" to date.monthValue.toString(), "monthName" to date.month.getDisplayName(TextStyle.SHORT, Locale.ENGLISH), "day" to date.dayOfMonth.toString(),
        )
        fun allDay(day: String) = I18n.t(ReminderNotifierStrings, "reminder.allDay", language, "day" to day)
        val lead = if (r.minutesBefore > 0) I18n.t(ReminderNotifierStrings, "reminder.lead", language, "minutes" to r.minutesBefore.toString()) else ""
        if (r.allDay || r.start.length == DATE_ONLY_LENGTH) {
            val date = runCatching { LocalDate.parse(r.start.take(DATE_ONLY_LENGTH)) }.getOrNull() ?: return allDay(r.start)
            return allDay(dayPrefix(date))
        }
        val start = runCatching { OffsetDateTime.parse(r.start).atZoneSameInstant(zone) }.getOrNull() ?: return "${r.start}$lead"
        val time = start.format(HOUR_MINUTE)
        val day = start.toLocalDate()
        return if (day == today) "$time$lead" else "${dayPrefix(day)} $time$lead"
    }

    companion object {
        // Channel behavior is immutable after first creation. Versioned ids migrate installs to silent channels that
        // use the device's default notification vibration; Android remains authoritative for user changes and DND.
        const val CHANNEL_REMINDERS = "reminders_v3"
        const val CHANNEL_QUESTIONS = "questions_v2"
        const val CHANNEL_CONNECTION = "connection_v3"
        const val CONNECTION_ID = 1
        /** Notification kinds; each gateway's ids are [gatewayNotificationId] of its id and the kind. */
        const val REMINDER_ID = 2
        const val QUESTION_ID = 3
        const val REPLY_ID = 4
        private val REPLY_LOCK = Any()
        const val EXTRA_GATEWAY = "gatewayId"
        const val EXTRA_ITEM_TYPE = "itemType"
        const val EXTRA_ITEM_ID = "itemId"

        /** What a tapped notification asks the app to open, or null for an intent that is no notification tap. */
        fun notifyTargetOf(intent: Intent): NotifyTarget? =
            notifyTarget(intent.getStringExtra(EXTRA_GATEWAY), intent.getStringExtra(EXTRA_ITEM_TYPE), intent.getStringExtra(EXTRA_ITEM_ID))
        private const val TAG = "ReminderNotifier"
        private const val DATE_ONLY_LENGTH = 10
        private val HOUR_MINUTE = DateTimeFormatter.ofPattern("HH:mm")
    }
}
