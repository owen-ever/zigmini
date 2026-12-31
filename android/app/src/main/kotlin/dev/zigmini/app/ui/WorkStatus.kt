package dev.zigmini.app.ui

import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.animate
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.animation.core.withInfiniteAnimationFrameNanos
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.clickable
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.selection.DisableSelection
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.LocalTextStyle
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshotFlow
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.MotionDurationScale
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
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.boundsInWindow
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.rememberTextMeasurer
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Constraints
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.TextUnit
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.em
import androidx.compose.ui.unit.sp
import dev.zigmini.core.WorkItemKind
import dev.zigmini.core.HeavyBasis
import dev.zigmini.core.HeavyCapacity
import dev.zigmini.core.HeavyEstimate
import dev.zigmini.core.HeavyUse
import dev.zigmini.core.HeavyWorkStatus
import dev.zigmini.core.WorkItemState
import dev.zigmini.core.WorkModel
import dev.zigmini.core.WorkStatus
import dev.zigmini.core.WorkStatusItem
import dev.zigmini.core.WORK_SLOTS
import dev.zigmini.core.relativeTime
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import dev.zigmini.core.I18n
import dev.zigmini.core.UiLanguage
import dev.zigmini.core.defaultUserName
import dev.zigmini.core.strings.WorkDetailStrings
import dev.zigmini.core.strings.WorkStatusUiStrings
import kotlin.math.abs
import kotlin.math.atan2
import kotlin.math.cos
import kotlin.math.max
import kotlin.math.min
import kotlin.math.sin


internal const val MAX_NODES = WORK_SLOTS
private const val CLOCK_TICK_MS = 30_000L
private const val PACKET_MS = 900
private val USER_HUE = Color(0xFFE3E8FF)

// The drawing, in dp: the user on top, the main-session Zig hub at the centre, fixed slots left/right in rows.
private const val PUB_W = 164f
private const val PUB_H = 52f
private const val TOP = 84f
// 116dp cards leave the links about 19dp of open run past the inner orbit ring on a 390dp phone (132dp left about 4dp).
private const val CHIP_W = 116f
/** The height of a card at the normal size of the letters; [geometry] makes it higher for bigger ones. */
internal const val CHIP_H = 122f
private const val ROW_ROOM = 16f

/** How often a second the figures move, and how long their clock sleeps between two pictures while they only breathe and blink. */
private const val FIGURE_RATE = 30
private const val QUIET_MS = 80L

/** The place of the mini in a card and where its figure stands in it, in dp; [MINI_UNIT] is one BI unit. */
private const val MINI_W = 42f
private const val MINI_H = 56f
private const val MINI_X = 17f
private const val MINI_Y = 34f
private const val MINI_UNIT = 17f
/** The links of the outer rows leave the ring at most this steep: above, clear of the head of a Zig that calls, below, clear of the bolt that lies beside one without a connection. */
internal const val PORT_ABOVE = 0.7f
internal const val PORT_BELOW = 0.36f
private const val GAP_X = 14f

/** The state word is 11sp, or as small as its longest word needs: ten letters of the monospace font, each 0.67 of its size with the room between them. */
private const val STATE_SP = 11f
private const val STATE_WORD_EM = 6.7f
/** What the time keeps of its line beside a long heavy-slot tag, in sp: "3 min…". */
private const val TIME_SP = 30f

/** The run a link keeps between the ring around Zig and a card on a phone of 390dp or more, and how much of its width a card gives for it. */
private const val LINK_RUN = 16f
private const val CHIP_GIVE = 8f
internal const val HUB_R = 30f
private const val MAX_DRAWING_W = 420f

/** The dark ground reaches this far past the drawing. Its cards stand on the drawing's edges, and on a light page they looked cut off there. */
private const val GROUND_INSET = 8f

/** The page beside the panel. With the ground's inset it leaves the drawing 352dp on a phone of 390dp: room for 112dp cards and the links' run. */
private const val PANEL_SIDE = 11f
private val MAX_ROWS = (MAX_NODES + 1) / 2

/**
 * The drawing keeps the dark look it was approved with, also on a light page (DESIGN.md): [WorkStatusPanel] hands these
 * colours to all of it as `Zig`, and what is drawn outside the composition reads them here.
 */
private val STATUS = ZigColors.Status

/** The colour of each slot, from the brand (BI); the mini, the frame and the link of a card share it. The state is always also written as text. */
internal val SLOT_HUES = listOf(Color(0xFF4FD18B), Color(0xFF4FB8FF), Color(0xFFFF93B5), Color(0xFF7FE0D8), Color(0xFFFF8A7A), Color(0xFFE0B8FF))

/** The dot of a card by its state. The legend of the work page and the detail of a work take it from here, so they never show another colour than the card. */
internal fun stateColor(state: WorkItemState): Color = when (state) {
    WorkItemState.Running -> STATUS.ok
    WorkItemState.WaitingInput, WorkItemState.Unresponsive -> STATUS.warn
    WorkItemState.Waiting -> STATUS.accent
    WorkItemState.Failed, WorkItemState.Broken -> STATUS.danger
    else -> STATUS.neutral
}

/**
 * Only completed and cancelled cards fade and can be cleared. A broken card stays (bug 597): the gateway asks the operator through its
 * inbox card. A failed card stays too (bug 624), so a failure stays in view until main cancels the work or sends it a new instruction.
 */
private fun clearable(state: WorkItemState) = state == WorkItemState.Completed || state == WorkItemState.Cancelled

internal fun stateLabel(item: WorkStatusItem, lang: UiLanguage): String = I18n.t(
    WorkStatusUiStrings,
    when {
        item.state == WorkItemState.Waiting && item.waitingFor == "children" -> "workstate.children"
        item.state == WorkItemState.Waiting && item.waitingFor == "work" -> "workstate.work"
        item.state == WorkItemState.Unresponsive && item.stopped -> "workstate.stopped"
        else -> "workstate.${item.state.name}"
    },
    lang,
)

/**
 * Bug 767: a card's reason line, or null. A work that finished its last instruction and is still open (gateway `waitingFor:
 * "instruction"`) keeps the plain waiting word and says here, in the app's language, that it waits for the next one; the
 * watcher's reason line follows.
 */
