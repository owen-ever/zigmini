package dev.zigmini.app.ui

import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.IntRect
import androidx.compose.ui.unit.IntSize
import kotlin.math.roundToInt

data class DiagramCell(val row: Int, val col: Int)

/** Rows and columns of a group box, both ends included. */
data class DiagramGroupRange(val rowStart: Int, val rowEnd: Int, val colStart: Int, val colEnd: Int)

/** The logical grid that web and Android share: cells of nodes and of edge labels (by edge index), group ranges and back edges. */
data class DiagramLogicalLayout(
    val nodes: Map<String, DiagramCell>,
    val labels: Map<Int, DiagramCell>,
    val groups: Map<String, DiagramGroupRange>,
    val back: List<Int>,
    val rows: Int,
    val columns: Int,
)

sealed interface DiagramSelection {
    data class Node(val id: String) : DiagramSelection
    data class Edge(val index: Int) : DiagramSelection
}

/** What a selection lights up: the joined node ids in node input order, and the active edge indexes ascending. */
data class DiagramHighlight(val related: List<String>, val edges: List<Int>)

/**
 * The grid of the shared contract (spec "Logical layout" 3 to 6): one node row per level, a label row under each level that a
 * labeled edge leaves, one lane of columns per group in order of first appearance, and each group's range of rows and columns.
 * Without groups and labels this is the version 1 order: the row is the level, the column is the place within the level.
 */
fun diagramLogicalLayout(diagram: ChatDiagram): DiagramLogicalLayout {
    val ids = mutableListOf<String>()
    val lanes = mutableListOf<String>()
    for (node in diagram.nodes) {
        ids += node.id
        val lane = node.group ?: ""
        if (lane !in lanes) lanes += lane
    }
    val level = IntArray(ids.size)
    for (depth in diagram.levels.indices) for (id in diagram.levels[depth]) level[ids.indexOf(id)] = depth
    val nodeRow = IntArray(diagram.levels.size)
    val labelRow = IntArray(diagram.levels.size)
    var rows = 0
    for (depth in diagram.levels.indices) {
        nodeRow[depth] = rows++
        var labeled = false
        for (edge in diagram.edges) if (edge.label != null && level[ids.indexOf(edge.from)] == depth) labeled = true
        if (labeled) labelRow[depth] = rows++
    }
    val nodes = LinkedHashMap<String, DiagramCell>()
    val labels = LinkedHashMap<Int, DiagramCell>()
    val laneStart = IntArray(lanes.size)
    val laneEnd = IntArray(lanes.size)
    var columns = 0
    for (lane in lanes.indices) {
        val widths = mutableListOf<Int>()
        for (depth in diagram.levels.indices) {
            val row = nodeRow[depth]
            var cells = 0
            for (i in ids.indices) {
                if (level[i] != depth || (diagram.nodes[i].group ?: "") != lanes[lane]) continue
                nodes[ids[i]] = DiagramCell(row, columns + cells)
                cells++
            }
            widths += cells
            cells = 0
            for (e in diagram.edges.indices) {
                val edge = diagram.edges[e]
                if (edge.label == null) continue
                val source = ids.indexOf(edge.from)
                if (level[source] != depth || (diagram.nodes[source].group ?: "") != lanes[lane]) continue
                labels[e] = DiagramCell(labelRow[depth], columns + cells)
                cells++
            }
            widths += cells
        }
        laneStart[lane] = columns
        columns += widths.max()
        laneEnd[lane] = columns - 1
    }
    val groups = LinkedHashMap<String, DiagramGroupRange>()
    for (group in diagram.groups) {
        val memberRows = mutableListOf<Int>()
        for (i in ids.indices) if (diagram.nodes[i].group == group.id) memberRows += nodeRow[level[i]]
        if (memberRows.isEmpty()) continue
        val lane = lanes.indexOf(group.id)
        groups[group.id] = DiagramGroupRange(memberRows.min(), memberRows.max(), laneStart[lane], laneEnd[lane])
    }
    return DiagramLogicalLayout(nodes, labels, groups, diagram.back, rows, columns)
}

/**
 * The highlight of a selection (spec "Interaction"). A node lights every edge that touches it and the nodes at the other ends;
 * an edge lights itself and its two ends. Only authored nodes and edges are used; the drawing itself never changes.
 */
fun diagramSelection(diagram: ChatDiagram, selection: DiagramSelection): DiagramHighlight {
    val active = mutableListOf<Int>()
    val joined = mutableListOf<String>()
    for (e in diagram.edges.indices) {
        val edge = diagram.edges[e]
        if (selection is DiagramSelection.Node && edge.from != selection.id && edge.to != selection.id) continue
        if (selection is DiagramSelection.Edge && e != selection.index) continue
        active += e
        joined += edge.from
        joined += edge.to
    }
    val related = mutableListOf<String>()
    for (node in diagram.nodes) {
        if (node.id !in joined) continue
        if (selection is DiagramSelection.Node && node.id == selection.id) continue
        related += node.id
    }
    return DiagramHighlight(related, active)
}

