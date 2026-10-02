package dev.zigmini.app.ui

import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.animate
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.animation.core.withInfiniteAnimationFrameMillis
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.PathEffect
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.rotate
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.zigmini.core.WorkItemKind
import dev.zigmini.core.WorkItemState
import dev.zigmini.core.WorkStatus
import dev.zigmini.core.WorkStatusItem
import dev.zigmini.core.relativeTime
import kotlinx.coroutines.launch
import kotlin.math.atan2
import kotlin.math.ceil
import kotlin.math.cos
import kotlin.math.min
import kotlin.math.sin

internal val STATE_LABELS = mapOf(
    WorkItemState.Running to "진행 중",
    WorkItemState.WaitingInput to "입력 대기",
    WorkItemState.Waiting to "대기 중",
    WorkItemState.Unknown to "확인 중",
    WorkItemState.Idle to "쉬는 중",
    WorkItemState.Completed to "완료",
    WorkItemState.Failed to "실패",
    WorkItemState.Cancelled to "취소됨",
)

internal const val MAX_NODES = 9
private const val CLOCK_TICK_MS = 30_000L
private const val PACKET_MS = 900

// The drawing, in dp: a MAIN publisher on top, the Zig hub at the centre, chips alternating left/right in rows.
private const val PUB_W = 164f
private const val PUB_H = 52f
private const val TOP = 84f
private const val CHIP_W = 132f
private const val CHIP_H = 56f
private const val ROW_GAP = 64f
private const val GAP_X = 14f
private const val HUB_R = 30f
private const val MAX_DRAWING_W = 420f
private val MAX_ROWS = (MAX_NODES + 1) / 2
private val DRAWING_H = TOP + (MAX_ROWS - 1) * ROW_GAP + CHIP_H + 8f

/** Per-work identity hues from the existing tokens (DESIGN.md); state is always also written as text. */
private val HUES = listOf(Zig.botName, Zig.warn, Zig.ok, Zig.accent, Zig.text)

private fun hueOf(id: String): Color {
    var h = 0
    for (c in id) h = 31 * h + c.code
    return HUES[Math.floorMod(h, HUES.size)]
}

private fun stateColor(state: WorkItemState): Color = when (state) {
    WorkItemState.Running -> Zig.ok
    WorkItemState.WaitingInput -> Zig.warn
    WorkItemState.Waiting -> Zig.accent
    WorkItemState.Failed -> Zig.danger
    else -> Zig.neutral
}

private fun finished(state: WorkItemState) = state == WorkItemState.Completed || state == WorkItemState.Cancelled || state == WorkItemState.Idle

private fun keyOf(item: WorkStatusItem) = "${item.kind}:${item.id}"

private class NodeGeo(val item: WorkStatusItem, val x: Float, val y: Float, val sx: Float, val sy: Float, val ex: Float, val ey: Float, val hue: Color) {
    val key = keyOf(item)

    /** The point [t] of the way along this node's link (a cubic from the hub port to the chip's inner edge). */
    fun at(t: Float): Offset {
        val mx = (sx + ex) / 2
        val u = 1 - t
        val x = u * u * u * sx + 3 * u * u * t * mx + 3 * u * t * t * mx + t * t * t * ex
        val y = u * u * u * sy + 3 * u * u * t * sy + 3 * u * t * t * ey + t * t * t * ey
        return Offset(x, y)
    }
}

private class Geo(val width: Float, val chipW: Float, val cx: Float, val cy: Float, val nodes: List<NodeGeo>)

private fun geometry(width: Float, shown: List<WorkStatusItem>): Geo {
    val chipW = min(CHIP_W, (width - 2 * GAP_X - 2 * (HUB_R + 8)) / 2)
    val cx = width / 2
    val cy = TOP + (MAX_ROWS - 1) * ROW_GAP / 2 + CHIP_H / 2
    val rows = maxOf(1, ceil(shown.size / 2.0).toInt())
    val firstY = cy - CHIP_H / 2 - (rows - 1) * ROW_GAP / 2
    val nodes = shown.mapIndexed { i, item ->
        val left = i % 2 == 0
        val x = if (left) 0f else width - chipW
        val y = firstY + (i / 2) * ROW_GAP
        val ex = if (left) x + chipW else x
        val ey = y + CHIP_H / 2
        val angle = atan2(ey - cy, ex - cx)
        NodeGeo(item, x, y, cx + HUB_R * cos(angle), cy + HUB_R * sin(angle), ex, ey, hueOf(item.id))
    }
    return Geo(width, chipW, cx, cy, nodes)
}

