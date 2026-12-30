package dev.zigmini.app

import dev.zigmini.app.ui.AccountEntry
import dev.zigmini.app.ui.AccountsStatus
import dev.zigmini.app.ui.accountLogin
import dev.zigmini.app.ui.accountsStatus
import dev.zigmini.app.ui.answerAccountLogin
import dev.zigmini.app.ui.appAccounts
import dev.zigmini.app.ui.cancelAccountLogin
import dev.zigmini.app.ui.pinAccount
import dev.zigmini.app.ui.removeAccount
import dev.zigmini.app.ui.testAccount
import dev.zigmini.app.ui.AccountCheck
import dev.zigmini.app.ui.saveAccountKey
import dev.zigmini.app.ui.startAccountLogin
import dev.zigmini.core.GatewayApi
import dev.zigmini.core.GatewayException
import dev.zigmini.core.GatewayJson
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Protocol
import okhttp3.Response
import okhttp3.ResponseBody.Companion.toResponseBody
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Test

class AccountsApiTest {
    private val fake = AccountsFakeGateway("device.fixture")
    private val api = fake.api()
    private val clients = mutableListOf<OkHttpClient>()

    @After
    fun close() {
        fake.close()
        for (client in clients) client.dispatcher.executorService.shutdownNow()
    }

    private fun json(text: String) = GatewayJson.parseToJsonElement(text)

    private fun refusal(call: () -> Any?): Pair<Int, String> =
        assertThrows(GatewayException::class.java) { call() }.let { it.status to it.error }

    private fun answering(status: Int, body: String): GatewayApi {
        val client = OkHttpClient.Builder().addInterceptor { chain ->
            Response.Builder().request(chain.request()).protocol(Protocol.HTTP_1_1).code(status).message("fixture")
                .body(body.toResponseBody("application/json".toMediaType())).build()
        }.build()
        clients += client
        return GatewayApi(ACCOUNTS_FAKE_BASE, { null }, "zigmini-android/test", client)
    }

    @Test
    fun theListingAndTheStatusAreReadWithTheDeviceCredential() {
        fake.signedIn(CLAUDE_ACCOUNTS)
        val listing = api.appAccounts(fake.auth)
        assertEquals(listOf(CLAUDE_ACCOUNTS, CHATGPT_ACCOUNTS, "zgw-fake-oauth", "github-copilot", "zgw-fake-key", "xai"), listing?.providers?.map { it.id })
        assertEquals(listOf(AccountEntry("default", false, true, false, true, canRemove = true)), listing?.providers?.first()?.accounts)
        assertEquals(true, listing?.keyAllowed)
        assertNull(listing?.login)
        val states = listOf(CHATGPT_ACCOUNTS, "zgw-fake-oauth", "github-copilot", "zgw-fake-key", "xai").associateWith { "none" } + (CLAUDE_ACCOUNTS to "ok")
        assertEquals(AccountsStatus(ready = true, unsupported = false, states), api.accountsStatus(fake.auth))
        assertNull("no sign-in runs", api.accountLogin(fake.auth))
        assertEquals(listOf("GET /api/app/accounts", "GET /api/accounts/status", "GET /api/app/accounts/login"), fake.routes())
        assertTrue(fake.seen.all { it.auth == "Bearer device.fixture" })
    }

    @Test
    fun anOlderGatewayWithoutTheRoutesAnswersNothingInsteadOfAnError() {
        fake.olderGatewayWithoutAccounts = true
        assertNull(api.appAccounts(fake.auth))
        assertNull(api.accountsStatus(fake.auth))
    }

    @Test
    fun aRefusedOrMalformedReadIsAnErrorWithTheGatewayCode() {
        assertEquals("a request without the credential", 401 to "device_not_approved", refusal { api.appAccounts(emptyMap()) })
        fake.busy = true
        assertEquals(409 to "accounts_busy", refusal { api.appAccounts(fake.auth) })
        assertEquals(409 to "accounts_busy", refusal { api.accountsStatus(fake.auth) })
        fake.busy = false
        fake.engineUnsupported = true
        assertEquals(502 to "engine_error", refusal { api.appAccounts(fake.auth) })
        assertEquals(AccountsStatus(ready = false, unsupported = true), api.accountsStatus(fake.auth))
        for (body in listOf("{}", "[]", "not json", """{"providers":{}}""")) {
            assertEquals(body, 200 to "malformed_accounts", refusal { answering(200, body).appAccounts(emptyMap()) })
        }
        for (body in listOf("{}", "[]", "not json", """{"ready":"true"}""")) {
            assertEquals(body, 200 to "malformed_accounts_status", refusal { answering(200, body).accountsStatus(emptyMap()) })
        }
        assertEquals("a proxy error page", 502 to "http_502", refusal { answering(502, "<html></html>").appAccounts(emptyMap()) })
    }

