package dev.zigmini.app

import android.graphics.Bitmap
import android.graphics.Canvas
import androidx.activity.ComponentActivity
import androidx.compose.runtime.mutableStateOf
import androidx.compose.ui.test.*
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import dev.zigmini.app.ui.AppActions
import dev.zigmini.app.ui.ZigApp
import dev.zigmini.app.ui.ZigTheme
import dev.zigmini.core.*
import org.junit.Assert.*
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import java.io.File

@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], qualifiers = "w390dp-h844dp-xxhdpi")
class SecurityHoldScreenTest {
    @get:Rule val rule = createAndroidComposeRule<ComponentActivity>()
    private fun hold() = SecurityHold("h", occurrences = listOf(SecurityOccurrence(kind = "fixture", label = "fixture",
        canonicalValue = listOf("synthetic", "value").joinToString("-"))))
    private fun state() = UiState(screen = Screen.Chat, connection = GatewaySocket.State.OPEN, chat = ChatState(omo = "ready"),
        security = SecurityHolds(rememberSupported = true).apply(hold()))
    private fun show(state: UiState, actions: AppActions = AppActions()) {
        rule.setContent { ZigTheme { ZigApp(state, actions) } }
    }
    /** The security screen of the More page with its lists read, as AppModel.openAllowedValues leaves it. */
    private fun securityScreen(values: SecurityAllowedValues = SecurityAllowedValues(open = true)) =
        state().copy(page = AppPage.More, morePage = MorePage.Security, allowedValues = values)

    private fun capture(name: String) {
        rule.waitForIdle()
        val view = rule.activity.window.decorView
        val bitmap = Bitmap.createBitmap(view.width, view.height, Bitmap.Config.ARGB_8888)
        view.draw(Canvas(bitmap))
        File("build/screenshots").apply { mkdirs() }.resolve("$name.png").outputStream().use {
            bitmap.compress(Bitmap.CompressFormat.PNG, 100, it)
        }
    }

    @Test fun allowedValuesEntrySharesManualSettingsScreen() {
        var opened = 0
        show(state().copy(page = AppPage.More), AppActions(openAllowedValues = { opened++ }))
        rule.onNodeWithTag("gateways-manual").performScrollTo().assertExists()
        rule.onNodeWithTag("gateways-security-allowed").performScrollTo().performClick()
        assertEquals(1, opened)
    }

    @Test fun baselineSectionIsAvailableInSecuritySettings() {
        show(securityScreen())
        rule.onNodeWithTag("security-baseline-panel").performScrollTo().assertIsDisplayed()
    }

    @Test fun baselineDisplaysExactTermAndConfirmsDeletionThroughAppActions() {
        val term = SecurityBaselineTerm("term-id", listOf("synthetic", "term").joinToString("-"), "")
        val removed = mutableListOf<String>()
        show(securityScreen().copy(securityBaseline = SecurityBaseline(revision = 7, terms = listOf(term))),
            AppActions(removeSecurityBaselineTerm = { removed += it }))
        rule.onNodeWithTag("security-baseline-value-term-id").performScrollTo().assertTextEquals(term.value)
        capture("security-baseline-390")
        rule.onNodeWithTag("security-baseline-remove-term-id").performScrollTo().performClick()
        assertTrue(removed.isEmpty())
        rule.onNodeWithTag("security-baseline-confirm").performScrollTo().performClick()
        assertEquals(listOf(term.id), removed)
    }

    @Test fun baselineErrorKeepsDisplayedTermsDisablesDeletionAndOffersRefresh() {
        val term = SecurityBaselineTerm("term-id", "synthetic-term", "")
        var refreshes = 0
        show(securityScreen().copy(securityBaseline = SecurityBaseline(revision = 7, terms = listOf(term), error = "fixture network failure")),
            AppActions(reloadSecurityBaseline = { refreshes++ }))
        rule.onNodeWithTag("security-baseline-error").performScrollTo().assertIsDisplayed()
        rule.onNodeWithTag("security-baseline-value-term-id").performScrollTo().assertTextEquals(term.value)
        rule.onNodeWithTag("security-baseline-empty").assertDoesNotExist()
        rule.onNodeWithTag("security-baseline-remove-term-id").assertIsNotEnabled()
        capture("security-baseline-error-390")
        rule.onNodeWithTag("security-baseline-refresh").performScrollTo().performClick()
        assertEquals(1, refreshes)
    }

    @Test fun workStatusNeverContainsAllowedValuesManagement() {
        show(state().copy(page = AppPage.Work))
        rule.onNodeWithTag("gateways-security-allowed").assertDoesNotExist()
        rule.onNodeWithTag("security-allowed-panel").assertDoesNotExist()
    }

