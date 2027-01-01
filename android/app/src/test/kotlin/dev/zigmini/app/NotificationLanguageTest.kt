package dev.zigmini.app

import android.app.Application
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationChannelGroup
import android.app.NotificationManager
import android.net.Uri
import android.os.Looper
import androidx.compose.ui.test.ComposeTimeoutException
import androidx.compose.ui.test.junit4.createEmptyComposeRule
import androidx.lifecycle.ViewModelStore
import dev.zigmini.core.DecisionsPage
import dev.zigmini.core.GatewayEntry
import dev.zigmini.core.GatewayList
import dev.zigmini.core.GatewaySocket
import dev.zigmini.core.UiLanguage
import dev.zigmini.core.gatewayChannelId
import dev.zigmini.core.gatewayNotificationId
import dev.zigmini.core.parseEnvelope
import java.io.Closeable
import java.io.InputStream
import java.io.OutputStream
import java.security.Key
import java.security.KeyStoreSpi
import java.security.Provider
import java.security.Security
import java.security.cert.Certificate
import java.time.Duration
import java.util.Collections
import java.util.Date
import java.util.Enumeration
import okhttp3.OkHttpClient
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config

private const val ENGLISH_PHONE = "en-rUS-w411dp-h891dp-port-mdpi"
private const val KOREAN_PHONE = "ko-rKR-w411dp-h891dp-port-mdpi"

/** The Android Keystore for the service, which takes no test key: it has [testKey]'s key for every alias and nothing else. Public, as the JDK asks. */
internal class TestKeystore : KeyStoreSpi() {
    override fun engineLoad(stream: InputStream?, password: CharArray?) = Unit
    override fun engineGetKey(alias: String, password: CharArray?): Key = testKey(alias)
    override fun engineContainsAlias(alias: String) = true
    override fun engineIsKeyEntry(alias: String) = true
    override fun engineIsCertificateEntry(alias: String) = false
    override fun engineGetCertificate(alias: String): Certificate? = null
    override fun engineGetCertificateChain(alias: String): Array<Certificate>? = null
    override fun engineGetCertificateAlias(cert: Certificate?): String? = null
    override fun engineGetCreationDate(alias: String): Date? = null
    override fun engineAliases(): Enumeration<String> = Collections.emptyEnumeration()
    override fun engineSize() = 0
    override fun engineSetKeyEntry(alias: String, key: Key?, password: CharArray?, chain: Array<out Certificate>?): Unit = throw UnsupportedOperationException()
    override fun engineSetKeyEntry(alias: String, key: ByteArray?, chain: Array<out Certificate>?): Unit = throw UnsupportedOperationException()
    override fun engineSetCertificateEntry(alias: String, cert: Certificate?): Unit = throw UnsupportedOperationException()
    override fun engineDeleteEntry(alias: String): Unit = throw UnsupportedOperationException()
    override fun engineStore(stream: OutputStream?, password: CharArray?): Unit = throw UnsupportedOperationException()
}

@Suppress("DEPRECATION") // The constructor with a text for the version is not in every Android the app runs on.
private class TestKeystoreProvider : Provider("AndroidKeyStore", 1.0, "keys for tests") {
    init {
        put("KeyStore.AndroidKeyStore", TestKeystore::class.java.name)
    }
}

/** A gateway on a real socket with a [language] of its own; null is an older one that does not know the setting. */
internal class SpeakingGateway(val id: String, val name: String, @Volatile var language: String?) : Closeable {
    private val server = TlsGateway(null) { request ->
        when (request.path.substringBefore('?')) {
            "/api/device/status" -> TlsAnswer(200, """{"state":"approved"}""")
            "/api/settings/language" -> {
                if (request.method == "PUT") language = Regex("\"(en|ko)\"").find(request.body)!!.groupValues[1]
                language?.let { TlsAnswer(200, """{"language":"$it"}""") } ?: TlsAnswer(404, "{}")
            }
            "/ws" -> CHAT_OPENS
            else -> TlsAnswer(404, "{}")
        }
    }
    val entry get() = GatewayEntry(id, server.url, 1, name = name)

