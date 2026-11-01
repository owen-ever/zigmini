package dev.zigmini.app.ui

import dev.zigmini.core.I18n
import dev.zigmini.core.strings.ImagesStrings

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.util.LruCache
import android.widget.Toast
import androidx.compose.foundation.Image
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import kotlinx.coroutines.launch
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.produceState
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.zigmini.core.AnswerPart
import dev.zigmini.core.resolveImageUrl
import dev.zigmini.core.splitImages
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import java.net.HttpURLConnection
import java.net.URL

fun interface ImageLoader {
    suspend fun load(url: String): ImageBitmap?

    /** Saves the original bytes of [url] to the phone's gallery; false when that is not possible. */
    suspend fun save(url: String): Boolean = false
}

private const val MAX_BYTES = 8 * 1024 * 1024
private const val MAX_SIDE = 1600

/**
 * [headersFor] returns the credential headers for a URL, or none; only the gateway server should get them.
 * [userAgent] identifies the app: the gateway's LAN port and public domain refuse any other client.
 */
class HttpImageLoader(
    private val userAgent: String? = null,
    private val saver: ((bytes: ByteArray, mime: String, name: String) -> Unit)? = null,
    private val headersFor: (String) -> Map<String, String> = { emptyMap() },
) : ImageLoader {
    private val cache = LruCache<String, ImageBitmap>(24)

    override suspend fun load(url: String): ImageBitmap? {
        cache.get(url)?.let { return it }
        val image = withContext(Dispatchers.IO) { runCatching { fetch(url) }.getOrNull() } ?: return null
        cache.put(url, image)
        return image
    }

    override suspend fun save(url: String): Boolean {
        val save = saver ?: return false
        return withContext(Dispatchers.IO) {
            runCatching {
                val (bytes, mime) = download(url) ?: return@runCatching false
                save(bytes, mime, fileName(url, mime))
                true
            }.getOrDefault(false)
        }
    }

    private fun fetch(url: String): ImageBitmap? {
        val bytes = download(url)?.first ?: return null
        val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        BitmapFactory.decodeByteArray(bytes, 0, bytes.size, bounds)
        var sample = 1
        while (maxOf(bounds.outWidth, bounds.outHeight) / sample > MAX_SIDE) sample *= 2
        val bitmap: Bitmap = BitmapFactory.decodeByteArray(bytes, 0, bytes.size, BitmapFactory.Options().apply { inSampleSize = sample })
            ?: return null
        return bitmap.asImageBitmap()
    }

    /** The body and its image mime type, or null for a non-2xx, non-image or oversized response. */
    private fun download(url: String): Pair<ByteArray, String>? {
        val conn = URL(url).openConnection() as HttpURLConnection
        conn.connectTimeout = 5_000
        conn.readTimeout = 10_000
        conn.instanceFollowRedirects = false
        userAgent?.let { conn.setRequestProperty("User-Agent", it) }
        headersFor(url).forEach { (name, value) -> conn.setRequestProperty(name, value) }
        try {
            if (conn.responseCode !in 200..299) return null
            val mime = conn.contentType?.substringBefore(';')?.trim()?.lowercase()?.takeIf { it.startsWith("image/") } ?: mimeOf(url) ?: return null
            val out = java.io.ByteArrayOutputStream()
            conn.inputStream.use { input ->
                val buf = ByteArray(16 * 1024)
                while (true) {
                    val n = input.read(buf)
                    if (n < 0) break
                    out.write(buf, 0, n)
                    if (out.size() > MAX_BYTES) return null
                }
            }
            return out.toByteArray() to mime
        } finally {
            conn.disconnect()
        }
    }
}

private val EXTENSIONS = mapOf("png" to "image/png", "jpg" to "image/jpeg", "jpeg" to "image/jpeg", "gif" to "image/gif", "webp" to "image/webp")

private fun lastSegment(url: String) = url.substringBefore('?').substringBefore('#').substringAfterLast('/')

private fun mimeOf(url: String) = EXTENSIONS[lastSegment(url).substringAfterLast('.', "").lowercase()]

