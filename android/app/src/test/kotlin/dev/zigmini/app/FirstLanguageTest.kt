package dev.zigmini.app

import android.app.Application
import android.os.Bundle
import android.os.Looper
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.junit4.createEmptyComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.lifecycle.ViewModelProvider
import androidx.lifecycle.viewmodel.initializer
import androidx.lifecycle.viewmodel.viewModelFactory
import dev.zigmini.core.GatewayEntry
import dev.zigmini.core.GatewayList
import dev.zigmini.core.GatewaySocket
import dev.zigmini.core.I18n
import dev.zigmini.core.UiLanguage
import dev.zigmini.core.strings.AppStrings
import java.net.InetAddress
import java.time.Duration
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import okhttp3.Dns
import okhttp3.OkHttpClient
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotSame
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

private const val SIZE = "w411dp-h891dp-port-mdpi"
private const val KOREAN = "ko-rKR-$SIZE"
private const val ENGLISH = "en-rUS-$SIZE"

/** The language of the production activity while no gateway has told the app its own (note 1036), and what ends that. */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], qualifiers = KOREAN)
class FirstLanguageTest {
    @get:Rule val rule = createEmptyComposeRule()

    private val app: Application get() = RuntimeEnvironment.getApplication()
    private val store by lazy { GatewayStore(app, testKey) }
    private val id = "a".repeat(32)
    private val other = "b".repeat(32)
    private val controller = Robolectric.buildActivity(MainActivity::class.java)
    private val asked = CountDownLatch(1)
    private val told = CountDownLatch(1)
    @Volatile private var exchange = TlsAnswer(202, """{"state":"pending","claim":"${"C".repeat(43)}","code":"4821","msLeft":600000,"gatewayId":"$id"}""")
    @Volatile private var progress = """{"state":"pending","code":"4821","msLeft":590000}"""

    /** An English gateway that keeps its language to itself until [told]. */
    private val gateway = TlsGateway(null) { request ->
        when (request.path.substringBefore('?')) {
            "/api/enroll/exchange" -> exchange
            "/api/enroll/request" -> TlsAnswer(200, progress)
            "/api/device/status" -> TlsAnswer(200, """{"state":"approved"}""")
            "/api/settings/language" -> {
                asked.countDown()
                told.await(30, TimeUnit.SECONDS)
                TlsAnswer(200, """{"language":"en"}""")
            }
            "/ws" -> CHAT_OPENS
            else -> TlsAnswer(404, "{}")
        }
    }

    /** Every name is this computer, so the gateway has an address of the home network. */
    private val http = OkHttpClient.Builder().dns(object : Dns {
        override fun lookup(hostname: String) = listOf(InetAddress.getByName("127.0.0.1"))
    }).build()

    @After fun close() {
        told.countDown()
        shadowOf(Looper.getMainLooper()).idle()
        controller.pause().stop().destroy()
        gateway.close()
        http.dispatcher.executorService.shutdown()
        http.connectionPool.evictAll()
    }

    private fun settle() {
        shadowOf(Looper.getMainLooper()).idle()
        rule.waitForIdle()
    }

