package dev.zigmini.app

import dev.zigmini.app.ui.ChatDiagram
import dev.zigmini.app.ui.DiagramCell
import dev.zigmini.app.ui.DiagramGroup
import dev.zigmini.app.ui.DiagramGroupRange
import dev.zigmini.app.ui.DiagramHighlight
import dev.zigmini.app.ui.DiagramLine
import dev.zigmini.app.ui.DiagramPort
import dev.zigmini.app.ui.DiagramSelection
import dev.zigmini.app.ui.DiagramValidation
import dev.zigmini.app.ui.MarkdownBlock
import dev.zigmini.app.ui.markdownBlocks
import dev.zigmini.app.ui.parseChatDiagram
import dev.zigmini.app.ui.validateChatDiagram
import dev.zigmini.app.ui.diagramMessageParts
import dev.zigmini.app.ui.DiagramGeometry
import dev.zigmini.app.ui.diagramEdgeRoute
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.IntSize
import androidx.compose.ui.geometry.Offset
import kotlinx.serialization.json.JsonPrimitive
import org.junit.Assert.*
import org.junit.Test

internal fun diagramJson(nodes: Int = 2, edges: String = """{"from":"n0","to":"n1"}""", title: String? = null): String =
    """{"version":1,${title?.let { """"title":${JsonPrimitive(it)},""" }.orEmpty()}"nodes":[${(0 until nodes).joinToString(",") { """{"id":"n$it","label":"Node $it"}""" }}],"edges":[$edges]}"""

internal fun diagramFence(body: String = diagramJson()) = "```zigmini-diagram\n$body\n```"

internal fun dNode(id: String, extra: String = "", label: String = id.uppercase()) = """{"id":"$id","label":${JsonPrimitive(label)}$extra}"""

internal fun dEdge(from: String, to: String, extra: String = "") = """{"from":"$from","to":"$to"$extra}"""

internal fun dGroup(id: String, label: String = id.uppercase()) = """{"id":"$id","label":${JsonPrimitive(label)}}"""

/** A version 2 body. [head] holds extra root members and ends with a comma. */
internal fun diagramV2(nodes: String = dNode("a"), edges: String = "", head: String = ""): String =
    """{"version":2,$head"nodes":[$nodes],"edges":[$edges]}"""

/** The shape of the manual's example: one group, a changed node, two edge labels and a returning edge. */
internal val RETRY_DIAGRAM = diagramV2(
    listOf(
        dNode("request", label = "Request"), dNode("check", ",\"group\":\"gw\",\"changed\":true", "Check input"),
        dNode("store", ",\"group\":\"gw\"", "Store"), dNode("reply", label = "Reply"),
    ).joinToString(","),
    listOf(
        dEdge("request", "check"), dEdge("check", "store", ",\"label\":\"ok\""),
        dEdge("check", "request", ",\"label\":\"retry\""), dEdge("store", "reply"),
    ).joinToString(","),
    "\"title\":\"Request check with a retry\",\"groups\":[${dGroup("gw", "Gateway")}],",
)

private fun parsed(parse: (String) -> ChatDiagram?, body: String): ChatDiagram =
    parse(body) ?: throw AssertionError("expected a diagram: ${body.take(200)}")

private fun refuses(validate: (String) -> DiagramValidation, body: String, reason: String, path: String, min: Int? = null, max: Int? = null) =
    assertEquals(body.take(200), DiagramValidation.Invalid(reason, path, min, max), validate(body))

private fun accepts(validate: (String) -> DiagramValidation, body: String): ChatDiagram = diagramOf(validate(body), body.take(200))

internal fun guardDiagramSize(parse: (String) -> ChatDiagram?) {
    val body = diagramJson()
    assertNotNull(parse(body.padEnd(16_384)))
    assertNull(parse(body.padEnd(16_385)))
    assertNotNull(parse(diagramJson(16)))
    assertNull(parse(diagramJson(17)))
    assertNull(parse(diagramJson(0, "")))
    val pairs = (0..7).flatMap { from -> (from + 1..8).map { to -> """{"from":"n$from","to":"n$to"}""" } }
    assertNotNull(parse(diagramJson(9, pairs.take(24).joinToString(","))))
    assertNull(parse(diagramJson(9, pairs.take(25).joinToString(","))))
}

internal fun guardDiagramLabels(parse: (String) -> ChatDiagram?) {
    assertNotNull(parse(diagramJson(title = "😀".repeat(80))))
    assertNull(parse(diagramJson(title = "😀".repeat(81))))
    val body = diagramJson().replace("\"Node 0\"", JsonPrimitive("😀".repeat(48)).toString())
    assertNotNull(parse(body))
    assertNull(parse(body.replace("😀".repeat(48), "😀".repeat(49))))
    for (label in listOf("", "   ", "x\n", "x\t", "\tx", "x\u001f", "x\u007f", "x\u0000")) {
        assertNull(parse(diagramJson().replace("\"Node 0\"", JsonPrimitive(label).toString())))
        assertNull(parse(diagramJson(title = label)))
    }
    // The space, the tilde and U+0080 sit right next to the refused control characters.
    val hostile = "<script> | **x** https://example.invalid ~ \u0080"
    assertEquals(listOf(hostile, "Node 1"), parsed(parse, diagramJson().replace("\"Node 0\"", JsonPrimitive(hostile).toString())).nodes.map { it.label })
}

