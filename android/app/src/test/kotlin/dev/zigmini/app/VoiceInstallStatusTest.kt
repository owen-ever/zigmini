package dev.zigmini.app

import android.app.Application
import androidx.activity.ComponentActivity
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.semantics.ProgressBarRangeInfo
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertRangeInfoEquals
import androidx.compose.ui.test.assertTextEquals
import androidx.compose.ui.test.hasAnyAncestor
import androidx.compose.ui.test.hasClickAction
import androidx.compose.ui.test.hasTestTag
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performScrollTo
import dev.zigmini.app.ui.AppActions
import dev.zigmini.app.ui.VOICE_STATUS_HINT
import dev.zigmini.app.ui.ZigApp
import dev.zigmini.app.ui.ZigTheme
import dev.zigmini.core.ChatState
import dev.zigmini.core.DecisionsPage
import dev.zigmini.core.Envelope
import dev.zigmini.core.GatewayException
import dev.zigmini.core.GatewayLanguage
import dev.zigmini.core.GatewaySocket
import dev.zigmini.core.UiLanguage
import dev.zigmini.core.VoiceInstallProgress
import dev.zigmini.core.VoiceInstallStatus
import kotlinx.coroutines.CompletableDeferred
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config

private const val GIB = 1024L * 1024 * 1024
private val NOT_INSTALLED = VoiceInstallStatus(true, false, 8 * GIB, null)
private val NOT_INSTALLABLE = VoiceInstallStatus(false, false, 0, null)

