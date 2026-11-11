package dev.zigmini.app

import dev.zigmini.core.MessageDocument
import dev.zigmini.core.SentDocumentState
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import kotlin.random.Random

private object DisplayStatusMutator : CodeMutator("dev.zigmini.core.HostDocumentsKt", { it == "sentDisplayStatus" }, emptyMap()) {
    fun guard(bytes: ByteArray) {
        val method = load(bytes).getMethod("sentDisplayStatus", MessageDocument::class.java, SentDocumentState::class.java)
        fun status(field: Boolean?, sent: String?) = method.invoke(null, SENT_DOCUMENT.copy(grantRevoked = field), sent?.let { SentDocumentState("a", it) })
        assertEquals("unavailable", status(true, null))
        assertEquals("unavailable", status(true, "active"))
        assertEquals("revoked", status(true, "revoked"))
        assertEquals("revoked", status(false, "revoked"))
        assertEquals("active", status(false, "active"))
        assertEquals("active", status(null, "active"))
        assertEquals(null, status(null, null))
        assertEquals(null, status(false, null))
    }
}

private object GrantLiveMutator : CodeMutator("dev.zigmini.core.HostDocumentsKt", { it == "sentGrantIsLive" }, emptyMap()) {
    fun guard(bytes: ByteArray) {
        val method = load(bytes).getMethod("sentGrantIsLive", MessageDocument::class.java)
        assertEquals(false, method.invoke(null, SENT_DOCUMENT.copy(grantRevoked = true)))
        assertEquals(true, method.invoke(null, SENT_DOCUMENT.copy(grantRevoked = false)))
        assertEquals(true, method.invoke(null, SENT_DOCUMENT.copy(grantRevoked = null)))
    }
}

class HostGrantRevokedMutationTest {
    @Test
    fun seededGrantLiveMutantsAreKilled() {
        val seed = testSeed("grantLiveMutants", env = "ZGW_MUTATION_SEED")
        // The JVM reads any non-zero int as a true boolean, at every branch and through reflection, so returning 2 for true cannot be observed.
        val equivalent = setOf("sentGrantIsLive@ICONST_1#0:1to2")
        val all = GrantLiveMutator.all()
        assertEquals("stale equivalent entries", equivalent, equivalent.filter { id -> all.any { it.id == id } }.toSet())
        val candidates = all.filterNot { it.id in equivalent }
        assertTrue("actual code candidates: ${candidates.size}", candidates.isNotEmpty())
        GrantLiveMutator.guard(GrantLiveMutator.original)
        println("grantLive seed=$seed candidates=${candidates.size} equivalents=${equivalent.size}")
        val survivors = candidates.shuffled(Random(seed)).filter { runCatching { GrantLiveMutator.guard(GrantLiveMutator.bytesOf(it)) }.isSuccess }.map { it.id }
        println("grantLive seed=$seed killed=${candidates.size - survivors.size} survivors=$survivors")
        assertTrue("seed=$seed survivors=$survivors", survivors.isEmpty())
    }

    @Test
    fun seededDisplayStatusMutantsAreKilled() {
        val seed = testSeed("displayStatusMutants", env = "ZGW_MUTATION_SEED")
        val candidates = DisplayStatusMutator.all().filter { it.id.endsWith(":negate") || it.id.endsWith(":boundary") }
        assertTrue("actual code candidates: ${candidates.size}", candidates.isNotEmpty())
        val chosen = candidates.shuffled(Random(seed)).take(16)
        DisplayStatusMutator.guard(DisplayStatusMutator.original)
        println("displayStatus seed=$seed candidates=${candidates.size} chosen=${chosen.size} equivalents=0")
        val survivors = mutableListOf<String>()
        for (mutant in chosen) {
            val error = runCatching { DisplayStatusMutator.guard(DisplayStatusMutator.bytesOf(mutant)) }.exceptionOrNull()
            if (error == null) survivors += mutant.id
            println("${mutant.id} ${if (error == null) "SURVIVED" else "killed:${error.javaClass.simpleName}"}")
        }
        println("displayStatus seed=$seed survivors=${survivors.size}")
        assertTrue("seed=$seed survivors=$survivors", survivors.isEmpty())
    }
}
