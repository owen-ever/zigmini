package dev.zigmini.app

import dev.zigmini.core.HostPath
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
import java.lang.reflect.InvocationTargetException
import kotlin.random.Random

private object HostPathMutator : CodeMutator(
    "dev.zigmini.core.HostPathKt", { it in setOf("hostPath", "hostPrefixMatches", "hostFolderQuery") }, emptyMap(),
) {
    fun guard(bytes: ByteArray) {
        val type = load(bytes)
        val parse = type.getMethod("hostPath", String::class.java)
        val matches = type.getMethod("hostPrefixMatches", String::class.java, String::class.java)
        val folder = type.getMethod("hostFolderQuery", String::class.java, String::class.java)
        fun <T> call(block: () -> T): T = try { block() } catch (e: InvocationTargetException) { throw e.targetException }
        fun path(query: String) = call { parse.invoke(null, query) as HostPath }
        fun match(name: String, prefix: String) = call { matches.invoke(null, name, prefix) as Boolean }
        fun rewrite(query: String, name: String) = call { folder.invoke(null, query, name) as String }

        assertEquals(HostPath(emptyList(), ""), path(""))
        assertEquals(HostPath(emptyList(), "Doc"), path("Doc"))
        assertEquals(HostPath(listOf("Documents"), "x"), path("~/Documents//x"))
        assertEquals(HostPath(listOf("a", "~"), "b"), path("a/~/b"))
        assertEquals(HostPath(emptyList(), ""), path("~"))
        assertEquals(HostPath(listOf("a"), "~"), path("a/~"))
        assertEquals(true, match("Notes.txt", "NOTE"))
        assertEquals(false, match("my notes", "note"))
        assertEquals("Documents/", rewrite("Doc", "Documents"))
        assertEquals("~/a/b/", rewrite("~/a/x", "b"))
    }
}

/**
 * Separate local mutation command, like [HostLocationMutationTest]: seeded conditional mutants of the '@' path parser.
 * A surviving mutant fails the run; log: build/mutation/host-path.txt.
 */
class HostPathMutationTest {
    @Test
    fun seededHostPathMutantsAreKilled() {
        val seed = testSeed("hostPathMutants", env = "ZGW_MUTATION_SEED")
        val candidates = HostPathMutator.all().filter { it.id.endsWith(":negate") || it.id.endsWith(":boundary") }
        assertTrue("actual conditional code candidates: ${candidates.size}", candidates.size >= 3)
        val chosen = candidates.shuffled(Random(seed)).take(12)
        HostPathMutator.guard(HostPathMutator.original)
        val log = StringBuilder("seed=$seed candidates=${candidates.size} chosen=${chosen.size} equivalents=0\n")
        val survivors = mutableListOf<String>()
        for (mutant in chosen) {
            val error = runCatching { HostPathMutator.guard(HostPathMutator.bytesOf(mutant)) }.exceptionOrNull()
            if (error == null) survivors += mutant.id
            log.append("${mutant.id} ${if (error == null) "SURVIVED" else "killed:${error.javaClass.simpleName}"}\n")
        }
        // build.sh reads the seed from the one line starting with `seed=` (bug 610), so the summary line carries no seed.
        log.append("survivors=${survivors.size}\n")
        print(log)
        File("build/mutation").apply { mkdirs() }.resolve("host-path.txt").writeText(log.toString())
        assertTrue("seed=$seed survivors=$survivors", survivors.isEmpty())
    }
}