    @Test fun inboxAndChatUseSameHeldIdAndChoices() {
        val current = mutableStateOf(state().copy(page = AppPage.Inbox))
        val choices = mutableListOf<Pair<String, Boolean>>()
        rule.setContent { ZigTheme { ZigApp(current.value, AppActions(decideHeld = { id, send -> choices += id to send })) } }
        rule.onNodeWithTag("security-hold-h").assertExists()
        rule.onNodeWithTag("security-approve").performScrollTo().performClick()
        assertEquals(listOf("h" to true), choices)
        capture("security-inbox-390")
        rule.runOnIdle { current.value = current.value.copy(page = AppPage.Chat,
            chat = current.value.security.syncChat(current.value.chat)) }
        rule.onNodeWithTag("security-hold-h").assertExists()
        rule.onNodeWithTag("security-cancel").performClick()
        assertEquals(listOf("h" to true, "h" to false), choices)
    }

    @Test fun legacyGatewayDisablesCombinedApprovalButKeepsCancellation() {
        show(state().copy(page = AppPage.Inbox, security = SecurityHolds().apply(hold())))
        rule.onNodeWithTag("security-update-required").assertExists()
        rule.onNodeWithTag("security-approve").assertIsNotEnabled()
        rule.onNodeWithTag("security-cancel").assertIsEnabled()
    }

    @Test fun processingCannotSelectOrHideAndUnconfirmedOffersOnlyStatusRead() {
        val current = mutableStateOf(state().copy(page = AppPage.Inbox,
            security = state().security.begin("h", true, true)!!))
        var refreshes = 0
        rule.setContent { ZigTheme { ZigApp(current.value, AppActions(reloadSecurity = { refreshes++ })) } }
        rule.onNodeWithTag("security-approve").assertDoesNotExist()
        rule.onNodeWithTag("security-cancel").assertDoesNotExist()
        rule.onNodeWithTag("security-hide").assertDoesNotExist()
        rule.runOnIdle { current.value = current.value.copy(security = current.value.security.unknown("h")) }
        rule.onNodeWithTag("security-status-unconfirmed").assertExists()
        rule.onNodeWithTag("security-refresh").performScrollTo().performClick()
        assertEquals(1, refreshes)
        rule.onNodeWithTag("security-approve").assertDoesNotExist()
    }

    @Test fun allowedRemovalAndClearRequireInlineConfirmationAndUseDifferentTargets() {
        val value = SecurityAllowedValue("v", listOf("synthetic", "value").joinToString("-"), "fixture", "fixture",
            "2026-10-23T00:00:00Z", SecurityApprovedBy("android"), "h")
        val removed = mutableListOf<String?>()
        show(securityScreen(SecurityAllowedValues(open = true, revision = 2, values = listOf(value))),
            AppActions(removeAllowedValue = { removed += it }))
        rule.onNodeWithTag("security-allowed-value").assertExists()
        rule.onNodeWithTag("security-allowed-metadata").assertExists()
        capture("security-allowed-390")
        // The values stand under the two checks in one scroll (work 52664c6d).
        rule.onNodeWithTag("security-allowed-remove-v").performScrollTo().performClick()
        assertTrue(removed.isEmpty())
        rule.onNodeWithTag("security-allowed-consequence").assertExists()
        rule.onNodeWithTag("security-allowed-confirm").performScrollTo().performClick()
        rule.onNodeWithTag("security-allowed-clear").performScrollTo().performClick()
        assertEquals(listOf("v"), removed)
        rule.onNodeWithTag("security-allowed-confirm").performScrollTo().performClick()
        assertEquals(listOf("v", null), removed)
    }

    @Test fun cancellingHeldMessageDoesNotOverwriteNewComposerText() {
        val initial = state()
        val current = mutableStateOf(initial.copy(chat = initial.security.syncChat(initial.chat)))
        rule.setContent { ZigTheme { ZigApp(current.value, AppActions(decideHeld = { _, _ ->
            val next = current.value.security.apply(hold().copy(revision = 3, status = "cancelled"))
            current.value = current.value.copy(security = next, chat = next.syncChat(current.value.chat))
        })) } }
        rule.onNodeWithTag("input").performTextInput("new fixture draft")
        rule.onNodeWithTag("security-cancel").performClick()
        rule.onNodeWithTag("input").assert(hasText("new fixture draft"))
        rule.onNodeWithTag("security-status-cancelled").assertExists()
    }
}
