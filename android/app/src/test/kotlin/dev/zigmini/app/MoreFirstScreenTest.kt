package dev.zigmini.app

import android.app.Application
import android.os.Bundle
import android.os.Looper
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.junit4.createEmptyComposeRule
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.test.performTextInput
import androidx.lifecycle.ViewModelProvider
import androidx.lifecycle.ViewModelStore
import androidx.lifecycle.viewmodel.initializer
import androidx.lifecycle.viewmodel.viewModelFactory
import dev.zigmini.core.ChatState
import dev.zigmini.core.DecisionInfo
import dev.zigmini.core.GatewayEntry
import dev.zigmini.core.GatewayList
import dev.zigmini.core.GatewaySocket
import dev.zigmini.core.ITEM_QUESTION
import dev.zigmini.core.ManualLang
import dev.zigmini.core.NotifyTarget
import dev.zigmini.core.parseEnvelope
import kotlinx.coroutines.Dispatchers
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import java.time.Duration

private val HOME = GatewayEntry("a".repeat(32), ACCOUNTS_FAKE_BASE, 1, name = "Home")

private fun drain() = shadowOf(Looper.getMainLooper()).idle()

/** A real [AppModel] with one gateway, whose accounts routes answer as the gateway's own do. */
private fun modelOver(fake: AccountsFakeGateway): AppModel {
    val app: Application = RuntimeEnvironment.getApplication()
    val store = GatewayStore(app, testKey).also { it.save(GatewayList(listOf(HOME), HOME.gatewayId)) }
    val state = UiState(
        serverUrl = HOME.baseUrl, activeGateway = HOME.gatewayId, gateways = listOf(HOME), screen = Screen.Chat,
        connection = GatewaySocket.State.OPEN, chat = ChatState(omo = "ready"),
    )
    return AppModel(app, fake.hooks(state), store, fake.http, Dispatchers.Unconfined).also {
        it.onSocketState(GatewaySocket.State.OPEN)
        drain()
    }
}

/**
 * Bug 902: a screen of More that was open when the user went to another page still stood there when they came back. More now
 * starts at its list after a visit to another page, and keeps its screen while the app is only away or the phone folds. The
 * production [MainActivity] draws a real [AppModel].
 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], qualifiers = "w390dp-h844dp-xxhdpi")
class MoreFirstScreenTest {
    @get:Rule val rule = createEmptyComposeRule()

    private val fake = AccountsFakeGateway()
    private val model = modelOver(fake)
    private val controller = Robolectric.buildActivity(MainActivity::class.java)

    /** The row of every screen of More, and what shows while that screen is open. */
    private val screens = listOf(
        "more-gateway" to "gateway-page", "settings-accounts" to "accounts-screen", "more-language" to "language-page",
        "gateways-security-allowed" to "security-page", "gateways-manual" to "manual", "more-version" to "app-version",
    )

    @Before fun start() {
        ViewModelProvider(controller.get(), viewModelFactory { initializer { model } })[AppModel::class.java]
        controller.create(Bundle()).start().resume().visible()
        settle()
        press("page-more")
    }

    @After fun close() {
        controller.pause().stop().destroy()
        fake.close()
    }

    private fun settle() {
        drain()
        rule.waitForIdle()
    }

    private fun press(tag: String) {
        rule.onNodeWithTag(tag).performClick()
        settle()
    }

    private fun open(row: String, screen: String) {
        rule.onNodeWithTag(row).performScrollTo()
        press(row)
        rule.onNodeWithTag(screen).assertIsDisplayed()
    }

    private fun shows(tag: String) = rule.onAllNodesWithTag(tag).fetchSemanticsNodes().isNotEmpty()

    private fun typed(tag: String) = rule.onNodeWithTag(tag).fetchSemanticsNode().config[SemanticsProperties.EditableText].text

    @Test
    fun moreStartsAtItsListAfterAVisitToAnotherPage() {
        val stuck = mutableListOf<String>()
        for ((row, screen) in screens) for (tab in listOf("page-chat", "inbox-open", "status-toggle")) {
            open(row, screen)
            press(tab)
            press("page-more")
            if (shows(screen) || !shows("more")) stuck += "$screen after $tab"
            model.openMore(null)
            settle()
        }
        assertEquals("the screens of More that still show after a visit to another page", emptyList<String>(), stuck)
    }

    /** The browser of a sign-in or a dark screen: the app stops, its connection is lost and comes back, and no page was changed. */
    @Test
    fun aScreenOfMoreIsStillOpenWhenTheAppComesBack() {
        for ((row, screen) in screens) {
            open(row, screen)
            controller.pause().stop()
            model.onSocketState(GatewaySocket.State.CLOSED)
            drain()
            controller.restart().resume()
            model.onSocketState(GatewaySocket.State.OPEN)
            settle()
            rule.onNodeWithTag(screen).assertIsDisplayed()
            model.openMore(null)
            settle()
        }
    }

    @Test
    fun aScreenOfMoreIsStillOpenAfterThePhoneFoldsOrUnfolds() {
        for ((index, entry) in screens.withIndex()) {
            val (row, screen) = entry
            open(row, screen)
            val unfold = index % 2 == 0
            RuntimeEnvironment.setQualifiers(if (unfold) "w800dp-h900dp-xxhdpi" else "w390dp-h844dp-xxhdpi")
            controller.configurationChange().visible()
            settle()
            rule.onNodeWithTag(if (unfold) "page-rail" else "page-bar").assertIsDisplayed()
            rule.onNodeWithTag(screen).assertIsDisplayed()
            model.openMore(null)
            settle()
        }
    }

    /** What is typed for an enrollment waits on its screen, though More starts at its list. */
    @Test
    fun aHalfTypedEnrollmentTextIsThereWhenItsScreenOpensAgain() {
        open("more-gateway", "gateway-page")
        rule.onNodeWithTag("token").performScrollTo().performTextInput("zigmini://enroll?x=1")
        press("page-chat")
        press("page-more")
        model.openMore(MorePage.Gateway)
        settle()
        assertEquals("zigmini://enroll?x=1", typed("token"))
    }

    /** The sign-in belongs to the gateway: leaving its screen neither cancels it nor stops asking for it. Only a code that is half typed goes, for it is never kept anywhere. */
    @Test
    fun aSignInGoesOnWhileAnotherPageShows() {
        fun poll() {
            shadowOf(Looper.getMainLooper()).idleFor(Duration.ofSeconds(1))
            settle()
        }
        open("settings-accounts", "accounts-screen")
        model.startAccountLogin(CLAUDE_ACCOUNTS, null)
        settle()
        press("page-chat")
        poll()
        poll()
        assertEquals("the page of the sign-in and the question for its code arrive under the chat", "prompt", model.ui.value.accounts.login?.phase)
        press("page-more")
        model.openAccounts()
        settle()
        rule.onNodeWithTag("account-login-field").performScrollTo().performTextInput("half")
        press("page-chat")
        press("page-more")
        model.openAccounts()
        settle()
        assertEquals("", typed("account-login-field"))
        rule.onNodeWithTag("account-login-field").performScrollTo().performTextInput(ACCOUNTS_FAKE_CODE)
        rule.onNodeWithTag("account-login-submit").performScrollTo()
        press("account-login-submit")
        poll()
        assertEquals("done", model.ui.value.accounts.login?.phase)
        assertEquals("one sign-in, never cancelled", listOf(1, 0), listOf("POST /api/app/accounts/login", "POST /api/app/accounts/login/cancel").map(fake::count))
    }
}

