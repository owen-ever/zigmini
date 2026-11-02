package dev.zigmini.app.ui

import dev.zigmini.core.strings.DiagramsStrings

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.focusable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.input.key.Key
import androidx.compose.ui.input.key.KeyEventType
import androidx.compose.ui.input.key.key
import androidx.compose.ui.input.key.onKeyEvent
import androidx.compose.ui.input.key.type
import androidx.compose.ui.layout.Layout
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.Constraints
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.IntSize
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.launch
import kotlin.math.atan2
import kotlin.math.cos
import kotlin.math.sin

/** Keep the existing image path outside diagram fences, including during streaming. */
@Composable
fun AnswerDiagramText(text: String, serverUrl: String, streaming: Boolean) {
    val parts = remember(text) { diagramMessageParts(text) }
    Column {
        for ((index, part) in parts.withIndex()) {
            val lastStreaming = streaming && index == parts.lastIndex
            if (part.diagramSource) AnswerMarkdown(part.text, lastStreaming)
            else AnswerText(part.text, serverUrl, lastStreaming) { body, active -> AnswerMarkdown(body, active) }
        }
    }
}

@Composable
fun MarkdownDiagram(block: MarkdownBlock.Diagram) = key(block.source) {
    val diagram = block.diagram
    val horizontal = rememberScrollState()
    val vertical = rememberScrollState()
    val scope = rememberCoroutineScope()
    var sourceOpen by remember { mutableStateOf(false) }
    val shape = RoundedCornerShape(4.dp)
    val description = tr(DiagramsStrings, "diagram.desc", "edges" to diagram.edges.joinToString("; ") { edge ->
        "${diagram.nodes.first { it.id == edge.from }.label} → ${diagram.nodes.first { it.id == edge.to }.label}"
    })
    // Keep the diagram and its controls outside the existing floating chat navigation.
    Column(Modifier.fillMaxWidth().padding(end = 48.dp).padding(vertical = 6.dp)) {
        diagram.title?.let { Text(it, color = Zig.text, fontSize = 15.sp, lineHeight = 22.sp, fontWeight = FontWeight.SemiBold) }
        BoxWithConstraints(Modifier.fillMaxWidth()) {
        val labelWidth = minOf(220.dp, maxWidth - 24.dp)
        Box(
            Modifier.testTag("md-diagram").fillMaxWidth().heightIn(max = 360.dp)
                .clip(shape).background(Zig.deep).border(1.dp, Zig.neutral, shape)
                .semantics {
                    contentDescription = description
                }
                .onKeyEvent { event ->
                    if (event.type != KeyEventType.KeyDown) false
                    else when (event.key) {
                        Key.DirectionLeft -> { scope.launch { horizontal.scrollTo((horizontal.value - 220).coerceAtLeast(0)) }; true }
                        Key.DirectionRight -> { scope.launch { horizontal.scrollTo(horizontal.value + 220) }; true }
                        Key.DirectionUp -> { scope.launch { vertical.scrollTo((vertical.value - 220).coerceAtLeast(0)) }; true }
                        Key.DirectionDown -> { scope.launch { vertical.scrollTo(vertical.value + 220) }; true }
                        else -> false
                    }
                }.focusable().verticalScroll(vertical).horizontalScroll(horizontal).padding(12.dp),
        ) { DiagramGrid(diagram, labelWidth) }
        }
        if (horizontal.maxValue > 0) {
            Text(tr(DiagramsStrings, "diagram.scroll", "value" to horizontal.value.toString(), "max" to horizontal.maxValue.toString()), color = Zig.muted, fontSize = 12.sp)
            PillButton(tr(DiagramsStrings, "diagram.prev"), Zig.input, enabled = horizontal.value > 0, modifier = Modifier.testTag("md-diagram-left")) {
                scope.launch { horizontal.scrollTo((horizontal.value - 220).coerceAtLeast(0)) }
            }
            PillButton(tr(DiagramsStrings, "diagram.next"), Zig.input, enabled = horizontal.value < horizontal.maxValue, modifier = Modifier.testTag("md-diagram-right")) {
                scope.launch { horizontal.scrollTo(horizontal.value + 220) }
            }
        }
        PillButton(tr(DiagramsStrings, if (sourceOpen) "diagram.source.hide" else "diagram.source.show"), Zig.input, modifier = Modifier.testTag("md-diagram-source-toggle")) { sourceOpen = !sourceOpen }
        if (sourceOpen) {
            Box(Modifier.fillMaxWidth().heightIn(max = 240.dp).verticalScroll(rememberScrollState())) {
                Text(block.source, color = Zig.text, fontSize = 13.sp, lineHeight = 19.sp,
                    fontFamily = FontFamily.Monospace, modifier = Modifier.testTag("md-diagram-source"))
            }
        }
    }
}

/** Measure native labels first, then draw edges from the same geometry. No text is painted into graphics. */
@Composable
private fun DiagramGrid(diagram: ChatDiagram, labelWidth: Dp) {
    var geometry by remember(diagram) { mutableStateOf<DiagramGeometry?>(null) }
    Layout(
        content = {
            for (node in diagram.nodes) Text(node.label, color = Zig.text, fontSize = 15.sp, lineHeight = 22.sp,
                modifier = Modifier.testTag("md-diagram-node").border(1.dp, Zig.neutral, RoundedCornerShape(4.dp))
                    .background(Zig.card).padding(8.dp))
        },
        modifier = Modifier.testTag("md-diagram-grid").drawBehind {
            val g = geometry ?: return@drawBehind
            for (edge in diagram.edges) {
                val route = diagramEdgeRoute(diagram, edge, g, 24.dp.toPx())
                for ((a, b) in route.zipWithNext()) drawLine(Zig.muted, a, b, 1.dp.toPx())
                val end = route.last()
                val before = route[route.lastIndex - 1]
                val angle = atan2(end.y - before.y, end.x - before.x)
                for (delta in listOf(-0.5f, 0.5f)) {
                    val tip = Offset(end.x - cos(angle + delta) * 6.dp.toPx(), end.y - sin(angle + delta) * 6.dp.toPx())
                    drawLine(Zig.muted, end, tip, 1.dp.toPx())
                }
            }
        },
    ) { measurables, _ ->
        val gap = 24.dp.roundToPx()
        val levelGap = 48.dp.roundToPx()
        val labels = measurables.map { m ->
            m.measure(Constraints(maxWidth = minOf(m.maxIntrinsicWidth(Constraints.Infinity), labelWidth.roundToPx())))
        }
        val rows = diagram.levels.map { level -> level.map { id -> diagram.nodes.indexOfFirst { it.id == id } } }
        val widths = rows.map { row -> row.sumOf { labels[it].width } + gap * (row.size - 1) }
        val heights = rows.map { row -> row.maxOf { labels[it].height } }
        val width = widths.max()
        val positions = MutableList(labels.size) { IntOffset.Zero }
        var y = 0
        rows.forEachIndexed { level, row ->
            var x = (width - widths[level]) / 2
            for (index in row) {
                positions[index] = IntOffset(x, y)
                x += labels[index].width + gap
            }
            y += heights[level] + levelGap
        }
        val measured = DiagramGeometry(positions, labels.map { IntSize(it.width, it.height) }, width)
        if (geometry != measured) geometry = measured
        val hasLongEdges = diagram.edges.any { edge ->
            diagram.levels.indexOfFirst { edge.to in it } > diagram.levels.indexOfFirst { edge.from in it } + 1
        }
        layout(width + if (hasLongEdges) levelGap else 0, y - levelGap) {
            labels.forEachIndexed { index, label -> label.place(positions[index]) }
        }
    }
}
