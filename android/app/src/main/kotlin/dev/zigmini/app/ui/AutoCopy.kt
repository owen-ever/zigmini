package dev.zigmini.app.ui

import android.os.Handler
import android.os.Looper
import android.view.View
import android.widget.Toast
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.text.contextmenu.data.TextContextMenuComponent
import androidx.compose.foundation.text.contextmenu.data.TextContextMenuData
import androidx.compose.foundation.text.contextmenu.data.TextContextMenuItem
import androidx.compose.foundation.text.contextmenu.data.TextContextMenuKeys
import androidx.compose.foundation.text.contextmenu.data.TextContextMenuSession
import androidx.compose.foundation.text.contextmenu.provider.LocalTextContextMenuToolbarProvider
import androidx.compose.foundation.text.contextmenu.provider.TextContextMenuDataProvider
import androidx.compose.foundation.text.contextmenu.provider.TextContextMenuProvider
import androidx.compose.foundation.text.selection.DisableSelection
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.remember
import androidx.compose.runtime.snapshotFlow
import androidx.compose.runtime.withFrameNanos
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.focusProperties
import androidx.compose.ui.focus.focusTarget
import androidx.compose.ui.input.InputMode
import androidx.compose.ui.node.RootForTest
import androidx.compose.ui.platform.LocalClipboard
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalInputModeManager
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.platform.LocalWindowInfo
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.semantics.getAllSemanticsNodes
import androidx.compose.ui.semantics.getOrNull
import androidx.compose.ui.text.TextRange
import dev.zigmini.core.I18n
import dev.zigmini.core.UiLanguage
import dev.zigmini.core.strings.AppStrings
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.launch
import kotlinx.coroutines.yield

/** The copy toast in [lang]; [COPIED_TOAST] is the English default. */
fun copiedToast(lang: UiLanguage): String = I18n.t(AppStrings, "app.copied", lang)

val COPIED_TOAST: String = copiedToast(UiLanguage.EN)

/**
 * Text the user can select with a long press and drag; when the selection ends it is copied and a toast says
 * so (below Android 13; newer versions show their own notice, bug 84). Compose shows the selection toolbar exactly when a selection gesture or handle drag finishes, so this toolbar
 * provider is that signal: it runs the container's own Copy item (which copies and clears the selection) instead of
 * opening the menu.
 *
 * All text of a window stands in one of these ([CopyOnSelectWindow]), so a new screen needs none. A selection takes every
 * text between its two ends by their height on the screen, also one in the next column or under a panel: a message and a [pane]
 * beside or over other text have their own. A pane is no stop for the arrow keys. What is pressed is left out with
 * `DisableSelection`, or a long press on a button would copy its name in place of pressing it.
 */
@Composable
fun CopyOnSelect(pane: Boolean = false, content: @Composable () -> Unit) {
    val fields = LocalTextContextMenuToolbarProvider.current
    val copied = rememberCopiedNotice()
    val toolbar = remember(copied) { AutoCopyToolbar(copied) }
    val input = LocalInputModeManager.current
    CompositionLocalProvider(LocalTextContextMenuToolbarProvider provides toolbar) {
        SelectionContainer(if (pane) Modifier.focusProperties { canFocus = false } else Modifier) {
            CompositionLocalProvider(LocalTextContextMenuToolbarProvider provides fields) {
                if (!pane) content()
                // A container asks for the focus as a selection begins, and drops the selection when it hears that the focus left it.
                // Compose says so to a container that takes the focus from something inside it, such as a field or the title of the
                // inbox. This box stands in between: the focus goes to it and never leaves the container.
                else Box(Modifier.focusProperties { canFocus = input.inputMode == InputMode.Touch }.focusTarget(), propagateMinConstraints = true) { content() }
            }
        }
    }
}

/**
 * [CopyOnSelect] for all of a window: the app, a dialog, a popup. In its text fields the phone's own menu opens as before, since
 * it has Paste, and what the finger selected there is copied too.
 */
@Composable
internal fun CopyOnSelectWindow(content: @Composable () -> Unit) {
    val view = LocalView.current
    val window = LocalWindowInfo.current
    val clipboard = LocalClipboard.current
    val context = LocalContext.current
    val copied = rememberCopiedNotice()
    val refused = tr(AppStrings, "app.copyFailed")
    CompositionLocalProvider(LocalTextContextMenuToolbarProvider provides null) {
        // Compose hands out the phone's own menu only inside a container. This one is there for that and has no text of its own.
        SelectionContainer(Modifier.focusProperties { canFocus = false }) {
            val phone = checkNotNull(LocalTextContextMenuToolbarProvider.current)
            val fields = remember(phone, view, window, clipboard, copied, refused) {
                FieldCopyToolbar(phone, { selectedInField(view) }, { window.isWindowFocused }) { text ->
                    if (clipboard.takes("plain text", text)) copied() else Toast.makeText(context, refused, Toast.LENGTH_SHORT).show()
                }
            }
            CompositionLocalProvider(LocalTextContextMenuToolbarProvider provides fields) { CopyOnSelect(pane = true, content = content) }
        }
    }
}

