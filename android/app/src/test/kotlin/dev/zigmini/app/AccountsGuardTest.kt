package dev.zigmini.app

import dev.zigmini.app.ui.AccountAttention
import dev.zigmini.app.ui.AccountEntry
import dev.zigmini.app.ui.AccountLogin
import dev.zigmini.app.ui.AccountLoginStep
import dev.zigmini.app.ui.AccountOffer
import dev.zigmini.app.ui.AccountPrompt
import dev.zigmini.app.ui.AccountProvider
import dev.zigmini.app.ui.AccountProviderState
import dev.zigmini.app.ui.AccountRemoval
import dev.zigmini.app.ui.AccountRemovalStep
import dev.zigmini.app.ui.AccountsListing
import dev.zigmini.app.ui.AccountsNoticeKind
import dev.zigmini.app.ui.AccountsStatus
import dev.zigmini.app.ui.accountErrorKey
import dev.zigmini.app.ui.accountLastUsable
import dev.zigmini.app.ui.accountLoginAfter
import dev.zigmini.app.ui.accountLoginOf
import dev.zigmini.app.ui.accountLoginRunning
import dev.zigmini.app.ui.accountLoginStep
import dev.zigmini.app.ui.accountLoginWithout
import dev.zigmini.app.ui.accountOffer
import dev.zigmini.app.ui.accountPinName
import dev.zigmini.app.ui.AccountCheck
import dev.zigmini.app.ui.accountCheckLine
import dev.zigmini.app.ui.accountCheckOf
import dev.zigmini.app.ui.accountProviderState
import dev.zigmini.app.ui.accountRemovalAfter
import dev.zigmini.app.ui.accountSigningIn
import dev.zigmini.app.ui.accountsAttentionOf
import dev.zigmini.app.ui.accountsListingOf
import dev.zigmini.app.ui.accountsNoticeKind
import dev.zigmini.app.ui.accountsNoticeText
import dev.zigmini.app.ui.accountsStatusOf
import dev.zigmini.core.GatewayJson
import dev.zigmini.core.I18n
import dev.zigmini.core.UiLanguage
import dev.zigmini.core.strings.AccountsStrings
import kotlinx.serialization.json.JsonElement
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.lang.reflect.InvocationTargetException

/** The phone accounts rules of `dev.zigmini.app.ui.AccountsSettingsKt` (plan web-onboarding-login todo 9): the shipped functions or one code mutant. */
internal class AccountRules(
    val listing: (JsonElement?) -> AccountsListing?,
    val status: (JsonElement?) -> AccountsStatus?,
    val attention: (JsonElement?) -> List<AccountAttention>?,
    val login: (JsonElement?) -> AccountLogin?,
    val offer: (String, Boolean, Boolean, Boolean) -> AccountOffer,
    val notice: (Boolean?, Boolean, List<AccountAttention>) -> AccountsNoticeKind?,
    val noticeText: (AccountsNoticeKind, List<AccountAttention>, UiLanguage) -> String,
    val running: (AccountLogin?) -> Boolean,
    val step: (AccountLogin) -> AccountLoginStep,
    val after: (AccountLogin?, AccountLogin?) -> AccountLogin?,
    val state: (AccountProvider) -> AccountProviderState,
    val errorKey: (String?) -> String,
    val pinName: (AccountEntry) -> String?,
    val check: (JsonElement?) -> AccountCheck?,
    val checkLine: (AccountCheck) -> String,
    val last: (List<AccountProvider>, Map<String, String>, String, String) -> Boolean,
    val removalAfter: (AccountRemoval?, List<AccountProvider>) -> AccountRemoval?,
    val signingIn: (AccountLogin?, String, String) -> Boolean,
    val without: (AccountLogin?, String, String) -> AccountLogin?,
)

internal val shippedAccounts = AccountRules(
    ::accountsListingOf, ::accountsStatusOf, ::accountsAttentionOf, ::accountLoginOf, ::accountOffer, ::accountsNoticeKind,
    ::accountsNoticeText, ::accountLoginRunning, ::accountLoginStep, ::accountLoginAfter, ::accountProviderState, ::accountErrorKey,
    ::accountPinName, ::accountCheckOf, ::accountCheckLine, ::accountLastUsable, ::accountRemovalAfter, ::accountSigningIn, ::accountLoginWithout,
)

private fun json(text: String): JsonElement = GatewayJson.parseToJsonElement(text)

private fun providerRow(row: String, rule: AccountRules): AccountProvider? =
    rule.listing(json("""{"providers":[$row],"keyAllowed":false,"login":null}"""))?.providers?.singleOrNull()

private val BARE = AccountProvider("p", "p", "oauth", false, null, false, false, emptyList())

