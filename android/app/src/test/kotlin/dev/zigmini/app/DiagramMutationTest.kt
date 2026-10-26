package dev.zigmini.app

import dev.zigmini.app.ui.ChatDiagram
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
import java.lang.reflect.InvocationTargetException
import java.util.concurrent.ExecutionException
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import kotlin.random.Random

/** Mutate actual compiled production instructions, not a duplicate parser or random input values. */
private object DiagramMutator : CodeMutator(
    "dev.zigmini.app.ui.DiagramParserKt", { it == "parseChatDiagram" }, emptyMap(),
)

class DiagramMutationTest {
    @Test fun realParserLimitMutationsAreKilledByTheSameRegressionCases() {
        val seed = testSeed("diagramMutants", env = "ZGW_MUTATION_SEED")
        // Only live schema limits: +/-1 is non-equivalent and cannot create an unbounded loop.
        // Kotlin compiles `size in 1..16` with the exclusive upper bound 17. Other 16s are map capacities.
        val candidates = DiagramMutator.all().filter { mutant ->
            listOf("16384to", "17to", "24to", "80to", "48to").any { mutant.id.substringAfter(':').startsWith(it) }
        }
        val chosen = candidates.shuffled(Random(seed)).take(8)
        assertTrue("all five schema limits have two mutations", candidates.size == 10)
        val log = StringBuilder("seed=$seed candidates=${candidates.size} chosen=${chosen.size} perMutantTimeoutSeconds=2\n")
        val survivors = mutableListOf<String>()
        val pool = Executors.newSingleThreadExecutor { Thread(it).apply { isDaemon = true } }
        try {
            for (mutant in chosen) {
                val method = DiagramMutator.load(DiagramMutator.bytesOf(mutant)).getDeclaredMethod("parseChatDiagram", String::class.java)
                val parse: (String) -> ChatDiagram? = {
                    try { method.invoke(null, it) as ChatDiagram? } catch (e: InvocationTargetException) { throw e.targetException }
                }
                val run = pool.submit {
                    val failures = mutableListOf<AssertionError>()
                    // Run every reused case, even when an earlier case already kills this mutation.
                    for (guard in listOf(::guardDiagramSize, ::guardDiagramLabels, ::guardDiagramSchema, ::guardDiagramGraph)) {
                        try { guard(parse) } catch (e: AssertionError) { failures += e }
                    }
                    if (failures.isNotEmpty()) throw failures.first()
                }
                try {
                    run.get(2, TimeUnit.SECONDS)
                    survivors += mutant.id
                    log.append("${mutant.id} SURVIVED\n")
                } catch (e: ExecutionException) {
                    // Only assertion failures prove that the guard detected changed behavior.
                    if (e.cause !is AssertionError) throw e
                    log.append("${mutant.id} killed: ${e.cause?.javaClass?.simpleName}\n")
                }
            }
        } finally {
            pool.shutdownNow()
            print(log)
            File("build/mutation").apply { mkdirs() }.resolve("diagrams.txt").writeText(log.toString())
        }
        assertTrue("seed=$seed survivors=$survivors", survivors.isEmpty())
    }
}