private fun progressFrame(state: String, index: Int, message: String, error: String? = null): Envelope =
    Envelope("voice.install.progress", "*", "2026-10-15T00:00:00.000Z", buildJsonObject {
        put("state", state)
        put("step", "deps")
        put("index", index)
        put("total", 5)
        put("message", message)
        error?.let { put("error", it) }
    })

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class VoiceInstallStatusTest {
    @get:Rule val rule = createAndroidComposeRule<ComponentActivity>()
    private val app: Application get() = RuntimeEnvironment.getApplication()

    private fun drainMain() = org.robolectric.Shadows.shadowOf(android.os.Looper.getMainLooper()).idle()

    private fun model(install: suspend () -> VoiceInstallStatus?, voice: suspend () -> Boolean? = { true }, language: suspend () -> GatewayLanguage? = { null }) =
        AppModel(app, AppModelTestHooks(
            initialState = UiState(screen = Screen.Chat, chat = ChatState(omo = "ready")),
            decisions = { _, _ -> DecisionsPage() },
            answerDecision = { _, _ -> null },
            voiceInstall = install,
            voiceSetting = voice,
            uiLanguage = language,
        ))

    @Test
    fun theStatusIsReadOnConnectAndProgressFramesCarryItToInstalledAndVoiceOn() {
        var voiceReads = 0
        var voiceOn = false
        val model = model({ NOT_INSTALLED }, { voiceReads++; voiceOn })
        model.onSocketState(GatewaySocket.State.OPEN)
        drainMain()
        assertEquals(NOT_INSTALLED, model.ui.value.voiceInstall)
        assertEquals(1, voiceReads)
        model.handleEnvelope(progressFrame("running", 3, "Python 의존성 설치"))
        assertEquals(VoiceInstallProgress("running", 3, 5, "Python 의존성 설치", null), model.ui.value.voiceInstall?.progress)
        assertEquals(false, model.ui.value.voiceInstall?.installed)
        voiceOn = true
        model.handleEnvelope(progressFrame("done", 5, "음성 설치 완료"))
        drainMain()
        assertEquals(true, model.ui.value.voiceInstall?.installed)
        assertEquals("a finished install reads the voice setting again", 2, voiceReads)
        assertEquals(true, model.ui.value.voiceAvailable)
        model.onSocketState(GatewaySocket.State.UNAUTHORIZED)
        assertNull("a dropped gateway takes its voice status with it", model.ui.value.voiceInstall)
    }

    @Test
    fun anOlderGatewayOrAFailedReadShowsNoStatusAndAFrameAloneShowsNothing() {
        for (answer in listOf<suspend () -> VoiceInstallStatus?>({ null }, { throw GatewayException(500, "boom") })) {
            val model = model(answer)
            model.onSocketState(GatewaySocket.State.OPEN)
            drainMain()
            assertNull(model.ui.value.voiceInstall)
            model.handleEnvelope(progressFrame("running", 2, "음성 서버 파일 복사"))
            assertNull(model.ui.value.voiceInstall)
        }
        val model = model({ NOT_INSTALLED })
        model.onSocketState(GatewaySocket.State.OPEN)
        drainMain()
        model.handleEnvelope(Envelope("voice.install.progress", "*", "2026-10-15T00:00:00.000Z", JsonObject(emptyMap())))
        assertEquals("a malformed frame changes nothing", NOT_INSTALLED, model.ui.value.voiceInstall)
    }

    @Test
    fun aFrameThatArrivesDuringTheReadIsKeptOverTheOlderAnswer() {
        val gate = CompletableDeferred<VoiceInstallStatus?>()
        val model = model({ gate.await() })
        model.onSocketState(GatewaySocket.State.OPEN)
        drainMain()
        model.handleEnvelope(progressFrame("running", 4, "음성 모델 내려받기"))
        gate.complete(NOT_INSTALLED)
        drainMain()
        assertEquals(VoiceInstallProgress("running", 4, 5, "음성 모델 내려받기", null), model.ui.value.voiceInstall?.progress)
    }

    /** Bug 1072: installable false is a Mac's own voice or a Windows PC without one, so the answer that tells the computer comes first. */
    @Test
    fun theStatusWaitsForTheAnswerThatTellsTheComputer() {
        val language = CompletableDeferred<GatewayLanguage?>()
        val model = model({ NOT_INSTALLABLE }, language = { language.await() })
        model.onSocketState(GatewaySocket.State.OPEN)
        drainMain()
        assertNull(model.ui.value.voiceInstall)
        language.complete(GatewayLanguage(UiLanguage.EN, windows = true))
        drainMain()
        assertEquals(NOT_INSTALLABLE to true, model.ui.value.run { voiceInstall to onWindows })

        val failed = CompletableDeferred<GatewayLanguage?>()
        val mac = model({ NOT_INSTALLED }, language = { failed.await() })
        mac.onSocketState(GatewaySocket.State.OPEN)
        drainMain()
        mac.handleEnvelope(progressFrame("running", 2, "음성 서버 파일 복사"))
        failed.completeExceptionally(GatewayException(500, "boom"))
        drainMain()
        assertEquals("a failed answer holds nothing back, and a frame of the wait is kept", 2, mac.ui.value.voiceInstall?.progress?.index)
    }

    /** The voice status is on the gateway screen of the More page (work 52664c6d). */
    private fun show(install: VoiceInstallStatus?, voiceOn: Boolean = true) {
        val state = UiState(
            screen = Screen.Chat, connection = GatewaySocket.State.OPEN, chat = ChatState(omo = "ready"),
            page = AppPage.More, morePage = MorePage.Gateway, voiceInstall = install, voiceAvailable = voiceOn,
        )
        rule.setContent { ZigTheme { ZigApp(state, AppActions()) } }
    }

    private fun assertReadOnly() {
        rule.onNodeWithTag("voice-status").performScrollTo().assertIsDisplayed()
        rule.onNodeWithTag("voice-status-hint").assertTextEquals(VOICE_STATUS_HINT)
        assertEquals("Install voice and turn it on or off in the web settings on the Mac.", VOICE_STATUS_HINT)
        val controls = rule.onAllNodes(hasClickAction() and hasAnyAncestor(hasTestTag("voice-status"))).fetchSemanticsNodes()
        assertEquals("the voice status has no control", 0, controls.size)
    }

    @Test
    fun notInstalledShowsTheEstimatedSizeAndTheLastFailure() {
        show(NOT_INSTALLED.copy(progress = VoiceInstallProgress("failed", 4, 5, "음성 모델 내려받기", "models_failed")))
        rule.onNodeWithTag("voice-status-state").assertTextEquals("Not installed · about 8 GB")
        rule.onNodeWithTag("voice-status-failure").assertTextEquals("Last install failed: models_failed")
        rule.onNodeWithTag("voice-install-progress").assertDoesNotExist()
        assertReadOnly()
    }

    @Test
    fun installingShowsTheProgressBarAndTheStage() {
        show(NOT_INSTALLED.copy(progress = VoiceInstallProgress("running", 3, 5, "Python 의존성 설치", null)))
        rule.onNodeWithTag("voice-status-state").assertTextEquals("Installing 40%")
        rule.onNodeWithTag("voice-install-progress").assertRangeInfoEquals(ProgressBarRangeInfo(0.4f, 0f..1f))
        rule.onNodeWithTag("voice-status-stage").assertTextEquals("Python 의존성 설치")
        rule.onNodeWithTag("voice-status-failure").assertDoesNotExist()
        assertReadOnly()
    }

    @Test
    fun installedShowsOn() {
        show(NOT_INSTALLED.copy(installed = true), voiceOn = true)
        rule.onNodeWithTag("voice-status-state").assertTextEquals("Installed · On")
        assertReadOnly()
    }

    @Test
    fun installedShowsOff() {
        show(NOT_INSTALLED.copy(installed = true), voiceOn = false)
        rule.onNodeWithTag("voice-status-state").assertTextEquals("Installed · Off")
        rule.onNodeWithTag("voice-install-progress").assertDoesNotExist()
        assertReadOnly()
    }

    @Test
    fun aHostManagedGatewayShowsOnlyOnOrOff() {
        show(NOT_INSTALLABLE, voiceOn = false)
        rule.onNodeWithTag("voice-status-state").assertTextEquals("Off · voice set up on the Mac")
        assertReadOnly()
    }

    @Test
    fun aWindowsGatewayShowsNoVoiceOnEitherScreenAndLeavesNoGap() {
        val mac = UiState(
            screen = Screen.Chat, connection = GatewaySocket.State.OPEN, chat = ChatState(omo = "ready"),
            page = AppPage.More, morePage = MorePage.Gateway, voiceInstall = NOT_INSTALLABLE, voiceAvailable = false,
        )
        var state by mutableStateOf(mac)
        rule.setContent { ZigTheme { ZigApp(state, AppActions()) } }
        for ((page, tags) in mapOf(MorePage.Gateway to ("gateway-page" to "voice-status"), MorePage.Language to ("language-page" to "language-voice"))) {
            val (column, voice) = tags
            fun length() = rule.onNodeWithTag(column).fetchSemanticsNode().config[SemanticsProperties.VerticalScrollAxisRange].maxValue()
            state = mac.copy(morePage = page)
            rule.onNodeWithTag(voice).assertExists()
            val withVoice = length()
            state = state.copy(onWindows = true)
            for (tag in listOf(voice, "$voice-state", "$voice-hint")) rule.onNodeWithTag(tag).assertDoesNotExist()
            val windows = length()
            state = state.copy(voiceInstall = null)
            assertEquals("$column without any voice", length(), windows)
            assertTrue("$column: $withVoice with the voice, $windows without", withVoice > windows)
        }
    }

    @Test
    fun theStatusIsAbsentWithoutAStatusAndOutsideTheConnectionScreen() {
        val state = androidx.compose.runtime.mutableStateOf(
            UiState(screen = Screen.Chat, connection = GatewaySocket.State.OPEN, chat = ChatState(omo = "ready"), page = AppPage.More, morePage = MorePage.Gateway),
        )
        rule.setContent { ZigTheme { ZigApp(state.value, AppActions()) } }
        rule.onNodeWithTag("close-gateways").assertExists()
        rule.onNodeWithTag("voice-status").assertDoesNotExist()
        state.value = state.value.copy(page = AppPage.Chat, morePage = null, voiceInstall = NOT_INSTALLED)
        rule.onNodeWithTag("voice-status").assertDoesNotExist()
    }
}