/** Corner brackets, the reference's HUD frame, around this element. */
private fun DrawScope.brackets(color: Color, strokeDp: Float = 1.2f, armDp: Float = 6f) {
    val c = armDp.dp.toPx()
    val s = strokeDp.dp.toPx()
    val w = size.width
    val h = size.height
    for ((corner, dx, dy) in listOf(Triple(Offset(0f, 0f), 1f, 1f), Triple(Offset(w, 0f), -1f, 1f), Triple(Offset(0f, h), 1f, -1f), Triple(Offset(w, h), -1f, -1f))) {
        drawLine(color, corner, corner + Offset(dx * c, 0f), s)
        drawLine(color, corner, corner + Offset(0f, dy * c), s)
    }
}

/** Wall-clock time refreshed every [CLOCK_TICK_MS] so "3분 전" ages on screen; an infinite-animation frame loop never holds idleness. */
@Composable
private fun rememberNow(): Long {
    var now by remember { mutableLongStateOf(System.currentTimeMillis()) }
    LaunchedEffect(Unit) {
        while (true) {
            withInfiniteAnimationFrameMillis {
                val wall = System.currentTimeMillis()
                if (wall - now >= CLOCK_TICK_MS) now = wall
            }
        }
    }
    return now
}

/**
 * The gateway's sessions and works as the reference hub diagram, shown in place of the chat while the header's Zig is
 * toggled on: HUD counters, the MAIN publisher feeding the Zig hub, up to [MAX_NODES] bracket-framed work chips linked to
 * it, a caption of the latest change and "+N". A changed item sends a packet along its link; with animations off
 * (animator duration scale 0) the packet lands at once. [status] is null before this connection's snapshot or offline.
 */
@Composable
internal fun WorkStatusPanel(status: WorkStatus?, modifier: Modifier = Modifier) {
    val now = rememberNow()
    val items = status?.items.orEmpty()
    val publisher = items.firstOrNull { it.kind == WorkItemKind.Session && it.id == "main" } ?: items.firstOrNull { it.kind == WorkItemKind.Session }
    val nodes = items.filter { it !== publisher }
    val shown = nodes.take(MAX_NODES)
    val overflow = nodes.size - shown.size
    val running = items.count { it.state == WorkItemState.Running }
    val done = items.count { it.state == WorkItemState.Completed }
    val latest = (nodes.ifEmpty { items }).maxByOrNull { it.updatedAt }
    val caption = when {
        status == null -> "작업 상태를 확인하는 중입니다."
        latest == null || (shown.isEmpty() && running == 0) -> "지금 하고 있는 작업이 없습니다."
        else -> latest?.let { "${it.title} · ${STATE_LABELS.getValue(it.state)} · ${relativeTime(it.updatedAt, now)}" }.orEmpty()
    }

    val packets = remember { mutableStateMapOf<String, Float>() }
    val seen = remember { mutableMapOf<String, String>() }
    LaunchedEffect(status) {
        val current = items.associate { keyOf(it) to "${it.state}|${it.updatedAt}" }
        val changed = current.filter { (key, signature) -> seen[key]?.let { it != signature } == true }.keys
        seen.clear()
        seen.putAll(current)
        for (key in changed) {
            launch {
                try {
                    animate(0f, 1f, animationSpec = tween(PACKET_MS)) { value, _ -> packets[key] = value }
                } finally {
                    packets.remove(key)
                }
            }
        }
    }

    Column(
        modifier.fillMaxWidth().background(Zig.bg).verticalScroll(rememberScrollState()).padding(12.dp).testTag("work-status"),
        verticalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            Text("작업 상태", color = Zig.text, fontSize = 14.sp, fontWeight = FontWeight.SemiBold, modifier = Modifier.weight(1f).semantics { heading() })
            Hud(running, "진행 중", Zig.ok, "work-status-running")
            Hud(done, "완료", Zig.botName, "work-status-done")
        }
        BoxWithConstraints(Modifier.fillMaxWidth()) {
            val width = min(maxWidth.value, MAX_DRAWING_W)
            val geo = remember(width, shown) { geometry(width, shown) }
            Box(
                Modifier.align(Alignment.TopCenter).size(width.dp, DRAWING_H.dp).clip(RoundedCornerShape(8.dp)).background(Zig.deep)
                    .alpha(if (status == null) 0.45f else 1f).testTag("work-status-diagram"),
            ) {
                Diagram(geo, publisher, running > 0, packets)
                Publisher(publisher, Modifier.offset(((width - PUB_W) / 2).dp, 0.dp))
                Column(
                    Modifier.offset((geo.cx - HUB_R).dp, (geo.cy - 20).dp).size((2 * HUB_R).dp, 40.dp),
                    horizontalAlignment = Alignment.CenterHorizontally,
                ) {
                    Text("ZIG", color = Zig.text, fontSize = 13.sp, lineHeight = 18.sp, fontWeight = FontWeight.Bold, fontFamily = FontFamily.Monospace)
                    Text("gateway", color = Zig.muted, fontSize = 11.sp, lineHeight = 16.sp, fontFamily = FontFamily.Monospace)
                }
                for (node in geo.nodes) Chip(node, geo.chipW, packets[node.key])
            }
        }
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Text(
                caption,
                color = Zig.text,
                fontSize = 13.sp,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.weight(1f).clip(RoundedCornerShape(10.dp)).background(Zig.deep).border(1.dp, Zig.neutral, RoundedCornerShape(10.dp))
                    .padding(horizontal = 10.dp, vertical = 4.dp).semantics { liveRegion = LiveRegionMode.Polite }.testTag("work-status-caption"),
            )
            if (overflow > 0) {
                Text(
                    "+$overflow",
                    color = Zig.muted,
                    fontSize = 12.sp,
                    fontWeight = FontWeight.Bold,
                    fontFamily = FontFamily.Monospace,
                    modifier = Modifier.border(1.dp, Zig.neutral, RoundedCornerShape(4.dp)).padding(horizontal = 6.dp, vertical = 2.dp).testTag("work-status-more"),
                )
            }
        }
    }
}

