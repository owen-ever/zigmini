package dev.zigmini.app.ui

import androidx.compose.foundation.border
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.layout.Layout
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.TextLayoutResult
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Constraints
import androidx.compose.ui.unit.TextUnit
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.zigmini.core.resolveImageUrl

/** DESIGN.md 4: a table column is never wider than this; longer cell content wraps inside the cell. */
private val COLUMN_MAX_WIDTH = 220.dp
private val TABLE_SHAPE = RoundedCornerShape(8.dp)

/**
 * A zigmini answer part: [markdownLite] text, with every Markdown table in it shown as a [MarkdownTable]. With [copyable], in the
 * chat, its code blocks and quotes have copy buttons. The question cards and the manual have none: an option is a button itself.
 * [typed]: my own message in its bubble, by the rules of [markdownBlocks] for it. There a block is as wide as its words, and code
 * scrolls sideways. [serverUrl]: the gateway its pictures come from. An answer without one shows none: a question card, the manual.
 */
@Composable
fun AnswerMarkdown(
    text: String,
    streaming: Boolean = false,
    maxLines: Int = Int.MAX_VALUE,
    onTextLayout: ((TextLayoutResult) -> Unit)? = null,
    style: AnswerTextStyle = AnswerTextStyle.Body,
    copyable: Boolean = false,
    typed: Boolean = false,
    serverUrl: String? = null,
) {
    val pictures = serverUrl != null
    val blocks = remember(text, copyable, typed, pictures, streaming) { markdownBlocks(text, copyable, typed, pictures, growing = streaming) }
    val cursor = if (streaming) " ▍" else ""
    val only = blocks.singleOrNull() as? MarkdownBlock.Text
    if (only != null && !only.asTyped) {
        AnswerLines(only.text + cursor, maxLines, onTextLayout, style, typed)
        return
    }
    Column {
        for ((index, block) in blocks.withIndex()) {
            val growing = streaming && index == blocks.lastIndex
            when (block) {
                is MarkdownBlock.Text ->
                    if (block.asTyped) AnswerParagraph(AnnotatedString(block.text), style = style)
                    else AnswerLines(block.text + if (growing) cursor else "", style = style, typed = typed)
                is MarkdownBlock.Table -> MarkdownTable(block, typed)
                is MarkdownBlock.Diagram -> MarkdownDiagram(block)
                is MarkdownBlock.DiagramInvalid -> MarkdownDiagramInvalid(block)
                is MarkdownBlock.Picture -> {
                    ChatImage(block.words, resolveImageUrl(block.address, serverUrl.orEmpty()), block.address)
                    if (growing) AnswerLines(cursor, style = style)
                }
                is MarkdownBlock.Code -> AnswerCode(block.text, ready = !growing, inBubble = typed)
                is MarkdownBlock.Quote -> AnswerQuote(block.text, ready = !growing, inBubble = typed) {
                    // In a typed text a `>` is only a mark at the start of a quote, so its lines come without one and take the colour here.
                    if (typed) AnswerLines(block.text, style = style.copy(color = Zig.muted), typed = true)
                    else AnswerLines(block.text.lineSequence().joinToString("\n") { ">$it" }, style = style)
                }
            }
        }
        val last = blocks.lastOrNull()
        if (streaming && last !is MarkdownBlock.Text && last !is MarkdownBlock.Picture) AnswerParagraph(cursor)
    }
}

/** The [markdownLite] lines of an answer. Bug 119: a streaming answer grows one delta batch at a time; the cache parses only its last, unfinished line again. */
@Composable
private fun AnswerLines(text: String, maxLines: Int = Int.MAX_VALUE, onTextLayout: ((TextLayoutResult) -> Unit)? = null, style: AnswerTextStyle, typed: Boolean = false) {
    val colors = Zig
    val link = style.link ?: colors.accentInk
    // The cache keeps the colours it was made with: another theme gets a new cache, and the text is built again.
    val lite = remember(colors, link, typed) { MarkdownLiteCache(colors, link, typed) }
    AnswerParagraph(remember(text, lite) { lite.render(text) }, maxLines, onTextLayout, style)
}

@Composable
private fun AnswerParagraph(text: String) = AnswerParagraph(markdownLite(text, Zig))

/**
 * The paragraph text of [AnswerMarkdown]: chat body by default; a question card's option description uses a smaller one.
 * [link] as in [markdownLite]; none is the link colour of the theme.
 */
data class AnswerTextStyle(val fontSize: TextUnit, val lineHeight: TextUnit, val color: Color? = null, val link: Color? = null, val weight: FontWeight? = null) {
    companion object {
        val Body = AnswerTextStyle(15.sp, 22.sp)
    }
}

