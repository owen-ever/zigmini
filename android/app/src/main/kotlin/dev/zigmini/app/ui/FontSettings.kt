package dev.zigmini.app.ui

import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.zigmini.core.GatewayFonts
import dev.zigmini.core.strings.SettingsStrings

/**
 * The default font and the gateway's own, on the language screen of the More page (ui/More.kt). The marked row is the font in
 * use. A tap on a row shows a sample under it; "Use this font" picks it for the web and every app.
 */
@Composable
internal fun FontChoice(fonts: GatewayFonts, sample: FontSample?, connected: Boolean, actions: AppActions) {
    val current = fonts.current?.id
    val title = tr(SettingsStrings, "settings.font.title")
    val names = listOf(null to tr(SettingsStrings, "settings.font.default")) + fonts.fonts.map { it.id to it.name }
    Column(Modifier.fillMaxWidth().testTag("setting-font"), verticalArrangement = Arrangement.spacedBy(4.dp)) {
        MoreGroup(title) {
            for ((id, name) in names) row {
                Column(Modifier.fillMaxWidth()) {
                    MoreChoiceRow(name, id == current, "font-${id ?: "default"}", connected) { actions.sampleFont(id) }
                    if (sample != null && sample.id == id) FontSampleBox(sample, connected, inUse = id == current, actions)
                }
            }
        }
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(4.dp)) {
            MoreHint(tr(SettingsStrings, "settings.font.summary"), Modifier.weight(1f).testTag("setting-font-summary"))
            InfoButton(title, tr(SettingsStrings, "settings.font.detail"), "setting-font", inLine = false)
        }
        MoreHint(tr(SettingsStrings, "settings.font.web"), Modifier.testTag("font-web-note"))
    }
}

@Composable
private fun FontSampleBox(sample: FontSample, connected: Boolean, inUse: Boolean, actions: AppActions) {
    Column(
        Modifier.padding(bottom = 12.dp).fillMaxWidth().border(1.dp, Zig.line, MoreFieldShape).padding(14.dp).testTag("font-sample"),
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        when {
            sample.family != null -> {
                val text = tr(SettingsStrings, "settings.font.sample")
                Text(text, color = Zig.strong, fontFamily = sample.family, fontSize = 15.sp, lineHeight = 22.sp, modifier = Modifier.testTag("font-sample-text"))
                Text(text, color = Zig.strong, fontFamily = sample.family, fontSize = 15.sp, lineHeight = 22.sp, fontWeight = FontWeight.Bold)
                if (!inUse) MoreLabelButton(
                    tr(SettingsStrings, "settings.font.use"), ButtonKind.Main, Modifier.testTag("font-use"), enabled = connected,
                ) { actions.useFont(sample.id) }
            }
            sample.failed -> {
                MoreHint(
                    tr(SettingsStrings, "settings.font.failed"), Modifier.semantics { liveRegion = LiveRegionMode.Polite }.testTag("font-failed"), Zig.dangerInk,
                )
                MoreLabelButton(tr(SettingsStrings, "settings.retry"), ButtonKind.Plain, Modifier.testTag("font-retry"), enabled = connected) { actions.sampleFont(sample.id) }
            }
            else -> MoreHint(
                tr(SettingsStrings, "settings.font.loading"), Modifier.semantics { liveRegion = LiveRegionMode.Polite }.testTag("font-loading"),
            )
        }
    }
}
