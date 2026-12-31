package dev.zigmini.app

import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.os.Bundle
import android.os.Looper
import androidx.compose.ui.test.junit4.createEmptyComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.core.content.res.ResourcesCompat
import androidx.lifecycle.ViewModelProvider
import androidx.lifecycle.viewmodel.initializer
import androidx.lifecycle.viewmodel.viewModelFactory
import dev.zigmini.core.ChatState
import dev.zigmini.core.GatewayEntry
import dev.zigmini.core.GatewaySocket
import dev.zigmini.core.UiLanguage
import dev.zigmini.core.parseEnvelope
import kotlinx.coroutines.Dispatchers
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import java.io.File

/*
 * Evidence tool of work b0892a50, not a test of the repository: run-app.sh copies it beside the app's tests. The production activity
 * with the fake gateway of the tests shows two made-up accounts, in the settings and in the usage, before and after a move on the web.
 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], qualifiers = "w390dp-h844dp-xhdpi")
class UsageOrderCaptureTest {
    @get:Rule val rule = createEmptyComposeRule()

    @Test
    fun thePictureOfBothScreensBeforeAndAfterTheMove() {
        val fake = AccountsFakeGateway()
        val claude = fake.provider(CLAUDE_ACCOUNTS)
        for ((name, used) in listOf("account-a" to 18, "account-b" to 64)) {
            fake.signedIn(CLAUDE_ACCOUNTS, name)
            claude.used[name] = used
        }
        val home = GatewayEntry("a".repeat(32), ACCOUNTS_FAKE_BASE, 1, name = "Zig")
        val controller = Robolectric.buildActivity(MainActivity::class.java)
        val activity = controller.get()
        val initial = UiState(
            serverUrl = home.baseUrl, activeGateway = home.gatewayId, gateways = listOf(home), screen = Screen.Chat, uiLanguage = UiLanguage.KO,
            connection = GatewaySocket.State.OPEN, chat = ChatState(omo = "ready"),
        )
        val model = AppModel(activity.application, fake.hooks(initial), GatewayStore(activity.application, testKey), fake.http, Dispatchers.Unconfined)
        ViewModelProvider(activity, viewModelFactory { initializer { model } })[AppModel::class.java]
        controller.create(Bundle()).start().resume().visible()
        fun settle() {
            shadowOf(Looper.getMainLooper()).idle()
            rule.waitForIdle()
        }
        model.onSocketState(GatewaySocket.State.OPEN)
        model.receive(parseEnvelope("""{"type":"state.snapshot","conv":"*","data":{"omo":"ready"}}""")!!)
        settle()

        fun picture(): Bitmap {
            settle()
            val view = activity.window.decorView
            return Bitmap.createBitmap(view.width, view.height, Bitmap.Config.ARGB_8888).also { view.draw(Canvas(it)) }
        }
        fun both(): List<Bitmap> {
            rule.onNodeWithTag("page-more").performClick()
            settle()
            rule.onNodeWithTag("settings-accounts").performScrollTo().performClick()
            val settings = picture()
            rule.onNodeWithTag("status-toggle").performClick()
            return listOf(settings, picture())
        }
        val before = both()
        claude.order("account-b", "account-a")
        model.handleEnvelope(parseEnvelope("""{"type":"accounts.updated","conv":"*","data":{}}""")!!)
        val after = both()

        val (width, height) = before[0].width to before[0].height
        val gap = 32
        val head = 88
        val sheet = Bitmap.createBitmap(width * 4 + gap * 5, height + head + gap, Bitmap.Config.ARGB_8888)
        val canvas = Canvas(sheet).apply { drawColor(Color.rgb(226, 228, 233)) }
        val words = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            typeface = ResourcesCompat.getFont(activity, R.font.pretendard_variable)
            textSize = 38f
            color = Color.rgb(24, 26, 32)
        }
        val titles = listOf("옮기기 전: 설정의 모델 계정", "옮기기 전: AI 구독 사용량", "옮긴 뒤: 설정의 모델 계정", "옮긴 뒤: AI 구독 사용량")
        (before + after).forEachIndexed { index, bitmap ->
            val left = gap + index * (width + gap)
            canvas.drawText(titles[index], left.toFloat(), 58f, words)
            canvas.drawBitmap(bitmap, left.toFloat(), head.toFloat(), null)
        }
        File("build/screenshots").apply { mkdirs() }.resolve("usage-order-app.png").outputStream().use { sheet.compress(Bitmap.CompressFormat.PNG, 100, it) }
        controller.pause().stop().destroy()
        fake.close()
    }
}