/** The place of a line among the lines on one side of an item: [slot] of [of], counted from the left. */
data class DiagramPort(val slot: Int, val of: Int)

/**
 * One line of an edge: source to target, or for a labeled edge source to label cell ([order] 0) and label cell to target
 * ([order] 1). A line to any row but the next one is a [gutter] line. [exit] is its port on the bottom of [start], [entry] its
 * port on the top of [end].
 */
data class DiagramLine(
    val edge: Int,
    val order: Int,
    val start: DiagramCell,
    val end: DiagramCell,
    val gutter: Boolean,
    val exit: DiagramPort,
    val entry: DiagramPort,
)

/**
 * The lines of every edge with their ports (spec "Drawing", Ports, as decided by work 893de5cc). On each side of an item the
 * lines to the next row come first and the gutter lines last, so a line that turns right to the gutter never crosses another
 * line under the item. Within each kind the lines follow the column of their other end, then the edge index.
 */
fun diagramLines(diagram: ChatDiagram, grid: DiagramLogicalLayout): List<DiagramLine> {
    val edge = mutableListOf<Int>()
    val order = mutableListOf<Int>()
    val start = mutableListOf<DiagramCell>()
    val end = mutableListOf<DiagramCell>()
    for (e in diagram.edges.indices) {
        val source = grid.nodes.getValue(diagram.edges[e].from)
        val target = grid.nodes.getValue(diagram.edges[e].to)
        val label = grid.labels[e]
        edge += e
        order += 0
        start += source
        end += label ?: target
        if (label != null) {
            edge += e
            order += 1
            start += label
            end += target
        }
    }
    val lines = mutableListOf<DiagramLine>()
    for (i in edge.indices) {
        val gutter = diagramGutter(start[i], end[i])
        var exitSlot = 0
        var exits = 0
        var entrySlot = 0
        var entries = 0
        // A line is compared with itself too: it is never before itself, and it counts as one of the lines on its side.
        for (j in edge.indices) {
            val other = diagramGutter(start[j], end[j])
            if (start[j] == start[i]) {
                exits++
                if (diagramPortBefore(other, end[j].col, edge[j], gutter, end[i].col, edge[i])) exitSlot++
            }
            if (end[j] == end[i]) {
                entries++
                if (diagramPortBefore(other, start[j].col, edge[j], gutter, start[i].col, edge[i])) entrySlot++
            }
        }
        lines += DiagramLine(edge[i], order[i], start[i], end[i], gutter, DiagramPort(exitSlot, exits), DiagramPort(entrySlot, entries))
    }
    return lines
}

private fun diagramGutter(start: DiagramCell, end: DiagramCell): Boolean = end.row != start.row + 1

/** Whether line a takes a port left of line b on the same side of an item; the column is that of the line's other end. */
private fun diagramPortBefore(aGutter: Boolean, aCol: Int, aEdge: Int, bGutter: Boolean, bCol: Int, bEdge: Int): Boolean {
    if (aGutter != bGutter) return bGutter
    if (aCol < bCol) return true
    if (aCol > bCol) return false
    return aEdge < bEdge
}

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

internal data class DiagramGroupBox(val id: String, val box: IntRect)

/**
 * What the grid draws and hit-tests, in grid pixels: the box of every node, of every edge label (by edge index) and of every
 * group, and each edge as its lines. A labeled edge has two lines: source to label cell, label cell to target.
 */
internal data class DiagramScene(
    val width: Int,
    val height: Int,
    val nodes: List<IntRect>,
    val labels: Map<Int, IntRect>,
    val groups: List<DiagramGroupBox>,
    val routes: List<List<List<Offset>>>,
)

/**
 * Version 1 keeps the drawing it had before version 2: every level centred on the widest one, 24dp between nodes and 48dp
 * between levels, lines from the middle of a node, and one right gutter for edges that skip a level. [unit] is pixels per dp.
 */
