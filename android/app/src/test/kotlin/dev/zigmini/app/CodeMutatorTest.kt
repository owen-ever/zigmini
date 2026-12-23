package dev.zigmini.app

import dev.zigmini.core.GatewayException
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

/** Bug 55 fixture: `!in` compiles to a 1/0 constant that only IFNE reads. */
internal fun mutatorFixtureRange(code: Int): String {
    if (code !in 200..299) return "out"
    return "in"
}

internal fun mutatorFixtureNumber(code: Int): Int = code + 1

/** Bug 55 fixture: a 1/0 constant returned as a Boolean; the JVM keeps only bit 0, so 2 becomes false. */
internal fun mutatorFixtureFlag(code: Int): Boolean = code == 7

private object FixtureMutator : CodeMutator("dev.zigmini.app.CodeMutatorTestKt", { it.startsWith("mutatorFixture") }, emptyMap())

private val FIXTURE_INPUTS = listOf(-1, 0, 7, 8, 150, 199, 200, 201, 250, 298, 299, 300, 301, 500)

private fun fixtureAnswers(bytes: ByteArray): List<String> =
    FixtureMutator.load(bytes).declaredMethods.filter { it.name.startsWith("mutatorFixture") }.sortedBy { it.name }.flatMap { m ->
        FIXTURE_INPUTS.map { input -> runCatching { invoke(m, input) }.fold({ "${m.name}($input)=$it" }, { "${m.name}($input)!${it.javaClass.name}" }) }
    }

class CodeMutatorTest {
    /** Mutation guard: on the fixtures, a mutant is excluded as equivalent exactly when it gives the same answers. */
    @Test
    fun aMutantIsExcludedExactlyWhenItCannotChangeTheAnswers() {
        val original = fixtureAnswers(FixtureMutator.original)
        val mutants = FixtureMutator.all()
        assertEquals(
            "only the range's non-zero constant change is equivalent",
            listOf("mutatorFixtureRange@ICONST_1#0:1to2"), mutants.filter { FixtureMutator.excludedReason(it) != null }.map { it.id },
        )
        for (mutant in mutants) {
            val excluded = FixtureMutator.excludedReason(mutant) != null
            assertEquals("${mutant.id}: excluded=$excluded must match same answers", excluded, fixtureAnswers(FixtureMutator.bytesOf(mutant)) == original)
        }
    }

    @Test
    fun theBug55SurvivorIsExcludedAndItsKillableSiblingsAreNot() {
        val reasons = PairingParseMutator.all().associate { it.id to PairingParseMutator.excludedReason(it) }
        assertEquals("non-zero 1 and 2 take the same IFNE branch", reasons["pairingStatusOf@ICONST_1#0:1to2"])
        for (id in listOf("pairingStatusOf@ICONST_1#0:1to0", "pairingStatusOf@ICONST_0#1:0to1", "pairingStatusOf@ICONST_0#2:0to-1")) {
            assertNull("$id changes the IFNE branch", reasons.getValue(id))
        }
        assertEquals(
            "only the inline marker, the bug 55 site and the default masks of the two exceptions are excluded",
            setOf(
                "pairingStatusOf@ICONST_0#0:0to1", "pairingStatusOf@ICONST_0#0:0to-1", "pairingStatusOf@ICONST_1#0:1to2",
                "pairingStatusOf@ICONST_4#0:4to5", "pairingStatusOf@ICONST_4#0:4to3", "pairingStatusOf@ICONST_4#1:4to5", "pairingStatusOf@ICONST_4#1:4to3",
            ),
            reasons.filterValues { it != null }.keys,
        )
        assertNull("the masks change nothing only while the default detail is null, as the calls pass null", GatewayException(409, "cursor_stale").detail)
    }
}
