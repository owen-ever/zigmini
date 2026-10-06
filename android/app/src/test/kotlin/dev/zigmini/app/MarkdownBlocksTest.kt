package dev.zigmini.app

import dev.zigmini.app.ui.MarkdownBlock
import dev.zigmini.app.ui.TableAlign
import dev.zigmini.app.ui.markdownBlocks
import org.junit.Assert.assertEquals
import org.junit.Test

class MarkdownBlocksTest {
    private fun blocks(vararg lines: String) = markdownBlocks(lines.joinToString("\n"))

    private fun tables(vararg lines: String) = blocks(*lines).filterIsInstance<MarkdownBlock.Table>()

    @Test
    fun anAnswerWithoutATableIsItsOneUnchangedTextBlock() {
        val text = "a | b\n\n- list\n\n```\n| x | y |\n```\n\ntrailing\n"
        assertEquals(listOf(MarkdownBlock.Text(text)), markdownBlocks(text))
    }

    @Test
    fun aHeaderAndDelimiterRowMakeATableWithAlignmentAndOptionalOuterPipes() {
        assertEquals(
            listOf(
                MarkdownBlock.Text("intro"),
                MarkdownBlock.Table(
                    listOf("a", "b", "c", "d"),
                    listOf(TableAlign.Start, TableAlign.Center, TableAlign.End, TableAlign.Start),
                    listOf(listOf("1", "2", "3", "4"), listOf("5", "6", "7", "8")),
                ),
                MarkdownBlock.Text("after"),
            ),
            blocks("intro", "", "| a | b | c | d |", "|:--|:-:|--:|---|", "1 | 2 | 3 | 4", "| 5 | 6 | 7 | 8", "", "after"),
        )
    }

    @Test
    fun escapedPipesStayInTheCellAndRowsAreCutOrPaddedToTheHeader() {
        val table = tables("| k | v |", "| - | - |", "| a \\| b | `c \\| d` |", "| one |", "| p | q | extra |").single()
        assertEquals(listOf("k", "v"), table.header)
        assertEquals(listOf(listOf("a | b", "`c | d`"), listOf("one", ""), listOf("p", "q")), table.rows)
    }

    @Test
    fun aTableEndsAtABlankLineALineWithoutAPipeOrAFence() {
        assertEquals(
            listOf(
                MarkdownBlock.Table(listOf("a", "b"), listOf(TableAlign.Start, TableAlign.Start), listOf(listOf("1", "2"))),
                MarkdownBlock.Text("plain line\n| 3 | 4 |"),
            ),
            blocks("| a | b |", "| - | - |", "| 1 | 2 |", "plain line", "| 3 | 4 |"),
        )
        assertEquals(
            listOf(
                MarkdownBlock.Table(listOf("a", "b"), listOf(TableAlign.Start, TableAlign.Start), emptyList()),
                MarkdownBlock.Text("| 1 | 2 |"),
            ),
            blocks("| a | b |", "| - | - |", "", "| 1 | 2 |"),
        )
        assertEquals(
            listOf(
                MarkdownBlock.Table(listOf("a", "b"), listOf(TableAlign.Start, TableAlign.Start), listOf(listOf("1", "2"))),
                MarkdownBlock.Text("```\n| 3 | 4 |\n| - | - |\n```"),
            ),
            blocks("| a | b |", "| - | - |", "| 1 | 2 |", "```", "| 3 | 4 |", "| - | - |", "```"),
        )
    }

    @Test
    fun fencedCodeMismatchedCellCountsAndMissingDelimitersStayText() {
        assertEquals(emptyList<MarkdownBlock.Table>(), tables("```", "| a | b |", "| - | - |", "```"))
        assertEquals(emptyList<MarkdownBlock.Table>(), tables("| a | b |", "| - | - | - |", "| 1 | 2 |"))
        assertEquals(emptyList<MarkdownBlock.Table>(), tables("| a | b |", "| 1 | 2 |"))
        assertEquals(emptyList<MarkdownBlock.Table>(), tables("a", "---"))
        assertEquals(emptyList<MarkdownBlock.Table>(), tables("| a |", "-"))
        assertEquals(emptyList<MarkdownBlock.Table>(), tables("|", "|"))
    }

    @Test
    fun aTableCanFollowTextDirectlyAndTwoTablesKeepTheTextBetweenThem() {
        assertEquals(
            listOf(
                MarkdownBlock.Text("# heading\nsee:"),
                MarkdownBlock.Table(listOf("a"), listOf(TableAlign.Start), listOf(listOf("1"))),
                MarkdownBlock.Text("between"),
                MarkdownBlock.Table(listOf("b"), listOf(TableAlign.End), listOf(listOf("2"))),
            ),
            blocks("# heading", "see:", "| a |", "| - |", "| 1 |", "", "between", "", "| b |", "| -: |", "| 2 |", ""),
        )
    }
}
