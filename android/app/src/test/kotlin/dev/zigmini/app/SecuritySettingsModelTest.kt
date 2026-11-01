package dev.zigmini.app

import android.app.Application
import android.os.Looper
import androidx.lifecycle.ViewModelStore
import dev.zigmini.app.ui.ENGINE_CHECK_PATH
import dev.zigmini.app.ui.FormalSettings
import dev.zigmini.app.ui.FormalTool
import dev.zigmini.app.ui.OUTPUT_CHECK_PATH
import dev.zigmini.app.ui.SettingId
import dev.zigmini.core.ChatState
import dev.zigmini.core.DecisionsPage
import dev.zigmini.core.Envelope
import dev.zigmini.core.GatewayEntry
import dev.zigmini.core.GatewayException
import dev.zigmini.core.GatewayList
import dev.zigmini.core.GatewaySocket
import dev.zigmini.core.parseEnvelope
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.Dispatchers
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Protocol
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
        saveFormal: suspend (String?, Boolean) -> FormalSettings = { _, _ -> error("saveFormal is not used") },
    ): AppModel = AppModel(app, AppModelTestHooks(
        initialState = UiState(serverUrl = a.baseUrl, activeGateway = a.gatewayId, gateways = listOf(a), screen = Screen.Chat,
            connection = GatewaySocket.State.OPEN, chat = ChatState()),
        decisions = { _, _ -> DecisionsPage() }, answerDecision = { _, _ -> null },
        settingEnabled = read, saveSettingEnabled = write, formalSettings = formal, saveFormal = saveFormal,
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

    @Test fun aRefusedChangeKeepsTheValueAndSaysOnlyTheMacCanChangeIt() {
        val model = model(read = { true }, write = { _, _ -> throw GatewayException(403, "forbidden") })
        model.onSocketState(GatewaySocket.State.OPEN); drain()
        model.setSecuritySetting(SettingId.ENGINE, false); drain()
        val settings = model.ui.value.securitySettings
        assertEquals(true, settings.engineCheck)
        assertTrue(settings.saving.isEmpty())
        assertEquals("The gateway lets only the web settings on the Mac change this setting.", settings.error)
    }

    @Test fun changesGoToTheirPathAndAToolChangeNamesItsTool() {
        val writes = mutableListOf<Pair<String, Boolean>>()
        val formalWrites = mutableListOf<Pair<String?, Boolean>>()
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
        assertEquals(listOf<Pair<String?, Boolean>>("tla-tlc" to false), formalWrites)
        val settings = model.ui.value.securitySettings
        assertEquals(false, settings.outputCheck)
        assertEquals(false, settings.formal?.tools?.single()?.enabled)
        assertTrue(settings.saving.isEmpty())
    }
}
