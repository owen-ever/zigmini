package dev.zigmini.app.ui

import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.relocation.BringIntoViewRequester
import androidx.compose.foundation.relocation.bringIntoViewRequester
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.text.selection.DisableSelection
import androidx.compose.material3.Icon
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.collapse
import androidx.compose.ui.semantics.expand
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.zigmini.app.UiState
import dev.zigmini.core.GatewayApi
import dev.zigmini.core.GatewayException
import dev.zigmini.core.GatewayJson
import dev.zigmini.core.GatewaySocket
import dev.zigmini.core.I18n
import dev.zigmini.core.UiLanguage
import dev.zigmini.core.strings.AccountsStrings
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody

/*
 * Plan web-onboarding-login todo 9 (improvement 594): model account state and sign-in on the phone. The gateway owns
 * every value and every limit (src/accounts/api.ts): the app lists `GET /api/app/accounts`, reads the ready state from
 * `GET /api/accounts/status`, and signs in only with the methods the gateway finishes without a browser on the Mac
 * (Claude: a pasted code; ChatGPT: the pasted address the browser ends on). Ordering accounts and removing a key stay on the
 * Mac, and a key is taken only when the gateway says the link is Tailscale or https (plan D6); each limit shows its reason as a
 * help line. Work d682191c (operator request): the phone pins and unpins an account of every provider the listing shows,
 * through the engine's own account_pin (`POST /api/app/accounts/pin`); a refusal shows the engine's reason. Improvement 903
 * (operator request): the phone tests an account with one short request (`POST /api/app/accounts/test`), only when the user
 * presses for it, on every account the gateway marks `canTest`; the app has no rule of its own for which those are. Improvement
 * 913 (operator request): the phone removes an account the gateway marks `canRemove` (`POST /api/app/accounts/remove`), after the
 * web's question under that account.
 * A gateway without these routes answers 404 and the app then shows nothing of this.
 * A key or a pasted code lives only in a plain `remember` of its field until it is sent: never in UiState, in saved
 * instance state, in preferences or in a log.
 *
 * The rule functions below are written without inline helpers or default arguments on purpose: AccountsMutationTest
 * mutates their bytecode, and such helpers compile to constants no input can observe.
 */

const val APP_ACCOUNTS_PATH = "api/app/accounts"
const val ACCOUNTS_STATUS_PATH = "api/accounts/status"

/**
 * [serves]: the engine can route a request to the account now (src/accounts/service.ts accountServes). [pinned]: the engine's
 * stored pin is on this account. [canPin]: the phone offers pin and unpin (accountCanPin). [canTest]: the gateway says this account
 * can be tested; a gateway older than improvement 903 says nothing, and then the phone offers no test. [canRemove]: the same for the
 * removal (improvement 913). [unused]: a sign-in of the kind the engine never picks, which no answer can come from. [oneMore]: the
 * gateway says that GPT answers this account only after one more sign-in (improvement 1061).
 */
data class AccountEntry(
    val name: String, val needsSignIn: Boolean, val serves: Boolean, val pinned: Boolean, val canPin: Boolean, val canTest: Boolean = false,
    val canRemove: Boolean = false, val unused: Boolean = false, val oneMore: Boolean = false,
)

/** One provider row of the listing: the gateway sends one row per auth type, so an id can appear as `oauth` and as `api_key`. */
data class AccountProvider(
    val id: String,
    val name: String,
    val authType: String,
    val configured: Boolean,
    val keyHint: String?,
    val deviceCodeOnly: Boolean,
    val phoneSignIn: Boolean,
    val accounts: List<AccountEntry>,
)

data class AccountPrompt(val dialogId: String, val method: String, val title: String, val message: String?, val placeholder: String?)

data class AccountLogin(
    val provider: String,
    val phase: String,
    val url: String?,
    val progress: String?,
    val prompt: AccountPrompt?,
    val error: String?,
    val message: String?,
    /** The account this signs in again (the gateway's `slotId`); null while it adds one. */
    val account: String? = null,
)

/** What the gateway lets out of one test (src/accounts/api.ts checkView): the engine's outcome, and for a failed one why. */
data class AccountCheck(val outcome: String, val reason: String?)

/** The test the user pressed for on one account: it runs until it has a [check] or the [error] that stopped it. */
data class AccountTest(val provider: String, val name: String, val check: AccountCheck? = null, val error: String? = null)

enum class AccountRemovalStep { ASKING, RUNNING, REMOVED, REFUSED }

/** The removal of one account: the question under it, then the request, then its end; [error] is why a refused one did not happen. */
data class AccountRemoval(
    val provider: String, val name: String, val step: AccountRemovalStep = AccountRemovalStep.ASKING, val error: String? = null,
)

data class AccountsListing(val providers: List<AccountProvider>, val keyAllowed: Boolean, val login: AccountLogin?)

/** [states]: what the gateway calls each provider, by its id: "ok", "needs_attention" or "none". */
data class AccountsStatus(val ready: Boolean, val unsupported: Boolean, val states: Map<String, String> = emptyMap())

data class AccountAttention(val id: String, val name: String)

data class AccountsState(
    val open: Boolean = false,
    val supported: Boolean = false,
    val listing: AccountsListing? = null,
    val ready: Boolean? = null,
    val engineUnsupported: Boolean = false,
    /** The provider states of the last status read ([AccountsStatus.states]). */
    val states: Map<String, String> = emptyMap(),
    val attention: List<AccountAttention> = emptyList(),
    val login: AccountLogin? = null,
    val loading: Boolean = false,
    val busy: Boolean = false,
    val error: String? = null,
    val readError: String? = null,
    val savedKey: String? = null,
    /** The one test on the screen, running or done; the next request and leaving the screen clear it. */
    val test: AccountTest? = null,
    /** The one removal on the screen, from its question to its end; the next request and leaving the screen clear it. */
    val removal: AccountRemoval? = null,
)

enum class AccountOffer { SIGN_IN, KEY, KEY_NEEDS_SECURE_LINK, MAC_ONLY, DEVICE_CODE_PLANNED }

enum class AccountsNoticeKind { ATTENTION, SIGN_IN }

enum class AccountLoginStep { STARTING, OPEN_PAGE, PASTE, MAC_ONLY, DONE, FAILED }

enum class AccountProviderState { OK, ATTENTION, NONE }

private const val ACCOUNT_ERROR_OTHER = "accounts.error.other"
private val HTTPS_ADDRESS = Regex("https://\\S+")

private fun jsonText(obj: JsonObject, key: String): String? {
    val value = obj[key] as? JsonPrimitive ?: return null
    if (!value.isString) return null
    return value.content
}