internal fun guardDiagramSchema(parse: (String) -> ChatDiagram?) {
    val body = diagramJson()
    assertEquals(listOf("n0", "n1"), parsed(parse, body).nodes.map { it.id })
    for (invalid in listOf(
        "", "null", "[]", "{", "[".repeat(9000),
        body.replace("\"version\":1", "\"version\":\"1\""),
        body.replace("\"version\":1", "\"version\":3"),
        body.replace("\"version\":1", "\"version\":0"),
        body.replace("\"version\":1,", ""),
        body.replace("\"version\":1", "\"version\":true"),
        body.replace("\"version\":1", "\"version\":1,\"extra\":0"),
        body.replace("\"version\":1", "\"version\":1,\"groups\":[]"),
        body.replace("\"nodes\":[", "\"nodes\":null,\"other\":["),
        body.replace("\"edges\":[", "\"edges\":null,\"other\":["),
        body.replace("\"label\":\"Node 0\"", "\"label\":42"),
        body.replace("\"label\":\"Node 0\"", "\"label\":\"Node 0\",\"url\":\"x\""),
        body.replace("\"label\":\"Node 0\"", "\"label\":\"Node 0\",\"changed\":true"),
        body.replace("\"id\":\"n0\"", "\"id\":\"0bad\""),
        body.replace("\"id\":\"n0\"", "\"id\":\"${"a".repeat(33)}\""),
        body.replace("\"id\":\"n1\"", "\"id\":\"n0\""),
        body.replace("\"to\":\"n1\"", "\"to\":\"missing\""),
        body.replace("\"to\":\"n1\"", "\"to\":\"n1\",\"label\":\"x\""),
        body.replace("\"to\":\"n1\"", "\"to\":\"n1\",\"bidirectional\":true"),
        diagramJson(title = " "),
        body.replace("\"version\":1", "\"version\":1,\"title\":null"),
    )) assertNull(invalid.take(120), parse(invalid))
    assertNotNull(parse(body.replace("\"id\":\"n0\"", "\"id\":\"A_09-z\"").replace("\"from\":\"n0\"", "\"from\":\"A_09-z\"")))
    assertNotNull(parse(body.replace("\"id\":\"n0\"", "\"id\":\"${"a".repeat(32)}\"").replace("\"from\":\"n0\"", "\"from\":\"${"a".repeat(32)}\"")))
    // Version 2 is a format now: the same body is drawn, and the keys that version 1 refuses above belong to it.
    val two = body.replace("\"version\":1", "\"version\":2")
    assertEquals(1, parsed(parse, body).version)
    assertEquals(2, parsed(parse, two).version)
    assertEquals(listOf<String?>("x"), parsed(parse, two.replace("\"to\":\"n1\"", "\"to\":\"n1\",\"label\":\"x\"")).edges.map { it.label })
    assertEquals(listOf(true), parsed(parse, two.replace("\"to\":\"n1\"", "\"to\":\"n1\",\"bidirectional\":true")).edges.map { it.bidirectional })
    assertEquals(listOf(true, false), parsed(parse, two.replace("\"label\":\"Node 0\"", "\"label\":\"Node 0\",\"changed\":true")).nodes.map { it.changed })
    assertEquals(emptyList<DiagramGroup>(), parsed(parse, two.replace("\"version\":2", "\"version\":2,\"groups\":[]")).groups)
}

internal fun guardDiagramGraph(parse: (String) -> ChatDiagram?) {
    assertEquals(listOf(listOf("n0", "n1")), parsed(parse, diagramJson(edges = "")).levels)
    assertEquals(listOf(listOf("n0"), listOf("n1")), parsed(parse, diagramJson()).levels)
    assertEquals(emptyList<Int>(), parsed(parse, diagramJson()).back)
    val edges = listOf(0 to 2, 1 to 3, 2 to 3, 0 to 3).joinToString(",") { (a, b) -> """{"from":"n$a","to":"n$b"}""" }
    assertEquals(listOf(listOf("n0", "n1", "n4"), listOf("n2"), listOf("n3")), parsed(parse, diagramJson(5, edges)).levels)
    // A parent that comes later in the input still ranks above its child.
    assertEquals(
        listOf(listOf("n2"), listOf("n1"), listOf("n0")),
        parsed(parse, diagramJson(3, """{"from":"n2","to":"n1"},{"from":"n1","to":"n0"}""")).levels,
    )
    assertNull(parse(diagramJson(edges = """{"from":"n0","to":"n0"}""")))
    assertNull(parse(diagramJson(edges = """{"from":"n0","to":"n1"},{"from":"n1","to":"n0"}""")))
    assertNull(parse(diagramJson(edges = """{"from":"n0","to":"n1"},{"from":"n0","to":"n1"}""")))
    assertNull(parse(diagramJson(4, """{"from":"n2","to":"n3"},{"from":"n3","to":"n2"}""")))
}