internal fun guardAccountRows(rule: AccountRules) {
    fun accounts(rows: String) = providerRow("""{"id":"p","name":"P","authType":"oauth","configured":true,"accounts":[$rows]}""", rule)?.accounts
    assertEquals(listOf(AccountEntry("default", false, true, false, true)), accounts("""{"name":"default","pinned":false}"""))
    // Work d682191c: only a boolean true is the engine's pin; an environment account and one of the other kind offer no pin.
    assertEquals(listOf(AccountEntry("default", false, true, true, true)), accounts("""{"name":"default","pinned":true,"source":"login"}"""))
    for (pinned in listOf("\"true\"", "1", "null", "[true]")) {
        assertEquals("pinned=$pinned", listOf(AccountEntry("a", false, true, false, true)), accounts("""{"name":"a","pinned":$pinned}"""))
    }
    assertEquals(listOf(AccountEntry("a", false, true, true, false)), accounts("""{"name":"a","pinned":true,"source":"env"}"""))
    for (source in listOf("\"login\"", "\"ENV\"", "\"env \"", "5", "null")) {
        assertEquals("source=$source", listOf(AccountEntry("a", false, true, false, true)), accounts("""{"name":"a","source":$source}"""))
    }
    assertEquals(listOf(AccountEntry("a", false, false, true, false, unused = true)), accounts("""{"name":"a","pinned":true,"unused":true}"""))
    assertEquals(listOf(AccountEntry("a", true, false, false, true)), accounts("""{"name":"a","signedOut":true,"source":"login"}"""))
    val mustSignInAgain = listOf(
        """{"name":"a","signIn":"needs_sign_in"}""", """{"name":"a","signedOut":true}""",
        """{"name":"a","blocked":true,"blockedReason":"auth_error"}""", """{"name":"a","blocked":true,"blockedReason":"disabled"}""",
    )
    for (row in mustSignInAgain) assertEquals(row, listOf(AccountEntry("a", true, false, false, true)), accounts(row))
    val serving = listOf(
        """{"name":"a","signIn":"signed_in"}""", """{"name":"a","signIn":true}""", """{"name":"a","signedOut":false}""",
        """{"name":"a","signedOut":"true"}""", """{"name":"a","signedOut":1}""", """{"name":"a","signedOut":null}""",
        """{"name":"a","signedOut":[true]}""", """{"name":"a","blocked":false,"blockedReason":"auth_error"}""",
        """{"name":"a","blocked":"true","blockedReason":"disabled"}""", """{"name":"a","blockedReason":"disabled"}""",
        """{"name":"a","unused":false}""", """{"name":"a","unused":"true"}""",
    )
    for (row in serving) assertEquals(row, listOf(AccountEntry("a", false, true, false, true)), accounts(row))
    // Bug 609: blocked for a reason the user cannot fix, or of the other credential kind: no sign-in needed, but no request either.
    val waiting = listOf(
        """{"name":"a","blocked":true}""", """{"name":"a","blocked":true,"blockedReason":"rate_limit"}""",
        """{"name":"a","blocked":true,"blockedReason":7}""",
    )
    for (row in waiting) assertEquals(row, listOf(AccountEntry("a", false, false, false, true)), accounts(row))
    assertEquals(listOf(AccountEntry("a", false, false, false, false, unused = true)), accounts("""{"name":"a","unused":true}"""))
    assertEquals(
        "rows without a usable name are dropped", listOf(AccountEntry("b", false, true, false, true)),
        accounts("""{"pinned":true},{"name":""},{"name":5},{"name":null},"x",[1],null,{"name":"b"}"""),
    )
    assertEquals(
        listOf(AccountEntry("a", true, false, false, true), AccountEntry("b", false, true, true, true), AccountEntry("c", true, false, false, false)),
        accounts("""{"name":"a","signedOut":true},{"name":"b","pinned":true},{"name":"c","signIn":"needs_sign_in","source":"env"}"""),
    )
}

/** Improvement 903: only a boolean true of the gateway offers a test, on any kind of account; the app adds no rule of its own. */
internal fun guardCanTest(rule: AccountRules) {
    fun offered(row: String) =
        providerRow("""{"id":"chatgpt-subscription","name":"P","authType":"oauth","configured":true,"accounts":[$row]}""", rule)?.accounts?.single()?.canTest
    assertEquals(true, offered("""{"name":"a","canTest":true}"""))
    assertEquals(true, offered("""{"name":"a","canTest":true,"store":"codex","signIn":"needs_sign_in","unused":true}"""))
    assertEquals("a gateway older than the test", false, offered("""{"name":"a","store":"claude-cli"}"""))
    for (value in listOf("false", "\"true\"", "1", "null", "[true]")) assertEquals(value, false, offered("""{"name":"a","canTest":$value}"""))

    // Improvement 1061: the same for the one more sign-in.
    fun oneMore(row: String) =
        providerRow("""{"id":"chatgpt-subscription","name":"P","authType":"oauth","configured":true,"accounts":[$row]}""", rule)?.accounts?.single()?.oneMore
    assertEquals(true, oneMore("""{"name":"a","oneMoreSignIn":true}"""))
    assertEquals("another mark", false, oneMore("""{"name":"a","canTest":true,"canRemove":true,"unused":true}"""))
    for (value in listOf("false", "\"true\"", "1", "null")) assertEquals(value, false, oneMore("""{"name":"a","oneMoreSignIn":$value}"""))
}

/** Improvement 913: the same for the removal, and neither of the two marks stands for the other. */
internal fun guardCanRemove(rule: AccountRules) {
    fun offered(row: String) =
        providerRow("""{"id":"zgw-fake-oauth","name":"P","authType":"oauth","configured":true,"accounts":[$row]}""", rule)?.accounts?.single()?.let { it.canRemove to it.canTest }
    assertEquals(true to false, offered("""{"name":"a","canRemove":true}"""))
    assertEquals(true to false, offered("""{"name":"a","canRemove":true,"canTest":false,"pinned":true,"signIn":"needs_sign_in","unused":true}"""))
    assertEquals(false to true, offered("""{"name":"a","canRemove":false,"canTest":true}"""))
    assertEquals("a gateway older than the removal", false to true, offered("""{"name":"a","canTest":true}"""))
    for (value in listOf("\"true\"", "1", "null", "[true]")) assertEquals(value, false to false, offered("""{"name":"a","canRemove":$value}"""))
}

/**
 * Improvement 913: the cases of the web's own rule (test/unit/accounts-web.guards.ts, lastUsable) and what the status says of a
 * provider, so the app and the web warn before the same removal.
 */
