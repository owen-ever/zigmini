package dev.zigmini.app

import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.IntRect
import androidx.compose.ui.unit.IntSize
import dev.zigmini.app.ui.ChatDiagram
import dev.zigmini.app.ui.DiagramGeometry
import dev.zigmini.app.ui.DiagramGroupBox
import dev.zigmini.app.ui.DiagramScene
import dev.zigmini.app.ui.DiagramSelection
import dev.zigmini.app.ui.diagramAnnouncement
import dev.zigmini.app.ui.diagramDescription
import dev.zigmini.app.ui.diagramEdgeName
import dev.zigmini.app.ui.diagramEdgeRoute
import dev.zigmini.app.ui.diagramHit
import dev.zigmini.app.ui.diagramInvalidReason
import dev.zigmini.app.ui.diagramLogicalLayout
import dev.zigmini.app.ui.diagramNodeName
import dev.zigmini.app.ui.diagramSceneV1
import dev.zigmini.app.ui.diagramSceneV2
import dev.zigmini.app.ui.parseChatDiagram
import dev.zigmini.core.I18n
import dev.zigmini.core.UiLanguage
import dev.zigmini.core.strings.DiagramsStrings
import kotlinx.serialization.json.int
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

private fun diagram(body: String): ChatDiagram = parseChatDiagram(body) ?: throw AssertionError("expected a diagram: ${body.take(200)}")

private fun assertRoute(name: String, expected: List<Pair<Float, Float>>, actual: List<Offset>) {
    assertEquals("$name: $actual", expected.size, actual.size)
    for ((index, point) in expected.withIndex()) {
        assertEquals("$name point $index x: $actual", point.first, actual[index].x, 0.01f)
        assertEquals("$name point $index y: $actual", point.second, actual[index].y, 0.01f)
    }
}

/** [RETRY_DIAGRAM] with 100x40 nodes and 40x20 label cells at one pixel per dp, so the numbers are the spec's own. */
private fun retryScene(): DiagramScene {
    val retry = diagram(RETRY_DIAGRAM)
    return diagramSceneV2(retry, diagramLogicalLayout(retry), List(4) { IntSize(100, 40) }, mapOf(1 to IntSize(40, 20), 2 to IntSize(40, 20)), mapOf("gw" to 50), 1f)
}

/** Physical drawing rules (spec "Drawing"), the tap target rule and the screen reader texts, without Compose. */
class DiagramSceneTest {
    @Test fun versionOneSceneKeepsItsCentredLevelsGapsAndRoutes() {
        val four = diagram(diagramJson(4, """{"from":"n0","to":"n1"},{"from":"n0","to":"n2"},{"from":"n1","to":"n3"},{"from":"n0","to":"n3"}"""))
        val sizes = listOf(IntSize(60, 40), IntSize(100, 40), IntSize(80, 60), IntSize(90, 40))
        val scene = diagramSceneV1(four, sizes, 1f)
        // Levels [n0] [n1 n2] [n3]: the widest is 100 + 24 + 80 = 204, the others are centred on it; levels are 48 apart.
        assertEquals(listOf(IntRect(72, 0, 132, 40), IntRect(0, 88, 100, 128), IntRect(124, 88, 204, 148), IntRect(57, 196, 147, 236)), scene.nodes)
        assertEquals(252 to 236, scene.width to scene.height)
        val geometry = DiagramGeometry(listOf(IntOffset(72, 0), IntOffset(0, 88), IntOffset(124, 88), IntOffset(57, 196)), sizes, 204)
        assertEquals(four.edges.map { listOf(diagramEdgeRoute(four, it, geometry, 24f)) }, scene.routes)
        assertRoute("n0 to n1", listOf(102f to 40f, 102f to 64f, 50f to 64f, 50f to 88f), scene.routes[0].single())
        assertRoute("n0 to n3 by the gutter", listOf(102f to 40f, 102f to 64f, 228f to 64f, 228f to 172f, 102f to 172f, 102f to 196f), scene.routes[3].single())
        assertTrue(scene.labels.isEmpty() && scene.groups.isEmpty())
    }

