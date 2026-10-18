package dev.zigmini.app.ui

import android.os.Handler
import android.os.Looper
import android.widget.Toast
import androidx.compose.foundation.text.contextmenu.data.TextContextMenuItem
import androidx.compose.foundation.text.contextmenu.data.TextContextMenuKeys
import androidx.compose.foundation.text.contextmenu.data.TextContextMenuSession
import androidx.compose.foundation.text.contextmenu.provider.LocalTextContextMenuToolbarProvider
import androidx.compose.foundation.text.contextmenu.provider.TextContextMenuDataProvider
import androidx.compose.foundation.text.contextmenu.provider.TextContextMenuProvider
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.remember
import androidx.compose.ui.platform.LocalContext
import kotlinx.coroutines.yield

const val COPIED_TOAST = "복사했습니다"

/**
 * Message text the user can select with a long press and drag; when the selection ends it is copied and a toast says
 * so (below Android 13; newer versions show their own notice, bug 84). Compose shows the selection toolbar exactly when a selection gesture or handle drag finishes, so this toolbar
 * provider is that signal: it runs the container's own Copy item (which copies and clears the selection) instead of
 * opening the menu.
 */
@Composable
fun CopyOnSelect(content: @Composable () -> Unit) {
    val context = LocalContext.current
    val toolbar = remember(context) {
        val main = Handler(Looper.getMainLooper())
        AutoCopyToolbar { if (showsAppCopyNotice()) main.post { Toast.makeText(context, COPIED_TOAST, Toast.LENGTH_SHORT).show() } }
    }
    CompositionLocalProvider(LocalTextContextMenuToolbarProvider provides toolbar) {
        SelectionContainer { content() }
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
