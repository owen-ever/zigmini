package dev.zigmini.app

import dev.zigmini.core.HostEntry
import dev.zigmini.core.HostListing
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import kotlin.random.Random

private object HostLocationMutator : CodeMutator(
    "dev.zigmini.app.HostLocationTrail", { it in setOf("after", "dead") }, emptyMap(),
) {
    private fun dir(token: String, name: String) = HostEntry(token, "directory", name, name, true)

    fun guard(bytes: ByteArray) {
        val type = load(bytes)
        val target = type.getField("INSTANCE").get(null)
        val after = type.getMethod("after", List::class.java, String::class.java, List::class.java, HostListing::class.java)
        val dead = type.getMethod("dead", String::class.java)
        fun walk(trail: List<HostStep>, token: String, roots: List<HostEntry>, listing: HostListing) = after.invoke(target, trail, token, roots, listing)
        val into = HostStep.Into("a")
        val here = HostListing(listOf(dir("sub", "sub"), HostEntry("file", "file", "note.txt", "note.txt", true), dir("other", "other")), "parent")
        val roots = listOf(dir("r1", "Home"), dir("r2", "Computer"))
        assertEquals(listOf(HostStep.Root("Computer")), walk(listOf(into), "r2", roots, here))
        assertEquals(emptyList<HostStep>(), walk(listOf(into), "parent", roots, here))
        assertEquals(listOf(HostStep.Up), walk(emptyList(), "parent", roots, here))
        assertEquals(listOf(HostStep.Up, HostStep.Up), walk(listOf(HostStep.Up), "parent", roots, here))
        assertEquals(listOf(into, HostStep.Into("other")), walk(listOf(into), "other", roots, here))
        assertEquals(listOf(into), walk(listOf(into), "file", roots, here))
        assertEquals(listOf(into), walk(listOf(into), "unknown", roots, here))
        assertEquals(listOf(into), walk(listOf(into), "unknown", roots, HostListing(emptyList())))
        assertEquals(true, dead.invoke(target, "invalid_token"))
        assertEquals(true, dead.invoke(target, "picker_expired"))
        assertEquals(false, dead.invoke(target, "connection_failed"))
    }
}

class HostLocationMutationTest {
    @Test
    fun seededHostLocationMutantsAreKilled() {
        val seed = testSeed("hostLocationMutants", env = "ZGW_MUTATION_SEED")
        val candidates = HostLocationMutator.all().filter { it.id.endsWith(":negate") || it.id.endsWith(":boundary") }
        assertTrue("actual conditional code candidates: ${candidates.size}", candidates.size >= 5)
        val chosen = candidates.shuffled(Random(seed)).take(16)
        HostLocationMutator.guard(HostLocationMutator.original)
        println("location seed=$seed candidates=${candidates.size} chosen=${chosen.size} equivalents=0")
        val survivors = mutableListOf<String>()
        for (mutant in chosen) {
            val error = runCatching { HostLocationMutator.guard(HostLocationMutator.bytesOf(mutant)) }.exceptionOrNull()
            if (error == null) survivors += mutant.id
            println("${mutant.id} ${if (error == null) "SURVIVED" else "killed:${error.javaClass.simpleName}"}")
        }
        println("location seed=$seed survivors=${survivors.size}")
        assertTrue("seed=$seed survivors=$survivors", survivors.isEmpty())
    }
}