/** Spec "Validation order and reasons", checks 1 to 7: the first failing check names the reason and the path. */
internal fun guardDiagramOrder(validate: (String) -> DiagramValidation) {
    val a = dNode("a")
    refuses(validate, "x".repeat(16_385), "size", "")
    refuses(validate, "x".repeat(16_384), "json", "")
    refuses(validate, "", "json", "")
    refuses(validate, "5", "json", "")
    refuses(validate, "\"text\"", "json", "")
    refuses(validate, "{}", "version", "version")
    for (version in listOf("0", "3", "1.5", "-1", "true", "null", "\"1\"", "\"2\"", "[2]", "{}")) {
        refuses(validate, """{"version":$version,"nodes":[$a],"edges":[]}""", "version", "version")
    }
    assertEquals(1, accepts(validate, """{"version":1.0,"nodes":[$a],"edges":[]}""").version)
    assertEquals(2, accepts(validate, """{"version":2.0,"nodes":[$a],"edges":[]}""").version)
    refuses(validate, """{"version":2}""", "missing", "nodes")
    refuses(validate, """{"version":2,"edges":[]}""", "missing", "nodes")
    refuses(validate, """{"version":1,"nodes":[$a],"zz":1}""", "missing", "edges")
    // Unknown keys: the first in UTF-16 order ("B" is U+0042, "b" is U+0062), shown only when it is a safe name.
    refuses(validate, diagramV2(head = "\"b\":1,\"B\":2,"), "key", "B")
    refuses(validate, diagramV2(head = "\"a_b-9\":1,"), "key", "a_b-9")
    refuses(validate, diagramV2(head = "\"${"k".repeat(32)}\":1,"), "key", "k".repeat(32))
    refuses(validate, diagramV2(head = "\"${"k".repeat(33)}\":1,"), "key", "?")
    refuses(validate, diagramV2(head = "\"\":1,"), "key", "?")
    refuses(validate, diagramV2(head = "\"a.b\":1,"), "key", "?")
    refuses(validate, diagramV2(head = "\"title\":5,\"zz\":1,"), "key", "zz")
    refuses(validate, diagramV2(head = "\"title\":5,\"groups\":5,"), "type", "title")
    refuses(validate, diagramV2(head = "\"title\":null,"), "type", "title")
    refuses(validate, diagramV2(head = "\"title\":\"\",\"groups\":5,"), "text", "title", max = 80)
    assertEquals("T", accepts(validate, diagramV2(head = "\"title\":\"T\",")).title)
    assertNull(accepts(validate, diagramV2()).title)
}

/** Spec check 8: groups come before nodes; each group is checked shape, id, label. */
internal fun guardDiagramGroups(validate: (String) -> DiagramValidation) {
    fun grouped(groups: String, nodes: String = dNode("a")) = diagramV2(nodes, head = "\"groups\":$groups,")
    refuses(validate, grouped("{}", nodes = "5"), "type", "groups")
    refuses(validate, grouped("null"), "type", "groups")
    refuses(validate, grouped("[${(0..8).joinToString(",") { "5" }}]"), "count", "groups", 0, 8)
    refuses(validate, grouped("[5]"), "type", "groups[0]")
    refuses(validate, grouped("[[]]"), "type", "groups[0]")
    refuses(validate, grouped("[{}]"), "missing", "groups[0].id")
    refuses(validate, grouped("""[{"label":"G","x":1}]"""), "missing", "groups[0].id")
    refuses(validate, grouped("""[{"id":"g","x":1}]"""), "missing", "groups[0].label")
    refuses(validate, grouped("""[{"id":5,"label":5,"x":1}]"""), "key", "groups[0].x")
    refuses(validate, grouped("""[{"id":5,"label":5,"bad key":1}]"""), "key", "groups[0].?")
    refuses(validate, grouped("""[{"id":5,"label":5}]"""), "type", "groups[0].id")
    refuses(validate, grouped("""[{"id":"9g","label":5}]"""), "id", "groups[0].id")
    refuses(validate, grouped("""[{"id":"g","label":5}]"""), "type", "groups[0].label")
    refuses(validate, grouped("""[{"id":"g","label":" "}]"""), "text", "groups[0].label", max = 32)
    refuses(validate, grouped("[${dGroup("g")},${dGroup("h", "x\ty")}]"), "text", "groups[1].label", max = 32)
    refuses(validate, grouped("[${dGroup("g")},${dGroup("h")},${dGroup("g")}]"), "id", "groups[2].id")
    refuses(validate, grouped("[${dGroup("g", "😀".repeat(33))}]"), "text", "groups[0].label", max = 32)
    val eight = (0..7).joinToString(",") { dGroup("g$it", "😀".repeat(32)) }
    assertEquals((0..7).map { DiagramGroup("g$it", "😀".repeat(32)) }, accepts(validate, grouped("[$eight]")).groups)
    assertEquals(emptyList<DiagramGroup>(), accepts(validate, grouped("[]")).groups)
    // Group ids and node ids are separate name spaces.
    val shared = accepts(validate, grouped("[${dGroup("a", "Group")}]", nodes = dNode("a", ",\"group\":\"a\"")))
    assertEquals(listOf(DiagramGroup("a", "Group")), shared.groups)
    assertEquals(listOf<String?>("a"), shared.nodes.map { it.group })
}