internal fun guardLastUsable(rule: AccountRules) {
    fun entry(name: String, unused: Boolean = false) = AccountEntry(name, false, true, false, true, unused = unused)
    fun oauth(id: String, vararg accounts: AccountEntry, configured: Boolean = true) =
        AccountProvider(id, id, "oauth", configured, null, false, true, accounts.toList())
    fun key(id: String, configured: Boolean = true) = AccountProvider(id, id, "api_key", configured, "a91", false, false, emptyList())
    val ok = mapOf("claude" to "ok", "chatgpt" to "ok", "key" to "ok")
    val single = listOf(oauth("claude", entry("default")))
    fun last(providers: List<AccountProvider>, states: Map<String, String> = ok, provider: String = "claude", name: String = "default") =
        rule.last(providers, states, provider, name)
    assertTrue("the only account", last(single))
    assertFalse("an account that is not there", last(single, name = "other"))
    assertFalse("the same name at another provider", last(single, provider = "chatgpt"))
    assertFalse("another account of the provider", last(listOf(oauth("claude", entry("default"), entry("work")))))
    val spare = listOf(oauth("claude", entry("default"), entry("spare", unused = true)))
    assertTrue("an unused account answers nothing", last(spare))
    assertFalse("the unused account itself", last(spare, name = "spare"))
    assertFalse("an account of another provider", last(single + oauth("chatgpt", entry("default"))))
    assertFalse("the key of another provider", last(single + key("key")))
    assertFalse("a provider with unused accounts only is usable through its key", last(single + oauth("chatgpt", entry("k", unused = true))))
    assertTrue("a provider that must sign in again", last(single + oauth("chatgpt", entry("default")), ok + ("chatgpt" to "needs_attention")))
    assertTrue("a provider nobody signed in to", last(single + key("key"), ok + ("key" to "none")))
    assertFalse("its own provider can't answer as it is", last(single, mapOf("claude" to "needs_attention")))
    assertTrue("a configured provider the status does not name", last(single, emptyMap()))
    assertFalse("a second one the status does not name", last(single + key("key"), emptyMap()))
    assertTrue("one without a sign-in the status does not name", last(single + key("key", configured = false), emptyMap()))
    // An id with a sign-in row and a key row is one provider, whichever row comes first.
    assertTrue("one provider with two rows", last(listOf(oauth("claude", entry("default")), key("claude"))))
    assertTrue("one provider with two rows", last(listOf(key("claude"), oauth("claude", entry("default")))))
    assertFalse("only its key", last(listOf(oauth("claude", configured = false), key("claude")), emptyMap()))
    assertFalse("the key row of another provider", last(single + oauth("chatgpt", configured = false) + key("chatgpt"), emptyMap()))
    assertFalse("nothing listed", last(emptyList(), emptyMap()))
}

/** Improvement 913: the question goes with its account or with the gateway's mark; a removal that runs or ended waits for no list. */
internal fun guardRemovalAfter(rule: AccountRules) {
    fun provider(id: String, vararg accounts: Pair<String, Boolean>) = AccountProvider(
        id, id, "oauth", true, null, false, true, accounts.map { (name, canRemove) -> AccountEntry(name, false, true, false, true, canRemove = canRemove) },
    )
    val asking = AccountRemoval("p", "work")
    assertEquals(asking, rule.removalAfter(asking, listOf(provider("p", "work" to true))))
    assertEquals(asking, rule.removalAfter(asking, listOf(provider("q", "work" to false), provider("p", "default" to true, "work" to true, "last" to false))))
    val gone = listOf(
        emptyList(), listOf(provider("p")), listOf(provider("p", "default" to true)), listOf(provider("q", "work" to true)), listOf(provider("p", "work" to false)),
        listOf(provider("p", "work" to false, "default" to true), provider("q", "work" to true)),
    )
    for (providers in gone) assertNull("$providers", rule.removalAfter(asking, providers))
    for (step in AccountRemovalStep.entries - AccountRemovalStep.ASKING) {
        val later = asking.copy(step = step, error = "why".takeIf { step == AccountRemovalStep.REFUSED })
        assertEquals("$step", later, rule.removalAfter(later, emptyList()))
    }
    assertNull(rule.removalAfter(null, listOf(provider("p", "work" to true))))
}

/** Improvement 913: a removal ends the sign-in again of its own account and leaves any other one; an ended one of that provider goes too. */
internal fun guardRemovedAccountsLogin(rule: AccountRules) {
    fun login(phase: String, provider: String = "p", account: String? = "work") = AccountLogin(provider, phase, null, null, null, null, null, account)
    for (phase in listOf("starting", "url", "prompt")) {
        assertTrue(phase, rule.signingIn(login(phase), "p", "work"))
        assertNull(phase, rule.without(login(phase), "p", "work"))
        for (other in listOf(login(phase, account = null), login(phase, account = "default"), login(phase, provider = "q"))) {
            assertFalse("$other", rule.signingIn(other, "p", "work"))
            assertEquals(other, rule.without(other, "p", "work"))
        }
    }
    for (phase in listOf("done", "failed", "interrupted")) {
        for (account in listOf("work", "default", null)) {
            assertFalse("$phase $account", rule.signingIn(login(phase, account = account), "p", "work"))
            assertNull("$phase $account", rule.without(login(phase, account = account), "p", "work"))
        }
        assertEquals(login(phase, provider = "q"), rule.without(login(phase, provider = "q"), "p", "work"))
    }
    assertFalse(rule.signingIn(null, "p", "work"))
    assertNull(rule.without(null, "p", "work"))
}

/** Improvement 903: the result needs its outcome, and reads as on the web: the outcome, then why it failed. */
internal fun guardCheck(rule: AccountRules) {
    assertEquals(AccountCheck("ok", null), rule.check(json("""{"ok":true,"check":{"model":"m","outcome":"ok","at":1}}""")))
    assertEquals(AccountCheck("failed", "timeout"), rule.check(json("""{"ok":true,"check":{"outcome":"failed","reason":"timeout","status":408}}""")))
    assertEquals(AccountCheck("failed", null), rule.check(json("""{"check":{"outcome":"failed","reason":7}}""")))
    for (answer in listOf("""{"ok":true,"check":null}""", """{"ok":true}""", """{"check":{"reason":"timeout"}}""", """{"check":{"outcome":1}}""", """{"check":"ok"}""", "[]")) {
        assertNull(answer, rule.check(json(answer)))
    }
    assertNull(rule.check(null))
    assertEquals("ok", rule.checkLine(AccountCheck("ok", null)))
    assertEquals("failed \u00b7 auth_error", rule.checkLine(AccountCheck("failed", "auth_error")))
}