private fun jsonFlag(obj: JsonObject, key: String): Boolean {
    val value = obj[key] as? JsonPrimitive ?: return false
    if (value.isString) return false
    val flag = value.booleanOrNull ?: return false
    return flag
}

private fun displayName(name: String?, id: String): String {
    if (name == null) return id
    if (name.isEmpty()) return id
    return name
}

/** Only an https address is ever handed to the browser. */
private fun httpsAddress(url: String?): String? {
    if (url == null) return null
    if (!HTTPS_ADDRESS.matches(url)) return null
    return url
}

/** The gateway's rule for an account that must sign in again (src/accounts/service.ts needsAttention). */
private fun accountNeedsSignIn(obj: JsonObject): Boolean {
    if (jsonText(obj, "signIn") == "needs_sign_in") return true
    if (jsonFlag(obj, "signedOut")) return true
    if (!jsonFlag(obj, "blocked")) return false
    val reason = jsonText(obj, "blockedReason")
    if (reason == "auth_error") return true
    return reason == "disabled"
}

/**
 * The web's rule (web/accounts.js accountItem): an environment account belongs to its variable (plan G33), and the engine refuses to
 * pin an account of the other credential kind (`unused`, engine core/credential-accounts.js pinCredentialAccount).
 */
private fun accountCanPin(obj: JsonObject): Boolean {
    if (jsonText(obj, "source") == "env") return false
    return !jsonFlag(obj, "unused")
}

internal fun accountEntryOf(json: JsonElement): AccountEntry? {
    val obj = json as? JsonObject ?: return null
    val name = jsonText(obj, "name") ?: return null
    if (name.isEmpty()) return null
    val needsSignIn = accountNeedsSignIn(obj)
    val serves = !needsSignIn && !jsonFlag(obj, "blocked") && !jsonFlag(obj, "unused")
    return AccountEntry(
        name, needsSignIn, serves, jsonFlag(obj, "pinned"), accountCanPin(obj), jsonFlag(obj, "canTest"), jsonFlag(obj, "canRemove"), jsonFlag(obj, "unused"),
        jsonFlag(obj, "oneMoreSignIn"),
    )
}

/** The result of a test in the gateway's answer to it; null for an answer without one. */
internal fun accountCheckOf(json: JsonElement?): AccountCheck? {
    val obj = json as? JsonObject ?: return null
    val check = obj["check"] as? JsonObject ?: return null
    val outcome = jsonText(check, "outcome") ?: return null
    return AccountCheck(outcome, jsonText(check, "reason"))
}

/** The outcome in the web's words (web/accounts.js test): "ok", or "failed · auth_error". */
internal fun accountCheckLine(check: AccountCheck): String {
    val reason = check.reason ?: return check.outcome
    return check.outcome + " · " + reason
}

/** The `name` of the pin request for [account]: the pinned account is unpinned (null clears the provider's pin), any other is pinned. */
internal fun accountPinName(account: AccountEntry): String? {
    if (account.pinned) return null
    return account.name
}

internal fun accountProviderOf(json: JsonElement): AccountProvider? {
    val obj = json as? JsonObject ?: return null
    val id = jsonText(obj, "id") ?: return null
    if (id.isEmpty()) return null
    val authType = jsonText(obj, "authType") ?: return null
    val accounts = ArrayList<AccountEntry>()
    val rows = obj["accounts"] as? JsonArray
    if (rows != null) {
        for (row in rows) {
            val entry = accountEntryOf(row)
            if (entry != null) accounts.add(entry)
        }
    }
    return AccountProvider(
        id, displayName(jsonText(obj, "name"), id), authType, jsonFlag(obj, "configured"), jsonText(obj, "keyHint"),
        jsonFlag(obj, "deviceCodeOnly"), jsonFlag(obj, "phoneSignIn"), accounts,
    )
}

private fun accountPromptOf(json: JsonElement?): AccountPrompt? {
    val obj = json as? JsonObject ?: return null
    val dialogId = jsonText(obj, "dialogId") ?: return null
    val method = jsonText(obj, "method") ?: return null
    val title = jsonText(obj, "title")
    return AccountPrompt(dialogId, method, if (title == null) "" else title, jsonText(obj, "message"), jsonText(obj, "placeholder"))
}

internal fun accountLoginOf(json: JsonElement?): AccountLogin? {
    val obj = json as? JsonObject ?: return null
    val provider = jsonText(obj, "provider") ?: return null
    val phase = jsonText(obj, "phase") ?: return null
    return AccountLogin(
        provider, phase, httpsAddress(jsonText(obj, "url")), jsonText(obj, "progress"), accountPromptOf(obj["prompt"]),
        jsonText(obj, "error"), jsonText(obj, "message"), jsonText(obj, "slotId"),
    )
}

internal fun accountsListingOf(json: JsonElement?): AccountsListing? {
    val obj = json as? JsonObject ?: return null
    val rows = obj["providers"] as? JsonArray ?: return null
    val providers = ArrayList<AccountProvider>()
    for (row in rows) {
        val provider = accountProviderOf(row)
        if (provider != null) providers.add(provider)
    }
    return AccountsListing(providers, jsonFlag(obj, "keyAllowed"), accountLoginOf(obj["login"]))
}

internal fun accountsStatusOf(json: JsonElement?): AccountsStatus? {
    val obj = json as? JsonObject ?: return null
    val ready = obj["ready"] as? JsonPrimitive ?: return null
    if (ready.isString) return null
    val value = ready.booleanOrNull ?: return null
    return AccountsStatus(value, jsonFlag(obj, "unsupported"), providerStatesOf(obj["providers"]))
}

private fun providerStatesOf(json: JsonElement?): Map<String, String> {
    val states = HashMap<String, String>()
    val rows = json as? JsonArray ?: return states
    for (row in rows) {
        val item = row as? JsonObject ?: continue
        val id = jsonText(item, "id") ?: continue
        val state = jsonText(item, "state") ?: continue
        states[id] = state
    }
    return states
}

/** The data of `accounts.attention`, also `accountsAttention` of the snapshot: an empty list clears the notice; null is malformed. */
internal fun accountsAttentionOf(json: JsonElement?): List<AccountAttention>? {
    val obj = json as? JsonObject ?: return null
    val rows = obj["providers"] as? JsonArray ?: return null
    val providers = ArrayList<AccountAttention>()
    for (row in rows) {
        val item = row as? JsonObject ?: continue
        if (jsonText(item, "state") != "needs_attention") continue
        val id = jsonText(item, "id") ?: continue
        if (id.isEmpty()) continue
        providers.add(AccountAttention(id, displayName(jsonText(item, "name"), id)))
    }
    return providers
}

