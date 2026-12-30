package dev.zigmini.app.ui

import dev.zigmini.core.I18n
import dev.zigmini.core.UiLanguage
import dev.zigmini.core.strings.DiagramsStrings

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.focusable
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.MutableState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.PathEffect
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.key.Key
import androidx.compose.ui.input.key.KeyEvent
import androidx.compose.ui.input.key.KeyEventType
import androidx.compose.ui.input.key.key
import androidx.compose.ui.input.key.onKeyEvent
import androidx.compose.ui.input.key.type
import androidx.compose.ui.input.pointer.AwaitPointerEventScope
import androidx.compose.ui.input.pointer.changedToUpIgnoreConsumed
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.Layout
import androidx.compose.ui.layout.Measurable
import androidx.compose.ui.layout.MeasurePolicy
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.hideFromAccessibility
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.onClick
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Constraints
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.IntSize
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.launch
import kotlin.math.atan2
import kotlin.math.cos
import kotlin.math.roundToInt
import kotlin.math.sin

private val DIAGRAM_SHAPE = RoundedCornerShape(8.dp)
private val DIAGRAM_HANDLE = 24.dp
private val DIAGRAM_STRIP = 32.dp
private val DIAGRAM_INSET = 8.dp
private val DIAGRAM_CHIP = 4.dp
private const val DIAGRAM_DIMMED = 0.4f

/** How a node or an edge reads while something is selected: the pick itself, an item joined to it, or the rest. */
private enum class DiagramLook { Idle, Selected, Linked, Dimmed }

private fun diagramLabel(diagram: ChatDiagram, id: String): String = diagram.nodes.first { it.id == id }.label

private fun diagramEdgeMarks(diagram: ChatDiagram, index: Int, lang: UiLanguage): String {
    val edge = diagram.edges[index]
    return (if (edge.label == null) "" else " (${edge.label})") +
        (if (edge.bidirectional) " " + I18n.t(DiagramsStrings, "diagram.mark.both", lang) else "") +
        (if (index in diagram.back) " " + I18n.t(DiagramsStrings, "diagram.mark.back", lang) else "")
}

/** "From → To (label) (both ways) (goes back)": the name of an edge for a screen reader, with only the marks that apply. */
internal fun diagramEdgeName(diagram: ChatDiagram, index: Int, lang: UiLanguage): String {
    val edge = diagram.edges[index]
    return "${diagramLabel(diagram, edge.from)} → ${diagramLabel(diagram, edge.to)}${diagramEdgeMarks(diagram, index, lang)}"
}

/** "Label (changed), group Name": the name of a node for a screen reader. A plain node is only its label. */
internal fun diagramNodeName(diagram: ChatDiagram, node: DiagramNode, lang: UiLanguage): String {
    val group = diagram.groups.firstOrNull { it.id == node.group }
    return node.label +
        (if (node.changed) " " + I18n.t(DiagramsStrings, "diagram.mark.changed", lang) else "") +
        (if (group != null) ", " + I18n.t(DiagramsStrings, "diagram.mark.group", lang, "label" to group.label) else "")
}

/** The text alternative of the whole drawing: every edge, then the members of each group, then the changed nodes. */
internal fun diagramDescription(diagram: ChatDiagram, lang: UiLanguage): String {
    val items = diagram.edges.indices.map { diagramEdgeName(diagram, it, lang) }.toMutableList()
    for (group in diagram.groups) {
        val members = diagram.nodes.filter { it.group == group.id }.map { it.label }
        if (members.isNotEmpty()) {
            items += I18n.t(DiagramsStrings, "diagram.list.group", lang, "label" to group.label, "items" to members.joinToString(", "))
        }
    }
    val changed = diagram.nodes.filter { it.changed }.map { it.label }
    if (changed.isNotEmpty()) items += I18n.t(DiagramsStrings, "diagram.list.changed", lang, "items" to changed.joinToString(", "))
    return I18n.t(DiagramsStrings, "diagram.desc", lang, "edges" to items.joinToString("; "))
}

/**
 * What the live region says after a selection change, in the wording that the web uses too (spec "Decisions", Announcement):
 * the selected item, then for a node its outgoing and incoming edges in edge input order. Null means the selection was cleared.
 */