/** Work d682191c: the pin button of a pinned account unpins (null clears the provider's pin); on any other account it pins that one. */
internal fun guardPinName(rule: AccountRules) {
    for (needsSignIn in listOf(true, false)) for (serves in listOf(true, false)) for (canPin in listOf(true, false)) {
        val at = "needsSignIn=$needsSignIn serves=$serves canPin=$canPin"
        assertNull(at, rule.pinName(AccountEntry("work", needsSignIn, serves, true, canPin)))
        assertEquals(at, "work", rule.pinName(AccountEntry("work", needsSignIn, serves, false, canPin)))
    }
    assertEquals("login-2", rule.pinName(AccountEntry("login-2", false, true, false, true)))
}

internal fun guardProviderRows(rule: AccountRules) {
    assertEquals(
        AccountProvider("claude", "Claude", "oauth", true, null, false, true, listOf(AccountEntry("default", false, true, false, true))),
        providerRow("""{"id":"claude","name":"Claude","authType":"oauth","configured":true,"deviceCodeOnly":false,"phoneSignIn":true,"accounts":[{"name":"default"}]}""", rule),
    )
    assertEquals(
        AccountProvider("key", "Key", "api_key", true, "3a91", true, false, emptyList()),
        providerRow("""{"id":"key","name":"Key","authType":"api_key","configured":true,"keyHint":"3a91","deviceCodeOnly":true,"phoneSignIn":false,"accounts":[]}""", rule),
    )
    assertEquals("a row with only its id and auth type", BARE, providerRow("""{"id":"p","authType":"oauth"}""", rule))
    for (name in listOf("\"\"", "5", "null", "[\"x\"]")) {
        assertEquals("name=$name falls back to the id", "p", providerRow("""{"id":"p","name":$name,"authType":"oauth"}""", rule)?.name)
    }
    for (flag in listOf("configured", "deviceCodeOnly", "phoneSignIn")) {
        for (value in listOf("\"true\"", "1", "null", "[true]", "{}", "false")) {
            assertEquals("$flag=$value", BARE, providerRow("""{"id":"p","authType":"oauth","$flag":$value}""", rule))
        }
        val on = providerRow("""{"id":"p","authType":"oauth","$flag":true}""", rule)
        assertEquals(flag, listOf(flag == "configured", flag == "deviceCodeOnly", flag == "phoneSignIn"), listOf(on?.configured, on?.deviceCodeOnly, on?.phoneSignIn))
    }
    for (hint in listOf("7", "true", "null", "[\"x\"]")) assertNull("keyHint=$hint", providerRow("""{"id":"p","authType":"api_key","keyHint":$hint}""", rule)?.keyHint)
    for (accounts in listOf("null", "{}", "\"x\"", "5")) {
        assertEquals("accounts=$accounts", BARE, providerRow("""{"id":"p","authType":"oauth","accounts":$accounts}""", rule))
    }
    val dropped = listOf(
        """{"authType":"oauth"}""", """{"id":"","authType":"oauth"}""", """{"id":5,"authType":"oauth"}""", """{"id":"p"}""",
        """{"id":"p","authType":5}""", "\"p\"", "null", "[]",
    )
    for (row in dropped) assertNull(row, providerRow(row, rule))
}

internal fun guardListing(rule: AccountRules) {
    val row = """{"id":"p","name":"P","authType":"oauth"}"""
    val provider = AccountProvider("p", "P", "oauth", false, null, false, false, emptyList())
    assertEquals(AccountsListing(listOf(provider), true, null), rule.listing(json("""{"providers":[$row],"keyAllowed":true,"login":null}""")))
    assertEquals(AccountsListing(emptyList(), false, null), rule.listing(json("""{"providers":[]}""")))
    assertEquals(
        "malformed rows are dropped and the order stays", listOf("p", "q"),
        rule.listing(json("""{"providers":[5,$row,null,{"id":"x"},{"id":"q","authType":"api_key"},"s"]}"""))?.providers?.map { it.id },
    )
    for (allowed in listOf("\"true\"", "1", "null", "false", "[true]")) {
        assertEquals("keyAllowed=$allowed", false, rule.listing(json("""{"providers":[],"keyAllowed":$allowed}"""))?.keyAllowed)
    }
    assertEquals(
        AccountLogin("p", "url", "https://example.com/a", null, null, null, null),
        rule.listing(json("""{"providers":[],"login":{"provider":"p","phase":"url","url":"https://example.com/a"}}"""))?.login,
    )
    for (data in listOf("null", "[]", "5", "\"x\"", "{}", """{"providers":{}}""", """{"providers":null}""", """{"keyAllowed":true}""")) {
        assertNull(data, rule.listing(json(data)))
    }
    assertNull(rule.listing(null))
}

