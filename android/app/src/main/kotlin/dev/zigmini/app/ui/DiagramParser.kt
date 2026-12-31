package dev.zigmini.app.ui

import kotlinx.serialization.SerializationException
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.doubleOrNull

data class DiagramGroup(val id: String, val label: String)
data class DiagramNode(val id: String, val label: String, val group: String? = null, val changed: Boolean = false)
data class DiagramEdge(val from: String, val to: String, val label: String? = null, val bidirectional: Boolean = false)

/**
 * A validated diagram. [levels] holds the node ids of each rank in input order. [back] lists the edges that return up the
 * flow, ascending; only version 2 has them. Version 1 has no groups, edge labels, changed nodes or both-ways edges either.
 */
data class ChatDiagram(
    val title: String?,
    val nodes: List<DiagramNode>,
    val edges: List<DiagramEdge>,
    val levels: List<List<String>>,
    val version: Int = 1,
    val groups: List<DiagramGroup> = emptyList(),
    val back: List<Int> = emptyList(),
)

/** The diagram, or the first failing check: a reason code, the path of the field, and the bounds that the notice shows. */
sealed interface DiagramValidation {
    data class Valid(val diagram: ChatDiagram) : DiagramValidation
    data class Invalid(val reason: String, val path: String, val min: Int? = null, val max: Int? = null) : DiagramValidation
}

private val DIAGRAM_ID = Regex("[A-Za-z][A-Za-z0-9_-]{0,31}")
private val DIAGRAM_SHOWN_KEY = Regex("[A-Za-z0-9_-]{1,32}")
private val ROOT_KEYS = listOf("version", "nodes", "edges")
private val ROOT_OPTIONAL_V1 = listOf("title")
private val ROOT_OPTIONAL_V2 = listOf("title", "groups")
private val ITEM_KEYS = listOf("id", "label")
private val NODE_OPTIONAL_V2 = listOf("group", "changed")
private val EDGE_KEYS = listOf("from", "to")
private val EDGE_OPTIONAL_V2 = listOf("label", "bidirectional")
private val NO_KEYS = emptyList<String>()

data class DiagramMessagePart(val text: String, val diagramSource: Boolean)

internal fun markdownLineStarts(text: String): List<Int> =
    listOf(0) + Regex("\\r\\n|\\n|\\r").findAll(text).map { it.range.last + 1 }.toList()

/** Shield complete, invalid and unfinished diagram source from the pictures of an answer: its labels are no picture marks. */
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

private fun diagramInvalid(reason: String, path: String): DiagramValidation.Invalid = DiagramValidation.Invalid(reason, path, null, null)

private fun diagramString(value: JsonElement?): String? {
    val primitive = value as? JsonPrimitive ?: return null
    if (!primitive.isString) return null
    return primitive.content
}

private fun diagramBoolean(value: JsonElement?): Boolean? {
    val primitive = value as? JsonPrimitive ?: return null
    if (primitive.isString) return null
    if (primitive.content == "true") return true
    if (primitive.content == "false") return false
    return null
}

private fun diagramVersion(value: JsonElement?): Int? {
    val primitive = value as? JsonPrimitive ?: return null
    if (primitive.isString) return null
    val number = primitive.doubleOrNull
    if (number == 1.0) return 1
    if (number == 2.0) return 2
    return null
}

