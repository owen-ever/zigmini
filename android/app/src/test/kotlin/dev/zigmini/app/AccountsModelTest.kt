package dev.zigmini.app

import android.app.Application
import android.content.Intent
import android.os.Looper
import androidx.lifecycle.ViewModelStore
import dev.zigmini.app.ui.AccountAttention
import dev.zigmini.app.ui.AccountCheck
import dev.zigmini.app.ui.AccountEntry
import dev.zigmini.app.ui.AccountRemoval
import dev.zigmini.app.ui.AccountRemovalStep
import dev.zigmini.app.ui.AccountTest
import dev.zigmini.app.ui.AccountsNoticeKind
import dev.zigmini.app.ui.AccountsState
import dev.zigmini.app.ui.accountErrorText
import dev.zigmini.app.ui.accountLogin
import dev.zigmini.app.ui.accountsNoticeKind
import dev.zigmini.app.ui.answerAccountLogin
import dev.zigmini.app.ui.startAccountLogin
import dev.zigmini.core.ChatState
import dev.zigmini.core.Envelope
import dev.zigmini.core.GatewayEntry
import dev.zigmini.core.GatewayList
import dev.zigmini.core.GatewaySocket
import dev.zigmini.core.UiLanguage
import dev.zigmini.core.parseEnvelope
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.Dispatchers
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import java.io.IOException
import java.time.Duration