internal fun guardLoginView(rule: AccountRules) {
    val full = """{"provider":"p","phase":"prompt","url":"https://example.com/sign-in?state=1","progress":"waiting",""" +
        """"prompt":{"dialogId":"d1","method":"input","title":"Paste the code","message":"m","placeholder":"code","secret":true},"error":"e","message":"why","slotId":"work"}"""
    assertEquals(
        AccountLogin("p", "prompt", "https://example.com/sign-in?state=1", "waiting", AccountPrompt("d1", "input", "Paste the code", "m", "code"), "e", "why", "work"),
        rule.login(json(full)),
    )
    assertNull("only a name is an account", rule.login(json("""{"provider":"p","phase":"url","slotId":5}"""))?.account)
    assertEquals(AccountLogin("p", "starting", null, null, null, null, null), rule.login(json("""{"provider":"p","phase":"starting"}""")))
    val notHttps = listOf(
        "\"http://example.com/a\"", "\"intent://example.com\"", "\"file:///a\"", "\"https://\"", "\"https://exa mple.com\"",
        "\" https://example.com\"", "\"HTTPS://example.com\"", "\"\"", "5", "null",
    )
    for (url in notHttps) {
        val view = rule.login(json("""{"provider":"p","phase":"url","url":$url}"""))
        assertEquals("url=$url keeps the view", "url", view?.phase)
        assertNull("url=$url", view?.url)
    }
    assertEquals("https://example.com/", rule.login(json("""{"provider":"p","phase":"url","url":"https://example.com/"}"""))?.url)
    assertEquals(
        AccountPrompt("d", "select", "", null, null),
        rule.login(json("""{"provider":"p","phase":"prompt","prompt":{"dialogId":"d","method":"select"}}"""))?.prompt,
    )
    val noPrompt = listOf(
        "null", "5", "[]", "\"d\"", """{"method":"input"}""", """{"dialogId":"d"}""", """{"dialogId":5,"method":"input"}""",
        """{"dialogId":"d","method":true}""",
    )
    for (prompt in noPrompt) {
        val view = rule.login(json("""{"provider":"p","phase":"prompt","prompt":$prompt}"""))
        assertEquals("prompt=$prompt keeps the view", "prompt", view?.phase)
        assertNull("prompt=$prompt", view?.prompt)
    }
    for (title in listOf("5", "null", "[]")) {
        val view = rule.login(json("""{"provider":"p","phase":"prompt","prompt":{"dialogId":"d","method":"input","title":$title}}"""))
        assertEquals("title=$title", "", view?.prompt?.title)
    }
    val noView = listOf(
        "null", "[]", "\"p\"", "{}", """{"provider":"p"}""", """{"phase":"url"}""", """{"provider":5,"phase":"url"}""",
        """{"provider":"p","phase":null}""",
    )
    for (data in noView) assertNull(data, rule.login(json(data)))
    assertNull(rule.login(null))
}

internal fun guardStatus(rule: AccountRules) {
    assertEquals(AccountsStatus(true, false), rule.status(json("""{"ready":true,"unsupported":false,"providers":[]}""")))
    assertEquals(AccountsStatus(false, true), rule.status(json("""{"ready":false,"unsupported":true,"providers":[]}""")))
    assertEquals(AccountsStatus(false, false), rule.status(json("""{"ready":false}""")))
    assertEquals(AccountsStatus(true, false), rule.status(json("""{"ready":true,"unsupported":"true"}""")))
    // Improvement 913: the states by which the warning before the last removal counts; a row without its id or its state is left out.
    val states = """[{"id":"a","name":"A","state":"ok"},{"id":"b","state":"needs_attention"},{"id":"c","state":"none"},""" +
        """{"state":"ok"},{"id":5,"state":"ok"},{"id":"d"},{"id":"e","state":true},"x",null,[1],{"id":"f","state":"ok"}]"""
    assertEquals(
        AccountsStatus(true, false, mapOf("a" to "ok", "b" to "needs_attention", "c" to "none", "f" to "ok")), rule.status(json("""{"ready":true,"providers":$states}""")),
    )
    for (rows in listOf("null", "5", "{}", "\"a\"")) assertEquals(rows, AccountsStatus(true, false), rule.status(json("""{"ready":true,"providers":$rows}""")))
    val malformed = listOf(
        "null", "[]", "true", "{}", """{"ready":"true"}""", """{"ready":1}""", """{"ready":null}""", """{"ready":[true]}""",
        """{"unsupported":true}""",
    )
    for (data in malformed) assertNull(data, rule.status(json(data)))
    assertNull(rule.status(null))
}

internal fun guardAttention(rule: AccountRules) {
    assertEquals(
        listOf(AccountAttention("claude", "Claude"), AccountAttention("gpt", "gpt")),
        rule.attention(json("""{"providers":[{"id":"claude","name":"Claude","state":"needs_attention"},{"id":"gpt","state":"needs_attention"}]}""")),
    )
    assertEquals("an empty list clears the notice", emptyList<AccountAttention>(), rule.attention(json("""{"providers":[]}""")))
    val dropped = """5,null,"x",{"name":"N","state":"needs_attention"},{"id":"","state":"needs_attention"},{"id":7,"state":"needs_attention"},""" +
        """{"id":"ok","name":"Ok","state":"ok"},{"id":"none","state":"none"},{"id":"bare"},{"id":"b","state":true}"""
    assertEquals(
        listOf(AccountAttention("keep", "keep")),
        rule.attention(json("""{"providers":[$dropped,{"id":"keep","name":"","state":"needs_attention"}]}""")),
    )
    for (name in listOf("5", "null", "[]")) {
        assertEquals(
            "name=$name", listOf(AccountAttention("p", "p")),
            rule.attention(json("""{"providers":[{"id":"p","name":$name,"state":"needs_attention"}]}""")),
        )
    }
    for (data in listOf("null", "[]", "5", "{}", """{"providers":{}}""", """{"providers":null}""", """{"providers":"x"}""")) {
        assertNull(data, rule.attention(json(data)))
    }
    assertNull(rule.attention(null))
}

internal fun guardOffer(rule: AccountRules) {
    for (phone in listOf(true, false)) for (deviceCode in listOf(true, false)) for (secureLink in listOf(true, false)) {
        val at = "phoneSignIn=$phone deviceCodeOnly=$deviceCode keyAllowed=$secureLink"
        assertEquals("api_key $at", if (secureLink) AccountOffer.KEY else AccountOffer.KEY_NEEDS_SECURE_LINK, rule.offer("api_key", phone, deviceCode, secureLink))
        val signIn = when {
            deviceCode -> AccountOffer.DEVICE_CODE_PLANNED
            phone -> AccountOffer.SIGN_IN
            else -> AccountOffer.MAC_ONLY
        }
        for (type in listOf("oauth", "", "API_KEY", "api_key ")) assertEquals("$type $at", signIn, rule.offer(type, phone, deviceCode, secureLink))
    }
}

