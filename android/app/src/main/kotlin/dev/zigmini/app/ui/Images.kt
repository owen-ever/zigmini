package dev.zigmini.app.ui

import dev.zigmini.core.I18n
import dev.zigmini.core.strings.ChatPageStrings
import dev.zigmini.core.strings.ImagesStrings

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.util.LruCache
import android.widget.Toast
import androidx.compose.foundation.Image
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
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
import androidx.compose.material3.Icon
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
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.zigmini.core.AnswerPart
import dev.zigmini.core.GatewayApi
import dev.zigmini.core.resolveImageUrl
import dev.zigmini.core.splitImages
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.MainScope
import kotlinx.coroutines.withContext
import okhttp3.OkHttpClient
import okhttp3.Request
import java.util.concurrent.TimeUnit

fun interface ImageLoader {
    suspend fun load(url: String): ImageBitmap?

    /** Saves the original bytes of [url] to the phone's gallery; false when that is not possible. */
    suspend fun save(url: String): Boolean = false
}

private const val MAX_BYTES = 8 * 1024 * 1024
private const val MAX_SIDE = 1600

/** How one image URL is fetched: the gateway's own client and credential [headers] for its URLs, a normal client and none for others. */
class ImageAccess(val http: OkHttpClient, val headers: Map<String, String> = emptyMap())

/**
 * [accessFor] returns the client and the credential headers for a URL; only the gateway server should get the headers.
 * [userAgent] identifies the app: the gateway's LAN port and public domain refuse any other client.
 */
class HttpImageLoader(
    private val userAgent: String? = null,
    private val saver: ((bytes: ByteArray, mime: String, name: String) -> Unit)? = null,
    private val accessFor: (String) -> ImageAccess,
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
        val access = accessFor(url)
        val http = access.http.newBuilder()
            .connectTimeout(5, TimeUnit.SECONDS)
            .readTimeout(10, TimeUnit.SECONDS)
            .followRedirects(false)
            .build()
        val request = Request.Builder().url(url)
        userAgent?.let { request.header("User-Agent", it) }
        access.headers.forEach { (name, value) -> request.header(name, value) }
        return http.newCall(request.build()).execute().use { res ->
            if (!res.isSuccessful) return null
            val mime = res.header("Content-Type")?.substringBefore(';')?.trim()?.lowercase()?.takeIf { it.startsWith("image/") } ?: mimeOf(url) ?: return null
            val source = res.body?.source() ?: return null
            if (source.request(MAX_BYTES + 1L)) return null
            source.readByteArray() to mime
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

val LocalImageLoader = staticCompositionLocalOf<ImageLoader> {
    val http = GatewayApi.defaultHttpClient()
    HttpImageLoader { ImageAccess(http) }
}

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

/** The saves that run now, wherever the image was pressed. */
private val saves = ImageSaves(MainScope())

/** A press that saves an image: whether its save still [runs], and what the press does. */
internal class ImageSave(val runs: Boolean, val press: () -> Unit)

/** The save of the image at [url] to the gallery, which says how it ended: for an image of the chat and for a photo of the memo. */
@Composable
internal fun imageSave(url: String): ImageSave {
    val loader = LocalImageLoader.current
    val context = LocalContext.current.applicationContext
    val lang = LocalUiLanguage.current
    return ImageSave(saves.isSaving(url)) {
        saves.start(url, loader::save) { notice -> Toast.makeText(context, I18n.t(ImagesStrings, notice, lang), Toast.LENGTH_SHORT).show() }
    }
}

@Composable
private fun SaveButton(url: String, modifier: Modifier) {
    val save = imageSave(url)
    val label = tr(ChatPageStrings, "chatPage.image.save")
    // The round scrim is 34dp, 6dp from the corner of the picture; a finger gets 44dp around it.
    Box(
        modifier.padding(1.dp).size(44.dp)
            .clickable(enabled = !save.runs, onClick = save.press)
            .semantics { contentDescription = label }
            .testTag("chat-image-save"),
        contentAlignment = Alignment.Center,
    ) {
        Box(Modifier.size(34.dp).clip(CircleShape).background(Color.Black.copy(alpha = 0.6f)), contentAlignment = Alignment.Center) {
            if (save.runs) Text("…", color = Color.White, fontSize = 16.sp)
            else Icon(ZigIcons.Download, contentDescription = null, tint = Color.White, modifier = Modifier.size(18.dp))
        }
    }
}

private sealed interface Loaded {
    data object Loading : Loaded
    data object Failed : Loaded
    data class Done(val image: ImageBitmap) : Loaded
}

@Composable
internal fun ChatImage(alt: String, url: String?, original: String, maxWidth: Dp = 280.dp, openOnTap: Boolean = true) {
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
            if (url != null) SaveButton(url, Modifier.align(Alignment.BottomEnd))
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
