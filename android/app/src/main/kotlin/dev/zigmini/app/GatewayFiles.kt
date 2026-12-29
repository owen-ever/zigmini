package dev.zigmini.app

import dev.zigmini.core.isGatewayId
import java.io.File

/**
 * Files the phone keeps for its enrolled gateways, one folder per gateway under [dir]. [path] gives a file's place
 * (`<gatewayId>/<name>`), or null when the id or the name is unsafe: such a file is never read or written.
 */
open class GatewayFiles(private val dir: File, private val path: (gatewayId: String, name: String) -> String?) {
    /** The file [name] of gateway [gatewayId], or null when the phone does not have it. */
    fun file(gatewayId: String, name: String): File? = place(gatewayId, name)?.takeIf { it.isFile }

    fun read(gatewayId: String, name: String): ByteArray? =
        file(gatewayId, name)?.let { runCatching { it.readBytes() }.getOrNull() }

    /** Writes through a temporary file, so a reader never sees a half-written one; false when nothing was written. */
    @Synchronized
    open fun write(gatewayId: String, name: String, bytes: ByteArray): Boolean {
        val target = place(gatewayId, name) ?: return false
        val folder = target.parentFile ?: return false
        folder.mkdirs()
        val temp = File(folder, "${target.name}.tmp")
        temp.writeBytes(bytes)
        if (temp.renameTo(target)) return true
        temp.delete()
        return false
    }

    @Synchronized
    fun keep(gatewayId: String, names: Set<String>) {
        folder(gatewayId)?.listFiles()?.filter { it.name !in names }?.forEach { it.delete() }
    }

    @Synchronized
    fun forget(gatewayId: String) {
        folder(gatewayId)?.deleteRecursively()
    }

    private fun folder(gatewayId: String): File? = if (isGatewayId(gatewayId)) File(dir, gatewayId) else null

    private fun place(gatewayId: String, name: String): File? = path(gatewayId, name)?.let { File(dir, it) }
}
