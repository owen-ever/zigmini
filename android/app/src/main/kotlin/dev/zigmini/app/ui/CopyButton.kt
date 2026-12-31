package dev.zigmini.app.ui

import android.content.ClipData
import android.util.Log
import android.widget.Toast
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.selection.DisableSelection
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.ClipEntry
import androidx.compose.ui.platform.LocalClipboard
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.zigmini.core.strings.AppStrings
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch

private val BUTTON_SHAPE = RoundedCornerShape(8.dp)
private val CODE_SHAPE = RoundedCornerShape(8.dp)

/**
 * The outlined button that puts [text] on the clipboard: a work's ID, a code block or a quote. [action] is what TalkBack says a
 * tap does, [clipName] names the text for Android. The app says [copied] only where Android does not (bug 84). A copy that
 * Android refuses, such as a text over its size limit, is always said.
 */
@Composable
internal fun CopyButton(
    label: String, action: String, clipName: String, text: String, copied: String,
    modifier: Modifier = Modifier, enabled: Boolean = true,
) {
    val clipboard = LocalClipboard.current
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val refused = tr(AppStrings, "app.copyFailed")
    Text(
        label,
        color = Zig.text,
        fontSize = 12.sp,
        fontWeight = FontWeight.SemiBold,
        lineHeight = 16.sp,
        modifier = modifier.clip(BUTTON_SHAPE).border(1.dp, Zig.neutral, BUTTON_SHAPE)
            .clickable(enabled = enabled, onClickLabel = action, role = Role.Button) {
                scope.launch {
                    val notice = try {
                        clipboard.setClipEntry(ClipEntry(ClipData.newPlainText(clipName, text)))
                        copied.takeIf { showsAppCopyNotice() }
                    } catch (e: CancellationException) {
                        throw e
                    } catch (e: RuntimeException) {
                        Log.w("CopyButton", "Android refused the copy", e)
                        refused
                    }
                    if (notice != null) Toast.makeText(context, notice, Toast.LENGTH_SHORT).show()
                }
            }
            .padding(horizontal = 10.dp, vertical = 2.dp),
    )
}

/**
 * DESIGN.md 5, Copy buttons of an answer: a code block on `deep` with its button. [ready] as in [CopyableBlock]. [inBubble]: in my
 * own message the box is as wide as its code at most, and a long line scrolls sideways in it instead of wrapping.
 */
@Composable
internal fun AnswerCode(text: String, ready: Boolean, inBubble: Boolean = false) {
    val lines = if (inBubble) Modifier.horizontalScroll(rememberScrollState()) else Modifier.fillMaxWidth()
    Column((if (inBubble) Modifier else Modifier.fillMaxWidth()).padding(vertical = 6.dp).clip(CODE_SHAPE).background(Zig.deep).padding(8.dp)) {
        CopyableBlock(text, tr(AppStrings, "app.copyCode"), "md-copy-code", ready) {
            LinkedText(
                remember(text) { buildAnnotatedString { withStyle(SpanStyle(fontFamily = FontFamily.Monospace)) { append(text) } } },
                color = Zig.text, fontSize = 15.sp, lineHeight = 22.sp, modifier = Modifier.testTag("md-code").then(lines),
            )
        }
    }
}

/** DESIGN.md 5, Copy buttons of an answer: a quote, drawn by [content], with its button. [ready] as in [CopyableBlock], [inBubble] as in [AnswerCode]. */
@Composable
internal fun AnswerQuote(text: String, ready: Boolean, inBubble: Boolean = false, content: @Composable () -> Unit) {
    Column((if (inBubble) Modifier else Modifier.fillMaxWidth()).padding(vertical = 6.dp)) {
        CopyableBlock(text, tr(AppStrings, "app.copyQuote"), "md-copy-quote", ready, content)
    }
}

/**
 * [content] and in a low row under it, at its start, the button that copies [text]. There it takes no width from the text, covers
 * none and stays clear of the scroll buttons that float over the end of the chat; Compose takes a touch on 48dp around it. Until
 * the block is [ready] the button keeps its place unseen, so nothing moves when it comes. Its word is never part of a selection.
 */
@Composable
private fun CopyableBlock(text: String, action: String, tag: String, ready: Boolean, content: @Composable () -> Unit) {
    content()
    if (text.isBlank()) return
    val unseen = if (ready) Modifier else Modifier.alpha(0f).clearAndSetSemantics { }
    DisableSelection {
        CopyButton(
            tr(AppStrings, "app.copy"), action, action, text, copiedToast(LocalUiLanguage.current),
            modifier = Modifier.padding(top = 4.dp).then(unseen).testTag(tag), enabled = ready,
        )
    }
}