/** A field for a secret that shows as it is typed: a selection there opens the phone's menu and nothing copies it by itself. */
@Composable
internal fun SecretField(field: @Composable () -> Unit) = DisableSelection {
    CompositionLocalProvider(LocalTextContextMenuToolbarProvider provides null, content = field)
}

/** Words that are [pressed] in some states only: then they are left out of a selection, else they are text like any other. */
@Composable
internal fun PressedWords(pressed: Boolean, words: @Composable () -> Unit) = if (pressed) DisableSelection(words) else words()

@Composable
private fun rememberCopiedNotice(): () -> Unit {
    val context = LocalContext.current
    val lang = LocalUiLanguage.current
    return remember(context, lang) {
        val main = Handler(Looper.getMainLooper())
        val say: () -> Unit = { if (showsAppCopyNotice()) main.post { Toast.makeText(context, copiedToast(lang), Toast.LENGTH_SHORT).show() } }
        say
    }
}

private class AutoCopyToolbar(private val onCopied: () -> Unit) : TextContextMenuProvider {
    override suspend fun showTextContextMenu(dataProvider: TextContextMenuDataProvider) {
        // Shown from inside the selection manager's gesture callback: let it finish first. Hiding meanwhile cancels us.
        yield()
        val copy = dataProvider.data().components.firstOrNull { it.key == TextContextMenuKeys.CopyKey } as? TextContextMenuItem ?: return
        copy.onClick(NoMenu)
        onCopied()
    }

    private object NoMenu : TextContextMenuSession {
        override fun close() = Unit
    }
}

/** The [text] that is selected in the field with the semantics node [field], at [range]. */
internal data class FieldSelection(val field: Int, val range: TextRange, val text: String)

/**
 * The selection of the field that has the focus, or null without one and in a masked field. The menu is the only sign that a
 * selection in a field ended, and it does not carry the text; the semantics have it for every field.
 */
private fun selectedInField(view: View): FieldSelection? {
    val field = (view as RootForTest).semanticsOwner.getAllSemanticsNodes(mergingEnabled = false)
        .firstOrNull { it.config.getOrNull(SemanticsProperties.Focused) == true && SemanticsProperties.EditableText in it.config } ?: return null
    val range = field.config.getOrNull(SemanticsProperties.TextSelectionRange) ?: return null
    if (range.collapsed || SemanticsProperties.Password in field.config) return null
    return FieldSelection(field.id, range, field.config[SemanticsProperties.EditableText].text.substring(range.min, range.max))
}

/**
 * Which selections of a field are copied while its menu is open. The menu opens when a finger ends a selection, and the phone
 * may widen that one afterwards, to a whole address for one of its words. It also comes back with the window, when the user was
 * in another app and may have copied something there.
 */
internal class FieldCopies {
    private var last: FieldSelection? = null
    private var all = false

    /** The words to copy now that [now] is selected, or null for a selection that was copied or that "Select all" made. */
    fun shows(now: FieldSelection?): String? {
        if (now == last) return null
        last = now
        return if (all) null else now?.text
    }

    fun selectsAll() {
        all = true
    }

    /** The menu left: with a new gesture in the window, or as the window lost the focus and only the selection stayed. */
    fun closes(windowFocused: Boolean) {
        if (windowFocused) last = null
        all = false
    }
}

/** The menu of the fields: [phone] shows it, and [copy] gets what the finger [selected] while it is open. */
private class FieldCopyToolbar(
    private val phone: TextContextMenuProvider,
    private val selected: () -> FieldSelection?,
    private val windowFocused: () -> Boolean,
    private val copy: suspend (String) -> Unit,
) : TextContextMenuProvider {
    private val copies = FieldCopies()

    override suspend fun showTextContextMenu(dataProvider: TextContextMenuDataProvider) = coroutineScope {
        // The field draws the end of the gesture with the next frame, and its semantics say it then.
        withFrameNanos { }
        copySelected()
        val follow = launch { snapshotFlow { dataProvider.data() }.collect { copySelected() } }
        try {
            phone.showTextContextMenu(object : TextContextMenuDataProvider by dataProvider {
                override fun data() = TextContextMenuData(dataProvider.data().components.map(::tellsSelectAll))
            })
        } finally {
            follow.cancel()
            copies.closes(windowFocused())
        }
    }

    private suspend fun copySelected() {
        copies.shows(selected())?.let { copy(it) }
    }

    private fun tellsSelectAll(item: TextContextMenuComponent): TextContextMenuComponent =
        if (item !is TextContextMenuItem || item.key != TextContextMenuKeys.SelectAllKey) item
        else TextContextMenuItem(item.key, item.label, item.leadingIcon) {
            copies.selectsAll()
            item.onClick(this)
        }
}
