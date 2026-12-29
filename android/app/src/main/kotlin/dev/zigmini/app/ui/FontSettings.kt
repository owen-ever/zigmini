package dev.zigmini.app.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.zigmini.core.GatewayFonts
import dev.zigmini.core.strings.SettingsStrings

/** The default font and the gateway's own. A tap shows a sample; "Use this font" picks it for the web and every app. */
@Composable
internal fun FontChoice(fonts: GatewayFonts, sample: FontSample?, connected: Boolean, actions: AppActions) {
    val current = fonts.current?.id
    Column(Modifier.fillMaxWidth().testTag("setting-font"), verticalArrangement = Arrangement.spacedBy(6.dp)) {
        SettingHeader(
            tr(SettingsStrings, "settings.font.title"),
            tr(SettingsStrings, "settings.font.summary"),
            tr(SettingsStrings, "settings.font.detail"),
            "setting-font",
            Modifier.fillMaxWidth(),
        )
        for ((id, name) in listOf(null to tr(SettingsStrings, "settings.font.default")) + fonts.fonts.map { it.id to it.name }) {
            val inUse = id == current
            PillButton(
                name,
                if (inUse) Zig.accent else if (sample != null && sample.id == id) Zig.neutral else Zig.input,
                enabled = connected,
                description = if (inUse) tr(SettingsStrings, "settings.font.inUse") else null,
                modifier = Modifier.fillMaxWidth().semantics { selected = inUse }.testTag("font-${id ?: "default"}"),
            ) { actions.sampleFont(id) }
        }
        if (sample != null) FontSampleBox(sample, connected, inUse = sample.id == current, actions)
        Text(tr(SettingsStrings, "settings.font.web"), color = Zig.muted, fontSize = 12.sp, lineHeight = 17.sp, modifier = Modifier.testTag("font-web-note"))
    }
}

@Composable
private fun FontSampleBox(sample: FontSample, connected: Boolean, inUse: Boolean, actions: AppActions) {
    Column(
        Modifier.fillMaxWidth().clip(RoundedCornerShape(4.dp)).background(Zig.deep).padding(8.dp).testTag("font-sample"),
        verticalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        when {
            sample.family != null -> {
                val text = tr(SettingsStrings, "settings.font.sample")
                Text(text, color = Zig.text, fontFamily = sample.family, fontSize = 15.sp, lineHeight = 22.sp, modifier = Modifier.testTag("font-sample-text"))
                Text(text, color = Zig.text, fontFamily = sample.family, fontSize = 15.sp, lineHeight = 22.sp, fontWeight = FontWeight.Bold)
                if (!inUse) PillButton(
                    tr(SettingsStrings, "settings.font.use"), Zig.accent, enabled = connected, modifier = Modifier.testTag("font-use"),
                ) { actions.useFont(sample.id) }
            }
            sample.failed -> {
                Text(
                    tr(SettingsStrings, "settings.font.failed"), color = Zig.errorText, fontSize = 12.sp, lineHeight = 17.sp,
                    modifier = Modifier.semantics { liveRegion = LiveRegionMode.Polite }.testTag("font-failed"),
                )
                PillButton(tr(SettingsStrings, "settings.retry"), Zig.input, enabled = connected, modifier = Modifier.testTag("font-retry")) { actions.sampleFont(sample.id) }
            }
            else -> Text(
                tr(SettingsStrings, "settings.font.loading"), color = Zig.muted, fontSize = 12.sp,
                modifier = Modifier.semantics { liveRegion = LiveRegionMode.Polite }.testTag("font-loading"),
            )
        }
    }
}
