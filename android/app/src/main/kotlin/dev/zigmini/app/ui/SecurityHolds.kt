package dev.zigmini.app.ui

import dev.zigmini.core.strings.SecurityHoldsStrings

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.zigmini.core.SecurityAllowedValues
import dev.zigmini.core.SecurityBaseline
import dev.zigmini.core.SecurityHold
import dev.zigmini.core.securityCanApprove
import java.time.Instant

/** The same identity, disclosure and choices in chat and the existing inbox. */
@Composable
internal fun SecurityHoldCard(hold: SecurityHold, supported: Boolean, online: Boolean, actions: AppActions) {
    Column(
        Modifier.fillMaxWidth().padding(12.dp).clip(RoundedCornerShape(6.dp)).background(Zig.card)
            .padding(12.dp).testTag("security-hold-${hold.id}"),
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        Text(tr(SecurityHoldsStrings, "sec.title"), color = Zig.text, fontSize = 16.sp, fontWeight = FontWeight.Bold)
        Text("${hold.conv} · ${hold.id}", color = Zig.muted, fontSize = 12.sp)
        if (hold.occurrences.isNotEmpty()) SelectionContainer {
            Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                for ((index, occurrence) in hold.occurrences.withIndex()) {
                    Text("${occurrence.label} · ${occurrence.kind}", color = Zig.muted, fontSize = 12.sp)
                    Text(occurrence.canonicalValue.ifEmpty { occurrence.value }, color = Zig.text, fontSize = 13.sp,
                        modifier = Modifier.testTag("security-value-$index"))
                }
            }
        }
        Text(
            when (hold.displayStatus) {
                "pending" -> tr(SecurityHoldsStrings, "sec.status.pending")
                "processing" -> tr(SecurityHoldsStrings, "sec.status.processing")
                "sent" -> tr(SecurityHoldsStrings, "sec.status.sent")
                "cancelled" -> tr(SecurityHoldsStrings, "sec.status.cancelled")
                "failed" -> tr(SecurityHoldsStrings, "sec.status.failed")
                else -> tr(SecurityHoldsStrings, "sec.status.unknown")
            },
            color = Zig.muted, fontSize = 13.sp,
            modifier = Modifier.testTag("security-status-${hold.displayStatus}").semantics { liveRegion = LiveRegionMode.Polite },
        )
        val reason = when (hold.errorCode) {
            "allowlist_persist_failed" -> tr(SecurityHoldsStrings, "sec.reason.allowlist_persist_failed")
            "state_persist_failed" -> tr(SecurityHoldsStrings, "sec.reason.state_persist_failed")
            "payload_lost" -> tr(SecurityHoldsStrings, "sec.reason.payload_lost")
            "dispatch_failed" -> tr(SecurityHoldsStrings, "sec.reason.dispatch_failed")
            "dispatch_unknown" -> tr(SecurityHoldsStrings, "sec.reason.dispatch_unknown")
            "original_decision_conflict" -> tr(SecurityHoldsStrings, "sec.reason.original_decision_conflict")
            else -> null
        }
        reason?.let { Text(it, color = Zig.muted, fontSize = 13.sp) }
        Text(when (hold.remembered) {
            true -> tr(SecurityHoldsStrings, "sec.remembered.true")
            false -> tr(SecurityHoldsStrings, "sec.remembered.false")
            null -> tr(SecurityHoldsStrings, "sec.remembered.unknown")
        }, color = Zig.muted, fontSize = 13.sp, modifier = Modifier.testTag("security-remembered-${hold.remembered}"))
        if (hold.canChoose) {
            Text(tr(SecurityHoldsStrings, "sec.approve.note"),
                color = Zig.muted, fontSize = 13.sp)
            Text(if (hold.source == "answer") tr(SecurityHoldsStrings, "sec.cancel.answer.note")
                else tr(SecurityHoldsStrings, "sec.cancel.send.note"),
                color = Zig.muted, fontSize = 13.sp)
            if (!supported || !hold.canRemember) Text(tr(SecurityHoldsStrings, "sec.updateRequired"),
                color = Zig.warn, fontSize = 13.sp, modifier = Modifier.testTag("security-update-required"))
            PillButton(tr(SecurityHoldsStrings, "sec.approve"), Zig.ok,
                enabled = securityCanApprove(online, supported, hold.canRemember, hold.canChoose),
                modifier = Modifier.fillMaxWidth().testTag("security-approve")) { actions.decideHeld(hold.id, true) }
            PillButton(tr(SecurityHoldsStrings, "sec.cancel"), Zig.neutral, enabled = online,
                modifier = Modifier.fillMaxWidth().testTag("security-cancel")) { actions.decideHeld(hold.id, false) }
        }
        if (hold.displayStatus != "processing") {
            PillButton(tr(SecurityHoldsStrings, "sec.refresh"), Zig.neutral, enabled = online,
                modifier = Modifier.testTag("security-refresh")) { actions.reloadSecurity() }
            if (hold.terminal) PillButton(tr(SecurityHoldsStrings, "sec.hide"), Zig.neutral,
                modifier = Modifier.testTag("security-hide")) { actions.hideSecurity(hold.id) }
        }
        if (!online) Text(tr(SecurityHoldsStrings, "sec.offline.long"), color = Zig.muted, fontSize = 13.sp)
    }
}

