package dev.zigmini.app.ui

import androidx.compose.material3.ProvideTextStyle
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.TextLayoutResult
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.sp

/** All question prose uses the chat renderer, including its bounded, horizontally scrolling tables. */
@Composable
internal fun QuestionMarkdown(text: String, maxLines: Int = Int.MAX_VALUE, onTextLayout: ((TextLayoutResult) -> Unit)? = null) {
    AnswerMarkdown(text, maxLines = maxLines, onTextLayout = onTextLayout)
}

/**
 * The question itself, the largest words of its card: the same renderer in the size, the ink and the weight of the web's
 * `.approval-qtitle`. It is a function of its own because QuestionMarkdownMutationTest calls [QuestionMarkdown] by its
 * exact parameters.
 */
@Composable
internal fun QuestionTitleMarkdown(text: String) {
    ProvideTextStyle(TextStyle(fontWeight = FontWeight.ExtraBold, letterSpacing = (-0.3).sp)) {
        AnswerMarkdown(text, style = AnswerTextStyle(16.sp, 24.sp, Zig.strong))
    }
}

/** An option description: the same Markdown, kept smaller than the option name as before. [link] as in [markdownLite]. */
@Composable
internal fun OptionMarkdown(text: String, color: Color, link: Color = Zig.accentInk) {
    AnswerMarkdown(text, style = AnswerTextStyle(12.sp, 17.sp, color, link))
}