/** Spec check 9: nodes before edges; each node is checked shape, id, label, group, changed. */
internal fun guardDiagramNodes(validate: (String) -> DiagramValidation) {
    refuses(validate, """{"version":2,"nodes":5,"edges":5}""", "type", "nodes")
    refuses(validate, """{"version":2,"nodes":null,"edges":[]}""", "type", "nodes")
    refuses(validate, diagramV2("5", edges = "5"), "type", "nodes[0]")
    refuses(validate, diagramV2("[]"), "type", "nodes[0]")
    refuses(validate, diagramV2("null"), "type", "nodes[0]")
    refuses(validate, diagramV2("{}"), "missing", "nodes[0].id")
    refuses(validate, diagramV2("""{"label":"A","x":1}"""), "missing", "nodes[0].id")
    refuses(validate, diagramV2("""{"id":"a","x":1}"""), "missing", "nodes[0].label")
    refuses(validate, diagramV2("""{"id":5,"label":5,"x":1,"group":5}"""), "key", "nodes[0].x")
    refuses(validate, diagramV2("""{"id":5,"label":5}"""), "type", "nodes[0].id")
    refuses(validate, diagramV2("""{"id":"0x","label":5}"""), "id", "nodes[0].id")
    refuses(validate, diagramV2("""{"id":"a","label":5,"group":5}"""), "type", "nodes[0].label")
    refuses(validate, diagramV2("""{"id":"a","label":"","group":5}"""), "text", "nodes[0].label", max = 48)
    refuses(validate, diagramV2("""{"id":"a","label":"A","group":5,"changed":5}"""), "type", "nodes[0].group")
    refuses(validate, diagramV2("""{"id":"a","label":"A","group":null}"""), "type", "nodes[0].group")
    refuses(validate, diagramV2("""{"id":"a","label":"A","group":"g","changed":5}"""), "ref", "nodes[0].group")
    for (changed in listOf("1", "0", "null", "\"true\"", "[]")) {
        refuses(validate, diagramV2("""{"id":"a","label":"A","changed":$changed}"""), "type", "nodes[0].changed")
    }
    refuses(validate, diagramV2("${dNode("a")},${dNode("b", label = "x\u007fy")}"), "text", "nodes[1].label", max = 48)
    refuses(validate, diagramV2("${dNode("a")},${dNode("b")},${dNode("a")}"), "id", "nodes[2].id")
    refuses(validate, """{"version":1,"nodes":[{"id":"a","label":"A","changed":true}],"edges":[]}""", "key", "nodes[0].changed")
    val nodes = accepts(
        validate,
        diagramV2("${dNode("a", ",\"group\":\"g\",\"changed\":true")},${dNode("b", ",\"changed\":false")},${dNode("c")}", head = "\"groups\":[${dGroup("g")}],"),
    ).nodes
    assertEquals(listOf("g", null, null), nodes.map { it.group })
    assertEquals(listOf(true, false, false), nodes.map { it.changed })
}

/** Spec checks 10 and 11: each edge is checked shape, ends, self, label, both-ways, repeat; version 1 then refuses a loop. */
internal fun guardDiagramEdges(validate: (String) -> DiagramValidation) {
    val ab = "${dNode("a")},${dNode("b")}"
    val abc = "$ab,${dNode("c")}"
    val both = ",\"bidirectional\":true"
    refuses(validate, """{"version":2,"nodes":[$ab],"edges":5}""", "type", "edges")
    refuses(validate, """{"version":2,"nodes":[$ab],"edges":null}""", "type", "edges")
    refuses(validate, diagramV2(ab, (0..24).joinToString(",") { "5" }), "count", "edges", 0, 24)
    refuses(validate, diagramV2(ab, "null"), "type", "edges[0]")
    refuses(validate, diagramV2(ab, "{}"), "missing", "edges[0].from")
    refuses(validate, diagramV2(ab, """{"to":"b","x":1}"""), "missing", "edges[0].from")
    refuses(validate, diagramV2(ab, """{"from":5,"to":5,"x":1}"""), "key", "edges[0].x")
    refuses(validate, diagramV2(ab, """{"from":5,"to":5}"""), "type", "edges[0].from")
    refuses(validate, diagramV2(ab, """{"from":"zz","to":5}"""), "type", "edges[0].to")
    refuses(validate, diagramV2(ab, """{"from":"zz","to":"yy"}"""), "ref", "edges[0].from")
    refuses(validate, diagramV2(ab, """{"from":"zz","to":"zz"}"""), "ref", "edges[0].from")
    refuses(validate, diagramV2(ab, """{"from":"a","to":"yy","label":5}"""), "ref", "edges[0].to")
    refuses(validate, diagramV2(ab, """{"from":"b","to":"b","label":5}"""), "self", "edges[0]")
    refuses(validate, diagramV2(ab, """{"from":"a","to":"b","label":null,"bidirectional":5}"""), "type", "edges[0].label")
    refuses(validate, diagramV2(ab, """{"from":"a","to":"b","label":"","bidirectional":5}"""), "text", "edges[0].label", max = 24)
    for (value in listOf("1", "0", "null", "\"false\"")) {
        refuses(validate, diagramV2(ab, "${dEdge("a", "b")},${dEdge("a", "b", ",\"bidirectional\":$value")}"), "type", "edges[1].bidirectional")
    }
    refuses(validate, diagramV2(ab, "${dEdge("a", "b")},${dEdge("a", "b", both)}"), "duplicate", "edges[1]")
    refuses(validate, diagramV2(ab, "${dEdge("a", "b")},${dEdge("b", "a", both)}"), "duplicate", "edges[1]")
    refuses(validate, diagramV2(abc, "${dEdge("a", "b", both)},${dEdge("b", "c")},${dEdge("b", "a")}"), "duplicate", "edges[2]")
    // Only a full reversed pair repeats a both-ways edge; one shared end does not.
    val ring = accepts(validate, diagramV2(abc, "${dEdge("a", "b", both)},${dEdge("c", "a")},${dEdge("b", "c", both)}"))
    assertEquals(listOf(true, false, true), ring.edges.map { it.bidirectional })
    val fan = accepts(validate, diagramV2(abc, "${dEdge("a", "b")},${dEdge("a", "c")},${dEdge("c", "b")}"))
    assertEquals(listOf("a" to "b", "a" to "c", "c" to "b"), fan.edges.map { it.from to it.to })
    // Without both-ways a reversed pair is a loop, also when the key is written as false.
    val off = ",\"bidirectional\":false"
    val pair = accepts(validate, diagramV2(ab, "${dEdge("a", "b", ",\"label\":\"yes\"$off")},${dEdge("b", "a", off)}"))
    assertEquals(listOf("yes", null), pair.edges.map { it.label })
    assertEquals(listOf(false, false), pair.edges.map { it.bidirectional })
    assertEquals(listOf(1), pair.back)
    val cycle = """{"from":"n0","to":"n1"},{"from":"n1","to":"n2"},{"from":"n2","to":"n0"},{"from":"n2","to":"n3"}"""
    refuses(validate, diagramJson(4, cycle), "cycle", "edges")
}

