package dev.zigmini.app

import dev.zigmini.app.ui.MarkdownBlock
import dev.zigmini.app.ui.TableAlign
import dev.zigmini.app.ui.markdownBlocks
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/** The blocks of a chat answer that have a copy button: the shipped `markdownBlocks(text, copyable = true)`, or a code mutant of it. */
internal typealias CopyBlocks = (String) -> List<MarkdownBlock>

internal val shippedCopyBlocks: CopyBlocks = { markdownBlocks(it, copyable = true) }

/** Mutation guard 1: a code block gives its lines exactly, without the fence and the language, and ends at its own closing fence. */
internal fun guardCodeKeepsItsLines(blocks: CopyBlocks) {
    assertEquals(listOf(MarkdownBlock.Code("\tval a = 1\n\n  b  \n")), blocks("```kotlin title\n\tval a = 1\n\n  b  \n\n```"))
    assertEquals(listOf(MarkdownBlock.Code("```\ninner\n```"), MarkdownBlock.Text("after")), blocks("````\n```\ninner\n```\n````\nafter"))
    assertEquals(listOf(MarkdownBlock.Code("a\n```kotlin\nb")), blocks("```\na\n```kotlin\nb\n```  "))
    assertEquals(listOf(MarkdownBlock.Code("a\nb")), blocks("```\na\nb"))
    assertEquals(listOf(MarkdownBlock.Code("a"), MarkdownBlock.Text("b")), blocks("```\na\n`````\nb"))
    assertEquals(listOf(MarkdownBlock.Code(""), MarkdownBlock.Text("after")), blocks("```\n```\nafter"))
    assertEquals(listOf(MarkdownBlock.Code("x```\nb")), blocks("```\nx```\nb\n```"))
    assertEquals(listOf(MarkdownBlock.Code("| a | b |\n| - | - |\n> c")), blocks("```\n| a | b |\n| - | - |\n> c\n```"))
}

/** Mutation guard 2: a code block in a list loses the list's indentation, and no more than a line has. */
internal fun guardCodeInAListLosesTheIndentation(blocks: CopyBlocks) {
    assertEquals(
        listOf(MarkdownBlock.Text("1. item"), MarkdownBlock.Code("in a list\n  deeper\nx\n"), MarkdownBlock.Text("end")),
        blocks("1. item\n   ```\n   in a list\n     deeper\n x\n\n   ```\nend"),
    )
}

/** Mutation guard 3: a quote gives its lines without their first `>`, with its numbers, lists, blank lines, inner quotes and code. */
internal fun guardQuoteLosesOnlyItsMarks(blocks: CopyBlocks) {
    assertEquals(
        listOf(MarkdownBlock.Text("before"), MarkdownBlock.Quote("1. one\n2. two\n   - inner\n\nnext paragraph\nclose"), MarkdownBlock.Text("after")),
        blocks("before\n\n> 1. one\n> 2. two\n>    - inner\n>\n> next paragraph\n>close\n\nafter"),
    )
    assertEquals(
        listOf(MarkdownBlock.Quote("outer\n\n> inner\n\n```sh\nbun test\n```"), MarkdownBlock.Quote("second")),
        blocks("> outer\n>\n> > inner\n>\n> ```sh\n> bun test\n> ```\n\n> second"),
    )
    assertEquals(listOf(MarkdownBlock.Text("1. item"), MarkdownBlock.Quote("in a list")), blocks("1. item\n   > in a list"))
}

/** Mutation guard 4: text without a block stays its one unchanged piece, and tables and diagrams stay what they are. */
internal fun guardOtherTextStays(blocks: CopyBlocks) {
    for (text in listOf("a -> b\n\n- `code` in a line\n", "```a``` in a line")) assertEquals(listOf(MarkdownBlock.Text(text)), blocks(text))
    val table = MarkdownBlock.Table(listOf("a", "b"), listOf(TableAlign.Start, TableAlign.Start), listOf(listOf("1", "2")))
    assertEquals(listOf(MarkdownBlock.Quote("q"), table), blocks("> q\n\n| a | b |\n| - | - |\n| 1 | 2 |"))
    val diagram = blocks("${diagramFence()}\n> q")
    assertTrue(diagram[0] is MarkdownBlock.Diagram)
    assertEquals(listOf(MarkdownBlock.Quote("q")), diagram.drop(1))
}