    /** Somebody picks [next] on the computer, and the gateway tells every phone. */
    fun change(next: String) {
        language = next
        server.say("""{"v":1,"id":"${"e".repeat(64)}","ts":"2027-01-01T00:00:00.000Z","conv":"*","type":"ui-language.updated","data":{"language":"$next"}}""")
    }

    override fun close() = server.close()
}

/** A phone enrolled with [gateways], the first one in use, and its real [ConnectionService]. Each gateway has told its language before. */
internal class NotifyingPhone(vararg gateways: SpeakingGateway) : Closeable {
    val app: Application = RuntimeEnvironment.getApplication()
    val store = GatewayStore(app, testKey)
    val manager: NotificationManager = app.getSystemService(NotificationManager::class.java)
    private val service = Robolectric.buildService(ConnectionService::class.java)
    private var created = false
    private var starts = 0

    init {
        check(Security.addProvider(TestKeystoreProvider()) > 0) { "there is an Android Keystore already" }
        store.list()
        store.save(GatewayList(gateways.map { it.entry }, gateways.first().id))
        for (gateway in gateways) {
            store.secrets(gateway.id).save("device.fixture")
            gateway.language?.let { store.settings(gateway.id).edit().putString(GatewayStore.KEY_UI_LANGUAGE, it).commit() }
        }
    }

    fun startService() {
        service.create()
        created = true
        service.startCommand(0, ++starts)
    }

    /** Gives the running service what the app has asked to start since the last call. */
    fun deliver() = generateSequence { shadowOf(app).nextStartedService }
        .filter { created && it.component?.className == ConnectionService::class.java.name }
        .forEach { _ -> service.startCommand(0, ++starts) }

    /** The phone gets the language of [qualifiers] while the service runs. */
    fun changeTo(qualifiers: String) {
        RuntimeEnvironment.setQualifiers(qualifiers)
        service.get().onConfigurationChanged(app.resources.configuration)
    }

    /** The title, the summary and the lines of the connection notification that shows now. */
    fun standing(): List<String> {
        val extras = shadowOf(manager).getNotification(ReminderNotifier.CONNECTION_ID)?.extras ?: return emptyList()
        val lines = extras.getCharSequenceArray(Notification.EXTRA_TEXT_LINES)?.toList().orEmpty()
        return (listOf(extras.getCharSequence(Notification.EXTRA_TITLE), extras.getCharSequence(Notification.EXTRA_TEXT)) + lines).map { it.toString() }
    }

    /** The names of the connection channel and of [gateway]'s reminder and question channels; null for one that is not there. */
    fun channelNames(gateway: SpeakingGateway): List<String?> = channels(gateway).map { manager.getNotificationChannel(it)?.name?.toString() }

    fun channels(gateway: SpeakingGateway) = listOf(
        ReminderNotifier.CHANNEL_CONNECTION,
        gatewayChannelId(ReminderNotifier.CHANNEL_REMINDERS, gateway.id),
        gatewayChannelId(ReminderNotifier.CHANNEL_QUESTIONS, gateway.id),
    )

    /** The notification of a reminder that [gateway] sends: an event of [start], all day long or with [minutesBefore] of notice. */
    fun remind(gateway: SpeakingGateway, start: String, minutesBefore: Int = 0): Notification {
        val id = "reminder-$start"
        val envelope = parseEnvelope(
            """{"v":1,"id":"e-1","ts":"2026-09-28T05:50:00.000Z","conv":"*","type":"reminder","data":{"id":"$id","title":"Dentist","start":"$start","end":null,"allDay":${start.length == 10},"minutesBefore":$minutesBefore,"note":""}}""",
        )!!
        assertTrue(ReminderNotifier(app).handle(NotifyGateway(gateway.id, gateway.name, null), envelope) { true })
        return shadowOf(manager).getNotification(id, gatewayNotificationId(gateway.id, ReminderNotifier.REMINDER_ID))
    }

    override fun close() {
        if (created) service.destroy()
        Security.removeProvider("AndroidKeyStore")
    }
}

