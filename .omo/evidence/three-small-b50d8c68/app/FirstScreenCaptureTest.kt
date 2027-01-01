package dev.zigmini.app

import android.app.Application
import android.graphics.Bitmap
import android.graphics.Canvas
import android.os.Bundle
import android.os.Looper
import androidx.compose.ui.test.junit4.createEmptyComposeRule
import androidx.lifecycle.ViewModelProvider
import androidx.lifecycle.viewmodel.initializer
import androidx.lifecycle.viewmodel.viewModelFactory
import kotlinx.coroutines.Dispatchers
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Protocol
import okhttp3.Response
import okhttp3.ResponseBody.Companion.toResponseBody
import org.junit.Assert.assertNotNull
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import java.io.File

/*
 * Pictures for note 1036, not part of the app's tests: copy this file beside them, and into the code before the change (f7cfe929d), where it
 * compiles too. The production activity on a phone in Korean, English and Japanese that no gateway knows yet. The gateway is invented. The
 * pictures go to build/first-screen.
 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], qualifiers = "ko-rKR-w390dp-h844dp-port-xhdpi")
class FirstScreenCaptureTest {
    @get:Rule val rule = createEmptyComposeRule()

    private val app: Application get() = RuntimeEnvironment.getApplication()

    private fun settle() {
        shadowOf(Looper.getMainLooper()).idle()
        rule.waitForIdle()
    }

    /** The picture [name] of the app after [act]. The gateway answers an enrollment with [status] and [answer]. */
    private fun shoot(name: String, status: Int = 404, answer: String = "{}", act: (AppModel) -> Unit = {}) {
        val http = OkHttpClient.Builder().addInterceptor { chain ->
            Response.Builder().request(chain.request()).protocol(Protocol.HTTP_1_1).code(status).message("fake")
                .body(answer.toResponseBody("application/json".toMediaType())).build()
        }.build()
        val controller = Robolectric.buildActivity(MainActivity::class.java)
        val activity = controller.get()
        val model = AppModel(app, null, GatewayStore(app, testKey), http, Dispatchers.Unconfined)
        ViewModelProvider(activity, viewModelFactory { initializer { model } })[AppModel::class.java]
        try {
            controller.create(Bundle()).start().resume().visible()
            settle()
            act(model)
            settle()
            val view = activity.window.decorView
            val picture = Bitmap.createBitmap(view.width, view.height, Bitmap.Config.ARGB_8888).also { view.draw(Canvas(it)) }
            File("build/first-screen").apply { mkdirs() }.resolve("$name.png").outputStream().use { picture.compress(Bitmap.CompressFormat.PNG, 100, it) }
        } finally {
            shadowOf(Looper.getMainLooper()).idle()
            controller.pause().stop().destroy()
            http.dispatcher.executorService.shutdown()
        }
    }

    private fun enroll(model: AppModel) = model.addGateway("https://gateway-1.example", "T".repeat(43))

    @Test fun koreanFirst() = shoot("korean-first")

    @Test
    @Config(qualifiers = "en-rUS-w390dp-h844dp-port-xhdpi")
    fun englishFirst() = shoot("english-first")

    @Test
    @Config(qualifiers = "ja-rJP-w390dp-h844dp-port-xhdpi")
    fun japaneseFirst() = shoot("japanese-first")

    @Test
    fun koreanWaiting() {
        val pending = """{"state":"pending","claim":"${"C".repeat(43)}","code":"4821","msLeft":600000,"gatewayId":"${"1".repeat(32)}"}"""
        shoot("korean-waiting", 202, pending) { model ->
            enroll(model)
            settle()
            assertNotNull(model.ui.value.enrollWait)
        }
    }

    @Test
    fun koreanExpired() = shoot("korean-error-expired", 410, """{"error":"token_expired"}""") { model ->
        enroll(model)
        settle()
        assertNotNull(model.ui.value.notice)
    }

    @Test
    fun koreanGatewayError() = shoot("korean-error-gateway", 500, """{"error":"internal"}""") { model ->
        enroll(model)
        settle()
        assertNotNull(model.ui.value.notice)
    }
}
