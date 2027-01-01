package dev.zigmini.app

import android.app.Application
import android.content.Context
import dev.zigmini.app.ui.accountLogin
import dev.zigmini.app.ui.accountsStatus
import dev.zigmini.app.ui.answerAccountLogin
import dev.zigmini.app.ui.appAccounts
import dev.zigmini.app.ui.cancelAccountLogin
import dev.zigmini.app.ui.pinAccount
import dev.zigmini.app.ui.removeAccount
import dev.zigmini.app.ui.saveAccountKey
import dev.zigmini.app.ui.signInOnceMore
import dev.zigmini.app.ui.startAccountLogin
import dev.zigmini.app.ui.testAccount
import dev.zigmini.core.DecisionsPage
import dev.zigmini.core.GatewayApi
import dev.zigmini.core.GatewayJson
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonArray
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Protocol
import okhttp3.Request
import okhttp3.Response
import okhttp3.ResponseBody.Companion.toResponseBody
import okio.Buffer
import org.robolectric.shadows.ShadowLog
import java.io.File
import java.util.concurrent.CopyOnWriteArrayList

/** The secret sentinels of plan web-onboarding-login: no test may find them in app state, saved state, files or logs. */
internal const val ACCOUNTS_FAKE_KEY = "zgw-test-secret-7f3a91"
internal const val ACCOUNTS_FAKE_CODE = "zgw-test-code-55aa"
internal const val ACCOUNTS_FAKE_BASE = "https://gateway.example.com"
internal const val CLAUDE_ACCOUNTS = "anthropic-subscription"
internal const val CHATGPT_ACCOUNTS = "chatgpt-subscription"

/** Where the app still holds [secret] after it was submitted: its state, its preferences, any file in its data folder, or its log. */
internal fun placesHoldingSecret(app: Application, secret: String, state: UiState): List<String> = buildList {
    if (secret in state.toString()) add("app state")
    if (secret in app.getSharedPreferences(PREFS, Context.MODE_PRIVATE).all.toString()) add("preferences")
    File(app.applicationInfo.dataDir).walkTopDown().filter { it.isFile && secret in it.readText(Charsets.ISO_8859_1) }.forEach { add("file ${it.name}") }
    if (ShadowLog.getLogs().any { secret in it.msg.orEmpty() || secret in it.throwable?.toString().orEmpty() }) add("log")
}

internal class AccountsSeen(val method: String, val path: String, val url: String, val body: String, val auth: String?) {
    val route: String get() = "$method $path"
}

internal class AccountsFakeProvider(
    val id: String,
    val name: String,
    val authType: String,
    var configured: Boolean = false,
    var keyHint: String? = null,
    val deviceCodeOnly: Boolean = false,
    val phoneSignIn: Boolean = false,
) {
    val needsSignInByAccount = linkedMapOf<String, Boolean>()
    /** The engine's stored pin of this provider (work d682191c). */
    var pinned: String? = null
    /** The accounts that can be tested, each with the answer's `check` (improvement 903). */
    val tests = linkedMapOf<String, String>()
    /** The accounts that come from an environment variable: the engine does not remove those (improvement 913). */
    val fromEnvironment = mutableSetOf<String>()
    /** The accounts that GPT answers only after one more sign-in (improvement 1061). */
    val oneMore = mutableSetOf<String>()
    /** What an account has used of its week, in percent, for `GET /api/usage`; the usage of any other account could not be read. */
    val used = mutableMapOf<String, Int>()

    /** Puts the accounts in the order of [names], as a move on the web does. */
    fun order(vararg names: String) {
        val states = needsSignInByAccount.toMap()
        needsSignInByAccount.clear()
        for (name in names) needsSignInByAccount[name] = states.getValue(name)
    }
}

/**
 * The phone side of the gateway's accounts routes (src/accounts/api.ts) for app tests: `GET /api/app/accounts`,
 * `GET /api/accounts/status`, the sign-in routes under `/api/app/accounts/login`, `POST /api/app/accounts/key`,
 * `POST /api/app/accounts/pin` and `POST /api/app/accounts/remove` (an unknown account fails with the engine's reason, as the
 * engine's account_pin and account_remove do) and `POST /api/app/accounts/test` (only an account the listing marks `canTest`), with the
 * gateway's own answers, refusal codes and timing (a sign-in step shows only on a later read), and `GET /api/usage` for the same
 * accounts. An OkHttp interceptor
 * answers every request, so nothing leaves the process. [credential] is the device credential every accounts request
 * must carry; null means a request must carry none (an AppModel under test hooks has no credential).
 */
