package dev.zigmini.app

import dev.zigmini.app.ui.MarkdownBlock
import dev.zigmini.app.ui.TableAlign
import dev.zigmini.app.ui.ZigColors
import dev.zigmini.app.ui.markdownBlocks
import dev.zigmini.app.ui.markdownLite
import dev.zigmini.app.ui.selectsAllOf
import dev.zigmini.app.ui.typedInline
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/** The blocks of my own message: the shipped `markdownBlocks(text, copyable = true, typed = true)`, or a code mutant of it. */
internal typealias TypedBlocks = (String) -> List<MarkdownBlock>

internal val shippedTypedBlocks: TypedBlocks = { markdownBlocks(it, copyable = true, typed = true) }

/** What a typed text shows, the table the web test reads too. It lives under android/ because the Android build mounts only that folder. */
private val typedCases: List<JsonObject> by lazy {
    Json.parseToJsonElement(File("../core/src/test/resources/typed-message.json").readText()).jsonObject.getValue("cases").jsonArray.map { it.jsonObject }
}

/** A bullet keeps its indentation on the screen of the app; the table of both clients names only its mark and its words. */
private val BULLET_INDENT = Regex("(?m)^[ \\t]+(?=• )")

private fun linesOf(text: String) = markdownLite(text, ZigColors.Dark, typed = true).text.replace(BULLET_INDENT, "")

/** The words of [blocks] in the form of the table: one line per line, and the cells of a row joined with ` | `. */
private fun shownOf(blocks: List<MarkdownBlock>): String = blocks.joinToString("\n") { block ->
    when (block) {
        is MarkdownBlock.Text -> if (block.asTyped) block.text else linesOf(block.text)
        is MarkdownBlock.Code -> block.text
        is MarkdownBlock.Quote -> linesOf(block.text)
        is MarkdownBlock.Table -> (listOf(block.header) + block.rows).joinToString("\n") { row -> row.joinToString(" | ") { typedInline(it, ZigColors.Dark).text } }
        is MarkdownBlock.Picture -> "[${block.words}]"
        is MarkdownBlock.Diagram -> block.source
        is MarkdownBlock.DiagramInvalid -> block.source
    }
}

/** Mutation guard 1: every text of the table both clients share shows its words, and nothing else of it is gone. */
internal fun guardTypedTable(blocks: TypedBlocks) {
    assertTrue(typedCases.isNotEmpty())
    for (case in typedCases) {
        val (name, typed, shown) = listOf("name", "typed", "shown").map { case.getValue(it).jsonPrimitive.content }
        assertEquals(name, shown, shownOf(blocks(typed)))
    }
}

/** Mutation guard 2: only a closed fence with one word at most is a code block. Any other stays as typed up to its end, and the text behind it is text again. */
internal fun guardTypedCode(blocks: TypedBlocks) {
    fun asTyped(text: String) = MarkdownBlock.Text(text, asTyped = true)
    assertEquals(listOf(MarkdownBlock.Code("# a")), blocks("```c++\n# a\n```"))
    assertEquals(listOf(MarkdownBlock.Code("```\n"), MarkdownBlock.Text("\n**b**")), blocks("````\n```\n\n````\n\n**b**"))
    assertEquals(listOf(asTyped("```npm test\nfoo\n```"), MarkdownBlock.Text("**b**\nc")), blocks("```npm test\nfoo\n```\n**b**\nc"))
    assertEquals(listOf(asTyped("```한글\nfoo\n```")), blocks("```한글\nfoo\n```"))
    assertEquals(listOf(MarkdownBlock.Text("가"), asTyped("```\n# a\n**b**")), blocks("가\n```\n# a\n**b**"))
    assertEquals(listOf(MarkdownBlock.Text("```a``` b\n| c")), blocks("```a``` b\n| c"))
}

/** Mutation guard 3: a quote begins with `> ` and words and ends at the first line without a `>` at its start. */
internal fun guardTypedQuote(blocks: TypedBlocks) {
    assertEquals(
        listOf(MarkdownBlock.Text("가"), MarkdownBlock.Quote("a\n  b\nc"), MarkdownBlock.Text(""), MarkdownBlock.Quote("d"), MarkdownBlock.Text("  > e")),
        blocks("가\n> a\n>   b\n>c\n\n> d\n  > e"),
    )
    assertEquals("a quote as the last line", listOf(MarkdownBlock.Text("가"), MarkdownBlock.Quote("a\nb")), blocks("가\n> a\n> b"))
    assertEquals(listOf(MarkdownBlock.Text(">_< a\n> \n>b")), blocks(">_< a\n> \n>b"))
}

