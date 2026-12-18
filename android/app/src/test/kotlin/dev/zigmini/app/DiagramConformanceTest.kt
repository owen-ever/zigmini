package dev.zigmini.app

import dev.zigmini.app.ui.ChatDiagram
import dev.zigmini.app.ui.DiagramEdge
import dev.zigmini.app.ui.DiagramGroup
import dev.zigmini.app.ui.DiagramHighlight
import dev.zigmini.app.ui.DiagramLine
import dev.zigmini.app.ui.DiagramLogicalLayout
import dev.zigmini.app.ui.DiagramNode
import dev.zigmini.app.ui.DiagramSelection
import dev.zigmini.app.ui.DiagramValidation
import dev.zigmini.app.ui.diagramLines
import dev.zigmini.app.ui.diagramLogicalLayout
import dev.zigmini.app.ui.diagramSelection
import dev.zigmini.app.ui.parseChatDiagram
import dev.zigmini.app.ui.validateChatDiagram
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.boolean
import kotlinx.serialization.json.int
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/** The contract functions under test: the shipped ones, or a mutated copy in [DiagramMutationTest]. */
internal class DiagramRules(
    val validate: (String) -> DiagramValidation,
    val layout: (ChatDiagram) -> DiagramLogicalLayout,
    val selection: (ChatDiagram, DiagramSelection) -> DiagramHighlight,
    val lines: (ChatDiagram, DiagramLogicalLayout) -> List<DiagramLine>,
)

internal val shippedDiagramRules = DiagramRules(::validateChatDiagram, ::diagramLogicalLayout, ::diagramSelection, ::diagramLines)

/** Every reason code of the contract (spec "Validation order and reasons"); each has a notice text key. */
internal val DIAGRAM_REASONS = listOf("size", "json", "version", "missing", "key", "type", "text", "count", "id", "ref", "self", "duplicate", "cycle")

/** The cases the web tests read too. They live under android/ because the Android build mounts only that folder. */
internal val diagramCases: JsonObject by lazy {
    Json.parseToJsonElement(File("../core/src/test/resources/diagram-conformance.json").readText()).jsonObject
}

internal fun diagramCasesOf(kind: String): List<JsonObject> = diagramCases.getValue(kind).jsonArray.map { it.jsonObject }

internal fun JsonObject.text(key: String): String = getValue(key).jsonPrimitive.content

/** As the file's "about" says: the raw bodyText, or the body serialized compactly in key order; padTo pads with spaces. */
internal fun diagramCaseBody(case: JsonObject): String {
    val text = case["bodyText"]?.jsonPrimitive?.content ?: case.getValue("body").toString()
    val padTo = case["padTo"]?.jsonPrimitive?.int ?: return text
    return text.padEnd(padTo)
}

internal fun sharedDiagramBody(name: String): String = diagramCaseBody(diagramCasesOf("valid").single { it.text("name") == name })

internal fun diagramOf(result: DiagramValidation, name: String): ChatDiagram =
    (result as? DiagramValidation.Valid)?.diagram ?: throw AssertionError("$name: expected a diagram, got $result")

private fun cells(json: JsonElement): Map<String, List<Int>> =
    json.jsonObject.mapValues { (_, cell) -> cell.jsonArray.map { it.jsonPrimitive.int } }