    @Test
    fun aSignInIsStartedReadAnsweredAndCancelledOnItsOwnRoutes() {
        assertEquals("starting", api.startAccountLogin(CLAUDE_ACCOUNTS, null, fake.auth)?.phase)
        assertEquals(json("""{"provider":"anthropic-subscription"}"""), json(fake.seen.last().body))
        assertEquals("https://example.com/sign-in/anthropic-subscription?state=1", api.accountLogin(fake.auth)?.url)
        val prompt = api.accountLogin(fake.auth)?.prompt
        assertEquals("input" to "Paste the code from the sign-in page here:", prompt?.method to prompt?.title)
        val dialogId = prompt?.dialogId.orEmpty()
        assertEquals("url", api.answerAccountLogin(dialogId, ACCOUNTS_FAKE_CODE, fake.auth)?.phase)
        assertEquals(json("""{"dialogId":"$dialogId","value":"$ACCOUNTS_FAKE_CODE"}"""), json(fake.seen.last().body))
        assertEquals("done", api.accountLogin(fake.auth)?.phase)
        assertEquals(409 to "prompt_gone", refusal { api.answerAccountLogin(dialogId, ACCOUNTS_FAKE_CODE, fake.auth) })

        assertEquals("starting", api.startAccountLogin(CLAUDE_ACCOUNTS, "default", fake.auth)?.phase)
        assertEquals(json("""{"provider":"anthropic-subscription","slotId":"default"}"""), json(fake.seen.last().body))
        val cancelled = api.cancelAccountLogin(fake.auth)
        assertEquals("failed" to "cancelled", cancelled?.phase to cancelled?.error)
        assertEquals(
            listOf(
                "POST /api/app/accounts/login", "GET /api/app/accounts/login", "GET /api/app/accounts/login",
                "POST /api/app/accounts/login/answer", "GET /api/app/accounts/login", "POST /api/app/accounts/login/answer",
                "POST /api/app/accounts/login", "POST /api/app/accounts/login/cancel",
            ),
            fake.routes(),
        )
        assertTrue(fake.seen.all { it.auth == "Bearer device.fixture" })
        assertTrue("a pasted code never travels in the address", fake.seen.none { ACCOUNTS_FAKE_CODE in it.url })
    }

    @Test
    fun aStartTheGatewayRefusesKeepsItsCode() {
        assertEquals(409 to "device_code_unsupported", refusal { api.startAccountLogin("github-copilot", null, fake.auth) })
        assertEquals(409 to "mac_only_method", refusal { api.startAccountLogin("zgw-fake-oauth", null, fake.auth) })
        fake.loginElsewhere = true
        assertEquals(409 to "login_in_progress", refusal { api.startAccountLogin(CLAUDE_ACCOUNTS, null, fake.auth) })
        fake.busy = true
        assertEquals(409 to "accounts_busy", refusal { api.startAccountLogin(CLAUDE_ACCOUNTS, null, fake.auth) })
    }

    @Test
    fun aKeyGoesOutOnceInTheBodyAndOnlyItsHintComesBack() {
        assertEquals("3a91", api.saveAccountKey("zgw-fake-key", ACCOUNTS_FAKE_KEY, fake.auth))
        val sent = fake.seen.single()
        assertEquals("POST /api/app/accounts/key", sent.route)
        assertEquals(json("""{"provider":"zgw-fake-key","key":"$ACCOUNTS_FAKE_KEY"}"""), json(sent.body))
        assertFalse("a key never travels in the address", ACCOUNTS_FAKE_KEY in sent.url)
        assertEquals("Bearer device.fixture", sent.auth)

        val rejected = assertThrows(GatewayException::class.java) { api.saveAccountKey("zgw-fake-key", "not-the-key", fake.auth) }
        assertEquals(400 to "key_rejected", rejected.status to rejected.error)
        assertFalse("a refusal never repeats the key", "not-the-key" in rejected.message.orEmpty())
        fake.secureLink = false
        assertEquals(409 to "key_needs_secure_link", refusal { api.saveAccountKey("zgw-fake-key", ACCOUNTS_FAKE_KEY, fake.auth) })
    }

    /** Work d682191c: a pin names the account, an unpin sends a JSON null, and a refusal keeps the engine's reason. */
    @Test
    fun aPinNamesTheAccountAnUnpinSendsNullAndARefusalKeepsTheEnginesReason() {
        fake.signedIn(CLAUDE_ACCOUNTS, "work")
        api.pinAccount(CLAUDE_ACCOUNTS, "work", fake.auth)
        assertEquals("POST /api/app/accounts/pin", fake.seen.last().route)
        assertEquals(json("""{"provider":"anthropic-subscription","name":"work"}"""), json(fake.seen.last().body))
        assertEquals(listOf(true), api.appAccounts(fake.auth)?.providers?.first()?.accounts?.map { it.pinned })
        api.pinAccount(CLAUDE_ACCOUNTS, null, fake.auth)
        assertEquals(json("""{"provider":"anthropic-subscription","name":null}"""), json(fake.seen.last().body))
        assertEquals(listOf(false), api.appAccounts(fake.auth)?.providers?.first()?.accounts?.map { it.pinned })
        assertTrue(fake.seen.all { it.auth == "Bearer device.fixture" })

        val unknown = assertThrows(GatewayException::class.java) { api.pinAccount(CLAUDE_ACCOUNTS, "nobody", fake.auth) }
        assertEquals(Triple(502, "engine_error", "account_pin: Provider account not found: nobody"), Triple(unknown.status, unknown.error, unknown.detail))
        val proxy = assertThrows(GatewayException::class.java) { answering(502, "<html></html>").pinAccount(CLAUDE_ACCOUNTS, "work", emptyMap()) }
        assertEquals(Triple(502, "http_502", null), Triple(proxy.status, proxy.error, proxy.detail))
        fake.busy = true
        assertEquals(409 to "accounts_busy", refusal { api.pinAccount(CLAUDE_ACCOUNTS, "work", fake.auth) })
    }

