package dev.zigmini.app

import androidx.activity.ComponentActivity
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.Modifier
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertIsEnabled
import androidx.compose.ui.test.assertTextEquals
import androidx.compose.ui.test.assertIsNotEnabled
import androidx.compose.ui.test.assertIsOff
import androidx.compose.ui.test.assertIsOn
import androidx.compose.ui.test.assertIsSelected
import androidx.compose.ui.test.assertTextContains
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import dev.zigmini.app.ui.AppActions
import dev.zigmini.app.ui.FormalSettings
import dev.zigmini.app.ui.FormalSwitches
import dev.zigmini.app.ui.FormalTool
import dev.zigmini.app.ui.LocalUiLanguage
import dev.zigmini.app.ui.SecuritySettingsState
import dev.zigmini.app.ui.SettingId
import dev.zigmini.app.ui.ZigApp
import dev.zigmini.app.ui.ZigTheme
import dev.zigmini.core.GatewayEntry
import dev.zigmini.core.GatewaySocket
import dev.zigmini.core.UiLanguage
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], qualifiers = "w390dp-h844dp-xxhdpi")
class SecuritySettingsScreenTest {
    @get:Rule val rule = createAndroidComposeRule<ComponentActivity>()
    private val a = GatewayEntry("a".repeat(32), "https://a.example", 1, name = "Zig")
    private val tool = FormalTool("tla-tlc", "TLA+ (TLC 1.7.4)", "server text", true, "installed", null)
    private val changes = mutableListOf<Pair<String, Boolean>>()
    private val formalChanges = mutableListOf<Pair<String, Boolean>>()
    private val installs = mutableListOf<String>()
    private val languages = mutableListOf<UiLanguage>()

    private val actions = AppActions(
        setSecuritySetting = { id, on -> changes += id to on },
        setFormal = { id, on -> formalChanges += id to on },
        installFormal = { installs += it },
        setUiLanguage = { languages += it },
    )

    /** The two checks are on the security screen of the More page, and the language choice on its language screen (work 52664c6d). */
    private fun show(settings: SecuritySettingsState, lang: UiLanguage = UiLanguage.EN, more: MorePage = MorePage.Security) {
        val state = UiState(
            screen = Screen.Chat, page = AppPage.More, morePage = more, activeGateway = a.gatewayId, gateways = listOf(a),
            connection = GatewaySocket.State.OPEN, uiLanguage = lang, securitySettings = settings,
        )
        rule.setContent { ZigTheme { ZigApp(state, actions) } }
        if (more == MorePage.Security) rule.onNodeWithTag("security-settings").performScrollTo()
    }

    /**
     * Bug 377: the settings screen hides the formal verification group (FORMAL_SETTINGS_SHOWN), so these tests draw the
     * kept group itself. Improvement 375 shows it again; then the screen draws exactly this.
     */
    private fun showFormal(settings: SecuritySettingsState, lang: UiLanguage = UiLanguage.EN) {
        rule.setContent {
            ZigTheme {
                CompositionLocalProvider(LocalUiLanguage provides lang) {
                    Column(Modifier.verticalScroll(rememberScrollState())) { FormalSwitches(settings, true, actions) }
                }
            }
        }
    }

    @Test fun switchesShowTheGatewayValuesAndATapAsksForTheOtherValue() {
        show(SecuritySettingsState(engineCheck = true, outputCheck = false, formal = FormalSettings(true, false, null, listOf(tool))))
        rule.onNodeWithTag("setting-engine-check-switch").performScrollTo().assertIsOn().performClick()
        rule.onNodeWithTag("setting-output-check-switch").performScrollTo().assertIsOff().performClick()
        rule.runOnIdle { assertEquals(listOf(SettingId.ENGINE to false, SettingId.OUTPUT to true), changes) }
    }

    @Test fun theSettingsScreenHidesTheFormalVerificationGroupEvenWithAGatewayState() {
        show(SecuritySettingsState(engineCheck = true, outputCheck = true, formal = FormalSettings(true, false, null, listOf(tool.copy(status = "not_installed")))))
        rule.onNodeWithTag("setting-engine-check-switch").performScrollTo().assertIsDisplayed()
        for (tag in listOf("setting-formal-group", "setting-formal-tool-tla-tlc-switch", "setting-formal-tool-tla-tlc-info", "setting-formal-install-tla-tlc")) {
            rule.onNodeWithTag(tag).assertDoesNotExist()
        }
        rule.onNodeWithText("Formal verification").assertDoesNotExist()
    }

    @Test fun aFormalToolSwitchShowsTheGatewayValueAndATapAsksForTheOtherValue() {
        showFormal(SecuritySettingsState(formal = FormalSettings(true, false, null, listOf(tool))))
        rule.onNodeWithTag("setting-formal-tool-tla-tlc-switch").performScrollTo().assertIsOn().performClick()
        rule.onNodeWithText("TLA+ (TLC 1.7.4) · Installed").assertExists()
        rule.runOnIdle {
            assertEquals(listOf("tla-tlc" to false), formalChanges)
            assertEquals(emptyList<String>(), installs)
        }
    }

