package dev.zigmini.app.ui

import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.TextLayoutResult
import androidx.compose.ui.unit.sp

/** All question prose uses the chat renderer, including its bounded, horizontally scrolling tables. */
@Composable
internal fun QuestionMarkdown(text: String, maxLines: Int = Int.MAX_VALUE, onTextLayout: ((TextLayoutResult) -> Unit)? = null) {
    AnswerMarkdown(text, maxLines = maxLines, onTextLayout = onTextLayout)
}

/** An option description: the same Markdown, kept smaller than the option name as before. [link] as in [markdownLite]. */
@Composable
internal fun OptionMarkdown(text: String, color: Color, link: Color = Zig.botName) {
    AnswerMarkdown(text, style = AnswerTextStyle(12.sp, 17.sp, color, link))
}