/** Only the connection/settings screen containing Manual opens this panel. */
@Composable
internal fun SecurityAllowedPanel(state: SecurityAllowedValues, online: Boolean, actions: AppActions, baseline: SecurityBaseline = SecurityBaseline()) {
    var removing by remember(state.revision) { mutableStateOf<String?>(null) }
    val enabled = online && !state.loading && !state.busy && state.error == null
    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(12.dp).testTag("security-allowed-panel"),
        verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Text(tr(SecurityHoldsStrings, "sec.allowed.title"), color = Zig.text, fontSize = 20.sp, fontWeight = FontWeight.Bold)
        PillButton(tr(SecurityHoldsStrings, "sec.close"), Zig.neutral, modifier = Modifier.testTag("security-allowed-close")) { actions.closeAllowedValues() }
        Text(tr(SecurityHoldsStrings, "sec.allowed.note"), color = Zig.muted, fontSize = 13.sp)
        if (!online) Text(tr(SecurityHoldsStrings, "sec.offline"), color = Zig.muted, fontSize = 13.sp, modifier = Modifier.testTag("security-allowed-offline"))
        if (state.loading) Text(tr(SecurityHoldsStrings, "sec.loading"), color = Zig.muted, fontSize = 13.sp, modifier = Modifier.testTag("security-allowed-loading"))
        if (state.busy) Text(tr(SecurityHoldsStrings, "sec.busy"), color = Zig.muted, fontSize = 13.sp, modifier = Modifier.testTag("security-allowed-busy"))
        state.error?.let { Text(it, color = Zig.errorText, fontSize = 13.sp, modifier = Modifier.testTag("security-allowed-error")) }
        PillButton(tr(SecurityHoldsStrings, "sec.refresh"), Zig.neutral, enabled = online && !state.busy && !state.loading,
            modifier = Modifier.testTag("security-allowed-refresh")) { actions.reloadAllowedValues() }
        if (!state.loading && state.error == null && state.values.isEmpty()) {
            Text(tr(SecurityHoldsStrings, "sec.allowed.empty"), color = Zig.muted, fontSize = 13.sp, modifier = Modifier.testTag("security-allowed-empty"))
        }
        for (entry in state.values) {
            Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(6.dp)).background(Zig.card).padding(12.dp)
                .testTag("security-allowed-${entry.id}"), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                SelectionContainer { Text(entry.value, color = Zig.text, fontSize = 15.sp, modifier = Modifier.testTag("security-allowed-value")) }
                Text(entry.label, color = Zig.muted, fontSize = 12.sp)
                val approved = runCatching { DATE_TIME.format(Instant.parse(entry.approvedAt)) }.getOrDefault("")
                val client = if (entry.approvedBy.client == "android") tr(SecurityHoldsStrings, "sec.client.android") else tr(SecurityHoldsStrings, "sec.client.web")
                Text("$approved · $client", color = Zig.muted, fontSize = 12.sp,
                    modifier = Modifier.testTag("security-allowed-metadata"))
                PillButton(tr(SecurityHoldsStrings, "sec.remove"), Zig.neutral, enabled = enabled,
                    modifier = Modifier.testTag("security-allowed-remove-${entry.id}")) { removing = entry.id }
            }
        }
        if (state.values.isNotEmpty()) PillButton(tr(SecurityHoldsStrings, "sec.clearAll"), Zig.danger, enabled = enabled,
            modifier = Modifier.testTag("security-allowed-clear")) { removing = "" }
        removing?.let { id ->
            Text(tr(SecurityHoldsStrings, if (id.isEmpty()) "sec.allowed.consequence.all" else "sec.allowed.consequence.one"),
                color = Zig.warn, fontSize = 13.sp, modifier = Modifier.testTag("security-allowed-consequence"))
            PillButton(tr(SecurityHoldsStrings, "sec.confirmDelete"), Zig.danger, enabled = enabled,
                modifier = Modifier.testTag("security-allowed-confirm")) {
                removing = null
                actions.removeAllowedValue(id.takeIf { it.isNotEmpty() })
            }
            PillButton(tr(SecurityHoldsStrings, "sec.keep"), Zig.neutral, modifier = Modifier.testTag("security-allowed-keep")) { removing = null }
        }
        SecurityBaselinePanel(baseline, online, actions)
    }
}