/** Bug 1063: the app's own words in its notifications are in the language of its screens, and follow when that changes. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], qualifiers = ENGLISH_PHONE)
class NotificationLanguageTest {
    @get:Rule val rule = createEmptyComposeRule()

    private val open = mutableListOf<Closeable>()
    private val models = ViewModelStore()
    private val http = OkHttpClient()
    private val english = listOf("Staying connected", "Reminders", "Confirmation requests")
    private val korean = listOf("연결 유지", "일정 알림", "확인 요청")

    @After fun close() {
        models.clear()
        shadowOf(Looper.getMainLooper()).idle()
        open.asReversed().forEach { it.close() }
        http.dispatcher.executorService.shutdown()
        http.connectionPool.evictAll()
    }

    private fun gateway(name: String, language: String?) = SpeakingGateway(name.first().lowercase().repeat(32), name, language).also { open += it }

    private fun phone(vararg gateways: SpeakingGateway) = NotifyingPhone(*gateways).also { open += it }

    private fun appOf(phone: NotifyingPhone) = AppModel(phone.app, null, phone.store, http).also { models.put("model", it) }

    /** Waits until [actual] is [expected]. What the sockets tell the app arrives through the main looper, which runs only here. */
    private fun <T> assertSoon(phone: NotifyingPhone, expected: T, actual: () -> T) {
        try {
            rule.waitUntil(timeoutMillis = 20_000) {
                shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(50))
                phone.deliver()
                actual() == expected
            }
        } catch (_: ComposeTimeoutException) {
            // The comparison below fails and tells what is there instead.
        }
        assertEquals(expected, actual())
    }

    private fun assertStanding(phone: NotifyingPhone, vararg texts: String) = assertSoon(phone, texts.toList()) { phone.standing() }

    private fun textOf(notification: Notification) = notification.extras.getCharSequence(Notification.EXTRA_TEXT).toString()

    @Test
    fun aKoreanGatewayGivesEveryTextOfTheAppInKorean() {
        val home = gateway("Home", "ko")
        val phone = phone(home)
        phone.startService()

        assertStanding(phone, "Home 연결 유지 중", "게이트웨이 1곳 중 1곳 연결됨", "Home · 연결됨")
        assertEquals("Dentist · 9월 28일 종일 일정", textOf(phone.remind(home, "2026-09-28")))
        val timed = textOf(phone.remind(home, "2026-09-28T15:00:00.000+09:00", minutesBefore = 10))
        assertTrue(timed, timed.endsWith(" 시작 (10분 전 알림)"))
        assertEquals(korean, phone.channelNames(home))
    }

    /** What an update of the app finds: English names, and settings the user made on the phone. */
    @Test
    fun channelsWithEnglishNamesGetKoreanOnesAndKeepEverythingElse() {
        val home = gateway("Home", "ko")
        val phone = phone(home)
        fun settings() = phone.channels(home).map { id ->
            val channel = phone.manager.getNotificationChannel(id)
            listOf(
                channel.id, channel.importance, channel.sound, channel.shouldVibrate(), channel.vibrationPattern?.toList(),
                channel.shouldShowLights(), channel.canShowBadge(), channel.group,
            )
        }
        val (connection, reminders, questions) = phone.channels(home)
        phone.manager.createNotificationChannelGroup(NotificationChannelGroup(home.id, home.name))
        phone.manager.createNotificationChannels(listOf(
            NotificationChannel(connection, english[0], NotificationManager.IMPORTANCE_LOW).apply {
                setSound(null, null)
                setShowBadge(false)
            },
            NotificationChannel(reminders, english[1], NotificationManager.IMPORTANCE_LOW).apply {
                group = home.id
                setSound(Uri.parse("content://media/internal/audio/media/7"), null)
                vibrationPattern = longArrayOf(0, 250)
                enableLights(true)
            },
            NotificationChannel(questions, english[2], NotificationManager.IMPORTANCE_NONE).apply { group = home.id },
        ))
        val before = settings()

        phone.startService()

        assertEquals(korean, phone.channelNames(home))
        assertEquals(before, settings())
    }

    @Test
    fun aDeletedChannelStaysAwayWhenTheOthersGetTheirNames() {
        val home = gateway("Home", "en")
        val phone = phone(home)
        phone.remind(home, "2026-09-28")
        val (_, reminders, questions) = phone.channels(home)
        assertEquals(english.drop(1), phone.channelNames(home).drop(1))
        phone.manager.deleteNotificationChannel(questions)

        phone.store.settings(home.id).edit().putString(GatewayStore.KEY_UI_LANGUAGE, "ko").commit()
        phone.startService()

        assertNull(phone.manager.getNotificationChannel(questions))
        assertEquals("일정 알림", phone.manager.getNotificationChannel(reminders).name.toString())
    }

    @Test
    fun theRunningServiceFollowsTheLanguageThatIsPickedInTheAppOrOnTheComputer() {
        val home = gateway("Home", "ko")
        val phone = phone(home)
        val model = appOf(phone)
        phone.startService()
        assertStanding(phone, "Home 연결 유지 중", "게이트웨이 1곳 중 1곳 연결됨", "Home · 연결됨")
        phone.remind(home, "2026-09-28")
        assertSoon(phone, GatewaySocket.State.OPEN) { model.ui.value.connection }

        model.setUiLanguage(UiLanguage.EN)
        assertStanding(phone, "Home stays connected", "1 of 1 gateways connected", "Home · connected")
        assertSoon(phone, english) { phone.channelNames(home) }

        home.change("ko")
        assertStanding(phone, "Home 연결 유지 중", "게이트웨이 1곳 중 1곳 연결됨", "Home · 연결됨")
        assertSoon(phone, korean) { phone.channelNames(home) }
        val posted = shadowOf(phone.manager).getNotification(ReminderNotifier.CONNECTION_ID)
        assertTrue("the same notification again does not alert", posted.flags and Notification.FLAG_ONLY_ALERT_ONCE != 0)
    }

    /** The screens have the language of the gateway in use, so the notifications of every gateway have it too. */
    @Test
    fun anotherGatewayInUseBringsItsLanguageToTheNotificationsOfAll() {
        val home = gateway("Home", "ko")
        val office = gateway("Office", "en")
        val phone = phone(home, office)
        val model = appOf(phone)
        phone.startService()
        assertStanding(phone, "Home 연결 유지 중", "게이트웨이 2곳 중 2곳 연결됨", "Home · 연결됨", "Office · 연결됨")
        phone.remind(home, "2026-09-28")

        model.selectGateway(office.id)
        assertStanding(phone, "Office stays connected", "2 of 2 gateways connected", "Home · connected", "Office · connected")
        assertSoon(phone, english) { phone.channelNames(home) }
        assertEquals("Dentist · Sep 29 all-day event", textOf(phone.remind(home, "2026-09-29")))
    }

    @Test
    @Config(qualifiers = KOREAN_PHONE)
    fun withoutASavedLanguageTheNotificationsFollowThePhones() {
        val home = gateway("Home", null)
        val phone = phone(home)
        phone.startService()
        assertStanding(phone, "Home 연결 유지 중", "게이트웨이 1곳 중 1곳 연결됨", "Home · 연결됨")
        phone.remind(home, "2026-09-28")
        assertEquals(korean, phone.channelNames(home))

        phone.changeTo(ENGLISH_PHONE)
        assertStanding(phone, "Home stays connected", "1 of 1 gateways connected", "Home · connected")
        assertSoon(phone, english) { phone.channelNames(home) }
    }

    @Test
    @Config(qualifiers = KOREAN_PHONE)
    fun anEnglishGatewayStaysEnglishOnAKoreanPhone() {
        val home = gateway("Home", "en")
        val phone = phone(home)
        phone.startService()
        assertStanding(phone, "Home stays connected", "1 of 1 gateways connected", "Home · connected")
        assertEquals("Dentist · Sep 28 all-day event", textOf(phone.remind(home, "2026-09-28")))
        phone.changeTo(KOREAN_PHONE)
        assertStanding(phone, "Home stays connected", "1 of 1 gateways connected", "Home · connected")
        assertEquals(english, phone.channelNames(home))
    }

    @Test
    fun aLanguageWithoutAnEnrolledGatewayStartsNoService() {
        val app: Application = RuntimeEnvironment.getApplication()
        val hooks = AppModelTestHooks(initialState = UiState(screen = Screen.Chat), decisions = { _, _ -> DecisionsPage() }, answerDecision = { _, _ -> null })
        val model = AppModel(app, hooks).also { models.put("model", it) }
        model.setUiLanguage(UiLanguage.KO)
        shadowOf(Looper.getMainLooper()).idle()
        assertEquals(UiLanguage.KO, model.ui.value.uiLanguage)
        assertNull(shadowOf(app).nextStartedService)
    }
}