/** Spec check 2: brackets are counted outside strings only, and a closed bracket gives its level back. */
internal fun guardDiagramNesting(validate: (String) -> DiagramValidation) {
    fun arrays(depth: Int) = "\"x\":" + "[".repeat(depth) + "1" + "]".repeat(depth)
    fun objects(depth: Int) = "\"x\":" + "{\"k\":".repeat(depth) + "1" + "}".repeat(depth)
    // The root is level 1: seven more levels reach the key check, eight are refused as JSON.
    refuses(validate, diagramV2(head = arrays(7) + ","), "key", "x")
    refuses(validate, diagramV2(head = arrays(8) + ","), "json", "")
    refuses(validate, diagramV2(head = objects(7) + ","), "key", "x")
    refuses(validate, diagramV2(head = objects(8) + ","), "json", "")
    refuses(validate, diagramV2(head = (0..8).joinToString("") { "\"x$it\":[]," }), "key", "x0")
    assertEquals(16, accepts(validate, diagramV2((0..15).joinToString(",") { dNode("n$it") })).nodes.size)
    for (label in listOf("[[[[[[[[[[", "{{{{{{{{{{", "a\"[[[[[[[[[[")) {
        assertEquals(listOf(label), accepts(validate, diagramV2(dNode("a", label = label))).nodes.map { it.label })
    }
    // A string ends at its own quote: an escaped backslash or a bracket right before it does not hide later nesting.
    for (label in listOf("x\\", "x]", "x[", "x}", "x{")) {
        refuses(validate, """{"version":2,"nodes":[${dNode("a", label = label)}],"edges":[],${arrays(8)}}""", "json", "")
    }
    // The first string of a body is not escaped: an empty key ends at its second quote.
    refuses(validate, """{"":1,"version":2,"nodes":[${dNode("a")}],"edges":[],${arrays(8)}}""", "json", "")
}

/** Spec "Logical layout" 1 and 2: back edges by depth-first search from the roots, levels over the other edges. */
internal fun guardDiagramLoops(rules: DiagramRules) {
    fun ranked(nodes: String, edges: String, back: List<Int>, vararg levels: String) {
        val body = diagramV2(
            nodes.split(" ").joinToString(",") { dNode(it) },
            edges.split(" ").joinToString(",") { dEdge(it.substringBefore(">"), it.substringAfter(">")) },
        )
        val diagram = diagramOf(rules.validate(body), body)
        val expected = levels.map { it.split(" ") }
        assertEquals(body, back, diagram.back)
        assertEquals(body, expected, diagram.levels)
        val layout = rules.layout(diagram)
        assertEquals(body, back, layout.back)
        assertEquals(body, expected.flatMapIndexed { row, level -> level.mapIndexed { col, id -> id to DiagramCell(row, col) } }.toMap(), layout.nodes)
        assertEquals(body, expected.size to expected.maxOf { it.size }, layout.rows to layout.columns)
    }
    // Roots start the search before any other node, so the edge that closes the path from the root goes back.
    ranked("a b start", "b>a a>b start>b", listOf(1), "start", "b", "a")
    // Two roots reach one loop from different sides: the first root in the input decides, also when it is the first node.
    ranked("p q a b", "p>a q>b a>b b>a", listOf(3), "p q", "a", "b")
    // Without a root the search starts at the first node of the input.
    ranked("x y", "y>x x>y", listOf(0), "x", "y")
    // A second way into a finished node is not a way back.
    ranked("a b c d", "a>b a>c b>d c>d", emptyList(), "a", "b c", "d")
    ranked("a b c", "a>c b>c", emptyList(), "a b", "c")
    ranked("a b c", "a>b b>c a>c", emptyList(), "a", "b", "c")
    // Back edges are listed in edge order, whatever order the search met them in.
    ranked("a b c", "a>b b>c b>a c>a", listOf(2, 3), "a", "b", "c")
    ranked("a b c d", "a>b b>c c>d d>b", listOf(3), "a", "b", "c", "d")
    ranked("a b c d", "a>b b>a c>d d>c", listOf(1, 3), "a c", "b d")
}