@Composable
private fun SecurityBaselinePanel(state: SecurityBaseline, online: Boolean, actions: AppActions) {
    var removing by remember(state.revision) { mutableStateOf<String?>(null) }
    val enabled = online && !state.loading && !state.busy && state.error == null
    Column(Modifier.fillMaxWidth().testTag("security-baseline-panel"), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Text(tr(SecurityHoldsStrings, "sec.baseline.title"), color = Zig.text, fontSize = 20.sp, fontWeight = FontWeight.Bold)
        Text(tr(SecurityHoldsStrings, "sec.baseline.note"), color = Zig.muted, fontSize = 13.sp)
        if (state.loading) Text(tr(SecurityHoldsStrings, "sec.loading"), color = Zig.muted, fontSize = 13.sp, modifier = Modifier.testTag("security-baseline-loading"))
        if (state.busy) Text(tr(SecurityHoldsStrings, "sec.busy"), color = Zig.muted, fontSize = 13.sp, modifier = Modifier.testTag("security-baseline-busy"))
        state.error?.let {
            Text(it, color = Zig.errorText, fontSize = 13.sp,
                modifier = Modifier.testTag("security-baseline-error").semantics { liveRegion = LiveRegionMode.Polite })
        }
        PillButton(tr(SecurityHoldsStrings, "sec.refresh"), Zig.neutral, enabled = online && !state.loading && !state.busy,
            modifier = Modifier.testTag("security-baseline-refresh")) { actions.reloadSecurityBaseline() }
        if (!state.loading && state.error == null && state.terms.isEmpty()) {
            Text(tr(SecurityHoldsStrings, "sec.baseline.empty"), color = Zig.muted, fontSize = 13.sp, modifier = Modifier.testTag("security-baseline-empty"))
        }
        for (term in state.terms) {
            Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(6.dp)).background(Zig.card).padding(12.dp)
                .testTag("security-baseline-${term.id}"), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                SelectionContainer {
                    Text(term.value, color = Zig.text, fontSize = 15.sp, modifier = Modifier.testTag("security-baseline-value-${term.id}"))
                }
                PillButton(tr(SecurityHoldsStrings, "sec.remove"), Zig.neutral, enabled = enabled,
                    modifier = Modifier.testTag("security-baseline-remove-${term.id}")) { removing = term.id }
            }
        }
        removing?.let { id ->
            Text(tr(SecurityHoldsStrings, "sec.baseline.consequence"), color = Zig.warn, fontSize = 13.sp,
                modifier = Modifier.testTag("security-baseline-consequence"))
            PillButton(tr(SecurityHoldsStrings, "sec.confirmDelete"), Zig.danger, enabled = enabled, modifier = Modifier.testTag("security-baseline-confirm")) {
                removing = null
                actions.removeSecurityBaselineTerm(id)
            }
            PillButton(tr(SecurityHoldsStrings, "sec.keep"), Zig.neutral, modifier = Modifier.testTag("security-baseline-keep")) { removing = null }
        }
    }
}