    @Test fun versionOneWithoutASkippedLevelReservesNoGutterAndScalesWithDensity() {
        val scene = diagramSceneV1(diagram(diagramJson()), listOf(IntSize(60, 40), IntSize(100, 40)), 2f)
        assertEquals(listOf(IntRect(20, 0, 80, 40), IntRect(0, 136, 100, 176)), scene.nodes)
        assertEquals(100 to 176, scene.width to scene.height)
        assertRoute("n0 to n1", listOf(50f to 40f, 50f to 88f, 50f to 88f, 50f to 136f), scene.routes.single().single())
    }

    @Test fun versionTwoSpreadsPortsSharesGapBandsAndRoutesTheReturnByTheGutter() {
        val scene = retryScene()
        // Columns at 8, 132, 256 (8 outside the cells for the group box); rows 72 apart below a 72 reserve for the returning line.
        assertEquals(listOf(IntRect(8, 72, 108, 112), IntRect(132, 184, 232, 224), IntRect(132, 388, 232, 428), IntRect(8, 500, 108, 540)), scene.nodes)
        assertEquals(mapOf(1 to IntRect(162, 296, 202, 316), 2 to IntRect(256, 296, 296, 316)), scene.labels)
        assertEquals(listOf(DiagramGroupBox("gw", IntRect(124, 152, 304, 436))), scene.groups)
        assertEquals(328 to 540, scene.width to scene.height)
        assertEquals(listOf(1, 2, 2, 1), scene.routes.map { it.size })
        assertRoute("request to check", listOf(58f to 112f, 58f to 132f, 182f to 132f, 182f to 184f), scene.routes[0].single())
        // Two lines leave "check": ports at one and two thirds, and two evenly spaced heights in the band 232..256.
        assertRoute("check to ok", listOf(165.33f to 224f, 165.33f to 240f, 182f to 240f, 182f to 296f), scene.routes[1][0])
        assertRoute("ok to store", listOf(182f to 316f, 182f to 332f, 182f to 332f, 182f to 388f), scene.routes[1][1])
        assertRoute("check to retry", listOf(198.67f to 224f, 198.67f to 248f, 276f to 248f, 276f to 296f), scene.routes[2][0])
        // The return leaves the label cell downwards, goes right to the gutter at 304 + 12, up, and enters "request" from above.
        assertRoute("retry to request", listOf(276f to 316f, 276f to 340f, 316f to 340f, 316f to 20f, 58f to 20f, 58f to 72f), scene.routes[2][1])
        assertRoute("store to reply", listOf(182f to 428f, 182f to 448f, 58f to 448f, 58f to 500f), scene.routes[3].single())
    }

    @Test fun versionTwoWithoutGroupsUsesTheNarrowGapAndReservesSpaceAboveAndBelowAReturn() {
        val pair = diagram(diagramV2("${dNode("a")},${dNode("b")}", "${dEdge("a", "b")},${dEdge("b", "a")}"))
        val scene = diagramSceneV2(pair, diagramLogicalLayout(pair), List(2) { IntSize(100, 40) }, emptyMap(), emptyMap(), 1f)
        assertEquals(listOf(IntRect(0, 48, 100, 88), IntRect(0, 136, 100, 176)), scene.nodes)
        assertEquals(124 to 224, scene.width to scene.height)
        assertRoute("a to b", listOf(50f to 88f, 50f to 112f, 50f to 112f, 50f to 136f), scene.routes[0].single())
        assertRoute("b back to a", listOf(50f to 176f, 50f to 200f, 112f to 200f, 112f to 24f, 50f to 24f, 50f to 48f), scene.routes[1].single())
    }

    @Test fun aGutterLineLeavesAndEntersRightOfTheLinesToTheNextRow() {
        val cache = diagram(sharedDiagramBody("v2 groups labels and both ways"))
        val scene = diagramSceneV2(
            cache, diagramLogicalLayout(cache), List(5) { IntSize(90, 40) }, mapOf(0 to IntSize(40, 20), 2 to IntSize(40, 20)), emptyMap(), 1f,
        )
        // "API" and "Cache" share the column at x 122 and are 90 wide: two lines on a side use the ports at 152 and 182.
        assertEquals(listOf(122, 122), listOf(scene.nodes[1].left, scene.nodes[2].left))
        assertEquals("API to the miss label leaves on the left", 152f, scene.routes[2][0].first().x, 0.01f)
        assertEquals("API to Cache by the gutter leaves on the right", 182f, scene.routes[1][0].first().x, 0.01f)
        assertEquals("Database to Cache enters on the left", 152f, scene.routes[3][0].last().x, 0.01f)
        assertEquals("the gutter line enters Cache on the right", 182f, scene.routes[1][0].last().x, 0.01f)
        // So the gutter line turns right of everything that goes down under "API".
        val turn = scene.routes[1][0][1]
        assertTrue(scene.routes[2][0].all { it.x < turn.x })
    }

