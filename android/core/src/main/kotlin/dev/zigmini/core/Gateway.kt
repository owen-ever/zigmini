package dev.zigmini.core

import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonArray
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import okhttp3.HttpUrl
import okhttp3.HttpUrl.Companion.toHttpUrl
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.MultipartBody
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import java.io.IOException
import java.util.concurrent.Executors
import java.util.concurrent.ScheduledFuture
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicLong

/** [detail]: the reason the gateway sent with the refusal, when it sent one (the accounts routes' `message`). */
class GatewayException(val status: Int, val error: String, val detail: String? = null) : IOException("gateway $status: $error")

private val JSON_TYPE = "application/json".toMediaType()
private const val FONTS_PATH = "api/settings/fonts"

/**
 * HTTP side of the gateway's app port. Calls block; run them off the main thread.
 * Every request carries the device credential as `Authorization: Bearer`; while [legacyCookie] is true it also carries
 * the `zgw_device` cookie, the only credential a gateway from before QR enrollment knows.
 * With a [pin] every connection of [http] is encrypted and goes only to the computer with that fingerprint ([pinnedClient]).
 */
class GatewayApi(
    baseUrl: String,
    private val credential: () -> String?,
    val userAgent: String,
    http: OkHttpClient = defaultHttpClient(),
    private val imageUploadMaxBytes: Int = 10 * 1024 * 1024,
    private val legacyCookie: () -> Boolean = { false },
    private val pin: String? = null,
) {
    val base: HttpUrl = baseUrl.trim().trimEnd('/').toHttpUrl()

    /** The one client of this gateway: every request and socket to it must use this one, because it carries the [pin] check. */
    val http: OkHttpClient = if (pin == null) http else {
        require(base.isHttps) { "a fingerprint needs an https address" }
        pinnedClient(http, pin)
    }

    /** `GET /api/gateway`: the gateway's id and name, or null when the gateway is older than QR enrollment (404). */
    fun gateway(): GatewayInfo? = call(request("api/gateway").get()).use { res ->
        if (res.code == 404) return null
        val json = body(res)
        if (!res.isSuccessful) throw GatewayException(res.code, (json as? JsonObject)?.str("error") ?: "http_${res.code}")
        runCatching { GatewayJson.decodeFromJsonElement(GatewayInfo.serializer(), json) }.getOrNull()
            ?.takeIf { isGatewayId(it.gatewayId) } ?: throw GatewayException(res.code, "malformed_gateway")
    }

    /** `GET /api/profile/icon`: the agent's icon image bytes, or null when the gateway has no icon (404). */
    fun profileIcon(): ByteArray? = call(request("api/profile/icon").get()).use { res ->
        if (res.code == 404) return null
        if (!res.isSuccessful) throw GatewayException(res.code, "http_${res.code}")
        res.body?.bytes()
    }

    /**
     * `POST /api/enroll/exchange`: trades a one-time enrollment [token] for this device's credential, or for a request that
     * waits until the phone is allowed on the computer. Sends no credential except [replaces], the one this phone already
     * has for the same gateway: the gateway then removes that registration.
     */
    fun exchange(token: String, deviceName: String, model: String, replaces: String? = null): EnrollAnswer {
        val body = buildJsonObject {
            put("token", token); put("deviceName", deviceName); put("model", model)
            replaces?.let { put("replaces", it) }
        }
        val req = Request.Builder().url(base.newBuilder().addPathSegments("api/enroll/exchange").build())
            .header("User-Agent", userAgent).post(body.toString().toRequestBody(JSON_TYPE))
        return call(req).use { res -> enrollAnswerOf(res.code, body(res)) }
    }

    /** `GET /api/enroll/request`: whether the enrollment with this [claim] was allowed on the computer. */
    fun enrollProgress(claim: String): EnrollProgress =
        call(enrollRequest(claim).get()).use { res -> enrollProgressOf(res.code, body(res)) }

    /** `DELETE /api/enroll/request`: takes the enrollment with this [claim] back; one that has ended already (410) needs nothing. */
    fun withdrawEnrollment(claim: String) = call(enrollRequest(claim).delete()).use { res ->
        if (!res.isSuccessful && res.code != 410) throw GatewayException(res.code, bodyJson(res).str("error") ?: "http_${res.code}")
    }

    /** The waiting phone has no credential yet: its claim stands in for one. */
    private fun enrollRequest(claim: String): Request.Builder =
        Request.Builder().url(base.newBuilder().addPathSegments("api/enroll/request").build())
            .header("User-Agent", userAgent).header("Authorization", "Bearer $claim")

    /** `GET /api/app/version`: the app this gateway serves, or null when it serves none (or is older than APK serving). */
    fun appVersion(): ServedApp? = call(request("api/app/version").get()).use { res ->
        if (res.code == 404) return null
        val json = body(res)
        if (!res.isSuccessful) throw GatewayException(res.code, (json as? JsonObject)?.str("error") ?: "http_${res.code}")
        servedAppOf(json as? JsonObject ?: throw GatewayException(res.code, "malformed_app_version"))
    }

    /** `GET /api/settings/voice/install` (plan Todo 45, read only): the voice install status, or null from a gateway older than Todo 26. */
    fun voiceInstall(): VoiceInstallStatus? = call(request("api/settings/voice/install").get()).use { res ->
        if (res.code == 404) return null
        val json = body(res)
        if (!res.isSuccessful) throw GatewayException(res.code, (json as? JsonObject)?.str("error") ?: "http_${res.code}")
        (json as? JsonObject)?.let(::voiceInstallStatusOf) ?: throw GatewayException(res.code, "malformed_voice_install")
    }

    /** `GET /api/usage`: the usage of the signed-in accounts, or null from a gateway older than it (404). [usageFailureOf] reads what it throws. */
    fun usage(): Usage? = call(request("api/usage").get()).use { res ->
        if (res.code == 404) return null
        val json = body(res)
        if (!res.isSuccessful) throw GatewayException(res.code, (json as? JsonObject)?.str("error") ?: "http_${res.code}")
        usageOf(json) ?: throw GatewayException(res.code, "malformed_usage")
    }

    /** `GET /api/resources`: what the gateway's computer uses, or null from a gateway older than it (404). */
    fun resources(): Resources? = call(request("api/resources").get()).use { res ->
        if (res.code == 404) return null
        val json = body(res)
        if (!res.isSuccessful) throw GatewayException(res.code, (json as? JsonObject)?.str("error") ?: "http_${res.code}")
        resourcesOf(json) ?: throw GatewayException(res.code, "malformed_resources")
    }

    /**
     * `POST /api/app/download-link`: the APK link for the system browser. It is a 10-minute link on this gateway's own address,
     * but the browser does not know a pinned gateway's certificate, so there it is the release file on GitHub.
     */
    fun appDownloadLink(): String = call(request("api/app/download-link").post(ByteArray(0).toRequestBody())).use { res ->
        val json = bodyJson(res)
        if (!res.isSuccessful) throw GatewayException(res.code, json.str("error") ?: "http_${res.code}")
        val link = if (pin != null) json.str("url")?.takeIf(::isApkReleaseUrl)
        else json.str("path")?.takeIf(::isApkLinkPath)?.let { base.toString().trimEnd('/') + it }
        link ?: throw GatewayException(res.code, "malformed_download_link")
    }

    fun status(): PairingStatus = call(request("api/device/status").get()).use { pairingStatusOf(it.code, it.body?.string().orEmpty()) }

    fun memo(): Memo = GatewayJson.decodeFromJsonElement(Memo.serializer(), ok(request("api/memo").get()))

    /** `GET /api/profile`: the user's nickname and the agent's name and icon version the gateway keeps (improvement 87). */
    fun profile(): AgentProfile = mergeProfile(AgentProfile(), ok(request("api/profile").get()))

    /** `GET /api/profile/icon?v=<version>`: the agent icon's image bytes; a refusal (404 when none is set) throws. */
    fun profileIcon(version: String): ByteArray = call(request("api/profile/icon", "v" to version).get()).use { res ->
        if (!res.isSuccessful) throw GatewayException(res.code, bodyJson(res).str("error") ?: "http_${res.code}")
        res.body?.bytes()?.takeIf { it.isNotEmpty() } ?: throw GatewayException(res.code, "empty_icon")
    }

    /** `GET /api/settings/voice`: the gateway's voice setting, or null when it is unknown (older gateway, failure). */
    fun voiceEnabled(): Boolean? = runCatching {
        call(request("api/settings/voice").get()).use { voiceEnabledOf(it.code, it.body?.string().orEmpty()) }
    }.getOrNull()

    fun notificationSettings(): NotificationMode =
        notificationModeOf(ok(request("api/settings/notifications").get()))
            ?: throw GatewayException(200, "malformed_notification_settings")

    fun saveNotificationSettings(mode: NotificationMode): NotificationMode {
        val payload = buildJsonObject { put("mode", mode.wire) }
        return notificationModeOf(ok(request("api/settings/notifications").put(payload.toString().toRequestBody(JSON_TYPE))))
            ?: throw GatewayException(200, "malformed_notification_settings")
    }

    /** `GET /api/settings/fonts`: the gateway's fonts, or null when it is older than them (404, or an answer that is not a state). */
    fun fonts(): GatewayFonts? = call(request(FONTS_PATH).get()).use { res ->
        if (res.code == 404) return null
        val json = body(res)
        if (!res.isSuccessful) throw GatewayException(res.code, (json as? JsonObject)?.str("error") ?: "http_${res.code}")
        gatewayFontsOf(json)
    }

    /** `PUT /api/settings/fonts`: picks font [id] for the web and every app; null picks the default font. */
    fun selectFont(id: String?): GatewayFonts {
        val payload = buildJsonObject { put("selected", id) }
        return gatewayFontsOf(ok(request(FONTS_PATH).put(payload.toString().toRequestBody(JSON_TYPE))))
            ?: throw GatewayException(200, "malformed_fonts")
    }

    /** `GET /api/settings/fonts/<id>`: the font file's bytes. A file larger than [maxBytes] is not read to its end. */
    fun fontFile(id: String, maxBytes: Long): ByteArray {
        require(isFontId(id)) { "not a font id" }
        return call(request("$FONTS_PATH/$id").get()).use { res ->
            if (!res.isSuccessful) throw GatewayException(res.code, bodyJson(res).str("error") ?: "http_${res.code}")
            val source = res.body?.source() ?: throw GatewayException(res.code, "empty_font")
            if (source.request(maxBytes + 1)) throw GatewayException(res.code, "font_too_large")
            source.readByteArray()
        }
    }

    /** `GET /api/update/status` (plan Todo 22): the gateway's new version check, or null when it did not answer. */
    fun updateStatus(): JsonElement? = runCatching {
        call(request("api/update/status").get()).use { res -> if (res.isSuccessful) body(res) else null }
    }.getOrNull()

    /** `POST /api/update` (plan Todo 48): asks the gateway to update itself to [version]; a refusal is an answer, not a throw. */
    fun requestUpdate(version: String): UpdateAnswer =
        call(request("api/update").post(updateRequestBody(version).toRequestBody(JSON_TYPE))).use { updateAnswerOf(it.code, it.body?.string().orEmpty()) }

    /** `GET /api/update/state` (plan Todo 48): the update helper's last state, JSON null when none ran; a refusal throws. */
    fun updateState(): JsonElement = call(request("api/update/state").get()).use { res ->
        if (!res.isSuccessful) throw GatewayException(res.code, "http_${res.code}")
        body(res)
    }

    /** `GET /api/manual?lang=`: the user manual; an older gateway without the path answers 404 ([ManualResult.Missing]). */
    fun manual(lang: ManualLang): ManualResult =
        call(request("api/manual", "lang" to lang.query).get()).use { manualResultOf(it.code, it.body?.string().orEmpty()) }

    fun dismissWork(id: String): WorkStatus {
        val body = buildJsonObject { put("id", id) }
        return call(request("api/work-status/dismiss").post(body.toString().toRequestBody(JSON_TYPE))).use { res ->
            val json = body(res)
            if (!res.isSuccessful) throw GatewayException(res.code, (json as? JsonObject)?.str("error") ?: "http_${res.code}")
            workStatusOf(json) ?: throw GatewayException(res.code, "malformed_work_status")
        }
    }

    /** `GET /api/works/:id`: what the board does not show of one work. A work that is gone throws `work_not_found` (404). */
    fun workDetail(id: String): WorkDetail {
        val url = base.newBuilder().addPathSegments("api/works").addPathSegment(id).build()
        return workDetailOf(ok(withAuth(Request.Builder().url(url)).get())) ?: throw GatewayException(200, "malformed_work_detail")
    }

    /**
     * `PUT /api/memo` is a patch: a null [text] or [images] is left out and the gateway keeps that field; an empty
     * [images] list clears the photos. At least one of the two must be given.
     */
    fun saveMemo(text: String? = null, clientId: String, images: List<String>? = null): Memo {
        require(text != null || images != null) { "nothing to save" }
        val body = buildJsonObject {
            text?.let { put("text", it) }
            images?.let { list -> put("images", buildJsonArray { list.forEach { add(JsonPrimitive(it)) } }) }
            put("clientId", clientId)
        }
        return GatewayJson.decodeFromJsonElement(Memo.serializer(), ok(request("api/memo").put(body.toString().toRequestBody(JSON_TYPE))))
    }

    /** `PUT /api/bookmark`: [seq] is the stored message to mark, null removes the mark. The answer only says that it went well: `bookmark.updated` tells the state. */
    fun saveBookmark(seq: Long?) {
        ok(request("api/bookmark").put(buildJsonObject { put("seq", seq) }.toString().toRequestBody(JSON_TYPE)))
    }

    /** `GET /api/commands?conv=`: omo's slash commands and skills for the conversation's session; 503 while omo is away. */
    fun commands(conv: String): List<SlashCommand> = call(request("api/commands", "conv" to conv).get()).use { res ->
        val json = body(res)
        if (!res.isSuccessful) throw GatewayException(res.code, (json as? JsonObject)?.str("error") ?: "http_${res.code}")
        val list = json as? JsonArray ?: throw GatewayException(res.code, "malformed_commands")
        runCatching { list.map { GatewayJson.decodeFromJsonElement(SlashCommand.serializer(), it) } }
            .getOrElse { throw GatewayException(res.code, "malformed_commands") }
    }

    fun models(): ModelInfo = GatewayJson.decodeFromJsonElement(ModelInfo.serializer(), ok(request("api/model").get()))

    fun setModel(provider: String, modelId: String): ModelInfo {
        val body = buildJsonObject { put("provider", provider); put("modelId", modelId) }
        return GatewayJson.decodeFromJsonElement(ModelInfo.serializer(), ok(request("api/model").put(body.toString().toRequestBody(JSON_TYPE))))
    }

    /** `PUT /api/model/thinking`: the main chat answers its next messages at [level], one of [ModelInfo.thinkingLevels]. */
    fun setThinkingLevel(level: String): ModelInfo {
        val body = buildJsonObject { put("level", level) }
        return GatewayJson.decodeFromJsonElement(ModelInfo.serializer(), ok(request("api/model/thinking").put(body.toString().toRequestBody(JSON_TYPE))))
    }

    /** Uploads a recording; the gateway transcribes it and sends the text to [conv] as a voice message. Returns the transcript. */
    fun voice(conv: String, audio: ByteArray, filename: String, mime: String): String {
        val form = MultipartBody.Builder().setType(MultipartBody.FORM)
            .addFormDataPart("audio", filename, audio.toRequestBody(mime.toMediaType()))
            .build()
        return ok(request("api/voice", "conv" to conv).post(form)).str("text").orEmpty()
    }

    /** Uploads a prepared chat image (JPEG/PNG/GIF/WebP, at most 10 MiB) and returns the stored name for `input.text` `images`. */
    fun uploadImage(bytes: ByteArray, mime: String, filename: String): String {
        if (bytes.size > imageUploadMaxBytes) throw GatewayException(413, "prepared_image_too_large")
        val form = MultipartBody.Builder().setType(MultipartBody.FORM)
            .addFormDataPart("image", filename, bytes.toRequestBody(mime.toMediaType()))
            .build()
        return ok(request("api/upload").post(form)).str("name")?.takeIf { it.isNotBlank() }
            ?: throw GatewayException(200, "missing_name")
    }

    fun createHostPicker(conv: String, draft: String): HostPicker =
        GatewayJson.decodeFromJsonElement(HostPicker.serializer(), hostPost("api/host-file-pickers", buildJsonObject {
            put("convId", conv); put("draftId", draft)
        }))

    fun listHostFiles(picker: String, directory: String, query: String, hidden: Boolean, cursor: String? = null): HostListing =
        GatewayJson.decodeFromJsonElement(HostListing.serializer(), hostPost(hostPath("api/host-file-pickers", picker, "list"), buildJsonObject {
            put("directoryToken", directory); put("query", query); put("showHidden", hidden)
            cursor?.let { put("cursor", it) }
        }))

    fun selectHostFile(picker: String, entry: String, operationId: String): HostSelection =
        GatewayJson.decodeFromJsonElement(HostSelection.serializer(), hostPost(hostPath("api/host-file-pickers", picker, "select"), buildJsonObject {
            put("entryToken", entry); put("operationId", operationId)
        }))

    fun hostDocument(id: String): HostDocument =
        GatewayJson.decodeFromJsonElement(HostDocument.serializer(), ok(request(hostPath("api/attachments", id))
            .header("X-Zigmini-Host-Files", "1").get()))

    fun prepareHostDocument(id: String, revision: Long, operationId: String, encoding: String): JsonObject =
        hostPost(hostPath("api/attachments", id, "prepare"), buildJsonObject {
            put("expectedRevision", revision); put("operationId", operationId); put("encoding", encoding)
        })

    fun discardHostDocument(id: String, revision: Long): JsonObject =
        hostPost(hostPath("api/attachments", id, "discard"), buildJsonObject { put("expectedRevision", revision) })

    fun revokeHostDocument(id: String, grantId: String, revision: Long): HostRevocation =
        GatewayJson.decodeFromJsonElement(HostRevocation.serializer(), hostPost(hostPath("api/attachments", id, "revoke"), buildJsonObject {
            put("grantId", grantId); put("expectedRevision", revision)
        }))

    /** Download stays on this authenticated gateway, never a browser or document-provided URL. */
    fun downloadHostDocument(id: String, expectedSha256: String): ByteArray =
        call(request(hostPath("api/attachments", id, "download")).header("X-Zigmini-Host-Files", "1").get()).use { res ->
            if (!res.isSuccessful) throw GatewayException(res.code, bodyJson(res).str("error") ?: "http_${res.code}")
            val bytes = res.body?.source()?.let { source ->
                source.request(10485761)
                source.readByteArray(minOf(source.buffer.size, 10485761L))
            } ?: ByteArray(0)
            if (bytes.size > 10485760) throw GatewayException(413, "attachment_too_large")
            val digest = java.security.MessageDigest.getInstance("SHA-256").digest(bytes).joinToString("") { "%02x".format(it) }
            if (digest != expectedSha256) throw GatewayException(409, "attachment_digest_mismatch")
            bytes
        }

    private fun hostPath(prefix: String, id: String, action: String? = null): String {
        require(id.matches(Regex("[A-Za-z0-9_-]+"))) { "invalid_attachment_handle" }
        return "$prefix/$id" + (action?.let { "/$it" } ?: "")
    }

    private fun hostPost(path: String, payload: JsonObject): JsonObject =
        ok(request(path).header("X-Zigmini-Host-Files", "1").post(payload.toString().toRequestBody(JSON_TYPE)))

    /** `GET /api/decisions`: one keyset page of unresolved decisions and the server-wide counters. */
    fun decisions(limit: Int, cursor: String? = null): DecisionsPage {
        val query = listOfNotNull("limit" to limit.toString(), cursor?.let { "cursor" to it })
        return GatewayJson.decodeFromJsonElement(DecisionsPage.serializer(), ok(request("api/decisions", *query.toTypedArray()).get()))
    }

    /** `GET /api/decisions/:id`: the current canonical copy, including terminal decisions no longer in the inbox page. */
    fun decision(id: String): DecisionInfo {
        val url = base.newBuilder().addPathSegments("api/decisions").addPathSegment(id).build()
        return GatewayJson.decodeFromJsonElement(DecisionInfo.serializer(), ok(withAuth(Request.Builder().url(url)).get()))
    }

    /** `POST /api/decisions/:id/answer`. Gateway refusals come back as results; only a transport failure throws (outcome unknown). */
    fun answerDecision(id: String, answer: DecisionAnswerRequest): DecisionAnswerResult {
        val url = base.newBuilder().addPathSegments("api/decisions").addPathSegment(id).addPathSegment("answer").build()
        return call(withAuth(Request.Builder().url(url)).post(answer.toJson().toRequestBody(JSON_TYPE))).use { interpretAnswer(it.code, bodyJson(it)) }
    }

    /** `POST /api/decisions/:id/dismiss`: deletes an inbox item at the revision on screen; refusals come back as results. */
    fun dismissDecision(id: String, expectedRevision: Int): DecisionAnswerResult {
        val url = base.newBuilder().addPathSegments("api/decisions").addPathSegment(id).addPathSegment("dismiss").build()
        val body = buildJsonObject { put("expectedRevision", expectedRevision) }.toString().toRequestBody(JSON_TYPE)
        return call(withAuth(Request.Builder().url(url)).post(body)).use { interpretAnswer(it.code, bodyJson(it)) }
    }

    /** `GET /api/agents/:id/tool-permissions`: the agent's grants; the device credential is the owner principal. */
    fun toolPermissions(agentId: String, cursor: String? = null): AgentToolPermissions {
        val url = base.newBuilder().addPathSegments("api/agents").addPathSegment(agentId).addPathSegment("tool-permissions")
            .apply { cursor?.let { addQueryParameter("cursor", it) } }.build()
        return GatewayJson.decodeFromJsonElement(AgentToolPermissions.serializer(), ok(withAuth(Request.Builder().url(url)).get()))
    }

    /** `POST /api/agents/:id/tool-permissions/:grantId/revoke` at the revision on screen; refusals come back as results. */
    fun revokeToolGrant(agentId: String, grantId: String, operationId: String, expectedRevision: Int): ToolGrantRevokeResult {
        val url = base.newBuilder().addPathSegments("api/agents").addPathSegment(agentId).addPathSegment("tool-permissions")
            .addPathSegment(grantId).addPathSegment("revoke").build()
        val body = buildJsonObject { put("operationId", operationId); put("expectedRevision", expectedRevision) }.toString().toRequestBody(JSON_TYPE)
        return call(withAuth(Request.Builder().url(url)).post(body)).use { toolGrantRevokeOf(it.code, bodyJson(it)) }
    }

    /** Older gateways only expose the enabled setting. Successful allowed-values discovery proves remembering support. */
    fun securityRememberSupported(): Boolean = runCatching { securityAllowedValues(); true }.getOrDefault(false)

    fun securityHolds(): SecurityHoldsPage =
        GatewayJson.decodeFromJsonElement(SecurityHoldsPage.serializer(), ok(request("api/security-check/held").get()))

    fun securityHold(id: String): SecurityHold? {
        val url = base.newBuilder().addPathSegments("api/security-check/held").addPathSegment(id).build()
        return call(withAuth(Request.Builder().url(url)).get()).use { res ->
            if (res.code == 404) return@use null
            val json = bodyJson(res)
            if (!res.isSuccessful) throw GatewayException(res.code, json.str("error") ?: "http_${res.code}")
            securityHoldResult(res.code, json).held ?: throw GatewayException(res.code, "malformed_security_hold")
        }
    }

    /** Both success and error bodies can carry authoritative state. A missing receipt is not proof of non-delivery. */
    fun decideSecurityHold(id: String, send: Boolean, remember: Boolean? = null,
        expectedRevision: Int? = null, submissionId: String? = null): SecurityHoldResult {
        val url = base.newBuilder().addPathSegments("api/security-check/held").addPathSegment(id).build()
        val payload = buildJsonObject {
            securityIntent(send, remember).forEach { (key, value) -> put(key, value) }
            if (expectedRevision != null && submissionId != null) {
                put("expectedRevision", expectedRevision)
                put("submissionId", submissionId)
            }
        }
        val body = payload.toString().toRequestBody(JSON_TYPE)
        return call(withAuth(Request.Builder().url(url)).post(body)).use { res ->
            securityHoldResult(res.code, bodyJson(res))
        }
    }

    /** Compatibility for older callers: send-only never implies consent to remember. */
    fun decideHeld(id: String, send: Boolean): String? = decideSecurityHold(id, send).held?.status?.let {
        when (it) { "sent" -> "sent"; "cancelled" -> "dropped"; else -> null }
    }

    fun securityAllowedValues(): SecurityAllowedPage =
        GatewayJson.decodeFromJsonElement(SecurityAllowedPage.serializer(), ok(request("api/settings/security-check/allowed-values").get()))

    fun securityBaseline(): SecurityBaselinePage =
        GatewayJson.decodeFromJsonElement(SecurityBaselinePage.serializer(), ok(request("api/settings/security-check/baseline").get()))

    fun removeSecurityBaselineTerm(id: String, expectedRevision: Int) {
        val url = base.newBuilder().addPathSegments("api/settings/security-check/baseline").addPathSegment(id).build()
        val body = buildJsonObject { put("expectedRevision", expectedRevision) }.toString().toRequestBody(JSON_TYPE)
        ok(withAuth(Request.Builder().url(url)).delete(body))
    }

    fun removeSecurityAllowedValue(id: String?, expectedRevision: Int) {
        val url = base.newBuilder().addPathSegments("api/settings/security-check/allowed-values")
            .apply { if (id != null) addPathSegment(id) }.build()
        val body = buildJsonObject { put("expectedRevision", expectedRevision) }.toString().toRequestBody(JSON_TYPE)
        ok(withAuth(Request.Builder().url(url)).delete(body))
    }

    fun ttsSummary(text: String): String = ok(postJson("api/tts/summary", text)).str("summary").orEmpty()

    fun tts(text: String): ByteArray = call(postJson("api/tts", text)).use { res ->
        if (!res.isSuccessful) throw GatewayException(res.code, bodyJson(res).str("error") ?: "http_${res.code}")
        res.body?.bytes() ?: ByteArray(0)
    }

    /** [notifyOnly]: a background connection that gets reminders only, none of the chat traffic. */
    fun socketRequest(notifyOnly: Boolean = false): Request {
        val http = base.newBuilder().addPathSegment("ws").apply { if (notifyOnly) addQueryParameter("role", "notify") }.build()
        val url = http.toString().replaceFirst(Regex("^http"), "ws")
        return withAuth(Request.Builder().url(url)).build()
    }

    private fun postJson(path: String, text: String): Request.Builder =
        request(path).post(buildJsonObject { put("text", text) }.toString().toRequestBody(JSON_TYPE))

    private fun request(path: String, vararg query: Pair<String, String>): Request.Builder {
        val url = base.newBuilder().addPathSegments(path).apply { query.forEach { (k, v) -> addQueryParameter(k, v) } }.build()
        return withAuth(Request.Builder().url(url))
    }

    /** The headers that carry this device's credential; empty without one. They go only to [base], through [http]. */
    fun authHeaders(): Map<String, String> {
        val value = credential() ?: return emptyMap()
        return buildMap {
            put("Authorization", "Bearer $value")
            if (legacyCookie()) put("Cookie", "$DEVICE_COOKIE=$value")
        }
    }

    private fun withAuth(b: Request.Builder): Request.Builder {
        b.header("User-Agent", userAgent)
        b.header("X-Zigmini-Features", AGENT_TOOL_FEATURE)
        authHeaders().forEach { (name, value) -> b.header(name, value) }
        return b
    }

    private fun call(b: Request.Builder): Response = http.newCall(b.build()).execute()

    private fun ok(b: Request.Builder): JsonObject = call(b).use { res ->
        val json = bodyJson(res)
        if (!res.isSuccessful) throw GatewayException(res.code, json.str("error") ?: "http_${res.code}")
        json
    }

    /** The parsed body, or [JsonNull] when it is empty or not JSON. */
    private fun body(res: Response): JsonElement =
        runCatching { GatewayJson.parseToJsonElement(res.body?.string().orEmpty()) }.getOrDefault(JsonNull)

    private fun bodyJson(res: Response): JsonObject = body(res) as? JsonObject ?: JsonObject(emptyMap())

    companion object {
        fun defaultHttpClient(): OkHttpClient = OkHttpClient.Builder()
            .connectTimeout(10, TimeUnit.SECONDS)
            .readTimeout(90, TimeUnit.SECONDS)
            .writeTimeout(60, TimeUnit.SECONDS)
            .build()
    }
}

