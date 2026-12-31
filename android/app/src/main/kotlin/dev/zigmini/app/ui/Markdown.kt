package dev.zigmini.app.ui

/** How a table column lines up its cells, from the delimiter row: `:--` start, `:-:` center, `--:` end; `---` is start. */
enum class TableAlign { Start, Center, End }

/** One piece of a zigmini answer: lines that [markdownLite] shows, or a table. */
sealed interface MarkdownBlock {
    /** [asTyped]: no mark in it counts, not even that of a heading: a code block the user did not close, or a table that would lose a cell. */
    data class Text(val text: String, val asTyped: Boolean = false) : MarkdownBlock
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

    /** A picture outside code: its [words] and its [address]. */
    data class Picture(val words: String, val address: String) : MarkdownBlock
}

private val DELIMITER_CELL = Regex("^:?-+:?$")
private val FENCE = Regex("^(\\s*)(`{3,})[^`]*$")

/** The first line of a code block in a text the user typed: one word behind the marks is the language, and more are words to keep. */
private val TYPED_FENCE = Regex("^\\s*`{3,}\\s*[A-Za-z0-9_+#.-]*\\s*$")
private val TYPED_QUOTE = Regex("^> .*\\S.*$")

/**
 * Code in a line, found first so that a picture mark in it stays, or a picture of a text the user typed. Only an address that can be
 * a picture counts, and none with a "title" behind it: a picture that cannot load would hide the words.
 */
private val TYPED_PICTURE = Regex("`+[^`]+`+|!\\[([^\\]]*)]\\(((?:https?://|/)[^\\s()<>]+(?:\\([^\\s()<>]*\\)[^\\s()<>]*)*)\\)", RegexOption.IGNORE_CASE)

private const val CODE_IN_A_LINE = "(?<!`)(`+)(?!`).*?(?<!`)\\1(?!`)"
private const val PICTURE_MARK = "!\\[([^\\]\\n]*)]\\(\\s*<?([^)\\s>]+)>?(?:\\s+\"[^\"]*\")?\\s*\\)"

/** Code in a line of an answer, found first so that a picture mark in it stays, or a picture. As on the web, code ends at as many backticks as it began with. */
private val PICTURE = Regex("$CODE_IN_A_LINE|$PICTURE_MARK")

/** [PICTURE] in an answer that is still written: a backtick in its last line may be code whose end did not arrive yet. */
private val GROWING_PICTURE = Regex("$CODE_IN_A_LINE|`.*\\z|$PICTURE_MARK")

/**
 * Splits an answer into text and tables (DESIGN.md 5, MarkdownTable). A table starts where a line with an unescaped `|` is
 * followed by a delimiter row with as many cells (`---`, `:--`, `:-:` or `--:`, pipe-separated, outer pipes optional) and
 * goes on while the lines have an unescaped `|`; a blank line, a line without one or a code fence ends it. Nothing inside
 * a ``` fence is a table. An answer without a table comes back as its one unchanged text block, so it renders exactly as
 * before; around a table the text blocks lose their blank boundary lines, since the table keeps its own margin. With
 * [copyable], in a chat answer, a code block and a quote are blocks too, because each has its own copy button.
 *
 * [typed]: a text the user typed by hand. It has the blocks of [copyable] by the stricter rules of [typedBlockAt], and its text
 * blocks keep every blank line, because nothing but a mark may vanish from it. Its pictures are blocks too.
 *
 * [pictures]: an answer in the chat, whose pictures are blocks by [cutAtPictures]; [growing] says that it is still written. The
 * question cards and the manual draw none, so there the mark of a picture stays in the text.
 */
