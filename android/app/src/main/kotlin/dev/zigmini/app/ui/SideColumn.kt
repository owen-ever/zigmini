package dev.zigmini.app.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.layout.layout
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.collapse
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.expand
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.zigmini.app.SideLook
import dev.zigmini.app.UiState
import dev.zigmini.core.GatewaySocket
import dev.zigmini.core.strings.UsageStrings
import dev.zigmini.core.usageProviderOf
import dev.zigmini.core.usageSummaryOf
import dev.zigmini.core.usageSummarySaid

/*
 * What stands at the right of the chat and the inbox on an unfolded phone (work 52664c6d; Pages.kt sideLookOf says when): the
 * column with the usage and the work status drawing, or the strip with their two numbers, which gives the chat the room of the
 * column. The fold is the web page's (web/pages.js fold, web/insight.js createStrip). The web's strip has a third number, the
 * items to check: the column of the app has no such part, and the rail shows that count at the inbox.
 */

/** A part of the column that a number of the strip leads to. */
private enum class SidePart { Usage, Work }

/** At 800dp the column leaves the chat 360dp, as in the unfolded mockup, and the strip leaves it 652dp. */
private val COLUMN_WIDTH = 364.dp
private val STRIP_WIDTH = 72.dp
private val TILE_CORNER = 12.dp

/** How much of its 44dp press the fold button lends to the room above and below the head of the usage, which is 28dp high. */
private val FOLD_TRIM = 8.dp

/**
 * The side of a page in its [look]. A number of the strip unfolds the column and puts its part on screen. The button that was
 * pressed is gone after a fold, so the keyboard's focus goes to the one that undoes it.
 */
@Composable
internal fun PageSide(look: SideLook, state: UiState, actions: AppActions) {
    val undo = remember { FocusRequester() }
    var turned by remember { mutableStateOf(false) }
    var sought by remember { mutableStateOf<SidePart?>(null) }
    when (look) {
        SideLook.None -> Unit
        SideLook.Column -> SideColumn(state, actions, undo, sought, found = { sought = null }) {
            turned = true
            actions.setSideFolded(true)
        }
        SideLook.Strip -> SideStrip(state, actions, undo) { part ->
            turned = true
            sought = part
            actions.setSideFolded(false)
        }
    }
    LaunchedEffect(look) {
        if (turned && look != SideLook.None) undo.requestFocus()
        turned = false
    }
}

@Composable
private fun SideColumn(state: UiState, actions: AppActions, undo: FocusRequester, sought: SidePart?, found: () -> Unit, fold: () -> Unit) {
    val scroll = rememberScrollState()
    // Where the drawing begins: the height of what stands above it, known once that is measured.
    var workTop by remember { mutableStateOf<Int?>(null) }
    LaunchedEffect(sought, workTop) {
        val top = workTop
        if (sought == null || top == null) return@LaunchedEffect
        scroll.scrollTo(if (sought == SidePart.Work) top else 0)
        found()
    }
    val button: @Composable () -> Unit = { FoldButton(Modifier.focusRequester(undo), fold) }
    Column(Modifier.width(COLUMN_WIDTH).fillMaxHeight().verticalScroll(scroll).testTag("side-column")) {
        Column(Modifier.fillMaxWidth().onSizeChanged { workTop = it.height }) {
            UsagePanel(state.usage, state.usageSide, state.connection == GatewaySocket.State.OPEN, actions, compact = true, foldButton = button)
            // A gateway without the usage has no head for the button.
            if (!usagePanelShown(state.usage)) {
                Box(Modifier.fillMaxWidth().padding(start = 16.dp, top = 8.dp, end = 16.dp), contentAlignment = Alignment.CenterEnd) { button() }
            }
        }
        GatewayWorkStatus(state, actions)
    }
}

/** Folds the column: its icon alone, as on the web's column of this width. */
@Composable
private fun FoldButton(modifier: Modifier, fold: () -> Unit) {
    val label = tr(UsageStrings, "usage.fold.label")
    val low = Modifier.layout { measurable, constraints ->
        val placeable = measurable.measure(constraints)
        val trim = FOLD_TRIM.roundToPx()
        layout(placeable.width, (placeable.height - 2 * trim).coerceAtLeast(0)) { placeable.place(0, -trim) }
    }
    GlassButton(
        ButtonKind.Plain, fold,
        low.then(modifier).semantics {
            contentDescription = label
            collapse { fold(); true }
        }.testTag("side-fold"),
        padding = PaddingValues(0.dp), height = 28.dp,
    ) { Icon(ZigIcons.PanelRightClose, contentDescription = null, tint = Zig.icon, modifier = Modifier.size(15.dp)) }
}

/** The folded column: the button that unfolds it, and under it a number for each part. It draws no work status, so nothing of it moves. */
@Composable
private fun SideStrip(state: UiState, actions: AppActions, undo: FocusRequester, unfold: (SidePart?) -> Unit) {
    val lang = LocalUiLanguage.current
    // The number needs the usage like the panel does.
    rememberUsageLook(state.connection == GatewaySocket.State.OPEN, actions)
    Column(
        Modifier.width(STRIP_WIDTH).fillMaxHeight().verticalScroll(rememberScrollState()).padding(horizontal = 10.dp, vertical = 20.dp).testTag("side-strip"),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        val label = tr(UsageStrings, "strip.unfold")
        GlassButton(
            ButtonKind.Plain, { unfold(null) },
            Modifier.focusRequester(undo).semantics {
                contentDescription = label
                expand { unfold(null); true }
            }.testTag("side-unfold"),
            corner = 11.dp, padding = PaddingValues(0.dp), height = 40.dp,
        ) { Icon(ZigIcons.PanelRightOpen, contentDescription = null, modifier = Modifier.size(18.dp)) }
        if (usagePanelShown(state.usage)) {
            val summary = usageSummaryOf(state.usage.usage, usageProviderOf(state.models?.current?.provider), state.usageSide)
            StripTile(
                ZigIcons.ChartNoAxesColumnIncreasing, tr(UsageStrings, "strip.usage"), summary?.let { "${it.percent}%" } ?: "-",
                usageSummarySaid(summary, state.usageSide, lang), "side-usage",
            ) { unfold(SidePart.Usage) }
        }
        val works = state.workStatus?.slots.orEmpty().count { it != null }.toString()
        StripTile(ZigIcons.Activity, tr(UsageStrings, "strip.works"), works, tr(UsageStrings, "strip.works.label", "count" to works), "side-works") { unfold(SidePart.Work) }
    }
}

/** A number of the strip under its icon and its name. TalkBack reads [said] instead of the three. */
@Composable
private fun StripTile(icon: ImageVector, label: String, value: String, said: String, tag: String, open: () -> Unit) {
    Column(
        Modifier.fillMaxWidth().background(Zig.deep, RoundedCornerShape(TILE_CORNER)).pressable(TILE_CORNER, onClick = open)
            .semantics { contentDescription = said }.padding(vertical = 8.dp).testTag(tag),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(3.dp),
    ) {
        Icon(icon, contentDescription = null, tint = Zig.text, modifier = Modifier.size(18.dp))
        Text(
            label, color = Zig.muted, fontSize = 12.sp, lineHeight = 17.sp, fontWeight = FontWeight.SemiBold, textAlign = TextAlign.Center,
            modifier = Modifier.clearAndSetSemantics { },
        )
        Text(value, color = Zig.strong, fontSize = 12.sp, lineHeight = 17.sp, fontWeight = FontWeight.Bold, modifier = Modifier.clearAndSetSemantics { })
    }
}