/** Spec "Logical layout" 3 to 6: label rows, lanes, cells and group ranges. */
internal fun guardDiagramRows(rules: DiagramRules) {
    fun layoutOf(body: String) = rules.layout(diagramOf(rules.validate(body), body.take(200)))
    fun cell(row: Int, col: Int) = DiagramCell(row, col)
    // A labeled returning edge keeps its label cell under its source, in the source's lane.
    val retry = layoutOf(RETRY_DIAGRAM)
    assertEquals(mapOf("request" to cell(0, 0), "check" to cell(1, 1), "store" to cell(3, 1), "reply" to cell(4, 0)), retry.nodes)
    assertEquals(mapOf(1 to cell(2, 1), 2 to cell(2, 2)), retry.labels)
    assertEquals(mapOf("gw" to DiagramGroupRange(1, 3, 1, 2)), retry.groups)
    assertEquals(listOf(2), retry.back)
    assertEquals(5 to 3, retry.rows to retry.columns)
    // A label row exists only under a level that a labeled edge leaves.
    val chain = layoutOf(
        diagramV2(
            listOf("a", "b", "c", "d").joinToString(",") { dNode(it) },
            "${dEdge("a", "b", ",\"label\":\"x\"")},${dEdge("b", "c")},${dEdge("c", "d", ",\"label\":\"y\"")}",
        ),
    )
    assertEquals(mapOf("a" to cell(0, 0), "b" to cell(2, 0), "c" to cell(3, 0), "d" to cell(5, 0)), chain.nodes)
    assertEquals(mapOf(0 to cell(1, 0), 2 to cell(4, 0)), chain.labels)
    assertEquals(emptyMap<String, DiagramGroupRange>(), chain.groups)
    assertEquals(6 to 1, chain.rows to chain.columns)
    // Two lanes share one label row; each label cell stays in the lane of its source.
    val lanes = layoutOf(
        diagramV2(
            "${dNode("a", ",\"group\":\"g1\"")},${dNode("b", ",\"group\":\"g2\"")},${dNode("c")}",
            "${dEdge("a", "c", ",\"label\":\"p\"")},${dEdge("b", "c", ",\"label\":\"q\"")}",
            "\"groups\":[${dGroup("g1")},${dGroup("g2")}],",
        ),
    )
    assertEquals(mapOf("a" to cell(0, 0), "b" to cell(0, 1), "c" to cell(2, 2)), lanes.nodes)
    assertEquals(mapOf(0 to cell(1, 0), 1 to cell(1, 1)), lanes.labels)
    assertEquals(mapOf("g1" to DiagramGroupRange(0, 0, 0, 0), "g2" to DiagramGroupRange(0, 0, 1, 1)), lanes.groups)
    assertEquals(3 to 3, lanes.rows to lanes.columns)
    // Lanes follow the first node of each group, not the order of the group list; a group without a node has no box.
    val order = layoutOf(
        diagramV2(
            "${dNode("x", ",\"group\":\"g2\"")},${dNode("y", ",\"group\":\"g1\"")},${dNode("z")},${dNode("w", ",\"group\":\"g2\"")}",
            head = "\"groups\":[${dGroup("g1")},${dGroup("g2")},${dGroup("g3")}],",
        ),
    )
    assertEquals(mapOf("x" to cell(0, 0), "w" to cell(0, 1), "y" to cell(0, 2), "z" to cell(0, 3)), order.nodes)
    assertEquals(mapOf("g2" to DiagramGroupRange(0, 0, 0, 1), "g1" to DiagramGroupRange(0, 0, 2, 2)), order.groups)
    assertEquals(1 to 4, order.rows to order.columns)
    // A group box ends at its last member row; the label row under the last level is not part of it.
    val tail = layoutOf(
        diagramV2(
            "${dNode("a", ",\"group\":\"g\"")},${dNode("b")},${dNode("c", ",\"group\":\"g\"")}",
            "${dEdge("a", "b")},${dEdge("b", "c")},${dEdge("c", "a", ",\"label\":\"again\"")}",
            "\"groups\":[${dGroup("g")}],",
        ),
    )
    assertEquals(mapOf("a" to cell(0, 0), "b" to cell(1, 1), "c" to cell(2, 0)), tail.nodes)
    assertEquals(mapOf(2 to cell(3, 0)), tail.labels)
    assertEquals(mapOf("g" to DiagramGroupRange(0, 2, 0, 0)), tail.groups)
    assertEquals(listOf(2), tail.back)
    assertEquals(4 to 2, tail.rows to tail.columns)
    // Version 1 has one lane: the column is the place within the level.
    val one = layoutOf(diagramJson(5, listOf(0 to 2, 1 to 3, 2 to 3, 0 to 3).joinToString(",") { (a, b) -> """{"from":"n$a","to":"n$b"}""" }))
    assertEquals(mapOf("n0" to cell(0, 0), "n1" to cell(0, 1), "n4" to cell(0, 2), "n2" to cell(1, 0), "n3" to cell(2, 0)), one.nodes)
    assertEquals(3 to 3, one.rows to one.columns)
}