internal fun diagramSceneV1(diagram: ChatDiagram, sizes: List<IntSize>, unit: Float): DiagramScene {
    val gap = (24f * unit).roundToInt()
    val levelGap = (48f * unit).roundToInt()
    val rows = diagram.levels.map { level -> level.map { id -> diagram.nodes.indexOfFirst { it.id == id } } }
    val widths = rows.map { row -> row.sumOf { sizes[it].width } + gap * (row.size - 1) }
    val heights = rows.map { row -> row.maxOf { sizes[it].height } }
    val width = widths.max()
    val positions = MutableList(sizes.size) { IntOffset.Zero }
    var y = 0
    rows.forEachIndexed { level, row ->
        var x = (width - widths[level]) / 2
        for (index in row) {
            positions[index] = IntOffset(x, y)
            x += sizes[index].width + gap
        }
        y += heights[level] + levelGap
    }
    val geometry = DiagramGeometry(positions, sizes, width)
    val hasLongEdges = diagram.edges.any { edge ->
        diagram.levels.indexOfFirst { edge.to in it } > diagram.levels.indexOfFirst { edge.from in it } + 1
    }
    return DiagramScene(
        width + if (hasLongEdges) levelGap else 0, y - levelGap,
        positions.mapIndexed { index, position -> IntRect(position, sizes[index]) }, emptyMap(), emptyList(),
        diagram.edges.map { listOf(diagramEdgeRoute(diagram, it, geometry, 24f * unit)) },
    )
}

private class DiagramItem(val row: Int, val col: Int, val size: IntSize, val centre: Boolean) {
    var box = IntRect.Zero

    /** The x of a port: the lines on a node edge are spread evenly, so no two end on one point; a label cell uses its middle. */
    fun at(port: DiagramPort): Float = if (centre) box.left + box.width / 2f else box.left + box.width * (port.slot + 1f) / (port.of + 1f)
}

private class DiagramSegment(val line: DiagramLine, val start: DiagramItem, val end: DiagramItem) {
    var exitY = 0f
    var entryY = 0f
}

/**
 * The version 2 drawing (spec "Drawing"), from the measured sizes of the native texts. Every line leaves the bottom of its start
 * and enters the top of its end, so the flow reads top to bottom, also for a returning edge.
 * - Columns are as wide as their widest cell and 24dp apart; a lane is at least as wide as its group label
 *   ([groupLabelWidths]). Rows are 48dp apart, or 72dp when the drawing has groups: the lower part of the gap holds their names.
 * - A line to the next row turns once inside the gap. Any other line (a skipped row, a return) goes right to its own gutter
 *   lane at `content right + 12 + 8k`, then up or down to the gap above its end. The ports come from [diagramLines].
 * - The horizontal pieces of one gap share its band, evenly spaced in edge order.
 * - Room is reserved above row 0 for a returning line or a group name, and below the last row for a line that leaves it.
 */