/**
 * Plan D6: what one provider row offers on the phone. The auth type comes first, because the gateway marks a provider
 * device-code-only by its id, and such a provider can still have an API key row.
 */
internal fun accountOffer(authType: String, phoneSignIn: Boolean, deviceCodeOnly: Boolean, keyAllowed: Boolean): AccountOffer {
    if (authType == "api_key") {
        if (keyAllowed) return AccountOffer.KEY
        return AccountOffer.KEY_NEEDS_SECURE_LINK
    }
    if (deviceCodeOnly) return AccountOffer.DEVICE_CODE_PLANNED
    if (phoneSignIn) return AccountOffer.SIGN_IN
    return AccountOffer.MAC_ONLY
}

/**
 * The one notice of the "Model accounts" entry in settings (IS-5, IS-6): an account that must sign in again comes first;
 * "sign in to a model account" shows only for a known "not ready" of an engine that can sign in. The chat header shows no
 * notice: a fixed row there took screen space while chat still worked (work c9818246).
 */
internal fun accountsNoticeKind(ready: Boolean?, engineUnsupported: Boolean, attention: List<AccountAttention>): AccountsNoticeKind? {
    if (!attention.isEmpty()) return AccountsNoticeKind.ATTENTION
    if (engineUnsupported) return null
    if (ready == null) return null
    if (ready) return null
    return AccountsNoticeKind.SIGN_IN
}

internal fun accountLoginRunning(login: AccountLogin?): Boolean {
    if (login == null) return false
    val phase = login.phase
    if (phase == "starting") return true
    if (phase == "url") return true
    return phase == "prompt"
}

internal fun accountLoginStep(login: AccountLogin): AccountLoginStep {
    if (login.phase == "done") return AccountLoginStep.DONE
    if (!accountLoginRunning(login)) return AccountLoginStep.FAILED
    val prompt = login.prompt
    if (prompt != null) {
        val method = prompt.method
        if (method == "input") return AccountLoginStep.PASTE
        if (method == "editor") return AccountLoginStep.PASTE
        return AccountLoginStep.MAC_ONLY
    }
    if (login.url != null) return AccountLoginStep.OPEN_PAGE
    return AccountLoginStep.STARTING
}

/**
 * The sign-in to show after the gateway answered [incoming] to a read. The gateway keeps this phone's last sign-in, also
 * an ended one, until a new one starts: an ended one is shown only when this app saw it running, and the phone's own
 * cancel shows nothing. A running one the gateway no longer knows ended with a gateway restart.
 */
internal fun accountLoginAfter(current: AccountLogin?, incoming: AccountLogin?): AccountLogin? {
    if (incoming == null) {
        if (current == null) return null
        if (!accountLoginRunning(current)) return null
        return AccountLogin(current.provider, "interrupted", null, null, null, "gateway_restarted", null, current.account)
    }
    if (accountLoginRunning(incoming)) return incoming
    if (current == null) return null
    if (incoming.error == "cancelled") return null
    if (current.provider != incoming.provider) return null
    return incoming
}

/**
 * The gateway's own status rule (src/accounts/service.ts needsAttention): not configured is "none" whatever its accounts say.
 * Bug 609: one account that must sign in again beside one that serves keeps the provider "ok"; only that account's row shows it.
 */
internal fun accountProviderState(provider: AccountProvider): AccountProviderState {
    if (!provider.configured) return AccountProviderState.NONE
    for (account in provider.accounts) {
        if (account.serves) return AccountProviderState.OK
    }
    for (account in provider.accounts) {
        if (account.needsSignIn) return AccountProviderState.ATTENTION
    }
    return AccountProviderState.OK
}

/** The state the status gave the provider [id]; a configured one the status does not name counts as signed in (web/accounts.js providerRows). */
private fun providerIsOk(providers: List<AccountProvider>, states: Map<String, String>, id: String): Boolean {
    val state = states[id]
    if (state != null) return state == "ok"
    for (provider in providers) {
        if (provider.id == id && provider.configured) return true
    }
    return false
}

/**
 * The web's rule (web/accounts.js lastUsable): true when removing the account [name] of [provider] leaves nothing that can answer.
 * Usable are the used accounts of every provider the status calls "ok"; such a provider without an account is usable through its key.
 * An id with two rows (a sign-in and a key) is one provider.
 */
internal fun accountLastUsable(providers: List<AccountProvider>, states: Map<String, String>, provider: String, name: String): Boolean {
    val usable = ArrayList<String>()
    val seen = HashSet<String>()
    for (row in providers) {
        if (!seen.add(row.id)) continue
        if (!providerIsOk(providers, states, row.id)) continue
        val before = usable.size
        for (same in providers) {
            if (same.id != row.id) continue
            for (account in same.accounts) {
                if (!account.unused) usable.add(row.id + "/" + account.name)
            }
        }
        if (usable.size == before) usable.add(row.id + "/")
    }
    if (usable.size != 1) return false
    return usable[0] == provider + "/" + name
}

/** The removal after the list was read again: a question goes when its account is gone or can't be removed any more; the rest stays. */
internal fun accountRemovalAfter(removal: AccountRemoval?, providers: List<AccountProvider>): AccountRemoval? {
    if (removal == null) return null
    if (removal.step != AccountRemovalStep.ASKING) return removal
    for (provider in providers) {
        if (provider.id != removal.provider) continue
        for (account in provider.accounts) {
            if (account.name == removal.name && account.canRemove) return removal
        }
    }
    return null
}

/** Whether [login] signs the account [name] of [provider] in again right now: the removal ends it first, or it would go on for an account that is gone. */
internal fun accountSigningIn(login: AccountLogin?, provider: String, name: String): Boolean {
    if (login == null) return false
    if (!accountLoginRunning(login)) return false
    if (login.provider != provider) return false
    return login.account == name
}

/** The sign-in to show once the account [name] of [provider] is gone: one that still runs for something else stays, that provider's other one goes. */
internal fun accountLoginWithout(login: AccountLogin?, provider: String, name: String): AccountLogin? {
    if (login == null) return null
    if (login.provider != provider) return login
    if (!accountLoginRunning(login)) return null
    if (login.account == name) return null
    return login
}

internal fun accountErrorKey(code: String?): String {
    if (code == null) return ACCOUNT_ERROR_OTHER
    val key = "accounts.error.$code"
    if (AccountsStrings.containsKey(key)) return key
    return ACCOUNT_ERROR_OTHER
}

internal fun accountErrorText(code: String?, detail: String?, lang: UiLanguage): String =
    I18n.t(AccountsStrings, accountErrorKey(code), lang, "code" to code.orEmpty(), "detail" to detail.orEmpty()).trim()

