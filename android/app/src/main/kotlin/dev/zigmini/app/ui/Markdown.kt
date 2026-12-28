package dev.zigmini.app.ui

/** How a table column lines up its cells, from the delimiter row: `:--` start, `:-:` center, `--:` end; `---` is start. */
enum class TableAlign { Start, Center, End }

/** One piece of a zigmini answer: lines that [markdownLite] shows, or a table. */
sealed interface MarkdownBlock {
    data class Text(val text: String) : MarkdownBlock
    data class Diagram(val diagram: ChatDiagram, val source: String) : MarkdownBlock

    /** A complete exact `zigmini-diagram` fence whose body the format refuses: the notice shows why, and keeps the original fence. */
    data class DiagramInvalid(val reason: String, val path: String, val min: Int?, val max: Int?, val source: String) : MarkdownBlock

    /** A table: the [header] cells, one [align] per column, and the body [rows], each cut or padded to the header's cell count. */
    data class Table(val header: List<String>, val align: List<TableAlign>, val rows: List<List<String>>) : MarkdownBlock {
        val columns: Int get() = header.size
    }

    /** A code block of a chat answer: its lines as written, without the fence and the language. */
    data class Code(val text: String) : MarkdownBlock

    /** A quote of a chat answer: its lines without their first `>`. A quote or a code block inside it stays as written. */
    data class Quote(val text: String) : MarkdownBlock
}

private val DELIMITER_CELL = Regex("^:?-+:?$")
private val FENCE = Regex("^(\\s*)(`{3,})[^`]*$")

/**
 * Splits an answer into text and tables (DESIGN.md 5, MarkdownTable). A table starts where a line with an unescaped `|` is
 * followed by a delimiter row with as many cells (`---`, `:--`, `:-:` or `--:`, pipe-separated, outer pipes optional) and
 * goes on while the lines have an unescaped `|`; a blank line, a line without one or a code fence ends it. Nothing inside
 * a ``` fence is a table. An answer without a table comes back as its one unchanged text block, so it renders exactly as
 * before; around a table the text blocks lose their blank boundary lines, since the table keeps its own margin. With
 * [copyable], in a chat answer, a code block and a quote are blocks too, because each has its own copy button.
 */
fun markdownBlocks(text: String, copyable: Boolean = false): List<MarkdownBlock> {
    // Every table row has an unescaped `|`; without any `|` the answer is its one text block, found without a line scan (bug 119).
    if ('|' !in text && "```zigmini-diagram" !in text && !(copyable && ("```" in text || '>' in text))) return listOf(MarkdownBlock.Text(text))
    val lines = text.lines()
    // Only diagrams need raw offsets: tables keep the existing line handling.
    val starts by lazy { markdownLineStarts(text) }
    val blocks = mutableListOf<MarkdownBlock>()
    val pending = mutableListOf<String>()
    fun flush() {
        val first = pending.indexOfFirst { it.isNotBlank() }
        if (first >= 0) blocks += MarkdownBlock.Text(pending.subList(first, pending.indexOfLast { it.isNotBlank() } + 1).joinToString("\n"))
        pending.clear()
    }
    var inFence = false
    var i = 0
    while (i < lines.size) {
        val line = lines[i]
        if (!inFence && line == "```zigmini-diagram") {
            val end = (i + 1 until lines.size).firstOrNull { lines[it] == "```" }
            // The fence needs a body line, as on the web: a closing line right after the opening line stays an ordinary code block.
            if (end != null && end > i + 1) {
                val body = text.substring(starts[i + 1], starts[end]).removeSuffix("\n").removeSuffix("\r")
                val source = text.substring(starts[i], starts[end] + lines[end].length)
                flush()
                // A complete fence is always a diagram block: the drawing, or the notice that says why it cannot be drawn.
                blocks += when (val result = validateChatDiagram(body)) {
                    is DiagramValidation.Valid -> MarkdownBlock.Diagram(result.diagram, source)
                    is DiagramValidation.Invalid -> MarkdownBlock.DiagramInvalid(result.reason, result.path, result.min, result.max, source)
                }
                i = end + 1
                continue
            }
        }
        val copied = if (copyable && !inFence) codeAt(lines, i) ?: quoteAt(lines, i) else null
        if (copied != null) {
            flush()
            blocks += copied.first
            i = copied.second
            continue
        }
        if (line.trimStart().startsWith("```")) inFence = !inFence
        val table = if (inFence) null else tableAt(lines, i)
        if (table == null) {
            pending += line
            i++
            continue
        }
        flush()
        blocks += table.first
        i = table.second
    }
    flush()
    return if (blocks.any { it !is MarkdownBlock.Text }) blocks else listOf(MarkdownBlock.Text(text))
}