internal fun fileName(url: String, mime: String): String {
    val base = lastSegment(url).filter { it.isLetterOrDigit() || it in "._-" }.ifBlank { "zigmini-${System.currentTimeMillis()}" }
    if (mimeOf(base) != null) return base
    val ext = EXTENSIONS.entries.firstOrNull { it.value == mime }?.key ?: "img"
    return "$base.$ext"
}

val LocalImageLoader = staticCompositionLocalOf<ImageLoader> { HttpImageLoader() }

@Composable
fun AnswerText(text: String, serverUrl: String, streaming: Boolean, body: @Composable (String, Boolean) -> Unit) {
    val parts = splitImages(text)
    if (parts.size == 1 && parts[0] is AnswerPart.Text) {
        body(text, streaming)
        return
    }
    Column {
        for ((index, part) in parts.withIndex()) when (part) {
            is AnswerPart.Text -> body(part.text, streaming && index == parts.lastIndex)
            is AnswerPart.Image -> {
                ChatImage(part.alt, resolveImageUrl(part.url, serverUrl), part.url)
                if (streaming && index == parts.lastIndex) body("", true)
            }
        }
    }
}

/** Photos the user sent, stored by the gateway under `/api/media/<name>`. */
@Composable
fun UserImages(names: List<String>, serverUrl: String) {
    Column {
        for (name in names) ChatImage("", resolveImageUrl("/api/media/$name", serverUrl), name, maxWidth = 220.dp, openOnTap = false)
    }
}

@Composable
private fun SaveButton(url: String, loader: ImageLoader, modifier: Modifier) {
    val context = LocalContext.current
    val lang = LocalUiLanguage.current
    val scope = rememberCoroutineScope()
    var saving by remember { mutableStateOf(false) }
    Box(
        modifier.padding(6.dp).size(34.dp).clip(CircleShape).background(Color.Black.copy(alpha = 0.6f))
            .clickable(enabled = !saving) {
                saving = true
                scope.launch {
                    val ok = loader.save(url)
                    saving = false
                    Toast.makeText(context, I18n.t(ImagesStrings, if (ok) "images.saved" else "images.saveFailed", lang), Toast.LENGTH_SHORT).show()
                }
            }
            .testTag("chat-image-save"),
        contentAlignment = Alignment.Center,
    ) { Text(if (saving) "…" else "⬇", color = Color.White, fontSize = 16.sp) }
}

private sealed interface Loaded {
    data object Loading : Loaded
    data object Failed : Loaded
    data class Done(val image: ImageBitmap) : Loaded
}

@Composable
private fun ChatImage(alt: String, url: String?, original: String, maxWidth: Dp = 280.dp, openOnTap: Boolean = true) {
    val loader = LocalImageLoader.current
    val uri = LocalUriHandler.current
    val loaded by produceState<Loaded>(Loaded.Loading, url, loader) {
        value = url?.let { loader.load(it) }?.let { Loaded.Done(it) } ?: Loaded.Failed
    }
    val shape = RoundedCornerShape(8.dp)
    val frame = Modifier.padding(vertical = 6.dp).widthIn(max = maxWidth).fillMaxWidth().clip(shape)
    when (val state = loaded) {
        is Loaded.Done -> Box(frame.aspectRatio(state.image.width.toFloat() / state.image.height.coerceAtLeast(1))) {
            Image(
                state.image,
                contentDescription = alt,
                contentScale = ContentScale.Fit,
                modifier = Modifier.fillMaxSize()
                    .clickable(enabled = openOnTap && url != null) { url?.let { runCatching { uri.openUri(it) } } }
                    .testTag("chat-image"),
            )
            if (url != null) SaveButton(url, loader, Modifier.align(Alignment.BottomEnd))
        }
        Loaded.Loading -> Box(frame.height(120.dp).background(Zig.deep).testTag("chat-image-loading"), contentAlignment = Alignment.Center) {
            Text(tr(ImagesStrings, "images.loading"), color = Zig.muted, fontSize = 13.sp)
        }
        Loaded.Failed -> Text(
            tr(ImagesStrings, "images.failed", "alt" to alt.ifBlank { tr(ImagesStrings, "images.alt") }, "url" to (url ?: original)),
            color = Zig.muted,
            fontSize = 13.sp,
            modifier = Modifier.padding(vertical = 4.dp).testTag("chat-image-failed"),
        )
    }
}
