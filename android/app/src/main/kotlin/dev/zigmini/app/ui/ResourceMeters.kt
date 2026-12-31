package dev.zigmini.app.ui

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.snapshotFlow
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.layout.Layout
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.text
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.Constraints
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.repeatOnLifecycle
import dev.zigmini.core.ResourceMeter
import dev.zigmini.core.ResourceRead
import dev.zigmini.core.resourceMeters
import dev.zigmini.core.resourceNote
import dev.zigmini.core.resourcesSaid
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.collectLatest
import kotlin.math.roundToInt

/** A gateway measures its computer this often (gateway src/heavy-capacity.ts SAMPLE_MS), so asking more often gives nothing new. */
internal const val RESOURCE_LOOK_MS = 15_000L

/**
 * Asks for the resources of every gateway while the page that calls this shows and the app is in front, and at once when the gateway in use
 * comes [online] or is lost. Behind another page and in the background nothing is asked, and the values are forgotten: they would be old on the way back.
 */
@Composable
internal fun ResourceLook(online: Boolean, actions: AppActions) {
    val lifecycle = LocalLifecycleOwner.current.lifecycle
    val connected by rememberUpdatedState(online)
    val look by rememberUpdatedState(actions.readResources)
    val leave by rememberUpdatedState(actions.forgetResources)
    // Bound to the lifecycle itself: in the background nothing is composed, so a state read here would not end the loop.
    LaunchedEffect(lifecycle) {
        lifecycle.repeatOnLifecycle(Lifecycle.State.STARTED) {
            try {
                snapshotFlow { connected }.collectLatest {
                    while (true) {
                        look()
                        delay(RESOURCE_LOOK_MS)
                    }
                }
            } finally {
                leave()
            }
        }
    }
}

private val METER_GAP = 10.dp
private val METER_LINE_GAP = 8.dp

/** Room for four values beside each other in text of the normal size. */
private val FOUR_METERS = 270.dp

/** The widths of the columns to each other: a percent needs the least, and the disk has the longest numbers. */
private val FOUR = listOf(0.7f, 1f, 1.12f, 1f)
private val TWO = listOf(1f, 1f)

/**
 * What the computer of a gateway uses (improvement 953): four names over their values, each with a bar for how much of its whole that is. A
 * screen reader hears it in sentences. Before the first answer the names and the empty bars stand alone. A gateway that is old or does not
 * answer has words there, [noteStart] from the start; with [keepsRoom] they take the height of the values, so nothing moves when one takes
 * the place of the other.
 */
@Composable
internal fun ResourceMeters(read: ResourceRead?, modifier: Modifier = Modifier, noteStart: Dp = 0.dp, keepsRoom: Boolean = true) {
    val lang = LocalUiLanguage.current
    val note = resourceNote(read, lang)
    val said = resourcesSaid(read, lang)
    Box(modifier.clearAndSetSemantics { text = AnnotatedString(said) }) {
        if (note == null || keepsRoom) MeterRow(resourceMeters((read as? ResourceRead.Known)?.resources, lang), Modifier.alpha(if (note == null) 1f else 0f))
        if (note != null) Text(note, color = Zig.muted, fontSize = 12.sp, lineHeight = 17.sp, modifier = Modifier.padding(start = noteStart))
    }
}

/**
 * The four values in one line, or in two where the text is large for the room, so no number is cut. A menu asks for the size before it gives a
 * width; then it is that of one line.
 */
@Composable
private fun MeterRow(meters: List<ResourceMeter>, modifier: Modifier) {
    Layout({ for (meter in meters) Meter(meter) }, modifier) { cells, constraints ->
        val gap = METER_GAP.roundToPx()
        val lineGap = METER_LINE_GAP.roundToPx()
        val oneLine = (FOUR_METERS.toPx() * (12.sp.toPx() / 12.dp.toPx())).roundToInt()
        val width = if (constraints.hasBoundedWidth) constraints.maxWidth else oneLine
        val columns = if (width >= oneLine) FOUR else TWO
        val room = width - gap * (columns.size - 1)
        val widths = columns.map { (room * it / columns.sum()).toInt() }
        val lines = cells.mapIndexed { index, cell -> cell.measure(Constraints.fixedWidth(widths[index % columns.size])) }.chunked(columns.size)
        val heights = lines.map { line -> line.maxOf { it.height } }
        layout(width, heights.sum() + lineGap * (lines.size - 1)) {
            var y = 0
            for ((index, line) in lines.withIndex()) {
                var x = 0
                for ((column, cell) in line.withIndex()) {
                    cell.placeRelative(x, y)
                    x += widths[column] + gap
                }
                y += heights[index] + lineGap
            }
        }
    }
}

@Composable
private fun Meter(meter: ResourceMeter) {
    val track = Zig.track
    val fill = Zig.accentInk
    Column {
        Text(meter.name, color = Zig.muted, fontSize = 12.sp, lineHeight = 17.sp, maxLines = 1, softWrap = false)
        // An empty text is lower than one with a letter, and the row would grow with the first answer.
        Text(meter.value.ifEmpty { " " }, color = Zig.strong, fontSize = 12.sp, lineHeight = 17.sp, fontWeight = FontWeight.SemiBold, maxLines = 1, softWrap = false)
        Spacer(
            Modifier.padding(top = 3.dp).fillMaxWidth().height(4.dp).drawBehind {
                val round = CornerRadius(size.height / 2)
                drawRoundRect(track, cornerRadius = round)
                // A little that is in use still shows.
                meter.share?.let { drawRoundRect(fill, size = Size(size.width * it.coerceAtLeast(0.02f), size.height), cornerRadius = round) }
            },
        )
    }
}