internal class AccountsFakeGateway(private val credential: String? = null) {
    val seen = CopyOnWriteArrayList<AccountsSeen>()
    var olderGatewayWithoutAccounts = false
    /** A gateway before improvements 903 and 913 (3.3.2-beta): its listing says nothing of tests and removals, and the routes are not there. */
    var olderGatewayWithoutTestAndRemoval = false
    var secureLink = true
    var busy = false
    var engineUnsupported = false
    var loginElsewhere = false
    var readsBeforePrompt = 1
    var asksAccountName = false
    /** The ChatGPT plan of whoever signs in, as the gateway reads it (src/accounts/engine-methods.ts CHATGPT_NEWER_WAY_FOR); null when it can't tell. */
    var plan: String? = null

    val providers = mutableListOf(
        AccountsFakeProvider(CLAUDE_ACCOUNTS, "Anthropic Subscription (Claude Pro/Max)", "oauth", phoneSignIn = true),
        AccountsFakeProvider(CHATGPT_ACCOUNTS, "ChatGPT Subscription (Plus/Pro)", "oauth", phoneSignIn = true),
        AccountsFakeProvider("zgw-fake-oauth", "Fake OAuth", "oauth"),
        AccountsFakeProvider("github-copilot", "GitHub Copilot", "oauth", deviceCodeOnly = true),
        AccountsFakeProvider("zgw-fake-key", "Fake Key", "api_key"),
        AccountsFakeProvider("xai", "xAI", "api_key", deviceCodeOnly = true),
    )

    val auth: Map<String, String> = if (credential == null) emptyMap() else mapOf("Authorization" to "Bearer $credential")
    val http: OkHttpClient = OkHttpClient.Builder().addInterceptor { chain -> answer(chain.request()) }.build()

    private enum class AfterAnswer { DONE, ASK_NAME, FAILED }

    private class Login(val provider: String, val slot: String?, val oneMore: Boolean) {
        var phase = "starting"
        var url: String? = null
        var reads = 0
        var askedForCode = false
        var dialog: String? = null
        var title = ""
        var placeholder: String? = null
        var error: String? = null
        var message: String? = null
        var onNextRead: AfterAnswer? = null
        var name: String? = null
    }

    private var login: Login? = null
    private var counter = 0

    fun provider(id: String): AccountsFakeProvider = providers.first { it.id == id }

    fun signedIn(provider: String, name: String = "default", needsSignIn: Boolean = false) {
        val row = provider(provider)
        row.configured = true
        row.needsSignInByAccount[name] = needsSignIn
    }

    fun routes(): List<String> = seen.map { it.route }

    fun count(route: String): Int = seen.count { it.route == route }

    fun api(): GatewayApi = GatewayApi(ACCOUNTS_FAKE_BASE, { null }, "zigmini-android/test", http)

    fun hooks(initial: UiState, sendFrame: (String) -> Boolean = { true }, openUrl: (String) -> Unit = {}): AppModelTestHooks {
        val api = api()
        return AppModelTestHooks(
            initialState = initial,
            sendFrame = sendFrame,
            decisions = { _, _ -> DecisionsPage() },
            answerDecision = { _, _ -> null },
            accounts = { api.appAccounts(auth) },
            accountsStatus = { api.accountsStatus(auth) },
            startAccountLogin = { provider, account -> api.startAccountLogin(provider, account, auth) },
            signInOnceMore = { provider, account -> api.signInOnceMore(provider, account, auth) },
            accountLogin = { api.accountLogin(auth) },
            answerAccountLogin = { dialogId, value -> api.answerAccountLogin(dialogId, value, auth) },
            cancelAccountLogin = { api.cancelAccountLogin(auth) },
            saveAccountKey = { provider, key -> api.saveAccountKey(provider, key, auth) },
            pinAccount = { provider, name -> api.pinAccount(provider, name, auth) },
            testAccount = { provider, name -> api.testAccount(provider, name, auth) },
            removeAccount = { provider, name -> api.removeAccount(provider, name, auth) },
            usage = { api.usage() },
            openUrl = openUrl,
        )
    }

    fun close() {
        http.dispatcher.executorService.shutdownNow()
        http.connectionPool.evictAll()
    }