internal fun accountsNoticeText(kind: AccountsNoticeKind, attention: List<AccountAttention>, lang: UiLanguage): String = when (kind) {
    AccountsNoticeKind.ATTENTION ->
        I18n.t(AccountsStrings, "accounts.notice.attention", lang, "names" to attention.joinToString(", ") { PROVIDER_LABELS[it.id] ?: it.name })
    AccountsNoticeKind.SIGN_IN -> I18n.t(AccountsStrings, "accounts.notice.signIn", lang)
}

private val ACCOUNTS_JSON = "application/json".toMediaType()

private fun GatewayApi.accountsCall(path: String, auth: Map<String, String>, body: JsonObject?): Pair<Int, JsonElement?> {
    val builder = Request.Builder().url(base.newBuilder().addPathSegments(path).build()).header("User-Agent", userAgent)
    auth.forEach { (name, value) -> builder.header(name, value) }
    val request = if (body == null) builder.get() else builder.post(body.toString().toRequestBody(ACCOUNTS_JSON))
    return http.newCall(request.build()).execute().use { res ->
        res.code to runCatching { GatewayJson.parseToJsonElement(res.body?.string().orEmpty()) }.getOrNull()
    }
}

/** The gateway's refusal: its code, and its `message` (for `engine_error` the engine's own reason, src/accounts/api.ts failure). */
private fun accountsRefusal(status: Int, json: JsonElement?): GatewayException {
    val obj = json as? JsonObject
    return GatewayException(status, obj?.let { jsonText(it, "error") } ?: "http_$status", obj?.let { jsonText(it, "message") })
}

/** `GET /api/app/accounts`: the listing, or null from a gateway without the accounts routes (404). */
fun GatewayApi.appAccounts(auth: Map<String, String>): AccountsListing? {
    val (status, json) = accountsCall(APP_ACCOUNTS_PATH, auth, null)
    if (status == 404) return null
    if (status !in 200..299) throw accountsRefusal(status, json)
    return accountsListingOf(json) ?: throw GatewayException(status, "malformed_accounts")
}

/** `GET /api/accounts/status`: whether a usable account exists, or null from a gateway without the route (404). */
fun GatewayApi.accountsStatus(auth: Map<String, String>): AccountsStatus? {
    val (status, json) = accountsCall(ACCOUNTS_STATUS_PATH, auth, null)
    if (status == 404) return null
    if (status !in 200..299) throw accountsRefusal(status, json)
    return accountsStatusOf(json) ?: throw GatewayException(status, "malformed_accounts_status")
}

private fun GatewayApi.accountLoginCall(path: String, auth: Map<String, String>, body: JsonObject?): AccountLogin? {
    val (status, json) = accountsCall(path, auth, body)
    if (status !in 200..299) throw accountsRefusal(status, json)
    return accountLoginOf((json as? JsonObject)?.get("login"))
}

/** `POST /api/app/accounts/login`; [account] names an existing account to sign in again, so the gateway replaces it instead of adding one. */
fun GatewayApi.startAccountLogin(provider: String, account: String?, auth: Map<String, String>): AccountLogin? =
    accountLoginCall("$APP_ACCOUNTS_PATH/login", auth, buildJsonObject {
        put("provider", provider)
        if (account != null) put("slotId", account)
    })

/** `POST /api/app/accounts/login` for the one more sign-in of [account]; the gateway starts it only for an account it marks [AccountEntry.oneMore]. */
fun GatewayApi.signInOnceMore(provider: String, account: String, auth: Map<String, String>): AccountLogin? =
    accountLoginCall("$APP_ACCOUNTS_PATH/login", auth, buildJsonObject {
        put("provider", provider)
        put("slotId", account)
        put("oneMore", true)
    })

/** `GET /api/app/accounts/login`: this phone's sign-in now; the gateway picks the phone-safe method itself on this read. */
fun GatewayApi.accountLogin(auth: Map<String, String>): AccountLogin? = accountLoginCall("$APP_ACCOUNTS_PATH/login", auth, null)

fun GatewayApi.answerAccountLogin(dialogId: String, value: String, auth: Map<String, String>): AccountLogin? =
    accountLoginCall("$APP_ACCOUNTS_PATH/login/answer", auth, buildJsonObject {
        put("dialogId", dialogId)
        put("value", value)
    })

fun GatewayApi.cancelAccountLogin(auth: Map<String, String>): AccountLogin? =
    accountLoginCall("$APP_ACCOUNTS_PATH/login/cancel", auth, JsonObject(emptyMap()))

/** `POST /api/app/accounts/pin`: [name] pins that account of [provider]; null clears the provider's pin. */
fun GatewayApi.pinAccount(provider: String, name: String?, auth: Map<String, String>) {
    val (status, json) = accountsCall("$APP_ACCOUNTS_PATH/pin", auth, buildJsonObject {
        put("provider", provider)
        put("name", name)
    })
    if (status !in 200..299) throw accountsRefusal(status, json)
}

/** `POST /api/app/accounts/test`: the engine sends one short request with account [name] of [provider], which uses a little of its allowance. */
fun GatewayApi.testAccount(provider: String, name: String, auth: Map<String, String>): AccountCheck {
    val (status, json) = accountsCall("$APP_ACCOUNTS_PATH/test", auth, buildJsonObject {
        put("provider", provider)
        put("name", name)
    })
    if (status !in 200..299) throw accountsRefusal(status, json)
    return accountCheckOf(json) ?: throw GatewayException(status, "malformed_account_test")
}

/** `POST /api/app/accounts/remove`: the engine removes account [name] of [provider] from its own store. */
fun GatewayApi.removeAccount(provider: String, name: String, auth: Map<String, String>) {
    val (status, json) = accountsCall("$APP_ACCOUNTS_PATH/remove", auth, buildJsonObject {
        put("provider", provider)
        put("name", name)
    })
    if (status !in 200..299) throw accountsRefusal(status, json)
}

/** `POST /api/app/accounts/key`: the gateway checks and stores the key and answers only its hint. */
fun GatewayApi.saveAccountKey(provider: String, key: String, auth: Map<String, String>): String? {
    val (status, json) = accountsCall("$APP_ACCOUNTS_PATH/key", auth, buildJsonObject {
        put("provider", provider)
        put("key", key)
    })
    if (status !in 200..299) throw accountsRefusal(status, json)
    return (json as? JsonObject)?.let { jsonText(it, "keyHint") }
}

/** Whose dot stands before a provider's name: the two subscriptions have their own colour, as in the usage; any other has the grey of an icon. */
enum class ProviderDot { Claude, ChatGpt, Other }

