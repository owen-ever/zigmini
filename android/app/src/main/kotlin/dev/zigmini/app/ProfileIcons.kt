package dev.zigmini.app

import android.graphics.BitmapFactory
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.asImageBitmap
import dev.zigmini.core.profileIconPath
import java.io.File

/**
 * The agent icons of the enrolled gateways (improvement 87), one file per gateway and version under [dir]
 * (`<gatewayId>/<version>`). Writing a version drops that gateway's other versions, so one gateway's icon never shows for
 * another and an old version never comes back.
 */
class ProfileIconCache(dir: File) : GatewayFiles(dir, ::profileIconPath) {
    @Synchronized
    override fun write(gatewayId: String, name: String, bytes: ByteArray): Boolean =
        super.write(gatewayId, name, bytes).also { written -> if (written) keep(gatewayId, setOf(name)) }
}

/** The image [bytes] as a bitmap, or null when they are not an image Android can decode. */
internal fun decodeIcon(bytes: ByteArray): ImageBitmap? =
    runCatching { BitmapFactory.decodeByteArray(bytes, 0, bytes.size)?.asImageBitmap() }.getOrNull()