internal fun diagramAnnouncement(diagram: ChatDiagram, selection: DiagramSelection?, lang: UiLanguage): String = when (selection) {
    null -> I18n.t(DiagramsStrings, "diagram.cleared", lang)
    is DiagramSelection.Edge -> {
        val edge = diagram.edges[selection.index]
        I18n.t(DiagramsStrings, "diagram.selected", lang, "item" to diagramEdgeName(diagram, selection.index, lang)) + " " +
            I18n.t(DiagramsStrings, "diagram.ends", lang, "items" to "${diagramLabel(diagram, edge.from)}, ${diagramLabel(diagram, edge.to)}")
    }
    is DiagramSelection.Node -> {
        val node = diagram.nodes.first { it.id == selection.id }
        val parts = mutableListOf(I18n.t(DiagramsStrings, "diagram.selected", lang, "item" to diagramNodeName(diagram, node, lang)))
        val goes = diagram.edges.indices.filter { diagram.edges[it].from == node.id }
            .map { diagramLabel(diagram, diagram.edges[it].to) + diagramEdgeMarks(diagram, it, lang) }
        val comes = diagram.edges.indices.filter { diagram.edges[it].to == node.id }
            .map { diagramLabel(diagram, diagram.edges[it].from) + diagramEdgeMarks(diagram, it, lang) }
        if (goes.isNotEmpty()) parts += I18n.t(DiagramsStrings, "diagram.goesTo", lang, "items" to goes.joinToString(", "))
        if (comes.isNotEmpty()) parts += I18n.t(DiagramsStrings, "diagram.comesFrom", lang, "items" to comes.joinToString(", "))
        parts.joinToString(" ")
    }
}

/** The reason line of the notice: the text of the reason code with the path and the bounds filled in. */
internal fun diagramInvalidReason(reason: String, path: String, min: Int?, max: Int?, lang: UiLanguage): String =
    I18n.t(DiagramsStrings, "diagram.invalid.$reason", lang, "path" to path, "min" to min?.toString().orEmpty(), "max" to max?.toString().orEmpty())

/** Keep the existing image path outside diagram fences, including during streaming. */
@Composable
fun AnswerDiagramText(text: String, serverUrl: String, streaming: Boolean) {
    val parts = remember(text) { diagramMessageParts(text) }
    // The words of an answer in the chat: the strong ink on a 23sp line, as the mockup and the web page have them.
    val style = AnswerTextStyle(15.sp, 23.sp, color = Zig.strong)
    Column {
        for ((index, part) in parts.withIndex()) {
            val lastStreaming = streaming && index == parts.lastIndex
            if (part.diagramSource) AnswerMarkdown(part.text, lastStreaming, style = style, copyable = true)
            else AnswerText(part.text, serverUrl, lastStreaming) { body, active -> AnswerMarkdown(body, active, style = style, copyable = true) }
        }
    }
}

/**
 * A tap that a diagram or a [LinkedText] only watches: nothing is consumed, so the long press that starts a text selection, the scroll of the
 * viewport and the chat's own gestures work as before. A press that lasts past the long-press time, moves past the touch slop,
 * is joined by a second finger or is taken by another handler is not a tap.
 */
internal suspend fun AwaitPointerEventScope.awaitWatchedTap(requireUnconsumed: Boolean = false): Offset? {
    val down = awaitFirstDown(requireUnconsumed)
    while (true) {
        val event = awaitPointerEvent()
        val change = event.changes.firstOrNull { it.id == down.id }
        if (change == null || event.changes.size != 1) return null
        if (change.changedToUpIgnoreConsumed()) {
            val quick = change.uptimeMillis - down.uptimeMillis < viewConfiguration.longPressTimeoutMillis
            return if (quick && !change.isConsumed) change.position else null
        }
        if (change.isConsumed || (change.position - down.position).getDistance() > viewConfiguration.touchSlop) return null
    }
}

private fun diagramActivation(event: KeyEvent, toggle: () -> Unit): Boolean {
    if (event.key != Key.Enter && event.key != Key.NumPadEnter && event.key != Key.Spacebar && event.key != Key.DirectionCenter) return false
    if (event.type == KeyEventType.KeyUp) toggle()
    return true
}

/**
 * A drawn diagram. Version 1 keeps its drawing; version 2 adds groups, edge labels, changed nodes, both-ways and returning
 * edges. Both take a selection (improvement of work 893de5cc): a tap or Enter/Space on a node or an edge lights it and what it
 * joins and dims the rest; the same item again, empty space or Escape clears it. A selection only changes colours, opacity and
 * line width: no item is measured or placed again and both scroll positions stay. The state is keyed by the original fence, so
 * it survives text that streams in after the diagram.
 */
