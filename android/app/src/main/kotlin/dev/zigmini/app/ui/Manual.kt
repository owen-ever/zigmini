package dev.zigmini.app.ui

import dev.zigmini.core.strings.ManualUiStrings

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.zigmini.core.ManualLang
import dev.zigmini.core.ManualView
import dev.zigmini.core.otherManualLang

/** The user manual from `GET /api/manual`, shown in place of the connection screen; Markdown through [AnswerMarkdown]. */
@Composable
internal fun ManualPanel(view: ManualView, modifier: Modifier = Modifier, onLang: (ManualLang) -> Unit = {}, onClose: () -> Unit = {}) {
    val other = otherManualLang(view.lang)
    Column(modifier.fillMaxWidth().background(Zig.bg).padding(horizontal = 12.dp).testTag("manual")) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(4.dp)) {
            Text(tr(ManualUiStrings, "manual.title"), color = Zig.text, fontSize = 14.sp, fontWeight = FontWeight.SemiBold, modifier = Modifier.weight(1f).semantics { heading() })
            TextButton(onClick = { onLang(other) }, modifier = Modifier.testTag("manual-lang")) { Text(if (other == ManualLang.En) tr(ManualUiStrings, "manual.lang.en") else tr(ManualUiStrings, "manual.lang.ko")) }
            TextButton(onClick = onClose, modifier = Modifier.testTag("manual-close")) { Text(tr(ManualUiStrings, "manual.close")) }
        }
        val text = view.text
        if (text == null) {
            Text(view.message ?: tr(ManualUiStrings, "manual.loading"), color = if (view.message == null) Zig.muted else Zig.text, fontSize = 14.sp,
                modifier = Modifier.padding(vertical = 8.dp).testTag("manual-message"))
            return@Column
        }
        Column(Modifier.weight(1f).fillMaxWidth().verticalScroll(rememberScrollState()).padding(bottom = 12.dp).testTag("manual-body")) {
            AnswerMarkdown(text)
        }
    }
}