    @Test fun aLaneIsAtLeastAsWideAsItsGroupLabel() {
        val two = diagram(diagramV2("${dNode("r", ",\"group\":\"g\"")},${dNode("s", ",\"group\":\"g\"")}", head = "\"groups\":[${dGroup("g")}],"))
        val scene = diagramSceneV2(two, diagramLogicalLayout(two), List(2) { IntSize(40, 40) }, emptyMap(), mapOf("g" to 111), 1f)
        // The cells span 40 + 24 + 40 = 104; the 7 missing pixels go to the columns (4 and 3), and the cells stay centred.
        assertEquals(listOf(IntRect(10, 32, 50, 72), IntRect(77, 32, 117, 72)), scene.nodes)
        assertEquals(listOf(DiagramGroupBox("g", IntRect(0, 0, 127, 80))), scene.groups)
        assertEquals(127 to 80, scene.width to scene.height)
    }

    @Test fun aTapPicksTheNodeThenTheLabelCellThenTheNearestLineWithinReach() {
        val retry = diagram(RETRY_DIAGRAM)
        val scene = retryScene()
        fun hit(x: Float, y: Float) = diagramHit(retry, scene, Offset(x, y), 12f)
        assertEquals(DiagramSelection.Node("check"), hit(182f, 200f))
        assertEquals("a line ends on this border, the node wins", DiagramSelection.Node("check"), hit(182f, 184f))
        assertEquals(DiagramSelection.Edge(2), hit(276f, 306f))
        assertEquals(DiagramSelection.Edge(3), hit(120f, 448f))
        assertEquals("12 away is still in reach", DiagramSelection.Edge(3), hit(120f, 460f))
        assertNull(hit(120f, 461f))
        assertEquals("between two lines, the nearer one", DiagramSelection.Edge(2), hit(200f, 243f))
        assertEquals("the gutter line of the return", DiagramSelection.Edge(2), hit(316f, 200f))
        assertNull(hit(60f, 300f))
        // Version 1 lines share the middle port: the first edge wins a tie.
        val shared = diagram(diagramJson(3, """{"from":"n0","to":"n2"},{"from":"n1","to":"n2"}"""))
        val one = diagramSceneV1(shared, List(3) { IntSize(100, 40) }, 1f)
        assertEquals(DiagramSelection.Edge(0), diagramHit(shared, one, Offset(112f, 80f), 12f))
    }

    @Test fun announcementsNameTheSelectionItsMarksAndItsRelationsInEdgeOrder() {
        val cache = diagram(sharedDiagramBody("v2 groups labels and both ways"))
        fun en(selection: DiagramSelection?) = diagramAnnouncement(cache, selection, UiLanguage.EN)
        fun ko(selection: DiagramSelection?) = diagramAnnouncement(cache, selection, UiLanguage.KO)
        assertEquals("Selected: API (changed), group Gateway. Goes to: Cache, Database (miss). Comes from: Client (request).", en(DiagramSelection.Node("api")))
        assertEquals("Selected: Cache, group Gateway. Comes from: API, Database (both ways).", en(DiagramSelection.Node("cache")))
        assertEquals("Selected: Database, group Storage. Goes to: Cache (both ways). Comes from: API (miss).", en(DiagramSelection.Node("db")))
        assertEquals("Selected: Log.", en(DiagramSelection.Node("log")))
        assertEquals("Selected: Database → Cache (both ways). Ends: Database, Cache.", en(DiagramSelection.Edge(3)))
        assertEquals("Selected: Client → API (request). Ends: Client, API.", en(DiagramSelection.Edge(0)))
        assertEquals("Selection cleared.", en(null))
        assertEquals("선택함: API (바뀜), 묶음 Gateway. 나가는 흐름: Cache, Database (miss). 들어오는 흐름: Client (request).", ko(DiagramSelection.Node("api")))
        assertEquals("선택함: Database → Cache (양방향). 양 끝: Database, Cache.", ko(DiagramSelection.Edge(3)))
        assertEquals("선택을 풀었습니다.", ko(null))
        val retry = diagram(RETRY_DIAGRAM)
        assertEquals(
            "Selected: Check input (changed), group Gateway. Goes to: Store (ok), Request (retry) (goes back). Comes from: Request.",
            diagramAnnouncement(retry, DiagramSelection.Node("check"), UiLanguage.EN),
        )
        assertEquals(
            "Selected: Request. Goes to: Check input. Comes from: Check input (retry) (goes back).",
            diagramAnnouncement(retry, DiagramSelection.Node("request"), UiLanguage.EN),
        )
        assertEquals(
            "Selected: Check input → Request (retry) (goes back). Ends: Check input, Request.",
            diagramAnnouncement(retry, DiagramSelection.Edge(2), UiLanguage.EN),
        )
    }

    @Test fun theTextAlternativeListsEdgesGroupMembersAndChangedNodes() {
        val cache = diagram(sharedDiagramBody("v2 groups labels and both ways"))
        assertEquals("API (changed), group Gateway", diagramNodeName(cache, cache.nodes[1], UiLanguage.EN))
        assertEquals("Log", diagramNodeName(cache, cache.nodes[4], UiLanguage.EN))
        assertEquals("Database → Cache (both ways)", diagramEdgeName(cache, 3, UiLanguage.EN))
        assertEquals(
            "Diagram. Client → API (request); API → Cache; API → Database (miss); Database → Cache (both ways); " +
                "Group Client: Client; Group Gateway: API, Cache; Group Storage: Database; Changed: API",
            diagramDescription(cache, UiLanguage.EN),
        )
        // Version 1 reads exactly as before this work.
        assertEquals("Diagram. Node 0 → Node 1", diagramDescription(diagram(diagramJson()), UiLanguage.EN))
        assertEquals("다이어그램. Node 0 → Node 1", diagramDescription(diagram(diagramJson()), UiLanguage.KO))
    }

    @Test fun everyReasonHasANoticeLineThatFillsItsPathAndBounds() {
        for (lang in UiLanguage.entries) {
            for (case in diagramCasesOf("invalid")) {
                val line = diagramInvalidReason(case.text("reason"), case.text("path"), case["min"]?.jsonPrimitive?.int, case["max"]?.jsonPrimitive?.int, lang)
                assertTrue("${case.text("name")} in $lang: $line", line.isNotBlank() && '{' !in line && !line.startsWith("diagram."))
            }
            val count = diagramInvalidReason("count", "nodes", 1, 16, lang)
            assertTrue(count, count.contains("nodes") && count.contains("1") && count.contains("16"))
            val text = diagramInvalidReason("text", "groups[2].label", null, 32, lang)
            assertTrue(text, text.contains("groups[2].label") && text.contains("32"))
            assertTrue(diagramInvalidReason("key", "edges[0].label", null, null, lang).contains("edges[0].label"))
        }
        assertNotEquals(
            diagramInvalidReason("cycle", "edges", null, null, UiLanguage.EN),
            diagramInvalidReason("cycle", "edges", null, null, UiLanguage.KO),
        )
    }

    @Test fun theDiagramDictionaryHasBothLanguagesWithTheSamePlaceholders() {
        assertEquals(emptyList<String>(), I18n.blankKeys(DiagramsStrings))
        val placeholder = Regex("""\{(\w+)\}""")
        for ((key, value) in DiagramsStrings) {
            assertEquals(
                key,
                placeholder.findAll(value.first).map { it.groupValues[1] }.toSet(),
                placeholder.findAll(value.second).map { it.groupValues[1] }.toSet(),
            )
        }
        for (reason in DIAGRAM_REASONS) assertTrue(reason, "diagram.invalid.$reason" in DiagramsStrings)
        assertTrue("diagram.invalid.title" in DiagramsStrings)
    }
}