@Composable
fun MarkdownDiagram(block: MarkdownBlock.Diagram) = key(block.source) {
    val diagram = block.diagram
    val lang = LocalUiLanguage.current
    val horizontal = rememberScrollState()
    val vertical = rememberScrollState()
    val scope = rememberCoroutineScope()
    val scene = remember(diagram) { mutableStateOf<DiagramScene?>(null) }
    var selection by remember { mutableStateOf<DiagramSelection?>(null) }
    var announcement by remember { mutableStateOf("") }
    val description = remember(diagram, lang) { diagramDescription(diagram, lang) }
    val choose: (DiagramSelection?) -> Unit = { next ->
        val value = if (next == selection) null else next
        if (value != selection) {
            selection = value
            announcement = diagramAnnouncement(diagram, value, lang)
        }
    }
    val tap by rememberUpdatedState { point: Offset, reach: Float -> scene.value?.let { choose(diagramHit(diagram, it, point, reach)) } }
    // Keep the diagram and its controls outside the existing floating chat navigation.
    Column(Modifier.fillMaxWidth().padding(end = 48.dp).padding(vertical = 6.dp)) {
        diagram.title?.let { Text(it, color = Zig.text, fontSize = 15.sp, lineHeight = 22.sp, fontWeight = FontWeight.SemiBold) }
        BoxWithConstraints(Modifier.fillMaxWidth()) {
        val labelWidth = minOf(220.dp, maxWidth - 24.dp)
        Box(
            Modifier.testTag("md-diagram").fillMaxWidth().heightIn(max = 360.dp)
                .clip(DIAGRAM_SHAPE).background(Zig.deep).border(1.dp, Zig.neutral, DIAGRAM_SHAPE)
                .semantics {
                    contentDescription = description
                }
                .onKeyEvent { event ->
                    if (event.type != KeyEventType.KeyDown) false
                    else when (event.key) {
                        Key.Escape -> if (selection == null) false else { choose(null); true }
                        Key.DirectionLeft -> { scope.launch { horizontal.scrollTo((horizontal.value - 220).coerceAtLeast(0)) }; true }
                        Key.DirectionRight -> { scope.launch { horizontal.scrollTo(horizontal.value + 220) }; true }
                        Key.DirectionUp -> { scope.launch { vertical.scrollTo((vertical.value - 220).coerceAtLeast(0)) }; true }
                        Key.DirectionDown -> { scope.launch { vertical.scrollTo(vertical.value + 220) }; true }
                        else -> false
                    }
                }.focusable().verticalScroll(vertical).horizontalScroll(horizontal)
                .pointerInput(Unit) {
                    val inset = 12.dp.toPx()
                    val reach = 12.dp.toPx()
                    awaitEachGesture {
                        val point = awaitWatchedTap()
                        if (point != null) tap(point - Offset(inset, inset), reach)
                    }
                }
                .padding(12.dp),
        ) { DiagramGrid(diagram, labelWidth, selection, scene, lang, choose) }
        // The polite live region of the selection: one empty dp, so only a screen reader meets it.
        Box(
            Modifier.size(1.dp).testTag("md-diagram-status").semantics {
                liveRegion = LiveRegionMode.Polite
                contentDescription = announcement
            },
        )
        }
        if (horizontal.maxValue > 0) {
            Text(tr(DiagramsStrings, "diagram.scroll", "value" to horizontal.value.toString(), "max" to horizontal.maxValue.toString()), color = Zig.muted, fontSize = 12.sp)
            PillButton(tr(DiagramsStrings, "diagram.prev"), ButtonKind.Plain, enabled = horizontal.value > 0, modifier = Modifier.testTag("md-diagram-left")) {
                scope.launch { horizontal.scrollTo((horizontal.value - 220).coerceAtLeast(0)) }
            }
            PillButton(tr(DiagramsStrings, "diagram.next"), ButtonKind.Plain, enabled = horizontal.value < horizontal.maxValue, modifier = Modifier.testTag("md-diagram-right")) {
                scope.launch { horizontal.scrollTo(horizontal.value + 220) }
            }
        }
        DiagramSource(block.source)
    }
}

/**
 * A complete fence that the format refuses (bug 370 showed such a block as plain code, with no hint of the cause): the notice
 * names the first failing check and keeps the exact original fence behind the same source toggle as a drawn diagram.
 */
