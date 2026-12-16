package dev.zigmini.app.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.clearAndSetSemantics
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
 * (Claude: a pasted code; ChatGPT: the pasted address the browser ends on). Removing and ordering accounts stay on the Mac,
 * and a key is taken only when the gateway says the link is Tailscale or https (plan D6); each limit shows its reason as a
 * help line. Work d682191c (operator request): the phone pins and unpins an account of every provider the listing shows,
 * through the engine's own account_pin (`POST /api/app/accounts/pin`); a refusal shows the engine's reason.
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
 * stored pin is on this account. [canPin]: the phone offers pin and unpin (accountCanPin).
 */
data class AccountEntry(val name: String, val needsSignIn: Boolean, val serves: Boolean, val pinned: Boolean, val canPin: Boolean)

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
)

data class AccountsListing(val providers: List<AccountProvider>, val keyAllowed: Boolean, val login: AccountLogin?)

data class AccountsStatus(val ready: Boolean, val unsupported: Boolean)

data class AccountAttention(val id: String, val name: String)

data class AccountsState(
    val open: Boolean = false,
    val supported: Boolean = false,
    val listing: AccountsListing? = null,
    val ready: Boolean? = null,
    val engineUnsupported: Boolean = false,
    val attention: List<AccountAttention> = emptyList(),
    val login: AccountLogin? = null,
    val loading: Boolean = false,
    val busy: Boolean = false,
    val error: String? = null,
    val readError: String? = null,
    val savedKey: String? = null,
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
    return AccountEntry(name, needsSignIn, serves, jsonFlag(obj, "pinned"), accountCanPin(obj))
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
        jsonText(obj, "error"), jsonText(obj, "message"),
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
    return AccountsStatus(value, jsonFlag(obj, "unsupported"))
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
        return AccountLogin(current.provider, "interrupted", null, null, null, "gateway_restarted", null)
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

/** `POST /api/app/accounts/key`: the gateway checks and stores the key and answers only its hint. */
fun GatewayApi.saveAccountKey(provider: String, key: String, auth: Map<String, String>): String? {
    val (status, json) = accountsCall("$APP_ACCOUNTS_PATH/key", auth, buildJsonObject {
        put("provider", provider)
        put("key", key)
    })
    if (status !in 200..299) throw accountsRefusal(status, json)
    return (json as? JsonObject)?.let { jsonText(it, "keyHint") }
}

@Composable
internal fun AccountsEntry(accounts: AccountsState, open: () -> Unit) {
    val notice = accountsNoticeKind(accounts.ready, accounts.engineUnsupported, accounts.attention)
    PillButton(
        tr(AccountsStrings, "accounts.title"), if (notice == null) Zig.neutral else Zig.accent,
        modifier = Modifier.fillMaxWidth().testTag("settings-accounts"),
        description = notice?.let { accountsNoticeText(it, accounts.attention, LocalUiLanguage.current) },
        onClick = open,
    )
}

@Composable
internal fun AccountsPanel(state: UiState, actions: AppActions) {
    val accounts = state.accounts
    val online = state.connection == GatewaySocket.State.OPEN
    val usable = online && !accounts.busy
    val signingIn = accountLoginRunning(accounts.login)
    var othersOpen by rememberSaveable { mutableStateOf(false) }
    var keyFormFor by rememberSaveable { mutableStateOf<String?>(null) }
    Column(Modifier.fillMaxSize().background(Zig.bg).testTag("accounts-screen")) {
        Row(
            Modifier.fillMaxWidth().padding(12.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            Text(
                tr(AccountsStrings, "accounts.title"), color = Zig.text, fontSize = 20.sp, fontWeight = FontWeight.Bold,
                modifier = Modifier.weight(1f).semantics { heading() },
            )
            PillButton(tr(AccountsStrings, "accounts.close"), Zig.neutral, modifier = Modifier.testTag("accounts-close"), onClick = actions.closeAccounts)
        }
        Box(Modifier.fillMaxWidth().height(1.dp).background(Zig.deep))
        Column(
            Modifier.weight(1f).fillMaxWidth().verticalScroll(rememberScrollState()).padding(12.dp),
            verticalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            Text(
                tr(AccountsStrings, "accounts.help.manage"), color = Zig.muted, fontSize = 12.sp, lineHeight = 17.sp,
                modifier = Modifier.testTag("accounts-help-manage"),
            )
            Text(
                tr(AccountsStrings, "accounts.help.pin"), color = Zig.muted, fontSize = 12.sp, lineHeight = 17.sp,
                modifier = Modifier.testTag("accounts-help-pin"),
            )
            AccountsStatusLines(accounts, online, actions.reloadAccounts)
            val listing = accounts.listing
            if (listing != null && !accounts.engineUnsupported) {
                val signIn = listing.providers.filter { accountOffer(it.authType, it.phoneSignIn, it.deviceCodeOnly, listing.keyAllowed) == AccountOffer.SIGN_IN }
                val others = listing.providers.filter { accountOffer(it.authType, it.phoneSignIn, it.deviceCodeOnly, listing.keyAllowed) != AccountOffer.SIGN_IN }
                for (provider in signIn) {
                    SignInCard(provider, accounts.login?.takeIf { it.provider == provider.id }, usable, signingIn, actions)
                }
                if (others.isNotEmpty()) {
                    PillButton(
                        tr(AccountsStrings, "accounts.other", "count" to others.size.toString()), Zig.input,
                        modifier = Modifier.fillMaxWidth().testTag("accounts-other-toggle").semantics {
                            if (othersOpen) collapse { othersOpen = false; true } else expand { othersOpen = true; true }
                        },
                        trailing = { Text(if (othersOpen) "▲" else "▼", fontSize = 12.sp, modifier = Modifier.padding(start = 8.dp).clearAndSetSemantics {}) },
                    ) { othersOpen = !othersOpen }
                    if (othersOpen) {
                        OtherProviders(others, listing.keyAllowed, usable, accounts.savedKey, keyFormFor, { keyFormFor = it }, actions)
                    }
                }
            }
        }
    }
}

@Composable
private fun AccountsStatusLines(accounts: AccountsState, online: Boolean, reload: () -> Unit) {
    if (!online) {
        Text(tr(AccountsStrings, "accounts.offline"), color = Zig.muted, fontSize = 13.sp, lineHeight = 19.sp, modifier = Modifier.testTag("accounts-offline"))
    }
    if (accounts.loading) {
        Text(
            tr(AccountsStrings, "accounts.loading"), color = Zig.muted, fontSize = 13.sp,
            modifier = Modifier.semantics { liveRegion = LiveRegionMode.Polite }.testTag("accounts-loading"),
        )
    }
    if (accounts.engineUnsupported) {
        Text(tr(AccountsStrings, "accounts.unsupported"), color = Zig.warn, fontSize = 13.sp, lineHeight = 19.sp, modifier = Modifier.testTag("accounts-unsupported"))
    }
    accounts.readError?.let {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Text(
                it, color = Zig.errorText, fontSize = 13.sp, lineHeight = 19.sp,
                modifier = Modifier.weight(1f).semantics { liveRegion = LiveRegionMode.Polite }.testTag("accounts-read-error"),
            )
            PillButton(tr(AccountsStrings, "accounts.refresh"), Zig.input, enabled = online, modifier = Modifier.testTag("accounts-refresh"), onClick = reload)
        }
    }
    accounts.error?.let {
        Text(
            it, color = Zig.errorText, fontSize = 13.sp, lineHeight = 19.sp,
            modifier = Modifier.semantics { liveRegion = LiveRegionMode.Polite }.testTag("accounts-error"),
        )
    }
}

@Composable
private fun SignInCard(provider: AccountProvider, login: AccountLogin?, usable: Boolean, signingIn: Boolean, actions: AppActions) {
    val label = PROVIDER_LABELS[provider.id] ?: provider.name
    Column(
        Modifier.fillMaxWidth().clip(RoundedCornerShape(6.dp)).background(Zig.card).padding(12.dp).testTag("account-provider-${provider.id}"),
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Column(Modifier.weight(1f)) {
                Text(label, color = Zig.text, fontSize = 15.sp, fontWeight = FontWeight.SemiBold, modifier = Modifier.semantics { heading() })
                if (label != provider.name) Text(provider.name, color = Zig.muted, fontSize = 12.sp, lineHeight = 17.sp)
            }
            ProviderStateChip(accountProviderState(provider), "account-state-${provider.id}")
        }
        for (account in provider.accounts) {
            AccountRow(provider.id, account, usable, actions.pinAccount) {
                PillButton(
                    tr(AccountsStrings, "accounts.signInAgain"), if (account.needsSignIn) Zig.accent else Zig.input, enabled = usable && !signingIn,
                    modifier = Modifier.testTag("account-again-${provider.id}-${account.name}"),
                ) { actions.startAccountLogin(provider.id, account.name) }
            }
        }
        PillButton(
            tr(AccountsStrings, if (provider.accounts.isEmpty()) "accounts.signIn" else "accounts.addAccount"),
            if (provider.accounts.isEmpty()) Zig.accent else Zig.input, enabled = usable && !signingIn,
            modifier = Modifier.testTag("account-sign-in-${provider.id}"),
        ) { actions.startAccountLogin(provider.id, null) }
        if (login != null) LoginPanel(login, usable, actions)
    }
}