/** Mutation guard 4: a table keeps the blank lines around it, and one with a row that is too long stays as typed as a whole. */
internal fun guardTypedTables(blocks: TypedBlocks) {
    fun table(vararg rows: List<String>) = MarkdownBlock.Table(listOf("a", "b"), listOf(TableAlign.Start, TableAlign.Start), rows.toList())
    assertEquals(
        listOf(MarkdownBlock.Text("가\n"), table(listOf("1", "")), MarkdownBlock.Text("\n\n나\n")),
        blocks("가\n\n| a | b |\n| - | - |\n| 1 |\n\n\n나\n"),
    )
    assertEquals(listOf(table(listOf("1", "2"))), blocks("| a | b |\n| - | - |\n| 1 | 2 |"))
    val long = "| a | b |\n| - | - |\n| 1 | 2 |\n| **1** | 2 | 3 |"
    assertEquals(listOf(MarkdownBlock.Text("가"), MarkdownBlock.Text(long, asTyped = true), MarkdownBlock.Text("**끝**")), blocks("가\n$long\n**끝**"))
}

private const val TYPED_TARGET = "dev.zigmini.app.ui.MarkdownKt"

private fun isTypedRule(name: String) = name.startsWith("typed")

/** Mutants that no text can show, by their site in the compiled MarkdownKt. A recompile that moves a site shows up as a survivor. */
private val TYPED_EQUIVALENT = mapOf(
    Regex("typedAsIs@ICONST_0#0:.*") to "the limit of joinToString, which the call leaves out: its mask 62 has the bit of the limit (8), so -1 replaces this value",
    Regex("typedQuoteAt@ICONST_0#0:.*") to "the ignoreCase of startsWith, which the call leaves out: its mask 2 is that bit, so false replaces this value",
    Regex("typedQuoteAt@ICONST_2#0:.*") to
        "the mask of startsWith: 3 adds the bit of the prefix, which has no default and is never read; 1 takes the 0 beside it, which is false like the default",
    Regex("typedTableAt@ICONST_1#0:1to2") to "the typed of tableAt: a boolean that is only tested against zero stays true",
    Regex("typedTableAt@ICONST_0#0:.*") to "the typed of tableCells, which the call leaves out: its mask 2 is that bit, so false replaces this value",
    Regex("typedTableAt@ICONST_2#0:.*") to
        "the mask of tableCells: 3 adds the bit of the line, which has no default and is never read; 1 takes the 0 beside it, which is false like the default",
) + nullReturns(TYPED_TARGET, ::isTypedRule)

internal object TypedBlocksMutator : CodeMutator(TYPED_TARGET, ::isTypedRule, TYPED_EQUIVALENT)

internal fun typedBlocksOf(bytes: ByteArray): TypedBlocks {
    val methods = TypedBlocksMutator.load(bytes).declaredMethods
    val split = methods.single { it.name == "markdownBlocks" }
    val rule = methods.single { it.name == "typedBlockAt" }.apply { isAccessible = true }
    return { text ->
        val lines = text.lines()
        // A mutant that ends a block on the line it began on would keep the splitter in its loop until the memory is full.
        for (at in lines.indices) {
            val found = invoke(rule, lines, at) as Pair<*, *>? ?: continue
            assertTrue("a block goes on after line $at", (found.second as Int) > at)
        }
        @Suppress("UNCHECKED_CAST")
        invoke(split, text, true, true, false, false) as List<MarkdownBlock>
    }
}

internal fun typedBlocksGuards(blocks: TypedBlocks) {
    guardTypedTable(blocks)
    guardTypedCode(blocks)
    guardTypedQuote(blocks)
    guardTypedTables(blocks)
}

class TypedMessageGuardTest {
    @Test fun everyTextOfTheSharedTableShowsItsWords() = guardTypedTable(shippedTypedBlocks)