@Composable
fun MarkdownDiagramInvalid(block: MarkdownBlock.DiagramInvalid) = key(block.source) {
    val lang = LocalUiLanguage.current
    Column(Modifier.fillMaxWidth().padding(end = 48.dp).padding(vertical = 6.dp)) {
        Column(
            Modifier.testTag("md-diagram-invalid").fillMaxWidth().clip(DIAGRAM_SHAPE).background(Zig.deep)
                .border(1.dp, Zig.neutral, DIAGRAM_SHAPE).padding(12.dp),
        ) {
            Text(tr(DiagramsStrings, "diagram.invalid.title"), color = Zig.text, fontSize = 15.sp, lineHeight = 22.sp,
                fontWeight = FontWeight.SemiBold, modifier = Modifier.testTag("md-diagram-invalid-title"))
            Text(diagramInvalidReason(block.reason, block.path, block.min, block.max, lang), color = Zig.dangerInk, fontSize = 13.sp,
                lineHeight = 19.sp, modifier = Modifier.testTag("md-diagram-invalid-reason"))
        }
        DiagramSource(block.source)
    }
}

/** The fold-out with the exact original fence. Its open state lives under the caller's key. */
@Composable
private fun DiagramSource(source: String) {
    var open by remember { mutableStateOf(false) }
    PillButton(tr(DiagramsStrings, if (open) "diagram.source.hide" else "diagram.source.show"), ButtonKind.Plain, modifier = Modifier.testTag("md-diagram-source-toggle")) { open = !open }
    Unfolding(open) {
        Box(Modifier.fillMaxWidth().heightIn(max = 240.dp).verticalScroll(rememberScrollState())) {
            Text(source, color = Zig.text, fontSize = 13.sp, lineHeight = 19.sp,
                fontFamily = FontFamily.Monospace, modifier = Modifier.testTag("md-diagram-source"))
        }
    }
}

/**
 * Measure native texts first, then draw groups and edges from the same geometry. No text is painted into graphics.
 * The children are, in order: the nodes, the label cells of the labeled edges, the names of the drawn groups, and one focus
 * handle per edge at its arrowhead.
 */
@Composable
private fun DiagramGrid(
    diagram: ChatDiagram, labelWidth: Dp, selection: DiagramSelection?, scene: MutableState<DiagramScene?>,
    lang: UiLanguage, choose: (DiagramSelection?) -> Unit,
) {
    val grid = remember(diagram) { diagramLogicalLayout(diagram) }
    val labeled = remember(diagram) { diagram.edges.indices.filter { diagram.edges[it].label != null } }
    val boxes = remember(diagram, grid) { diagram.groups.filter { it.id in grid.groups } }
    val highlight = remember(diagram, selection) { selection?.let { diagramSelection(diagram, it) } }
    // A selection recomposes the items below but keeps this policy, so nothing is measured or placed again.
    val policy = remember(diagram, grid, labelWidth) { diagramMeasurePolicy(diagram, grid, labeled, boxes, labelWidth, scene) }
    val linked = tr(DiagramsStrings, "diagram.state.linked")
    val unlinked = tr(DiagramsStrings, "diagram.state.unlinked")
    fun stateOf(look: DiagramLook): String? = when (look) {
        DiagramLook.Linked -> linked
        DiagramLook.Dimmed -> unlinked
        else -> null
    }
    fun edgeLook(index: Int): DiagramLook = when {
        highlight == null -> DiagramLook.Idle
        selection == DiagramSelection.Edge(index) -> DiagramLook.Selected
        index in highlight.edges -> DiagramLook.Linked
        else -> DiagramLook.Dimmed
    }
    // The group boxes and the lines are drawn outside the composition, which cannot read the theme: they take their colours as values.
    val page = Zig.bg
    val boxLine = Zig.neutral
    val activeLine = Zig.accentInk
    val quietLine = Zig.muted
    Layout(
        content = {
            for (node in diagram.nodes) {
                val look = when {
                    highlight == null -> DiagramLook.Idle
                    selection == DiagramSelection.Node(node.id) -> DiagramLook.Selected
                    node.id in highlight.related -> DiagramLook.Linked
                    else -> DiagramLook.Dimmed
                }
                DiagramNodeItem(node, diagramNodeName(diagram, node, lang), look, stateOf(look)) { choose(DiagramSelection.Node(node.id)) }
            }
            for (edge in labeled) DiagramEdgeLabel(diagram.edges[edge].label.orEmpty(), edgeLook(edge))
            for (group in boxes) DiagramGroupLabel(group.label)
            for (edge in diagram.edges.indices) {
                val look = edgeLook(edge)
                DiagramEdgeHandle(diagramEdgeName(diagram, edge, lang), look, stateOf(look)) { choose(DiagramSelection.Edge(edge)) }
            }
        },
        modifier = Modifier.testTag("md-diagram-grid").drawBehind {
            val drawn = scene.value ?: return@drawBehind
            // Group boxes lie behind edges and nodes and are never dimmed.
            for (group in drawn.groups) {
                val corner = Offset(group.box.left.toFloat(), group.box.top.toFloat())
                val extent = Size(group.box.width.toFloat(), group.box.height.toFloat())
                drawRoundRect(page, corner, extent, CornerRadius(6.dp.toPx()))
                drawRoundRect(boxLine, corner, extent, CornerRadius(6.dp.toPx()), style = Stroke(1.dp.toPx()))
            }
            // Active lines are drawn last, so a dimmed line never covers them.
            for (pass in listOf(false, true)) drawn.routes.forEachIndexed { index, lines ->
                val active = highlight != null && index in highlight.edges
                if (active != pass) return@forEachIndexed
                val color = if (active) activeLine else quietLine
                val alpha = if (highlight != null && !active) DIAGRAM_DIMMED else 1f
                val stroke = (if (active) 2.dp else 1.dp).toPx()
                val dash = if (index in diagram.back) PathEffect.dashPathEffect(floatArrayOf(6.dp.toPx(), 4.dp.toPx())) else null
                for (line in lines) for ((a, b) in line.zipWithNext()) drawLine(color, a, b, stroke, pathEffect = dash, alpha = alpha)
                val last = lines.last()
                diagramArrow(color, last.last(), last[last.lastIndex - 1], stroke, alpha)
                if (diagram.edges[index].bidirectional) diagramArrow(color, lines.first()[0], lines.first()[1], stroke, alpha)
            }
        },
        measurePolicy = policy,
    )
}

