package dev.zigmini.app

import android.graphics.BitmapFactory
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.asImageBitmap
import dev.zigmini.core.isGatewayId
import dev.zigmini.core.profileIconPath
import java.io.File

/**
 * The agent icons of the enrolled gateways (improvement 87), one file per gateway and version under [dir]
 * (`<gatewayId>/<version>`). Writing a version drops that gateway's other versions, so one gateway's icon never shows for
 * another and an old version never comes back.
 */
class ProfileIconCache(private val dir: File) {
    fun read(gatewayId: String, version: String): ByteArray? =
        file(gatewayId, version)?.takeIf { it.isFile }?.let { runCatching { it.readBytes() }.getOrNull() }

    @Synchronized
    fun write(gatewayId: String, version: String, bytes: ByteArray) {
        val target = file(gatewayId, version) ?: return
        val folder = target.parentFile ?: return
        folder.mkdirs()
        val temp = File(folder, "${target.name}.tmp")
        temp.writeBytes(bytes)
        if (!temp.renameTo(target)) {
            temp.delete()
            return
        }
        folder.listFiles()?.filter { it != target }?.forEach { it.delete() }
    }

    @Synchronized
    fun forget(gatewayId: String) {
        if (isGatewayId(gatewayId)) File(dir, gatewayId).deleteRecursively()
    }

    private fun file(gatewayId: String, version: String): File? = profileIconPath(gatewayId, version)?.let { File(dir, it) }
}

/** The image [bytes] as a bitmap, or null when they are not an image Android can decode. */
internal fun decodeIcon(bytes: ByteArray): ImageBitmap? =
    runCatching { BitmapFactory.decodeByteArray(bytes, 0, bytes.size)?.asImageBitmap() }.getOrNull()
