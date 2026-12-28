package dev.zigmini.core

import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.intOrNull

/** The app the active gateway serves (`GET /api/app/version`, plan Todo 20). */
data class ServedApp(val versionCode: Int, val versionName: String, val sha256: String)

private val SHA256 = Regex("[0-9a-f]{64}")
private val VERSION_NAME = Regex("[0-9A-Za-z][0-9A-Za-z.+-]{0,63}")
private val APK_LINK_PATH = Regex("/app/zigmini\\.apk\\?t=[A-Za-z0-9_-]{16,128}")
private val APK_RELEASE_URL = Regex("https://github\\.com/[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+/releases/download/v[0-9A-Za-z.+-]+/zigmini\\.apk")

fun isServedApp(versionCode: Int, versionName: String, sha256: String): Boolean =
    versionCode > 0 && VERSION_NAME.matches(versionName) && SHA256.matches(sha256)

/** The served app from the version answer, or null when the gateway serves none or the answer is malformed. */
fun servedAppOf(body: JsonObject): ServedApp? {
    if ((body["available"] as? JsonPrimitive)?.content != "true") return null
    val code = (body["versionCode"] as? JsonPrimitive)?.takeIf { !it.isString }?.intOrNull ?: return null
    val name = (body["versionName"] as? JsonPrimitive)?.takeIf { it.isString }?.content ?: return null
    val sha = (body["sha256"] as? JsonPrimitive)?.takeIf { it.isString }?.content ?: return null
    if (!isServedApp(code, name, sha)) return null
    return ServedApp(code, name, sha)
}

/** The "새 앱 버전" notice shows only when the gateway serves a higher version code than the one installed. */
fun offersAppUpdate(installedCode: Int, served: ServedApp?): Boolean = served != null && served.versionCode > installedCode

/** A download link path from `POST /api/app/download-link`: only the APK path with one link token. */
fun isApkLinkPath(path: String): Boolean = APK_LINK_PATH.matches(path)

/** A download link url from `POST /api/app/download-link`: only the APK of a release on GitHub. */
fun isApkReleaseUrl(url: String): Boolean = APK_RELEASE_URL.matches(url)