/** Spec "Drawing", Ports: on each side of an item the lines to the next row come first and the gutter lines last. */
internal fun guardDiagramPorts(rules: DiagramRules) {
    fun linesOf(body: String): List<DiagramLine> {
        val diagram = diagramOf(rules.validate(body), body.take(200))
        return rules.lines(diagram, rules.layout(diagram))
    }
    fun plain(nodes: String, edges: String) = linesOf(
        diagramV2(
            nodes.split(" ").joinToString(",") { dNode(it) },
            edges.split(" ").joinToString(",") { dEdge(it.substringBefore(">"), it.substringAfter(">")) },
        ),
    )
    fun line(edge: Int, order: Int, from: Pair<Int, Int>, to: Pair<Int, Int>, gutter: Boolean, exit: Pair<Int, Int>, entry: Pair<Int, Int>) =
        DiagramLine(
            edge, order, DiagramCell(from.first, from.second), DiagramCell(to.first, to.second), gutter,
            DiagramPort(exit.first, exit.second), DiagramPort(entry.first, entry.second),
        )
    // "API" has a gutter line to "Cache" (edge 1) and a line to the "miss" label under it (edge 2): the gutter line leaves on
    // the right. "Cache" is entered from the row above (edge 3) and from the gutter (edge 1): the gutter line enters on the right.
    assertEquals(
        listOf(
            line(0, 0, 0 to 0, 1 to 0, false, 0 to 1, 0 to 1),
            line(0, 1, 1 to 0, 2 to 1, false, 0 to 1, 0 to 1),
            line(1, 0, 2 to 1, 5 to 1, true, 1 to 2, 1 to 2),
            line(2, 0, 2 to 1, 3 to 1, false, 0 to 2, 0 to 1),
            line(2, 1, 3 to 1, 4 to 2, false, 0 to 1, 0 to 1),
            line(3, 0, 4 to 2, 5 to 1, false, 0 to 1, 0 to 2),
        ),
        linesOf(sharedDiagramBody("v2 groups labels and both ways")),
    )
    // A labeled return: the label cell is the end of the first line and the start of the gutter line.
    assertEquals(
        listOf(
            line(0, 0, 0 to 0, 1 to 1, false, 0 to 1, 0 to 1),
            line(1, 0, 1 to 1, 2 to 1, false, 0 to 2, 0 to 1),
            line(1, 1, 2 to 1, 3 to 1, false, 0 to 1, 0 to 1),
            line(2, 0, 1 to 1, 2 to 2, false, 1 to 2, 0 to 1),
            line(2, 1, 2 to 2, 0 to 0, true, 0 to 1, 0 to 1),
            line(3, 0, 3 to 1, 4 to 0, false, 0 to 1, 0 to 1),
        ),
        linesOf(RETRY_DIAGRAM),
    )
    // The gutter line is last even when its other end is in a lower column than the line to the next row.
    assertEquals(
        listOf(
            line(0, 0, 0 to 1, 1 to 1, false, 0 to 2, 0 to 1),
            line(1, 0, 0 to 1, 2 to 0, true, 1 to 2, 1 to 2),
            line(2, 0, 1 to 1, 2 to 0, false, 0 to 1, 0 to 2),
            line(3, 0, 0 to 0, 1 to 0, false, 0 to 1, 0 to 1),
        ),
        plain("x y m1 m2 z", "y>m2 y>z m2>z x>m1"),
    )
    // Lines of one kind follow the column of their other end, not the edge order.
    assertEquals(
        listOf(line(0, 0, 0 to 0, 1 to 1, false, 1 to 2, 0 to 1), line(1, 0, 0 to 0, 1 to 0, false, 0 to 2, 0 to 1)),
        plain("t l r", "t>r t>l"),
    )
    assertEquals(
        listOf(line(0, 0, 0 to 1, 1 to 0, false, 0 to 1, 1 to 2), line(1, 0, 0 to 0, 1 to 0, false, 0 to 1, 0 to 2)),
        plain("l r b", "r>b l>b"),
    )
    // With the same kind and the same column the edge index decides.
    assertEquals(
        listOf(
            line(0, 0, 0 to 0, 1 to 0, false, 0 to 3, 0 to 1),
            line(1, 0, 1 to 0, 2 to 0, false, 0 to 1, 0 to 2),
            line(2, 0, 2 to 0, 3 to 0, false, 0 to 1, 0 to 2),
            line(3, 0, 0 to 0, 2 to 0, true, 1 to 3, 1 to 2),
            line(4, 0, 0 to 0, 3 to 0, true, 2 to 3, 1 to 2),
        ),
        plain("a b c d", "a>b b>c c>d a>c a>d"),
    )
}

/** Spec "Interaction": joined nodes in node input order without the selected node, active edges ascending. */
internal fun guardDiagramSelection(rules: DiagramRules) {
    val body = diagramV2(
        listOf("a", "b", "c", "d").joinToString(",") { dNode(it) },
        "${dEdge("a", "b")},${dEdge("b", "a")},${dEdge("c", "a")},${dEdge("c", "d")}",
    )
    val diagram = diagramOf(rules.validate(body), body)
    fun pick(selection: DiagramSelection) = rules.selection(diagram, selection)
    assertEquals(DiagramHighlight(listOf("b", "c"), listOf(0, 1, 2)), pick(DiagramSelection.Node("a")))
    assertEquals(DiagramHighlight(listOf("a"), listOf(0, 1)), pick(DiagramSelection.Node("b")))
    assertEquals(DiagramHighlight(listOf("a", "d"), listOf(2, 3)), pick(DiagramSelection.Node("c")))
    assertEquals(DiagramHighlight(listOf("c"), listOf(3)), pick(DiagramSelection.Node("d")))
    assertEquals(DiagramHighlight(listOf("a", "b"), listOf(1)), pick(DiagramSelection.Edge(1)))
    assertEquals(DiagramHighlight(listOf("a", "c"), listOf(2)), pick(DiagramSelection.Edge(2)))
    assertEquals(DiagramHighlight(listOf("c", "d"), listOf(3)), pick(DiagramSelection.Edge(3)))
    assertEquals(DiagramHighlight(emptyList(), emptyList()), pick(DiagramSelection.Node("zz")))
}

class DiagramGuardTest {
    @Test fun exactBodyNodeAndEdgeLimits() = guardDiagramSize(::parseChatDiagram)
    @Test fun plainLabelsUseUnicodeCodePointLimits() = guardDiagramLabels(::parseChatDiagram)
    @Test fun strictSchemaRejectsUnsupportedFieldsAndTypes() = guardDiagramSchema(::parseChatDiagram)
    @Test fun dagLevelsUseMaximumParentDepthAndInputOrder() = guardDiagramGraph(::parseChatDiagram)
    @Test fun theFirstFailingCheckGivesTheReasonAndPath() = guardDiagramOrder(::validateChatDiagram)
    @Test fun groupsAreCheckedBeforeNodesInTheirOwnNameSpace() = guardDiagramGroups(::validateChatDiagram)
    @Test fun nodesAreCheckedIdLabelGroupChanged() = guardDiagramNodes(::validateChatDiagram)
    @Test fun edgesAreCheckedEndsSelfLabelBothWaysRepeat() = guardDiagramEdges(::validateChatDiagram)
    @Test fun nestingCountsBracketsOutsideStringsOnly() = guardDiagramNesting(::validateChatDiagram)
    @Test fun returningEdgesAreFoundDepthFirstFromTheRoots() = guardDiagramLoops(shippedDiagramRules)
    @Test fun labelRowsLanesAndGroupRangesFollowTheGrid() = guardDiagramRows(shippedDiagramRules)
    @Test fun selectionListsJoinedNodesAndActiveEdges() = guardDiagramSelection(shippedDiagramRules)
    @Test fun gutterLinesTakeTheLastPortsOnEachSideOfAnItem() = guardDiagramPorts(shippedDiagramRules)