    /** Waits for [state]. The app's own delays run on the main looper, whose clock moves only here. */
    private fun until(state: () -> Boolean) = rule.waitUntil(timeoutMillis = 20_000) {
        shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(50))
        state()
    }

    private fun open(): AppModel {
        val model = AppModel(app, null, store, http)
        ViewModelProvider(controller.get(), viewModelFactory { initializer { model } })[AppModel::class.java]
        controller.create(Bundle()).start().resume().visible()
        settle()
        return model
    }

    /** The phone gets the language of [qualifiers] while the app is open, and the system does with the activity what the manifest says. */
    private fun changePhoneTo(qualifiers: String) {
        RuntimeEnvironment.setQualifiers(qualifiers)
        controller.configurationChange()
        controller.visible()
        settle()
    }

    private fun enroll(model: AppModel) = model.addGateway("http://mac-mini.local:${gateway.port}", "T".repeat(43))

    private fun assertFirstScreen(title: String, scan: String) {
        open()
        rule.onNodeWithText(title).assertIsDisplayed()
        rule.onNodeWithText(scan).assertIsDisplayed()
    }

    @Test
    fun aKoreanPhoneShowsTheFirstScreenInKorean() = assertFirstScreen("이 기기를 등록해야 합니다", "QR로 등록")

    @Test
    @Config(qualifiers = ENGLISH)
    fun anEnglishPhoneShowsTheFirstScreenInEnglish() = assertFirstScreen("Enroll this device", "Enroll with a QR code")

    @Test
    @Config(qualifiers = "ja-rJP-$SIZE")
    fun aPhoneInALanguageZigminiDoesNotHaveShowsEnglish() = assertFirstScreen("Enroll this device", "Enroll with a QR code")

    @Test
    fun theScanPromptAndEveryErrorOfTheEnrollmentAreInThePhonesLanguage() {
        app.haveCamera(allowed = true)
        val model = open()
        rule.onNodeWithTag("scan").performScrollTo().performClick()
        settle()
        assertEquals(I18n.t(AppStrings, "app.scanPrompt", UiLanguage.KO), shadowOf(controller.get()).nextStartedActivity.getStringExtra("PROMPT_MESSAGE"))

        model.addGateway("nowhere", "T".repeat(43))
        assertEquals("서버 주소가 올바르지 않습니다.", model.ui.value.notice)
        for ((answer, text) in listOf(
            TlsAnswer(410, """{"error":"token_expired"}""") to "QR 코드의 유효 시간이 지났습니다. 컴퓨터에서 새로 만들어 찍으세요.",
            TlsAnswer(500, """{"error":"internal"}""") to "기기 등록 실패 · 게이트웨이 오류 500: internal",
            TlsAnswer(502, "") to "기기 등록 실패 · 중간 프록시 오류 502 (게이트웨이 응답 아님)",
        )) {
            model.dismissNotice()
            exchange = answer
            enroll(model)
            until { model.ui.value.notice != null }
            assertEquals(text, model.ui.value.notice)
        }
    }

    @Test
    fun aSavedLanguageWinsOverThePhones() {
        store.list()
        store.save(GatewayList(listOf(GatewayEntry(id, "https://a.example", 1), GatewayEntry(other, "https://b.example", 2)), id))
        for ((gateway, language) in listOf(id to "en", other to "ko")) {
            store.settings(gateway).edit().putString(GatewayStore.KEY_UI_LANGUAGE, language).commit()
        }
        val model = open()
        assertEquals("an English gateway on a Korean phone", UiLanguage.EN, model.ui.value.uiLanguage)
        rule.onNodeWithText("Gateways").assertIsDisplayed()

        model.selectGateway(other)
        changePhoneTo(ENGLISH)
        assertEquals("a Korean gateway on an English phone", UiLanguage.KO, model.ui.value.uiLanguage)
        rule.onNodeWithText("게이트웨이").assertIsDisplayed()
    }

    @Test
    fun theEnrollmentEndsInThePhonesLanguageUntilTheGatewayHasToldItsOwn() {
        val model = open()
        val seen = CopyOnWriteArrayList<UiLanguage>()
        val watch = CoroutineScope(Dispatchers.Unconfined).launch { model.ui.collect { seen.addIfAbsent(it.uiLanguage) } }
        try {
            enroll(model)
            until { model.ui.value.enrollWait != null }
            rule.onNodeWithText("컴퓨터 화면을 보세요. 같은 번호가 보이면 컴퓨터에서 허용을 누르세요.").assertIsDisplayed()
            val sent = gateway.requests.single { it.path == "/api/enroll/exchange" }.body
            assertTrue("the computer lists the phone under this name: $sent", sent.contains("지그미니 앱"))

            progress = """{"state":"approved","deviceId":"d","credential":"new.secret","gatewayId":"$id"}"""
            until { model.ui.value.connection == GatewaySocket.State.OPEN && asked.count == 0L }
            assertEquals("the chat is open and the gateway has not answered yet", listOf(UiLanguage.KO), seen)

            told.countDown()
            until { model.ui.value.uiLanguage == UiLanguage.EN }
            assertEquals(listOf(UiLanguage.KO, UiLanguage.EN), seen)
            assertEquals("en", store.settings(id).getString(GatewayStore.KEY_UI_LANGUAGE, null))
        } finally {
            watch.cancel()
        }
    }

    @Test
    fun theFirstScreenFollowsThePhoneWhenItsLanguageChanges() {
        open()
        val before = controller.get()
        for ((phone, title) in listOf(ENGLISH to "Enroll this device", KOREAN to "이 기기를 등록해야 합니다")) {
            changePhoneTo(phone)
            rule.onNodeWithText(title).assertIsDisplayed()
        }
        assertNotSame("the system builds the activity anew for a language", before, controller.get())
    }
}
