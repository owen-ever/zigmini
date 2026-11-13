package dev.zigmini.app.ui

import androidx.compose.runtime.Composable
import androidx.compose.ui.text.TextLayoutResult

/** All question prose uses the chat renderer, including its bounded, horizontally scrolling tables. */
@Composable
internal fun QuestionMarkdown(text: String, maxLines: Int = Int.MAX_VALUE, onTextLayout: ((TextLayoutResult) -> Unit)? = null) {
    AnswerMarkdown(text, maxLines = maxLines, onTextLayout = onTextLayout)
}