internal fun guardNotice(rule: AccountRules) {
    val mustSignInAgain = listOf(AccountAttention("p", "P"))
    for (ready in listOf(true, false, null)) for (engineUnsupported in listOf(true, false)) {
        val at = "ready=$ready engineUnsupported=$engineUnsupported"
        assertEquals("attention $at", AccountsNoticeKind.ATTENTION, rule.notice(ready, engineUnsupported, mustSignInAgain))
        val banner = if (ready == false && !engineUnsupported) AccountsNoticeKind.SIGN_IN else null
        assertEquals(at, banner, rule.notice(ready, engineUnsupported, emptyList()))
    }
}

/** Work c9818246: the text the "Model accounts" entry shows, now the app's only accounts notice. */
internal fun guardNoticeText(rule: AccountRules) {
    val two = listOf(AccountAttention(CLAUDE_ACCOUNTS, "Anthropic Subscription (Claude Pro/Max)"), AccountAttention("zgw-fake-oauth", "Fake OAuth"))
    for (lang in UiLanguage.entries) {
        assertEquals("$lang", I18n.t(AccountsStrings, "accounts.notice.signIn", lang), rule.noticeText(AccountsNoticeKind.SIGN_IN, two, lang))
        assertEquals(
            "$lang", I18n.t(AccountsStrings, "accounts.notice.attention", lang, "names" to "Claude, Fake OAuth"),
            rule.noticeText(AccountsNoticeKind.ATTENTION, two, lang),
        )
    }
    assertEquals(
        I18n.t(AccountsStrings, "accounts.notice.attention", UiLanguage.EN, "names" to "Fake OAuth"),
        rule.noticeText(AccountsNoticeKind.ATTENTION, two.drop(1), UiLanguage.EN),
    )
}

private fun loginAt(provider: String, phase: String, error: String? = null) = AccountLogin(provider, phase, null, null, null, error, null)

internal fun guardLoginRunning(rule: AccountRules) {
    for (phase in listOf("starting", "url", "prompt")) assertTrue(phase, rule.running(loginAt("p", phase)))
    for (phase in listOf("done", "failed", "interrupted", "", "URL", "prompt ", "unknown")) assertFalse(phase, rule.running(loginAt("p", phase)))
    assertFalse(rule.running(null))
}

internal fun guardLoginStep(rule: AccountRules) {
    val page = "https://example.com/a"
    fun at(phase: String, url: String? = null, method: String? = null) =
        AccountLogin("p", phase, url, null, method?.let { AccountPrompt("d", it, "t", null, null) }, null, null)
    assertEquals(AccountLoginStep.STARTING, rule.step(at("starting")))
    assertEquals(AccountLoginStep.STARTING, rule.step(at("url")))
    assertEquals(AccountLoginStep.OPEN_PAGE, rule.step(at("url", url = page)))
    assertEquals(AccountLoginStep.OPEN_PAGE, rule.step(at("starting", url = page)))
    for (method in listOf("input", "editor")) {
        assertEquals(method, AccountLoginStep.PASTE, rule.step(at("prompt", method = method)))
        assertEquals("$method with the page address", AccountLoginStep.PASTE, rule.step(at("prompt", url = page, method = method)))
    }
    for (method in listOf("select", "confirm", "", "INPUT")) assertEquals(method, AccountLoginStep.MAC_ONLY, rule.step(at("prompt", url = page, method = method)))
    assertEquals(AccountLoginStep.DONE, rule.step(at("done", url = page, method = "input")))
    for (phase in listOf("failed", "interrupted", "unknown", "")) {
        assertEquals(phase, AccountLoginStep.FAILED, rule.step(at(phase, url = page, method = "input")))
    }
}

internal fun guardLoginAfter(rule: AccountRules) {
    val running = loginAt("p", "url")
    for (phase in listOf("starting", "url", "prompt")) {
        assertEquals("a running sign-in is always shown ($phase)", loginAt("q", phase), rule.after(null, loginAt("q", phase)))
        assertEquals(loginAt("q", phase), rule.after(running, loginAt("q", phase)))
        assertEquals(loginAt("p", phase), rule.after(loginAt("p", "failed", "login_failed"), loginAt("p", phase)))
    }
    for (ended in listOf(loginAt("p", "done"), loginAt("p", "failed", "login_failed"), loginAt("p", "interrupted", "engine_disconnected"))) {
        assertNull("an ended sign-in this app never saw running stays hidden: $ended", rule.after(null, ended))
        assertEquals("the end of the sign-in this app runs: $ended", ended, rule.after(running, ended))
        assertEquals("an end already shown stays shown: $ended", ended, rule.after(ended, ended))
        assertNull("another provider's end is not this app's: $ended", rule.after(loginAt("q", "url"), ended))
    }
    assertNull("the phone's own cancel leaves nothing to show", rule.after(running, loginAt("p", "failed", "cancelled")))
    assertEquals(
        "only the code cancelled is the phone's own", loginAt("p", "interrupted", "Cancelled"),
        rule.after(running, loginAt("p", "interrupted", "Cancelled")),
    )
    for (phase in listOf("starting", "url", "prompt")) {
        assertEquals("the gateway forgot a running sign-in ($phase)", loginAt("p", "interrupted", "gateway_restarted"), rule.after(loginAt("p", phase), null))
    }
    val again = loginAt("p", "url").copy(account = "work")
    assertEquals("the account it signed in again", "work", rule.after(again, null)?.account)
    for (shown in listOf(loginAt("p", "done"), loginAt("p", "failed", "deadline"), loginAt("p", "interrupted", "x"))) {
        assertNull("$shown", rule.after(shown, null))
    }
    assertNull(rule.after(null, null))
}