internal fun reasonLine(item: WorkStatusItem, lang: UiLanguage): String? =
    if (item.waitingFor != "instruction") item.note
    else listOfNotNull(I18n.t(WorkStatusUiStrings, "ws.waitingForInstruction", lang), item.note).joinToString(" · ")

/** The toast text after a work id was copied. */
fun workIdCopied(lang: UiLanguage = UiLanguage.EN): String = I18n.t(WorkStatusUiStrings, "ws.idCopied", lang)

/** The board as it is shown without a connection: what the works do is not known any more. */
private fun WorkStatus.unknown(): WorkStatus {
    fun unknown(item: WorkStatusItem) = item.copy(state = WorkItemState.Unknown, stopped = false)
    return copy(items = items.map(::unknown), slots = slots.map { it?.let(::unknown) })
}

internal fun keyOf(item: WorkStatusItem) = "${item.kind}:${item.id}"

/** [angle] is the direction in which the link leaves the hub; it starts at the inner-ring satellite at that angle. */
internal class NodeGeo(val item: WorkStatusItem, val x: Float, val y: Float, val sx: Float, val sy: Float, val ex: Float, val ey: Float, val hue: Color, val angle: Float) {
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

internal class Geo(val width: Float, val height: Float, val chipW: Float, val chipH: Float, val cx: Float, val cy: Float, val nodes: List<NodeGeo>, val empty: List<Offset>) {
    /** The links once the inner ring has turned by [spin]: a running work's satellite turns with it, the others stay facing their chip. */
    fun orbiting(spin: Float): Geo = Geo(width, height, chipW, chipH, cx, cy, nodes.map { n ->
        if (n.item.state != WorkItemState.Running) n
        else orbitPoint(cx, cy, HUB_R, n.angle + spin).let { s -> NodeGeo(n.item, n.x, n.y, s.x, s.y, n.ex, n.ey, n.hue, n.angle) }
    }, empty)
}

/** [textScale] is the size of the letters the phone is set to: the cards grow with it, by the same measure in every language. */
internal fun geometry(width: Float, slots: List<WorkStatusItem?>, textScale: Float, maxChipW: Float = CHIP_W): Geo {
    // Where a full card would come too near the ring, it gives up to CHIP_GIVE of its width, so the links keep their run.
    val lacks = CHIP_W + orbitRadius(HUB_R) + LINK_RUN - width / 2
    val chipW = min(maxChipW - lacks.coerceIn(0f, CHIP_GIVE), (width - 2 * GAP_X - 2 * (HUB_R + 8)) / 2)
    val chipH = CHIP_H * max(1f, textScale)
    val rowGap = chipH + ROW_ROOM
    val cx = width / 2
    val cy = TOP + (MAX_ROWS - 1) * rowGap / 2 + chipH / 2
    val empty = mutableListOf<Offset>()
    val nodes = (0 until WORK_SLOTS).mapNotNull { i ->
        val item = slots.getOrNull(i)
        val left = i % 2 == 0
        val x = if (left) 0f else width - chipW
        val y = TOP + (i / 2) * rowGap
        if (item == null) {
            empty.add(Offset(x, y))
            return@mapNotNull null
        }
        val ex = if (left) x + chipW else x
        val ey = y + chipH / 2
        val slope = atan2(ey - cy, abs(ex - cx)).coerceIn(-PORT_ABOVE, PORT_BELOW)
        val angle = atan2(sin(slope), if (left) -cos(slope) else cos(slope))
        val port = orbitPoint(cx, cy, HUB_R, angle)
        NodeGeo(item, x, y, port.x, port.y, ex, ey, SLOT_HUES[i], angle)
    }
    return Geo(width, TOP + (MAX_ROWS - 1) * rowGap + chipH + 8f, chipW, chipH, cx, cy, nodes, empty)
}

internal data class ShotGeo(val node: NodeGeo, val phaseOffset: Float) {
    fun phase(cycle: Float): Float = (cycle + phaseOffset) % 1f
    fun at(phase: Float): Offset = node.at((phase / 0.55f).coerceIn(0f, 1f))
}

internal fun shotNodes(geo: Geo): List<ShotGeo> {
    val running = geo.nodes.filter { it.item.state == WorkItemState.Running }
    return running.mapIndexed { k, node -> ShotGeo(node, k.toFloat() / running.size) }
}

internal data class IncomingReports(val slotIndexes: List<Int> = emptyList(), val offBoard: Int = 0)

/** A baseline belongs to this connection only; new identities and sessions never replay an old report. */
internal fun incomingReports(previous: WorkStatus?, next: WorkStatus): IncomingReports {
    if (previous == null || next.rev <= previous.rev) return IncomingReports()
    val old = (previous.items + previous.slots.filterNotNull()).filter { it.kind == WorkItemKind.Work }.associate { it.id to it.reported }
    val increased = (next.items + next.slots.filterNotNull()).filter { it.kind == WorkItemKind.Work }
        .distinctBy { it.id }.filter { item -> old[item.id]?.let { item.reported > it } == true }
    val indexes = increased.map { item -> next.slots.indexOfFirst { it?.kind == WorkItemKind.Work && it.id == item.id } }
    return IncomingReports(indexes.filter { it >= 0 }, indexes.count { it < 0 })
}

/** The cards of [next] whose works [previous] did not know. The first board of a connection has none: its works are not new. */
internal fun newCards(previous: WorkStatus?, next: WorkStatus): Set<String> {
    if (previous == null) return emptySet()
    val known = (previous.items + previous.slots.filterNotNull()).map(::keyOf).toSet()
    return next.slots.filterNotNull().map(::keyOf).toSet() - known
}

/** Comet tails (web TAIL / TAIL_LAG_S): particles a fixed time behind the head, shrinking and fading. */
private const val TAIL = 7
private const val TAIL_LAG_MS = 28f

private fun tailRadius(head: Float, k: Int) = head * (1f - k / (TAIL + 2f))

private fun tailOpacity(k: Int) = (1f - k / (TAIL + 1f)).let { it * kotlin.math.sqrt(it) }

/** The tail behind a head at [t] (0..1 of a [travelMs] trip); [at] maps a trip fraction to a point in px. */
private fun DrawScope.cometTail(t: Float, travelMs: Float, color: Color, headDp: Float, at: (Float) -> Offset?) {
    for (k in TAIL downTo 1) {
        val tk = t - k * TAIL_LAG_MS / travelMs
        if (tk < 0f) continue
        val point = at(tk) ?: continue
        drawCircle(color.copy(alpha = color.alpha * tailOpacity(k)), tailRadius(headDp, k).dp.toPx(), point)
    }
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

/** Wall-clock time refreshed every [CLOCK_TICK_MS] so "3 min ago" ages on screen; an infinite-animation frame loop never holds idleness. */
@Composable
internal fun rememberNow(): Long {
    var now by remember { mutableLongStateOf(System.currentTimeMillis()) }
    LaunchedEffect(Unit) {
        while (true) {
            delay(CLOCK_TICK_MS)
            now = System.currentTimeMillis()
        }
    }
    return now
}

/** The clock of the figures, until the phone's animations go off. While it sleeps it asks for no frame. */
internal suspend fun runFigures(crew: ZigCrew, animationsOff: () -> Boolean) {
    var last = 0L
    while (!animationsOff()) {
        withInfiniteAnimationFrameNanos { frame ->
            if (last == 0L) {
                last = frame
            } else if (frameDue(frame - last, FIGURE_RATE)) {
                crew.step(min(0.1f, (frame - last) / 1e9f))
                last = frame
            }
        }
        if (crew.idle()) {
            val board = crew.boards
            snapshotFlow { crew.boards }.first { it != board }
            last = 0L
        } else if (crew.quiet()) {
            delay(QUIET_MS)
        }
    }
}

/**
 * The gateway's sessions and works as the reference hub diagram, on the work page and in the side column of a wide
 * screen: the user above the main-session Zig hub, [MAX_NODES] fixed work slots linked to it, a caption of the latest
 * change and "+N waiting". A changed item sends a packet along its link; with animations off (animator duration scale 0)
 * the packet lands at once and the figures stand in the still pose of their state. [status] is null before this connection's
 * snapshot or offline; the last board stays in view then, grey. A press on a finished card
 * empties its slot ([onDismiss]); a press on any other card opens the detail of its work ([onOpen]). The panel has its
 * own height: the page or the column around it scrolls.
 *
 * [talks]: the gateway shows the conversations of works, so a press opens the work and never empties a slot. A finished
 * card is then emptied from the bubble of a long press or from its conversation, and says nothing of it: the words do not fit a card.
 */
@Composable
internal fun WorkStatusPanel(
    status: WorkStatus?,
    modifier: Modifier = Modifier,
    onDismiss: (String) -> Unit = {},
    onOpen: (String) -> Unit = {},
    userMessageSignal: Long = 0,
    userName: String? = null,
    talks: Boolean = false,
) {
    val now = rememberNow()
    val lost = status == null
    var lastBoard by remember { mutableStateOf<WorkStatus?>(null) }
    val unknownBoard = remember(lastBoard) { lastBoard?.unknown() }
    val board = status ?: unknownBoard
    val crew = remember { ZigCrew() }
    var inView by remember { mutableStateOf(true) }
    val seen = screenStarted() && inView
    var still by remember { mutableStateOf(false) }
    LaunchedEffect(seen, still) {
        val durationScale = coroutineContext[MotionDurationScale]
        fun animationsOff() = (durationScale?.scaleFactor ?: 1f) == 0f
        still = animationsOff()
        if (seen && !still) {
            runFigures(crew, ::animationsOff)
            still = true
        }
    }
    val items = board?.items.orEmpty()
    val main = items.firstOrNull { it.kind == WorkItemKind.Session && it.id == "main" }
    val profile = LocalProfile.current
    val nodes = items.filter { it.kind == WorkItemKind.Work }
    val slots = board?.slots ?: List(WORK_SLOTS) { null }
    val shown = slots.filterNotNull()
    val overflow = board?.queued ?: 0
    var nameKey by remember { mutableStateOf<String?>(null) }
    val running = items.count { it.state == WorkItemState.Running }
    val latest = (nodes.ifEmpty { items }).maxByOrNull { it.updatedAt }
    val lang = LocalUiLanguage.current
    val caption = when {
        status == null -> tr(WorkStatusUiStrings, "ws.checking")
        latest == null || (shown.isEmpty() && running == 0) -> tr(WorkStatusUiStrings, "ws.none")
        else -> latest?.let { "${it.title} · ${stateLabel(it, lang)} · ${relativeTime(it.updatedAt, now, lang)}" }.orEmpty()
    }

    val packets = remember { mutableStateMapOf<String, Float>() }
    val userSignals = remember { mutableStateMapOf<Long, Float>() }
    val reportScope = rememberCoroutineScope()
    var previousStatus by remember { mutableStateOf<WorkStatus?>(null) }
    var previousUserSignal by remember { mutableLongStateOf(userMessageSignal) }
    var burstKey by remember { mutableIntStateOf(0) }
    var burstKind by remember { mutableStateOf(HubBurst.Pulse) }
    val motion = remember { HubMotion() }
    fun flare(kind: HubBurst) {
        burstKind = kind
        burstKey++
    }
    LaunchedEffect(userMessageSignal) {
        if (userMessageSignal > previousUserSignal) {
            for (key in (previousUserSignal + 1)..userMessageSignal) {
                reportScope.launch {
                    try {
                        var heard = false
                        animate(0f, 1400f, animationSpec = tween(1400, easing = LinearEasing)) { value, _ ->
                            userSignals[key] = value
                            if (!heard && value >= 800f) { heard = true; flare(HubBurst.Hear) }
                        }
                    } finally {
                        userSignals.remove(key)
                    }
                }
            }
        }
        previousUserSignal = userMessageSignal
    }
    val signatures = remember { mutableMapOf<String, String>() }
    val dotted = profile.agentAvatar == null
    LaunchedEffect(status, still, dotted) {
        val reports = status?.let { incomingReports(previousStatus, it) } ?: IncomingReports()
        val reported = reports.slotIndexes.mapNotNull { slots[it]?.let(::keyOf) }
        val fresh = status?.let { newCards(previousStatus, it) }.orEmpty()
        previousStatus = status
        if (status != null) lastBoard = status
        crew.onArrive = { if (!dotted) flare(HubBurst.Receive) }
        crew.update(slots, main, fresh, reported + List(reports.offBoard) { null }, lost, still, dotted)

        // Nothing is known of the time without a connection, so the first board after it changes nothing.
        val current = status?.items.orEmpty().associate { keyOf(it) to "${it.state}|${it.updatedAt}" }
        val changed = current.filter { (key, signature) -> signatures[key]?.let { it != signature } == true }.keys
        signatures.clear()
        signatures.putAll(current)
        if (main != null && keyOf(main) in changed) flare(HubBurst.Pulse)
        // The bolt of a report comes along the link of its card; nothing goes the other way at the same time.
        for (key in changed - reported.toSet()) {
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
        modifier.fillMaxWidth().background(Zig.bg).pointerInput(Unit) { detectTapGestures { nameKey = null } }
            .padding(horizontal = PANEL_SIDE.dp, vertical = 12.dp).testTag("work-status"),
        verticalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            Text(
                tr(WorkStatusUiStrings, "ws.title"), color = Zig.text, fontSize = 14.sp, fontWeight = FontWeight.SemiBold,
                modifier = Modifier.weight(1f).padding(horizontal = 7.dp).semantics { heading() },
            )
        }
        BoxWithConstraints(Modifier.fillMaxWidth()) {
            val width = min(maxWidth.value - 2 * GROUND_INSET, MAX_DRAWING_W)
            val textScale = LocalDensity.current.fontScale
            val geo = remember(width, slots, textScale) { geometry(width, slots, textScale) }
            CompositionLocalProvider(LocalZig provides STATUS) {
                Box(
                    Modifier.align(Alignment.TopCenter).clip(RoundedCornerShape(8.dp)).background(Zig.deep).padding(GROUND_INSET.dp).size(width.dp, geo.height.dp)
                        .onGloballyPositioned { inView = !it.boundsInWindow().isEmpty }.testTag("work-status-diagram"),
                ) {
                    // Around the dotted Zig the ends of the links stand still: turning with the ring they would cross its face.
                    val turns = !dotted
                    val top = if (dotted) ZIG_TOP else orbitRadius(HUB_R)
                    Links(geo, motion, top, turns, lost)
                    ParticleHub(
                        width, geo.height, geo.cx, geo.cy, HUB_R, main?.state == WorkItemState.Running, burstKey, burstKind, motion,
                        Modifier.size(width.dp, geo.height.dp).semantics { contentDescription = profile.agentName },
                        icon = profile.agentAvatar, crew = crew, shown = seen,
                    )
                    Diagram(geo, motion, packets, userSignals.values.toList(), top, turns, seen)
                    Publisher(Modifier.offset(((width - PUB_W) / 2).dp, 0.dp), userName)
                    for (point in geo.empty) {
                        Box(
                            Modifier.offset(point.x.dp, point.y.dp).size(geo.chipW.dp, geo.chipH.dp).drawBehind {
                                drawRoundRect(STATUS.neutral, style = Stroke(1.dp.toPx(), pathEffect = PathEffect.dashPathEffect(floatArrayOf(4.dp.toPx(), 4.dp.toPx()))), cornerRadius = CornerRadius(4.dp.toPx()))
                            }.testTag("work-status-empty"),
                            contentAlignment = Alignment.Center,
                        ) { Text(tr(WorkStatusUiStrings, "ws.empty"), color = Zig.muted, fontSize = 12.sp) }
                    }
                    for (node in geo.nodes) Chip(node, geo, packets[node.key], now, talks, crew, lost,
                        onClick = { nameKey = null; if (!talks && clearable(node.item.state)) onDismiss(node.item.id) else onOpen(node.item.id) },
                        onLongClick = { nameKey = if (nameKey == node.key) null else node.key },
                    )
                    Flights(geo, crew)
                    val mainMark = heavySlotMark(main?.heavy)
                    if (main != null && mainMark != null) {
                        val mainKey = keyOf(main)
                        val badgeY = geo.cy + orbitRadius(HUB_R) + 6f
                        HeavySlotBadge(
                            mainMark,
                            Modifier.align(Alignment.TopCenter).offset(y = badgeY.dp)
                                .widthIn(max = (width - 2 * geo.chipW).dp)
                                .combinedClickable(
                                    onClick = { nameKey = null },
                                    onLongClickLabel = tr(WorkStatusUiStrings, "ws.heavyDetails"),
                                    onLongClick = { nameKey = if (nameKey == mainKey) null else mainKey },
                                ),
                        )
                        if (nameKey == mainKey) {
                            NameBubble(main, geo, now, status?.heavyCapacity, mainBadgeY = badgeY) { nameKey = null }
                        }
                    }
                    geo.nodes.firstOrNull { it.key == nameKey }?.let { node ->
                        NameBubble(node.item, geo, now, status?.heavyCapacity, node, onClear = onDismiss.takeIf { talks && clearable(node.item.state) }) { nameKey = null }
                    }
                }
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
                    tr(WorkStatusUiStrings, "ws.overflow", "count" to overflow.toString()),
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

/** The states that share one dot colour on the cards, each group by its first state (web/workpage.js). */
private val LEGEND = listOf(
    listOf(WorkItemState.Running), listOf(WorkItemState.WaitingInput, WorkItemState.Unresponsive), listOf(WorkItemState.Waiting),
    listOf(WorkItemState.Failed, WorkItemState.Broken), listOf(WorkItemState.Completed),
)

/** The legend under the drawing of the work page: the dot colours of the cards with the states they stand for, on the page's own ground. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
internal fun WorkStatusLegend(modifier: Modifier = Modifier) {
    val lang = LocalUiLanguage.current
    val label = tr(WorkDetailStrings, "workpage.legend")
    FlowRow(
        modifier.fillMaxWidth().semantics { contentDescription = label }.testTag("work-status-legend"),
        horizontalArrangement = Arrangement.spacedBy(18.dp),
        verticalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        for (states in LEGEND) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                Box(Modifier.size(8.dp).clip(CircleShape).background(stateColor(states.first())))
                Text(
                    states.joinToString(" · ") { I18n.t(WorkStatusUiStrings, "workstate.${it.name}", lang) },
                    color = Zig.text, fontSize = 12.sp, lineHeight = 17.sp, fontWeight = FontWeight.SemiBold,
                )
            }
        }
    }
}

@Composable
private fun Links(geo: Geo, motion: HubMotion, top: Float, turns: Boolean, lost: Boolean) {
    // Links and their satellite ends are drawn under the particle hub, so neither ever covers Zig.
    Canvas(Modifier.size(geo.width.dp, geo.height.dp)) {
        fun p(x: Float, y: Float) = Offset(x.dp.toPx(), y.dp.toPx())
        val line = 1.dp.toPx()
        drawLine(STATUS.text.copy(alpha = 0.35f), p(geo.cx, PUB_H), p(geo.cx, geo.cy - top), line)
        for (node in (if (turns) geo.orbiting(motion.spin) else geo).nodes) {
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
            val alpha = if (state == WorkItemState.Running) 0.9f else if (clearable(state) || lost) 0.25f else 0.45f
            val dash = if (state == WorkItemState.Running) PathEffect.dashPathEffect(floatArrayOf(3.dp.toPx(), 2.dp.toPx())) else null
            drawPath(path, node.hue.copy(alpha = alpha), style = Stroke(width = line, pathEffect = dash))
            drawCircle(node.hue.copy(alpha = if (lost) 0.55f else 1f), 3.dp.toPx(), p(node.sx, node.sy))
        }
    }
}

@Composable
private fun Diagram(staticGeo: Geo, motion: HubMotion, packets: Map<String, Float>, userSignals: List<Float>, top: Float, turns: Boolean, seen: Boolean) {
    // Only the shots of running works ride on this clock, so it runs with them alone. It is read where they are drawn: a frame composes
    // nothing. Before, it also ran while only the main agent worked, and all of this was composed and drawn anew on every frame for nothing.
    val cycle = if (seen && shotNodes(staticGeo).isNotEmpty()) {
        rememberInfiniteTransition().animateFloat(0f, 1f, infiniteRepeatable(tween(12_000, easing = LinearEasing)))
    } else {
        null
    }
    val reportTag = when {
        userSignals.any { it < 800f } -> "work-status-user-signal"
        userSignals.isNotEmpty() -> "work-status-user-signal-flash"
        else -> "work-status-links"
    }
    Canvas(Modifier.size(staticGeo.width.dp, staticGeo.height.dp).testTag(reportTag)) {
        fun p(x: Float, y: Float) = Offset(x.dp.toPx(), y.dp.toPx())
        val line = 1.dp.toPx()
        val geo = if (turns) staticGeo.orbiting(motion.spin) else staticGeo
        val shots = shotNodes(geo)
        val hub = p(geo.cx, geo.cy)
        for (shot in shots) {
            val phase = shot.phase(((cycle?.value ?: 0f) * 5f) % 1f)
            val node = shot.node
            if (phase < 0.55f) {
                cometTail(phase / 0.55f, 12_000f / 5f * 0.55f, node.hue, 2.8f) { t -> node.at(t).let { p(it.x, it.y) } }
                val point = shot.at(phase).let { p(it.x, it.y) }
                drawCircle(node.hue.copy(alpha = 0.18f), 6.dp.toPx(), point)
                drawCircle(node.hue, 2.8.dp.toPx(), point)
            } else if (phase < 0.75f) {
                val ripple = (phase - 0.55f) / 0.2f
                drawCircle(node.hue.copy(alpha = 0.9f * (1f - ripple)), (9f * ripple).dp.toPx(), p(node.ex, node.ey), style = Stroke(line))
            }
        }
        for ((key, t) in packets) {
            val node = geo.nodes.firstOrNull { it.key == key }
            val point = when {
                node != null -> node.at(t).let { p(it.x, it.y) }
                else -> continue
            }
            val hue = node.hue
            cometTail(t, PACKET_MS.toFloat(), hue, 3f) { tk -> node.at(tk).let { p(it.x, it.y) } }
            drawRoundRect(hue, point - Offset(4.dp.toPx(), 3.dp.toPx()), Size(8.dp.toPx(), 6.dp.toPx()), CornerRadius(1.5.dp.toPx()))
        }
        for (elapsed in userSignals) {
            if (elapsed < 800f) {
                val t = elapsed / 800f
                cometTail(t, 800f, USER_HUE, 3f) { tk -> p(geo.cx, PUB_H + tk * (geo.cy - top - PUB_H)) }
                val point = p(geo.cx, PUB_H + t * (geo.cy - top - PUB_H))
                val path = Path().apply {
                    moveTo(point.x - 4.dp.toPx(), point.y - 3.dp.toPx())
                    lineTo(point.x, point.y + 3.dp.toPx())
                    lineTo(point.x + 4.dp.toPx(), point.y - 3.dp.toPx())
                }
                drawPath(path, USER_HUE.copy(alpha = 0.15f), style = Stroke(6.dp.toPx()))
                drawPath(path, USER_HUE, style = Stroke(2.dp.toPx()))
            } else {
                val t = (elapsed - 800f) / 600f
                drawCircle(USER_HUE.copy(alpha = 1f - t), (HUB_R + 12f * t).dp.toPx(), hub, style = Stroke(2.dp.toPx()))
            }
        }
    }
}

@Composable
private fun Publisher(modifier: Modifier, userName: String?) {
    // Two lines of 24dp fill the block; bigger letters stand closer in them and never leave it. In em, because Android enlarges a small size more than a big one.
    val density = LocalDensity.current
    fun line(size: TextUnit) = with(density) { 24.dp.toPx() / size.toPx() }.em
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
                    drawCircle(if (on) STATUS.warn else STATUS.neutral, 1.6.dp.toPx(), Offset((3 + (i % 3) * 6).dp.toPx(), (3 + (i / 3) * 6).dp.toPx()))
                }
            },
        )
        Column {
            Text(userName?.takeIf { it.isNotBlank() } ?: defaultUserName(LocalUiLanguage.current), color = Zig.warn, fontSize = 13.sp, lineHeight = line(13.sp), fontWeight = FontWeight.Bold, maxLines = 1, overflow = TextOverflow.Ellipsis)
            Text(tr(WorkStatusUiStrings, "ws.user"), color = Zig.muted, fontSize = 11.sp, lineHeight = line(11.sp))
        }
    }
}

/** The size of a title: 14sp, or just small enough for its longest word to stand on a line of [room], so that no line ends inside a word. Under 11dp a word breaks instead. */
@Composable
private fun titleSize(title: String, style: TextStyle, room: Dp): TextUnit {
    val measurer = rememberTextMeasurer()
    val density = LocalDensity.current
    return remember(title, style, room, density) {
        with(density) {
            val line = Constraints(maxWidth = room.toPx().toInt() - 1)
            val words = title.split(Regex("\\s+")).filter { it.isNotEmpty() }
            val least = min(11.dp.toPx(), 14.sp.toPx())
            generateSequence(14.sp.toPx()) { it - 0.5.dp.toPx() }.takeWhile { it > least }.map { it.toSp() }
                .firstOrNull { size -> words.all { measurer.measure(it, style.copy(fontSize = size), constraints = line).lineCount == 1 } } ?: least.toSp()
        }
    }
}

@Composable
private fun Chip(node: NodeGeo, geo: Geo, packet: Float?, now: Long, talks: Boolean, crew: ZigCrew, lost: Boolean, onClick: () -> Unit, onLongClick: () -> Unit) {
    val state = node.item.state
    val pulse = packet?.let { 1f - it } ?: 0f
    val frame = node.hue.copy(alpha = if (clearable(state)) 0.45f else 1f)
    val lang = LocalUiLanguage.current
    val reason = reasonLine(node.item, lang)
    val extras = modelExtras(node.item).joinToString(" · ")
    val textScale = LocalDensity.current.fontScale
    DisableSelection {
        Box(
            Modifier.offset(node.x.dp, node.y.dp).size(geo.chipW.dp, geo.chipH.dp).alpha(if (lost) 0.55f else 1f).clip(RoundedCornerShape(4.dp)).background(Zig.card)
                .combinedClickable(onClickLabel = tr(WorkStatusUiStrings, if (talks) "ws.openTalk" else if (clearable(state)) "ws.clearSlot" else "ws.showDetail"), onLongClickLabel = tr(WorkStatusUiStrings, "ws.showName"), onClick = onClick, onLongClick = onLongClick)
                .semantics { reason?.let { contentDescription = it } }
                .drawBehind { brackets(frame, strokeDp = 1.2f + 1.5f * pulse) }.padding(horizontal = 7.dp, vertical = 3.dp).testTag("work-status-item"),
            contentAlignment = Alignment.CenterStart,
        ) {
            Column {
                // The lines under the name keep their room, whatever they say; the name gets as many lines as are left.
                Row(Modifier.weight(1f, fill = false).heightIn(min = MINI_H.dp), verticalAlignment = Alignment.CenterVertically) {
                    // Drawn inside the card and without a touch area of its own, so a press on the mini is a press on the card.
                    Canvas(Modifier.size(MINI_W.dp, MINI_H.dp).testTag("work-status-mini")) {
                        crew.tick
                        crew.minis[node.key]?.zig?.draw(this, Offset(MINI_X.dp.toPx(), MINI_Y.dp.toPx()), MINI_UNIT.dp.toPx())
                    }
                    val titleStyle = ZigProse.copy(fontFamily = LocalTextStyle.current.fontFamily, fontWeight = FontWeight.SemiBold, lineHeight = 16.sp)
                    Text(
                        node.item.title,
                        color = if (clearable(state)) Zig.muted else Zig.text,
                        fontSize = titleSize(node.item.title, titleStyle, (geo.chipW - 14f - MINI_W).dp),
                        style = titleStyle,
                        maxLines = 4,
                        overflow = TextOverflow.Ellipsis,
                    )
                }
                Row(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                    Box(Modifier.padding(top = 4.dp).size(6.dp).clip(CircleShape).background(if (clearable(state) || state == WorkItemState.Unknown) Zig.neutral else stateColor(state)))
                    Text(
                        stateLabel(node.item, lang),
                        color = if (state == WorkItemState.Running || state == WorkItemState.WaitingInput || state == WorkItemState.Failed || state == WorkItemState.Broken || state == WorkItemState.Unresponsive) stateColor(state) else Zig.muted,
                        fontSize = min(STATE_SP, (geo.chipW - 24f) / STATE_WORD_EM / textScale).sp,
                        lineHeight = 13.sp,
                        fontWeight = FontWeight.SemiBold,
                        fontFamily = FontFamily.Monospace,
                        textAlign = TextAlign.Start,
                        modifier = Modifier.testTag("work-status-chip"),
                    )
                }
                val whenText = relativeTime(node.item.updatedAt, now, lang)
                val mark = heavySlotMark(node.item.heavy)
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                    Text(
                        if (!talks && clearable(state)) "$whenText · ${tr(WorkStatusUiStrings, "ws.tapToClear")}" else whenText,
                        modifier = if (mark == null) Modifier else Modifier.weight(1f),
                        color = Zig.muted, fontSize = 10.sp, lineHeight = 12.sp, maxLines = 1, overflow = TextOverflow.Ellipsis,
                    )
                    mark?.let { HeavySlotBadge(it, Modifier.widthIn(max = (geo.chipW - 18f - TIME_SP * textScale).coerceAtLeast(24f).dp)) }
                }
                val model = node.item.model
                Row(modifier = Modifier.testTag("work-status-model")) {
                    Text(
                        model?.id ?: tr(WorkStatusUiStrings, "ws.noModelRecord"),
                        modifier = Modifier.weight(1f, fill = false),
                        color = Zig.muted, fontSize = 10.sp, lineHeight = 12.sp, maxLines = 1, overflow = TextOverflow.Ellipsis,
                    )
                    model?.thinkingLevel?.let {
                        Text(
                            " · $it", modifier = Modifier.widthIn(max = 42.dp),
                            color = Zig.muted, fontSize = 10.sp, lineHeight = 12.sp, maxLines = 1, overflow = TextOverflow.Ellipsis,
                        )
                    }
                }
                if (extras.isNotEmpty()) Text(
                    extras, modifier = Modifier.testTag("work-status-model-extra"),
                    color = Zig.muted, fontSize = 10.sp, lineHeight = 12.sp, maxLines = 1, overflow = TextOverflow.Ellipsis,
                )
            }
        }
    }
}

/** The bolts on their way between Zig and the cards. */
@Composable
private fun Flights(geo: Geo, crew: ZigCrew) = Canvas(Modifier.size(geo.width.dp, geo.height.dp).testTag("work-status-flights")) {
    crew.flightTick
    for (flight in crew.flights) {
        val k = flight.q.coerceIn(0f, 1f)
        val along = if (flight.back) 1f - k else k
        val point = if (flight.key == null) Offset(geo.cx, geo.height - 4f + k * (geo.cy + orbitRadius(HUB_R) - geo.height + 4f))
            else geo.nodes.firstOrNull { it.key == flight.key }?.at(along) ?: continue
        drawBolt(Offset(point.x.dp.toPx(), point.y.dp.toPx()), k * 360f, 8.dp.toPx())
    }
}

/** Improvement 76: copies the full gateway work id (the id main's work tools use); the bubble stays open. The detail of a work has the same button beside the id, under its own [tag]. */
@Composable
internal fun CopyIdButton(id: String, tag: String = "work-status-copy-id") {
    // Kept one title line high: a 48dp target made the bubble cover the card below it on narrow screens.
    CopyButton(
        tr(WorkStatusUiStrings, "ws.copyId"), tr(WorkStatusUiStrings, "ws.copyWorkId"), tr(WorkStatusUiStrings, "ws.workId"), id,
        workIdCopied(LocalUiLanguage.current), Modifier.testTag(tag),
    )
}

/** The button of a finished card's bubble that empties its slot, where a press on the card opens the work instead. It looks like [CopyButton]. */
@Composable
private fun ClearSlotButton(onClick: () -> Unit) {
    val shape = RoundedCornerShape(8.dp)
    DisableSelection {
        Text(
            tr(WorkStatusUiStrings, "ws.emptySlot"), color = Zig.text, fontSize = 12.sp, fontWeight = FontWeight.SemiBold, lineHeight = 16.sp,
            modifier = Modifier.testTag("work-status-clear").clip(shape).border(1.dp, Zig.neutral, shape)
                .clickable(role = Role.Button, onClick = onClick).padding(horizontal = 10.dp, vertical = 2.dp),
        )
    }
}

/** [onClear] is set for a card whose slot the bubble empties. */
@Composable
private fun NameBubble(
    item: WorkStatusItem, geo: Geo, now: Long, capacity: HeavyCapacity?, node: NodeGeo? = null, mainBadgeY: Float = 0f,
    onClear: ((String) -> Unit)? = null, onHide: () -> Unit,
) {
    // The taller model detail can overlap a later row. Leave the opposite column's card centers tappable.
    val sideInset = geo.chipW / 2 + 4f
    val bubbleW = min(300f, geo.width - (if (node == null) 8f else sideInset + 4f))
    val density = LocalDensity.current
    var height by remember(keyOf(item)) { mutableStateOf(0f) }
    val x = when {
        node == null -> (geo.width - bubbleW) / 2f
        node.x == 0f -> 4f
        else -> geo.width - bubbleW - 4f
    }
    val preferredY = if (node == null) mainBadgeY - height - 6f else {
        val above = node.y - height - 6f
        if (above >= 4f) above else node.y + geo.chipH + 6f
    }
    val y = preferredY.coerceIn(4f, maxOf(4f, geo.height - height - 4f))
    Column(
        modifier = Modifier.offset(x.dp, y.dp).width(bubbleW.dp).heightIn(max = (geo.height - 8f).dp)
            .onSizeChanged { height = with(density) { it.height.toDp().value } }
            .clip(RoundedCornerShape(6.dp)).background(Zig.card).border(1.dp, Zig.neutral, RoundedCornerShape(6.dp))
            .pointerInput(Unit) { detectTapGestures { onHide() } }.verticalScroll(rememberScrollState()).padding(10.dp)
            .semantics(mergeDescendants = true) {}.testTag("work-status-name"),
    ) {
        CopyOnSelect(pane = true) {
            Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text(item.title, color = Zig.text, fontSize = 14.sp, lineHeight = 20.sp, modifier = Modifier.weight(1f))
                    if (node != null && onClear == null) CopyIdButton(item.id)
                }
                // Two buttons leave a narrow bubble no room for the title, so they take a row of their own.
                if (onClear != null) Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    CopyIdButton(item.id)
                    ClearSlotButton { onClear(item.id); onHide() }
                }
                reasonLine(item, LocalUiLanguage.current)?.let { reason ->
                    Text(reason, color = Zig.muted, fontSize = 12.sp, lineHeight = 16.sp, modifier = Modifier.testTag("work-status-note"))
                }
                if (node != null) Column(Modifier.semantics(mergeDescendants = true) {}.testTag("work-status-model-detail")) {
                    WorkModelDetail(item)
                }
                // Improvement 514: the capacity line shows on a card that holds or waits, and always in the main card's details.
                if (item.heavy != null || node == null) HeavySlotDetail(item.heavy, capacity, now)
            }
        }
    }
}

internal enum class HeavySlotStyle { Holding, Waiting }
internal data class HeavySlotMark(val kind: String, val style: HeavySlotStyle, val count: Int)

internal fun heavySlotMark(heavy: HeavyWorkStatus?): HeavySlotMark? {
    val held = heavy?.holding.orEmpty()
    val queued = heavy?.waiting.orEmpty()
    val holding = held.firstOrNull()
    val waiting = queued.firstOrNull()
    val count = held.size + queued.size
    return when {
        holding != null -> HeavySlotMark(holding.kind, HeavySlotStyle.Holding, count)
        waiting != null -> HeavySlotMark(waiting.kind, HeavySlotStyle.Waiting, count)
        else -> null
    }
}

@Composable
private fun HeavySlotBadge(mark: HeavySlotMark, modifier: Modifier = Modifier) {
    val shape = RoundedCornerShape(3.dp)
    val waiting = mark.style == HeavySlotStyle.Waiting
    val style = if (waiting) Modifier.border(1.dp, Zig.muted, shape)
        else Modifier.background(Zig.warn.copy(alpha = 0.18f), shape)
    val description = tr(WorkStatusUiStrings, if (waiting) "ws.heavyWaitingMark" else "ws.heavyHoldingMark", "kind" to mark.kind)
    val label = if (mark.count > 1) "${mark.kind} +${mark.count - 1}" else mark.kind
    DisableSelection {
        Text(
            label, modifier = modifier.widthIn(max = 76.dp).then(style).padding(horizontal = 4.dp)
                .semantics { contentDescription = description }
                .testTag(if (waiting) "work-status-heavy-waiting" else "work-status-heavy-holding"),
            color = if (waiting) Zig.muted else Zig.warn, fontSize = 9.sp, lineHeight = 12.sp,
            fontWeight = FontWeight.SemiBold, maxLines = 1, overflow = TextOverflow.Ellipsis,
        )
    }
}

/** Improvement 514: what the heavy-slot lines need besides the use, so a test can fix the clock and the zone. */
internal data class HeavyTextContext(val nowMs: Long, val zone: ZoneId, val lang: UiLanguage)

private val HEAVY_CLOCK: DateTimeFormatter = DateTimeFormatter.ofPattern("HH:mm")

private fun heavyEstimateText(estimate: HeavyEstimate, key: String, context: HeavyTextContext): String = when (estimate) {
    HeavyEstimate.Unknown -> I18n.t(WorkStatusUiStrings, "ws.heavyNoEstimate", context.lang)
    is HeavyEstimate.At -> {
        val time = HEAVY_CLOCK.format(Instant.parse(estimate.at).atZone(context.zone))
        val basis = when (val by = estimate.basis) {
            null -> null
            is HeavyBasis.Runs -> I18n.t(WorkStatusUiStrings, "ws.heavyBasisRuns", context.lang, "count" to by.runs.toString())
            is HeavyBasis.Files -> if (by.files == 1) I18n.t(WorkStatusUiStrings, "ws.heavyBasisOneFile", context.lang)
                else I18n.t(WorkStatusUiStrings, "ws.heavyBasisFiles", context.lang, "count" to by.files.toString())
        }
        listOfNotNull(I18n.t(WorkStatusUiStrings, key, context.lang, "time" to time), basis).joinToString(" ")
    }
}

/**
 * Improvement 514: the heading and the detail row of one heavy command (feed contract). The row keeps the old parts
 * (slots or kind, command, elapsed time) and adds the expected time and a flag only when a newer gateway sent them.
 */
internal fun heavyUseLines(use: HeavyUse, holding: Boolean, context: HeavyTextContext): List<String> {
    val lang = context.lang
    val heading = when {
        holding -> I18n.t(WorkStatusUiStrings, "ws.heavyHoldingMark", lang, "kind" to use.kind)
        use.position != null -> I18n.t(WorkStatusUiStrings, "ws.heavyWaitingPosition", lang, "position" to use.position.toString(), "kind" to use.kind)
        else -> I18n.t(WorkStatusUiStrings, "ws.heavyWaitingMark", lang, "kind" to use.kind)
    }
    val elapsed = use.startedAt?.let { relativeTime(it, context.nowMs, lang).ifEmpty { null } }
    val estimate = if (holding) use.expectedEnd?.let { heavyEstimateText(it, "ws.heavyExpectedEnd", context) }
        else use.expectedStart?.let { heavyEstimateText(it, "ws.heavyExpectedStart", context) }
    val flag = when {
        holding && use.inputChangedAt != null -> I18n.t(WorkStatusUiStrings, "ws.heavyInputChanged", lang)
        !holding && use.prioritized -> I18n.t(WorkStatusUiStrings, "ws.heavyPrioritized", lang)
        else -> null
    }
    val row = listOfNotNull(use.slots.joinToString(", ").ifEmpty { use.kind }, use.command, elapsed, estimate, flag)
    return listOf(heading, row.joinToString(" · "))
}

/**
 * Improvement 514: `헤비슬롯 <used>/<total> · <reason>`; a reason word this app does not know adds no part. Improvement 993: below the
 * ceiling "normal" does not say that slots can come back, so the line says that, or what the computer lacks for it; and that running
 * commands go on when there are more of them than slots.
 */
internal fun heavyCapacityLine(capacity: HeavyCapacity, lang: UiLanguage): String {
    val count = I18n.t(WorkStatusUiStrings, "ws.heavyCapacity", lang, "used" to capacity.used.toString(), "total" to capacity.total.toString())
    val reasonKey = "ws.heavyReason.${capacity.reason}"
    val growthKey = "ws.heavyGrowth.${capacity.lacks ?: "nothing"}"
    val ceiling = capacity.ceiling ?: capacity.total
    val why = when {
        capacity.reason == "normal" && capacity.total < ceiling && growthKey in WorkStatusUiStrings ->
            I18n.t(WorkStatusUiStrings, growthKey, lang, "ceiling" to ceiling.toString())
        reasonKey in WorkStatusUiStrings -> I18n.t(WorkStatusUiStrings, reasonKey, lang)
        else -> null
    }
    val over = if (capacity.used > capacity.total) I18n.t(WorkStatusUiStrings, "ws.heavyOver", lang) else null
    return listOfNotNull(count, why, over).joinToString(" · ")
}

@Composable
private fun HeavySlotDetail(heavy: HeavyWorkStatus?, capacity: HeavyCapacity?, now: Long) {
    val context = HeavyTextContext(now, ZoneId.systemDefault(), LocalUiLanguage.current)
    for ((holding, uses) in listOf(true to heavy?.holding.orEmpty(), false to heavy?.waiting.orEmpty())) {
        for (use in uses) {
            val (heading, row) = heavyUseLines(use, holding, context)
            Text(heading, color = Zig.text, fontSize = 12.sp, fontWeight = FontWeight.SemiBold, modifier = Modifier.testTag("work-status-heavy-heading"))
            Text(row, color = Zig.muted, fontSize = 12.sp, modifier = Modifier.testTag("work-status-heavy-use"))
        }
    }
    capacity?.let {
        Text(heavyCapacityLine(it, context.lang), color = Zig.muted, fontSize = 12.sp, modifier = Modifier.testTag("work-status-heavy-capacity"))
    }
}

internal fun WorkModel.label(): String = thinkingLevel?.let { "$id · $it" } ?: id

@Composable
internal fun modelExtras(item: WorkStatusItem): List<String> {
    val now = item.currentModel?.let { tr(WorkStatusUiStrings, "ws.modelNow", "model" to it.label()) }
    val sub = if (item.childModels.isEmpty()) null else {
        val models = item.childModels.joinToString(", ") { if (it.count > 1) "${it.id} ×${it.count}" else it.id }
        tr(WorkStatusUiStrings, "ws.modelSub", "models" to models)
    }
    return listOfNotNull(now, sub)
}

@Composable
private fun WorkModelDetail(item: WorkStatusItem) {
    Text(tr(WorkStatusUiStrings, "ws.assignedModel"), color = Zig.text, fontSize = 12.sp, fontWeight = FontWeight.SemiBold)
    Text(item.model?.label() ?: tr(WorkStatusUiStrings, "ws.noModelRecord"), color = Zig.muted, fontSize = 12.sp)
    for (part in modelExtras(item)) {
        Text(part, color = Zig.muted, fontSize = 12.sp)
    }
}
