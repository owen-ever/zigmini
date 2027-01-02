package dev.zigmini.core

/** One step further in counts as two signs of a row, as in prettier. */
private const val LEVEL_SIGNS = 2
private const val ROW_SIGNS = 80
private val PLAIN = Regex("(?:-?(?:0|[1-9]\\d*)(?:\\.\\d+)?(?:[eE][+-]?\\d+)?|true|false|null)(?=[ \\t\\r\\n,\\]}]|\\z)")
private val CUT_PLAIN = Regex("(?:-?[\\d.]*(?:[eE][+-]?)?|t|tr|tru|f|fa|fal|fals|n|nu|nul)\\z")
private val JSON_START = Regex("(?<![^ \\t:])[{\\[]")
private val MORE_COMES = Regex("[,\\[({]\\s*\\z")
private val LAST_OF_ITS_LINE = Regex("[ \\t\\r]*(?:\\n|\\z)")
private val MEANT = Regex("\\\\(?:r\\\\n|[\\s\\S])")
private val NEXT_LINE = Regex("\\n(?!\\n|\\z)")

/** A value as it was written: [raw], or what stands between the brackets that [sign] opens. */
private class JsonValue(val raw: String?, val sign: Char) {
    val items = ArrayList<JsonItem>()
    var closed = false
}

private class JsonItem(val key: String?, var value: JsonValue?) {
    var colon = false
    var comma = false
}

/** [whole]: false where the text ended first. [keyed]: it has a key with its colon. [tight]: no space between its signs, as a program writes it. */
private class JsonRead(val root: JsonValue, val end: Int, val whole: Boolean, val keyed: Boolean, val tight: Boolean)

private enum class Want { First, Item, Colon, Value, After }

private fun closing(sign: Char) = if (sign == '{') '}' else ']'

private fun isSpace(sign: Char) = sign == ' ' || sign == '\t' || sign == '\r' || sign == '\n'

/** Where the text that starts with the quote at [from] ends: at its last quote, at a line break, which no JSON text has, or where the output was cut. */
private fun textEnd(text: String, from: Int): Int {
    var at = from + 1
    while (at < text.length && text[at] != '"' && text[at] != '\n') at += if (text[at] == '\\' && at + 1 < text.length && text[at + 1] != '\n') 2 else 1
    return at
}

/** Reads the JSON at the start of [text], up to where the text ends. Null: it is no JSON. */
private fun readJson(text: String): JsonRead? {
    val open = ArrayList<JsonValue>()
    var root: JsonValue? = null
    var at = 0
    var want = Want.Value
    var keyed = false
    var tight = true
    while (true) {
        val space = at
        while (at < text.length && isSpace(text[at])) at++
        if (at >= text.length) return root?.let { JsonRead(it, at, false, keyed, tight) }
        if (at > space) tight = false
        val sign = text[at]
        val top = open.lastOrNull()
        when {
            top != null && sign == closing(top.sign) && (want == Want.After || want == Want.First) -> {
                top.closed = true
                open.removeAt(open.lastIndex)
                at++
                if (open.isEmpty()) return JsonRead(top, at, true, keyed, tight)
                want = Want.After
            }
            want == Want.After -> {
                if (sign != ',') return null
                top!!.items.last().comma = true
                at++
                want = Want.Item
            }
            want == Want.Colon -> {
                if (sign != ':') return null
                top!!.items.last().colon = true
                keyed = true
                at++
                want = Want.Value
            }
            else -> {
                val raw: String?
                if (sign == '"') {
                    val end = textEnd(text, at)
                    if (end < text.length && text[end] != '"') return null
                    raw = text.substring(at, minOf(end + 1, text.length))
                } else {
                    raw = PLAIN.matchAt(text, at)?.value ?: CUT_PLAIN.matchAt(text, at)?.value?.ifEmpty { null }
                }
                if (top != null && top.sign == '{' && want != Want.Value) {
                    if (sign != '"') return null
                    top.items.add(JsonItem(raw, null))
                    at += raw!!.length
                    want = Want.Colon
                    continue
                }
                val opens = sign == '{' || sign == '['
                if (raw == null && !opens) return null
                val value = JsonValue(raw, sign)
                if (top == null) root = value else if (top.sign == '{') top.items.last().value = value else top.items.add(JsonItem(null, value))
                at += raw?.length ?: 1
                if (opens) open.add(value)
                want = if (opens) Want.First else Want.After
            }
        }
    }
}