internal fun guardProviderState(rule: AccountRules) {
    val serves = AccountEntry("s", false, true, false, true)
    val needs = AccountEntry("n", true, false, false, true)
    val waits = AccountEntry("w", false, false, false, true)
    fun provider(configured: Boolean, vararg accounts: AccountEntry) =
        AccountProvider("p", "P", "oauth", configured, null, false, true, accounts.toList())
    assertEquals(AccountProviderState.NONE, rule.state(provider(false)))
    assertEquals("the gateway counts accounts only for a configured provider", AccountProviderState.NONE, rule.state(provider(false, needs)))
    assertEquals(AccountProviderState.OK, rule.state(provider(true)))
    assertEquals(AccountProviderState.OK, rule.state(provider(true, serves, serves)))
    assertEquals("nobody to sign in again", AccountProviderState.OK, rule.state(provider(true, waits, waits)))
    assertEquals(AccountProviderState.ATTENTION, rule.state(provider(true, needs)))
    assertEquals(AccountProviderState.ATTENTION, rule.state(provider(true, needs, needs)))
    assertEquals("no other account can serve now", AccountProviderState.ATTENTION, rule.state(provider(true, waits, needs)))
    assertEquals("no other account can serve now", AccountProviderState.ATTENTION, rule.state(provider(true, needs, waits)))
    // Bug 609: one account that serves keeps the provider usable, whatever order the gateway lists them in.
    assertEquals(AccountProviderState.OK, rule.state(provider(true, serves, needs)))
    assertEquals(AccountProviderState.OK, rule.state(provider(true, needs, serves)))
    assertEquals(AccountProviderState.OK, rule.state(provider(true, needs, waits, serves)))
}

internal val ACCOUNT_ERROR_CODES = listOf(
    "login_in_progress", "accounts_busy", "device_code_unsupported", "mac_only_method", "key_needs_secure_link", "key_rejected",
    "test_unsupported", "prompt_gone", "deadline", "unsafe_url", "login_failed", "engine_error", "engine_disconnected", "gateway_restarted",
)

internal fun guardErrorKey(rule: AccountRules) {
    for (code in ACCOUNT_ERROR_CODES) assertEquals(code, "accounts.error.$code", rule.errorKey(code))
    for (code in listOf("", "invalid_request", "KEY_REJECTED", "key_rejected ", "other.x", "http_500")) {
        assertEquals(code, "accounts.error.other", rule.errorKey(code))
    }
    assertEquals("accounts.error.other", rule.errorKey(null))
    assertEquals("accounts.error.other", rule.errorKey("other"))
}

internal fun guardAccounts(rule: AccountRules) {
    guardAccountRows(rule)
    guardProviderRows(rule)
    guardListing(rule)
    guardLoginView(rule)
    guardStatus(rule)
    guardAttention(rule)
    guardOffer(rule)
    guardNotice(rule)
    guardNoticeText(rule)
    guardLoginRunning(rule)
    guardLoginStep(rule)
    guardLoginAfter(rule)
    guardProviderState(rule)
    guardErrorKey(rule)
    guardPinName(rule)
    guardCanTest(rule)
    guardCheck(rule)
    guardCanRemove(rule)
    guardLastUsable(rule)
    guardRemovalAfter(rule)
    guardRemovedAccountsLogin(rule)
}

internal const val ACCOUNTS_TARGET = "dev.zigmini.app.ui.AccountsSettingsKt"

internal val ACCOUNT_METHODS = setOf(
    "jsonText", "jsonFlag", "displayName", "httpsAddress", "accountEntryOf", "accountNeedsSignIn", "accountCanPin", "accountProviderOf", "accountPromptOf",
    "accountLoginOf", "accountsListingOf", "accountsStatusOf", "accountsAttentionOf", "accountOffer", "accountsNoticeKind", "accountsNoticeText",
    "accountLoginRunning", "accountLoginStep", "accountLoginAfter", "accountProviderState", "accountErrorKey", "accountPinName",
    "accountCheckOf", "accountCheckLine", "providerStatesOf", "providerIsOk", "accountLastUsable", "accountRemovalAfter", "accountSigningIn", "accountLoginWithout",
)

private fun isAccountMethod(name: String) = name in ACCOUNT_METHODS

/**
 * Mutants left out of the run, each derived from the compiled class with its reason: a `return null` that already returns
 * null, a non-zero constant whose only reader tests it against zero, and a boolean argument pushed out of the 0/1 range
 * (ill-typed bytecode whose outcome depends on where the JVM narrows it). Two sites of the `joinToString$default` call in
 * `accountsNoticeText` (mask 30) are excluded by name, as in EnrollmentGuardTest: the `limit` placeholder (`iconst_0`),
 * whose mask bit makes the default replace it, and the mask flip 30 to 31, which only adds the separator bit, and the
 * default separator is the same ", " (bug 609 work, seeds 13532030128660 and 18195675990493, every candidate run).
 * A recompile that moves either site shows up as a new survivor in the run log.
 */
internal val ACCOUNTS_EQUIVALENT: Map<Regex, String> by lazy {
    mapOf(
        Regex("accountsNoticeText@ICONST_0#1:.*") to "the joinToString limit placeholder, never read (its mask bit selects the default)",
        Regex(Regex.escape("accountsNoticeText@BIPUSH#0:30to31")) to "the joinToString mask gains only the separator bit; the default separator equals the passed \", \"",
    ) +
        nullReturns(ACCOUNTS_TARGET, ::isAccountMethod) + zeroTestedSites(ACCOUNTS_TARGET, ::isAccountMethod) +
        illTypedBooleanArguments(ACCOUNTS_TARGET, ::isAccountMethod)
}

