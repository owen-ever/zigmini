package dev.zigmini.app

import dev.zigmini.core.HostOperation
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import kotlin.random.Random

private object HostSelectionCancelMutator : CodeMutator(
    "dev.zigmini.app.HostSelectionCancels", { it in setOf("cancel", "reselect", "shouldDiscard") }, emptyMap(),
) {
    private class Calls(private val type: Class<*>) {
        private val target = type.getDeclaredConstructor().newInstance()
        fun cancel(vararg operations: HostOperation) { type.getMethod("cancel", List::class.java).invoke(target, operations.toList()) }
        fun reselect(id: String) { type.getMethod("reselect", String::class.java).invoke(target, id) }
        fun discard(id: String, open: Boolean, changed: Boolean, same: Boolean) = type.getMethod(
            "shouldDiscard", String::class.java, Boolean::class.javaPrimitiveType, Boolean::class.javaPrimitiveType, Boolean::class.javaPrimitiveType,
        ).invoke(target, id, open, changed, same) as Boolean
    }

    private fun pending(id: String) = HostOperation("entry-$id", operationId = id)

    fun guard(bytes: ByteArray) {
        val type = load(bytes)
        Calls(type).run {
            cancel(pending("a"), pending("b"), pending("got").copy(attachmentId = "file"))
            assertEquals(true, discard("a", true, false, true))
            assertEquals(false, discard("a", true, false, true))
            assertEquals(true, discard("b", true, false, true))
            assertEquals(false, discard("got", true, false, true))
        }
        Calls(type).run { cancel(pending("a")); reselect("a"); assertEquals(false, discard("a", true, false, true)) }
        Calls(type).run { cancel(pending("a")); assertEquals(false, discard("a", true, false, false)) }
        Calls(type).run {
            assertEquals(true, discard("x", false, true, true))
            assertEquals(false, discard("x", false, false, true))
            assertEquals(false, discard("x", true, true, true))
            assertEquals(false, discard("x", false, true, false))
        }
    }
}

/** Separate local mutation command; real compiled Kotlin conditional instructions are replaced by the existing ASM tool. */
class HostDocumentMutationTest {
    @Test
    fun seededRealCodeMutantsAreKilled() {
        val seed = testSeed("hostDocumentMutants", env = "ZGW_MUTATION_SEED")
        val candidates = HostDocumentMutator.all().filter { it.id.endsWith(":negate") || it.id.endsWith(":boundary") }
        assertTrue("actual conditional code candidates", candidates.size >= 6)
        val chosen = candidates.shuffled(Random(seed)).take(12)
        HostDocumentMutator.guard(HostDocumentMutator.original)
        println("seed=$seed candidates=${candidates.size} chosen=${chosen.size} equivalents=0 guardCases=6")
        val survivors = mutableListOf<String>()
        for (mutant in chosen) {
            val error = runCatching { HostDocumentMutator.guard(HostDocumentMutator.bytesOf(mutant)) }.exceptionOrNull()
            if (error == null) survivors += mutant.id
            println("${mutant.id} ${if (error == null) "SURVIVED" else "killed:${error.javaClass.simpleName}"}")
        }
        println("seed=$seed survivors=${survivors.size}")
        assertTrue("seed=$seed survivors=$survivors", survivors.isEmpty())
    }

    @Test
    fun seededCancelledSelectionMutantsAreKilled() {
        val seed = testSeed("hostSelectionCancelMutants", env = "ZGW_MUTATION_SEED")
        val candidates = HostSelectionCancelMutator.all().filter { it.id.endsWith(":negate") || it.id.endsWith(":boundary") }
        assertTrue("actual conditional code candidates", candidates.size >= 5)
        val chosen = candidates.shuffled(Random(seed)).take(12)
        HostSelectionCancelMutator.guard(HostSelectionCancelMutator.original)
        println("cancel seed=$seed candidates=${candidates.size} chosen=${chosen.size} equivalents=0")
        val survivors = mutableListOf<String>()
        for (mutant in chosen) {
            val error = runCatching { HostSelectionCancelMutator.guard(HostSelectionCancelMutator.bytesOf(mutant)) }.exceptionOrNull()
            if (error == null) survivors += mutant.id
            println("${mutant.id} ${if (error == null) "SURVIVED" else "killed:${error.javaClass.simpleName}"}")
        }
        println("cancel seed=$seed survivors=${survivors.size}")
        assertTrue("seed=$seed survivors=$survivors", survivors.isEmpty())
    }
}