    @Test fun onlyAClosedFenceWithOneWordAtMostIsCode() = guardTypedCode(shippedTypedBlocks)

    @Test fun aQuoteBeginsWithItsMarkASpaceAndWords() = guardTypedQuote(shippedTypedBlocks)

    @Test fun aTableKeepsItsBlankLinesAndLosesNoCell() = guardTypedTables(shippedTypedBlocks)

    @Test
    fun aPictureNeedsAnAddressThatCanBeOneAndKeepsTheLinesBesideIt() {
        val address = "https://example.com/a_(1).png"
        val picture = MarkdownBlock.Picture("사진", address)
        assertEquals(listOf(MarkdownBlock.Text("가\n"), picture, MarkdownBlock.Text("\n**나**")), shippedTypedBlocks("가\n\n![사진]($address)\n\n**나**"))
        assertEquals(listOf(picture, MarkdownBlock.Text(""), picture, picture), shippedTypedBlocks("![사진]($address)\n\n![사진]($address) ![사진]($address)"))
        assertEquals(
            listOf(MarkdownBlock.Text("앞 "), MarkdownBlock.Picture("", "/api/media/a.png"), MarkdownBlock.Text(" - 뒤", asTyped = true), MarkdownBlock.Text("- 끝")),
            shippedTypedBlocks("앞 ![](/api/media/a.png) - 뒤\n- 끝"),
        )
        assertEquals(listOf(MarkdownBlock.Code("![사진]($address)")), shippedTypedBlocks("```\n![사진]($address)\n```"))
        assertEquals("![사진]($address) 뒤", shownOf(shippedTypedBlocks("`![사진]($address)` 뒤")))
        for (text in listOf("![중요](메모)", "![x](javascript:alert(1))", "![사진]($address \"제목\")", "``![사진]($address)``")) {
            assertEquals(text, shownOf(shippedTypedBlocks(text)))
        }
    }

    @Test fun wavesAroundWordsStay() = assertEquals("네~~그래요~~", shownOf(shippedTypedBlocks("네~~그래요~~")))

    /** The rules of a typed text are not those of an answer: the same marks in an answer give something else. Code inside bold is code in both (bug 976). */
    @Test
    fun anAnswerKeepsItsOwnRules() {
        val shown = markdownLite("# 제목\n* 표\n+ 더\n- 하나\n>_< 인용\n[글](#절) **굵게 `코드`** ``x``\n```npm test\n# a\n```", ZigColors.Dark)
        assertEquals("제목\n• 표\n• 더\n• 하나\n_< 인용\n글 굵게 코드 `x`\n# a", shown.text)
        val table = MarkdownBlock.Table(listOf("a", "b"), listOf(TableAlign.Start, TableAlign.Start), listOf(listOf("1", "2")))
        assertEquals(
            listOf(MarkdownBlock.Text("앞"), MarkdownBlock.Quote("_<"), table, MarkdownBlock.Text("뒤"), MarkdownBlock.Code("foo")),
            markdownBlocks("앞\n\n>_<\n\n| a | b |\n| - | - |\n| 1 | 2 | 3 |\n\n뒤\n\n```npm test\nfoo", copyable = true),
        )
    }

    @Test
    fun aSelectionIsWholeOnlyWithEveryWordOfTheBubble() {
        val typed = "# 할 일\n\n- **가** 나\n\n| a | b |\n| - | - |\n| 1 | 2 |\n\n> 끝"
        assertTrue(selectsAllOf(typed, "할 일\n\n• 가 나\nab12끝"))
        assertFalse(selectsAllOf(typed, "할 일\n\n• 가 나\nab12"))
        assertFalse(selectsAllOf(typed, "일\n\n• 가 나\nab12끝"))
        assertFalse("the same words in another order", selectsAllOf(typed, "끝할 일\n\n• 가 나\nab12"))
        assertFalse(selectsAllOf(" \n", ""))
    }

    @Test fun theMutantLoaderReproducesTheShippedRule() = typedBlocksGuards(typedBlocksOf(TypedBlocksMutator.original))

    @Test
    fun everyExcludedMutantStillExists() {
        val ids = TypedBlocksMutator.all().map { it.id }
        assertEquals(emptyList<Regex>(), TYPED_EQUIVALENT.keys.filter { site -> ids.none(site::matches) })
    }
}
