package dev.zigmini.app

import android.app.Application
import android.graphics.Bitmap
import android.graphics.Canvas
import androidx.activity.ComponentActivity
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.lifecycle.ViewModelStore
import dev.zigmini.app.ui.AppActions
import dev.zigmini.app.ui.ZigApp
import dev.zigmini.app.ui.ZigTheme
import dev.zigmini.core.GatewayEntry
import dev.zigmini.core.GatewayList
import dev.zigmini.core.GatewaySocket
import dev.zigmini.core.UiLanguage
import java.io.File
import java.util.concurrent.atomic.AtomicInteger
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
import org.robolectric.annotation.GraphicsMode

@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], qualifiers = "w411dp-h891dp-mdpi")
class GatewayUnreachableScreenTest {
    @get:Rule val rule = createAndroidComposeRule<ComponentActivity>()

    private val models = ViewModelStore()
    private val primary = GatewayEntry("a".repeat(32), "https://home.example", 1, name = "Home")
    private val alternate = GatewayEntry("b".repeat(32), "https://office.example", 2, name = "Office")
    private val handshakes = AtomicInteger()
    private val client = OkHttpClient.Builder().addInterceptor { chain ->
        val path = chain.request().url.encodedPath
        val (code, body) = when {
            path == "/api/device/status" && chain.request().url.host == "office.example" ->
                200 to """{"state":"pending"}"""
            path == "/api/device/status" -> 200 to """{"state":"approved"}"""
            path == "/ws" -> handshakes.get() to "fixture"
            else -> 404 to ""
        }
        Response.Builder().request(chain.request()).protocol(Protocol.HTTP_1_1)
            .code(code).message("fixture").body(body.toResponseBody()).build()
    }.build()

    @After fun close() {
        models.clear()
        client.dispatcher.executorService.shutdownNow()
        client.connectionPool.evictAll()
    }

    private fun show(code: Int, language: UiLanguage) {
        handshakes.set(code)
        val app: Application = RuntimeEnvironment.getApplication()
        val store = GatewayStore(app, testKey)
        store.save(GatewayList(listOf(primary, alternate), primary.gatewayId))
        store.secrets(primary.gatewayId).save("device.fixture")
        store.secrets(alternate.gatewayId).save("device.fixture")
        store.settings(primary.gatewayId).edit().putString(GatewayStore.KEY_UI_LANGUAGE, language.wire).commit()
        val model = AppModel(app, null, store, client, Dispatchers.Unconfined).also { models.put("model", it) }
        val actions = AppActions(refresh = model::retryGateway, selectGateway = model::selectGateway)
        rule.setContent {
            val state by model.ui.collectAsState()
            ZigTheme { ZigApp(state, actions) }
        }
        rule.waitUntil(timeoutMillis = 5_000) {
            val state = model.ui.value
            state.screen != Screen.Loading &&
                state.connection in setOf(GatewaySocket.State.CLOSED, GatewaySocket.State.UNAUTHORIZED)
        }
    }

    private fun verifyAndCapture(name: String, heading: String, reason: String) {
        rule.onNodeWithText(heading).assertIsDisplayed()
        rule.onNodeWithText(reason).assertIsDisplayed()
        rule.onNodeWithTag("status-gateways").assertIsDisplayed()
        rule.onNodeWithTag("gateway-unreachable-retry").assertIsDisplayed()
        rule.runOnIdle {
            val view = rule.activity.window.decorView
            val bitmap = Bitmap.createBitmap(view.width, view.height, Bitmap.Config.ARGB_8888)
            try {
                view.draw(Canvas(bitmap))
                val directory = File("build/screenshots").apply { mkdirs() }
                directory.resolve("$name.png").outputStream().use { bitmap.compress(Bitmap.CompressFormat.PNG, 100, it) }
            } finally {
                bitmap.recycle()
            }
        }
    }

    @Test fun phoneEnglishProxyHandshakeShowsReasonAndRecovery() {
        show(502, UiLanguage.EN)
        verifyAndCapture("bug464-phone-en", "Cannot connect to this gateway", "The server returned an error (HTTP 502).")
    }

    @Test fun phoneKoreanRejectedHandshakeShowsReasonAndRecovery() {
        show(401, UiLanguage.KO)
        verifyAndCapture("bug464-phone-ko", "이 게이트웨이에 연결할 수 없어요", "게이트웨이가 이 기기의 인증을 거절했어요.")
    }

    @Test
    @Config(qualifiers = "w1280dp-h800dp-land-mdpi")
    fun tabletEnglishForbiddenHandshakeShowsReasonAndRecovery() {
        show(403, UiLanguage.EN)
        verifyAndCapture("bug464-tablet-en", "Cannot connect to this gateway", "The gateway didn’t accept this device’s credentials.")
    }

    @Test
    @Config(qualifiers = "w1280dp-h800dp-land-mdpi")
    fun tabletKoreanInvalidUpgradeShowsReasonAndRecovery() {
        show(200, UiLanguage.KO)
        verifyAndCapture("bug464-tablet-ko", "이 게이트웨이에 연결할 수 없어요", "채팅 연결을 시작하지 못했어요.")
    }

    @Test fun theRowOfTheGatewayOpensTheListThatSwitchesToTheOtherSavedOne() {
        show(502, UiLanguage.EN)

        rule.onNodeWithTag("status-gateways").performClick()
        rule.onNodeWithTag("status-gateway-${alternate.gatewayId}").performClick()

        rule.onNodeWithTag("scan").assertIsDisplayed()
        rule.onNodeWithTag("gateway-unreachable-retry").assertDoesNotExist()
    }
}
