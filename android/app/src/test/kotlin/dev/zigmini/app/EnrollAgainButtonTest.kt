package dev.zigmini.app

import android.app.Application
import android.content.Context
import android.graphics.Bitmap
import android.graphics.Canvas
import android.os.Looper
import androidx.activity.ComponentActivity
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.getBoundsInRoot
import androidx.compose.ui.test.getUnclippedBoundsInRoot
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.test.performTextReplacement
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.test.swipeUp
import androidx.compose.ui.text.TextLayoutResult
import androidx.compose.ui.unit.Density
import androidx.lifecycle.ViewModelStore
import dev.zigmini.app.ui.AppActions
import dev.zigmini.app.ui.ThemeChoice
import dev.zigmini.app.ui.ZigApp
import dev.zigmini.app.ui.ZigTheme
import dev.zigmini.core.GatewayEntry
import dev.zigmini.core.GatewayList
import dev.zigmini.core.GatewaySocket
import dev.zigmini.core.Outbox
import dev.zigmini.core.OutboxEntry
import dev.zigmini.core.OutboxState
import dev.zigmini.core.UiLanguage
import java.io.File
import java.net.ConnectException
import java.net.InetAddress
import java.net.SocketTimeoutException
import java.net.URLEncoder
import java.time.Duration
import kotlinx.coroutines.Dispatchers
import okhttp3.Dns
import okhttp3.OkHttpClient
import okhttp3.Protocol
import okhttp3.Request
import okhttp3.Response
import okhttp3.ResponseBody.Companion.toResponseBody
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

private const val HINT = "gateway-unreachable-hint"

/** The way from an unreachable gateway to a new enrollment: it stands beside "Try again" on every failure, and nothing is lost on it. */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], qualifiers = "w411dp-h891dp-mdpi")
class EnrollAgainButtonTest {
    @get:Rule val rule = createAndroidComposeRule<ComponentActivity>()

    private val app: Application get() = RuntimeEnvironment.getApplication()
    private val store by lazy { GatewayStore(app, testKey) }
    private val id = "a".repeat(32)
    private val other = GatewayEntry("b".repeat(32), "https://office.example", 2, name = "Office")
    private val models = ViewModelStore()
    private val servers = mutableListOf<TlsGateway>()
    private var shown by mutableStateOf<AppModel?>(null)
    @Volatile private var failure: (Request) -> Response = { throw ConnectException() }
    @Volatile private var exchange = TlsAnswer(202, """{"state":"pending","claim":"${"C".repeat(43)}","code":"4821","msLeft":600000,"gatewayId":"$id"}""")
    @Volatile private var progress = """{"state":"pending","code":"4821","msLeft":590000}"""
    private val broken = OkHttpClient.Builder().addInterceptor { failure(it.request()) }.build()

    /** Every name is this computer, so a gateway on a `.local` address answers, or refuses, on a real socket. */
    private val real = OkHttpClient.Builder().dns(object : Dns {
        override fun lookup(hostname: String) = listOf(InetAddress.getByName("127.0.0.1"))
    }).build()

    @After fun close() {
        models.clear()
        servers.forEach { it.close() }
        for (client in listOf(broken, real)) {
            client.dispatcher.executorService.shutdown()
            client.connectionPool.evictAll()
        }
    }

    private fun server(identity: TlsIdentity?, port: Int = 0) = TlsGateway(identity, port) { request ->
        when (request.path.substringBefore('?')) {
            "/api/enroll/exchange" -> exchange
            "/api/enroll/request" -> TlsAnswer(200, progress)
            "/api/device/status" -> TlsAnswer(200, """{"state":"approved"}""")
            "/ws" -> CHAT_OPENS
            else -> TlsAnswer(404, "{}")
        }
    }.also { servers += it }

    /** The address of a gateway in the home network whose port is closed. */
    private fun closedHomeAddress(): String {
        val gone = server(null)
        gone.close()
        return "http://mac-mini.local:${gone.port}"
    }