/** The dot of the provider [id]. Written like the rule functions above: MorePagesMutationTest mutates its bytecode. */
internal fun providerDot(id: String): ProviderDot {
    if (id == "anthropic-subscription") return ProviderDot.Claude
    if (id == "chatgpt-subscription") return ProviderDot.ChatGpt
    return ProviderDot.Other
}

@Composable
private fun providerDotColor(id: String): Color = when (providerDot(id)) {
    ProviderDot.Claude -> Zig.claude
    ProviderDot.ChatGpt -> Zig.chatgpt
    ProviderDot.Other -> Zig.icon
}

/**
 * The model accounts screen of More, under the head every such screen has: how the read stands, a section for each
 * provider the phone signs in to, the row that unfolds the others, and what stays on the Mac. Lines divide them, as in the
 * mockup; nothing here is a box around a provider.
 */
@Composable
internal fun AccountsPanel(state: UiState, actions: AppActions) {
    val accounts = state.accounts
    val online = state.connection == GatewaySocket.State.OPEN
    val usable = online && !accounts.busy
    val signingIn = accountLoginRunning(accounts.login)
    var othersOpen by rememberSaveable { mutableStateOf(false) }
    var keyFormFor by rememberSaveable { mutableStateOf<String?>(null) }
    MorePageColumn("accounts-screen") {
        AccountsStatusLines(accounts, online, actions.reloadAccounts)
        val listing = accounts.listing
        if (listing != null && !accounts.engineUnsupported) {
            val signIn = listing.providers.filter { accountOffer(it.authType, it.phoneSignIn, it.deviceCodeOnly, listing.keyAllowed) == AccountOffer.SIGN_IN }
            val others = listing.providers.filter { accountOffer(it.authType, it.phoneSignIn, it.deviceCodeOnly, listing.keyAllowed) != AccountOffer.SIGN_IN }
            for (provider in signIn) {
                ProviderSection(provider, accounts, usable, signingIn, actions)
                MoreLine()
            }
            if (others.isNotEmpty()) {
                Column(Modifier.fillMaxWidth()) {
                    OtherProvidersRow(others.size, othersOpen) { othersOpen = it }
                    Unfolding(othersOpen, gap = 20.dp) {
                        Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(20.dp)) {
                            OtherProviders(others, listing.keyAllowed, usable, keyFormFor, { keyFormFor = it }, accounts, actions)
                        }
                    }
                }
                MoreLine()
            }
        }
        Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            MoreHint(tr(AccountsStrings, "accounts.help.pin"), Modifier.testTag("accounts-help-pin"))
            MoreHint(tr(AccountsStrings, "accounts.help.manage"), Modifier.testTag("accounts-help-manage"))
        }
    }
}

/** How the read of the accounts stands, above the providers. It takes no room while all is well. */
@Composable
private fun AccountsStatusLines(accounts: AccountsState, online: Boolean, reload: () -> Unit) {
    if (online && !accounts.loading && !accounts.engineUnsupported && accounts.readError == null && accounts.error == null) return
    Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        if (!online) {
            Text(tr(AccountsStrings, "accounts.offline"), color = Zig.muted, fontSize = 13.sp, lineHeight = 19.sp, modifier = Modifier.testTag("accounts-offline"))
        }
        if (accounts.loading) {
            Text(
                tr(AccountsStrings, "accounts.loading"), color = Zig.muted, fontSize = 13.sp, lineHeight = 19.sp,
                modifier = Modifier.semantics { liveRegion = LiveRegionMode.Polite }.testTag("accounts-loading"),
            )
        }
        if (accounts.engineUnsupported) {
            Text(tr(AccountsStrings, "accounts.unsupported"), color = Zig.warnInk, fontSize = 13.sp, lineHeight = 19.sp, modifier = Modifier.testTag("accounts-unsupported"))
        }
        accounts.readError?.let {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Text(
                    it, color = Zig.dangerInk, fontSize = 13.sp, lineHeight = 19.sp,
                    modifier = Modifier.weight(1f).semantics { liveRegion = LiveRegionMode.Polite }.testTag("accounts-read-error"),
                )
                PillButton(tr(AccountsStrings, "accounts.refresh"), ButtonKind.Plain, enabled = online, modifier = Modifier.testTag("accounts-refresh"), onClick = reload)
            }
        }
        accounts.error?.let {
            Text(
                it, color = Zig.dangerInk, fontSize = 13.sp, lineHeight = 19.sp,
                modifier = Modifier.semantics { liveRegion = LiveRegionMode.Polite }.testTag("accounts-error"),
            )
        }
    }
}

/** The row that unfolds the providers the phone does not sign in to: how many there are over what they offer, and an arrow that points down while they show. */
@Composable
private fun OtherProvidersRow(count: Int, open: Boolean, setOpen: (Boolean) -> Unit) {
    DisableSelection {
        Row(
            Modifier.fillMaxWidth().heightIn(min = 56.dp).pressable(MORE_ROW_CORNER) { setOpen(!open) }
                .semantics { if (open) collapse { setOpen(false); true } else expand { setOpen(true); true } }
                .padding(vertical = 8.dp).testTag("accounts-other-toggle"),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(14.dp),
        ) {
            MoreRowText(tr(AccountsStrings, "accounts.other", "count" to count.toString()), tr(AccountsStrings, "accounts.other.hint"), null, Modifier.weight(1f))
            Icon(if (open) ZigIcons.ChevronDown else ZigIcons.ChevronRight, contentDescription = null, tint = Zig.icon, modifier = Modifier.size(18.dp))
        }
    }
}