@Composable
private fun AnswerParagraph(
    text: AnnotatedString,
    maxLines: Int = Int.MAX_VALUE,
    onTextLayout: ((TextLayoutResult) -> Unit)? = null,
    style: AnswerTextStyle = AnswerTextStyle.Body,
) {
    LinkedText(text, color = style.color ?: Zig.text, fontSize = style.fontSize, lineHeight = style.lineHeight, fontWeight = style.weight,
        maxLines = maxLines, overflow = TextOverflow.Ellipsis, onTextLayout = onTextLayout)
}

/**
 * DESIGN.md 5, MarkdownTable: the table at its content width inside a viewport as wide as the message body. Only this
 * viewport scrolls sideways; vertical drags still reach the chat list, and a long press on a cell still selects it, because
 * each cell is a plain selectable [LinkedText] under the message's [CopyOnSelect]. [typed]: in my bubble, which a small table must
 * not widen, the viewport is only as wide as the table.
 */
@Composable
fun MarkdownTable(table: MarkdownBlock.Table, typed: Boolean = false) {
    val viewport = Modifier.testTag("md-table").then(if (typed) Modifier else Modifier.fillMaxWidth())
    Box(viewport.padding(vertical = 6.dp).horizontalScroll(rememberScrollState())) {
        TableGrid(table, typed)
    }
}

/** The column widths and row heights of the last measure, which the grid's own drawing follows. */
private data class TableGeometry(val widths: List<Int>, val heights: List<Int>)

/**
 * Every cell is measured once at its column's width (the widest cell of the column, capped), so columns line up across
 * rows and a row is as tall as its tallest cell. The header fill and the 1dp cell lines are drawn by the grid from that
 * geometry rather than by the cells, which only know their own height.
 */
@Composable
private fun TableGrid(table: MarkdownBlock.Table, typed: Boolean) {
    val geometry = remember { mutableStateOf<TableGeometry?>(null) }
    // The grid is drawn outside the composition, which cannot read the theme: it takes the two colours as values.
    val head = Zig.deep
    val line = Zig.neutral
    Layout(
        content = {
            table.header.forEachIndexed { c, cell -> TableCell(cell, table.align[c], header = true, typed) }
            for (row in table.rows) row.forEachIndexed { c, cell -> TableCell(cell, table.align[c], header = false, typed) }
        },
        modifier = Modifier.testTag("md-table-grid").clip(TABLE_SHAPE).border(1.dp, line, TABLE_SHAPE).drawBehind {
            val g = geometry.value ?: return@drawBehind
            val stroke = 1.dp.toPx()
            drawRect(head, size = Size(size.width, g.heights[0].toFloat()))
            var x = 0f
            for (w in g.widths.dropLast(1)) {
                x += w
                drawLine(line, Offset(x, 0f), Offset(x, size.height), stroke)
            }
            var y = 0f
            for (h in g.heights.dropLast(1)) {
                y += h
                drawLine(line, Offset(0f, y), Offset(size.width, y), stroke)
            }
        },
    ) { measurables, _ ->
        val columns = table.columns
        val cap = COLUMN_MAX_WIDTH.roundToPx()
        val widths = IntArray(columns)
        measurables.forEachIndexed { i, m ->
            widths[i % columns] = maxOf(widths[i % columns], minOf(m.maxIntrinsicWidth(Constraints.Infinity), cap))
        }
        val placeables = measurables.mapIndexed { i, m -> m.measure(Constraints.fixedWidth(widths[i % columns])) }
        val heights = IntArray(placeables.size / columns) { r -> (0 until columns).maxOf { placeables[r * columns + it].height } }
        val measured = TableGeometry(widths.toList(), heights.toList())
        if (geometry.value != measured) geometry.value = measured
        layout(widths.sum(), heights.sum()) {
            var y = 0
            for (r in heights.indices) {
                var x = 0
                for (c in 0 until columns) {
                    placeables[r * columns + c].placeRelative(x, y)
                    x += widths[c]
                }
                y += heights[r]
            }
        }
    }
}

@Composable
private fun TableCell(text: String, align: TableAlign, header: Boolean, typed: Boolean) {
    LinkedText(
        rememberInline(text, typed),
        color = Zig.text,
        fontSize = 15.sp,
        lineHeight = 22.sp,
        fontWeight = if (header) FontWeight.SemiBold else null,
        textAlign = when (align) {
            TableAlign.Start -> TextAlign.Start
            TableAlign.Center -> TextAlign.Center
            TableAlign.End -> TextAlign.End
        },
        modifier = Modifier.testTag(if (header) "md-table-header" else "md-table-cell").padding(horizontal = 8.dp, vertical = 4.dp).fillMaxWidth(),
    )
}