/** `/ws` with reconnect. Sends `hello` on every (re)connect; stops for good when the gateway rejects the device. */
class GatewaySocket(
    private val api: GatewayApi,
    private val version: String,
    private val listener: Listener,
    private val notifyOnly: Boolean = false,
    /** Test seam for the websocket transport; production opens every connection through the shared OkHttp client. */
    private val open: ((Request, WebSocketListener) -> WebSocket)? = null,
) {
    enum class State { CONNECTING, OPEN, CLOSED, UNAUTHORIZED }

    sealed interface Failure {
        data object Closed : Failure
        data object Rejected : Failure
        data class Transport(val cause: Throwable, val httpStatus: Int?) : Failure
    }

    interface Listener {
        fun onState(state: State)
        fun onFailure(state: State, failure: Failure) = onState(state)
        fun onEnvelope(envelope: Envelope)
    }

    // The HTTP upgrade needs the normal read timeout. OkHttp disables it for the stream once the upgrade succeeds.
    private val client = api.http.newBuilder().pingInterval(20, TimeUnit.SECONDS).build()
    private val scheduler = Executors.newSingleThreadScheduledExecutor { r -> Thread(r, "zgw-socket").apply { isDaemon = true } }

    @Volatile private var socket: WebSocket? = null
    @Volatile private var stopped = true
    @Volatile private var retryMs = 1_000L
    /**
     * The connection generation: bumped before every connect and before a connection is replaced or stopped. Callbacks
     * carry the generation they were registered under and fall silent once it is over, so a replaced socket's late open,
     * frame or close cannot reach the listener as if it were the current connection.
     */
    private val generation = AtomicLong()
    /** Makes opening a connection and publishing it in [socket] one step for [stop], so a stop cannot miss a connection being opened. */
    private val lock = Any()

    fun start() {
        stopped = false
        connect()
    }

    fun stop() = synchronized(lock) {
        stopped = true
        generation.incrementAndGet()
        socket?.close(1000, "bye")
        socket = null
    }

    fun send(text: String): Boolean = socket?.send(text) ?: false

    /** Drops the current attempt and any pending backoff and connects right away (e.g. when the network comes back). */
    fun reconnectNow() {
        scheduler.execute {
            if (stopped) return@execute
            pending?.cancel(false)
            pending = null
            generation.incrementAndGet()
            val old = socket
            socket = null
            old?.cancel()
            connect()
        }
    }

    @Volatile private var pending: ScheduledFuture<*>? = null

    private fun connect() {
        if (stopped) return
        val attempt = generation.incrementAndGet()
        listener.onState(State.CONNECTING)
        synchronized(lock) {
            if (stopped || attempt != generation.get()) return
            socket = opened(attempt)
        }
    }

    private fun opened(attempt: Long): WebSocket =
        (open ?: client::newWebSocket)(api.socketRequest(notifyOnly), object : WebSocketListener() {
            override fun onOpen(webSocket: WebSocket, response: Response) {
                if (attempt != generation.get()) {
                    // Opened after it was replaced or stopped: nobody wants this connection any more.
                    webSocket.cancel()
                    return
                }
                retryMs = 1_000L
                listener.onState(State.OPEN)
                webSocket.send(ClientMessages.hello(version, notifyOnly))
            }

            override fun onMessage(webSocket: WebSocket, text: String) {
                if (attempt != generation.get()) return
                parseEnvelope(text)?.let(listener::onEnvelope)
            }

            override fun onClosing(webSocket: WebSocket, code: Int, reason: String) {
                webSocket.close(1000, null)
                lost(attempt, webSocket, if (code == 4401) Failure.Rejected else Failure.Closed)
            }

            override fun onFailure(webSocket: WebSocket, t: Throwable, response: Response?) {
                val failure = when (response?.code) {
                    401, 403 -> Failure.Rejected
                    else -> Failure.Transport(t, response?.code)
                }
                lost(attempt, webSocket, failure)
            }
        })

    private fun lost(attempt: Long, webSocket: WebSocket, failure: Failure) {
        val state = synchronized(lock) {
            if (attempt != generation.get() || webSocket !== socket) return
            socket = null
            if (failure == Failure.Rejected) {
                stopped = true
                State.UNAUTHORIZED
            } else State.CLOSED
        }
        // The notification listener can hold its own lock while calling stop(); never call it with our lock held.
        listener.onFailure(state, failure)
        synchronized(lock) {
            if (stopped || attempt != generation.get()) return
            val delay = retryMs
            retryMs = (retryMs * 2).coerceAtMost(15_000L)
            // Skip if a reconnectNow()/start() already opened a newer socket meanwhile, so no second connection leaks.
            pending = scheduler.schedule({ if (socket == null) connect() }, delay, TimeUnit.MILLISECONDS)
        }
    }
}