internal fun guardDiagramValidCases(rules: DiagramRules) {
    for (case in diagramCasesOf("valid")) {
        val name = case.text("name")
        val source = diagramCaseBody(case)
        val diagram = diagramOf(rules.validate(source), name)
        val body = Json.parseToJsonElement(source).jsonObject
        assertEquals(name, body.getValue("version").jsonPrimitive.int, diagram.version)
        assertEquals(name, body["title"]?.jsonPrimitive?.content, diagram.title)
        assertEquals(
            name,
            body["groups"]?.jsonArray.orEmpty().map { it.jsonObject }.map { DiagramGroup(it.text("id"), it.text("label")) },
            diagram.groups,
        )
        assertEquals(
            name,
            body.getValue("nodes").jsonArray.map { it.jsonObject }.map {
                DiagramNode(it.text("id"), it.text("label"), it["group"]?.jsonPrimitive?.content, it["changed"]?.jsonPrimitive?.boolean ?: false)
            },
            diagram.nodes,
        )
        assertEquals(
            name,
            body.getValue("edges").jsonArray.map { it.jsonObject }.map {
                DiagramEdge(it.text("from"), it.text("to"), it["label"]?.jsonPrimitive?.content, it["bidirectional"]?.jsonPrimitive?.boolean ?: false)
            },
            diagram.edges,
        )
        val expected = case["layout"]?.jsonObject
        if (expected != null) {
            val layout = rules.layout(diagram)
            assertEquals("$name: nodes", cells(expected.getValue("nodes")), layout.nodes.mapValues { (_, cell) -> listOf(cell.row, cell.col) })
            assertEquals(
                "$name: labels", cells(expected.getValue("labels")),
                layout.labels.entries.associate { (edge, cell) -> edge.toString() to listOf(cell.row, cell.col) },
            )
            assertEquals(
                "$name: groups", cells(expected.getValue("groups")),
                layout.groups.mapValues { (_, box) -> listOf(box.rowStart, box.rowEnd, box.colStart, box.colEnd) },
            )
            assertEquals("$name: back", expected.getValue("back").jsonArray.map { it.jsonPrimitive.int }, layout.back)
            assertEquals("$name: back edges of the parsed diagram", layout.back, diagram.back)
        }
        for (pick in case["selection"]?.jsonArray.orEmpty().map { it.jsonObject }) {
            val selection: DiagramSelection =
                pick["node"]?.let { DiagramSelection.Node(it.jsonPrimitive.content) } ?: DiagramSelection.Edge(pick.getValue("edge").jsonPrimitive.int)
            val highlight = rules.selection(diagram, selection)
            assertEquals("$name $selection: related", pick.getValue("related").jsonArray.map { it.jsonPrimitive.content }, highlight.related)
            assertEquals("$name $selection: edges", pick.getValue("edges").jsonArray.map { it.jsonPrimitive.int }, highlight.edges)
        }
    }
}

internal fun guardDiagramInvalidCases(rules: DiagramRules) {
    for (case in diagramCasesOf("invalid")) {
        val expected = DiagramValidation.Invalid(case.text("reason"), case.text("path"), case["min"]?.jsonPrimitive?.int, case["max"]?.jsonPrimitive?.int)
        assertEquals(case.text("name"), expected, rules.validate(diagramCaseBody(case)))
    }
}

/** Android half of the shared contract (.omo/evidence/diagram-v2-df9b799d/spec.md); the web half is test/unit/diagram-web.guards.ts. */
class DiagramConformanceTest {
    @Test fun everySharedValidCaseIsAcceptedWithItsLayoutAndSelection() = guardDiagramValidCases(shippedDiagramRules)

    @Test fun everySharedInvalidCaseGivesItsReasonPathAndBounds() = guardDiagramInvalidCases(shippedDiagramRules)

    @Test fun theSharedFileStillCoversEveryReasonAndEveryKindOfCase() {
        val valid = diagramCasesOf("valid")
        val invalid = diagramCasesOf("invalid")
        assertTrue(valid.any { "layout" in it } && valid.any { "selection" in it } && valid.any { "padTo" in it })
        assertTrue(invalid.any { "bodyText" in it } && invalid.any { "padTo" in it } && invalid.any { "min" in it } && invalid.any { "max" in it })
        assertEquals(DIAGRAM_REASONS.toSet(), invalid.map { it.text("reason") }.toSet())
    }

    @Test fun parseStillGivesTheDiagramOrNull() {
        for (case in diagramCasesOf("valid")) assertNotNull(case.text("name"), parseChatDiagram(diagramCaseBody(case)))
        for (case in diagramCasesOf("invalid")) assertNull(case.text("name"), parseChatDiagram(diagramCaseBody(case)))
    }
}
