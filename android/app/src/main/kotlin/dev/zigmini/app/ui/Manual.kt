package dev.zigmini.app.ui

import dev.zigmini.core.strings.ManualUiStrings

import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.zigmini.core.ManualLang
import dev.zigmini.core.ManualView
import dev.zigmini.core.otherManualLang

/**
 * The manual's other language, at the end of the heading of its screen: a tap reads the manual in that language. It stands
 * 18dp from the edge of the screen, like the manual under it.
 */
@Composable
internal fun ManualLanguageButton(view: ManualView, onLang: (ManualLang) -> Unit) {
    val other = otherManualLang(view.lang)
    PillButton(
        if (other == ManualLang.En) tr(ManualUiStrings, "manual.lang.en") else tr(ManualUiStrings, "manual.lang.ko"), ButtonKind.Plain,
        modifier = Modifier.padding(end = 10.dp).testTag("manual-lang"), singleLine = true,
    ) { onLang(other) }
}

/** The user manual from `GET /api/manual`, under the heading of the manual screen of More (ui/More.kt); Markdown through [AnswerMarkdown]. */
@Composable
internal fun ManualPanel(view: ManualView, modifier: Modifier = Modifier) {
    Column(modifier.fillMaxSize().padding(horizontal = 18.dp).testTag("manual")) {
        val text = view.text
        if (text == null) {
            Text(
                view.message ?: tr(ManualUiStrings, "manual.loading"), color = if (view.message == null) Zig.muted else Zig.text, fontSize = 14.sp, lineHeight = 20.sp,
                modifier = Modifier.padding(vertical = 18.dp).testTag("manual-message"),
            )
            return@Column
        }
        Column(Modifier.weight(1f).fillMaxWidth().verticalScroll(rememberScrollState()).padding(vertical = 18.dp).testTag("manual-body")) {
            AnswerMarkdown(text)
        }
    }
}