private const val COPY_TARGET = "dev.zigmini.app.ui.MarkdownKt"

private fun isBlockRule(name: String) = name.startsWith("codeAt") || name.startsWith("quoteAt")

private const val LIMIT = "the limit of joinToString, which the call leaves out: its mask 30 has the bit of the limit (8), so -1 replaces this value"

/** Mutants that no text can show, by their site in the compiled MarkdownKt. A recompile that moves a site shows up as a survivor. */
private val COPY_EQUIVALENT = mapOf(
    Regex("codeAt@ICONST_0#5:.*") to LIMIT,
    Regex("quoteAt@ICONST_0#1:.*") to LIMIT,
    Regex("quoteAt@ICONST_0#0:.*") to "the ignoreCase of startsWith, which the call leaves out: its mask 2 is that bit, so false replaces this value",
    Regex("quoteAt@ICONST_2#0:.*") to "the mask of startsWith: 3 adds the bit of the prefix, which has no default and is never read; 1 takes the 0 beside it, which is false like the default",
) + nullReturns(COPY_TARGET, ::isBlockRule)

internal object CopyBlocksMutator : CodeMutator(COPY_TARGET, ::isBlockRule, COPY_EQUIVALENT)

internal fun copyBlocksOf(bytes: ByteArray): CopyBlocks {
    val methods = CopyBlocksMutator.load(bytes).declaredMethods
    val split = methods.single { it.name == "markdownBlocks" && it.parameterCount == 3 }
    val rules = methods.filter { it.name == "codeAt" || it.name == "quoteAt" }.onEach { it.isAccessible = true }
    assertEquals(2, rules.size)
    return { text ->
        val lines = text.lines()
        // A mutant that ends a block on the line it began on would keep the splitter in its loop until the memory is full.
        for (at in lines.indices) for (rule in rules) {
            val found = invoke(rule, lines, at) as Pair<*, *>? ?: continue
            assertTrue("${rule.name} goes on after line $at", (found.second as Int) > at)
        }
        @Suppress("UNCHECKED_CAST")
        invoke(split, text, true, false) as List<MarkdownBlock>
    }
}

internal fun copyBlocksGuards(blocks: CopyBlocks) {
    guardCodeKeepsItsLines(blocks)
    guardCodeInAListLosesTheIndentation(blocks)
    guardQuoteLosesOnlyItsMarks(blocks)
    guardOtherTextStays(blocks)
}

class CopyBlocksGuardTest {
    @Test fun aCodeBlockGivesItsLinesExactly() = guardCodeKeepsItsLines(shippedCopyBlocks)

    @Test fun aCodeBlockInAListLosesTheListsIndentation() = guardCodeInAListLosesTheIndentation(shippedCopyBlocks)

    @Test fun aQuoteLosesOnlyItsOwnMarks() = guardQuoteLosesOnlyItsMarks(shippedCopyBlocks)

    @Test fun otherTextTablesAndDiagramsStay() = guardOtherTextStays(shippedCopyBlocks)

    @Test
    fun outsideTheChatCodeAndQuotesStayPartOfTheText() {
        val text = "> quote\n\n```\ncode\n```\n"
        assertEquals(listOf(MarkdownBlock.Text(text)), markdownBlocks(text))
    }

    @Test fun theMutantLoaderReproducesTheShippedRule() = copyBlocksGuards(copyBlocksOf(CopyBlocksMutator.original))

    @Test
    fun everyExcludedMutantStillExists() {
        val ids = CopyBlocksMutator.all().map { it.id }
        assertEquals(emptyList<Regex>(), COPY_EQUIVALENT.keys.filter { site -> ids.none(site::matches) })
    }
}