    @Synchronized
    private fun answer(request: Request): Response {
        val path = request.url.encodedPath
        val body = request.body?.let { sent -> Buffer().also { sent.writeTo(it) }.readUtf8() }.orEmpty()
        val header = request.header("Authorization")
        seen += AccountsSeen(request.method, path, request.url.toString(), body, header)
        if (path == "/ws") return respond(request, 500, "{}")
        if (path == "/api/device/status") return respond(request, 200, """{"state":"pending"}""")
        if (path == "/api/usage") return respond(request, 200, usage().toString())
        if (!path.startsWith("/api/app/accounts") && path != "/api/accounts/status") return respond(request, 200, "{}")
        if (header != credential?.let { "Bearer $it" }) return respond(request, 401, """{"error":"device_not_approved"}""")
        if (olderGatewayWithoutAccounts) return respond(request, 404, """{"error":"not_found"}""")
        val json = runCatching { GatewayJson.parseToJsonElement(body) as? JsonObject }.getOrNull() ?: JsonObject(emptyMap())
        fun field(key: String): String? = (json[key] as? JsonPrimitive)?.takeIf { it.isString }?.content
        return when ("${request.method} $path") {
            "GET /api/app/accounts" -> when {
                busy -> refuse(request, 409, "accounts_busy")
                engineUnsupported -> refuse(request, 502, "engine_error")
                else -> respond(request, 200, listing().toString())
            }
            "GET /api/accounts/status" -> if (busy) refuse(request, 409, "accounts_busy") else respond(request, 200, status().toString())
            "POST /api/app/accounts/login" -> start(request, field("provider"), field("slotId"), json["oneMore"] == JsonPrimitive(true))
            "GET /api/app/accounts/login" -> {
                read()
                respond(request, 200, loginBody())
            }
            "POST /api/app/accounts/login/answer" -> reply(request, field("dialogId"), field("value"))
            "POST /api/app/accounts/login/cancel" -> {
                cancel()
                respond(request, 200, loginBody())
            }
            "POST /api/app/accounts/key" -> key(request, field("provider"), field("key"))
            "POST /api/app/accounts/pin" -> pin(request, field("provider"), json["name"])
            "POST /api/app/accounts/test" -> test(request, field("provider"), field("name"))
            "POST /api/app/accounts/remove" -> remove(request, field("provider"), field("name"))
            else -> respond(request, 404, """{"error":"not_found"}""")
        }
    }

    private fun respond(request: Request, status: Int, body: String): Response =
        Response.Builder().request(request).protocol(Protocol.HTTP_1_1).code(status).message("fixture")
            .body(body.toResponseBody("application/json".toMediaType())).build()

    private fun refuse(request: Request, status: Int, error: String, message: String = "fixture $error"): Response =
        respond(request, status, buildJsonObject { put("ok", false); put("error", error); put("message", message) }.toString())

    private fun listing(): JsonObject = buildJsonObject {
        put("providers", buildJsonArray {
            for (row in providers) add(buildJsonObject {
                put("id", row.id)
                put("name", row.name)
                put("authType", row.authType)
                put("configured", row.configured)
                row.keyHint?.let { put("keyHint", it) }
                put("deviceCodeOnly", row.deviceCodeOnly)
                put("phoneSignIn", row.phoneSignIn)
                put("accounts", buildJsonArray {
                    for ((account, needsSignIn) in row.needsSignInByAccount) add(buildJsonObject {
                        put("name", account)
                        put("pinned", row.pinned == account)
                        if (!olderGatewayWithoutTestAndRemoval) {
                            put("canTest", account in row.tests)
                            put("canRemove", account !in row.fromEnvironment)
                        }
                        if (account in row.fromEnvironment) put("source", "env")
                        if (needsSignIn) put("signIn", "needs_sign_in")
                        if (account in row.oneMore) put("oneMoreSignIn", true)
                    })
                })
            })
        })
        put("keyAllowed", secureLink)
        put("login", view())
    }

