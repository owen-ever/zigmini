package dev.zigmini.app.ui

import androidx.compose.runtime.mutableStateSetOf
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.launch

/**
 * The images that are being saved to the phone's gallery, by URL (improvement 897). One save of an image runs at a time,
 * wherever and however often it is pressed. A save belongs to [scope] and not to its button, so its end is told also when
 * the memo closes or the phone folds meanwhile.
 */
internal class ImageSaves(private val scope: CoroutineScope) {
    private val running = mutableStateSetOf<String>()

    fun isSaving(url: String): Boolean = url in running

    /** Saves [url] with [save]; [tell] gets the key of the text that says how it ended (`ImagesStrings`). */
    fun start(url: String, save: suspend (String) -> Boolean, tell: (String) -> Unit) {
        if (!running.add(url)) return
        scope.launch {
            val saved = save(url)
            running.remove(url)
            tell(if (saved) "images.saved" else "images.saveFailed")
        }
    }
}