    private fun start(fontScale: Float = 1f) = rule.setContent {
        shown?.let { model ->
            key(model) {
                val state by model.ui.collectAsState()
                ZigTheme(state.themeChoice, state.lowSpec) {
                    CompositionLocalProvider(LocalDensity provides Density(LocalDensity.current.density, fontScale)) {
                        ZigApp(state, AppActions(
                            addGateway = model::addGateway, cancelEnrollment = model::cancelEnrollment, openPage = model::openPage,
                            openMore = model::openMore, refresh = model::retryGateway,
                        ))
                    }
                }
            }
        }
    }

    /** Waits for [state]. The app's own delays run on the main looper, whose clock moves only here. */
    private fun until(state: () -> Boolean) = rule.waitUntil(timeoutMillis = 20_000) {
        shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(50))
        state()
    }

    private fun open(client: OkHttpClient, vararg saved: GatewayEntry): AppModel {
        store.save(GatewayList(saved.toList(), saved.first().gatewayId))
        for (entry in saved) store.secrets(entry.gatewayId).save("old.${entry.gatewayId.take(1)}")
        val model = AppModel(app, null, store, client, Dispatchers.Unconfined).also { models.put("model", it) }
        rule.runOnUiThread { shown = model }
        until { model.ui.value.gatewayFailure != null }
        rule.onNodeWithTag("gateway-unreachable-retry").assertExists()
        return model
    }

    private fun failing(url: String, pin: String?, reason: GatewayFailure, answer: (Request) -> Response): AppModel {
        failure = answer
        return open(broken, GatewayEntry(id, url, 1, name = "Home", pin = pin)).also { assertEquals(url, reason, it.ui.value.gatewayFailure) }
    }

    private fun http(code: Int): (Request) -> Response = { request ->
        Response.Builder().request(request).protocol(Protocol.HTTP_1_1).code(code).message("fixture").body("".toResponseBody()).build()
    }

    private fun AppModel.place() = PagePlace(ui.value.page, ui.value.morePage)

    /** Both buttons and the line about them stand whole on the screen, one under the other with room between them. */
    private fun assertBothButtons(about: String) {
        val screen = rule.onRoot().getBoundsInRoot()
        val (retry, enroll, hint) = listOf("gateway-unreachable-retry", "gateway-unreachable-enroll", HINT).map { rule.onNodeWithTag(it).assertIsDisplayed().getBoundsInRoot() }
        assertTrue("$about: $retry stands above $enroll", retry.bottom < enroll.top)
        assertTrue("$about: $enroll stands above $hint", enroll.bottom < hint.top)
        for (part in listOf(retry, enroll, hint)) assertTrue("$about: $part is inside $screen", part.left >= screen.left && part.right <= screen.right && part.bottom <= screen.bottom)
    }

    /** Pastes an enrollment text of this gateway, now at [server], into the form of the gateway page and sends it. */
    private fun paste(server: TlsGateway, identity: TlsIdentity) {
        val text = "zigmini://enroll?v=2&u=${URLEncoder.encode(server.url, Charsets.UTF_8)}&f=${identity.pin}&t=${"T".repeat(43)}&g=$id&n=Home"
        rule.onNodeWithTag("token").performScrollTo().performTextReplacement(text)
        rule.onNodeWithTag("enroll").performScrollTo().performClick()
    }

    @Test
    fun everyFailureOfEveryGatewayLeadsToTheEnrollment() {
        class Case(val url: String, val pin: String?, val reason: GatewayFailure, val answer: (Request) -> Response)
        start()
        for (case in listOf(
            Case("http://192.168.0.7:8701", null, GatewayFailure.Reason.Refused) { throw ConnectException() },
            Case("http://zig.tail1234.ts.net:8701", null, GatewayFailure.Reason.Timeout) { throw SocketTimeoutException() },
            Case("https://zig.example.com", null, GatewayFailure.Http(502), http(502)),
            Case("https://192.168.0.7:8702", "A".repeat(43), GatewayFailure.Http(503), http(503)),
            Case("http://mac-mini.local:8701", null, GatewayFailure.Http(504), http(504)),
            Case("https://zig.example.com", null, GatewayFailure.Reason.Rejected, http(403)),
        )) {
            val model = failing(case.url, case.pin, case.reason, case.answer)
            assertBothButtons("${case.url} ${case.reason}")
            rule.onNodeWithTag("gateway-unreachable-enroll").performClick()
            assertEquals(PagePlace(AppPage.More, MorePage.Gateway), model.place())
            rule.onNodeWithTag("scan").assertIsDisplayed()
        }
    }

    @Test
    fun anEnrollmentThatDoesNotCompleteChangesNothing() {
        val identity = TlsIdentity.create()
        val encrypted = server(identity)
        val saved = listOf(GatewayEntry(id, closedHomeAddress(), 1, name = "Home"), other)
        start()
        val model = open(real, *saved.toTypedArray())
        fun unchanged(about: String) {
            assertEquals(about, GatewayList(saved, id), store.list())
            assertEquals(about, "old.a", store.secrets(id).load())
            assertEquals(about, "old.b", store.secrets(other.gatewayId).load())
            assertEquals(about, PagePlace(AppPage.More, MorePage.Gateway), model.place())
        }
        rule.onNodeWithTag("gateway-unreachable-enroll").performClick()

        val pending = exchange
        exchange = TlsAnswer(410, """{"error":"token_used"}""")
        paste(encrypted, identity)
        until { model.ui.value.notice?.startsWith("This QR code was used already.") == true }
        unchanged("the exchange failed")

        exchange = pending
        paste(encrypted, identity)
        until { model.ui.value.enrollWait != null }
        rule.onNodeWithTag("enroll-cancel").performClick()
        until { model.ui.value.enrollWait == null }
        unchanged("cancelled while it waited")

        progress = """{"state":"denied"}"""
        paste(encrypted, identity)
        until { model.ui.value.pairingMessage == "The enrollment was denied on the computer." }
        // The gateway page is drawn again: Back on the waiting screen before it only ends the wait.
        rule.onNodeWithTag("pairing-message").assertIsDisplayed()
        unchanged("denied on the computer")

        rule.runOnUiThread { rule.activity.onBackPressedDispatcher.onBackPressed() }
        until { model.place() == PagePlace(AppPage.Chat, null) }
        assertBothButtons("after Back")
        assertEquals(GatewayList(saved, id), store.list())
    }

    @Test
    fun enrollingAgainFromTheFailureReplacesOnlyThisGatewaysEnrollment() {
        val identity = TlsIdentity.create()
        val encrypted = server(identity)
        val phone = app.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        store.list()
        phone.edit().putString(GatewayStore.KEY_THEME, "dark").putBoolean(GatewayStore.KEY_LOW_SPEC, true).putString(GatewayStore.KEY_HAND, "left").commit()
        for (gateway in listOf(id, other.gatewayId)) {
            store.settings(gateway).edit().putString(GatewayStore.KEY_UI_LANGUAGE, "ko").putBoolean(GatewayStore.KEY_TTS, true).commit()
            store.saveOutbox(gateway, Outbox(listOf(OutboxEntry("t-$gateway", "main", "unsent", emptyList(), emptyList(), null, 1, OutboxState.Failed))))
        }
        val gatewaySettings = store.settings(id).all.toMap()
        val otherSettings = store.settings(other.gatewayId).all.toMap()
        val phoneSettings = phone.all - GatewayStore.KEY_GATEWAYS
        start()
        val model = open(real, GatewayEntry(id, closedHomeAddress(), 1, name = "Home"), other)
        assertEquals(GatewayFailure.Reason.Refused, model.ui.value.gatewayFailure)

        rule.onNodeWithTag("gateway-unreachable-enroll").performClick()
        paste(encrypted, identity)
        until { model.ui.value.enrollWait != null }
        rule.onNodeWithTag("code").assertIsDisplayed()
        assertEquals("nothing is replaced before the computer allows it", "old.a", store.secrets(id).load())
        progress = """{"state":"approved","deviceId":"d","credential":"new.secret","gatewayId":"$id"}"""
        until { model.ui.value.screen == Screen.Chat && model.ui.value.connection == GatewaySocket.State.OPEN }

        val list = store.list()
        assertEquals(listOf(id, other.gatewayId), list.entries.map { it.gatewayId })
        assertEquals(id, list.active)
        assertEquals(encrypted.url to identity.pin, list.activeEntry!!.let { it.baseUrl to it.pin })
        assertEquals("new.secret", store.secrets(id).load())
        val exchange = encrypted.requests.single { it.path == "/api/enroll/exchange" }
        assertTrue(exchange.body, exchange.body.contains("\"replaces\":\"old.a\""))
        assertEquals(other, list.entries.last())
        assertEquals("old.b", store.secrets(other.gatewayId).load())
        assertEquals(otherSettings, store.settings(other.gatewayId).all)
        assertEquals(gatewaySettings, store.settings(id).all.filterKeys(gatewaySettings::containsKey))
        assertEquals(phoneSettings, phone.all.filterKeys(phoneSettings::containsKey))
        val state = model.ui.value
        assertEquals(listOf(UiLanguage.KO, true, ThemeChoice.Dark, true), listOf(state.uiLanguage, state.ttsEnabled, state.themeChoice, state.lowSpec))
    }

    @Test
    fun backFromTheEnrollmentKeepsAGatewayThatIsOnlySwitchedOff() {
        val address = closedHomeAddress()
        val entry = GatewayEntry(id, address, 1, name = "Home")
        start()
        val model = open(real, entry, other)
        rule.onNodeWithTag("gateway-unreachable-enroll").performClick()
        rule.onNodeWithTag("scan").assertIsDisplayed()

        rule.runOnUiThread { rule.activity.onBackPressedDispatcher.onBackPressed() }
        until { model.place() == PagePlace(AppPage.Chat, null) }
        assertBothButtons("after Back")
        assertEquals(GatewayList(listOf(entry, other), id), store.list())
        assertEquals("old.a", store.secrets(id).load())
        assertEquals("old.b", store.secrets(other.gatewayId).load())

        val back = server(null, address.substringAfterLast(':').toInt())
        until { model.ui.value.screen == Screen.Chat && model.ui.value.connection == GatewaySocket.State.OPEN }
        rule.onNodeWithTag("input").assertIsDisplayed()
        assertTrue(back.requests.all { it.headers["authorization"] == "Bearer old.a" })
        assertEquals(GatewayList(listOf(entry, other), id), store.list())
    }

    private fun picture(
        name: String, language: UiLanguage, theme: ThemeChoice, url: String = "http://192.168.0.7:8701",
        reason: GatewayFailure = GatewayFailure.Reason.Refused, answer: (Request) -> Response = { throw ConnectException() },
    ) {
        app.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString(GatewayStore.KEY_THEME, theme.wire).commit()
        store.settings(id).edit().putString(GatewayStore.KEY_UI_LANGUAGE, language.wire).commit()
        start()
        failing(url, null, reason, answer)
        assertBothButtons(name)
        shoot(name)
    }

    private fun shoot(name: String) {
        rule.runOnIdle {
            val view = rule.activity.window.decorView
            val bitmap = Bitmap.createBitmap(view.width, view.height, Bitmap.Config.ARGB_8888)
            try {
                view.draw(Canvas(bitmap))
                File("build/screenshots").apply { mkdirs() }.resolve("enroll-again-$name.png").outputStream().use { bitmap.compress(Bitmap.CompressFormat.PNG, 100, it) }
            } finally {
                bitmap.recycle()
            }
        }
    }

    /** Swipes up a little at a time until [tag] stands whole on the screen. */
    private fun swipeTo(tag: String) {
        val screen = rule.onRoot().getBoundsInRoot()
        fun place() = rule.onNodeWithTag(tag).getUnclippedBoundsInRoot()
        for (swipe in 1..12) {
            if (place().bottom <= screen.bottom) break
            rule.onRoot().performTouchInput { swipeUp(startY = centerY, endY = centerY - height / 6f) }
            rule.waitForIdle()
        }
        assertTrue("$tag at ${place()} is inside $screen", place().top >= screen.top && place().bottom <= screen.bottom)
    }

    /** The largest letters of Android's settings, with two gateways, so the row that picks one is there too. */
    private fun largestLetters(picture: String?) {
        store.settings(id).edit().putString(GatewayStore.KEY_UI_LANGUAGE, "ko").commit()
        app.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString(GatewayStore.KEY_THEME, "light").commit()
        start(fontScale = 2f)
        val model = open(broken, GatewayEntry(id, "http://192.168.0.7:8701", 1, name = "Home"), other)
        rule.onNodeWithTag("status-gateways").assertExists()
        val texts = rule.onAllNodes(SemanticsMatcher.keyIsDefined(SemanticsActions.GetTextLayoutResult), useUnmergedTree = true).fetchSemanticsNodes()
        assertTrue("title, reason, gateway, two buttons and the line: ${texts.size}", texts.size >= 6)
        for (node in texts) {
            val layout = mutableListOf<TextLayoutResult>().also { node.config[SemanticsActions.GetTextLayoutResult].action?.invoke(it) }.single()
            assertTrue("cut off: ${layout.layoutInput.text}", !layout.isCutShort())
        }
        if (picture != null) {
            val screen = rule.onRoot().getBoundsInRoot()
            val line = rule.onNodeWithTag(HINT).getUnclippedBoundsInRoot()
            assertTrue("the line $line ends below the screen $screen", line.bottom > screen.bottom)
            shoot("$picture-top")
        }
        swipeTo("gateway-unreachable-retry")
        swipeTo("gateway-unreachable-enroll")
        swipeTo(HINT)
        if (picture != null) shoot("$picture-end")
        rule.onNodeWithTag("gateway-unreachable-enroll").performClick()
        assertEquals(PagePlace(AppPage.More, MorePage.Gateway), model.place())
    }

    @Test
    @Config(qualifiers = "w320dp-h480dp-xhdpi")
    fun theLargestLettersOnASmallPhoneScrollToTheLastLine() = largestLetters("320-font2-ko")

    @Test
    @Config(qualifiers = "w360dp-h780dp-xhdpi")
    fun theLargestLettersOnANarrowPhoneAreNotCutOff() = largestLetters(null)

    @Test
    @Config(qualifiers = "w360dp-h780dp-xhdpi")
    fun narrowKoreanLight() = picture("narrow-ko-light", UiLanguage.KO, ThemeChoice.Light)

    @Test
    @Config(qualifiers = "w360dp-h780dp-xhdpi")
    fun narrowKoreanDark() = picture("narrow-ko-dark", UiLanguage.KO, ThemeChoice.Dark)

    @Test
    @Config(qualifiers = "w360dp-h780dp-xhdpi")
    fun narrowEnglishLight() = picture("narrow-en-light", UiLanguage.EN, ThemeChoice.Light)

    @Test
    @Config(qualifiers = "w360dp-h780dp-xhdpi")
    fun narrowKoreanOwnDomainWithAServerError() =
        picture("narrow-ko-own-domain-502", UiLanguage.KO, ThemeChoice.Light, "https://zig.example.com", GatewayFailure.Http(502), http(502))

    @Test
    @Config(qualifiers = "w800dp-h967dp-xhdpi")
    fun unfoldedKoreanLight() = picture("unfolded-ko-light", UiLanguage.KO, ThemeChoice.Light)

    @Test
    @Config(qualifiers = "w800dp-h967dp-xhdpi")
    fun unfoldedKoreanDark() = picture("unfolded-ko-dark", UiLanguage.KO, ThemeChoice.Dark)
}
