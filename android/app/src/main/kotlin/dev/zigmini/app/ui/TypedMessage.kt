package dev.zigmini.app.ui

import android.content.ClipData
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.remember
import androidx.compose.ui.platform.ClipEntry
import androidx.compose.ui.platform.Clipboard
import androidx.compose.ui.platform.LocalClipboard

/** The words my bubble shows for [text], one entry for each text on the screen, from the top. A picture and a diagram have none of the user's words. */
private fun typedWords(text: String): List<String> = markdownBlocks(text, copyable = true, typed = true).flatMap(::wordsOf)

// Only the words count here, so any palette does.
private fun wordsOf(block: MarkdownBlock): List<String> = when (block) {
    is MarkdownBlock.Text -> listOf(if (block.asTyped) block.text else markdownLite(block.text, ZigColors.Light, typed = true).text)
    is MarkdownBlock.Code -> listOf(block.text)
    is MarkdownBlock.Quote -> listOf(markdownLite(block.text, ZigColors.Light, typed = true).text)
    is MarkdownBlock.Table -> (block.header + block.rows.flatten()).map { typedInline(it, ZigColors.Light).text }
    is MarkdownBlock.Picture, is MarkdownBlock.Diagram, is MarkdownBlock.DiagramInvalid -> emptyList()
}

private fun letters(text: String): String = text.filterNot(Char::isWhitespace)

/**
 * Whether [selected] has all the words my bubble shows for [typed], in their order. The spaces do not count: a selection over
 * several texts of the screen has no line breaks between them.
 */
internal fun selectsAllOf(typed: String, selected: String): Boolean {
    val words = typedWords(typed).map(::letters).filter { it.isNotEmpty() }
    val chosen = letters(selected)
    var from = 0
    for (word in words) {
        val at = chosen.indexOf(word, from)
        if (at < 0) return false
        from = at + word.length
    }
    return words.isNotEmpty()
}

/**
 * [CopyOnSelect] for my own message, whose marks do not show: a selection of all its words copies the text as the user typed it,
 * and a part copies the words of that part. The copy buttons inside keep the plain clipboard.
 */
@Composable
internal fun CopyTyped(typed: String, content: @Composable () -> Unit) {
    val plain = LocalClipboard.current
    val whole = remember(plain, typed) { TypedClipboard(plain, typed) }
    CompositionLocalProvider(LocalClipboard provides whole) {
        CopyOnSelect { CompositionLocalProvider(LocalClipboard provides plain, content = content) }
    }
}

private class TypedClipboard(private val plain: Clipboard, private val typed: String) : Clipboard by plain {
    override suspend fun setClipEntry(clipEntry: ClipEntry?) {
        val selected = clipEntry?.clipData?.getItemAt(0)?.text
        val all = selected != null && selectsAllOf(typed, selected.toString())
        plain.setClipEntry(if (all) ClipEntry(ClipData.newPlainText("message", typed)) else clipEntry)
    }
}