/**
 * Plan web-onboarding-login todo 9: the real [AppModel] against [AccountsFakeGateway]. Every accounts call goes through the
 * app's own HTTP functions; the sign-in is polled on the looper's virtual clock, so no test waits for real time.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class AccountsModelTest {
    private val app: Application = RuntimeEnvironment.getApplication()
    private val models = ViewModelStore()
    private val home = GatewayEntry("a".repeat(32), ACCOUNTS_FAKE_BASE, 1)
    private val office = GatewayEntry("b".repeat(32), "https://office.example.com", 2)
    private val store = GatewayStore(app, testKey).also { it.save(GatewayList(listOf(home, office), home.gatewayId)) }
    private val fake = AccountsFakeGateway()
    private val openedPages = mutableListOf<String>()
    private val frames = mutableListOf<String>()

    @After
    fun close() {
        models.clear()
        fake.close()
    }

    private fun drain() = shadowOf(Looper.getMainLooper()).idle()

    private fun pollOnce() = shadowOf(Looper.getMainLooper()).idleFor(Duration.ofSeconds(1))

    private fun event(type: String, data: String, conv: String = "main"): Envelope =
        parseEnvelope("""{"type":"$type","conv":"$conv","data":$data}""")!!

    private fun chatState() = UiState(
        serverUrl = home.baseUrl, activeGateway = home.gatewayId, gateways = listOf(home, office), screen = Screen.Chat,
        connection = GatewaySocket.State.OPEN, chat = ChatState(omo = "ready"),
    )

    private fun hooks() = fake.hooks(chatState(), sendFrame = { frames += it; true }, openUrl = { openedPages += it })

    private fun connected(hooks: AppModelTestHooks = hooks(), key: String = "model"): AppModel {
        val model = AppModel(app, hooks, store, fake.http, Dispatchers.Unconfined).also { models.put(key, it) }
        model.onSocketState(GatewaySocket.State.OPEN)
        drain()
        return model
    }

    private val AppModel.accounts: AccountsState get() = ui.value.accounts

    private fun notice(model: AppModel): AccountsNoticeKind? =
        model.accounts.let { accountsNoticeKind(it.ready, it.engineUnsupported, it.attention) }

    private fun accountsOf(model: AppModel, provider: String): List<AccountEntry>? =
        model.accounts.listing?.providers?.first { it.id == provider }?.accounts

    private fun loginReads() = fake.count("GET /api/app/accounts/login")

    private fun placesHolding(secret: String, model: AppModel): List<String> =
        placesHoldingSecret(app, secret, model.ui.value) +
            listOfNotNull("gateway settings".takeIf { secret in store.settings(home.gatewayId).all.toString() })

    private fun signInWithCode(model: AppModel, provider: String, account: String?, code: String) {
        model.startAccountLogin(provider, account)
        drain()
        pollOnce()
        pollOnce()
        model.answerAccountLogin(code)
        drain()
        pollOnce()
    }

    @Test
    fun anOlderGatewayHidesAccountsAndIsNotAskedForItsStatus() {
        fake.olderGatewayWithoutAccounts = true
        val model = connected()
        assertEquals(AccountsState(), model.accounts)
        assertNull(notice(model))
        assertEquals(listOf("GET /api/app/accounts"), fake.routes())
    }

    @Test
    fun aGatewayWithoutAUsableAccountShowsTheBannerUntilItIsReadyAndSendingStaysOpen() {
        val model = connected()
        assertTrue(model.accounts.supported)
        assertEquals(6, model.accounts.listing?.providers?.size)
        assertEquals(false, model.accounts.ready)
        assertEquals(AccountsNoticeKind.SIGN_IN, notice(model))
        // Bug 717: a text goes out once the connection's snapshot is there, as every gateway sends one.
        model.receive(event("state.snapshot", "{}", conv = "*"))
        assertTrue("sending is never blocked", model.sendText("hello"))
        assertEquals(1, frames.size)

        fake.signedIn(CLAUDE_ACCOUNTS)
        model.handleEnvelope(event("turn.completed", "{}"))
        drain()
        assertEquals("a finished turn re-reads a gateway that was not ready", true, model.accounts.ready)
        assertNull(notice(model))
        val statusReads = fake.count("GET /api/accounts/status")
        model.handleEnvelope(event("turn.completed", "{}"))
        drain()
        assertEquals("a ready gateway is not asked again after every turn", statusReads, fake.count("GET /api/accounts/status"))
    }

    @Test
    fun aClaudeSignInOpensThePageTakesThePastedCodeAndEndsSignedIn() {
        val model = connected()
        model.openAccounts()
        drain()
        assertTrue(model.accounts.open)
        model.startAccountLogin(CLAUDE_ACCOUNTS, null)
        drain()
        assertEquals("starting", model.accounts.login?.phase)
        assertFalse(model.accounts.busy)
        pollOnce()
        val page = model.accounts.login?.url
        assertEquals("https://example.com/sign-in/anthropic-subscription?state=1", page)
        model.openAccountLoginPage()
        assertEquals(listOf(page), openedPages)
        pollOnce()
        assertEquals("input", model.accounts.login?.prompt?.method)
        model.answerAccountLogin(ACCOUNTS_FAKE_CODE)
        drain()
        assertEquals("url", model.accounts.login?.phase)
        pollOnce()

        assertEquals("done", model.accounts.login?.phase)
        assertEquals(listOf(AccountEntry("default", false, true, false, true, canRemove = true)), accountsOf(model, CLAUDE_ACCOUNTS))
        assertEquals(true, model.accounts.ready)
        assertNull(notice(model))
        assertEquals("the code went out once, in the answer", listOf("POST /api/app/accounts/login/answer"), fake.seen.filter { ACCOUNTS_FAKE_CODE in it.body }.map { it.route })
        assertTrue(fake.seen.none { ACCOUNTS_FAKE_CODE in it.url })
        assertEquals(emptyList<String>(), placesHolding(ACCOUNTS_FAKE_CODE, model))
        val reads = loginReads()
        pollOnce()
        pollOnce()
        assertEquals("an ended sign-in is not polled", reads, loginReads())
        model.closeAccounts()
        assertFalse(model.accounts.open)
        assertNull("closing the screen drops the ended sign-in", model.accounts.login)
    }

    @Test
    fun aWrongCodeEndsTheSignInWithTheGatewaysReasonAndASecondTryWorks() {
        val model = connected()
        signInWithCode(model, CHATGPT_ACCOUNTS, null, "not-the-code")
        val failed = model.accounts.login
        assertEquals(listOf("failed", "login_failed", "The pasted code was not accepted"), listOf(failed?.phase, failed?.error, failed?.message))
        assertEquals(emptyList<String>(), placesHolding("not-the-code", model))
        assertEquals(false, model.accounts.ready)

        signInWithCode(model, CHATGPT_ACCOUNTS, null, ACCOUNTS_FAKE_CODE)
        assertEquals("done", model.accounts.login?.phase)
        assertEquals(true, model.accounts.ready)
    }

    @Test
    fun theAccountNamePromptOfASecondAccountIsAnsweredLikeTheCode() {
        fake.signedIn(CLAUDE_ACCOUNTS)
        fake.asksAccountName = true
        val model = connected()
        model.startAccountLogin(CLAUDE_ACCOUNTS, null)
        drain()
        pollOnce()
        pollOnce()
        val codePrompt = model.accounts.login?.prompt
        model.answerAccountLogin(ACCOUNTS_FAKE_CODE)
        drain()
        pollOnce()
        val namePrompt = model.accounts.login?.prompt
        assertEquals("account-2", namePrompt?.placeholder)
        assertNotEquals(codePrompt?.dialogId, namePrompt?.dialogId)
        model.answerAccountLogin("work")
        drain()
        pollOnce()
        assertEquals("done", model.accounts.login?.phase)
        assertEquals(listOf("default", "work"), accountsOf(model, CLAUDE_ACCOUNTS)?.map { it.name })
    }

    @Test
    fun signingInAgainNamesTheAccountSoTheGatewayReplacesIt() {
        fake.signedIn(CLAUDE_ACCOUNTS, "work", needsSignIn = true)
        val model = connected()
        assertEquals(listOf(AccountEntry("work", true, false, false, true, canRemove = true)), accountsOf(model, CLAUDE_ACCOUNTS))
        assertEquals(false, model.accounts.ready)
        signInWithCode(model, CLAUDE_ACCOUNTS, "work", ACCOUNTS_FAKE_CODE)
        assertTrue(fake.seen.first { it.route == "POST /api/app/accounts/login" }.body.contains("\"slotId\":\"work\""))
        assertEquals(listOf(AccountEntry("work", false, true, false, true, canRemove = true)), accountsOf(model, CLAUDE_ACCOUNTS))
        assertEquals(true, model.accounts.ready)
    }

    /** Work d682191c: pin and unpin go to the gateway, the listing is read again, and a refusal shows the engine's reason. */
    @Test
    fun aPinAndAnUnpinReReadTheListingAndARefusalShowsTheEnginesReason() {
        fake.signedIn(CLAUDE_ACCOUNTS, "default")
        fake.signedIn(CLAUDE_ACCOUNTS, "work")
        val model = connected()
        val reads = fake.count("GET /api/app/accounts")
        model.pinAccount(CLAUDE_ACCOUNTS, "work")
        drain()
        assertEquals(listOf("default" to false, "work" to true), accountsOf(model, CLAUDE_ACCOUNTS)?.map { it.name to it.pinned })
        assertEquals(reads + 1, fake.count("GET /api/app/accounts"))
        assertNull(model.accounts.error)
        assertFalse(model.accounts.busy)
        model.pinAccount(CLAUDE_ACCOUNTS, null)
        drain()
        assertEquals(listOf(false, false), accountsOf(model, CLAUDE_ACCOUNTS)?.map { it.pinned })
        assertEquals(
            listOf("""{"provider":"anthropic-subscription","name":"work"}""", """{"provider":"anthropic-subscription","name":null}"""),
            fake.seen.filter { it.route == "POST /api/app/accounts/pin" }.map { it.body },
        )

        model.pinAccount(CLAUDE_ACCOUNTS, "nobody")
        drain()
        val reason = accountErrorText("engine_error", "account_pin: Provider account not found: nobody", UiLanguage.EN)
        assertEquals(reason, model.accounts.error)
        assertTrue(reason, "Provider account not found: nobody" in reason)
        assertFalse(model.accounts.busy)
        assertEquals("a refused pin reads nothing again", reads + 2, fake.count("GET /api/app/accounts"))
    }

    @Test
    fun cancelEndsThePhonesOwnSignInAtOnceAndStopsAskingForIt() {
        val model = connected()
        model.startAccountLogin(CLAUDE_ACCOUNTS, null)
        drain()
        pollOnce()
        model.cancelAccountLogin()
        drain()
        assertNull(model.accounts.login)
        assertNull(model.accounts.error)
        assertEquals(1, fake.count("POST /api/app/accounts/login/cancel"))
        val reads = loginReads()
        pollOnce()
        pollOnce()
        assertEquals(reads, loginReads())
        model.loadAccounts()
        drain()
        assertNull("the cancelled sign-in the gateway still remembers stays hidden", model.accounts.login)
    }

    @Test
    fun aKeyIsSentOnceAndOnlyItsHintIsKept() {
        val model = connected()
        model.saveAccountKey("zgw-fake-key", ACCOUNTS_FAKE_KEY)
        drain()
        assertEquals("zgw-fake-key", model.accounts.savedKey)
        val row = model.accounts.listing?.providers?.first { it.id == "zgw-fake-key" }
        assertEquals(true to "3a91", row?.configured to row?.keyHint)
        assertEquals(true, model.accounts.ready)
        assertEquals(listOf("POST /api/app/accounts/key"), fake.seen.filter { ACCOUNTS_FAKE_KEY in it.body }.map { it.route })
        assertEquals(emptyList<String>(), placesHolding(ACCOUNTS_FAKE_KEY, model))
    }

    @Test
    fun aRejectedKeyAndAPlainWifiLinkSayWhyAndKeepNothing() {
        val model = connected()
        model.saveAccountKey("zgw-fake-key", "not-the-key")
        drain()
        assertEquals(accountErrorText("key_rejected", null, UiLanguage.EN), model.accounts.error)
        assertNull(model.accounts.savedKey)
        assertFalse(model.accounts.busy)
        assertEquals(emptyList<String>(), placesHolding("not-the-key", model))

        fake.secureLink = false
        model.saveAccountKey("zgw-fake-key", ACCOUNTS_FAKE_KEY)
        drain()
        assertEquals(accountErrorText("key_needs_secure_link", null, UiLanguage.EN), model.accounts.error)
        assertEquals(emptyList<String>(), placesHolding(ACCOUNTS_FAKE_KEY, model))
        model.loadAccounts()
        drain()
        assertEquals(false, model.accounts.listing?.keyAllowed)
    }

    @Test
    fun aStartTheGatewayRefusesSaysWhyAndStartsNoSignIn() {
        val model = connected()
        for ((provider, code) in listOf("github-copilot" to "device_code_unsupported", "zgw-fake-oauth" to "mac_only_method")) {
            model.startAccountLogin(provider, null)
            drain()
            assertEquals(provider, accountErrorText(code, null, UiLanguage.EN), model.accounts.error)
            assertNull(provider, model.accounts.login)
            assertFalse(provider, model.accounts.busy)
        }
        fake.loginElsewhere = true
        model.startAccountLogin(CLAUDE_ACCOUNTS, null)
        drain()
        assertEquals(accountErrorText("login_in_progress", null, UiLanguage.EN), model.accounts.error)
        pollOnce()
        assertEquals(0, loginReads())
    }

    private fun testsSent() = fake.count("POST /api/app/accounts/test")

    /** Improvement 903: a press sends one request, no second one starts while it runs, and the outcome or the refusal stands on that account. */
    @Test
    fun aTestRunsOnceForAPressAndLeavesItsResultOnTheAccount() {
        fake.signedIn(CLAUDE_ACCOUNTS, "work")
        fake.signedIn(CHATGPT_ACCOUNTS, "default")
        fake.provider(CLAUDE_ACCOUNTS).tests["work"] = """{"outcome":"ok"}"""
        fake.provider(CHATGPT_ACCOUNTS).tests["default"] = """{"outcome":"failed","reason":"auth_error"}"""
        val gate = CompletableDeferred<Unit>()
        val pressed = mutableListOf<String>()
        val real = hooks()
        val model = connected(real.copy(testAccount = { provider, name ->
            pressed += "$provider/$name"
            gate.await()
            real.testAccount(provider, name)
        }))
        model.openAccounts()
        drain()
        assertEquals("no account is tested without a press", emptyList<String>(), pressed)
        val reads = fake.count("GET /api/app/accounts")
        model.testAccount(CLAUDE_ACCOUNTS, "work")
        model.testAccount(CLAUDE_ACCOUNTS, "work")
        model.testAccount(CHATGPT_ACCOUNTS, "default")
        drain()
        assertTrue(model.accounts.busy)
        assertEquals(AccountTest(CLAUDE_ACCOUNTS, "work"), model.accounts.test)
        gate.complete(Unit)
        drain()
        assertEquals(listOf("$CLAUDE_ACCOUNTS/work"), pressed)
        assertEquals(1, testsSent())
        assertEquals(AccountTest(CLAUDE_ACCOUNTS, "work", AccountCheck("ok", null)), model.accounts.test)
        assertFalse(model.accounts.busy)
        assertEquals("a test can change what the engine says of the account", reads + 1, fake.count("GET /api/app/accounts"))

        model.testAccount(CHATGPT_ACCOUNTS, "default")
        drain()
        assertEquals(AccountTest(CHATGPT_ACCOUNTS, "default", AccountCheck("failed", "auth_error")), model.accounts.test)

        model.testAccount(CLAUDE_ACCOUNTS, "nobody")
        drain()
        assertEquals(AccountTest(CLAUDE_ACCOUNTS, "nobody", null, accountErrorText("test_unsupported", null, UiLanguage.EN)), model.accounts.test)
        assertNull("the reason stands on the account, not at the head of the screen", model.accounts.error)
        assertFalse(model.accounts.busy)
        assertEquals(3, testsSent())
    }

    /** Improvement 903: a result belongs to the screen it was asked on; a late one shows nowhere, and the next request takes the old one away. */
    @Test
    fun leavingTheScreenDropsATestAndItsLateResult() {
        fake.signedIn(CLAUDE_ACCOUNTS, "work")
        fake.provider(CLAUDE_ACCOUNTS).tests["work"] = """{"outcome":"ok"}"""
        var gate = CompletableDeferred<Unit>()
        val real = hooks()
        val model = connected(real.copy(testAccount = { provider, name ->
            gate.await()
            real.testAccount(provider, name)
        }))
        for (known in listOf("work", "nobody")) {
            gate = CompletableDeferred()
            model.openAccounts()
            model.testAccount(CLAUDE_ACCOUNTS, known)
            drain()
            assertEquals(AccountTest(CLAUDE_ACCOUNTS, known), model.accounts.test)
            model.closeAccounts()
            assertNull(known, model.accounts.test)
            gate.complete(Unit)
            drain()
            assertNull(known, model.accounts.test)
            assertNull(known, model.accounts.error)
            assertFalse(known, model.accounts.busy)
        }
        model.openAccounts()
        model.testAccount(CLAUDE_ACCOUNTS, "work")
        drain()
        assertEquals(AccountCheck("ok", null), model.accounts.test?.check)
        model.pinAccount(CLAUDE_ACCOUNTS, "work")
        drain()
        assertNull("the next request takes the old result away", model.accounts.test)
        model.testAccount(CLAUDE_ACCOUNTS, "work")
        drain()
        model.closeAccounts()
        assertNull("leaving clears a finished test", model.accounts.test)
    }

    private fun removalsSent() = fake.seen.filter { it.route == "POST /api/app/accounts/remove" }.map { it.body }

    private fun removed(model: AppModel, name: String): AccountRemoval? {
        model.askAccountRemoval(CLAUDE_ACCOUNTS, name)
        model.removeAccount()
        drain()
        return model.accounts.removal
    }

    /** Improvement 913: the question sends nothing; its answer removes that one account, and the list that is read again has the others as they were. */
    @Test
    fun aRemovalAsksFirstAndThenTakesOnlyThatAccount() {
        fake.signedIn(CLAUDE_ACCOUNTS, "default")
        fake.signedIn(CLAUDE_ACCOUNTS, "work")
        fake.signedIn(CHATGPT_ACCOUNTS, "default")
        fake.provider(CLAUDE_ACCOUNTS).tests["work"] = """{"outcome":"ok"}"""
        fake.provider(CLAUDE_ACCOUNTS).pinned = "work"
        val model = connected()
        model.openAccounts()
        drain()
        model.testAccount(CLAUDE_ACCOUNTS, "work")
        drain()
        assertEquals("ok", model.accounts.test?.check?.outcome)
        val others = accountsOf(model, CLAUDE_ACCOUNTS)?.take(1) to accountsOf(model, CHATGPT_ACCOUNTS)

        model.askAccountRemoval(CLAUDE_ACCOUNTS, "default")
        model.askAccountRemoval(CLAUDE_ACCOUNTS, "work")
        assertEquals("one question at a time", AccountRemoval(CLAUDE_ACCOUNTS, "work"), model.accounts.removal)
        model.keepAccount()
        assertNull(model.accounts.removal)
        model.removeAccount()
        drain()
        assertEquals("nothing goes without its question", emptyList<String>(), removalsSent())

        val reads = fake.count("GET /api/app/accounts")
        assertEquals(AccountRemoval(CLAUDE_ACCOUNTS, "work", AccountRemovalStep.REMOVED), removed(model, "work"))
        assertEquals(listOf("""{"provider":"anthropic-subscription","name":"work"}"""), removalsSent())
        assertEquals(others, accountsOf(model, CLAUDE_ACCOUNTS) to accountsOf(model, CHATGPT_ACCOUNTS))
        assertEquals(reads + 1, fake.count("GET /api/app/accounts"))
        assertNull("the test of an account that is gone", model.accounts.test)
        assertNull(model.accounts.error)
        assertFalse(model.accounts.busy)
        model.removeAccount()
        model.keepAccount()
        drain()
        assertEquals("the end is no question", AccountRemovalStep.REMOVED, model.accounts.removal?.step)
        assertEquals(1, removalsSent().size)
        assertEquals("ok", model.accounts.states[CLAUDE_ACCOUNTS])
        assertEquals(AccountRemovalStep.REMOVED, removed(model, "default")?.step)
        assertEquals("what the status says of the provider now", "none", model.accounts.states[CLAUDE_ACCOUNTS])
    }

    /** Improvement 913: a refusal, a lost connection and an account that someone else removed say why on the account, and the list is read again. */
    @Test
    fun aRefusedRemovalSaysWhyAndReadsTheListAgain() {
        fake.signedIn(CLAUDE_ACCOUNTS, "default")
        fake.signedIn(CLAUDE_ACCOUNTS, "work")
        val real = hooks()
        var cut = false
        val model = connected(real.copy(removeAccount = { provider, name ->
            if (cut) throw IOException("connection reset")
            real.removeAccount(provider, name)
        }))
        model.openAccounts()
        drain()
        var reads = fake.count("GET /api/app/accounts")
        fun refused(reason: String?, left: List<String>) {
            val removal = model.accounts.removal
            assertEquals(AccountRemovalStep.REFUSED, removal?.step)
            if (reason != null) assertEquals(reason, removal?.error)
            assertFalse(removal?.error.isNullOrBlank())
            assertEquals("$reason", left, accountsOf(model, CLAUDE_ACCOUNTS)?.map { it.name })
            assertEquals("$reason", ++reads, fake.count("GET /api/app/accounts"))
            assertNull("the reason stands on the account, not at the head of the screen", model.accounts.error)
            assertFalse(model.accounts.busy)
        }
        fake.busy = true
        removed(model, "work")
        refused(accountErrorText("accounts_busy", "fixture accounts_busy", UiLanguage.EN), listOf("default", "work"))
        fake.busy = false
        cut = true
        removed(model, "work")
        refused(null, listOf("default", "work"))
        cut = false
        model.askAccountRemoval(CLAUDE_ACCOUNTS, "work")
        fake.provider(CLAUDE_ACCOUNTS).needsSignInByAccount -= "work"
        model.removeAccount()
        drain()
        refused(accountErrorText("engine_error", "account_remove: Provider account not found: work", UiLanguage.EN), listOf("default"))
        assertEquals(2, removalsSent().size)
    }

    /** Improvement 913: a question and an end belong to the screen they stand on, and the next request or a list without the account takes the question away. */
    @Test
    fun leavingTheScreenClosesTheQuestionAndDropsALateEnd() {
        fake.signedIn(CLAUDE_ACCOUNTS, "default")
        fake.signedIn(CLAUDE_ACCOUNTS, "work")
        var gate = CompletableDeferred<Unit>()
        val real = hooks()
        val model = connected(real.copy(removeAccount = { provider, name ->
            gate.await()
            real.removeAccount(provider, name)
        }))
        for (known in listOf("work", "nobody")) {
            gate = CompletableDeferred()
            model.openAccounts()
            drain()
            model.askAccountRemoval(CLAUDE_ACCOUNTS, known)
            model.closeAccounts()
            assertNull("leaving closes the question", model.accounts.removal)
            model.openAccounts()
            drain()
            assertNull(model.accounts.removal)
            val running = AccountRemoval(CLAUDE_ACCOUNTS, known, AccountRemovalStep.RUNNING)
            assertEquals(running, removed(model, known))
            assertTrue(model.accounts.busy)
            model.askAccountRemoval(CLAUDE_ACCOUNTS, "default")
            model.keepAccount()
            model.removeAccount()
            drain()
            assertEquals("nothing else is asked while it runs", running, model.accounts.removal)
            model.closeAccounts()
            assertNull(known, model.accounts.removal)
            gate.complete(Unit)
            drain()
            assertNull(known, model.accounts.removal)
            assertNull(known, model.accounts.error)
            assertFalse(known, model.accounts.busy)
        }
        assertEquals(2, removalsSent().size)
        assertEquals(listOf("default"), accountsOf(model, CLAUDE_ACCOUNTS)?.map { it.name })
        model.openAccounts()
        drain()
        model.askAccountRemoval(CLAUDE_ACCOUNTS, "default")
        model.pinAccount(CLAUDE_ACCOUNTS, "default")
        drain()
        assertNull("the next request takes the question away", model.accounts.removal)
        model.askAccountRemoval(CLAUDE_ACCOUNTS, "default")
        model.loadAccounts()
        drain()
        assertEquals("a list with the account keeps it", AccountRemoval(CLAUDE_ACCOUNTS, "default"), model.accounts.removal)
        fake.provider(CLAUDE_ACCOUNTS).needsSignInByAccount.clear()
        model.loadAccounts()
        drain()
        assertNull("the account is gone", model.accounts.removal)
    }

    /** Improvement 913: this phone's sign-in again of the account ends before the removal, or it would go on for an account that is gone; one that adds an account stays. */
    @Test
    fun removingAnAccountEndsItsOwnRunningSignInFirst() {
        fake.signedIn(CLAUDE_ACCOUNTS, "default")
        fake.signedIn(CLAUDE_ACCOUNTS, "work", needsSignIn = true)
        val model = connected()
        model.openAccounts()
        model.startAccountLogin(CLAUDE_ACCOUNTS, "work")
        drain()
        pollOnce()
        assertEquals("work", model.accounts.login?.account)
        assertEquals(AccountRemovalStep.REMOVED, removed(model, "work")?.step)
        fun sent() = fake.routes().filter { it.startsWith("POST") }
        assertEquals(listOf("POST /api/app/accounts/login", "POST /api/app/accounts/login/cancel", "POST /api/app/accounts/remove"), sent())
        assertNull(model.accounts.login)
        assertEquals(listOf("default"), accountsOf(model, CLAUDE_ACCOUNTS)?.map { it.name })
        val reads = loginReads()
        pollOnce()
        assertEquals("nobody asks for an ended sign-in", reads, loginReads())

        model.startAccountLogin(CLAUDE_ACCOUNTS, null)
        drain()
        pollOnce()
        assertEquals(AccountRemovalStep.REMOVED, removed(model, "default")?.step)
        assertEquals("url", model.accounts.login?.phase)
        assertEquals(listOf("POST /api/app/accounts/login", "POST /api/app/accounts/remove"), sent().drop(3))
    }

    @Test
    fun oneAccountsRequestRunsAtATime() {
        val gate = CompletableDeferred<Unit>()
        var starts = 0
        val real = hooks()
        val model = connected(real.copy(startAccountLogin = { provider, account ->
            starts += 1
            gate.await()
            real.startAccountLogin(provider, account)
        }))
        model.startAccountLogin(CLAUDE_ACCOUNTS, null)
        drain()
        assertTrue(model.accounts.busy)
        model.startAccountLogin(CHATGPT_ACCOUNTS, null)
        model.saveAccountKey("zgw-fake-key", ACCOUNTS_FAKE_KEY)
        model.cancelAccountLogin()
        drain()
        assertEquals(1, starts)
        assertEquals(emptyList<String>(), fake.routes().filter { it.startsWith("POST") })
        gate.complete(Unit)
        drain()
        assertFalse(model.accounts.busy)
        assertEquals(CLAUDE_ACCOUNTS, model.accounts.login?.provider)
        assertEquals(listOf("POST /api/app/accounts/login"), fake.routes().filter { it.startsWith("POST") })
    }

    @Test
    fun theAttentionNoticeFollowsTheEventAndTheSnapshotAndGoesWithTheConnection() {
        val model = connected()
        val claude = """{"id":"anthropic-subscription","name":"Anthropic Subscription (Claude Pro/Max)","state":"needs_attention"}"""
        model.handleEnvelope(event("accounts.attention", """{"providers":[$claude]}""", conv = "*"))
        drain()
        assertEquals(listOf(AccountAttention(CLAUDE_ACCOUNTS, "Anthropic Subscription (Claude Pro/Max)")), model.accounts.attention)
        assertEquals(AccountsNoticeKind.ATTENTION, notice(model))
        model.handleEnvelope(event("accounts.attention", """{"providers":{}}""", conv = "*"))
        drain()
        assertEquals("a malformed event changes nothing", 1, model.accounts.attention.size)
        model.handleEnvelope(event("accounts.attention", """{"providers":[]}""", conv = "*"))
        drain()
        assertEquals(emptyList<AccountAttention>(), model.accounts.attention)

        model.receive(event("state.snapshot", """{"accountsAttention":{"providers":[$claude]}}""", conv = "*"))
        drain()
        assertEquals(1, model.accounts.attention.size)
        model.receive(event("state.snapshot", "{}", conv = "*"))
        drain()
        assertEquals("a snapshot without the field keeps the notice", 1, model.accounts.attention.size)
        model.onSocketState(GatewaySocket.State.CLOSED)
        assertEquals("the notice belongs to the connection that reported it", emptyList<AccountAttention>(), model.accounts.attention)
    }

    @Test
    fun aSignInStillRunningOnTheGatewayComesBackAfterAnAppRestartAndAnOldEndDoesNot() {
        val phone = fake.api()
        phone.startAccountLogin(CLAUDE_ACCOUNTS, null, fake.auth)
        val model = connected()
        assertEquals("the running sign-in of this phone is shown again", "starting", model.accounts.login?.phase)
        pollOnce()
        assertEquals("url", model.accounts.login?.phase)
        models.clear()

        val dialogId = phone.accountLogin(fake.auth)?.prompt?.dialogId.orEmpty()
        phone.answerAccountLogin(dialogId, ACCOUNTS_FAKE_CODE, fake.auth)
        assertEquals("done", phone.accountLogin(fake.auth)?.phase)
        val restarted = connected(key = "restarted")
        assertNull("an ended sign-in this app never saw running is not shown", restarted.accounts.login)
        assertEquals(true, restarted.accounts.ready)
        pollOnce()
        assertEquals("nothing is polled without a running sign-in", 3, loginReads())
    }

    @Test
    fun aGatewaySwitchDropsTheAccountsStateAndItsPolling() {
        val model = connected()
        model.startAccountLogin(CLAUDE_ACCOUNTS, null)
        drain()
        pollOnce()
        assertEquals("url", model.accounts.login?.phase)
        model.selectGateway(office.gatewayId)
        drain()
        assertEquals(office.gatewayId, model.ui.value.activeGateway)
        assertEquals(AccountsState(), model.accounts)
        val reads = loginReads()
        pollOnce()
        pollOnce()
        assertEquals("the old gateway's sign-in is not polled from the new one", reads, loginReads())
    }

    @Test
    fun anEngineWithoutAccountSupportShowsNoBannerAndSaysSo() {
        fake.engineUnsupported = true
        val model = connected()
        assertTrue(model.accounts.supported)
        assertTrue(model.accounts.engineUnsupported)
        assertNull(model.accounts.listing)
        assertNull("the listing error of an engine that cannot list is not shown beside the reason", model.accounts.readError)
        assertNull(notice(model))
    }

    @Test
    fun aBusyGatewayKeepsWhatWasKnownAndSaysTryAgain() {
        val model = connected()
        val known = model.accounts.listing
        fake.busy = true
        model.loadAccounts()
        drain()
        assertEquals(accountErrorText("accounts_busy", null, UiLanguage.EN), model.accounts.readError)
        assertEquals(known, model.accounts.listing)
        assertTrue(model.accounts.supported)
        assertEquals(false, model.accounts.ready)
        fake.busy = false
        model.loadAccounts()
        drain()
        assertNull(model.accounts.readError)
    }

    @Test
    fun theProductionCallsCarryTheDeviceCredentialAndThePageOpensInTheBrowser() {
        val gateway = AccountsFakeGateway("device.fixture")
        store.secrets(home.gatewayId).save("device.fixture")
        val model = AppModel(app, null, store, gateway.http, Dispatchers.Unconfined).also { models.put("production", it) }
        try {
            drain()
            model.onSocketState(GatewaySocket.State.OPEN)
            drain()
            assertTrue("the listing was read with the credential", model.accounts.supported)
            assertEquals(false, model.accounts.ready)
            model.startAccountLogin(CLAUDE_ACCOUNTS, null)
            drain()
            pollOnce()
            model.openAccountLoginPage()
            val started = shadowOf(app).nextStartedActivity
            assertEquals(Intent.ACTION_VIEW to model.accounts.login?.url, started?.action to started?.dataString)
            pollOnce()
            model.answerAccountLogin(ACCOUNTS_FAKE_CODE)
            drain()
            pollOnce()
            assertEquals("done", model.accounts.login?.phase)
            model.saveAccountKey("zgw-fake-key", ACCOUNTS_FAKE_KEY)
            drain()
            assertEquals("zgw-fake-key", model.accounts.savedKey)
            model.startAccountLogin(CHATGPT_ACCOUNTS, null)
            drain()
            model.cancelAccountLogin()
            drain()

            val accountsRequests = gateway.seen.filter { it.path.startsWith("/api/app/accounts") || it.path == "/api/accounts/status" }
            assertEquals(
                setOf(
                    "GET /api/app/accounts", "GET /api/accounts/status", "POST /api/app/accounts/login", "GET /api/app/accounts/login",
                    "POST /api/app/accounts/login/answer", "POST /api/app/accounts/login/cancel", "POST /api/app/accounts/key",
                ),
                accountsRequests.map { it.route }.toSet(),
            )
            assertEquals(
                "every accounts request carries the device credential", emptyList<String>(),
                accountsRequests.filter { it.auth != "Bearer device.fixture" }.map { it.route },
            )
            assertEquals(emptyList<String>(), placesHolding(ACCOUNTS_FAKE_KEY, model) + placesHolding(ACCOUNTS_FAKE_CODE, model))
        } finally {
            gateway.close()
        }
    }
}