fun markdownBlocks(text: String, copyable: Boolean = false, typed: Boolean = false, pictures: Boolean = false, growing: Boolean = false): List<MarkdownBlock> {
    if (pictures && !typed) cutAtPictures(text, copyable, growing)?.let { return it }
    // Every table row has an unescaped `|`; without any `|` the answer is its one text block, found without a line scan (bug 119).
    if ('|' !in text && "```zigmini-diagram" !in text && !((copyable || typed) && ("```" in text || '>' in text)) && !(typed && "![" in text)) return listOf(MarkdownBlock.Text(text))
    val lines = text.lines()
    // Only diagrams need raw offsets: tables keep the existing line handling.
    val starts by lazy { markdownLineStarts(text) }
    val blocks = mutableListOf<MarkdownBlock>()
    val pending = mutableListOf<String>()
    fun flush() {
        val first = pending.indexOfFirst { it.isNotBlank() }
        if (typed) blocks += textAndPictures(pending)
        else if (first >= 0) blocks += MarkdownBlock.Text(pending.subList(first, pending.indexOfLast { it.isNotBlank() } + 1).joinToString("\n"))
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
        val copied = if (typed) typedBlockAt(lines, i) else if (copyable && !inFence) codeAt(lines, i) ?: quoteAt(lines, i) else null
        if (copied != null) {
            flush()
            blocks += copied.first
            i = copied.second
            continue
        }
        if (!typed && line.trimStart().startsWith("```")) inFence = !inFence
        val table = if (inFence || typed) null else tableAt(lines, i)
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
    return if (typed || blocks.any { it !is MarkdownBlock.Text }) blocks else listOf(MarkdownBlock.Text(text))
}

/**
 * The blocks of an answer with pictures, or null when it has none. A picture mark in a code block or in code in a line is an
 * example: it stays there, and nobody asks for its address (bug 977). The text between two pictures is read on its own, so a table
 * or a quote ends at a picture, and it loses the line breaks beside the picture, which has its own margin.
 */
private fun cutAtPictures(text: String, copyable: Boolean, growing: Boolean): List<MarkdownBlock>? {
    if ("![" !in text) return null
    val starts = markdownLineStarts(text)
    val code = codeLines(text.lines())
    val blocks = mutableListOf<MarkdownBlock>()
    var at = 0
    fun flush(end: Int) {
        val between = text.substring(at, end).trim('\n')
        if (between.isNotBlank()) blocks += markdownBlocks(between, copyable)
    }
    for (found in (if (growing) GROWING_PICTURE else PICTURE).findAll(text)) {
        val (_, words, address) = found.destructured
        if (address.isEmpty() || starts.indexOfLast { it <= found.range.first } in code) continue
        flush(found.range.first)
        blocks += MarkdownBlock.Picture(words, address)
        at = found.range.last + 1
    }
    if (blocks.isEmpty()) return null
    flush(text.length)
    return blocks
}

/** The numbers of the [lines] in a code block, with its fences: the blocks of [codeAt], also those inside a quote. */
private fun codeLines(lines: List<String>): Set<Int> {
    val code = mutableSetOf<Int>()
    var at = 0
    while (at < lines.size) {
        val (block, end) = codeAt(lines, at) ?: quoteAt(lines, at) ?: (null to at + 1)
        if (block is MarkdownBlock.Code) code += at until end
        if (block is MarkdownBlock.Quote) for (line in codeLines(block.text.lines())) code += at + line
        at = end
    }
    return code
}

/** The text and the pictures of [lines] the user typed. A picture stands on a line of its own, and every blank line beside it stays. */
private fun textAndPictures(lines: List<String>): List<MarkdownBlock> {
    val blocks = mutableListOf<MarkdownBlock>()
    val pending = mutableListOf<String>()
    fun flush() {
        if (pending.isNotEmpty()) blocks += MarkdownBlock.Text(pending.joinToString("\n"))
        pending.clear()
    }
    fun behindPicture(words: String) {
        // These words do not begin a line, so a `#` or a `-` in front of them is no mark.
        if (words.trimStart().first() in "#-") blocks += MarkdownBlock.Text(words, asTyped = true) else pending += words
    }
    for (line in lines) {
        var at = 0
        for (found in TYPED_PICTURE.findAll(line)) {
            val (words, address) = found.destructured
            if (address.isEmpty()) continue
            val before = line.substring(at, found.range.first)
            if (before.isNotBlank()) if (at == 0) pending += before else behindPicture(before)
            flush()
            blocks += MarkdownBlock.Picture(words, address)
            at = found.range.last + 1
        }
        val rest = line.substring(at)
        if (at == 0) pending += line else if (rest.isNotBlank()) behindPicture(rest)
    }
    flush()
    return blocks
}

/** The code block, the quote or the table that starts at line [at] of a text the user typed, and the index of the first line after it. */
private fun typedBlockAt(lines: List<String>, at: Int): Pair<MarkdownBlock, Int>? =
    typedCodeAt(lines, at) ?: typedQuoteAt(lines, at) ?: typedTableAt(lines, at)

/** [codeAt] for a typed text: a fence that is not closed, or has words behind its marks, stays as typed with all that is in it. */
private fun typedCodeAt(lines: List<String>, at: Int): Pair<MarkdownBlock, Int>? {
    val (code, after) = codeAt(lines, at) ?: return null
    if (after <= lines.size && TYPED_FENCE.matches(lines[at])) return code to after
    return typedAsIs(lines, at, minOf(after, lines.size))
}

/** [quoteAt] for a typed text: a quote begins with `> ` and words, so a face or a prompt is none, and ends at the first line without a `>` at its start. */
private fun typedQuoteAt(lines: List<String>, at: Int): Pair<MarkdownBlock, Int>? {
    if (!TYPED_QUOTE.matches(lines[at])) return null
    var end = at
    while (end < lines.size && lines[end].startsWith(">")) end++
    return quoteAt(lines.subList(0, end), at)
}

/** [tableAt] for a typed text: a row with more cells than the head would lose words, so then the whole table stays as typed. */
private fun typedTableAt(lines: List<String>, at: Int): Pair<MarkdownBlock, Int>? {
    val (table, after) = tableAt(lines, at, typed = true) ?: return null
    for (row in at until after) if (tableCells(lines[row]).orEmpty().size > table.columns) return typedAsIs(lines, at, after)
    return table to after
}

private fun typedAsIs(lines: List<String>, at: Int, end: Int): Pair<MarkdownBlock, Int> =
    MarkdownBlock.Text(lines.subList(at, end).joinToString("\n"), asTyped = true) to end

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
private fun tableAt(lines: List<String>, at: Int, typed: Boolean = false): Pair<MarkdownBlock.Table, Int>? {
    val header = tableCells(lines[at], typed) ?: return null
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
        val cells = tableCells(lines[end], typed) ?: break
        rows += List(header.size) { cells.getOrElse(it) { "" } }
        end++
    }
    return MarkdownBlock.Table(header, align, rows) to end
}

/**
 * The trimmed cells of a row, split on unescaped `|` (`\|` becomes a literal pipe), without the optional outer pipes; null
 * for a line without an unescaped pipe or with nothing but pipes. In a [typed] text the backslash stays, as everywhere in it.
 */
private fun tableCells(line: String, typed: Boolean = false): List<String>? {
    val cells = mutableListOf<String>()
    val cell = StringBuilder()
    var pipes = 0
    var i = 0
    while (i < line.length) {
        val c = line[i]
        if (c == '\\' && i + 1 < line.length && line[i + 1] == '|') {
            cell.append(if (typed) "\\|" else "|")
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
