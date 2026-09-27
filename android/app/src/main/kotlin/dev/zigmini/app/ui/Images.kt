package dev.zigmini.app.ui

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.util.LruCache
import androidx.compose.foundation.Image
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
}

private const val MAX_BYTES = 8 * 1024 * 1024
private const val MAX_SIDE = 1600

/**
 * [cookieFor] returns the Cookie header for a URL, or null; only the gateway server should get one.
 * [userAgent] identifies the app: the gateway's LAN port and public domain refuse any other client.
 */
class HttpImageLoader(
    private val userAgent: String? = null,
    private val cookieFor: (String) -> String? = { null },
) : ImageLoader {
    private val cache = LruCache<String, ImageBitmap>(24)

    override suspend fun load(url: String): ImageBitmap? {
        cache.get(url)?.let { return it }
        val image = withContext(Dispatchers.IO) { runCatching { fetch(url) }.getOrNull() } ?: return null
        cache.put(url, image)
        return image
    }

    private fun fetch(url: String): ImageBitmap? {
        val conn = URL(url).openConnection() as HttpURLConnection
        conn.connectTimeout = 5_000
        conn.readTimeout = 10_000
        conn.instanceFollowRedirects = false
        userAgent?.let { conn.setRequestProperty("User-Agent", it) }
        cookieFor(url)?.let { conn.setRequestProperty("Cookie", it) }
        try {
            if (conn.responseCode !in 200..299) return null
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
            val bytes = out.toByteArray()
            val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
            BitmapFactory.decodeByteArray(bytes, 0, bytes.size, bounds)
            var sample = 1
            while (maxOf(bounds.outWidth, bounds.outHeight) / sample > MAX_SIDE) sample *= 2
            val bitmap: Bitmap = BitmapFactory.decodeByteArray(bytes, 0, bytes.size, BitmapFactory.Options().apply { inSampleSize = sample })
                ?: return null
            return bitmap.asImageBitmap()
        } finally {
            conn.disconnect()
        }
    }
}

val LocalImageLoader = staticCompositionLocalOf<ImageLoader> { HttpImageLoader() }

@Composable
fun AnswerText(text: String, serverUrl: String, body: @Composable (String) -> Unit) {
    val parts = splitImages(text)
    if (parts.size == 1 && parts[0] is AnswerPart.Text) {
        body(text)
        return
    }
    Column {
        for (part in parts) when (part) {
            is AnswerPart.Text -> body(part.text)
            is AnswerPart.Image -> ChatImage(part.alt, resolveImageUrl(part.url, serverUrl), part.url)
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
        is Loaded.Done -> Image(
            state.image,
            contentDescription = alt,
            contentScale = ContentScale.Fit,
            modifier = frame
                .aspectRatio(state.image.width.toFloat() / state.image.height.coerceAtLeast(1))
                .clickable(enabled = openOnTap && url != null) { url?.let { runCatching { uri.openUri(it) } } }
                .testTag("chat-image"),
        )
        Loaded.Loading -> Box(frame.height(120.dp).background(Zig.deep).testTag("chat-image-loading"), contentAlignment = Alignment.Center) {
            Text("이미지 불러오는 중…", color = Zig.muted, fontSize = 13.sp)
        }
        Loaded.Failed -> Text(
            "🖼 ${alt.ifBlank { "이미지" }}: 불러오지 못했습니다 (${url ?: original})",
            color = Zig.muted,
            fontSize = 13.sp,
            modifier = Modifier.padding(vertical = 4.dp).testTag("chat-image-failed"),
        )
    }
}