private fun DrawScope.diagramArrow(color: Color, tip: Offset, from: Offset, stroke: Float, alpha: Float) {
    val angle = atan2(tip.y - from.y, tip.x - from.x)
    for (delta in listOf(-0.5f, 0.5f)) {
        val wing = Offset(tip.x - cos(angle + delta) * 6.dp.toPx(), tip.y - sin(angle + delta) * 6.dp.toPx())
        drawLine(color, tip, wing, stroke, alpha = alpha)
    }
}

private fun diagramMeasurePolicy(
    diagram: ChatDiagram, grid: DiagramLogicalLayout, labeled: List<Int>, boxes: List<DiagramGroup>, labelWidth: Dp,
    scene: MutableState<DiagramScene?>,
) = MeasurePolicy { measurables, _ ->
    val cap = labelWidth.roundToPx()
    val chip = DIAGRAM_CHIP.roundToPx()
    fun text(measurable: Measurable) = measurable.measure(Constraints(maxWidth = minOf(measurable.maxIntrinsicWidth(Constraints.Infinity), cap)))
    val nodeCount = diagram.nodes.size
    val groupFirst = nodeCount + labeled.size
    val handleFirst = groupFirst + boxes.size
    val nodes = List(nodeCount) { text(measurables[it]) }
    val labels = List(labeled.size) { text(measurables[nodeCount + it]) }
    val nodeSizes = nodes.map { IntSize(it.width, it.height) }
    val measured = if (diagram.version == 1) diagramSceneV1(diagram, nodeSizes, density) else diagramSceneV2(
        diagram, grid, nodeSizes,
        labeled.indices.associate { labeled[it] to IntSize(labels[it].width, labels[it].height) },
        boxes.indices.associate {
            boxes[it].id to (minOf(measurables[groupFirst + it].maxIntrinsicWidth(Constraints.Infinity), cap) - 2 * chip).coerceAtLeast(0)
        },
        density,
    )
    if (scene.value != measured) scene.value = measured
    val inset = DIAGRAM_INSET.roundToPx()
    val strip = DIAGRAM_STRIP.roundToPx()
    val handle = DIAGRAM_HANDLE.roundToPx()
    val groupNames = List(boxes.size) {
        measurables[groupFirst + it].measure(Constraints(maxWidth = (measured.groups[it].box.width - 2 * (inset - chip)).coerceAtLeast(0)))
    }
    val handles = List(diagram.edges.size) { measurables[handleFirst + it].measure(Constraints.fixed(handle, handle)) }
    layout(measured.width, measured.height) {
        nodes.forEachIndexed { index, placeable -> placeable.place(measured.nodes[index].topLeft) }
        labels.forEachIndexed { index, placeable -> placeable.place(measured.labels.getValue(labeled[index]).topLeft) }
        groupNames.forEachIndexed { index, placeable ->
            val box = measured.groups[index].box
            placeable.place(box.left + inset - chip, box.top + ((strip - placeable.height) / 2).coerceAtLeast(0))
        }
        // The handle sits on the last piece of the line, right above the arrowhead, so it never covers the node.
        handles.forEachIndexed { index, placeable ->
            val tip = measured.routes[index].last().last()
            placeable.place((tip.x - handle / 2f).roundToInt(), (tip.y - handle).roundToInt())
        }
    }
}