/**
 * One account: its name, its state and its pin, then its actions, which wrap on a narrow screen. [more] adds the provider's own
 * actions after pin (sign in again on a provider the phone signs in to).
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun AccountRow(provider: String, account: AccountEntry, usable: Boolean, pin: (String, String?) -> Unit, more: @Composable () -> Unit) {
    Column(Modifier.fillMaxWidth().testTag("account-row-$provider-${account.name}"), verticalArrangement = Arrangement.spacedBy(6.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Column(Modifier.weight(1f)) {
                Text(account.name, color = Zig.text, fontSize = 14.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
                Text(
                    tr(AccountsStrings, if (account.needsSignIn) "accounts.state.attention" else "accounts.state.ok"),
                    color = if (account.needsSignIn) Zig.warn else Zig.muted, fontSize = 12.sp,
                )
            }
            if (account.pinned) StatusChip(tr(AccountsStrings, "accounts.pinned"), Zig.accent, "account-pinned-$provider-${account.name}")
        }
        FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            if (account.canPin) {
                PillButton(
                    tr(AccountsStrings, if (account.pinned) "accounts.unpin" else "accounts.pin"), Zig.input, enabled = usable,
                    modifier = Modifier.testTag("account-pin-$provider-${account.name}"),
                ) { pin(provider, accountPinName(account)) }
            }
            more()
        }
    }
}

@Composable
private fun ProviderStateChip(state: AccountProviderState, tag: String) {
    when (state) {
        AccountProviderState.NONE -> OutlineTag(tr(AccountsStrings, "accounts.state.none"), modifier = Modifier.testTag(tag))
        AccountProviderState.OK -> StatusChip(tr(AccountsStrings, "accounts.state.ok"), Zig.ok, tag)
        AccountProviderState.ATTENTION -> StatusChip(tr(AccountsStrings, "accounts.state.attention"), Zig.warn, tag)
    }
}

@Composable
private fun StatusChip(text: String, color: Color, tag: String) {
    Text(
        text, color = Color.White, fontSize = 11.sp, fontWeight = FontWeight.SemiBold, maxLines = 1,
        modifier = Modifier.clip(RoundedCornerShape(10.dp)).background(color).testTag(tag).padding(horizontal = 8.dp, vertical = 2.dp),
    )
}

@Composable
private fun LoginPanel(login: AccountLogin, usable: Boolean, actions: AppActions) {
    val step = accountLoginStep(login)
    Column(
        Modifier.fillMaxWidth().clip(RoundedCornerShape(4.dp)).background(Zig.deep).padding(8.dp).testTag("account-login"),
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
                        tr(AccountsStrings, "accounts.login.openPage"), Zig.accent,
                        modifier = Modifier.fillMaxWidth().testTag("account-login-open"), onClick = actions.openAccountLoginPage,
                    )
                }
                login.progress?.let { Text(it, color = Zig.muted, fontSize = 12.sp, lineHeight = 17.sp, modifier = Modifier.testTag("account-login-progress")) }
                val prompt = login.prompt
                if (step == AccountLoginStep.PASTE && prompt != null) PasteForm(prompt, usable, actions.answerAccountLogin, actions.cancelAccountLogin)
            }
            AccountLoginStep.MAC_ONLY -> Text(
                tr(AccountsStrings, "accounts.error.mac_only_method"), color = Zig.warn, fontSize = 13.sp, lineHeight = 19.sp,
                modifier = Modifier.testTag("account-login-mac-only"),
            )
            AccountLoginStep.DONE -> Text(
                tr(AccountsStrings, "accounts.login.done"), color = Zig.ok, fontSize = 13.sp,
                modifier = Modifier.semantics { liveRegion = LiveRegionMode.Polite }.testTag("account-login-done"),
            )
            AccountLoginStep.FAILED -> Text(
                accountErrorText(login.error, login.message, LocalUiLanguage.current), color = Zig.errorText, fontSize = 13.sp, lineHeight = 19.sp,
                modifier = Modifier.semantics { liveRegion = LiveRegionMode.Polite }.testTag("account-login-error"),
            )
        }
        if (accountLoginRunning(login) && step != AccountLoginStep.PASTE) CancelLoginButton(usable, actions.cancelAccountLogin)
    }
}

@Composable
private fun CancelLoginButton(usable: Boolean, cancel: () -> Unit) {
    PillButton(tr(AccountsStrings, "accounts.login.cancel"), Zig.neutral, enabled = usable, modifier = Modifier.testTag("account-login-cancel"), onClick = cancel)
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
    OutlinedTextField(
        value = pasted,
        onValueChange = { pasted = it },
        placeholder = { Text(prompt.placeholder ?: tr(AccountsStrings, "accounts.login.field")) },
        singleLine = true,
        colors = fieldColors(),
        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password),
        modifier = Modifier.fillMaxWidth().testTag("account-login-field"),
    )
    FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
        PillButton(
            tr(AccountsStrings, "accounts.login.submit"), Zig.accent, enabled = usable && pasted.isNotBlank(),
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
    savedKey: String?,
    keyFormFor: String?,
    openKeyForm: (String?) -> Unit,
    actions: AppActions,
) {
    val keys = providers.filter { it.authType == "api_key" }
    val signIns = providers.filter { it.authType != "api_key" }
    if (keys.isNotEmpty()) {
        GroupHeader(tr(AccountsStrings, "accounts.other.keys"))
        if (!keyAllowed) {
            Text(
                tr(AccountsStrings, "accounts.error.key_needs_secure_link"), color = Zig.muted, fontSize = 12.sp, lineHeight = 17.sp,
                modifier = Modifier.testTag("accounts-help-key-link"),
            )
        }
        for (provider in keys) {
            KeyRow(provider, keyAllowed, usable, savedKey == provider.id, keyFormFor == provider.id, openKeyForm, actions.saveAccountKey)
        }
    }
    if (signIns.isNotEmpty()) {
        GroupHeader(tr(AccountsStrings, "accounts.other.signIn"))
        for (provider in signIns) {
            val planned = accountOffer(provider.authType, provider.phoneSignIn, provider.deviceCodeOnly, keyAllowed) == AccountOffer.DEVICE_CODE_PLANNED
            Column(
                Modifier.fillMaxWidth().clip(RoundedCornerShape(6.dp)).background(Zig.card).padding(horizontal = 12.dp, vertical = 8.dp)
                    .testTag("account-other-${provider.id}"),
                verticalArrangement = Arrangement.spacedBy(6.dp),
            ) {
                Text(provider.name, color = Zig.text, fontSize = 14.sp)
                Text(
                    tr(AccountsStrings, if (planned) "accounts.error.device_code_unsupported" else "accounts.error.mac_only_method"),
                    color = Zig.muted, fontSize = 12.sp, lineHeight = 17.sp, modifier = Modifier.testTag("account-help-${provider.id}"),
                )
                // Signing in needs the Mac here, but an account signed in there (or in the terminal) is pinned from the phone too.
                for (account in provider.accounts) AccountRow(provider.id, account, usable, actions.pinAccount) {}
            }
        }
    }
}

@Composable
private fun GroupHeader(text: String) {
    Text(text, color = Zig.muted, fontSize = 12.sp, fontWeight = FontWeight.Bold, modifier = Modifier.padding(top = 4.dp).semantics { heading() })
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
    Column(
        Modifier.fillMaxWidth().clip(RoundedCornerShape(6.dp)).background(Zig.card).padding(horizontal = 12.dp, vertical = 8.dp)
            .testTag("account-key-${provider.id}"),
        verticalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Column(Modifier.weight(1f)) {
                Text(provider.name, color = Zig.text, fontSize = 14.sp)
                Text(state, color = Zig.muted, fontSize = 12.sp, modifier = Modifier.testTag("account-key-state-${provider.id}"))
            }
            if (keyAllowed && !formOpen) {
                PillButton(
                    tr(AccountsStrings, if (provider.configured) "accounts.key.replace" else "accounts.key.enter"), Zig.input, enabled = usable,
                    modifier = Modifier.testTag("account-key-open-${provider.id}"),
                ) { openKeyForm(provider.id) }
            }
        }
        if (keyAllowed && formOpen) KeyForm(usable, close = { openKeyForm(null) }) { key -> saveKey(provider.id, key) }
        if (justSaved) {
            Text(
                tr(AccountsStrings, "accounts.key.justSaved"), color = Zig.ok, fontSize = 12.sp,
                modifier = Modifier.semantics { liveRegion = LiveRegionMode.Polite }.testTag("account-key-saved"),
            )
        }
    }
}

@Composable
private fun KeyForm(usable: Boolean, close: () -> Unit, save: (String) -> Unit) {
    // Plain remember, not rememberSaveable: a key must not reach the saved instance state. It is masked and leaves the field on save or cancel.
    var key by remember { mutableStateOf("") }
    OutlinedTextField(
        value = key,
        onValueChange = { key = it },
        placeholder = { Text(tr(AccountsStrings, "accounts.key.field")) },
        singleLine = true,
        colors = fieldColors(),
        visualTransformation = PasswordVisualTransformation(),
        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password),
        modifier = Modifier.fillMaxWidth().testTag("account-key-field"),
    )
    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        PillButton(tr(AccountsStrings, "accounts.key.save"), Zig.accent, enabled = usable && key.isNotBlank(), modifier = Modifier.testTag("account-key-save")) {
            val value = key.trim()
            key = ""
            close()
            save(value)
        }
        PillButton(tr(AccountsStrings, "accounts.key.cancel"), Zig.neutral, modifier = Modifier.testTag("account-key-cancel")) {
            key = ""
            close()
        }
    }
}