    /** The accounts of Claude and ChatGPT, numbered as they stand in the listing. */
    private fun usage(): JsonObject = buildJsonObject {
        put("accounts", buildJsonArray {
            for ((id, wire) in listOf(CLAUDE_ACCOUNTS to "claude", CHATGPT_ACCOUNTS to "chatgpt")) {
                val row = provider(id)
                row.needsSignInByAccount.keys.forEachIndexed { index, account ->
                    val used = row.used[account]
                    add(buildJsonObject {
                        put("provider", wire)
                        put("number", index + 1)
                        put("name", account)
                        put("pinned", row.pinned == account)
                        put("state", if (used == null) "failed" else "ok")
                        put("windows", buildJsonArray {
                            if (used != null) add(buildJsonObject {
                                put("label", "7d")
                                put("seconds", 604_800)
                                put("usedPercent", used)
                            })
                        })
                    })
                }
            }
        })
    }

    private fun status(): JsonObject {
        val rows = if (engineUnsupported) emptyList() else providers.distinctBy { it.id }
        // The gateway's rule (src/accounts/service.ts needsAttention): every fake account that does not need the user serves.
        fun state(row: AccountsFakeProvider) =
            if (!row.configured) "none" else if (row.needsSignInByAccount.values.any { it } && row.needsSignInByAccount.values.none { !it }) "needs_attention" else "ok"
        return buildJsonObject {
            put("ready", rows.any { state(it) == "ok" })
            put("unsupported", engineUnsupported)
            put("providers", buildJsonArray {
                for (row in rows) add(buildJsonObject {
                    put("id", row.id)
                    put("name", row.name)
                    put("state", state(row))
                })
            })
        }
    }

    private fun view(): JsonElement {
        val current = login ?: return JsonNull
        return buildJsonObject {
            put("provider", current.provider)
            put("phase", current.phase)
            current.slot?.let { put("slotId", it) }
            current.url?.let { put("url", it) }
            put("progress", "Waiting for the sign-in to finish")
            current.dialog?.let { id ->
                put("prompt", buildJsonObject {
                    put("dialogId", id)
                    put("method", "input")
                    put("title", current.title)
                    current.placeholder?.let { put("placeholder", it) }
                    put("secret", true)
                })
            }
            current.error?.let { put("error", it) }
            current.message?.let { put("message", it) }
        }
    }

    private fun loginBody(): String = buildJsonObject { put("login", view()) }.toString()

    private fun start(request: Request, provider: String?, slot: String?, oneMore: Boolean): Response {
        val row = providers.firstOrNull { it.id == provider && it.authType == "oauth" } ?: return refuse(request, 400, "invalid_request")
        if (busy) return refuse(request, 409, "accounts_busy")
        if (row.deviceCodeOnly) return refuse(request, 409, "device_code_unsupported")
        if (!row.phoneSignIn) return refuse(request, 409, "mac_only_method")
        if (loginElsewhere) return refuse(request, 409, "login_in_progress")
        if (oneMore && slot !in row.oneMore) return refuse(request, 409, "sign_in_way_off")
        login = Login(row.id, slot, oneMore)
        return respond(request, 200, loginBody())
    }

    private fun read() {
        val current = login ?: return
        current.reads += 1
        when (current.onNextRead) {
            AfterAnswer.DONE -> {
                val row = provider(current.provider)
                val added = if (row.needsSignInByAccount.isEmpty()) "default" else "login-${row.needsSignInByAccount.size + 1}"
                row.configured = true
                // One more sign-in takes the place of its account under a new name.
                if (current.oneMore) row.needsSignInByAccount.remove(current.slot)
                val name = if (current.oneMore) added else current.slot ?: current.name ?: added
                row.needsSignInByAccount[name] = false
                row.oneMore -= listOfNotNull(current.slot).toSet()
                if (current.provider == CHATGPT_ACCOUNTS && !current.oneMore && plan in listOf("free", "go")) row.oneMore += name
                current.phase = "done"
            }
            AfterAnswer.FAILED -> {
                current.phase = "failed"
                current.error = "login_failed"
                current.message = "The pasted code was not accepted"
            }
            AfterAnswer.ASK_NAME -> prompt(current, "Name for this account (existing: default; leave it for a new account)", "account-2")
            null -> if (current.phase == "starting") {
                counter += 1
                current.phase = "url"
                current.url = "https://example.com/sign-in/${current.provider}?state=$counter"
            } else if (current.phase == "url" && !current.askedForCode && current.reads > readsBeforePrompt) {
                current.askedForCode = true
                val title = if (current.provider == CHATGPT_ACCOUNTS) {
                    "Complete login in your browser, or paste the authorization code / redirect URL here:"
                } else {
                    "Paste the code from the sign-in page here:"
                }
                prompt(current, title, null)
            }
        }
        current.onNextRead = null
    }