    @Test fun formalVerificationIsOnlyAGroupTitleWithoutAnOverallSwitch() {
        showFormal(SecuritySettingsState(formal = FormalSettings(true, false, null, listOf(tool))))
        rule.onNodeWithTag("setting-formal-group").performScrollTo().assertIsDisplayed()
        rule.onNodeWithText("Formal verification").assertExists()
        rule.onNodeWithTag("setting-formal").assertDoesNotExist()
        rule.onNodeWithTag("setting-formal-switch").assertDoesNotExist()
        rule.onNodeWithTag("setting-formal-busy").assertDoesNotExist()
        rule.onNodeWithTag("setting-formal-tool-tla-tlc-info").assertExists()
    }

    @Test fun notInstalledAndFailedToolsShowInstallAndAPressInstallsOnlyThatTool() {
        val other = FormalTool("other", "Other", "server text", false, "failed", "brew missing")
        showFormal(SecuritySettingsState(formal = FormalSettings(false, false, null, listOf(tool.copy(enabled = false, status = "not_installed"), other))))
        rule.onNodeWithText("TLA+ (TLC 1.7.4) · Not installed").assertExists()
        rule.onNodeWithText("Failure reason: brew missing").assertExists()
        rule.onNodeWithTag("setting-formal-install-other").performScrollTo().assertIsEnabled().assertTextEquals("Install")
        rule.onNodeWithTag("setting-formal-install-tla-tlc").performScrollTo().assertIsEnabled().performClick()
        rule.onNodeWithTag("setting-formal-installing-tla-tlc").assertDoesNotExist()
        rule.runOnIdle {
            assertEquals(listOf("tla-tlc"), installs)
            assertEquals(emptyList<Pair<String, Boolean>>(), formalChanges)
        }
    }

    @Test fun installedHidesInstallAndInstallingShowsTheLineInstead() {
        val other = FormalTool("other", "Other", "server text", true, "installing", null)
        showFormal(SecuritySettingsState(formal = FormalSettings(true, true, null, listOf(tool, other))), lang = UiLanguage.KO)
        rule.onNodeWithTag("setting-formal-install-tla-tlc").assertDoesNotExist()
        rule.onNodeWithTag("setting-formal-installing-tla-tlc").assertDoesNotExist()
        rule.onNodeWithTag("setting-formal-install-other").assertDoesNotExist()
        rule.onNodeWithTag("setting-formal-installing-other").performScrollTo().assertTextEquals("설치 중…")
    }

    @Test fun anInstallThatIsSavingOrBlockedByAnotherInstallDisablesTheButton() {
        val waiting = tool.copy(status = "not_installed")
        showFormal(SecuritySettingsState(formal = FormalSettings(true, false, null, listOf(waiting)), saving = setOf(SettingId.install("tla-tlc"))))
        rule.onNodeWithTag("setting-formal-install-tla-tlc").performScrollTo().assertIsNotEnabled()
    }

    @Test fun unknownValuesKeepEverySwitchDisabled() {
        show(SecuritySettingsState())
        rule.onNodeWithTag("setting-engine-check-switch").performScrollTo().assertIsNotEnabled()
        rule.onNodeWithTag("setting-output-check-switch").performScrollTo().assertIsNotEnabled()
        rule.onNodeWithTag("setting-formal-switch").assertDoesNotExist()
        rule.onNodeWithTag("setting-formal-tool-tla-tlc").assertDoesNotExist()
    }

    @Test fun theInfoButtonOpensTheDetail() {
        show(SecuritySettingsState(engineCheck = true), lang = UiLanguage.KO)
        rule.onNodeWithText("엔진으로 가는 메시지 검사").assertExists()
        rule.onNodeWithTag("setting-engine-check-info").performScrollTo().performClick()
        rule.onNodeWithTag("setting-engine-check-detail").assertIsDisplayed().assertTextContains("개인 값", substring = true)
        rule.onNodeWithTag("setting-engine-check-detail-close").performClick()
        rule.onNodeWithTag("setting-engine-check-detail").assertDoesNotExist()
        rule.onNodeWithTag("setting-language").assertDoesNotExist()
    }

    @Test fun theLanguageChoiceOfTheLanguageScreenSaves() {
        show(SecuritySettingsState(engineCheck = true), lang = UiLanguage.KO, more = MorePage.Language)
        rule.onNodeWithTag("security-settings").assertDoesNotExist()
        rule.onNodeWithTag("language-ko").performScrollTo().assertIsSelected()
        rule.onNodeWithTag("language-en").performScrollTo().performClick()
        rule.runOnIdle { assertEquals(listOf(UiLanguage.EN), languages) }
    }
}
