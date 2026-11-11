package dev.zigmini.app

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import kotlin.random.Random

private const val CORE = "dev.zigmini.core.HostDocumentsKt"

private object RevokeFailureMutator : CodeMutator(CORE, { it == "hostRevokeFailure" }, emptyMap()) {
    fun guard(bytes: ByteArray) {
        val method = load(bytes).getMethod("hostRevokeFailure", String::class.java)
        fun kind(code: String) = method.invoke(null, code).toString()
        for (code in listOf("attachment_cas_conflict", "attachment_revoked")) assertEquals(code, "Already", kind(code))
        for (code in listOf("attachment_tombstoned", "attachment_reference_unavailable", "attachment_not_found", "attachment_original_unavailable")) assertEquals(code, "Gone", kind(code))
        for (code in listOf("attachment_owner_inactive", "agent_access_blocked", "attachment_scope_mismatch", "authority_epoch_mismatch", "device_not_approved")) assertEquals(code, "Blocked", kind(code))
        for (code in listOf("attachment_provider_invalid", "invalid_input", "connection_failed")) assertEquals(code, "Retry", kind(code))
    }
}

private object SentStatusMutator : CodeMutator(CORE, { it == "sentDocumentStatus" }, emptyMap()) {
    fun guard(bytes: ByteArray) {
        val method = load(bytes).getMethod("sentDocumentStatus", String::class.java)
        fun status(state: String) = method.invoke(null, state)
        assertEquals("revoked", status("revoked"))
        assertEquals("active", status("bound"))
        assertEquals("unavailable", status("discarded"))
        assertEquals("unavailable", status("error"))
    }
}

class HostRevokeMutationTest {
    private fun run(label: String, seedName: String, all: () -> List<CodeMutator.Mutant>, guard: (ByteArray) -> Unit, original: ByteArray, bytes: (CodeMutator.Mutant) -> ByteArray) {
        val seed = testSeed(seedName, env = "ZGW_MUTATION_SEED")
        val candidates = all().filter { it.id.endsWith(":negate") || it.id.endsWith(":boundary") }
        assertTrue("actual conditional code candidates: ${candidates.size}", candidates.isNotEmpty())
        val chosen = candidates.shuffled(Random(seed)).take(20)
        guard(original)
        println("$label seed=$seed candidates=${candidates.size} chosen=${chosen.size} equivalents=0")
        val survivors = mutableListOf<String>()
        for (mutant in chosen) {
            val error = runCatching { guard(bytes(mutant)) }.exceptionOrNull()
            if (error == null) survivors += mutant.id
            println("${mutant.id} ${if (error == null) "SURVIVED" else "killed:${error.javaClass.simpleName}"}")
        }
        println("$label seed=$seed survivors=${survivors.size}")
        assertTrue("seed=$seed survivors=$survivors", survivors.isEmpty())
    }

    @Test
    fun seededRevokeFailureMutantsAreKilled() =
        run("revokeFailure", "revokeFailureMutants", RevokeFailureMutator::all, RevokeFailureMutator::guard, RevokeFailureMutator.original, RevokeFailureMutator::bytesOf)

    @Test
    fun seededSentStatusMutantsAreKilled() =
        run("sentStatus", "sentStatusMutants", SentStatusMutator::all, SentStatusMutator::guard, SentStatusMutator.original, SentStatusMutator::bytesOf)
}
