package dev.zigmini.app

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import kotlin.random.Random

private object MenuRowHeightMutator : CodeMutator(
    "dev.zigmini.app.ui.HostDocumentsKt", { it == "menuRowMinHeightDp" }, emptyMap(),
) {
    fun guard(bytes: ByteArray) {
        val method = load(bytes).getMethod("menuRowMinHeightDp", Boolean::class.javaPrimitiveType)
        assertEquals(48, method.invoke(null, true))
        assertEquals(0, method.invoke(null, false))
    }
}

class MenuRowHeightMutationTest {
    @Test
    fun seededMenuRowHeightMutantsAreKilled() {
        val seed = testSeed("menuRowHeightMutants", env = "ZGW_MUTATION_SEED")
        val candidates = MenuRowHeightMutator.all()
        assertTrue("actual code candidates: ${candidates.size}", candidates.isNotEmpty())
        val chosen = candidates.shuffled(Random(seed)).take(16)
        MenuRowHeightMutator.guard(MenuRowHeightMutator.original)
        println("menuRowHeight seed=$seed candidates=${candidates.size} chosen=${chosen.size} equivalents=0")
        val survivors = mutableListOf<String>()
        for (mutant in chosen) {
            val error = runCatching { MenuRowHeightMutator.guard(MenuRowHeightMutator.bytesOf(mutant)) }.exceptionOrNull()
            if (error == null) survivors += mutant.id
            println("${mutant.id} ${if (error == null) "SURVIVED" else "killed:${error.javaClass.simpleName}"}")
        }
        println("menuRowHeight seed=$seed survivors=${survivors.size}")
        assertTrue("seed=$seed survivors=$survivors", survivors.isEmpty())
    }
}