@Composable
private fun Hud(value: Int, label: String, color: Color, tag: String) {
    Row(
        Modifier.semantics(mergeDescendants = true) {}.testTag(tag).background(Zig.deep).drawBehind { brackets(color.copy(alpha = 0.6f), armDp = 5f) }
            .padding(horizontal = 8.dp, vertical = 3.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(4.dp),
    ) {
        Text("$value", color = color, fontSize = 14.sp, fontWeight = FontWeight.Bold, fontFamily = FontFamily.Monospace)
        Text(label, color = Zig.muted, fontSize = 11.sp)
    }
}

@Composable
private fun Diagram(geo: Geo, publisher: WorkStatusItem?, live: Boolean, packets: Map<String, Float>) {
    val spin = if (live) {
        val turn by rememberInfiniteTransition().animateFloat(0f, 360f, infiniteRepeatable(tween(12_000, easing = LinearEasing)))
        turn
    } else {
        0f
    }
    Canvas(Modifier.size(geo.width.dp, DRAWING_H.dp)) {
        fun p(x: Float, y: Float) = Offset(x.dp.toPx(), y.dp.toPx())
        val line = 1.dp.toPx()
        drawLine(Zig.text.copy(alpha = 0.35f), p(geo.cx, PUB_H), p(geo.cx, geo.cy - HUB_R - 6), line)
        for (node in geo.nodes) {
            val path = Path().apply {
                val mx = (node.sx + node.ex) / 2
                val s = p(node.sx, node.sy)
                val c1 = p(mx, node.sy)
                val c2 = p(mx, node.ey)
                val e = p(node.ex, node.ey)
                moveTo(s.x, s.y)
                cubicTo(c1.x, c1.y, c2.x, c2.y, e.x, e.y)
            }
            val state = node.item.state
            val alpha = if (state == WorkItemState.Running) 0.9f else if (finished(state)) 0.25f else 0.45f
            val dash = if (state == WorkItemState.Running) PathEffect.dashPathEffect(floatArrayOf(3.dp.toPx(), 2.dp.toPx())) else null
            drawPath(path, node.hue.copy(alpha = alpha), style = Stroke(width = line, pathEffect = dash))
        }
        val hub = p(geo.cx, geo.cy)
        drawCircle(Zig.card, HUB_R.dp.toPx(), hub)
        drawCircle(Zig.neutral, HUB_R.dp.toPx(), hub, style = Stroke(line))
        rotate(spin, pivot = hub) {
            drawCircle(
                if (live) Zig.botName else Zig.neutral,
                (HUB_R + 6).dp.toPx(),
                hub,
                style = Stroke(line, pathEffect = PathEffect.dashPathEffect(floatArrayOf(2.dp.toPx(), 4.dp.toPx()))),
            )
        }
        for (node in geo.nodes) drawCircle(node.hue, 3.dp.toPx(), p(node.sx, node.sy))
        for ((key, t) in packets) {
            val node = geo.nodes.firstOrNull { it.key == key }
            val point = when {
                node != null -> node.at(t).let { p(it.x, it.y) }
                publisher != null && key == keyOf(publisher) -> p(geo.cx, PUB_H + t * (geo.cy - HUB_R - 6 - PUB_H))
                else -> continue
            }
            val hue = node?.hue ?: Zig.text
            drawRoundRect(hue, point - Offset(4.dp.toPx(), 3.dp.toPx()), Size(8.dp.toPx(), 6.dp.toPx()), CornerRadius(1.5.dp.toPx()))
        }
    }
}

@Composable
private fun Publisher(item: WorkStatusItem?, modifier: Modifier) {
    val state = item?.state ?: WorkItemState.Unknown
    Row(
        modifier.size(PUB_W.dp, PUB_H.dp).clip(RoundedCornerShape(6.dp)).background(Zig.card).border(1.dp, Zig.neutral, RoundedCornerShape(6.dp))
            .padding(horizontal = 12.dp).semantics(mergeDescendants = true) {}.testTag("work-status-publisher"),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        Box(
            Modifier.size(18.dp).drawBehind {
                for (i in 0 until 9) {
                    val on = i % 4 == 0
                    drawCircle(if (on) Zig.warn else Zig.neutral, 1.6.dp.toPx(), Offset((3 + (i % 3) * 6).dp.toPx(), (3 + (i / 3) * 6).dp.toPx()))
                }
            },
        )
        Column {
            Text("MAIN", color = Zig.warn, fontSize = 12.sp, fontWeight = FontWeight.Bold, fontFamily = FontFamily.Monospace)
            Text(STATE_LABELS.getValue(state), color = if (state == WorkItemState.Running) Zig.ok else Zig.muted, fontSize = 11.sp)
        }
    }
}

@Composable
private fun Chip(node: NodeGeo, chipW: Float, packet: Float?) {
    val state = node.item.state
    val pulse = packet?.let { 1f - it } ?: 0f
    val frame = node.hue.copy(alpha = if (finished(state)) 0.45f else 1f)
    Box(
        Modifier.offset(node.x.dp, node.y.dp).size(chipW.dp, CHIP_H.dp).clip(RoundedCornerShape(4.dp)).background(Zig.card)
            .drawBehind { brackets(frame, strokeDp = 1.2f + 1.5f * pulse) }.padding(horizontal = 8.dp, vertical = 6.dp).testTag("work-status-item"),
    ) {
        Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(5.dp)) {
                Box(Modifier.size(6.dp).clip(CircleShape).background(if (finished(state) || state == WorkItemState.Unknown) Zig.neutral else stateColor(state)))
                Text(
                    node.item.title,
                    color = if (finished(state)) Zig.muted else Zig.text,
                    fontSize = 13.sp,
                    lineHeight = 20.sp,
                    fontWeight = FontWeight.SemiBold,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
            }
            Text(
                STATE_LABELS.getValue(state),
                color = if (state == WorkItemState.Running || state == WorkItemState.WaitingInput || state == WorkItemState.Failed) stateColor(state) else Zig.muted,
                fontSize = 11.sp,
                lineHeight = 16.sp,
                fontWeight = FontWeight.SemiBold,
                fontFamily = FontFamily.Monospace,
                textAlign = TextAlign.Start,
                modifier = Modifier.testTag("work-status-chip"),
            )
        }
    }
}
