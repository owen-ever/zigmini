package dev.zigmini.app.ui

import dev.zigmini.core.strings.SecurityHoldsStrings

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.zigmini.core.SecurityAllowedValues
import dev.zigmini.core.SecurityBaseline
import dev.zigmini.core.SecurityHold
import dev.zigmini.core.securityCanApprove
import java.time.Instant

/** A line of this file that only informs: 12sp, in the quiet ink unless it warns or reports a failure. */
@Composable
private fun SecurityNote(text: String, modifier: Modifier = Modifier, color: Color = Zig.muted) {
    Text(text, color = color, fontSize = 12.sp, lineHeight = 17.sp, modifier = modifier)
}

/**
 * The same identity, disclosure and choices in chat and the existing inbox, as the card of both. [modifier] says where it
 * stands: in the chat in line with the words of an answer, in the inbox as an item of the list.
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
internal fun SecurityHoldCard(hold: SecurityHold, supported: Boolean, online: Boolean, actions: AppActions, modifier: Modifier = ChatCardPlace) {
    Column(modifier.decisionCard().testTag("security-hold-${hold.id}"), verticalArrangement = Arrangement.spacedBy(9.dp)) {
        Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Text(tr(SecurityHoldsStrings, "sec.title"), color = Zig.strong, fontSize = 15.sp, lineHeight = 22.sp, fontWeight = FontWeight.Bold)
            SecurityNote("${hold.conv} · ${hold.id}")
        }
        if (hold.occurrences.isNotEmpty()) SelectionContainer {
            Column(Modifier.cardBlock(), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                for ((index, occurrence) in hold.occurrences.withIndex()) {
                    SecurityNote("${occurrence.label} · ${occurrence.kind}")
                    Text(occurrence.canonicalValue.ifEmpty { occurrence.value }, color = Zig.text, fontFamily = FontFamily.Monospace, fontSize = 13.sp, lineHeight = 19.sp,
                        modifier = Modifier.testTag("security-value-$index"))
                }
            }
        }
        SecurityNote(
            when (hold.displayStatus) {
                "pending" -> tr(SecurityHoldsStrings, "sec.status.pending")
                "processing" -> tr(SecurityHoldsStrings, "sec.status.processing")
                "sent" -> tr(SecurityHoldsStrings, "sec.status.sent")
                "cancelled" -> tr(SecurityHoldsStrings, "sec.status.cancelled")
                "failed" -> tr(SecurityHoldsStrings, "sec.status.failed")
                else -> tr(SecurityHoldsStrings, "sec.status.unknown")
            },
            Modifier.testTag("security-status-${hold.displayStatus}").semantics { liveRegion = LiveRegionMode.Polite },
            // Only a confirmed send reads as done; its words say so too.
            if (hold.displayStatus == "sent") Zig.okInk else Zig.muted,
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
        reason?.let { SecurityNote(it) }
        SecurityNote(when (hold.remembered) {
            true -> tr(SecurityHoldsStrings, "sec.remembered.true")
            false -> tr(SecurityHoldsStrings, "sec.remembered.false")
            null -> tr(SecurityHoldsStrings, "sec.remembered.unknown")
        }, Modifier.testTag("security-remembered-${hold.remembered}"))
        if (hold.canChoose) {
            SecurityNote(tr(SecurityHoldsStrings, "sec.approve.note"))
            SecurityNote(if (hold.source == "answer") tr(SecurityHoldsStrings, "sec.cancel.answer.note")
                else tr(SecurityHoldsStrings, "sec.cancel.send.note"))
            if (!supported || !hold.canRemember) SecurityNote(tr(SecurityHoldsStrings, "sec.updateRequired"),
                Modifier.testTag("security-update-required"), Zig.warnInk)
            PillButton(tr(SecurityHoldsStrings, "sec.approve"), ButtonKind.Main,
                enabled = securityCanApprove(online, supported, hold.canRemember, hold.canChoose),
                modifier = Modifier.fillMaxWidth().testTag("security-approve")) { actions.decideHeld(hold.id, true) }
            PillButton(tr(SecurityHoldsStrings, "sec.cancel"), ButtonKind.Plain, enabled = online,
                modifier = Modifier.fillMaxWidth().testTag("security-cancel")) { actions.decideHeld(hold.id, false) }
        }
        if (hold.displayStatus != "processing") {
            FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                PillButton(tr(SecurityHoldsStrings, "sec.refresh"), ButtonKind.Plain, enabled = online,
                    modifier = Modifier.testTag("security-refresh")) { actions.reloadSecurity() }
                if (hold.terminal) PillButton(tr(SecurityHoldsStrings, "sec.hide"), ButtonKind.Plain,
                    modifier = Modifier.testTag("security-hide")) { actions.hideSecurity(hold.id) }
            }
        }
        if (!online) SecurityNote(tr(SecurityHoldsStrings, "sec.offline.long"))
    }
}

/** The name of a group of the security screen, as the groups of the More page have it. */
@Composable
private fun SecurityGroupTitle(title: String) {
    Text(
        title, color = Zig.muted, fontSize = 13.sp, lineHeight = 19.sp, fontWeight = FontWeight.ExtraBold,
        modifier = Modifier.padding(bottom = 4.dp).semantics { heading() },
    )
}