/**
 * A provider the phone signs in to, as in the mockup: its dot and its name with its state, and Sign in or Add account at
 * the end of that line (under it where the line has no room); then its accounts, divided by lines, and the sign-in that runs.
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun ProviderSection(provider: AccountProvider, accounts: AccountsState, usable: Boolean, signingIn: Boolean, actions: AppActions) {
    val label = PROVIDER_LABELS[provider.id] ?: provider.name
    val first = provider.accounts.isEmpty()
    Column(Modifier.fillMaxWidth().testTag("account-provider-${provider.id}"), verticalArrangement = Arrangement.spacedBy(4.dp)) {
        FlowRow(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalArrangement = Arrangement.spacedBy(4.dp)) {
            Row(
                Modifier.align(Alignment.CenterVertically).heightIn(min = 44.dp).padding(end = 10.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                Box(Modifier.size(10.dp).clip(CircleShape).background(providerDotColor(provider.id)))
                Column(Modifier.weight(1f, fill = false)) {
                    Text(
                        label, color = Zig.strong, fontSize = 17.sp, lineHeight = 22.sp, letterSpacing = (-0.3).sp, fontWeight = FontWeight.ExtraBold,
                        maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.semantics { heading() },
                    )
                    if (label != provider.name) Text(provider.name, color = Zig.muted, fontSize = 12.sp, lineHeight = 17.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
                }
                ProviderStateChip(accountProviderState(provider), "account-state-${provider.id}")
            }
            MoreLabelButton(
                tr(AccountsStrings, if (first) "accounts.signIn" else "accounts.addAccount"), if (first) ButtonKind.Main else ButtonKind.Plain,
                Modifier.align(Alignment.CenterVertically).testTag("account-sign-in-${provider.id}"), if (first) null else ZigIcons.Plus,
                enabled = usable && !signingIn,
            ) { actions.startAccountLogin(provider.id, null) }
        }
        provider.accounts.forEachIndexed { index, account ->
            if (index > 0) MoreLine()
            AccountRow(provider.id, index + 1, account, usable, accounts, actions) {
                PillButton(
                    tr(AccountsStrings, "accounts.signInAgain"), if (account.needsSignIn) ButtonKind.Main else ButtonKind.Plain, enabled = usable && !signingIn,
                    modifier = Modifier.testTag("account-again-${provider.id}-${account.name}"),
                ) { actions.startAccountLogin(provider.id, account.name) }
            }
            if (account.oneMore && !signingIn) OneMoreSignIn(provider.id, account.name, usable, actions)
        }
        GoneAccountLine(provider, accounts.removal)
        accounts.login?.let { if (it.provider == provider.id) LoginPanel(it, usable, actions) }
    }
}

/** Improvement 1061: under an account that GPT answers only after one more sign-in, why that is and the one button for it. */
@Composable
private fun OneMoreSignIn(provider: String, account: String, usable: Boolean, actions: AppActions) {
    Column(Modifier.fillMaxWidth().padding(bottom = 12.dp).testTag("account-one-more-$provider-$account"), verticalArrangement = Arrangement.spacedBy(9.dp)) {
        Text(
            tr(AccountsStrings, "accounts.oneMore.note"), color = Zig.strong, fontSize = 13.sp, lineHeight = 19.sp,
            modifier = Modifier.semantics { liveRegion = LiveRegionMode.Polite }.testTag("account-one-more-note"),
        )
        PillButton(
            tr(AccountsStrings, "accounts.oneMore.button"), ButtonKind.Main, enabled = usable,
            modifier = Modifier.testTag("account-one-more-button-$provider-$account"),
        ) { actions.signInOnceMore(provider, account) }
    }
}

/**
 * One account, as in the mockup: its number in the provider's order with what marks it (pinned, must sign in again), its
 * name under them, then its actions, which wrap on a narrow screen, then the question of its removal, how its test went and why
 * it was not removed. [more] puts the provider's own action first (sign in again on a provider the phone signs in to).
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun AccountRow(provider: String, number: Int, account: AccountEntry, usable: Boolean, accounts: AccountsState, actions: AppActions, more: @Composable () -> Unit) {
    val removal = accounts.removal?.takeIf { it.provider == provider && it.name == account.name }
    Column(Modifier.fillMaxWidth().padding(vertical = 10.dp).testTag("account-row-$provider-${account.name}"), verticalArrangement = Arrangement.spacedBy(9.dp)) {
        Column(verticalArrangement = Arrangement.spacedBy(1.dp)) {
            FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                Text(
                    tr(AccountsStrings, "accounts.account", "number" to number.toString()), color = Zig.strong, fontSize = 15.sp, lineHeight = 21.sp,
                    fontWeight = FontWeight.SemiBold, modifier = Modifier.align(Alignment.CenterVertically),
                )
                if (account.pinned) {
                    MoreChip(
                        tr(AccountsStrings, "accounts.pinned"), Zig.accentWash, Zig.accentInk,
                        Modifier.align(Alignment.CenterVertically).testTag("account-pinned-$provider-${account.name}"),
                    )
                }
                if (account.needsSignIn) MoreChip(tr(AccountsStrings, "accounts.state.attention"), Zig.dangerWash, Zig.dangerInk, Modifier.align(Alignment.CenterVertically))
            }
            Text(account.name, color = Zig.muted, fontSize = 12.sp, lineHeight = 17.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
        Column {
            FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                more()
                if (account.canTest) {
                    PillButton(
                        tr(AccountsStrings, "accounts.test"), ButtonKind.Plain, enabled = usable,
                        modifier = Modifier.testTag("account-test-$provider-${account.name}"),
                    ) { actions.testAccount(provider, account.name) }
                }
                if (account.canPin) {
                    PillButton(
                        tr(AccountsStrings, if (account.pinned) "accounts.unpin" else "accounts.pin"), ButtonKind.Plain, enabled = usable,
                        modifier = Modifier.testTag("account-pin-$provider-${account.name}"),
                    ) { actions.pinAccount(provider, accountPinName(account)) }
                }
                if (account.canRemove) {
                    PillButton(
                        tr(AccountsStrings, "accounts.remove"), ButtonKind.Danger, enabled = usable,
                        modifier = Modifier.testTag("account-remove-$provider-${account.name}"),
                    ) { actions.askAccountRemoval(provider, account.name) }
                }
            }
            // It stays while the request runs, so the row moves once: the question folds with the answer.
            val asked = removal?.step == AccountRemovalStep.ASKING || removal?.step == AccountRemovalStep.RUNNING
            Unfolding(asked, gap = 9.dp) { AccountRemovalQuestion(provider, account.name, asked, usable, accounts, actions) }
        }
        accounts.test?.let { if (it.provider == provider && it.name == account.name) AccountTestLine(it) }
        if (removal?.step == AccountRemovalStep.REFUSED) AccountRemovalLine(removal)
    }
}

/**
 * The web's question before a removal (web/accounts.js confirmBox): what goes with the account, and that nothing can answer after the
 * last usable one. Keep takes the focus, and the question comes into view as the web's focus brings it there.
 */
@OptIn(ExperimentalFoundationApi::class)
@Composable
private fun AccountRemovalQuestion(provider: String, name: String, asked: Boolean, usable: Boolean, accounts: AccountsState, actions: AppActions) {
    val shared = tr(AccountsStrings, "accounts.remove.shared")
    val last = accountLastUsable(accounts.listing?.providers.orEmpty(), accounts.states, provider, name)
    val keep = remember { FocusRequester() }
    val place = remember { BringIntoViewRequester() }
    LaunchedEffect(asked) {
        if (!asked) return@LaunchedEffect
        keep.requestFocus()
        place.bringIntoView()
    }
    Box(Modifier.bringIntoViewRequester(place)) {
        RemovalConfirm(
            if (last) shared + " " + tr(AccountsStrings, "accounts.remove.last") else shared, "account-remove",
            tr(AccountsStrings, "accounts.remove"), tr(AccountsStrings, "accounts.keep"), usable, actions.removeAccount, actions.keepAccount,
            Modifier.focusRequester(keep), keepEnabled = !accounts.busy,
        )
    }
}