/** Bug 902 on the state of a real [AppModel]: every way out of More, and every way straight to one of its screens. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class MoreFirstScreenModelTest {
    private val fake = AccountsFakeGateway()
    private val models = ViewModelStore()
    private val model = modelOver(fake).also { models.put("model", it) }

    @After fun close() {
        models.clear()
        fake.close()
    }

    private val place: PagePlace get() = model.ui.value.let { PagePlace(it.page, it.morePage) }

    private fun open(more: MorePage) {
        model.openMore(more)
        drain()
        assertEquals(PagePlace(AppPage.More, more), place)
    }

    @Test
    fun everyWayToAnotherPageClosesTheScreenOfMore() {
        model.handleEnvelope(parseEnvelope(
            """{"v":1,"id":"s","ts":"2026-12-30T02:00:00.000Z","conv":"*","type":"state.snapshot","data":{"conversations":[],"workStatus":{"rev":1,"items":[{"kind":"work","id":"w1","conv":"main","title":"Work w1","state":"running","updatedAt":"2026-12-30T02:00:00.000Z","reported":0}]}}}""",
        )!!)
        val question = DecisionInfo(id = "d-1", revision = 1, scope = "conv:main", sourceRequestId = "src-1", legacyActionId = "card-1", method = "select", status = "pending")
        val ways = listOf<Triple<String, AppPage, () -> Unit>>(
            Triple("the chat's tab", AppPage.Chat) { model.openPage(AppPage.Chat) },
            Triple("the inbox's tab", AppPage.Inbox) { model.openPage(AppPage.Inbox) },
            Triple("the work's tab", AppPage.Work) { model.openPage(AppPage.Work) },
            Triple("the notification of a reminder", AppPage.Chat) { model.openNotification(NotifyTarget(HOME.gatewayId, "reminder", "rem-1")) },
            Triple("the notification of a question", AppPage.Inbox) { model.openNotification(NotifyTarget(HOME.gatewayId, ITEM_QUESTION, "card-1")) },
            Triple("the button to a work's question", AppPage.Inbox) { model.openInboxAt("d-1") },
            Triple("the way from a question to its card in the chat", AppPage.Chat) { model.openOriginal(question) },
            Triple("the detail of a work", AppPage.Work) { model.openWorkDetail("w1") },
        )
        for ((way, page, go) in ways) for (more in MorePage.entries) {
            open(more)
            go()
            drain()
            assertEquals("$way, from $more", PagePlace(page, null), place)
            val state = model.ui.value
            assertFalse("$way, from $more: the accounts are closed", state.accounts.open)
            assertFalse("$way, from $more: the security lists are closed", state.allowedValues.open)
            assertNull("$way, from $more: the manual is closed", state.manual)
            model.openPage(AppPage.More)
            assertEquals("More after $way, from $more", PagePlace(AppPage.More, null), place)
        }
    }

    @Test
    fun moreItselfPressedAgainKeepsItsScreen() {
        for (more in MorePage.entries) {
            open(more)
            model.openPage(AppPage.More)
            drain()
            assertEquals(PagePlace(AppPage.More, more), place)
        }
    }

    @Test
    fun aWayStraightToAScreenOfMoreOpensItFromEveryPage() {
        val ways = MorePage.entries.map { more -> more to { model.openMore(more) } } + listOf(
            MorePage.Accounts to { model.openAccounts() }, MorePage.Security to { model.openAllowedValues() }, MorePage.Manual to { model.openManual(ManualLang.En) },
        )
        for (page in listOf(AppPage.Chat, AppPage.Inbox, AppPage.Work)) for ((more, go) in ways) {
            model.openPage(page)
            go()
            drain()
            assertEquals("$more from $page", PagePlace(AppPage.More, more), place)
        }
    }
}
