package dev.zigmini.app

import dev.zigmini.app.ui.ChatDiagram
import dev.zigmini.app.ui.DiagramHighlight
import dev.zigmini.app.ui.DiagramLine
import dev.zigmini.app.ui.DiagramLogicalLayout
import dev.zigmini.app.ui.DiagramValidation
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
import java.lang.reflect.InvocationTargetException
import java.lang.reflect.Method
import java.util.concurrent.ExecutionException
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import java.util.concurrent.TimeoutException
import kotlin.random.Random

private const val PARSER = "dev.zigmini.app.ui.DiagramParserKt"
private const val LAYOUT = "dev.zigmini.app.ui.DiagramLayoutKt"

/** Validation and graph ranking. The message splitter of the same file is older code that the version 2 contract does not change. */
private val PARSER_TARGETS = setOf(
    "validateChatDiagram", "parseChatDiagram", "diagramInvalid", "diagramNestingAllowed", "diagramVersion", "diagramString", "diagramBoolean",
    "diagramPlain", "diagramShape", "diagramTextError", "diagramIdError", "diagramCountError", "diagramBackEdges", "diagramVisit", "diagramLevels",
)

/** The logical grid, the highlight sets and the port order. The pixel geometry of the same file has exact-value tests in [DiagramSceneTest] instead. */
private val LAYOUT_TARGETS = setOf("diagramLogicalLayout", "diagramSelection", "diagramLines", "diagramGutter", "diagramPortBefore")

/** The nine maximums of docs/zigmini-diagram.schema.json: body, nesting, title, groups, group label, nodes, node label, edges, edge label. */
private val LIMIT = Regex("(validateChatDiagram|diagramNestingAllowed)@\\w+#\\d+:(16384|80|48|32|24|16|8)to\\d+")

/**
 * Equivalent mutants by site, each with the reason no input can show the change. They were found as the survivors of a run of
 * all mutants (seed 595349192310579); a recompile that moves a site shows it as a new survivor.
 */
private val PARSER_EQUIVALENT_SITES: Map<Regex, String> = mapOf(
    Regex("diagramNestingAllowed@ICONST_1#[01]:1to2") to
        "assigns true to the boolean local escaped (#0) or quoted (#1); each is read only by a zero test (IFEQ), so 2 is as true as 1",
)
private val LAYOUT_EQUIVALENT_SITES: Map<Regex, String> = mapOf(
    Regex("diagramLogicalLayout@ICONST_1#0:1to2") to
        "assigns true to the boolean local labeled, which is read only by a zero test (IFEQ), so 2 is as true as 1",
    Regex("diagramLogicalLayout@ICONST_0#0:0to1") to
        "the loop that writes each node's level starts at level 1 instead of 0; a level 0 node keeps the 0 that its array cell starts with",
)

/** Found from the bytecode on every run: a `return null` that stays null, and a Boolean box that only tests its argument against zero. */
private val PARSER_EQUIVALENT: Map<Regex, String> by lazy {
    PARSER_EQUIVALENT_SITES + nullReturns(PARSER, PARSER_TARGETS::contains) + illTypedBooleanArguments(PARSER, PARSER_TARGETS::contains)
}
private val LAYOUT_EQUIVALENT: Map<Regex, String> by lazy {
    LAYOUT_EQUIVALENT_SITES + nullReturns(LAYOUT, LAYOUT_TARGETS::contains) + illTypedBooleanArguments(LAYOUT, LAYOUT_TARGETS::contains)
}

/** Mutate the compiled production instructions, not a duplicate parser or random input values. */
private object DiagramParserMutator : CodeMutator(PARSER, PARSER_TARGETS::contains, PARSER_EQUIVALENT)

private object DiagramLayoutMutator : CodeMutator(LAYOUT, LAYOUT_TARGETS::contains, LAYOUT_EQUIVALENT)

/** Looked up before the guards run, so a renamed function stops the run instead of counting as a detected change. */
private fun function(owner: Class<*>, name: String): Method = owner.declaredMethods.single { it.name == name }

/** A call into a mutated copy. A throw there is a detected change, so it fails as an assertion. */
private fun call(method: Method, vararg args: Any?): Any? = try {
    method.invoke(null, *args)
} catch (e: InvocationTargetException) {
    throw AssertionError("${method.name} threw ${e.targetException}")
}

private fun value(method: Method, vararg args: Any?): Any = call(method, *args) ?: throw AssertionError("${method.name} returned null")

private fun parserGuards(parser: Class<*>): List<() -> Unit> {
    val parseChatDiagram = function(parser, "parseChatDiagram")
    val validateChatDiagram = function(parser, "validateChatDiagram")
    val parse: (String) -> ChatDiagram? = { call(parseChatDiagram, it) as ChatDiagram? }
    val validate: (String) -> DiagramValidation = { value(validateChatDiagram, it) as DiagramValidation }
    val rules = DiagramRules(validate, shippedDiagramRules.layout, shippedDiagramRules.selection, shippedDiagramRules.lines)
    return listOf(
        { guardDiagramSize(parse) }, { guardDiagramLabels(parse) }, { guardDiagramSchema(parse) }, { guardDiagramGraph(parse) },
        { guardDiagramOrder(validate) }, { guardDiagramGroups(validate) }, { guardDiagramNodes(validate) }, { guardDiagramEdges(validate) },
        { guardDiagramNesting(validate) }, { guardDiagramLoops(rules) }, { guardDiagramRows(rules) }, { guardDiagramSelection(rules) },
        { guardDiagramPorts(rules) }, { guardDiagramValidCases(rules) }, { guardDiagramInvalidCases(rules) },
    )
}