/** How a removal ended: the account is gone, or why it is still there. */
@Composable
private fun AccountRemovalLine(removal: AccountRemoval) {
    Text(
        removal.error ?: tr(AccountsStrings, "accounts.removed", "name" to removal.name), color = if (removal.error == null) Zig.okInk else Zig.dangerInk,
        fontSize = 13.sp, lineHeight = 19.sp,
        modifier = Modifier.semantics { liveRegion = LiveRegionMode.Polite }.testTag("account-removal-${removal.provider}-${removal.name}"),
    )
}

/** The end of a removal whose account has no row any more: it was removed here, or it was already gone. It stands under the provider's other accounts. */
@Composable
private fun GoneAccountLine(provider: AccountProvider, removal: AccountRemoval?) {
    if (removal == null || removal.provider != provider.id) return
    val gone = removal.step == AccountRemovalStep.REFUSED && provider.accounts.none { it.name == removal.name }
    if (gone || removal.step == AccountRemovalStep.REMOVED) AccountRemovalLine(removal)
}

/** How the test of an account goes, under its actions: it runs, the engine's outcome, or why the test did not run. */
@Composable
private fun AccountTestLine(test: AccountTest) {
    val check = test.check
    val text = when {
        test.error != null -> test.error
        check != null -> tr(AccountsStrings, "accounts.test.result", "name" to test.name, "outcome" to accountCheckLine(check))
        else -> tr(AccountsStrings, "accounts.test.running")
    }
    val ink = when {
        test.error != null -> Zig.dangerInk
        check == null -> Zig.muted
        check.outcome == "ok" -> Zig.okInk
        else -> Zig.dangerInk
    }
    Text(
        text, color = ink, fontSize = 13.sp, lineHeight = 19.sp,
        modifier = Modifier.semantics { liveRegion = LiveRegionMode.Polite }.testTag("account-test-state-${test.provider}-${test.name}"),
    )
}

/** The state of a provider beside its name: signed in, an account to sign in again, or no account yet. */
@Composable
private fun ProviderStateChip(state: AccountProviderState, tag: String) {
    when (state) {
        AccountProviderState.NONE -> MoreChip(tr(AccountsStrings, "accounts.state.none"), Zig.chip, Zig.text, Modifier.testTag(tag))
        AccountProviderState.OK -> MoreChip(tr(AccountsStrings, "accounts.state.ok"), Zig.okWash, Zig.okInk, Modifier.testTag(tag))
        AccountProviderState.ATTENTION -> MoreChip(tr(AccountsStrings, "accounts.state.attention"), Zig.dangerWash, Zig.dangerInk, Modifier.testTag(tag))
    }
}

@Composable
private fun LoginPanel(login: AccountLogin, usable: Boolean, actions: AppActions) {
    val step = accountLoginStep(login)
    Column(
        Modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp)).background(Zig.card).padding(12.dp).testTag("account-login"),
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        when (step) {
            AccountLoginStep.STARTING -> Text(
                tr(AccountsStrings, "accounts.login.starting"), color = Zig.muted, fontSize = 13.sp,
                modifier = Modifier.semantics { liveRegion = LiveRegionMode.Polite }.testTag("account-login-starting"),
            )
            AccountLoginStep.OPEN_PAGE, AccountLoginStep.PASTE -> {
                val help = "accounts.login.help.${login.provider}"
                Text(
                    tr(AccountsStrings, if (help in AccountsStrings) help else "accounts.login.help.other"), color = Zig.text, fontSize = 13.sp,
                    lineHeight = 19.sp, modifier = Modifier.testTag("account-login-help"),
                )
                if (login.url != null) {
                    PillButton(
                        tr(AccountsStrings, "accounts.login.openPage"), ButtonKind.Main,
                        modifier = Modifier.fillMaxWidth().testTag("account-login-open"), onClick = actions.openAccountLoginPage,
                    )
                }
                login.progress?.let { Text(it, color = Zig.muted, fontSize = 12.sp, lineHeight = 17.sp, modifier = Modifier.testTag("account-login-progress")) }
                val prompt = login.prompt
                if (step == AccountLoginStep.PASTE && prompt != null) PasteForm(prompt, usable, actions.answerAccountLogin, actions.cancelAccountLogin)
            }
            AccountLoginStep.MAC_ONLY -> Text(
                tr(AccountsStrings, "accounts.error.mac_only_method"), color = Zig.warnInk, fontSize = 13.sp, lineHeight = 19.sp,
                modifier = Modifier.testTag("account-login-mac-only"),
            )
            AccountLoginStep.DONE -> Text(
                tr(AccountsStrings, "accounts.login.done"), color = Zig.okInk, fontSize = 13.sp,
                modifier = Modifier.semantics { liveRegion = LiveRegionMode.Polite }.testTag("account-login-done"),
            )
            AccountLoginStep.FAILED -> Text(
                accountErrorText(login.error, login.message, LocalUiLanguage.current), color = Zig.dangerInk, fontSize = 13.sp, lineHeight = 19.sp,
                modifier = Modifier.semantics { liveRegion = LiveRegionMode.Polite }.testTag("account-login-error"),
            )
        }
        if (accountLoginRunning(login) && step != AccountLoginStep.PASTE) CancelLoginButton(usable, actions.cancelAccountLogin)
    }
}

