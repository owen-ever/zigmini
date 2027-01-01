package dev.zigmini.app.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.sizeIn
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.text.selection.DisableSelection
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

/**
 * What is in use, in one row without a box around it: its dot, its [name], its [state] and an arrow. A press opens the list
 * of [choices], which gets what closes it; a press beside the list and Back close it too. The model in the head of the chat
 * and the gateway of the work page are chosen here. Where the room is short the name is cut, never the state. A list that
 * is higher than [listHeight], or than the screen, scrolls in itself. The list opens at the start of the place that
 * [modifier] gives the row, and the row stands in the middle of that place. Without a [dot] it is the quieter choice that
 * belongs to the one before it. [spoken] is what a screen reader says where the name alone does not tell what it is.
 */
@Composable
internal fun Picker(
    name: String,
    dot: Color?,
    tag: String,
    modifier: Modifier = Modifier,
    state: String? = null,
    spoken: String? = null,
    enabled: Boolean = true,
    listHeight: Dp = Dp.Unspecified,
    choices: @Composable ColumnScope.(close: () -> Unit) -> Unit,
) {
    var open by remember { mutableStateOf(false) }
    // The list is a window of its own. Words that could be selected there would count as words of the page behind it.
    DisableSelection {
        Box(modifier, contentAlignment = Alignment.Center) {
            Row(
                // The outer role wins over the button of the press: a screen reader hears that this opens a list.
                Modifier.sizeIn(minWidth = 44.dp, minHeight = 44.dp).semantics {
                    role = Role.DropdownList
                    if (spoken != null) contentDescription = spoken
                }.pressable(HEADER_PRESS_CORNER, enabled = enabled) { open = true }.testTag(tag),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(if (dot != null) 8.dp else 3.dp),
            ) {
                if (dot != null) Box(Modifier.size(7.dp).clip(CircleShape).background(dot))
                Text(
                    name, color = if (dot != null) Zig.text else Zig.muted, fontSize = if (dot != null) 13.sp else 12.sp, lineHeight = 19.sp, fontWeight = FontWeight.SemiBold, maxLines = 1, overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.weight(1f, fill = false),
                )
                if (state != null) Text(state, color = Zig.muted, fontSize = 12.sp, lineHeight = 19.sp, maxLines = 1)
                Icon(ZigIcons.ChevronDown, contentDescription = null, tint = Zig.icon, modifier = Modifier.size(14.dp))
            }
            DropdownMenu(expanded = open, onDismissRequest = { open = false }, modifier = Modifier.heightIn(max = listHeight)) { choices { open = false } }
        }
    }
}
