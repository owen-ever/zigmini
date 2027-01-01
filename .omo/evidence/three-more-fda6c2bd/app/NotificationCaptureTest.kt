package dev.zigmini.app

import android.app.Notification
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.os.Looper
import android.view.View
import android.widget.FrameLayout
import android.widget.RemoteViews
import androidx.compose.ui.test.junit4.createEmptyComposeRule
import dev.zigmini.core.GatewaySocket
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import java.io.File
import java.time.Duration

/*
 * Pictures and texts for bug 1063, not part of the app's tests: copy this file beside them, and together with NotificationLanguageTest.kt,
 * whose phone and gateway it uses, into the code before the change (beb9e9923), where both compile too. A Korean gateway on a Korean phone;
 * the gateway is invented. Everything goes to build/notify. A template that cannot be drawn is a line in texts.txt and not a failure.
 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], qualifiers = "ko-rKR-w390dp-h844dp-port-xhdpi")
class NotificationCaptureTest {
    @get:Rule val rule = createEmptyComposeRule()

    private val folder = File("build/notify").apply { mkdirs() }

    private fun draw(name: String, views: RemoteViews): String = try {
        val app = RuntimeEnvironment.getApplication()
        val parent = FrameLayout(app).apply { setBackgroundColor(Color.WHITE) }
        parent.addView(views.apply(app, parent))
        parent.measure(
            View.MeasureSpec.makeMeasureSpec(app.resources.displayMetrics.widthPixels, View.MeasureSpec.EXACTLY),
            View.MeasureSpec.makeMeasureSpec(0, View.MeasureSpec.UNSPECIFIED),
        )
        parent.layout(0, 0, parent.measuredWidth, parent.measuredHeight)
        val picture = Bitmap.createBitmap(parent.width, parent.height, Bitmap.Config.ARGB_8888).also { parent.draw(Canvas(it)) }
        folder.resolve("$name.png").outputStream().use { picture.compress(Bitmap.CompressFormat.PNG, 100, it) }
        "picture $name.png: ${picture.width}x${picture.height}"
    } catch (e: Throwable) {
        "picture $name.png: not drawn, ${e.javaClass.name}: ${e.message}"
    }

    private fun shoot(name: String, notification: Notification): List<String> {
        val builder = Notification.Builder.recoverBuilder(RuntimeEnvironment.getApplication(), notification)
        return listOf(draw("$name-small", builder.createContentView()), draw("$name-big", builder.createBigContentView()))
    }

    @Test
    fun theNotificationsOfAKoreanGateway() {
        SpeakingGateway("a".repeat(32), "Home", "ko").use { home ->
            NotifyingPhone(home).use { phone ->
                phone.startService()
                val open = setOf("Home · 연결됨", "Home · connected")
                rule.waitUntil(timeoutMillis = 20_000) {
                    shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(50))
                    phone.standing().lastOrNull() in open
                }
                val reminder = phone.remind(home, "2026-09-28T15:00:00.000+09:00", minutesBefore = 10)
                val (title, summary, line) = phone.standing()
                val pictures = shoot("connection", shadowOf(phone.manager).getNotification(ReminderNotifier.CONNECTION_ID)) + shoot("reminder", reminder)
                folder.resolve("texts.txt").writeText(
                    (phone.channels(home).zip(phone.channelNames(home)) { id, name -> "channel ${id.substringBefore('.')}: $name" } + listOf(
                        "title: $title", "summary: $summary", "line (${GatewaySocket.State.OPEN}): $line",
                        "reminder: ${reminder.extras.getCharSequence(Notification.EXTRA_TEXT)}",
                    ) + pictures).joinToString("\n", postfix = "\n"),
                )
            }
        }
    }
}
