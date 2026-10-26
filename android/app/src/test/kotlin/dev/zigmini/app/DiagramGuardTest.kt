package dev.zigmini.app

import dev.zigmini.app.ui.ChatDiagram
import dev.zigmini.app.ui.MarkdownBlock
import dev.zigmini.app.ui.markdownBlocks
import dev.zigmini.app.ui.parseChatDiagram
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
    for (label in listOf("", "   ", "x\n", "x\t", "x\u007f", "x\u0000")) {
        assertNull(parse(diagramJson().replace("\"Node 0\"", JsonPrimitive(label).toString())))
        assertNull(parse(diagramJson(title = label)))
    }
    val hostile = "<script> | **x** https://example.invalid"
    assertEquals(hostile, parse(diagramJson().replace("\"Node 0\"", JsonPrimitive(hostile).toString()))!!.nodes.first().label)
}

internal fun guardDiagramSchema(parse: (String) -> ChatDiagram?) {
    val body = diagramJson()
    assertEquals(listOf("n0", "n1"), parse(body)!!.nodes.map { it.id })
    for (invalid in listOf(
        "", "null", "[]", "{", "[".repeat(9000),
        body.replace("\"version\":1", "\"version\":\"1\""),
        body.replace("\"version\":1", "\"version\":2"),
        body.replace("\"version\":1,", ""),
        body.replace("\"version\":1", "\"version\":true"),
        body.replace("\"version\":1", "\"version\":1,\"extra\":0"),
        body.replace("\"nodes\":[", "\"nodes\":null,\"other\":["),
        body.replace("\"edges\":[", "\"edges\":null,\"other\":["),
        body.replace("\"label\":\"Node 0\"", "\"label\":42"),
        body.replace("\"label\":\"Node 0\"", "\"label\":\"Node 0\",\"url\":\"x\""),
        body.replace("\"id\":\"n0\"", "\"id\":\"0bad\""),
        body.replace("\"id\":\"n0\"", "\"id\":\"${"a".repeat(33)}\""),
        body.replace("\"id\":\"n1\"", "\"id\":\"n0\""),
        body.replace("\"to\":\"n1\"", "\"to\":\"missing\""),
        body.replace("\"to\":\"n1\"", "\"to\":\"n1\",\"label\":\"x\""),
        diagramJson(title = " "),
        body.replace("\"version\":1", "\"version\":1,\"title\":null"),
    )) assertNull(invalid.take(120), parse(invalid))
    assertNotNull(parse(body.replace("\"id\":\"n0\"", "\"id\":\"A_09-z\"").replace("\"from\":\"n0\"", "\"from\":\"A_09-z\"")))
    assertNotNull(parse(body.replace("\"id\":\"n0\"", "\"id\":\"${"a".repeat(32)}\"").replace("\"from\":\"n0\"", "\"from\":\"${"a".repeat(32)}\"")))
}

internal fun guardDiagramGraph(parse: (String) -> ChatDiagram?) {
    assertEquals(listOf(listOf("n0", "n1")), parse(diagramJson(edges = ""))!!.levels)
    assertEquals(listOf(listOf("n0"), listOf("n1")), parse(diagramJson())!!.levels)
    val edges = listOf(0 to 2, 1 to 3, 2 to 3, 0 to 3).joinToString(",") { (a, b) -> """{"from":"n$a","to":"n$b"}""" }
    assertEquals(listOf(listOf("n0", "n1", "n4"), listOf("n2"), listOf("n3")), parse(diagramJson(5, edges))!!.levels)
    assertNull(parse(diagramJson(edges = """{"from":"n0","to":"n0"}""")))
    assertNull(parse(diagramJson(edges = """{"from":"n0","to":"n1"},{"from":"n1","to":"n0"}""")))
    assertNull(parse(diagramJson(edges = """{"from":"n0","to":"n1"},{"from":"n0","to":"n1"}""")))
    assertNull(parse(diagramJson(4, """{"from":"n2","to":"n3"},{"from":"n3","to":"n2"}""")))
}

class DiagramGuardTest {
    @Test fun exactBodyNodeAndEdgeLimits() = guardDiagramSize(::parseChatDiagram)
    @Test fun plainLabelsUseUnicodeCodePointLimits() = guardDiagramLabels(::parseChatDiagram)
    @Test fun strictSchemaRejectsUnsupportedFieldsAndTypes() = guardDiagramSchema(::parseChatDiagram)
    @Test fun dagLevelsUseMaximumParentDepthAndInputOrder() = guardDiagramGraph(::parseChatDiagram)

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
            "````\n$fence\n````", diagramFence("{}"))) {
            assertEquals(listOf(MarkdownBlock.Text(source)), markdownBlocks(source))
        }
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
