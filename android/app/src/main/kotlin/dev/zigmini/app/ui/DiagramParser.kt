package dev.zigmini.app.ui

import kotlinx.serialization.SerializationException
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.doubleOrNull

data class DiagramNode(val id: String, val label: String)
data class DiagramEdge(val from: String, val to: String)
data class ChatDiagram(
    val title: String?,
    val nodes: List<DiagramNode>,
    val edges: List<DiagramEdge>,
    val levels: List<List<String>>,
)

private val DIAGRAM_ID = Regex("[A-Za-z][A-Za-z0-9_-]{0,31}")

data class DiagramMessagePart(val text: String, val diagramSource: Boolean)

internal fun markdownLineStarts(text: String): List<Int> =
    listOf(0) + Regex("\\r\\n|\\n|\\r").findAll(text).map { it.range.last + 1 }.toList()

/** Shield complete, invalid and unfinished diagram source from the older image splitter. */
fun diagramMessageParts(text: String): List<DiagramMessagePart> {
    if ("```zigmini-diagram" !in text) return listOf(DiagramMessagePart(text, false))
    val lines = text.lines()
    val starts = markdownLineStarts(text)
    val parts = mutableListOf<DiagramMessagePart>()
    var inFence = false
    var at = 0
    var i = 0
    while (i < lines.size) {
        if (!inFence && lines[i] == "```zigmini-diagram") {
            if (i > at) parts += DiagramMessagePart(text.substring(starts[at], starts[i]), false)
            val end = (i + 1 until lines.size).firstOrNull { lines[it] == "```" } ?: lines.lastIndex
            val after = starts.getOrElse(end + 1) { text.length }
            parts += DiagramMessagePart(text.substring(starts[i], after), true)
            i = end + 1
            at = i
        } else {
            if (lines[i].trimStart().startsWith("```")) inFence = !inFence
            i++
        }
    }
    if (at < lines.size) parts += DiagramMessagePart(text.substring(starts[at]), false)
    return parts
}

private fun diagramText(value: Any?, limit: Int): String? {
    val primitive = value as? JsonPrimitive ?: return null
    if (!primitive.isString) return null
    val text = primitive.content
    return text.takeIf {
        it.isNotBlank() && it.codePointCount(0, it.length) <= limit &&
            it.none { c -> c.code <= 31 || c.code == 127 }
    }
}

/** Bound nesting before the JSON parser too; the schema itself needs only three containers. */
private fun diagramNestingAllowed(source: String): Boolean {
    var depth = 0
    var quoted = false
    var escaped = false
    for (c in source) {
        if (quoted) {
            if (escaped) escaped = false
            else if (c == '\\') escaped = true
            else if (c == '"') quoted = false
        } else when (c) {
            '"' -> quoted = true
            '{', '[' -> { depth++; if (depth > 8) return false }
            '}', ']' -> depth--
        }
    }
    return true
}

/** Inert text-only version 1 contract. Null means preserve the original code display. */
fun parseChatDiagram(source: String): ChatDiagram? {
    if (source.length > 16_384 || !diagramNestingAllowed(source)) return null
    val root = try {
        Json.parseToJsonElement(source) as? JsonObject
    } catch (_: SerializationException) {
        null
    } ?: return null
    if (root.keys != setOf("version", "nodes", "edges") && root.keys != setOf("version", "title", "nodes", "edges")) return null
    val version = root["version"] as? JsonPrimitive ?: return null
    if (version.isString || version.doubleOrNull != 1.0) return null
    val title = if ("title" in root) diagramText(root["title"], 80) ?: return null else null
    val rawNodes = root["nodes"] as? JsonArray ?: return null
    val rawEdges = root["edges"] as? JsonArray ?: return null
    if (rawNodes.size !in 1..16 || rawEdges.size > 24) return null
    val nodes = mutableListOf<DiagramNode>()
    for (raw in rawNodes) {
        val node = raw as? JsonObject ?: return null
        if (node.keys != setOf("id", "label")) return null
        val id = (node["id"] as? JsonPrimitive)?.takeIf { it.isString }?.content ?: return null
        if (!DIAGRAM_ID.matches(id) || nodes.any { it.id == id }) return null
        nodes += DiagramNode(id, diagramText(node["label"], 48) ?: return null)
    }
    val ids = nodes.map { it.id }
    val edges = mutableListOf<DiagramEdge>()
    for (raw in rawEdges) {
        val edge = raw as? JsonObject ?: return null
        if (edge.keys != setOf("from", "to")) return null
        val from = (edge["from"] as? JsonPrimitive)?.takeIf { it.isString }?.content ?: return null
        val to = (edge["to"] as? JsonPrimitive)?.takeIf { it.isString }?.content ?: return null
        val parsed = DiagramEdge(from, to)
        if (from !in ids || to !in ids || from == to || parsed in edges) return null
        edges += parsed
    }
    val incoming = ids.associateWith { id -> edges.count { it.to == id } }.toMutableMap()
    val depths = ids.associateWith { 0 }.toMutableMap()
    val queue = ArrayDeque(ids.filter { incoming.getValue(it) == 0 })
    var visited = 0
    while (queue.isNotEmpty()) {
        val id = queue.removeFirst()
        visited++
        for (edge in edges.filter { it.from == id }) {
            depths[edge.to] = maxOf(depths.getValue(edge.to), depths.getValue(id) + 1)
            incoming[edge.to] = incoming.getValue(edge.to) - 1
            if (incoming.getValue(edge.to) == 0) queue.addLast(edge.to)
        }
    }
    if (visited != nodes.size) return null
    val levels = (0..depths.values.max()).map { level -> ids.filter { depths.getValue(it) == level } }
    return ChatDiagram(title, nodes, edges, levels)
}
