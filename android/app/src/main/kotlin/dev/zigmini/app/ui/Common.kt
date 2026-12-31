package dev.zigmini.app.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsFocusedAsState
import androidx.compose.foundation.interaction.collectIsPressedAsState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.selection.DisableSelection
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.LocalTextStyle
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.ReadOnlyComposable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.Popup
import androidx.compose.ui.window.PopupPositionProvider
import androidx.compose.ui.window.PopupProperties
import dev.zigmini.app.UiState
import dev.zigmini.core.I18n
import dev.zigmini.core.UiLanguage
import dev.zigmini.core.strings.ScreensStrings
import java.time.ZoneId
import java.time.format.DateTimeFormatter

/*
 * What several screens share (work 52664c6d divided ui/Screens.kt): the texts of the screens, the small parts every screen
 * uses, and the notice row. A part that only one screen uses stays in the file of that screen.
 */

@Composable
@ReadOnlyComposable
internal fun sx(key: String, vararg params: Pair<String, String>): String = tr(ScreensStrings, key, *params)

/** The same strings for helpers that run outside composition. */
internal fun sl(lang: UiLanguage, key: String, vararg params: Pair<String, String>): String = I18n.t(ScreensStrings, key, lang, *params)

/** The label of a server code under `screens.<group>.<code>`, or null when the dictionary has no key for it. */
internal fun codeLabel(group: String, code: String, lang: UiLanguage): String? =
    "screens.$group.$code".takeIf { it in ScreensStrings }?.let { sl(lang, it) }

/** The small outlined label beside a message name, also used for an inbox item's kind and state. */
@Composable
internal fun OutlineTag(text: String, color: Color = Zig.muted, modifier: Modifier = Modifier) {
    Text(text, color = color, fontSize = 11.sp, modifier = modifier.border(1.dp, Zig.neutral, RoundedCornerShape(4.dp)).padding(horizontal = 4.dp))
}

@Composable
internal fun fieldColors() = OutlinedTextFieldDefaults.colors(
    focusedTextColor = Zig.text,
    unfocusedTextColor = Zig.text,
    focusedContainerColor = Zig.input,
    unfocusedContainerColor = Zig.input,
    focusedBorderColor = Zig.focus,
    unfocusedBorderColor = Zig.neutral,
    cursorColor = Zig.text,
)

/**
 * A press without a box around it: the hover ground shows behind the element while a finger is on it, at once and without a
 * ripple, and the focus line stands around it while it has the keyboard's focus. The rows of the More page, the back arrow
 * of its screens and the words of the chat's head are pressed this way.
 */
@Composable
internal fun Modifier.pressable(corner: Dp, enabled: Boolean = true, onClick: () -> Unit): Modifier {
    val source = remember { MutableInteractionSource() }
    val pressed by source.collectIsPressedAsState()
    val focused by source.collectIsFocusedAsState()
    val ring = if (focused) focusRing(Zig.focus, corner) else this
    return ring.background(if (pressed) Zig.hover else Color.Transparent, RoundedCornerShape(corner))
        .clickable(interactionSource = source, indication = null, enabled = enabled, role = Role.Button, onClick = onClick)
}

/**
 * A question or an explanation over the page. A dialog is a window of its own, so its [title] and its [text] are selected in
 * places of their own, and a long press there never reaches for the page's.
 */
@Composable
internal fun ZigDialog(
    close: () -> Unit, title: String, confirmButton: @Composable () -> Unit, dismissButton: (@Composable () -> Unit)? = null, text: @Composable () -> Unit,
) = DisableSelection {
    AlertDialog(
        onDismissRequest = close,
        title = { CopyOnSelectWindow { Text(title) } },
        text = { CopyOnSelectWindow(text) },
        confirmButton = confirmButton,
        dismissButton = dismissButton,
    )
}

/** What floats by [stand] in a window of its own. While it is [open] a press outside or Back calls [close]. */
@Composable
internal fun ZigPopup(stand: PopupPositionProvider, open: Boolean, close: () -> Unit, content: @Composable () -> Unit) =
    Popup(popupPositionProvider = stand, onDismissRequest = close, properties = PopupProperties(focusable = open)) { CopyOnSelectWindow(content) }

/** The surface every list menu over the composer shares. It floats over the messages, so it is the opaque `pop` and not the see-through `card`. */
@Composable
internal fun Modifier.zigMenuSurface(): Modifier =
    fillMaxWidth().padding(horizontal = 12.dp).heightIn(max = 280.dp).clip(RoundedCornerShape(8.dp)).background(Zig.pop)
        .border(1.dp, Zig.neutral, RoundedCornerShape(8.dp)).padding(4.dp)

@Composable
internal fun MenuRow(active: Boolean, tag: String, enabled: Boolean = true, role: Role? = null, touchTarget: Boolean = false, pick: () -> Unit, content: @Composable RowScope.() -> Unit) {
    DisableSelection {
        Row(
            Modifier.fillMaxWidth().heightIn(min = menuRowMinHeightDp(touchTarget).dp).clip(RoundedCornerShape(6.dp)).background(if (active) Zig.hover else Color.Transparent)
                .clickable(enabled = enabled, role = role, onClick = pick).padding(horizontal = 10.dp, vertical = 7.dp).semantics { selected = active }.testTag(tag),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(10.dp),
            content = content,
        )
    }
}

@Composable
internal fun RowScope.MenuRowLabels(name: String, detail: String, tag: String?) {
    Text(
        name,
        color = Zig.text,
        fontFamily = FontFamily.Monospace,
        fontSize = 13.sp,
        maxLines = 1,
        overflow = TextOverflow.Ellipsis,
        modifier = Modifier.widthIn(max = 200.dp),
    )
    Text(detail, color = Zig.muted, fontSize = 12.sp, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
    tag?.let { OutlineTag(it) }
}

internal val PROVIDER_LABELS = mapOf("anthropic-subscription" to "Claude", "chatgpt-subscription" to "GPT")

internal val DATE_TIME = DateTimeFormatter.ofPattern("M/d HH:mm").withZone(ZoneId.systemDefault())

/** The inherited text style (tracking, line height, paragraph defaults) with word-level Korean line breaking for decision prose. */
internal val DecisionParagraphStyle: TextStyle
    @Composable @ReadOnlyComposable get() = LocalTextStyle.current.merge(ZigProse)

/** A notice row with a close button; a failed-request notice also shows its time and repeat count (patch 50). */
@Composable
internal fun NoticeBar(text: String, state: UiState, dismiss: () -> Unit, modifier: Modifier = Modifier) {
    val meta = if (state.errorNotice == text && state.errorNoticeAt > 0) {
        val time = java.text.SimpleDateFormat("HH:mm:ss", java.util.Locale.KOREA).format(java.util.Date(state.errorNoticeAt))
        if (state.errorNoticeCount > 1) sx("screens.notice.repeat", "time" to time, "count" to state.errorNoticeCount.toString()) else time
    } else null
    val dismissLabel = sx("screens.notice.dismiss")
    Row(modifier.fillMaxWidth().clickable { dismiss() }.testTag("notice"), verticalAlignment = Alignment.CenterVertically) {
        Text(if (meta == null) text else "$text ($meta)", color = Zig.dangerInk, fontSize = 13.sp, modifier = Modifier.weight(1f))
        Text("✕", color = Zig.dangerInk, fontSize = 15.sp, modifier = Modifier.padding(start = 8.dp).semantics { contentDescription = dismissLabel })
    }
}
