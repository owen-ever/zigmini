package dev.zigmini.app

import android.app.Application
import android.os.Looper
import androidx.lifecycle.ViewModelStore
import dev.zigmini.app.ui.ENGINE_CHECK_PATH
import dev.zigmini.app.ui.FormalSettings
import dev.zigmini.app.ui.FormalTool
import dev.zigmini.app.ui.OUTPUT_CHECK_PATH
import dev.zigmini.app.ui.SettingId
import dev.zigmini.app.ui.installFormal
import dev.zigmini.core.GatewayApi
import dev.zigmini.core.ChatState
import dev.zigmini.core.DecisionsPage
import dev.zigmini.core.Envelope
import dev.zigmini.core.GatewayEntry
import dev.zigmini.core.GatewayException
import dev.zigmini.core.GatewayList
import dev.zigmini.core.GatewaySocket
import dev.zigmini.core.I18n
import dev.zigmini.core.UiLanguage
import dev.zigmini.core.parseEnvelope
import dev.zigmini.core.strings.SettingsStrings
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.Dispatchers
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Protocol
import okhttp3.Request
import okhttp3.Response
import okhttp3.ResponseBody.Companion.toResponseBody
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class SecuritySettingsModelTest {
    private val app: Application = RuntimeEnvironment.getApplication()
    private val models = ViewModelStore()
    private val a = GatewayEntry("a".repeat(32), "https://a.example", 1)
    private val store = GatewayStore(app, testKey).also { it.save(GatewayList(listOf(a), a.gatewayId)) }
    private val http = OkHttpClient.Builder().addInterceptor { chain ->
        val path = chain.request().url.encodedPath
        Response.Builder().request(chain.request()).protocol(Protocol.HTTP_1_1)
            .code(if (path == "/ws") 500 else 200).message("fixture")
            .body((if (path == "/api/device/status") """{"state":"pending"}""" else "{}").toResponseBody("application/json".toMediaType())).build()
    }.build()
    private val tool = FormalTool("tla-tlc", "TLA+ (TLC 1.7.4)", "desc", true, "installed", null)

    private fun drain() = shadowOf(Looper.getMainLooper()).idle()
    private fun event(type: String, data: String): Envelope = parseEnvelope("""{"type":"$type","conv":"*","data":$data}""")!!
    private fun model(
        read: suspend (String) -> Boolean? = { null },
        write: suspend (String, Boolean) -> Boolean = { _, enabled -> enabled },
        formal: suspend () -> FormalSettings? = { null },
        saveFormal: suspend (String, Boolean) -> FormalSettings = { _, _ -> error("saveFormal is not used") },
        installFormal: suspend (String) -> FormalSettings = { error("installFormal is not used") },
    ): AppModel = AppModel(app, AppModelTestHooks(
        initialState = UiState(serverUrl = a.baseUrl, activeGateway = a.gatewayId, gateways = listOf(a), screen = Screen.Chat,
            connection = GatewaySocket.State.OPEN, chat = ChatState()),
        decisions = { _, _ -> DecisionsPage() }, answerDecision = { _, _ -> null },
        settingEnabled = read, saveSettingEnabled = write, formalSettings = formal, saveFormal = saveFormal,
        installFormal = installFormal,
    ), store, http, Dispatchers.Unconfined).also { models.put("model", it) }

    @After fun close() { models.clear(); http.dispatcher.executorService.shutdownNow(); http.connectionPool.evictAll() }

    @Test fun theSocketOpenReadsEverySwitchAndAnEventDuringTheReadWins() {
        val reads = mutableMapOf<String, CompletableDeferred<Boolean?>>()
        val model = model(
            read = { path -> CompletableDeferred<Boolean?>().also { reads[path] = it }.await() },
            formal = { FormalSettings(false, false, null, listOf(tool)) },
        )
        model.onSocketState(GatewaySocket.State.OPEN); drain()
        assertEquals(setOf(ENGINE_CHECK_PATH, OUTPUT_CHECK_PATH), reads.keys)
        model.handleEnvelope(event("security-check.updated", """{"enabled":false}"""))
        reads.getValue(ENGINE_CHECK_PATH).complete(true)
        reads.getValue(OUTPUT_CHECK_PATH).complete(true); drain()
        val read = model.ui.value.securitySettings
        assertEquals(false, read.engineCheck)
        assertEquals(true, read.outputCheck)
        assertEquals(listOf(tool), read.formal?.tools)
        model.handleEnvelope(event("repo-security-check.updated", """{"enabled":false}"""))
        model.handleEnvelope(event("formal-verification.updated", """{"enabled":true,"busy":true,"error":null,"tools":[]}"""))
        assertEquals(false, model.ui.value.securitySettings.outputCheck)
        assertEquals(FormalSettings(true, true, null, emptyList()), model.ui.value.securitySettings.formal)
    }

    @Test fun aRefusedChangeKeepsTheValueAndSaysOnlyTheComputerCanChangeIt() {
        val model = model(read = { true }, write = { _, _ -> throw GatewayException(403, "forbidden") })
        model.onSocketState(GatewaySocket.State.OPEN); drain()
        model.setSecuritySetting(SettingId.ENGINE, false); drain()
        val settings = model.ui.value.securitySettings
        assertEquals(true, settings.engineCheck)
        assertTrue(settings.saving.isEmpty())
        assertEquals(I18n.t(SettingsStrings, "settings.error.forbidden", UiLanguage.EN), settings.error)
    }

    @Test fun changesGoToTheirPathAndAToolChangeNamesItsTool() {
        val writes = mutableListOf<Pair<String, Boolean>>()
        val formalWrites = mutableListOf<Pair<String, Boolean>>()
        val model = model(
            read = { true },
            write = { path, enabled -> writes += path to enabled; enabled },
            formal = { FormalSettings(true, false, null, listOf(tool)) },
            saveFormal = { id, enabled -> formalWrites += id to enabled; FormalSettings(true, false, null, listOf(tool.copy(enabled = enabled))) },
        )
        model.onSocketState(GatewaySocket.State.OPEN); drain()
        model.setSecuritySetting(SettingId.OUTPUT, false); drain()
        model.setFormal("tla-tlc", false); drain()
        assertEquals(listOf(OUTPUT_CHECK_PATH to false), writes)
        assertEquals(listOf("tla-tlc" to false), formalWrites)
        val settings = model.ui.value.securitySettings
        assertEquals(false, settings.outputCheck)
        assertEquals(false, settings.formal?.tools?.single()?.enabled)
        assertTrue(settings.saving.isEmpty())
    }

    @Test fun theInstallButtonInstallsOnlyItsToolAndShowsTheGatewayState() {
        val installs = mutableListOf<String>()
        val answer = CompletableDeferred<FormalSettings>()
        val model = model(
            formal = { FormalSettings(false, false, null, listOf(tool.copy(status = "not_installed"))) },
            saveFormal = { _, _ -> error("the Install button must not save a switch") },
            installFormal = { id -> installs += id; answer.await() },
        )
        model.onSocketState(GatewaySocket.State.OPEN); drain()
        model.installFormal("tla-tlc"); drain()
        assertEquals(setOf(SettingId.install("tla-tlc")), model.ui.value.securitySettings.saving)
        model.installFormal("tla-tlc"); drain()
        assertEquals(listOf("tla-tlc"), installs)
        answer.complete(FormalSettings(false, true, null, listOf(tool.copy(status = "installing")))); drain()
        val settings = model.ui.value.securitySettings
        assertEquals("installing", settings.formal?.tools?.single()?.status)
        assertTrue(settings.saving.isEmpty())
        model.handleEnvelope(event("formal-verification.updated", """{"enabled":false,"busy":false,"error":null,"tools":[{"id":"tla-tlc","enabled":true,"status":"failed","error":"brew missing"}]}"""))
        assertEquals("brew missing", model.ui.value.securitySettings.formal?.tools?.single()?.error)
    }

    /** Bug 259: a fast failure publishes its events before the Install answer arrives; the older answer must not hide them. */
    @Test fun anInstallAnswerOlderThanTheFailureEventKeepsTheFailure() {
        val answer = CompletableDeferred<FormalSettings>()
        val model = model(
            formal = { FormalSettings(true, false, null, listOf(tool.copy(status = "not_installed")), revision = 10) },
            installFormal = { answer.await() },
        )
        model.onSocketState(GatewaySocket.State.OPEN); drain()
        model.installFormal("tla-tlc"); drain()
        model.handleEnvelope(event("formal-verification.updated", """{"enabled":true,"busy":false,"error":null,"revision":13,"tools":[{"id":"tla-tlc","enabled":true,"status":"failed","error":"brew missing"}]}"""))
        answer.complete(FormalSettings(true, true, null, listOf(tool.copy(status = "installing")), revision = 11)); drain()
        val formal = model.ui.value.securitySettings.formal
        assertEquals("failed", formal?.tools?.single()?.status)
        assertEquals(13L, formal?.revision)
        assertTrue(model.ui.value.securitySettings.saving.isEmpty())
    }

    @Test fun aRefusedOrFailedInstallSaysWhyAndReadsTheStateAgain() {
        var reads = 0
        var failure: Exception = GatewayException(409, "busy")
        val model = model(
            formal = { reads++; FormalSettings(false, false, null, listOf(tool.copy(status = "failed"))) },
            installFormal = { throw failure },
        )
        model.onSocketState(GatewaySocket.State.OPEN); drain()
        val before = reads
        model.installFormal("tla-tlc"); drain()
        assertEquals("A tool is still installing. Try again when the install ends.", model.ui.value.securitySettings.error)
        assertEquals(before + 1, reads)
        failure = GatewayException(500, "http_500")
        model.installFormal("tla-tlc"); drain()
        assertTrue(model.ui.value.securitySettings.error!!.startsWith("Could not start installing TLA+ (TLC 1.7.4)."))
        assertTrue(model.ui.value.securitySettings.saving.isEmpty())
    }

    @Test fun installFormalPostsAnEmptyBodyToTheToolInstallPathAndParsesTheState() {
        val seen = mutableListOf<Request>()
        var code = 200
        val client = OkHttpClient.Builder().addInterceptor { chain ->
            seen += chain.request()
            val body = if (code == 200) """{"enabled":false,"busy":true,"error":null,"tools":[{"id":"tla-tlc","enabled":false,"status":"installing"}]}"""
            else """{"error":"busy","state":{}}"""
            Response.Builder().request(chain.request()).protocol(Protocol.HTTP_1_1).code(code).message("fixture")
                .body(body.toResponseBody("application/json".toMediaType())).build()
        }.build()
        val api = GatewayApi("http://192.168.0.7:8700", { null }, "zigmini-test", client)
        val state = api.installFormal("tla-tlc", mapOf("X-Test" to "1"))
        assertEquals("installing", state.tools.single().status)
        assertTrue(state.busy)
        val sent = seen.single()
        assertEquals("POST", sent.method)
        assertEquals("http://192.168.0.7:8700/api/settings/formal-verification/tools/tla-tlc/install", sent.url.toString())
        assertEquals(0L, sent.body?.contentLength())
        assertEquals("1", sent.header("X-Test"))
        code = 409
        val refused = try { api.installFormal("tla-tlc", emptyMap()); null } catch (e: GatewayException) { e }
        assertEquals(409, refused?.status)
        assertEquals("busy", refused?.error)
        client.dispatcher.executorService.shutdownNow()
    }

    @Test fun installFormalEncodesTheToolIdAsOnePathSegment() {
        val seen = mutableListOf<Request>()
        val client = OkHttpClient.Builder().addInterceptor { chain ->
            seen += chain.request()
            Response.Builder().request(chain.request()).protocol(Protocol.HTTP_1_1).code(200).message("fixture")
                .body("""{"enabled":false,"tools":[]}""".toResponseBody("application/json".toMediaType())).build()
        }.build()
        GatewayApi("http://192.168.0.7:8700", { null }, "zigmini-test", client).installFormal("a b/c", emptyMap())
        assertEquals("/api/settings/formal-verification/tools/a%20b%2Fc/install", seen.single().url.encodedPath)
        client.dispatcher.executorService.shutdownNow()
    }
}