/**
 * The code block whose opening fence is line [at] and the index of the first line after it, or null when none starts there. As on
 * the web, the closing fence is a line of at least as many backticks and nothing else, a fence that is not closed runs to the
 * end, and the lines lose the indentation of the opening fence, which a list gives them.
 */
private fun codeAt(lines: List<String>, at: Int): Pair<MarkdownBlock.Code, Int>? {
    val (indent, fence) = FENCE.matchEntire(lines[at])?.destructured ?: return null
    var end = at + 1
    while (end < lines.size && !(lines[end].trim().length >= fence.length && lines[end].trim().all { it == '`' })) end++
    val text = lines.subList(at + 1, end).joinToString("\n") { it.drop(minOf(indent.length, it.length - it.trimStart().length)) }
    return MarkdownBlock.Code(text) to end + 1
}

/** The quote whose first line is [at] and the index of the first line after it, or null when that line is not quoted. */
private fun quoteAt(lines: List<String>, at: Int): Pair<MarkdownBlock.Quote, Int>? {
    var end = at
    while (end < lines.size && lines[end].trimStart().startsWith(">")) end++
    if (end == at) return null
    return MarkdownBlock.Quote(lines.subList(at, end).joinToString("\n") { it.trimStart().removePrefix(">").removePrefix(" ") }) to end
}

/** The table whose header row is line [at] and the index of the first line after it, or null when no table starts there. */
private fun tableAt(lines: List<String>, at: Int): Pair<MarkdownBlock.Table, Int>? {
    val header = tableCells(lines[at]) ?: return null
    val delimiter = lines.getOrNull(at + 1)?.let(::tableCells) ?: return null
    if (delimiter.size != header.size || !delimiter.all(DELIMITER_CELL::matches)) return null
    val align = delimiter.map {
        when {
            it.startsWith(':') && it.endsWith(':') -> TableAlign.Center
            it.endsWith(':') -> TableAlign.End
            else -> TableAlign.Start
        }
    }
    val rows = mutableListOf<List<String>>()
    var end = at + 2
    while (end < lines.size) {
        if (lines[end].trimStart().startsWith("```")) break
        val cells = tableCells(lines[end]) ?: break
        rows += List(header.size) { cells.getOrElse(it) { "" } }
        end++
    }
    return MarkdownBlock.Table(header, align, rows) to end
}

/**
 * The trimmed cells of a row, split on unescaped `|` (`\|` becomes a literal pipe), without the optional outer pipes; null
 * for a line without an unescaped pipe or with nothing but pipes.
 */
private fun tableCells(line: String): List<String>? {
    val cells = mutableListOf<String>()
    val cell = StringBuilder()
    var pipes = 0
    var i = 0
    while (i < line.length) {
        val c = line[i]
        if (c == '\\' && i + 1 < line.length && line[i + 1] == '|') {
            cell.append('|')
            i += 2
            continue
        }
        if (c == '|') {
            cells += cell.toString().trim()
            cell.setLength(0)
            pipes++
        } else {
            cell.append(c)
        }
        i++
    }
    if (pipes == 0) return null
    cells += cell.toString().trim()
    if (cells.first().isEmpty()) cells.removeAt(0)
    if (cells.isNotEmpty() && cells.last().isEmpty()) cells.removeAt(cells.lastIndex)
    return cells.takeIf { it.isNotEmpty() }
}
