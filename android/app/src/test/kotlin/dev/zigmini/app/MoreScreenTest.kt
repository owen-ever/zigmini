package dev.zigmini.app

import android.app.Application
import android.content.Context
import android.os.Looper
import androidx.activity.ComponentActivity
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.test.assert
import androidx.compose.ui.test.assertContentDescriptionEquals
import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertIsEnabled
import androidx.compose.ui.test.assertIsNotEnabled
import androidx.compose.ui.test.assertIsNotSelected
import androidx.compose.ui.test.assertIsOff
import androidx.compose.ui.test.assertIsOn
import androidx.compose.ui.test.assertIsSelected
import androidx.compose.ui.test.assertTextEquals
import androidx.compose.ui.test.getUnclippedBoundsInRoot
import androidx.compose.ui.test.hasAnyAncestor
import androidx.compose.ui.test.hasClickAction
import androidx.compose.ui.test.hasTestTag
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.lifecycle.ViewModelStore
import dev.zigmini.app.ui.AccountEntry
import dev.zigmini.app.ui.AccountProvider
import dev.zigmini.app.ui.AccountsListing
import dev.zigmini.app.ui.AccountsState
import dev.zigmini.app.ui.AppActions
import dev.zigmini.app.ui.SecuritySettingsState
import dev.zigmini.app.ui.ThemeChoice
import dev.zigmini.app.ui.Zig
import dev.zigmini.app.ui.ZigApp
import dev.zigmini.app.ui.ZigColors
import dev.zigmini.app.ui.ZigTheme
import dev.zigmini.core.ChatState
import dev.zigmini.core.DecisionCounters
import dev.zigmini.core.GatewayEntry
import dev.zigmini.core.GatewayList
import dev.zigmini.core.GatewaySocket
import dev.zigmini.core.InboxState
import dev.zigmini.core.ManualView
import dev.zigmini.core.NotificationMode
import dev.zigmini.core.UiLanguage
import dev.zigmini.core.VoiceInstallStatus
import dev.zigmini.core.pendingQuestionsText
import dev.zigmini.core.updateConfirmText
import kotlinx.coroutines.Dispatchers
import okhttp3.OkHttpClient
import okhttp3.Protocol
import okhttp3.Response
import okhttp3.ResponseBody.Companion.toResponseBody
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertSame
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/**
 * The More page and its screens in the look of the approved mockups (work 52664c6d): the list with the present state of
 * each row, where each row leads and how the way back leads to the list, the switches, the choices of the language screen,
 * and the gateway screen with its rows and its update. The other screens of More have their own tests.
 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], qualifiers = "w390dp-h844dp-xxhdpi")
class MoreScreenTest {
    @get:Rule val rule = createAndroidComposeRule<ComponentActivity>()

    private val home = GatewayEntry("a".repeat(32), "https://home.example", 1, name = "Home")
    private val office = GatewayEntry("b".repeat(32), "https://office.example", 2, name = "Office")
    private val calls = mutableListOf<String>()
    private val models = ViewModelStore()
    private var state by mutableStateOf(UiState())
    private var seen: ZigColors? = null

    /** The page actions as AppModel applies them, so a row leads where it leads in the app. */
    private val actions = AppActions(
        openPage = { state = pageShown(state, it) },
        openMore = { state = state.copy(page = AppPage.More, morePage = it) },
        openAccounts = { state = state.copy(morePage = MorePage.Accounts) },
        closeAccounts = { state = state.copy(morePage = null) },
        openAllowedValues = { state = state.copy(morePage = MorePage.Security) },
        closeAllowedValues = { state = state.copy(morePage = null) },
        openManual = { state = state.copy(morePage = MorePage.Manual, manual = ManualView(it)) },
        closeManual = { state = state.copy(morePage = null, manual = null) },
        setTts = { state = state.copy(ttsEnabled = it) },
        setLowSpec = { state = state.copy(lowSpec = it) },
        setHand = {
            calls += "hand:${it.wire}"
            state = state.copy(hand = it)
        },
        setThemeChoice = { state = state.copy(themeChoice = it) },
        selectGateway = { calls += "select:$it" },
        removeGateway = { calls += "remove:$it" },
        updateGateway = { calls += "update" },
    )

    @After fun close() = models.clear()

    private fun show(more: MorePage? = null, change: (UiState) -> UiState = { it }) {
        state = change(
            UiState(
                screen = Screen.Chat, page = AppPage.More, morePage = more, connection = GatewaySocket.State.OPEN, chat = ChatState(omo = "ready"),
                activeGateway = home.gatewayId, gateways = listOf(home, office), notificationMode = NotificationMode.INBOX_ONLY,
                securitySettings = SecuritySettingsState(engineCheck = true, outputCheck = false),
            ),
        )
        rule.setContent {
            ZigTheme(state.themeChoice, state.lowSpec) {
                seen = Zig
                ZigApp(state, actions)
            }
        }
    }

    @Test
    fun theListNamesEveryScreenWithItsPresentState() {
        show()
        rule.onNodeWithTag("more").assertIsDisplayed()
        rule.onNodeWithTag("more-gateway").assertTextEquals("Gateway", "Home · In use · connected")
        rule.onNodeWithTag("more-language").assertTextEquals("Language and notifications", "English · Inbox notifications only")
        rule.onNodeWithTag("gateways-security-allowed").assertTextEquals("Security and verification", "Message check on · Output check off")
        rule.onNodeWithTag("gateways-manual").performScrollTo().assertTextEquals("Manual", "한국어 · English")
        rule.onNodeWithTag("more-version").performScrollTo().assertTextEquals("App version", BuildConfig.VERSION_NAME)
        // An older gateway has no accounts routes: its row is left out.
        rule.onNodeWithTag("settings-accounts").assertDoesNotExist()
    }

    @Test
    fun theAccountsRowCountsTheAccountsOfEachProvider() {
        fun account(name: String) = AccountEntry(name, needsSignIn = false, serves = true, pinned = false, canPin = true)
        val claude = AccountProvider("anthropic-subscription", "Anthropic", "oauth", true, null, false, true, listOf(account("default"), account("work")))
        val gpt = AccountProvider("chatgpt-subscription", "ChatGPT", "oauth", true, null, false, true, listOf(account("default")))
        val key = AccountProvider("xai", "xAI", "api_key", true, "3a91", false, false, emptyList())
        show { it.copy(accounts = AccountsState(supported = true, ready = true)) }
        rule.onNodeWithTag("settings-accounts").assertTextEquals("Model accounts")
        state = state.copy(accounts = AccountsState(supported = true, ready = true, listing = AccountsListing(listOf(claude, gpt, key), true, null)))
        rule.onNodeWithTag("settings-accounts").assertTextEquals("Model accounts", "Claude 2 · GPT 1")
    }

    @Test
    fun everyRowLeadsToItsScreenAndTheArrowAndTheBackKeyLeadToTheList() {
        show { it.copy(accounts = AccountsState(supported = true, ready = true)) }
        val screens = listOf(
            Triple("more-gateway", "gateway-page", "close-gateways"), Triple("settings-accounts", "accounts-screen", "accounts-close"),
            Triple("more-language", "language-page", "language-close"), Triple("gateways-security-allowed", "security-page", "security-allowed-close"),
            Triple("gateways-manual", "manual", "manual-close"), Triple("more-version", "app-version", "app-version-close"),
        )
        for ((row, screen, arrow) in screens) {
            rule.onNodeWithTag(row).performScrollTo().performClick()
            rule.onNodeWithTag(screen).assertIsDisplayed()
            rule.onNodeWithTag("more").assertDoesNotExist()
            rule.onNodeWithTag(arrow).assertContentDescriptionEquals("Back").performClick()
            rule.onNodeWithTag("more").assertIsDisplayed()
            rule.onNodeWithTag(row).performScrollTo().performClick()
            rule.onNodeWithTag(screen).assertIsDisplayed()
            rule.runOnUiThread { rule.activity.onBackPressedDispatcher.onBackPressed() }
            rule.onNodeWithTag("more").assertIsDisplayed()
            rule.onNodeWithTag(screen).assertDoesNotExist()
        }
    }

    @Test
    fun theVoiceAndLowSpecSwitchesShowTheirStateAndAPressChangesIt() {
        show()
        rule.onNodeWithTag("tts").performScrollTo().assertIsOff().assertContentDescriptionEquals("Voice answers").performClick()
        rule.onNodeWithTag("tts").assertIsOn()
        rule.onNodeWithTag("more-low-spec").performScrollTo().assertIsOff().performClick()
        rule.onNodeWithTag("more-low-spec").assertIsOn()
        rule.runOnIdle { assertEquals(true to true, state.ttsEnabled to state.lowSpec) }
        // The voice row is left out while the gateway's voice setting is off; the low-spec switch belongs to the device and stays.
        state = state.copy(voiceAvailable = false)
        rule.onNodeWithTag("tts").assertDoesNotExist()
        rule.onNodeWithTag("more-low-spec").assertExists()
    }

    @Test
    fun theHandIsOneOfTwoAndAPressMovesTheButtonsOfTheChatAtOnce() {
        show { it.copy(uiLanguage = UiLanguage.KO) }
        val choice = rule.onNodeWithTag("more-hand").performScrollTo().assertContentDescriptionEquals("쓰는 손").getUnclippedBoundsInRoot()
        assertTrue("a finger has 44dp: $choice", (choice.bottom - choice.top).value >= 43.5f)
        rule.onNodeWithTag("hand-right").assertTextEquals("오른손").assertIsSelected()
        val left = rule.onNodeWithTag("hand-left").assertTextEquals("왼손").assertIsNotSelected()
        assertTrue("each hand stands on its own side", left.getUnclippedBoundsInRoot().right <= rule.onNodeWithTag("hand-right").getUnclippedBoundsInRoot().left)
        fun sendBeforeMemo(): Boolean {
            state = state.copy(page = AppPage.Chat)
            val before = rule.onNodeWithTag("send").getUnclippedBoundsInRoot().left < rule.onNodeWithTag("memo-open").getUnclippedBoundsInRoot().left
            state = state.copy(page = AppPage.More)
            return before
        }
        assertEquals(false, sendBeforeMemo())
        rule.onNodeWithTag("hand-left").performScrollTo().performClick()
        rule.onNodeWithTag("hand-left").assertIsSelected()
        rule.onNodeWithTag("hand-right").assertIsNotSelected()
        assertEquals(true, sendBeforeMemo())
        // A press on the chosen hand changes nothing, and the other one leads back.
        rule.onNodeWithTag("hand-left").performScrollTo().performClick()
        rule.onNodeWithTag("hand-right").performClick().assertIsSelected()
        assertEquals(false, sendBeforeMemo())
        assertEquals(listOf("hand:left", "hand:right"), calls)
    }

    /** The real model behind the same controls: voice answers are kept with the gateway, the theme and the low-spec switch with the device. */
    @Test
    fun theSwitchesAndTheThemeAreKeptAndAreThereAfterARestart() {
        val app: Application = RuntimeEnvironment.getApplication()
        val prefs = app.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        val store = GatewayStore(app, testKey)
        // The gateway has no credential, so the model asks it nothing; a request that is made anyway is answered here and never leaves the test.
        val http = OkHttpClient.Builder().addInterceptor { chain ->
            Response.Builder().request(chain.request()).protocol(Protocol.HTTP_1_1).code(404).message("fixture").body("".toResponseBody()).build()
        }.build()
        fun started() = AppModel(app, null, store, http, Dispatchers.Unconfined).also {
            models.put("model", it)
            shadowOf(Looper.getMainLooper()).idle()
        }
        store.save(GatewayList(listOf(home), home.gatewayId))
        val model = started()
        val open = mutableStateOf<MorePage?>(null)
        rule.setContent {
            val live by model.ui.collectAsState()
            ZigTheme(live.themeChoice, live.lowSpec) {
                // The gateway of the test is never reached: the page is shown whatever the model makes of that.
                ZigApp(
                    live.copy(screen = Screen.Chat, gatewayFailure = null, enrollWait = null, page = AppPage.More, morePage = open.value),
                    AppActions(setTts = model::setTts, setLowSpec = model::setLowSpec, setThemeChoice = model::setThemeChoice),
                )
            }
        }
        rule.onNodeWithTag("tts").performScrollTo().assertIsOff().performClick()
        rule.onNodeWithTag("tts").assertIsOn()
        rule.onNodeWithTag("more-low-spec").performScrollTo().assertIsOff().performClick()
        rule.onNodeWithTag("more-low-spec").assertIsOn()
        open.value = MorePage.Language
        rule.onNodeWithTag("theme-system").performScrollTo().assertIsSelected()
        rule.onNodeWithTag("theme-dark").performScrollTo().performClick()
        rule.onNodeWithTag("theme-dark").assertIsSelected()
        rule.runOnIdle {
            assertTrue("voice answers are kept with the gateway", store.settings(home.gatewayId).getBoolean(GatewayStore.KEY_TTS, false))
            assertEquals("dark", prefs.getString(GatewayStore.KEY_THEME, null))
            assertTrue(prefs.getBoolean(GatewayStore.KEY_LOW_SPEC, false))
        }
        val restarted = started().ui.value
        assertEquals(Triple(true, true, ThemeChoice.Dark), Triple(restarted.ttsEnabled, restarted.lowSpec, restarted.themeChoice))
        http.dispatcher.executorService.shutdownNow()
        http.connectionPool.evictAll()
    }

    @Test
    fun theThemeHasThreeRowsWithOneChosenAndAPressChangesTheColoursAtOnce() {
        show(MorePage.Language)
        val rows = listOf("theme-light" to "Light", "theme-dark" to "Dark", "theme-system" to "Follow the device")
        for ((tag, name) in rows) rule.onNodeWithTag(tag).performScrollTo().assertTextEquals(name)
        val tops = rows.map { rule.onNodeWithTag(it.first).getUnclippedBoundsInRoot().top }
        assertEquals("light, dark, then the device's own", tops.sorted(), tops)
        fun chosen() = rows.map { it.first }.filter { tag -> rule.onNodeWithTag(tag).fetchSemanticsNode().config[SemanticsProperties.Selected] }
        assertEquals(listOf("theme-system"), chosen())
        rule.runOnIdle { assertSame("the device of the test is light", ZigColors.Light, seen) }
        rule.onNodeWithTag("theme-dark").performClick()
        assertEquals(listOf("theme-dark"), chosen())
        rule.runOnIdle { assertSame(ZigColors.Dark, seen) }
        rule.onNodeWithTag("theme-light").performClick()
        assertEquals(listOf("theme-light"), chosen())
        rule.runOnIdle { assertSame(ZigColors.Light, seen) }
    }

    @Test
    fun theLanguageScreenHasTheLanguageTheNotificationsAndTheVoiceOfTheMacWhichItOnlyReads() {
        show(MorePage.Language) { it.copy(voiceInstall = VoiceInstallStatus(true, true, 0, null)) }
        rule.onNodeWithTag("language-en").assertIsSelected()
        rule.onNodeWithTag("language-ko").assertIsNotSelected()
        val korean = rule.onNodeWithTag("language-ko").getUnclippedBoundsInRoot().top
        val english = rule.onNodeWithTag("language-en").getUnclippedBoundsInRoot().top
        assertTrue("한국어 stands above English, as in the mockup", korean < english)
        rule.onNodeWithTag("notification-inbox-only").performScrollTo().assertIsSelected()
        rule.onNodeWithTag("notification-all-replies").assertIsNotSelected()
        rule.onNodeWithTag("language-voice-state").performScrollTo().assertTextEquals("Installed · On")
        rule.onAllNodes(hasClickAction() and hasAnyAncestor(hasTestTag("language-voice"))).assertCountEquals(0)
        // The switch of the voice answers is a row of the list, and stands there only.
        rule.onNodeWithTag("tts").assertDoesNotExist()
    }

    @Test
    fun onTheGatewayScreenAPressSwitchesAndDeleteAsksOnceMore() {
        show(MorePage.Gateway)
        rule.onNode(hasAnyAncestor(hasTestTag("gateway-${home.gatewayId}")) and hasText("In use")).assertExists()
        rule.onNodeWithTag("select-${home.gatewayId}").assertDoesNotExist()
        rule.onNodeWithTag("select-${office.gatewayId}").assert(hasText("Tap to switch")).assert(hasText("https://office.example")).performClick()
        rule.runOnIdle { assertEquals(listOf("select:${office.gatewayId}"), calls) }
        rule.onNodeWithTag("remove-${office.gatewayId}").performClick()
        rule.onNodeWithTag("remove-${office.gatewayId}").assertDoesNotExist()
        rule.runOnIdle { assertEquals("the first press only asks", listOf("select:${office.gatewayId}"), calls) }
        rule.onNodeWithTag("confirm-remove-${office.gatewayId}").performClick()
        rule.runOnIdle { assertEquals(listOf("select:${office.gatewayId}", "remove:${office.gatewayId}"), calls) }
    }

    @Test
    fun theVersionRowOffersTheUpdateAfterItsConfirmationAndSaysHowItGoes() {
        val notice = VersionNotice("3.0.0-beta", "3.1.0-beta", true)
        show(MorePage.Gateway) { it.copy(gatewayVersion = notice.current, versionNotice = notice) }
        rule.onNodeWithTag("gateways-gateway-version").performScrollTo().assertTextEquals("3.0.0-beta · New version 3.1.0-beta")
        rule.onNodeWithTag("gateway-update").assertIsEnabled().assertTextEquals("Update").performClick()
        rule.onNodeWithTag("gateway-update-confirm-text").assertTextEquals(updateConfirmText(notice.current, notice.latest))
        rule.onNodeWithTag("gateway-update-cancel").performClick()
        rule.runOnIdle { assertEquals(emptyList<String>(), calls) }
        rule.onNodeWithTag("gateway-update").performClick()
        rule.onNodeWithTag("gateway-update-confirm").performClick()
        rule.runOnIdle { assertEquals(listOf("update"), calls) }
        // A running update holds the button and says how it goes.
        state = state.copy(updateBusy = true, updateLine = "Updating (3.0.0-beta → 3.1.0-beta): install")
        rule.onNodeWithTag("gateway-update").assertIsNotEnabled().assertTextEquals("Updating")
        rule.onNodeWithTag("gateway-update-line").assertTextEquals("Updating (3.0.0-beta → 3.1.0-beta): install")
        // Questions that wait in the inbox hold a new update and lead to the inbox.
        state = state.copy(updateBusy = false, updateLine = null, inbox = InboxState(counters = DecisionCounters(pending = 2)))
        rule.onNodeWithTag("gateway-update").assertIsNotEnabled().assertTextEquals("Update")
        rule.onNodeWithTag("gateway-update-questions").assertTextEquals(checkNotNull(pendingQuestionsText(2)))
        rule.onNodeWithTag("gateway-update-open-inbox").performClick()
        rule.runOnIdle { assertEquals(AppPage.Inbox, state.page) }
        // An install the gateway cannot update itself only names the new version.
        state = state.copy(page = AppPage.More, morePage = MorePage.Gateway, inbox = InboxState(), versionNotice = notice.copy(updatable = false))
        rule.onNodeWithTag("gateway-update").assertDoesNotExist()
        rule.onNodeWithTag("gateways-gateway-version").assertTextEquals("3.0.0-beta · New version 3.1.0-beta")
    }

    @Test
    fun theFirstScreenHasTheSameEnrollmentWithoutTheBarAndTheWayBack() {
        state = UiState(screen = Screen.Pairing)
        rule.setContent { ZigTheme { ZigApp(state, actions) } }
        rule.onNodeWithText("Enroll this device").assertIsDisplayed()
        for (tag in listOf("scan", "server", "token", "enroll")) rule.onNodeWithTag(tag).performScrollTo().assertIsDisplayed()
        rule.onNodeWithTag("scan").assertIsEnabled()
        rule.onNodeWithTag("enroll").assertIsNotEnabled()
        for (tag in listOf("page-bar", "close-gateways", "gateways-version", "voice-status")) rule.onNodeWithTag(tag).assertDoesNotExist()
    }
}