    @Test fun skippedDepthEdgesUseTheGutterAndAdjacentEdgesUseEmptyLevelGaps() {
        val diagram = parseChatDiagram(diagramJson(3, """{"from":"n0","to":"n1"},{"from":"n1","to":"n2"},{"from":"n0","to":"n2"}"""))!!
        val geometry = DiagramGeometry(listOf(IntOffset(0, 0), IntOffset(0, 88), IntOffset(0, 216)),
            listOf(IntSize(100, 40), IntSize(100, 80), IntSize(100, 40)), 100)
        assertEquals(listOf(Offset(50f, 40f), Offset(50f, 64f), Offset(124f, 64f),
            Offset(124f, 192f), Offset(50f, 192f), Offset(50f, 216f)),
            diagramEdgeRoute(diagram, diagram.edges.last(), geometry, 24f))
        for (edge in diagram.edges) {
            val route = diagramEdgeRoute(diagram, edge, geometry, 24f)
            for ((a, b) in route.zipWithNext()) {
                for (i in diagram.nodes.indices) {
                    val p = geometry.positions[i]
                    val size = geometry.sizes[i]
                    val intersectsInterior = if (a.x == b.x) a.x > p.x && a.x < p.x + size.width &&
                        maxOf(a.y, b.y) > p.y && minOf(a.y, b.y) < p.y + size.height
                    else a.y > p.y && a.y < p.y + size.height &&
                        maxOf(a.x, b.x) > p.x && minOf(a.x, b.x) < p.x + size.width
                    assertFalse("edge $edge crosses node $i: $a -> $b", intersectsInterior)
                }
            }
        }
    }

    @Test fun onlyCompleteExactUnindentedFencesRender() {
        val fence = diagramFence()
        val block = markdownBlocks(fence).single() as MarkdownBlock.Diagram
        assertEquals(fence, block.source)
        val crlf = fence.replace("\n", "\r\n")
        assertEquals(crlf, (markdownBlocks(crlf).single() as MarkdownBlock.Diagram).source)
        assertEquals(crlf, diagramMessageParts(crlf).single().text)
        assertTrue(diagramMessageParts(crlf).single().diagramSource)
        for (source in listOf(fence.removeSuffix("\n```"), fence.replace("```zigmini-diagram", "```mermaid"),
            fence.replace("```zigmini-diagram", " ```zigmini-diagram"), fence.replace("```zigmini-diagram", "```zigmini-diagram "),
            "````\n$fence\n````", diagramFence("{}").removeSuffix("\n```"), "```zigmini-diagram\n```", "```zigmini-diagram\r\n```")) {
            assertEquals(listOf(MarkdownBlock.Text(source)), markdownBlocks(source))
        }
    }

    @Test fun aCompleteFenceWithARefusedBodyBecomesANoticeBlockWithTheExactSource() {
        val empty = diagramFence("{}")
        assertEquals(listOf(MarkdownBlock.DiagramInvalid("version", "version", null, null, empty)), markdownBlocks(empty))
        // One empty body line is a body; no body line at all is an ordinary code block (onlyCompleteExactUnindentedFencesRender).
        assertEquals(listOf(MarkdownBlock.DiagramInvalid("json", "", null, null, diagramFence(""))), markdownBlocks(diagramFence("")))
        assertTrue(diagramMessageParts(empty).single().diagramSource)
        val counted = diagramFence(diagramV2("")).replace("\n", "\r\n")
        assertEquals(listOf(MarkdownBlock.DiagramInvalid("count", "nodes", 1, 16, counted)), markdownBlocks(counted))
        val labeled = diagramFence(diagramJson(edges = """{"from":"n0","to":"n1","label":"yes"}"""))
        val blocks = markdownBlocks("before\n\n$labeled\n\n| h | v |\n| - | - |\n| x | y |\n\nafter")
        assertEquals(4, blocks.size)
        assertEquals(MarkdownBlock.Text("before"), blocks[0])
        assertEquals(MarkdownBlock.DiagramInvalid("key", "edges[0].label", null, null, labeled), blocks[1])
        assertTrue(blocks[2] is MarkdownBlock.Table)
        assertEquals(MarkdownBlock.Text("after"), blocks[3])
    }

    @Test fun diagramsCoexistWithTablesCodeAndStreamingTail() {
        val source = "intro\n\n${diagramFence()}\n\n| h | v |\n| - | - |\n| x | y |\n\n```kotlin\n${diagramFence()}\n```\ntail"
        val blocks = markdownBlocks(source)
        assertEquals(1, blocks.filterIsInstance<MarkdownBlock.Diagram>().size)
        assertEquals(1, blocks.filterIsInstance<MarkdownBlock.Table>().size)
        assertTrue((blocks.last() as MarkdownBlock.Text).text.endsWith("tail"))
        val partial = diagramFence().removeSuffix("\n```")
        assertEquals(listOf(MarkdownBlock.Text(partial)), markdownBlocks(partial))
        assertTrue(markdownBlocks("$partial\n```\n$partial").last() is MarkdownBlock.Text)
    }
}
