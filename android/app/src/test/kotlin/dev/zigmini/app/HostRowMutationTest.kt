package dev.zigmini.app

import dev.zigmini.core.HostEntry
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import kotlin.random.Random

private object HostRowMutator : CodeMutator(
    "dev.zigmini.app.ui.HostDocumentsKt", { it in setOf("hostRowDetail", "hostRowKind") }, emptyMap(),
) {
    fun guard(bytes: ByteArray) {
        val type = load(bytes)
        val detail = type.getMethod("hostRowDetail", HostEntry::class.java)
        val kind = type.getMethod("hostRowKind", HostEntry::class.java)
        fun detailOf(entry: HostEntry) = detail.invoke(null, entry) as String
        fun kindOf(entry: HostEntry) = kind.invoke(null, entry) as String?
        assertEquals("42 B", detailOf(HostEntry("a", "file", "a.txt", "a.txt", true, 42)))
        assertEquals("sub/a.txt · 42 B", detailOf(HostEntry("a", "file", "a.txt", "sub/a.txt", true, 42)))
        assertEquals("sub/a.txt", detailOf(HostEntry("a", "file", "a.txt", "sub/a.txt", true)))
        assertEquals("symlink", detailOf(HostEntry("a", "disabled", "a.txt", "a.txt", false, reason = "symlink")))
        assertEquals("", detailOf(HostEntry("a", "directory", "docs", "docs", true)))
        assertEquals("folder", kindOf(HostEntry("a", "directory", "docs.v2", "docs.v2", true)))
        assertEquals("PDF", kindOf(HostEntry("a", "file", "a.b.pdf", "a.b.pdf", true)))
        assertEquals(null, kindOf(HostEntry("a", "file", "noextension", "noextension", true)))
        assertEquals(null, kindOf(HostEntry("a", "disabled", "a.txt", "a.txt", false)))
    }
}

class HostRowMutationTest {
    @Test
    fun seededHostRowMutantsAreKilled() {
        val seed = testSeed("hostRowMutants", env = "ZGW_MUTATION_SEED")
        val candidates = HostRowMutator.all().filter { it.id.endsWith(":negate") || it.id.endsWith(":boundary") }
        assertTrue("actual conditional code candidates: ${candidates.size}", candidates.size >= 3)
        val chosen = candidates.shuffled(Random(seed)).take(16)
        HostRowMutator.guard(HostRowMutator.original)
        println("hostRow seed=$seed candidates=${candidates.size} chosen=${chosen.size} equivalents=0")
        val survivors = mutableListOf<String>()
        for (mutant in chosen) {
            val error = runCatching { HostRowMutator.guard(HostRowMutator.bytesOf(mutant)) }.exceptionOrNull()
            if (error == null) survivors += mutant.id
            println("${mutant.id} ${if (error == null) "SURVIVED" else "killed:${error.javaClass.simpleName}"}")
        }
        println("hostRow seed=$seed survivors=${survivors.size}")
        assertTrue("seed=$seed survivors=$survivors", survivors.isEmpty())
    }
}