/** Plain text: not blank, at most [limit] Unicode code points, no U+0000-U+001F and no U+007F. */
private fun diagramPlain(text: String, limit: Int): Boolean {
    if (text.isBlank()) return false
    if (text.codePointCount(0, text.length) > limit) return false
    for (c in text) if (c.code <= 31 || c.code == 127) return false
    return true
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

/**
 * An object that has every [required] key and no key outside [required] and [optional]. Of several unknown keys the first in
 * UTF-16 order is reported, and it is shown only when it is a safe name, so a path never repeats other author text.
 */
private fun diagramShape(value: JsonElement?, path: String, required: List<String>, optional: List<String>): DiagramValidation.Invalid? {
    val item = value as? JsonObject ?: return diagramInvalid("type", path)
    val prefix = if (path.isEmpty()) "" else "$path."
    for (key in required) if (key !in item) return diagramInvalid("missing", prefix + key)
    val unknown = mutableListOf<String>()
    for (key in item.keys) if (key !in required && key !in optional) unknown += key
    val first = unknown.minOrNull() ?: return null
    return diagramInvalid("key", prefix + if (DIAGRAM_SHOWN_KEY.matches(first)) first else "?")
}

private fun diagramTextError(value: JsonElement?, path: String, max: Int): DiagramValidation.Invalid? {
    val text = diagramString(value) ?: return diagramInvalid("type", path)
    if (diagramPlain(text, max)) return null
    return DiagramValidation.Invalid("text", path, null, max)
}

private fun diagramIdError(value: JsonElement?, path: String, taken: List<String>): DiagramValidation.Invalid? {
    val id = diagramString(value) ?: return diagramInvalid("type", path)
    if (DIAGRAM_ID.matches(id) && id !in taken) return null
    return diagramInvalid("id", path)
}

private fun diagramCountError(size: Int, path: String, min: Int, max: Int): DiagramValidation.Invalid? {
    if (size < min || size > max) return DiagramValidation.Invalid("count", path, min, max)
    return null
}

/**
 * The format contract that web and Android share (.omo/evidence/diagram-v2-df9b799d/spec.md, "Validation order and reasons";
 * limits from docs/zigmini-diagram.schema.json). The checks run in the spec's order and the first failing one is the result,
 * so both platforms give the same reason and path. Version 1 accepts exactly what it accepted before version 2 existed;
 * version 2 adds groups, node `group` and `changed`, edge `label` and `bidirectional`, and loops.
 */
fun validateChatDiagram(source: String): DiagramValidation {
    if (source.length > 16_384) return diagramInvalid("size", "")
    if (!diagramNestingAllowed(source)) return diagramInvalid("json", "")
    val root = try {
        Json.parseToJsonElement(source) as? JsonObject
    } catch (_: SerializationException) {
        null
    } ?: return diagramInvalid("json", "")
    val version = diagramVersion(root["version"]) ?: return diagramInvalid("version", "version")
    val v2 = version == 2
    val rootError = diagramShape(root, "", ROOT_KEYS, if (v2) ROOT_OPTIONAL_V2 else ROOT_OPTIONAL_V1)
    if (rootError != null) return rootError

    var title: String? = null
    if ("title" in root) {
        val titleError = diagramTextError(root["title"], "title", 80)
        if (titleError != null) return titleError
        title = diagramString(root["title"])
    }

    // Version 1 never reaches this with a `groups` key: the root check above refuses it as unknown.
    val groups = mutableListOf<DiagramGroup>()
    val groupIds = mutableListOf<String>()
    if ("groups" in root) {
        val rawGroups = root["groups"] as? JsonArray ?: return diagramInvalid("type", "groups")
        val groupCount = diagramCountError(rawGroups.size, "groups", 0, 8)
        if (groupCount != null) return groupCount
        for (i in 0 until rawGroups.size) {
            val path = "groups[$i]"
            val shape = diagramShape(rawGroups[i], path, ITEM_KEYS, NO_KEYS)
            if (shape != null) return shape
            val group = rawGroups[i] as JsonObject
            val idError = diagramIdError(group["id"], "$path.id", groupIds)
            if (idError != null) return idError
            val labelError = diagramTextError(group["label"], "$path.label", 32)
            if (labelError != null) return labelError
            val id = (group["id"] as JsonPrimitive).content
            groupIds += id
            groups += DiagramGroup(id, (group["label"] as JsonPrimitive).content)
        }
    }

    val rawNodes = root["nodes"] as? JsonArray ?: return diagramInvalid("type", "nodes")
    val nodeCount = diagramCountError(rawNodes.size, "nodes", 1, 16)
    if (nodeCount != null) return nodeCount
    val nodes = mutableListOf<DiagramNode>()
    val ids = mutableListOf<String>()
    for (i in 0 until rawNodes.size) {
        val path = "nodes[$i]"
        val shape = diagramShape(rawNodes[i], path, ITEM_KEYS, if (v2) NODE_OPTIONAL_V2 else NO_KEYS)
        if (shape != null) return shape
        val node = rawNodes[i] as JsonObject
        val idError = diagramIdError(node["id"], "$path.id", ids)
        if (idError != null) return idError
        val labelError = diagramTextError(node["label"], "$path.label", 48)
        if (labelError != null) return labelError
        var group: String? = null
        if ("group" in node) {
            group = diagramString(node["group"]) ?: return diagramInvalid("type", "$path.group")
            if (group !in groupIds) return diagramInvalid("ref", "$path.group")
        }
        var changed = false
        if ("changed" in node) changed = diagramBoolean(node["changed"]) ?: return diagramInvalid("type", "$path.changed")
        val id = (node["id"] as JsonPrimitive).content
        ids += id
        nodes += DiagramNode(id, (node["label"] as JsonPrimitive).content, group, changed)
    }

    val rawEdges = root["edges"] as? JsonArray ?: return diagramInvalid("type", "edges")
    val edgeCount = diagramCountError(rawEdges.size, "edges", 0, 24)
    if (edgeCount != null) return edgeCount
    val edges = mutableListOf<DiagramEdge>()
    val from = IntArray(rawEdges.size)
    val to = IntArray(rawEdges.size)
    for (i in 0 until rawEdges.size) {
        val path = "edges[$i]"
        val shape = diagramShape(rawEdges[i], path, EDGE_KEYS, if (v2) EDGE_OPTIONAL_V2 else NO_KEYS)
        if (shape != null) return shape
        val edge = rawEdges[i] as JsonObject
        val fromId = diagramString(edge["from"]) ?: return diagramInvalid("type", "$path.from")
        val toId = diagramString(edge["to"]) ?: return diagramInvalid("type", "$path.to")
        from[i] = ids.indexOf(fromId)
        if (from[i] < 0) return diagramInvalid("ref", "$path.from")
        to[i] = ids.indexOf(toId)
        if (to[i] < 0) return diagramInvalid("ref", "$path.to")
        if (from[i] == to[i]) return diagramInvalid("self", path)
        var label: String? = null
        if ("label" in edge) {
            val labelError = diagramTextError(edge["label"], "$path.label", 24)
            if (labelError != null) return labelError
            label = diagramString(edge["label"])
        }
        var bidirectional = false
        if ("bidirectional" in edge) bidirectional = diagramBoolean(edge["bidirectional"]) ?: return diagramInvalid("type", "$path.bidirectional")
        // The same ordered pair repeats an edge. A reversed pair is a loop, unless one of the two already means both ways.
        for (other in edges) {
            if (other.from == fromId && other.to == toId) return diagramInvalid("duplicate", path)
            if (other.from == toId && other.to == fromId && (other.bidirectional || bidirectional)) return diagramInvalid("duplicate", path)
        }
        edges += DiagramEdge(fromId, toId, label, bidirectional)
    }

    val back = if (v2) diagramBackEdges(ids.size, from, to) else emptyList()
    val levels = diagramLevels(ids, from, to, back) ?: return diagramInvalid("cycle", "edges")
    return DiagramValidation.Valid(ChatDiagram(title, nodes, edges, levels, version, groups, back))
}

/** The diagram, or null when [validateChatDiagram] refuses the body. */
fun parseChatDiagram(source: String): ChatDiagram? = (validateChatDiagram(source) as? DiagramValidation.Valid)?.diagram

/**
 * Graphviz-style cycle breaking (spec "Logical layout" 1): a depth-first search from the nodes without an incoming edge, then
 * from every node, each in input order. An edge into a node on the current path goes back up the flow, so the main flow keeps
 * reading top to bottom. The result is ascending by edge index.
 */
private fun diagramBackEdges(count: Int, from: IntArray, to: IntArray): List<Int> {
    val entered = BooleanArray(count)
    for (e in to.indices) entered[to[e]] = true
    val seen = BooleanArray(count)
    val open = BooleanArray(count)
    val back = BooleanArray(from.size)
    for (root in 0 until count) if (!entered[root]) diagramVisit(root, from, to, seen, open, back)
    for (root in 0 until count) if (!seen[root]) diagramVisit(root, from, to, seen, open, back)
    val result = mutableListOf<Int>()
    for (e in back.indices) if (back[e]) result += e
    return result
}

/** One step of the search: the edges leave [node] in edge input order. The recursion is at most as deep as the 16 nodes. */
private fun diagramVisit(node: Int, from: IntArray, to: IntArray, seen: BooleanArray, open: BooleanArray, back: BooleanArray) {
    seen[node] = true
    open[node] = true
    for (e in from.indices) {
        if (from[e] != node) continue
        if (open[to[e]]) back[e] = true
        else if (!seen[to[e]]) diagramVisit(to[e], from, to, seen, open, back)
    }
    open[node] = false
}

/** Longest path from the roots over the edges that are not [back], in Kahn's order; null when those edges still hold a loop. */
private fun diagramLevels(ids: List<String>, from: IntArray, to: IntArray, back: List<Int>): List<List<String>>? {
    val count = ids.size
    val incoming = IntArray(count)
    for (e in to.indices) if (e !in back) incoming[to[e]] = incoming[to[e]] + 1
    val depth = IntArray(count)
    val queue = IntArray(count)
    var tail = 0
    for (i in 0 until count) if (incoming[i] == 0) queue[tail++] = i
    var head = 0
    while (head < tail) {
        val node = queue[head++]
        for (e in from.indices) {
            if (from[e] != node || e in back) continue
            val next = to[e]
            depth[next] = maxOf(depth[next], depth[node] + 1)
            incoming[next] = incoming[next] - 1
            if (incoming[next] == 0) queue[tail++] = next
        }
    }
    if (tail != count) return null
    val levels = mutableListOf<List<String>>()
    for (level in 0..depth.max()) {
        val row = mutableListOf<String>()
        for (i in 0 until count) if (depth[i] == level) row += ids[i]
        levels += row
    }
    return levels
}