    /** Improvement 903: a test names the account; the outcome and its reason come back, and a refusal or an answer without a result is an error. */
    @Test
    fun aTestNamesTheAccountAndBringsBackItsOutcomeOrTheRefusal() {
        fake.signedIn(CLAUDE_ACCOUNTS, "work")
        fake.signedIn(CHATGPT_ACCOUNTS, "default")
        fake.provider(CLAUDE_ACCOUNTS).tests["work"] = """{"model":"m","outcome":"ok","at":1}"""
        fake.provider(CHATGPT_ACCOUNTS).tests["default"] = """{"model":"m","outcome":"failed","reason":"auth_error","status":401,"at":2}"""
        assertEquals(listOf(true, true), api.appAccounts(fake.auth)?.providers?.take(2)?.map { it.accounts.single().canTest })
        assertEquals(AccountCheck("ok", null), api.testAccount(CLAUDE_ACCOUNTS, "work", fake.auth))
        assertEquals("POST /api/app/accounts/test", fake.seen.last().route)
        assertEquals(json("""{"provider":"anthropic-subscription","name":"work"}"""), json(fake.seen.last().body))
        assertEquals(AccountCheck("failed", "auth_error"), api.testAccount(CHATGPT_ACCOUNTS, "default", fake.auth))
        assertTrue(fake.seen.all { it.auth == "Bearer device.fixture" })

        assertEquals(409 to "test_unsupported", refusal { api.testAccount(CLAUDE_ACCOUNTS, "nobody", fake.auth) })
        fake.provider(CLAUDE_ACCOUNTS).tests["work"] = "null"
        assertEquals(200 to "malformed_account_test", refusal { api.testAccount(CLAUDE_ACCOUNTS, "work", fake.auth) })
        fake.olderGatewayWithoutTestAndRemoval = true
        assertEquals(listOf(false, false), api.appAccounts(fake.auth)?.providers?.take(2)?.map { it.accounts.single().canTest })
    }

    /** Improvement 913: a removal names the account, a refusal keeps the engine's reason, and an older gateway marks no account for it. */
    @Test
    fun aRemovalNamesTheAccountAndARefusalKeepsTheEnginesReason() {
        fake.signedIn(CLAUDE_ACCOUNTS, "work")
        fake.signedIn(CLAUDE_ACCOUNTS, "env-1")
        fake.provider(CLAUDE_ACCOUNTS).fromEnvironment += "env-1"
        fun marked() = api.appAccounts(fake.auth)?.providers?.first()?.accounts?.map { it.name to it.canRemove }
        assertEquals(listOf("work" to true, "env-1" to false), marked())
        api.removeAccount(CLAUDE_ACCOUNTS, "work", fake.auth)
        assertEquals("POST /api/app/accounts/remove", fake.seen.last().route)
        assertEquals(json("""{"provider":"anthropic-subscription","name":"work"}"""), json(fake.seen.last().body))
        assertEquals(listOf("env-1" to false), marked())
        assertTrue(fake.seen.all { it.auth == "Bearer device.fixture" })

        val gone = assertThrows(GatewayException::class.java) { api.removeAccount(CLAUDE_ACCOUNTS, "work", fake.auth) }
        assertEquals(Triple(502, "engine_error", "account_remove: Provider account not found: work"), Triple(gone.status, gone.error, gone.detail))
        val proxy = assertThrows(GatewayException::class.java) { answering(502, "<html></html>").removeAccount(CLAUDE_ACCOUNTS, "work", emptyMap()) }
        assertEquals(Triple(502, "http_502", null), Triple(proxy.status, proxy.error, proxy.detail))
        fake.busy = true
        assertEquals(409 to "accounts_busy", refusal { api.removeAccount(CLAUDE_ACCOUNTS, "env-1", fake.auth) })
        fake.busy = false
        fake.signedIn(CLAUDE_ACCOUNTS, "work")
        fake.olderGatewayWithoutTestAndRemoval = true
        assertEquals(listOf("env-1" to false, "work" to false), marked())
        assertEquals(404 to "not_found", refusal { api.removeAccount(CLAUDE_ACCOUNTS, "work", fake.auth) })
    }
}
