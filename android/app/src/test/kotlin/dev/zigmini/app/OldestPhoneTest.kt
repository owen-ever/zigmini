package dev.zigmini.app

import dev.zigmini.core.EnrollPayload
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import org.objectweb.asm.ClassReader
import org.objectweb.asm.tree.ClassNode
import org.objectweb.asm.tree.FieldInsnNode
import org.objectweb.asm.tree.MethodInsnNode
import org.xml.sax.Attributes
import org.xml.sax.helpers.DefaultHandler
import java.io.File
import java.util.zip.ZipFile
import javax.xml.parsers.SAXParserFactory

/** On every Android, but not in the table: inherited from a class that the SDK hides. */
private val UNLISTED = setOf("java/lang/StringBuilder.setLength(I)V")

private class ApiClass(val since: Int) {
    val supers = mutableListOf<String>()
    val members = mutableMapOf<String, Int>()
}

/** The Android SDK's own table of the version that brought each class, method and field. */
private fun versionTable(file: File): Map<String, ApiClass> {
    val table = mutableMapOf<String, ApiClass>()
    SAXParserFactory.newInstance().newSAXParser().parse(file, object : DefaultHandler() {
        private var current = ApiClass(1)

        override fun startElement(uri: String?, localName: String?, tag: String, attributes: Attributes) {
            val since = attributes.getValue("since")?.substringBefore('.')?.toInt()
            when (tag) {
                "class" -> current = ApiClass(since ?: 1).also { table[attributes.getValue("name")] = it }
                "extends", "implements" -> current.supers += attributes.getValue("name")
                "method", "field" -> current.members[attributes.getValue("name")] = since ?: current.since
            }
        }
    })
    return table
}

/** The Android version that brought [member] to [owner], declared or inherited; null when Android does not have it. */
private fun Map<String, ApiClass>.since(owner: String, member: String): Int? {
    val type = this[owner] ?: return null
    val declared = type.members[member] ?: type.supers.mapNotNull { since(it, member) }.minOrNull() ?: return null
    return maxOf(declared, type.since)
}

private fun classesBeside(type: Class<*>): List<ByteArray> {
    val place = File(type.protectionDomain.codeSource.location.toURI())
    if (place.isDirectory) return place.walk().filter { it.extension == "class" }.map { it.readBytes() }.toList()
    return ZipFile(place).use { zip ->
        zip.entries().asSequence().filter { it.name.endsWith(".class") }.map { zip.getInputStream(it).readBytes() }.toList()
    }
}

/**
 * Bug 824: the tests run on a newer Java than the oldest phone has, so a call that phone does not know fails only there. This
 * compares every `java` and `javax` call of the app and its core with the SDK's table. Calls into `android` stand behind
 * SDK_INT checks, which this does not read.
 */
class OldestPhoneTest {
    @Test
    fun everyJavaCallExistsOnTheOldestPhoneTheAppInstallsOn() {
        val build = File("build.gradle.kts").readText()
        fun sdk(name: String) = Regex("$name = (\\d+)").find(build)!!.groupValues[1].toInt()
        val table = versionTable(File(System.getenv("ANDROID_HOME"), "platforms/android-${sdk("compileSdk")}/data/api-versions.xml"))
        assertEquals(33, table.since("java/net/URLDecoder", "decode(Ljava/lang/String;Ljava/nio/charset/Charset;)Ljava/lang/String;"))

        val oldest = sdk("minSdk")
        val missing = sortedSetOf<String>()
        var calls = 0
        for (bytes in classesBeside(AppModel::class.java) + classesBeside(EnrollPayload::class.java)) {
            val node = ClassNode().also { ClassReader(bytes).accept(it, ClassReader.SKIP_DEBUG or ClassReader.SKIP_FRAMES) }
            for (method in node.methods) for (instruction in method.instructions) {
                val (owner, member) = when (instruction) {
                    is MethodInsnNode -> instruction.owner to instruction.name + instruction.desc
                    is FieldInsnNode -> instruction.owner to instruction.name
                    else -> continue
                }
                if (!owner.startsWith("java/") && !owner.startsWith("javax/")) continue
                calls++
                if ("$owner.$member" in UNLISTED) continue
                val since = table.since(owner, member)
                if (since == null || since > oldest) missing += "$owner.$member (Android API $since) in ${node.name}.${method.name}"
            }
        }
        assertTrue("only $calls calls were read", calls > 1_000)
        assertEquals("not on Android API $oldest", emptySet<String>(), missing)
    }
}