/** The lines of a text go on one step inside its key. A backslash that is itself meant (`\\n`) is no line break. */
private fun layText(raw: String, depth: Int, level: String): String = raw.replace(MEANT) {
    when (it.value) {
        "\\n", "\\r\\n" -> "\n"
        "\\t" -> "\t"
        "\\\"" -> "\""
        else -> it.value
    }
}.replace(NEXT_LINE) { "\n" + level.repeat(depth + 1) }

/** [taken]: how much of its row stands beside the value. */
private fun layValue(value: JsonValue, depth: Int, taken: Int, level: String): String {
    if (value.raw != null) return layText(value.raw, depth, level)
    val end = if (value.closed) closing(value.sign).toString() else ""
    if (value.items.isEmpty()) return value.sign + end
    if (value.sign == '[' && value.items.all { it.value?.raw != null }) {
        val row = value.sign + value.items.joinToString(" ") { layText(it.value!!.raw!!, depth, level) + if (it.comma) "," else "" } + end
        if ('\n' !in row && taken + row.length <= ROW_SIGNS) return row
    }
    val inside = depth + 1
    val rows = value.items.joinToString("") { item ->
        val own = item.value
        val head = item.key?.let { layText(it, inside, level) + (if (item.colon) ":" else "") + if (own == null) "" else " " }.orEmpty()
        val tail = if (item.comma) "," else ""
        "\n" + level.repeat(inside) + head + (own?.let { layValue(it, inside, inside * LEVEL_SIGNS + head.length + tail.length, level) }.orEmpty()) + tail
    }
    return value.sign + rows + if (value.closed) "\n" + level.repeat(depth) + end else ""
}

/**
 * The first JSON in a line of [output], as its start, its end and its tidy text, or null. Most of what looks like it is none: `[INFO]`, the
 * braces of code, a list in code. web/tidy.js says which counts.
 */
private fun jsonIn(output: String, from: Int, lineEnd: Int, level: String): Triple<Int, Int, String>? {
    val line = output.substring(from, lineEnd)
    val lead = line.takeWhile { it == ' ' || it == '\t' }
    for (found in JSON_START.findAll(line)) {
        val index = found.range.first
        val first = index == lead.length
        val alone = first && (index == 0 || !MORE_COMES.containsMatchIn(output.substring(0, from)))
        var json = readJson(output.substring(from + index))
        if (json == null) {
            json = readJson(line.substring(index))
            if (json == null || !json.keyed || json.whole || !json.tight) continue
        } else if (json.whole) {
            val last = LAST_OF_ITS_LINE.matchAt(output, from + index + json.end) != null
            if (if (json.tight && json.keyed) !first && !last else !alone || !last) continue
        } else if (if (json.keyed) !json.tight && !alone else index > 0 || json.root.sign == '{') continue
        if (json.root.items.isEmpty()) continue
        return Triple(from + index, from + index + json.end, layValue(json.root, 0, 0, level).replace(NEXT_LINE) { "\n" + lead })
    }
    return null
}

/**
 * What came out of a tool, with its lines and indents in order (improvement 1115), as web/tidy.js has it: JSON is laid out as prettier does it,
 * and everything else is the same to the letter. Only the space between the signs of the JSON changes, and inside a text `\n`, `\t` and `\"`
 * stand as what they mean, so a long number, `1.0` and a key that comes twice stay. [level]: one step further in. Both keep to tidy-output.json.
 */
fun tidyOutput(output: String, level: String): String {
    val tidy = StringBuilder()
    var at = 0
    while (at < output.length) {
        val lineEnd = output.indexOf('\n', at).let { if (it < 0) output.length else it }
        val json = jsonIn(output, at, lineEnd, level)
        if (json == null) {
            tidy.append(output, at, minOf(lineEnd + 1, output.length))
            at = lineEnd + 1
        } else {
            tidy.append(output, at, json.first).append(json.third)
            at = json.second
        }
    }
    return tidy.toString()
}
