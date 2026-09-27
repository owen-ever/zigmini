package dev.zigmini.app

import android.content.ContentResolver
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.ImageDecoder
import android.graphics.Matrix
import android.media.ExifInterface
import android.net.Uri
import android.os.Build
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.asImageBitmap
import java.io.ByteArrayOutputStream
import java.io.IOException
import kotlin.math.roundToInt

class Attachment(val id: String, val thumb: ImageBitmap, val bytes: ByteArray, val mime: String, val filename: String)

const val MAX_ATTACHMENTS = 4
private const val MAX_UPLOAD_BYTES = 10 * 1024 * 1024
private const val MAX_SIDE = 2048
private const val THUMB_SIDE = 192
private const val JPEG_QUALITY = 85

/**
 * Reads [uri] and turns it into an upload: the long side is scaled down to 2048 px and the result
 * re-encoded as JPEG 85, with EXIF orientation applied. A GIF under 10 MB is sent unchanged so it keeps its animation.
 * Blocking; call off the main thread.
 */
fun prepareAttachment(resolver: ContentResolver, uri: Uri, id: String): Attachment {
    if (resolver.getType(uri) == "image/gif") {
        val raw = resolver.openInputStream(uri)?.use { it.readBytes() } ?: throw IOException("cannot open $uri")
        if (raw.size <= MAX_UPLOAD_BYTES) {
            val first = BitmapFactory.decodeByteArray(raw, 0, raw.size) ?: throw IOException("cannot decode $uri")
            return Attachment(id, thumbOf(first), raw, "image/gif", "$id.gif")
        }
    }
    val bitmap = fitWithin(decodeUpright(resolver, uri), MAX_SIDE)
    val out = ByteArrayOutputStream()
    opaque(bitmap).compress(Bitmap.CompressFormat.JPEG, JPEG_QUALITY, out)
    return Attachment(id, thumbOf(bitmap), out.toByteArray(), "image/jpeg", "$id.jpg")
}

private fun decodeUpright(resolver: ContentResolver, uri: Uri): Bitmap {
    val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
    resolver.openInputStream(uri)?.use { BitmapFactory.decodeStream(it, null, bounds) } ?: throw IOException("cannot open $uri")
    var sample = 1
    while (maxOf(bounds.outWidth, bounds.outHeight) / (sample * 2) >= MAX_SIDE) sample *= 2
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
        // ImageDecoder applies the EXIF orientation itself.
        return ImageDecoder.decodeBitmap(ImageDecoder.createSource(resolver, uri)) { decoder, _, _ ->
            decoder.setTargetSampleSize(sample)
            decoder.allocator = ImageDecoder.ALLOCATOR_SOFTWARE
        }
    }
    val bitmap = resolver.openInputStream(uri)?.use { BitmapFactory.decodeStream(it, null, BitmapFactory.Options().apply { inSampleSize = sample }) }
        ?: throw IOException("cannot decode $uri")
    val orientation = resolver.openInputStream(uri)?.use { ExifInterface(it).getAttributeInt(ExifInterface.TAG_ORIENTATION, ExifInterface.ORIENTATION_NORMAL) }
        ?: ExifInterface.ORIENTATION_NORMAL
    val m = Matrix()
    when (orientation) {
        ExifInterface.ORIENTATION_ROTATE_90 -> m.postRotate(90f)
        ExifInterface.ORIENTATION_ROTATE_180 -> m.postRotate(180f)
        ExifInterface.ORIENTATION_ROTATE_270 -> m.postRotate(270f)
        ExifInterface.ORIENTATION_FLIP_HORIZONTAL -> m.postScale(-1f, 1f)
        ExifInterface.ORIENTATION_FLIP_VERTICAL -> m.postScale(1f, -1f)
        ExifInterface.ORIENTATION_TRANSPOSE -> { m.postRotate(90f); m.postScale(-1f, 1f) }
        ExifInterface.ORIENTATION_TRANSVERSE -> { m.postRotate(270f); m.postScale(-1f, 1f) }
        else -> return bitmap
    }
    return Bitmap.createBitmap(bitmap, 0, 0, bitmap.width, bitmap.height, m, true)
}

private fun fitWithin(bitmap: Bitmap, side: Int): Bitmap {
    val long = maxOf(bitmap.width, bitmap.height)
    if (long <= side) return bitmap
    val scale = side.toFloat() / long
    return Bitmap.createScaledBitmap(bitmap, (bitmap.width * scale).roundToInt().coerceAtLeast(1), (bitmap.height * scale).roundToInt().coerceAtLeast(1), true)
}

/** JPEG has no alpha; transparent pixels would turn black, so put them on white first. */
private fun opaque(bitmap: Bitmap): Bitmap {
    if (!bitmap.hasAlpha()) return bitmap
    val out = Bitmap.createBitmap(bitmap.width, bitmap.height, Bitmap.Config.ARGB_8888)
    Canvas(out).apply { drawColor(android.graphics.Color.WHITE); drawBitmap(bitmap, 0f, 0f, null) }
    return out
}

private fun thumbOf(bitmap: Bitmap): ImageBitmap = fitWithin(bitmap, THUMB_SIDE).asImageBitmap()