@Composable
private fun CancelLoginButton(usable: Boolean, cancel: () -> Unit) {
    PillButton(tr(AccountsStrings, "accounts.login.cancel"), ButtonKind.Plain, enabled = usable, modifier = Modifier.testTag("account-login-cancel"), onClick = cancel)
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun PasteForm(prompt: AccountPrompt, usable: Boolean, answer: (String) -> Unit, cancel: () -> Unit) {
    // Plain remember, not rememberSaveable: a pasted code must not reach the saved instance state. The password keyboard keeps it out of the keyboard's learned words.
    var pasted by remember(prompt.dialogId) { mutableStateOf("") }
    if (prompt.title.isNotBlank()) {
        Text(prompt.title, color = Zig.text, fontSize = 13.sp, lineHeight = 19.sp, modifier = Modifier.testTag("account-login-title"))
    }
    prompt.message?.let { Text(it, color = Zig.muted, fontSize = 12.sp, lineHeight = 17.sp) }
    SecretField {
        OutlinedTextField(
            value = pasted,
            onValueChange = { pasted = it },
            placeholder = { Text(prompt.placeholder ?: tr(AccountsStrings, "accounts.login.field")) },
            singleLine = true,
            colors = fieldColors(),
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password),
            shape = MoreFieldShape,
            modifier = Modifier.fillMaxWidth().testTag("account-login-field"),
        )
    }
    FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
        PillButton(
            tr(AccountsStrings, "accounts.login.submit"), ButtonKind.Main, enabled = usable && pasted.isNotBlank(),
            modifier = Modifier.testTag("account-login-submit"),
        ) {
            val value = pasted.trim()
            pasted = ""
            answer(value)
        }
        CancelLoginButton(usable, cancel)
    }
}

@Composable
private fun OtherProviders(
    providers: List<AccountProvider>,
    keyAllowed: Boolean,
    usable: Boolean,
    keyFormFor: String?,
    openKeyForm: (String?) -> Unit,
    accounts: AccountsState,
    actions: AppActions,
) {
    val keys = providers.filter { it.authType == "api_key" }
    val signIns = providers.filter { it.authType != "api_key" }
    if (keys.isNotEmpty()) {
        Column(Modifier.fillMaxWidth()) {
            MoreGroupTitle(tr(AccountsStrings, "accounts.other.keys"), Modifier.padding(bottom = 8.dp))
            // The rule of the link stands above the rows it limits.
            if (!keyAllowed) MoreHint(tr(AccountsStrings, "accounts.error.key_needs_secure_link"), Modifier.padding(bottom = 4.dp).testTag("accounts-help-key-link"))
            keys.forEachIndexed { index, provider ->
                if (index > 0) MoreLine()
                KeyRow(provider, keyAllowed, usable, accounts.savedKey == provider.id, keyFormFor == provider.id, openKeyForm, actions.saveAccountKey)
            }
        }
    }
    if (signIns.isNotEmpty()) {
        MoreGroup(tr(AccountsStrings, "accounts.other.signIn")) {
            for (provider in signIns) row { OtherSignInRow(provider, keyAllowed, usable, accounts, actions) }
        }
    }
}

/** A provider whose sign-in needs the Mac: its name over why, and its accounts, which the phone still pins, tests and removes. */
@Composable
private fun OtherSignInRow(provider: AccountProvider, keyAllowed: Boolean, usable: Boolean, accounts: AccountsState, actions: AppActions) {
    val planned = accountOffer(provider.authType, provider.phoneSignIn, provider.deviceCodeOnly, keyAllowed) == AccountOffer.DEVICE_CODE_PLANNED
    Column(Modifier.fillMaxWidth().padding(vertical = 8.dp).testTag("account-other-${provider.id}"), verticalArrangement = Arrangement.spacedBy(1.dp)) {
        Text(provider.name, color = Zig.strong, fontSize = 15.sp, lineHeight = 20.sp, fontWeight = FontWeight.SemiBold)
        MoreHint(
            tr(AccountsStrings, if (planned) "accounts.error.device_code_unsupported" else "accounts.error.mac_only_method"),
            Modifier.testTag("account-help-${provider.id}"),
        )
        // Signing in needs the Mac here, but an account signed in there (or in the terminal) is pinned, tested and removed from the phone too.
        provider.accounts.forEachIndexed { index, account -> AccountRow(provider.id, index + 1, account, usable, accounts, actions) {} }
        GoneAccountLine(provider, accounts.removal)
    }
}

@Composable
private fun KeyRow(
    provider: AccountProvider,
    keyAllowed: Boolean,
    usable: Boolean,
    justSaved: Boolean,
    formOpen: Boolean,
    openKeyForm: (String?) -> Unit,
    saveKey: (String, String) -> Unit,
) {
    val hint = provider.keyHint
    val state = when {
        !provider.configured -> tr(AccountsStrings, "accounts.key.none")
        hint == null -> tr(AccountsStrings, "accounts.key.savedNoHint")
        else -> tr(AccountsStrings, "accounts.key.saved", "hint" to hint)
    }
    Column(Modifier.fillMaxWidth().padding(vertical = 8.dp).testTag("account-key-${provider.id}")) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(14.dp)) {
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(1.dp)) {
                Text(provider.name, color = Zig.strong, fontSize = 15.sp, lineHeight = 20.sp, fontWeight = FontWeight.SemiBold)
                MoreHint(state, Modifier.testTag("account-key-state-${provider.id}"))
            }
            if (keyAllowed && !formOpen) {
                PillButton(
                    tr(AccountsStrings, if (provider.configured) "accounts.key.replace" else "accounts.key.enter"), ButtonKind.Plain, enabled = usable,
                    modifier = Modifier.testTag("account-key-open-${provider.id}"),
                ) { openKeyForm(provider.id) }
            }
        }
        Unfolding(keyAllowed && formOpen, gap = 6.dp) {
            Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                KeyForm(usable, close = { openKeyForm(null) }) { key -> saveKey(provider.id, key) }
            }
        }
        if (justSaved) {
            MoreHint(
                tr(AccountsStrings, "accounts.key.justSaved"), Modifier.padding(top = 6.dp).semantics { liveRegion = LiveRegionMode.Polite }.testTag("account-key-saved"),
                Zig.okInk,
            )
        }
    }
}

@Composable
private fun KeyForm(usable: Boolean, close: () -> Unit, save: (String) -> Unit) {
    // Plain remember, not rememberSaveable: a key must not reach the saved instance state. It is masked and leaves the field on save or cancel.
    var key by remember { mutableStateOf("") }
    DisableSelection {
        OutlinedTextField(
            value = key,
            onValueChange = { key = it },
            placeholder = { Text(tr(AccountsStrings, "accounts.key.field")) },
            singleLine = true,
            colors = fieldColors(),
            visualTransformation = PasswordVisualTransformation(),
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password),
            shape = MoreFieldShape,
            modifier = Modifier.fillMaxWidth().testTag("account-key-field"),
        )
    }
    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        PillButton(tr(AccountsStrings, "accounts.key.save"), ButtonKind.Main, enabled = usable && key.isNotBlank(), modifier = Modifier.testTag("account-key-save")) {
            val value = key.trim()
            key = ""
            close()
            save(value)
        }
        PillButton(tr(AccountsStrings, "accounts.key.cancel"), ButtonKind.Plain, modifier = Modifier.testTag("account-key-cancel")) {
            key = ""
            close()
        }
    }
}