internal fun diagramSceneV2(
    diagram: ChatDiagram, grid: DiagramLogicalLayout, nodeSizes: List<IntSize>, labelSizes: Map<Int, IntSize>,
    groupLabelWidths: Map<String, Int>, unit: Float,
): DiagramScene {
    fun px(dp: Int) = (dp * unit).roundToInt()
    val grouped = grid.groups.isNotEmpty()
    val pad = if (grouped) px(8) else 0
    val gap = px(if (grouped) 72 else 48)
    val columnGap = px(24)
    val strip = px(32)
    val nodeItems = diagram.nodes.mapIndexed { index, node ->
        val cell = grid.nodes.getValue(node.id)
        DiagramItem(cell.row, cell.col, nodeSizes[index], false)
    }
    val labelItems = grid.labels.mapValues { (edge, cell) -> DiagramItem(cell.row, cell.col, labelSizes.getValue(edge), true) }
    val items = nodeItems + labelItems.values
    val colWidth = IntArray(grid.columns)
    val rowHeight = IntArray(grid.rows)
    for (item in items) {
        colWidth[item.col] = maxOf(colWidth[item.col], item.size.width)
        rowHeight[item.row] = maxOf(rowHeight[item.row], item.size.height)
    }
    for ((id, range) in grid.groups) {
        val span = range.colEnd - range.colStart + 1
        val have = (range.colStart..range.colEnd).sumOf { colWidth[it] } + columnGap * (span - 1)
        val missing = (groupLabelWidths[id] ?: 0) - have
        if (missing > 0) for (k in 0 until span) colWidth[range.colStart + k] += missing / span + if (k < missing % span) 1 else 0
    }
    val colX = IntArray(grid.columns)
    colX[0] = pad
    for (col in 1 until grid.columns) colX[col] = colX[col - 1] + colWidth[col - 1] + columnGap
    val contentRight = colX[grid.columns - 1] + colWidth[grid.columns - 1] + pad

    val itemAt = items.associateBy { DiagramCell(it.row, it.col) }
    val segments = diagramLines(diagram, grid).map { DiagramSegment(it, itemAt.getValue(it.start), itemAt.getValue(it.end)) }
    val gutters = segments.filter { it.line.gutter }
    val lastRow = grid.rows - 1
    val top = when {
        gutters.any { it.end.row == 0 } -> gap
        grid.groups.values.any { it.rowStart == 0 } -> strip
        else -> 0
    }
    val bottom = when {
        gutters.any { it.start.row == lastRow } -> gap
        grid.groups.values.any { it.rowEnd == lastRow } -> pad
        else -> 0
    }
    val rowY = IntArray(grid.rows)
    rowY[0] = top
    for (row in 1 until grid.rows) rowY[row] = rowY[row - 1] + rowHeight[row - 1] + gap
    for (item in items) {
        val left = colX[item.col] + (colWidth[item.col] - item.size.width) / 2
        item.box = IntRect(IntOffset(left, rowY[item.row]), item.size)
    }

    val bandTop = (if (grouped) 8 else 12) * unit
    val bandBottom = (if (grouped) 32 else 36) * unit
    // Gap g lies under row g; -1 is the reserved room above row 0. Every line leaves through one gap, a gutter line also enters through one.
    val pieces = HashMap<Int, MutableList<Pair<DiagramSegment, Boolean>>>()
    for (segment in segments) {
        pieces.getOrPut(segment.start.row) { mutableListOf() }.add(segment to true)
        if (segment.line.gutter) pieces.getOrPut(segment.end.row - 1) { mutableListOf() }.add(segment to false)
    }
    for ((row, list) in pieces) {
        val base = if (row < 0) rowY[0] - gap else rowY[row] + rowHeight[row]
        list.sortWith(compareBy<Pair<DiagramSegment, Boolean>>({ it.first.line.edge }, { it.first.line.order }, { if (it.second) 0 else 1 }))
        list.forEachIndexed { k, (segment, leaves) ->
            val y = base + bandTop + (bandBottom - bandTop) * (k + 1f) / (list.size + 1f)
            if (leaves) segment.exitY = y else segment.entryY = y
        }
    }

    val routes = diagram.edges.indices.map { index ->
        segments.filter { it.line.edge == index }.map { segment ->
            val exitX = segment.start.at(segment.line.exit)
            val entryX = segment.end.at(segment.line.entry)
            val start = Offset(exitX, segment.start.box.bottom.toFloat())
            val end = Offset(entryX, segment.end.box.top.toFloat())
            if (!segment.line.gutter) listOf(start, Offset(exitX, segment.exitY), Offset(entryX, segment.exitY), end)
            else {
                val lane = contentRight + (12 + 8 * gutters.indexOf(segment)) * unit
                listOf(
                    start, Offset(exitX, segment.exitY), Offset(lane, segment.exitY),
                    Offset(lane, segment.entryY), Offset(entryX, segment.entryY), end,
                )
            }
        }
    }
    val groups = diagram.groups.mapNotNull { group ->
        val range = grid.groups[group.id] ?: return@mapNotNull null
        DiagramGroupBox(
            group.id,
            IntRect(
                colX[range.colStart] - pad, rowY[range.rowStart] - strip,
                colX[range.colEnd] + colWidth[range.colEnd] + pad, rowY[range.rowEnd] + rowHeight[range.rowEnd] + pad,
            ),
        )
    }
    val gutterWidth = if (gutters.isEmpty()) 0 else px(12) + px(8) * (gutters.size - 1) + px(12)
    return DiagramScene(
        contentRight + gutterWidth, rowY[lastRow] + rowHeight[lastRow] + bottom,
        nodeItems.map { it.box }, labelItems.mapValues { it.value.box }, groups, routes,
    )
}

private fun diagramDistance(point: Offset, a: Offset, b: Offset): Float {
    val line = b - a
    val lengthSquared = line.x * line.x + line.y * line.y
    val along = if (lengthSquared == 0f) 0f else (((point.x - a.x) * line.x + (point.y - a.y) * line.y) / lengthSquared).coerceIn(0f, 1f)
    return (point - (a + line * along)).getDistance()
}

/**
 * What a tap at [point] means: the node under it, else the edge whose label cell is under it, else the nearest edge line within
 * [reach] (the lower edge index on a tie), else nothing, which clears the selection.
 */
internal fun diagramHit(diagram: ChatDiagram, scene: DiagramScene, point: Offset, reach: Float): DiagramSelection? {
    fun IntRect.holds(at: Offset) = at.x >= left && at.x < right && at.y >= top && at.y < bottom
    scene.nodes.forEachIndexed { index, box -> if (box.holds(point)) return DiagramSelection.Node(diagram.nodes[index].id) }
    for ((edge, box) in scene.labels) if (box.holds(point)) return DiagramSelection.Edge(edge)
    var best: Int? = null
    var nearest = reach
    scene.routes.forEachIndexed { edge, lines ->
        for (line in lines) for ((a, b) in line.zipWithNext()) {
            val distance = diagramDistance(point, a, b)
            if (distance <= reach && (best == null || distance < nearest)) {
                best = edge
                nearest = distance
            }
        }
    }
    return best?.let { DiagramSelection.Edge(it) }
}
