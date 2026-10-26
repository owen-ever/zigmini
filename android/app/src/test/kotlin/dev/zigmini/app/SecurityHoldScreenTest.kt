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
        show(state().copy(gatewaysOpen = true), AppActions(openAllowedValues = { opened++ }))
        rule.onNodeWithTag("gateways-manual").performScrollTo().assertExists()
        rule.onNodeWithTag("gateways-security-allowed").performScrollTo().performClick()
        assertEquals(1, opened)
    }

    @Test fun workStatusNeverContainsAllowedValuesManagement() {
        show(state().copy(statusOpen = true))
        rule.onNodeWithTag("gateways-security-allowed").assertDoesNotExist()
        rule.onNodeWithTag("security-allowed-panel").assertDoesNotExist()
    }

    @Test fun inboxAndChatUseSameHeldIdAndChoices() {
        val current = mutableStateOf(state().copy(inboxOpen = true))
        val choices = mutableListOf<Pair<String, Boolean>>()
        rule.setContent { ZigTheme { ZigApp(current.value, AppActions(decideHeld = { id, send -> choices += id to send })) } }
        rule.onNodeWithTag("security-hold-h").assertExists()
        rule.onNodeWithTag("security-approve").performScrollTo().performClick()
        assertEquals(listOf("h" to true), choices)
        capture("security-inbox-390")
        rule.runOnIdle { current.value = current.value.copy(inboxOpen = false,
            chat = current.value.security.syncChat(current.value.chat)) }
        rule.onNodeWithTag("security-hold-h").assertExists()
        rule.onNodeWithTag("security-cancel").performClick()
        assertEquals(listOf("h" to true, "h" to false), choices)
    }

    @Test fun legacyGatewayDisablesCombinedApprovalButKeepsCancellation() {
        show(state().copy(inboxOpen = true, security = SecurityHolds().apply(hold())))
        rule.onNodeWithTag("security-update-required").assertExists()
        rule.onNodeWithTag("security-approve").assertIsNotEnabled()
        rule.onNodeWithTag("security-cancel").assertIsEnabled()
    }

    @Test fun processingCannotSelectOrHideAndUnconfirmedOffersOnlyStatusRead() {
        val current = mutableStateOf(state().copy(inboxOpen = true,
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
        show(state().copy(gatewaysOpen = true, allowedValues = SecurityAllowedValues(open = true, revision = 2, values = listOf(value))),
            AppActions(removeAllowedValue = { removed += it }))
        rule.onNodeWithTag("security-allowed-value").assertExists()
        rule.onNodeWithTag("security-allowed-metadata").assertExists()
        capture("security-allowed-390")
        rule.onNodeWithTag("security-allowed-remove-v").performClick()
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
