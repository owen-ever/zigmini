package dev.zigmini.app

import android.os.Bundle
import android.os.Looper
import android.util.SparseArray
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.test.assert
import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertTextEquals
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.createEmptyComposeRule
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.test.performTextInput
import androidx.lifecycle.ViewModelProvider
import androidx.lifecycle.viewmodel.initializer
import androidx.lifecycle.viewmodel.viewModelFactory
import dev.zigmini.app.ui.AccountAttention
import dev.zigmini.app.ui.AccountsNoticeKind
import dev.zigmini.app.ui.accountsNoticeText
import dev.zigmini.core.ChatState
import dev.zigmini.core.GatewayEntry
import dev.zigmini.core.GatewaySocket
import dev.zigmini.core.I18n
import dev.zigmini.core.UiLanguage
import dev.zigmini.core.parseEnvelope
import dev.zigmini.core.strings.AccountsStrings
import kotlinx.coroutines.Dispatchers
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.android.controller.ActivityController
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import java.time.Duration

/**
 * Plan web-onboarding-login todo 9, through the production activity: MainActivity's own actions, the real [AppModel] and
 * the app's HTTP functions against [AccountsFakeGateway]. The sign-in is polled on the looper's virtual clock.
 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], qualifiers = "w390dp-h844dp-xxhdpi")
class AccountsFlowTest {
    @get:Rule val rule = createEmptyComposeRule()
    private val fake = AccountsFakeGateway()
    private val home = GatewayEntry("a".repeat(32), ACCOUNTS_FAKE_BASE, 1, name = "Zig")
    private val openedPages = mutableListOf<String>()
    private val frames = mutableListOf<String>()
    private lateinit var controller: ActivityController<MainActivity>
    private lateinit var model: AppModel

    @After
    fun close() {
        if (::controller.isInitialized) {
            shadowOf(Looper.getMainLooper()).idle()
            controller.pause().stop().destroy()
        }
        fake.close()
    }

    private fun launch() {
        controller = Robolectric.buildActivity(MainActivity::class.java)
        val activity = controller.get()
        val initial = UiState(
            serverUrl = home.baseUrl, activeGateway = home.gatewayId, gateways = listOf(home), screen = Screen.Chat,
            connection = GatewaySocket.State.OPEN, chat = ChatState(omo = "ready"),
        )
        model = AppModel(
            activity.application,
            fake.hooks(initial, sendFrame = { frames += it; true }, openUrl = { openedPages += it }),
            GatewayStore(activity.application, testKey), fake.http, Dispatchers.Unconfined,
        )
        ViewModelProvider(activity, viewModelFactory { initializer { model } })[AppModel::class.java]
        controller.create(Bundle()).start().resume().visible()
        model.onSocketState(GatewaySocket.State.OPEN)
        // Bug 717: a text goes out once the connection's snapshot is there, as every gateway sends one.
        model.receive(parseEnvelope("""{"type":"state.snapshot","conv":"*","data":{"omo":"ready"}}""")!!)
        settle()
    }

    private fun settle() {
        shadowOf(Looper.getMainLooper()).idle()
        rule.waitForIdle()
    }

    private fun pollOnce() {
        shadowOf(Looper.getMainLooper()).idleFor(Duration.ofSeconds(1))
        rule.waitForIdle()
    }

    private fun tap(tag: String) {
        rule.onNodeWithTag(tag).performClick()
        settle()
    }

    private fun scrollAndTap(tag: String) {
        rule.onNodeWithTag(tag).performScrollTo().performClick()
        settle()
    }

    private fun text(key: String, vararg params: Pair<String, String>): String = I18n.t(AccountsStrings, key, UiLanguage.EN, *params)

    /**
     * Everything the activity hands to the system to restore after a process death, as text. The app goes to the background
     * for it and comes back, as it does when the user opens the sign-in page in the browser.
     */
    private fun savedInstanceState(): String {
        val saved = Bundle()
        controller.pause().stop().saveInstanceState(saved).restart().resume()
        settle()
        return dump(saved)
    }

    @Suppress("DEPRECATION")
    private fun dump(value: Any?): String = when (value) {
        is Bundle -> value.keySet().joinToString(",") { key -> "$key=" + dump(value.get(key)) }
        is Map<*, *> -> value.entries.joinToString(",") { entry -> "${entry.key}=" + dump(entry.value) }
        is Iterable<*> -> value.joinToString(",") { dump(it) }
        is Array<*> -> value.joinToString(",") { dump(it) }
        is SparseArray<*> -> (0 until value.size()).joinToString(",") { dump(value.valueAt(it)) }
        else -> value.toString()
    }

    private fun placesHolding(secret: String): List<String> =
        placesHoldingSecret(controller.get().application, secret, model.ui.value) +
            listOfNotNull("saved instance state".takeIf { secret in savedInstanceState() })

    @Test
    fun anOlderGatewayShowsNoAccountsEntry() {
        fake.olderGatewayWithoutAccounts = true
        launch()
        tap("page-more")
        rule.onNodeWithTag("gateways-manual").performScrollTo().assertIsDisplayed()
        rule.onNodeWithTag("settings-accounts").assertDoesNotExist()
        assertEquals(listOf("GET /api/app/accounts"), fake.routes().filter { "accounts" in it })
    }

    @Test
    fun theSettingsEntryLeadsToTheScreenWhereAClaudeSignInEndsWithThePastedCode() {
        launch()
        rule.onNodeWithTag("input").performTextInput("draft-control")
        tap("page-more")
        rule.onNodeWithTag("settings-accounts").performScrollTo().assert(hasText(text("accounts.notice.signIn"), substring = true))
        scrollAndTap("settings-accounts")
        rule.onNodeWithTag("accounts-screen").assertIsDisplayed()

        scrollAndTap("account-sign-in-$CLAUDE_ACCOUNTS")
        rule.onNodeWithTag("account-login-starting").assertExists()
        pollOnce()
        scrollAndTap("account-login-open")
        assertEquals(listOf("https://example.com/sign-in/anthropic-subscription?state=1"), openedPages)
        pollOnce()
        rule.onNodeWithTag("account-login-field").performScrollTo().performTextInput(ACCOUNTS_FAKE_CODE)
        val whileTyped = savedInstanceState()
        assertTrue("the saved state is readable here: it holds the chat draft", "draft-control" in whileTyped)
        assertFalse("a code being typed is not handed to the system", ACCOUNTS_FAKE_CODE in whileTyped)
        scrollAndTap("account-login-submit")
        pollOnce()

        rule.onNodeWithTag("account-login-done").performScrollTo().assertTextEquals(text("accounts.login.done"))
        rule.onNodeWithTag("account-row-$CLAUDE_ACCOUNTS-default").assertExists()
        rule.onNodeWithTag("account-state-$CLAUDE_ACCOUNTS").assertTextEquals(text("accounts.state.ok"))
        rule.onAllNodes(hasText(ACCOUNTS_FAKE_CODE, substring = true)).assertCountEquals(0)
        assertEquals(emptyList<String>(), placesHolding(ACCOUNTS_FAKE_CODE))
        assertEquals(listOf("POST /api/app/accounts/login/answer"), fake.seen.filter { ACCOUNTS_FAKE_CODE in it.body }.map { it.route })

        tap("accounts-close")
        rule.onNodeWithTag("accounts-screen").assertDoesNotExist()
        // The row of the More page says the account under its name, and no longer that someone must sign in.
        rule.onNodeWithTag("settings-accounts").performScrollTo().assertTextEquals(text("accounts.title"), "Claude 1")
        rule.runOnIdle { controller.get().onBackPressedDispatcher.onBackPressed() }
        settle()
        tap("send")
        assertEquals("sending was never blocked", 1, frames.size)
        assertTrue(frames.single().contains("draft-control"))
    }

    @Test
    fun aKeyTypedOnASecureLinkIsSentOnceAndKeptNowhere() {
        launch()
        rule.onNodeWithTag("input").performTextInput("draft-control")
        tap("page-more")
        rule.onNodeWithTag("settings-accounts").performScrollTo().assertIsDisplayed()
        scrollAndTap("settings-accounts")
        rule.onNodeWithTag("accounts-screen").assertIsDisplayed()
        scrollAndTap("accounts-other-toggle")
        scrollAndTap("account-key-open-zgw-fake-key")
        rule.onNodeWithTag("account-key-field").performScrollTo().performTextInput(ACCOUNTS_FAKE_KEY)
        val whileTyped = savedInstanceState()
        assertTrue("the saved state is readable here: it holds the chat draft", "draft-control" in whileTyped)
        assertFalse("a key being typed is not handed to the system", ACCOUNTS_FAKE_KEY in whileTyped)
        scrollAndTap("account-key-save")

        rule.onNodeWithTag("account-key-state-zgw-fake-key").performScrollTo().assertTextEquals(text("accounts.key.saved", "hint" to "3a91"))
        rule.onNodeWithTag("account-key-saved").assertExists()
        rule.onNodeWithTag("account-key-field").assertDoesNotExist()
        rule.onAllNodes(hasText(ACCOUNTS_FAKE_KEY, substring = true)).assertCountEquals(0)
        assertEquals(listOf("POST /api/app/accounts/key"), fake.seen.filter { ACCOUNTS_FAKE_KEY in it.body }.map { it.route })
        assertEquals(emptyList<String>(), placesHolding(ACCOUNTS_FAKE_KEY))

        rule.runOnIdle { controller.get().onBackPressedDispatcher.onBackPressed() }
        settle()
        rule.onNodeWithTag("accounts-screen").assertDoesNotExist()
        rule.onNodeWithTag("gateways-manual").assertExists()
    }

    /** Signs in with what the sign-in page gives, from the running sign-in to its end. */
    private fun finishSignIn() {
        pollOnce()
        scrollAndTap("account-login-open")
        pollOnce()
        rule.onNodeWithTag("account-login-field").performScrollTo().performTextInput(ACCOUNTS_FAKE_CODE)
        scrollAndTap("account-login-submit")
        pollOnce()
        rule.onNodeWithTag("account-login-done").performScrollTo().assertTextEquals(text("accounts.login.done"))
    }

    /** Improvement 1061: only an account that the gateway marks has the note and the one button, and a press goes on to the end of that sign-in. */
    @Test
    fun aFreeOrGoAccountSignsInOnceMoreAndNoOtherPlanIsAsked() {
        launch()
        tap("page-more")
        scrollAndTap("settings-accounts")
        val starts = { fake.seen.filter { it.route == "POST /api/app/accounts/login" }.map { it.body } }
        for (plan in listOf("free", "go", "plus", "pro", "some_new_plan", null)) {
            fake.plan = plan
            fake.provider(CHATGPT_ACCOUNTS).needsSignInByAccount.clear()
            model.loadAccounts()
            settle()
            scrollAndTap("account-sign-in-$CHATGPT_ACCOUNTS")
            finishSignIn()
            val note = rule.onNodeWithTag("account-one-more-note")
            if (plan != "free" && plan != "go") {
                note.assertDoesNotExist()
                rule.onNodeWithTag("account-row-$CHATGPT_ACCOUNTS-default").assertExists()
                continue
            }
            note.performScrollTo().assertTextEquals(text("accounts.oneMore.note"))
            scrollAndTap("account-one-more-button-$CHATGPT_ACCOUNTS-default")
            assertEquals(plan, """{"provider":"$CHATGPT_ACCOUNTS","slotId":"default","oneMore":true}""", starts().last())
            rule.onNodeWithTag("account-one-more-note").assertDoesNotExist()
            scrollAndTap("account-login-cancel")
            pollOnce()
            rule.onNodeWithTag("account-one-more-note").assertExists()
            scrollAndTap("account-one-more-button-$CHATGPT_ACCOUNTS-default")
            finishSignIn()
            rule.onNodeWithTag("account-one-more-note").assertDoesNotExist()
            rule.onNodeWithTag("account-row-$CHATGPT_ACCOUNTS-login-2").assertExists()
            rule.onNodeWithTag("account-row-$CHATGPT_ACCOUNTS-default").assertDoesNotExist()
        }
    }

    /** Improvement 913: the presses of a removal reach the model through MainActivity, the question outlives a visit to another app, and leaving the screen closes it. */
    @Test
    fun anAccountIsRemovedAfterItsQuestionAndTheLastOneWarns() {
        fake.signedIn(CLAUDE_ACCOUNTS, "default")
        fake.signedIn(CLAUDE_ACCOUNTS, "work")
        launch()
        tap("page-more")
        scrollAndTap("settings-accounts")
        fun removals() = fake.seen.filter { it.route == "POST /api/app/accounts/remove" }.map { it.body }
        scrollAndTap("account-remove-$CLAUDE_ACCOUNTS-work")
        rule.onNodeWithTag("account-remove-consequence").performScrollTo().assertTextEquals(text("accounts.remove.shared"))
        savedInstanceState()
        rule.onNodeWithTag("account-remove-consequence").assertExists()
        scrollAndTap("account-remove-keep")
        rule.onNodeWithTag("account-remove-consequence").assertDoesNotExist()
        assertEquals(emptyList<String>(), removals())

        scrollAndTap("account-remove-$CLAUDE_ACCOUNTS-work")
        scrollAndTap("account-remove-confirm")
        assertEquals(listOf("""{"provider":"$CLAUDE_ACCOUNTS","name":"work"}"""), removals())
        rule.onNodeWithTag("account-row-$CLAUDE_ACCOUNTS-work").assertDoesNotExist()
        rule.onNodeWithTag("account-remove-consequence").assertDoesNotExist()
        rule.onNodeWithTag("account-removal-$CLAUDE_ACCOUNTS-work").performScrollTo().assertTextEquals(text("accounts.removed", "name" to "work"))

        scrollAndTap("account-remove-$CLAUDE_ACCOUNTS-default")
        rule.onNodeWithTag("account-remove-consequence").performScrollTo()
            .assertTextEquals(text("accounts.remove.shared") + " " + text("accounts.remove.last"))
        tap("accounts-close")
        scrollAndTap("settings-accounts")
        rule.onNodeWithTag("account-row-$CLAUDE_ACCOUNTS-default").assertExists()
        rule.onNodeWithTag("account-remove-consequence").assertDoesNotExist()
        rule.onNodeWithTag("account-removal-$CLAUDE_ACCOUNTS-work").assertDoesNotExist()
        assertEquals(1, removals().size)
    }

    /** Bug 966: only the web moves accounts. The gateway says that they moved, and no time passes until the phone shows it. */
    @Test
    fun aMoveOnTheWebChangesTheNumbersOfTheSeenUsageAndOfTheOpenAccountsAtOnce() {
        val claude = fake.provider(CLAUDE_ACCOUNTS)
        for ((name, used) in listOf("a" to 10, "b" to 70, "c" to 40)) {
            fake.signedIn(CLAUDE_ACCOUNTS, name)
            claude.used[name] = used
        }
        launch()
        fun move(vararg names: String) {
            claude.order(*names)
            model.handleEnvelope(parseEnvelope("""{"type":"accounts.updated","conv":"*","data":{}}""")!!)
            settle()
        }
        fun cells() = rule.onAllNodesWithTag("usage-cell").fetchSemanticsNodes().map { it.config[SemanticsProperties.ContentDescription].single() }
        tap("status-toggle")
        assertEquals(listOf("Account 1, 90% left", "Account 2, 30% left", "Account 3, 60% left"), cells())
        move("b", "c", "a")
        assertEquals(listOf("Account 1, 30% left", "Account 2, 60% left", "Account 3, 90% left"), cells())
        tap("page-more")
        scrollAndTap("settings-accounts")
        fun rows() = listOf("a", "b", "c").sortedBy { rule.onNodeWithTag("account-row-$CLAUDE_ACCOUNTS-$it").fetchSemanticsNode().positionInRoot.y }
        assertEquals(listOf("b", "c", "a"), rows())
        move("a", "c", "b")
        assertEquals(listOf("a", "c", "b"), rows())
    }

    @Test
    fun theAttentionEventNamesTheProviderOnTheSettingsEntryAndNeverInTheChat() {
        fake.signedIn(CLAUDE_ACCOUNTS, needsSignIn = true)
        launch()
        fun attention(providers: String) =
            model.handleEnvelope(parseEnvelope("""{"type":"accounts.attention","conv":"*","data":{"providers":[$providers]}}""")!!)
        attention("""{"id":"$CLAUDE_ACCOUNTS","name":"Anthropic Subscription (Claude Pro/Max)","state":"needs_attention"}""")
        settle()
        val notice = accountsNoticeText(AccountsNoticeKind.ATTENTION, listOf(AccountAttention(CLAUDE_ACCOUNTS, "Anthropic Subscription (Claude Pro/Max)")), UiLanguage.EN)
        rule.onNodeWithTag("input").assertIsDisplayed()
        rule.onAllNodes(hasText(notice, substring = true), useUnmergedTree = true).assertCountEquals(0)
        tap("page-more")
        rule.onNodeWithTag("settings-accounts").performScrollTo().assert(hasText(notice, substring = true))
        scrollAndTap("settings-accounts")
        rule.onNodeWithTag("accounts-screen").assertIsDisplayed()
        rule.onNodeWithTag("account-again-$CLAUDE_ACCOUNTS-default").performScrollTo().assertIsDisplayed()

        attention("")
        settle()
        tap("accounts-close")
        rule.onNodeWithTag("settings-accounts").performScrollTo().assert(!hasText(notice, substring = true))
    }
}
