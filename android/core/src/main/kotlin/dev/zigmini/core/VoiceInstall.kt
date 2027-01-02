package dev.zigmini.core

import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.intOrNull
import kotlinx.serialization.json.longOrNull

/** One `voice.install.progress` frame (plan Todo 26): state idle, running, done or failed; step [index] of [total]. */
data class VoiceInstallProgress(val state: String, val index: Int, val total: Int, val message: String, val error: String?)

/**
 * `GET /api/settings/voice/install` as the app reads it (plan Todo 45). [installable] false: a checkout or Docker run,
 * whose voice the Mac's host scripts set up, so there is nothing to install. A Windows PC answers the same and has no such
 * scripts: there it means that the gateway has no voice ([voiceStatusViewOf]).
 */
data class VoiceInstallStatus(val installable: Boolean, val installed: Boolean, val estimateBytes: Long, val progress: VoiceInstallProgress?)

/** What the app's voice status row shows. The app only shows it: installing and on/off are web settings on the Mac. */
sealed interface VoiceStatusView {
    data class NotInstalled(val sizeGb: Long, val failure: String?) : VoiceStatusView
    data class Installing(val percent: Int, val stage: String) : VoiceStatusView
    data class Installed(val on: Boolean) : VoiceStatusView
    data class HostManaged(val on: Boolean) : VoiceStatusView
}

private val PROGRESS_STATES = setOf("idle", "running", "done", "failed")
private const val GIB = 1024L * 1024 * 1024

private fun JsonObject.number(key: String): JsonPrimitive? = (this[key] as? JsonPrimitive)?.takeIf { !it.isString }
private fun JsonObject.text(key: String): String? = (this[key] as? JsonPrimitive)?.takeIf { it.isString }?.content

/** The progress a frame (or the status answer) carries, or null when it is not a well-formed progress. */
fun voiceInstallProgressOf(data: JsonElement?): VoiceInstallProgress? {
    val json = data as? JsonObject ?: return null
    val state = json.text("state")?.takeIf { it in PROGRESS_STATES } ?: return null
    val index = json.number("index")?.intOrNull ?: return null
    val total = json.number("total")?.intOrNull ?: return null
    val message = json.text("message") ?: return null
    return VoiceInstallProgress(state, index, total, message, json.text("error"))
}

/** The status answer, or null when it is malformed. */
fun voiceInstallStatusOf(body: JsonObject): VoiceInstallStatus? {
    val installable = body.number("installable")?.booleanOrNull ?: return null
    if (!installable) return VoiceInstallStatus(installable = false, installed = false, estimateBytes = 0, progress = null)
    val installed = body.number("installed")?.booleanOrNull ?: return null
    val estimate = body.number("estimateBytes")?.longOrNull?.takeIf { it >= 0 } ?: return null
    return VoiceInstallStatus(installable = true, installed = installed, estimateBytes = estimate, progress = voiceInstallProgressOf(body["progress"]))
}

/** The status after a progress frame; a finished install counts as installed. A host-managed status takes no progress. */
fun withVoiceProgress(status: VoiceInstallStatus, progress: VoiceInstallProgress): VoiceInstallStatus =
    if (!status.installable) status else VoiceInstallStatus(status.installable, status.installed || progress.state == "done", status.estimateBytes, progress)

/** Step [index] of [total] is running, so the steps before it are done: 0 to 99 (100 is shown as installed). */
fun installPercent(index: Int, total: Int): Int = if (total <= 0) 0 else ((index - 1) * 100 / total).coerceIn(0, 99)

/** Bytes as whole GiB, rounded half up (the web shows the same estimate as 약 8GB). */
fun gibibytes(bytes: Long): Long = (bytes + GIB / 2) / GIB

/**
 * The row for [status] with the gateway's voice setting [voiceOn]; null (no row) while the status is unknown, and for a gateway
 * [onWindows] that cannot install voice (bug 1072). One that can gets its row like a Mac.
 */
fun voiceStatusViewOf(status: VoiceInstallStatus?, voiceOn: Boolean, onWindows: Boolean): VoiceStatusView? {
    if (status == null) return null
    if (!status.installable) return if (onWindows) null else VoiceStatusView.HostManaged(voiceOn)
    if (status.installed) return VoiceStatusView.Installed(voiceOn)
    val progress = status.progress
    if (progress != null && progress.state == "running") return VoiceStatusView.Installing(installPercent(progress.index, progress.total), progress.message)
    val failure = if (progress != null && progress.state == "failed") progress.error ?: progress.message else null
    return VoiceStatusView.NotInstalled(gibibytes(status.estimateBytes), failure)
}
