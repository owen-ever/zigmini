package dev.zigmini.app

import android.app.Application
import androidx.activity.ComponentActivity
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.lifecycle.ViewModelStore
import dev.zigmini.app.ui.AppActions
import dev.zigmini.app.ui.ZigApp
import dev.zigmini.app.ui.ZigTheme
import dev.zigmini.core.GatewayEntry
import dev.zigmini.core.GatewayList
import java.io.IOException
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import kotlinx.coroutines.Dispatchers
import okhttp3.OkHttpClient
import okhttp3.Protocol
import okhttp3.Response
import okhttp3.ResponseBody.Companion.toResponseBody
import org.junit.After
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config

/** What an answer of `GET /api/device/status` puts on the screen, through the real [AppModel]. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], qualifiers = "w411dp-h891dp-mdpi")
class PairingStatusScreenTest {
    @get:Rule val rule = createAndroidComposeRule<ComponentActivity>()

    private val models = ViewModelStore()
    private val finished = CountDownLatch(1)
    private val client = OkHttpClient.Builder().addInterceptor { chain ->
        // The chat socket fails only after the assertions about the screen.
        if (chain.request().url.encodedPath == "/ws") {
            finished.await(30, TimeUnit.SECONDS)
            throw IOException("the test is over")
        }
        val (code, body) = if (chain.request().url.encodedPath == "/api/device/status") 200 to """{"state":"approved","reenroll":true}""" else 404 to ""
        Response.Builder().request(chain.request()).protocol(Protocol.HTTP_1_1).code(code).message("fixture").body(body.toResponseBody()).build()
    }.build()

    @After fun close() {
        models.clear()
        finished.countDown()
        client.dispatcher.executorService.shutdown()
        client.connectionPool.evictAll()
    }

    /** zigmini 4.1.0-beta sends `reenroll` for a phone on the unencrypted home Wi-Fi port; the app has no notice for it. */
    @Test
    fun aStatusAnswerWithTheOldReenrollKeyOpensTheChatWithoutANotice() {
        val app: Application = RuntimeEnvironment.getApplication()
        val store = GatewayStore(app, testKey)
        val entry = GatewayEntry("a".repeat(32), "http://192.168.0.7:8701", 1, name = "Home")
        store.save(GatewayList(listOf(entry), entry.gatewayId))
        store.secrets(entry.gatewayId).save("device.fixture")
        val model = AppModel(app, null, store, client, Dispatchers.Unconfined).also { models.put("model", it) }
        rule.setContent {
            val state by model.ui.collectAsState()
            ZigTheme { ZigApp(state, AppActions()) }
        }
        rule.waitUntil(timeoutMillis = 5_000) { model.ui.value.screen == Screen.Chat }
        rule.onNodeWithTag("input").assertIsDisplayed()
        rule.onNodeWithTag("notices").assertDoesNotExist()
    }
}
