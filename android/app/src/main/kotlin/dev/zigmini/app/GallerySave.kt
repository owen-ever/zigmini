package dev.zigmini.app

import android.content.ContentResolver
import android.content.ContentValues
import android.os.Build
import android.os.Environment
import android.provider.MediaStore
import java.io.IOException

/** Writes one image into Pictures/zigmini through MediaStore, so no storage permission is needed. */
fun saveToGallery(resolver: ContentResolver, bytes: ByteArray, mime: String, name: String) {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) throw IOException("saving needs Android 10 or later")
    val values = ContentValues().apply {
        put(MediaStore.Images.Media.DISPLAY_NAME, name)
        put(MediaStore.Images.Media.MIME_TYPE, mime)
        put(MediaStore.Images.Media.RELATIVE_PATH, "${Environment.DIRECTORY_PICTURES}/zigmini")
        put(MediaStore.Images.Media.IS_PENDING, 1)
    }
    val uri = resolver.insert(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, values) ?: throw IOException("cannot create $name")
    try {
        val out = resolver.openOutputStream(uri) ?: throw IOException("cannot open $name")
        out.use { it.write(bytes) }
        resolver.update(uri, ContentValues().apply { put(MediaStore.Images.Media.IS_PENDING, 0) }, null, null)
    } catch (e: Exception) {
        resolver.delete(uri, null, null)
        throw e
    }
}
