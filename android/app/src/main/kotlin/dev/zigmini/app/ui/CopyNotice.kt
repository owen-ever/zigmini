package dev.zigmini.app.ui

import android.content.ClipData
import android.os.Build
import android.util.Log
import androidx.compose.ui.platform.ClipEntry
import androidx.compose.ui.platform.Clipboard
import kotlinx.coroutines.CancellationException

/**
 * Bug 84: Android 13 (API 33) and newer confirm every clipboard write with their own system notice, so the app shows
 * its own copy notice only below that (the Android guidance). The clipboard write itself happens on every version.
 */
fun showsAppCopyNotice(sdk: Int = Build.VERSION.SDK_INT): Boolean = sdk < Build.VERSION_CODES.TIRAMISU

/** Puts [text] on the clipboard under [name], or returns false when Android refuses it, such as a text over its size limit. */
internal suspend fun Clipboard.takes(name: String, text: String): Boolean = try {
    setClipEntry(ClipEntry(ClipData.newPlainText(name, text)))
    true
} catch (e: CancellationException) {
    throw e
} catch (e: RuntimeException) {
    Log.w("Clipboard", "Android refused the copy", e)
    false
}