/** The line between two rows of a group. */
@Composable
private fun SecurityRowLine() {
    Box(Modifier.fillMaxWidth().height(1.dp).background(Zig.line))
}

/** A value as it was written, in the monospace of the mockup's rows; a long press selects it. */
@Composable
private fun SecurityValueText(value: String, modifier: Modifier) {
    SelectionContainer {
        Text(value, color = Zig.strong, fontFamily = FontFamily.Monospace, fontSize = 14.sp, lineHeight = 20.sp, fontWeight = FontWeight.SemiBold, modifier = modifier)
    }
}

/**
 * One row of a group: what it holds at the left and its removal at the end, which only opens the confirmation. The row is
 * as high as the mockup's (62dp), so the button keeps its 44dp.
 */
@Composable
private fun SecurityValueRow(modifier: Modifier, removeTag: String, enabled: Boolean, remove: () -> Unit, content: @Composable ColumnScope.() -> Unit) {
    Row(
        modifier.fillMaxWidth().heightIn(min = 62.dp).padding(vertical = 8.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(1.dp), content = content)
        PillButton(tr(SecurityHoldsStrings, "sec.remove"), ButtonKind.Danger, enabled = enabled, modifier = Modifier.testTag(removeTag), onClick = remove)
    }
}

/** The inline confirmation of a removal: what follows from it, the removal in the stop material, and the way out. Its tags begin with [tag]. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun SecurityRemovalConfirm(consequence: String, tag: String, enabled: Boolean, confirm: () -> Unit, keep: () -> Unit) {
    Column(Modifier.confirmBox(danger = true), verticalArrangement = Arrangement.spacedBy(10.dp)) {
        Text(consequence, color = Zig.warnInk, fontSize = 12.sp, lineHeight = 18.sp, modifier = Modifier.testTag("$tag-consequence"))
        FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            PillButton(tr(SecurityHoldsStrings, "sec.confirmDelete"), ButtonKind.Stop, enabled = enabled, modifier = Modifier.testTag("$tag-confirm"), onClick = confirm)
            PillButton(tr(SecurityHoldsStrings, "sec.keep"), ButtonKind.Plain, modifier = Modifier.testTag("$tag-keep"), onClick = keep)
        }
    }
}

/**
 * The values the user allowed and, under them, the terms of the baseline: a part of the security screen of More
 * (ui/More.kt), which scrolls it and is left by its back arrow. Each is a group as in the mockup: its name, its rows divided
 * by lines, its note, and under them what the mockup leaves out (reading again, removing all, the confirmation).
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
internal fun SecurityAllowedPanel(state: SecurityAllowedValues, online: Boolean, actions: AppActions, baseline: SecurityBaseline = SecurityBaseline()) {
    var removing by remember(state.revision) { mutableStateOf<String?>(null) }
    val enabled = online && !state.loading && !state.busy && state.error == null
    Column(Modifier.fillMaxWidth().padding(horizontal = 18.dp, vertical = 20.dp).testTag("security-allowed-panel"),
        verticalArrangement = Arrangement.spacedBy(20.dp)) {
        Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(4.dp)) {
            SecurityGroupTitle(tr(SecurityHoldsStrings, "sec.allowed.title"))
            if (!online) SecurityNote(tr(SecurityHoldsStrings, "sec.offline"), Modifier.testTag("security-allowed-offline"))
            if (state.loading) SecurityNote(tr(SecurityHoldsStrings, "sec.loading"), Modifier.testTag("security-allowed-loading"))
            if (state.busy) SecurityNote(tr(SecurityHoldsStrings, "sec.busy"), Modifier.testTag("security-allowed-busy"))
            state.error?.let { SecurityNote(it, Modifier.testTag("security-allowed-error"), Zig.dangerInk) }
            if (!state.loading && state.error == null && state.values.isEmpty()) {
                SecurityNote(tr(SecurityHoldsStrings, "sec.allowed.empty"), Modifier.testTag("security-allowed-empty"))
            }
            state.values.forEachIndexed { index, entry ->
                if (index > 0) SecurityRowLine()
                SecurityValueRow(Modifier.testTag("security-allowed-${entry.id}"), "security-allowed-remove-${entry.id}", enabled, { removing = entry.id }) {
                    SecurityValueText(entry.value, Modifier.testTag("security-allowed-value"))
                    SecurityNote(entry.label)
                    val approved = runCatching { DATE_TIME.format(Instant.parse(entry.approvedAt)) }.getOrDefault("")
                    val client = if (entry.approvedBy.client == "android") tr(SecurityHoldsStrings, "sec.client.android") else tr(SecurityHoldsStrings, "sec.client.web")
                    SecurityNote("$approved · $client", Modifier.testTag("security-allowed-metadata"))
                }
            }
            SecurityNote(tr(SecurityHoldsStrings, "sec.allowed.note"))
            FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                PillButton(tr(SecurityHoldsStrings, "sec.refresh"), ButtonKind.Plain, enabled = online && !state.busy && !state.loading,
                    modifier = Modifier.testTag("security-allowed-refresh")) { actions.reloadAllowedValues() }
                if (state.values.isNotEmpty()) PillButton(tr(SecurityHoldsStrings, "sec.clearAll"), ButtonKind.Danger, enabled = enabled,
                    modifier = Modifier.testTag("security-allowed-clear")) { removing = "" }
            }
            removing?.let { id ->
                SecurityRemovalConfirm(
                    tr(SecurityHoldsStrings, if (id.isEmpty()) "sec.allowed.consequence.all" else "sec.allowed.consequence.one"),
                    "security-allowed", enabled,
                    confirm = {
                        removing = null
                        actions.removeAllowedValue(id.takeIf { it.isNotEmpty() })
                    },
                    keep = { removing = null },
                )
            }
        }
        SecurityBaselinePanel(baseline, online, actions)
    }
}

@Composable
private fun SecurityBaselinePanel(state: SecurityBaseline, online: Boolean, actions: AppActions) {
    var removing by remember(state.revision) { mutableStateOf<String?>(null) }
    val enabled = online && !state.loading && !state.busy && state.error == null
    Column(Modifier.fillMaxWidth().testTag("security-baseline-panel"), verticalArrangement = Arrangement.spacedBy(4.dp)) {
        SecurityGroupTitle(tr(SecurityHoldsStrings, "sec.baseline.title"))
        if (state.loading) SecurityNote(tr(SecurityHoldsStrings, "sec.loading"), Modifier.testTag("security-baseline-loading"))
        if (state.busy) SecurityNote(tr(SecurityHoldsStrings, "sec.busy"), Modifier.testTag("security-baseline-busy"))
        state.error?.let {
            SecurityNote(it, Modifier.testTag("security-baseline-error").semantics { liveRegion = LiveRegionMode.Polite }, Zig.dangerInk)
        }
        if (!state.loading && state.error == null && state.terms.isEmpty()) {
            SecurityNote(tr(SecurityHoldsStrings, "sec.baseline.empty"), Modifier.testTag("security-baseline-empty"))
        }
        state.terms.forEachIndexed { index, term ->
            if (index > 0) SecurityRowLine()
            SecurityValueRow(Modifier.testTag("security-baseline-${term.id}"), "security-baseline-remove-${term.id}", enabled, { removing = term.id }) {
                SecurityValueText(term.value, Modifier.testTag("security-baseline-value-${term.id}"))
                val added = runCatching { DATE_TIME.format(Instant.parse(term.addedAt)) }.getOrNull()
                if (added != null) SecurityNote(tr(SecurityHoldsStrings, "sec.baseline.added", "time" to added))
            }
        }
        SecurityNote(tr(SecurityHoldsStrings, "sec.baseline.note"))
        PillButton(tr(SecurityHoldsStrings, "sec.refresh"), ButtonKind.Plain, enabled = online && !state.loading && !state.busy,
            modifier = Modifier.testTag("security-baseline-refresh")) { actions.reloadSecurityBaseline() }
        removing?.let { id ->
            SecurityRemovalConfirm(
                tr(SecurityHoldsStrings, "sec.baseline.consequence"), "security-baseline", enabled,
                confirm = {
                    removing = null
                    actions.removeSecurityBaselineTerm(id)
                },
                keep = { removing = null },
            )
        }
    }
}