    private fun prompt(current: Login, title: String, placeholder: String?) {
        counter += 1
        current.phase = "prompt"
        current.dialog = "dialog-$counter"
        current.title = title
        current.placeholder = placeholder
    }

    private fun reply(request: Request, dialogId: String?, value: String?): Response {
        val current = login
        if (current == null || current.dialog == null || current.dialog != dialogId) return refuse(request, 409, "prompt_gone")
        if (value == null) return refuse(request, 400, "invalid_request")
        val namingTheAccount = current.placeholder != null
        current.dialog = null
        current.placeholder = null
        current.phase = "url"
        current.onNextRead = when {
            namingTheAccount -> {
                current.name = value
                AfterAnswer.DONE
            }
            value != ACCOUNTS_FAKE_CODE -> AfterAnswer.FAILED
            asksAccountName -> AfterAnswer.ASK_NAME
            else -> AfterAnswer.DONE
        }
        return respond(request, 200, loginBody())
    }

    private fun cancel() {
        val current = login ?: return
        if (current.phase == "done" || current.phase == "failed") return
        current.phase = "failed"
        current.error = "cancelled"
        current.dialog = null
        current.onNextRead = null
    }

    /** The gateway's checks (src/accounts/api.ts pinRoute), then the engine's (core/credential-accounts.js pinCredentialAccount). */
    private fun pin(request: Request, provider: String?, name: JsonElement?): Response {
        val row = providers.firstOrNull { it.id == provider && it.authType == "oauth" }
        val wanted = (name as? JsonPrimitive)?.takeIf { it.isString && it.content.isNotEmpty() }?.content
        if (row == null || (name !is JsonNull && wanted == null)) return refuse(request, 400, "invalid_request")
        if (busy) return refuse(request, 409, "accounts_busy")
        if (wanted != null && wanted !in row.needsSignInByAccount) return refuse(request, 502, "engine_error", "account_pin: Provider account not found: $wanted")
        row.pinned = wanted
        return respond(request, 200, """{"ok":true}""")
    }

    /** The gateway's own rule (src/accounts/service.ts test) and its answer (src/accounts/api.ts testRoute). */
    private fun test(request: Request, provider: String?, name: String?): Response {
        if (olderGatewayWithoutTestAndRemoval) return respond(request, 404, """{"error":"not_found"}""")
        if (name == null) return refuse(request, 400, "invalid_request")
        if (busy) return refuse(request, 409, "accounts_busy")
        val check = providers.firstOrNull { it.id == provider && it.authType == "oauth" }?.tests?.get(name) ?: return refuse(request, 409, "test_unsupported")
        return respond(request, 200, """{"ok":true,"check":$check}""")
    }

    /** The gateway's checks (src/accounts/api.ts removeRoute), then the engine's (core/credential-accounts.js removeCredentialAccount). */
    private fun remove(request: Request, provider: String?, name: String?): Response {
        if (olderGatewayWithoutTestAndRemoval) return respond(request, 404, """{"error":"not_found"}""")
        if (name.isNullOrEmpty()) return refuse(request, 400, "invalid_request")
        if (busy) return refuse(request, 409, "accounts_busy")
        val row = providers.firstOrNull { it.id == provider && it.authType == "oauth" }
        if (row == null || name !in row.needsSignInByAccount) return refuse(request, 502, "engine_error", "account_remove: Provider account not found: $name")
        if (name in row.fromEnvironment) return refuse(request, 502, "engine_error", "account_remove: Environment provider account cannot be removed: $name")
        row.needsSignInByAccount -= name
        row.tests -= name
        if (row.pinned == name) row.pinned = null
        row.configured = row.needsSignInByAccount.isNotEmpty()
        return respond(request, 200, """{"ok":true}""")
    }

    private fun key(request: Request, provider: String?, key: String?): Response {
        if (!secureLink) return refuse(request, 409, "key_needs_secure_link")
        val row = providers.firstOrNull { it.id == provider && it.authType == "api_key" }
        if (row == null || key.isNullOrEmpty()) return refuse(request, 400, "invalid_request")
        if (key != ACCOUNTS_FAKE_KEY) return refuse(request, 400, "key_rejected")
        row.configured = true
        row.keyHint = key.takeLast(4)
        return respond(request, 200, buildJsonObject { put("ok", true); put("keyHint", row.keyHint) }.toString())
    }
}