internal object AccountsMutator : CodeMutator(ACCOUNTS_TARGET, ::isAccountMethod, ACCOUNTS_EQUIVALENT) {
    @Suppress("UNCHECKED_CAST")
    fun rules(bytes: ByteArray): AccountRules {
        val methods = load(bytes).declaredMethods.filter { it.name in ACCOUNT_METHODS }.associateBy { it.name }
        fun call(name: String, vararg args: Any?): Any? = try {
            methods.getValue(name).invoke(null, *args)
        } catch (e: InvocationTargetException) {
            throw e.targetException
        }
        return AccountRules(
            { data -> call("accountsListingOf", data) as AccountsListing? },
            { data -> call("accountsStatusOf", data) as AccountsStatus? },
            { data -> call("accountsAttentionOf", data) as List<AccountAttention>? },
            { data -> call("accountLoginOf", data) as AccountLogin? },
            { authType, phoneSignIn, deviceCodeOnly, keyAllowed -> call("accountOffer", authType, phoneSignIn, deviceCodeOnly, keyAllowed) as AccountOffer },
            { ready, engineUnsupported, attention -> call("accountsNoticeKind", ready, engineUnsupported, attention) as AccountsNoticeKind? },
            { kind, attention, lang -> call("accountsNoticeText", kind, attention, lang) as String },
            { login -> call("accountLoginRunning", login) as Boolean },
            { login -> call("accountLoginStep", login) as AccountLoginStep },
            { current, incoming -> call("accountLoginAfter", current, incoming) as AccountLogin? },
            { provider -> call("accountProviderState", provider) as AccountProviderState },
            { code -> call("accountErrorKey", code) as String },
            { account -> call("accountPinName", account) as String? },
            { data -> call("accountCheckOf", data) as AccountCheck? },
            { check -> call("accountCheckLine", check) as String },
            { providers, states, provider, name -> call("accountLastUsable", providers, states, provider, name) as Boolean },
            { removal, providers -> call("accountRemovalAfter", removal, providers) as AccountRemoval? },
            { login, provider, name -> call("accountSigningIn", login, provider, name) as Boolean },
            { login, provider, name -> call("accountLoginWithout", login, provider, name) as AccountLogin? },
        )
    }
}

class AccountsGuardTest {
    @Test fun anAccountMustSignInAgainOnlyByTheGatewaysOwnRule() = guardAccountRows(shippedAccounts)

    @Test fun aProviderRowNeedsItsIdAndAuthTypeAndOnlyTrueSetsAFlag() = guardProviderRows(shippedAccounts)

    @Test fun theListingDropsMalformedRowsAndNeedsItsProviderArray() = guardListing(shippedAccounts)

    @Test fun aSignInViewKeepsOnlyAnHttpsPageAndACompletePrompt() = guardLoginView(shippedAccounts)

    @Test fun theStatusNeedsABooleanReady() = guardStatus(shippedAccounts)

    @Test fun theAttentionNoticeListsOnlyProvidersThatNeedAttention() = guardAttention(shippedAccounts)

    @Test fun aProviderOffersOnlyWhatThePhoneCanFinish() = guardOffer(shippedAccounts)

    @Test fun attentionWinsAndTheBannerNeedsAKnownNotReadyOfACapableEngine() = guardNotice(shippedAccounts)

    @Test fun theEntryNoticeNamesKnownProvidersByTheirShortLabel() = guardNoticeText(shippedAccounts)

    @Test fun onlyStartingUrlAndPromptAreARunningSignIn() = guardLoginRunning(shippedAccounts)

    @Test fun theSignInPanelShowsTheStepTheViewIsAt() = guardLoginStep(shippedAccounts)

    @Test fun anEndedSignInShowsOnlyWhenThisAppSawItRunning() = guardLoginAfter(shippedAccounts)

    @Test fun aProviderStateFollowsTheGatewaysStatusRule() = guardProviderState(shippedAccounts)

    @Test fun aKnownCodeHasItsOwnLineAndAnythingElseTheGenericOne() = guardErrorKey(shippedAccounts)

    @Test fun thePinButtonUnpinsThePinnedAccountAndPinsAnyOther() = guardPinName(shippedAccounts)

    @Test fun onlyTheGatewaysOwnMarkOffersATest() = guardCanTest(shippedAccounts)

    @Test fun aTestResultNeedsItsOutcomeAndReadsAsOnTheWeb() = guardCheck(shippedAccounts)

    @Test fun onlyTheGatewaysOwnMarkOffersARemoval() = guardCanRemove(shippedAccounts)

    @Test fun theLastUsableAccountIsTheOneTheWebWarnsAbout() = guardLastUsable(shippedAccounts)

    @Test fun theQuestionOfARemovalGoesWithItsAccount() = guardRemovalAfter(shippedAccounts)

    @Test fun aRemovalEndsOnlyTheSignInOfItsAccount() = guardRemovedAccountsLogin(shippedAccounts)

    @Test fun theUnmutatedClassLoadedApartPassesEveryGuard() = guardAccounts(AccountsMutator.rules(AccountsMutator.original))
}

class AccountsStringsTest {
    private val placeholder = Regex("""\{(\w+)\}""")

    @Test fun everyKeyHasEnglishAndKoreanWithTheSamePlaceholders() {
        assertEquals(emptyList<String>(), I18n.blankKeys(AccountsStrings))
        for ((key, value) in AccountsStrings) {
            val english = placeholder.findAll(value.first).map { it.groupValues[1] }.toSet()
            val korean = placeholder.findAll(value.second).map { it.groupValues[1] }.toSet()
            assertEquals(key, english, korean)
        }
    }

    @Test fun everyGatewayCodeTheAppExplainsHasItsOwnLine() {
        for (code in ACCOUNT_ERROR_CODES) assertTrue(code, AccountsStrings.containsKey("accounts.error.$code"))
        assertTrue(AccountsStrings.containsKey("accounts.error.other"))
    }
}