@Composable
private fun DiagramNodeItem(node: DiagramNode, name: String, look: DiagramLook, state: String?, toggle: () -> Unit) {
    var focused by remember { mutableStateOf(false) }
    // The pick and what it joins have the accent ink, which reads on the drawing in both themes; the pick also has the wider line and the fill.
    val line = when {
        focused -> Zig.text
        look == DiagramLook.Selected || look == DiagramLook.Linked -> Zig.accentInk
        node.changed -> Zig.warn
        else -> Zig.neutral
    }
    val changedBar = Zig.warn
    Text(node.label, color = Zig.text, fontSize = 15.sp, lineHeight = 22.sp,
        modifier = Modifier.testTag("md-diagram-node")
            .graphicsLayer { alpha = if (look == DiagramLook.Dimmed) DIAGRAM_DIMMED else 1f }
            .onFocusChanged { focused = it.isFocused }
            .onKeyEvent { diagramActivation(it, toggle) }
            .focusable()
            .semantics {
                role = Role.Button
                selected = look == DiagramLook.Selected
                if (state != null) stateDescription = state
                if (name != node.label) contentDescription = name
                onClick { toggle(); true }
            }
            .border(if (focused || look == DiagramLook.Selected) 2.dp else 1.dp, line, DIAGRAM_SHAPE)
            .background(if (look == DiagramLook.Selected) Zig.hover else Zig.card)
            // A changed node also has a bar on its left, so the mark does not rest on colour alone.
            .drawBehind { if (node.changed) drawRect(changedBar, Offset(1.dp.toPx(), 1.dp.toPx()), Size(3.dp.toPx(), size.height - 2.dp.toPx())) }
            .padding(8.dp))
}

/** The label of an edge in its own grid cell between source and target. The edge's handle already names it for a screen reader. */
@Composable
private fun DiagramEdgeLabel(label: String, look: DiagramLook) {
    val active = look == DiagramLook.Selected || look == DiagramLook.Linked
    Text(label, color = if (active) Zig.text else Zig.muted, fontSize = 13.sp, lineHeight = 19.sp,
        modifier = Modifier.testTag("md-diagram-edge-label")
            .graphicsLayer { alpha = if (look == DiagramLook.Dimmed) DIAGRAM_DIMMED else 1f }
            .semantics { hideFromAccessibility() }
            .padding(horizontal = 6.dp, vertical = 2.dp))
}

/**
 * The name of a group in the strip above its first member row. It has the fill of the group box, so a line that enters the
 * first row passes behind the name instead of through its letters. Node names already say their group to a screen reader.
 */
@Composable
private fun DiagramGroupLabel(label: String) {
    Text(label, color = Zig.muted, fontSize = 12.sp, fontWeight = FontWeight.Bold, maxLines = 1, overflow = TextOverflow.Ellipsis,
        modifier = Modifier.testTag("md-diagram-group").semantics { hideFromAccessibility() }
            .background(Zig.bg).padding(horizontal = DIAGRAM_CHIP))
}

/** The keyboard and screen reader stop of an edge: an empty box over the arrowhead that shows a ring while it has focus. */
@Composable
private fun DiagramEdgeHandle(name: String, look: DiagramLook, state: String?, toggle: () -> Unit) {
    var focused by remember { mutableStateOf(false) }
    val ring = Zig.text
    Box(
        Modifier.testTag("md-diagram-edge").size(DIAGRAM_HANDLE)
            .onFocusChanged { focused = it.isFocused }
            .onKeyEvent { diagramActivation(it, toggle) }
            .focusable()
            .semantics {
                role = Role.Button
                contentDescription = name
                selected = look == DiagramLook.Selected
                if (state != null) stateDescription = state
                onClick { toggle(); true }
            }
            .drawBehind {
                if (focused) drawCircle(ring, 8.dp.toPx(), Offset(size.width / 2f, size.height - 8.dp.toPx()), style = Stroke(2.dp.toPx()))
            },
    )
}