private fun layoutGuards(layout: Class<*>): List<() -> Unit> {
    val diagramLogicalLayout = function(layout, "diagramLogicalLayout")
    val diagramSelection = function(layout, "diagramSelection")
    val diagramLines = function(layout, "diagramLines")
    val rules = DiagramRules(
        shippedDiagramRules.validate,
        { value(diagramLogicalLayout, it) as DiagramLogicalLayout },
        { diagram, selection -> value(diagramSelection, diagram, selection) as DiagramHighlight },
        { diagram, grid -> (value(diagramLines, diagram, grid) as List<*>).map { it as DiagramLine } },
    )
    return listOf(
        { guardDiagramLoops(rules) }, { guardDiagramRows(rules) }, { guardDiagramSelection(rules) }, { guardDiagramPorts(rules) },
        { guardDiagramValidCases(rules) },
    )
}

private class Suite(val name: String, val mutator: CodeMutator, val targets: Set<String>, val guards: (Class<*>) -> List<() -> Unit>)

/**
 * Mutation run for the diagram contract, local only (./android/build.sh mutation): each run picks [MUTANTS] bytecode mutants of
 * the parser and the logical layout at random (ZGW_MUTATION_SEED replays a run, ZGW_MUTANTS=all runs every mutant, a number
 * takes that many) and runs every guard of [DiagramGuardTest] and [DiagramConformanceTest] on each. A surviving mutant fails
 * the run; the log goes to build/mutation/diagrams.txt.
 */
class DiagramMutationTest {
    @Test fun seededBytecodeMutantsOfTheDiagramContractAreKilledByTheGuardTests() {
        val seed = testSeed("diagramMutants", env = "ZGW_MUTATION_SEED")
        val suites = listOf(
            Suite("parser", DiagramParserMutator, PARSER_TARGETS, ::parserGuards),
            Suite("layout", DiagramLayoutMutator, LAYOUT_TARGETS, ::layoutGuards),
        )
        val all = suites.flatMap { suite -> suite.mutator.all().map { suite to it } }
        for (suite in suites) {
            val found = all.filter { it.first === suite }.map { it.second.method.substringBefore('(') }.toSet()
            assertEquals("every ${suite.name} function still exists and has mutants", suite.targets, found)
            for (guard in suite.guards(suite.mutator.load(suite.mutator.original))) guard()
        }
        val (excluded, candidates) = all.partition { (suite, mutant) -> suite.mutator.excludedReason(mutant) != null }
        val limits = candidates.filter { LIMIT.matches(it.second.id) }.map { it.second.id }
        assertEquals("each of the nine schema limits has two mutations: $limits", 18, limits.size)
        val wanted = System.getenv("ZGW_MUTANTS")
        val shuffled = candidates.shuffled(Random(seed))
        val chosen = if (wanted == "all") shuffled else shuffled.take(wanted?.toIntOrNull() ?: MUTANTS)
        val log = StringBuilder(
            "seed=$seed mutants=${all.size} excluded=${excluded.size} candidates=${candidates.size} chosen=${chosen.size} perMutantTimeoutSeconds=$TIMEOUT_SECONDS\n",
        )
        for ((suite, mutant) in excluded) log.append("excluded ${suite.name} ${mutant.id}: ${suite.mutator.excludedReason(mutant)}\n")
        val survivors = mutableListOf<String>()
        val pool = Executors.newCachedThreadPool { Thread(it).apply { isDaemon = true } }
        try {
            for ((suite, mutant) in chosen) {
                val run = pool.submit {
                    val guards = suite.guards(suite.mutator.load(suite.mutator.bytesOf(mutant)))
                    val detections = mutableListOf<Throwable>()
                    // Run every reused case, even when an earlier case already kills this mutation. A guard that breaks on a damaged
                    // result (a diagram without levels, say) detects the change as well: the same guard is a JUnit test that would fail.
                    for (guard in guards) {
                        try {
                            guard()
                        } catch (e: AssertionError) {
                            detections += e
                        } catch (e: Exception) {
                            detections += e
                        }
                    }
                    if (detections.isNotEmpty()) {
                        throw AssertionError("${detections.size} guard(s): ${detections.first().toString().lineSequence().first().take(160)}")
                    }
                }
                val result = try {
                    run.get(TIMEOUT_SECONDS, TimeUnit.SECONDS)
                    survivors += "${suite.name} ${mutant.id}"
                    "SURVIVED"
                } catch (e: ExecutionException) {
                    // Loading the mutant and finding its functions happen before the guards: a failure there stops the run.
                    if (e.cause !is AssertionError) throw e
                    "killed: ${e.cause?.message}"
                } catch (e: TimeoutException) {
                    run.cancel(true)
                    "killed: timeout"
                }
                log.append("${suite.name} ${mutant.id} $result\n")
            }
        } finally {
            pool.shutdownNow()
            print(log)
            File("build/mutation").apply { mkdirs() }.resolve("diagrams.txt").writeText(log.toString())
        }
        assertTrue("seed=$seed: surviving mutants $survivors (replay: ZGW_MUTATION_SEED=$seed)", survivors.isEmpty())
    }

    private companion object {
        const val MUTANTS = 60
        const val TIMEOUT_SECONDS = 5L
    }
}
