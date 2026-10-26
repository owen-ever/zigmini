package dev.zigmini.app.ui

import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.IntSize

internal data class DiagramGeometry(val positions: List<IntOffset>, val sizes: List<IntSize>, val contentWidth: Int)

/** Route in empty level gaps; skipped levels use the reserved right gutter instead of crossing labels. */
internal fun diagramEdgeRoute(diagram: ChatDiagram, edge: DiagramEdge, geometry: DiagramGeometry, clearance: Float): List<Offset> {
    val from = diagram.nodes.indexOfFirst { it.id == edge.from }
    val to = diagram.nodes.indexOfFirst { it.id == edge.to }
    val fromLevel = diagram.levels.indexOfFirst { edge.from in it }
    val toLevel = diagram.levels.indexOfFirst { edge.to in it }
    val start = Offset(geometry.positions[from].x + geometry.sizes[from].width / 2f,
        (geometry.positions[from].y + geometry.sizes[from].height).toFloat())
    val end = Offset(geometry.positions[to].x + geometry.sizes[to].width / 2f, geometry.positions[to].y.toFloat())
    val exitY = diagram.levels[fromLevel].maxOf { id ->
        val index = diagram.nodes.indexOfFirst { it.id == id }
        geometry.positions[index].y + geometry.sizes[index].height
    } + clearance
    if (toLevel == fromLevel + 1) return listOf(start, Offset(start.x, exitY), Offset(end.x, exitY), end)
    val enterY = end.y - clearance
    val corridorX = geometry.contentWidth + clearance
    return listOf(start, Offset(start.x, exitY), Offset(corridorX, exitY),
        Offset(corridorX, enterY), Offset(end.x, enterY), end)
}
