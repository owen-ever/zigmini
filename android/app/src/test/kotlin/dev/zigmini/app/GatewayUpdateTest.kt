package dev.zigmini.app

import android.app.Application
import androidx.activity.ComponentActivity
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertIsEnabled
import androidx.compose.ui.test.assertIsNotEnabled
import androidx.compose.ui.test.assertTextEquals
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performClick
import dev.zigmini.app.ui.AppActions
import dev.zigmini.app.ui.ZigApp
import dev.zigmini.app.ui.ZigTheme
import dev.zigmini.core.CONSENT_ON_MAC_TEXT
import dev.zigmini.core.ChatState
import dev.zigmini.core.DecisionCounters
import dev.zigmini.core.DecisionsPage
import dev.zigmini.core.InboxState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import dev.zigmini.core.Envelope
import dev.zigmini.core.GatewayApi
import dev.zigmini.core.GatewaySocket
import dev.zigmini.core.UpdateAnswer
import kotlinx.coroutines.CompletableDeferred
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Protocol
import okhttp3.Request
import okhttp3.Response
import okhttp3.ResponseBody.Companion.toResponseBody
import okio.Buffer
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config

private val NPM = VersionNotice("0.7.0-beta.14", "0.7.0-beta.15", true)
private val CHECKOUT = NPM.copy(updatable = false)

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class GatewayUpdateTest {
    @get:Rule val rule = createAndroidComposeRule<ComponentActivity>()
    private val app: Application get() = RuntimeEnvironment.getApplication()

    private fun drainMain() = org.robolectric.Shadows.shadowOf(android.os.Looper.getMainLooper()).idle()

    private fun model(
        notice: VersionNotice?,
        state: suspend () -> kotlinx.serialization.json.JsonElement = { error("updateState is not configured") },
        request: suspend (String) -> UpdateAnswer,
    ) = AppModel(app, AppModelTestHooks(
        initialState = UiState(screen = Screen.Chat, chat = ChatState(omo = "ready"), versionNotice = notice),
        decisions = { _, _ -> DecisionsPage() },
        answerDecision = { _, _ -> null },
        requestUpdate = request,
        updateState = state,
    ))

    private fun reconnect(model: AppModel) {
        model.onSocketState(GatewaySocket.State.CLOSED)
        model.onSocketState(GatewaySocket.State.OPEN)
        drainMain()
    }

    private fun screen(state: UiState, actions: AppActions = AppActions()) =
        rule.setContent { ZigTheme { ZigApp(state, actions) } }

    private fun chat(notice: VersionNotice, busy: Boolean = false) =
        UiState(screen = Screen.Chat, connection = GatewaySocket.State.OPEN, chat = ChatState(omo = "ready"), versionNotice = notice, updateBusy = busy)

    private fun result(ok: Boolean) = Envelope("update.result", "*", "2026-10-15T00:00:00.000Z", buildJsonObject {
        put("from", "0.7.0-beta.14"); put("to", "0.7.0-beta.15"); put("ok", ok)
    })

    @Test
    fun anNpmGatewayNoticeHasTheUpdateButton() {
        screen(chat(NPM))
        rule.onNodeWithTag("version-notice").assertIsDisplayed()
        rule.onNodeWithTag("version-update").assertIsDisplayed().assertIsEnabled()
    }

    @Test
    fun aCheckoutOrDockerGatewayNoticeHasNoUpdateButton() {
        screen(chat(CHECKOUT))
        rule.onNodeWithTag("version-notice").assertIsDisplayed()
        rule.onNodeWithTag("version-update").assertDoesNotExist()
    }

    @Test
    fun theButtonAsksForAConfirmationAndOnlyItsConfirmSendsTheUpdate() {
        var pressed = 0
        screen(chat(NPM), AppActions(updateGateway = { pressed++ }))
        rule.onNodeWithTag("version-update").performClick()
        rule.onNodeWithTag("version-update-confirm-text").assertTextEquals(
            "Update the gateway from 0.7.0-beta.14 to 0.7.0-beta.15. The gateway restarts briefly during the update.",
        )
        rule.onNodeWithTag("version-update-cancel").performClick()
        rule.onNodeWithTag("version-update-confirm").assertDoesNotExist()
        assertEquals("cancel sends nothing", 0, pressed)
        rule.onNodeWithTag("version-update").performClick()
        rule.onNodeWithTag("version-update-confirm").performClick()
        assertEquals(1, pressed)
        rule.onNodeWithTag("version-update-confirm").assertDoesNotExist()
    }

    @Test
    fun waitingQuestionsHoldTheButtonPointToTheInboxAndAnsweringThemFreesItOnTheOpenScreen() {
        var opened = 0
        var state by androidx.compose.runtime.mutableStateOf(chat(NPM).copy(inbox = InboxState(counters = DecisionCounters(pending = 1, needsReview = 1, submitted = 3))))
        rule.setContent { ZigTheme { ZigApp(state, AppActions(openPage = { if (it == AppPage.Inbox) opened++ })) } }
        rule.onNodeWithTag("version-update").assertIsNotEnabled()
        rule.onNodeWithTag("version-update-questions")
            .assertTextEquals("2 question(s) are waiting for your answer. Answer them in the inbox first, then update.")
        rule.onNodeWithTag("version-update-open-inbox").performClick()
        assertEquals(1, opened)
        state = state.copy(inbox = InboxState(counters = DecisionCounters(submitted = 3)))
        rule.onNodeWithTag("version-update").assertIsEnabled()
        rule.onNodeWithTag("version-update-questions").assertDoesNotExist()
        rule.onNodeWithTag("version-update-open-inbox").assertDoesNotExist()
    }

    @Test
    fun aCheckoutNoticeShowsNoQuestionLine() {
        screen(chat(CHECKOUT).copy(inbox = InboxState(counters = DecisionCounters(pending = 1))))
        rule.onNodeWithTag("version-update-questions").assertDoesNotExist()
    }

    @Test
    fun theModelSendsNoUpdateWhileQuestionsWait() {
        var asked = 0
        val model = AppModel(app, AppModelTestHooks(
            initialState = UiState(screen = Screen.Chat, chat = ChatState(omo = "ready"), versionNotice = NPM,
                inbox = InboxState(counters = DecisionCounters(needsReview = 1))),
            decisions = { _, _ -> DecisionsPage() },
            answerDecision = { _, _ -> null },
            requestUpdate = { asked++; UpdateAnswer(202, true, null, null) },
            updateState = { error("updateState is not configured") },
        ))
        model.updateGateway()
        drainMain()
        assertEquals(0, asked)
        assertFalse(model.ui.value.updateBusy)
    }

    @Test
    fun aBusyUpdateDisablesTheButton() {
        screen(chat(NPM, busy = true))
        rule.onNodeWithTag("version-update").assertIsNotEnabled().assertTextEquals("Updating")
    }

    @Test
    fun theRequestAsksForTheNoticeVersionStaysBusyUntilTheResultAndIgnoresASecondPress() {
        val gate = CompletableDeferred<UpdateAnswer>()
        val asked = mutableListOf<String>()
        val model = model(NPM) { asked += it; gate.await() }
        model.updateGateway()
        drainMain()
        assertTrue(model.ui.value.updateBusy)
        assertEquals("Asking for the update (0.7.0-beta.14 → 0.7.0-beta.15)", model.ui.value.updateLine)
        model.updateGateway()
        drainMain()
        assertEquals(listOf("0.7.0-beta.15"), asked)
        gate.complete(UpdateAnswer(202, true, null, null))
        drainMain()
        assertTrue("a started update waits for its result", model.ui.value.updateBusy)
        model.handleEnvelope(Envelope("update.progress", "*", "2026-10-15T00:00:00.000Z", buildJsonObject {
            put("from", "0.7.0-beta.14"); put("to", "0.7.0-beta.15"); put("label", "새 버전을 설치하는 중")
        }))
        assertTrue("progress keeps it busy", model.ui.value.updateBusy)
        model.handleEnvelope(result(true))
        assertFalse(model.ui.value.updateBusy)
        assertNull("a finished update leaves no row", model.ui.value.updateLine)
    }

    @Test
    fun consentOnMacShowsTheMacHintAndIsNotRetried() {
        var asked = 0
        val model = model(NPM) { asked++; UpdateAnswer(409, false, "consent_on_mac", "맥에서 새 권한 안내에 동의해야 합니다") }
        model.updateGateway()
        drainMain()
        drainMain()
        assertEquals(1, asked)
        assertFalse(model.ui.value.updateBusy)
        assertEquals(CONSENT_ON_MAC_TEXT, model.ui.value.updateLine)
    }

    @Test
    fun anotherRefusalShowsTheServerMessageAndAFailedCallShowsTheError() {
        val busy = model(NPM) { UpdateAnswer(409, false, "busy", "진행 중인 턴이 끊깁니다") }
        busy.updateGateway()
        drainMain()
        assertFalse(busy.ui.value.updateBusy)
        assertEquals("진행 중인 턴이 끊깁니다", busy.ui.value.updateLine)

        val down = model(NPM) { throw java.io.IOException("connection refused") }
        down.updateGateway()
        drainMain()
        assertFalse(down.ui.value.updateBusy)
        assertTrue(down.ui.value.updateLine.orEmpty(), down.ui.value.updateLine.orEmpty().startsWith("Update request failed"))
    }

    @Test
    fun aReconnectReadsTheUpdateStateAndARecordedResultEndsTheWait() {
        var reads = 0
        var state = kotlinx.serialization.json.Json.parseToJsonElement(
            """{"id":"u1","from":"0.7.0-beta.14","to":"0.7.0-beta.15","phase":"restart","at":"${java.time.Instant.now()}","result":null}""",
        )
        val model = model(NPM, { reads++; state }) { UpdateAnswer(202, true, null, null) }
        model.updateGateway()
        drainMain()
        assertTrue(model.ui.value.updateBusy)
        reconnect(model)
        assertEquals(1, reads)
        assertTrue("a running update keeps the wait", model.ui.value.updateBusy)

        state = kotlinx.serialization.json.Json.parseToJsonElement(
            """{"id":"u1","from":"0.7.0-beta.14","to":"0.7.0-beta.15","phase":"done","at":"${java.time.Instant.now()}",
               "result":{"ok":true,"from":"0.7.0-beta.14","to":"0.7.0-beta.15","rolledBack":false}}""",
        )
        reconnect(model)
        assertEquals(2, reads)
        assertFalse(model.ui.value.updateBusy)
        assertNull(model.ui.value.updateLine)
    }

    @Test
    fun aReconnectWhileBusyWithNoRecordedUpdateEndsTheWaitAndAFailedReadKeepsIt() {
        var answer: suspend () -> kotlinx.serialization.json.JsonElement = { throw java.io.IOException("connection refused") }
        val model = model(NPM, { answer() }) { UpdateAnswer(202, true, null, null) }
        model.updateGateway()
        drainMain()
        reconnect(model)
        assertTrue("an unanswered read keeps the wait", model.ui.value.updateBusy)
        answer = { kotlinx.serialization.json.JsonNull }
        reconnect(model)
        assertFalse(model.ui.value.updateBusy)
        assertNull(model.ui.value.updateLine)
    }

    /** The gateway backs its data up before it writes the update's state, so a phone that connects meanwhile reads the state of the last update. */
    @Test
    fun theAnswerOfARequestOnItsWayDecidesNotAStateFromBeforeIt() {
        val gate = CompletableDeferred<UpdateAnswer>()
        val model = model(NPM, { stateOf("done", "끝남", """{"ok":true,"from":"1","to":"2","rolledBack":false}""", id = "u0") }) { gate.await() }
        model.updateGateway()
        drainMain()
        reconnect(model)
        assertTrue(model.ui.value.updateBusy)
        assertEquals("Asking for the update (0.7.0-beta.14 → 0.7.0-beta.15)", model.ui.value.updateLine)
        gate.complete(UpdateAnswer(202, true, null, null))
        drainMain()
        assertTrue(model.ui.value.updateBusy)
    }

    @Test
    fun onlyTheRowOfAnUpdateThatEndedHasACloseButton() {
        var state by mutableStateOf(chat(NPM).copy(updateLine = "Updating", updateEnded = false))
        var closed = 0
        rule.setContent { ZigTheme { ZigApp(state, AppActions(closeUpdateLine = { closed++ })) } }
        rule.onNodeWithTag("update-line").assertIsDisplayed()
        rule.onNodeWithTag("update-line-close").assertDoesNotExist()
        state = state.copy(updateLine = "Rolled back", updateEnded = true)
        rule.onNodeWithTag("update-line-close").assertIsDisplayed().performClick()
        assertEquals(1, closed)
    }

    private fun progress(phase: String, label: String) = Envelope("update.progress", "*", "2026-12-30T22:15:09.991Z", buildJsonObject {
        put("id", "u1"); put("from", "3.3.2-beta"); put("to", "4.0.0-beta"); put("phase", phase); put("label", label)
    })

    /** A `GET /api/update/state` body: an update that runs, or with [result] one that ended. */
    private fun stateOf(phase: String, label: String, result: String? = null, id: String = "u1", at: java.time.Instant = java.time.Instant.now()) =
        kotlinx.serialization.json.Json.parseToJsonElement(
            """{"id":"$id","from":"3.3.2-beta","to":"4.0.0-beta","phase":"$phase","at":"$at","label":"$label","result":$result}""",
        )

    /**
     * Bug 961, the operator's update of 2026-12-31: the web page asked for it, and this phone was between two connections when
     * the gateway sent `update.result`. It is sent once, so only the state the next connection reads tells the phone that it ended.
     */
    @Test
    fun anUpdateAskedForElsewhereThatEndedBetweenTwoConnectionsLeavesNoRow() {
        var state = stateOf("restart", "게이트웨이와 브리지를 다시 시작하는 중")
        val model = model(null, { state }) { error("this phone asks for no update") }
        reconnect(model)
        model.handleEnvelope(progress("restart", "게이트웨이와 브리지를 다시 시작하는 중"))
        assertTrue(model.ui.value.updateLine.orEmpty(), model.ui.value.updateLine.orEmpty().endsWith("게이트웨이와 브리지를 다시 시작하는 중"))
        state = stateOf("done", "끝남", """{"ok":true,"from":"3.3.2-beta","to":"4.0.0-beta","rolledBack":false,"message":"m"}""")
        reconnect(model)
        assertNull(model.ui.value.updateLine)
    }

    /** Bug 961: the gateway words the step in the saved language, so the app's own part of the row has to be in it too. */
    @Test
    fun theRowIsInOneLanguage() {
        val model = model(null) { error("this phone asks for no update") }
        model.handleEnvelope(Envelope("ui-language.updated", "*", "2026-12-30T22:15:00.000Z", buildJsonObject { put("language", "ko") }))
        model.handleEnvelope(progress("restart", "게이트웨이와 브리지를 다시 시작하는 중"))
        assertEquals("업데이트 중 (3.3.2-beta → 4.0.0-beta): 게이트웨이와 브리지를 다시 시작하는 중", model.ui.value.updateLine)
    }

    @Test
    fun aCheckoutNoticeOrNoNoticeSendsNothing() {
        for (notice in listOf(CHECKOUT, null)) {
            var asked = 0
            val model = model(notice) { asked++; UpdateAnswer(202, true, null, null) }
            model.updateGateway()
            drainMain()
            assertEquals(0, asked)
            assertFalse(model.ui.value.updateBusy)
            assertNull(model.ui.value.updateLine)
        }
    }

    @Test
    fun theApiPostsTheVersionWithTheDeviceCredentialAndReadsARefusal() {
        val seen = mutableListOf<Request>()
        val http = OkHttpClient.Builder().addInterceptor { chain ->
            seen += chain.request()
            Response.Builder().request(chain.request()).protocol(Protocol.HTTP_1_1).code(409).message("Conflict")
                .body("""{"ok":false,"code":"consent_on_mac","message":"맥에서 새 권한 안내에 동의해야 합니다"}""".toResponseBody("application/json".toMediaType()))
                .build()
        }.build()
        val api = GatewayApi("http://192.168.0.7:8701", { "device-credential" }, "zigmini-test", http)
        val answer = api.requestUpdate("0.7.0-beta.15")
        assertEquals(UpdateAnswer(409, false, "consent_on_mac", "맥에서 새 권한 안내에 동의해야 합니다"), answer)
        val sent = seen.single()
        assertEquals("POST", sent.method)
        assertEquals("http://192.168.0.7:8701/api/update", sent.url.toString())
        assertEquals("Bearer device-credential", sent.header("Authorization"))
        assertEquals("""{"version":"0.7.0-beta.15"}""", Buffer().also { sent.body!!.writeTo(it) }.readUtf8())
    }
}
