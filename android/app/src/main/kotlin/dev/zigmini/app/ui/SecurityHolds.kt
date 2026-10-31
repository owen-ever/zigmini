package dev.zigmini.app.ui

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
        Text("보안검사 결과", color = Zig.text, fontSize = 16.sp, fontWeight = FontWeight.Bold)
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
                "pending" -> "선택 대기"
                "processing" -> "처리 중"
                "sent" -> "전송 확인"
                "cancelled" -> "이번 전송 취소"
                "failed" -> "전송 실패"
                else -> "전송 결과 미확인 · 다시 보내지 말고 상태를 확인하세요."
            },
            color = Zig.muted, fontSize = 13.sp,
            modifier = Modifier.testTag("security-status-${hold.displayStatus}").semantics { liveRegion = LiveRegionMode.Polite },
        )
        val reason = when (hold.errorCode) {
            "allowlist_persist_failed" -> "허용 값을 저장하지 못했습니다."
            "state_persist_failed" -> "처리 기록을 확인하지 못했습니다."
            "payload_lost" -> "보류 원문이 없어 보내지 못했습니다."
            "dispatch_failed" -> "전송을 시작하지 못했습니다."
            "dispatch_unknown" -> "전달 여부를 확인하지 못했습니다."
            "original_decision_conflict" -> "원래 질문이 변경되어 이번 답을 보내지 않았습니다."
            else -> null
        }
        reason?.let { Text(it, color = Zig.muted, fontSize = 13.sp) }
        Text(when (hold.remembered) {
            true -> "정확 값을 기억했습니다. 전송 결과와 별개입니다."
            false -> "이 처리에서 값을 기억하지 않았습니다."
            null -> "값 기억 결과는 미확인입니다."
        }, color = Zig.muted, fontSize = 13.sp, modifier = Modifier.testTag("security-remembered-${hold.remembered}"))
        if (hold.canChoose) {
            Text("승인하면 원본을 보내고 위에 표시한 정확 값 전체를 이 게이트웨이에 기억합니다. 같은 값은 다음 검사부터 허용합니다.",
                color = Zig.muted, fontSize = 13.sp)
            Text(if (hold.source == "answer") "취소는 이번 답을 제출하지 않는 선택입니다. 기존 작업을 멈추거나 원래 질문을 취소하지 않습니다. 답변 초안도 유지합니다."
                else "취소는 이번 전송만 중단하고 기존 작업은 멈추지 않습니다. 앱은 전송 접수 때 입력창을 비우며 취소해도 자동 복구하지 않습니다. 새 입력은 바꾸지 않습니다.",
                color = Zig.muted, fontSize = 13.sp)
            if (!supported || !hold.canRemember) Text("게이트웨이 업데이트와 완전한 값 확인이 필요합니다.",
                color = Zig.warn, fontSize = 13.sp, modifier = Modifier.testTag("security-update-required"))
            PillButton("보내고 기억하기", Zig.ok,
                enabled = securityCanApprove(online, supported, hold.canRemember, hold.canChoose),
                modifier = Modifier.fillMaxWidth().testTag("security-approve")) { actions.decideHeld(hold.id, true) }
            PillButton("이번 전송 취소", Zig.neutral, enabled = online,
                modifier = Modifier.fillMaxWidth().testTag("security-cancel")) { actions.decideHeld(hold.id, false) }
        }
        if (hold.displayStatus != "processing") {
            PillButton("상태 확인", Zig.neutral, enabled = online,
                modifier = Modifier.testTag("security-refresh")) { actions.reloadSecurity() }
            if (hold.terminal) PillButton("표시 숨기기", Zig.neutral,
                modifier = Modifier.testTag("security-hide")) { actions.hideSecurity(hold.id) }
        }
        if (!online) Text("연결이 끊겼습니다. 연결 후 상태를 확인하세요.", color = Zig.muted, fontSize = 13.sp)
    }
}

/** Only the connection/settings screen containing Manual opens this panel. */
@Composable
internal fun SecurityAllowedPanel(state: SecurityAllowedValues, online: Boolean, actions: AppActions, baseline: SecurityBaseline = SecurityBaseline()) {
    var removing by remember(state.revision) { mutableStateOf<String?>(null) }
    val enabled = online && !state.loading && !state.busy && state.error == null
    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(12.dp).testTag("security-allowed-panel"),
        verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Text("보안 허용 값", color = Zig.text, fontSize = 20.sp, fontWeight = FontWeight.Bold)
        PillButton("닫기", Zig.neutral, modifier = Modifier.testTag("security-allowed-close")) { actions.closeAllowedValues() }
        Text("허용 값은 이 게이트웨이에만 저장됩니다.", color = Zig.muted, fontSize = 13.sp)
        if (!online) Text("연결이 끊겼습니다.", color = Zig.muted, fontSize = 13.sp, modifier = Modifier.testTag("security-allowed-offline"))
        if (state.loading) Text("불러오는 중…", color = Zig.muted, fontSize = 13.sp, modifier = Modifier.testTag("security-allowed-loading"))
        if (state.busy) Text("삭제 결과 확인 중…", color = Zig.muted, fontSize = 13.sp, modifier = Modifier.testTag("security-allowed-busy"))
        state.error?.let { Text(it, color = Zig.errorText, fontSize = 13.sp, modifier = Modifier.testTag("security-allowed-error")) }
        PillButton("상태 확인", Zig.neutral, enabled = online && !state.busy && !state.loading,
            modifier = Modifier.testTag("security-allowed-refresh")) { actions.reloadAllowedValues() }
        if (!state.loading && state.error == null && state.values.isEmpty()) {
            Text("기억한 값이 없습니다.", color = Zig.muted, fontSize = 13.sp, modifier = Modifier.testTag("security-allowed-empty"))
        }
        for (entry in state.values) {
            Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(6.dp)).background(Zig.card).padding(12.dp)
                .testTag("security-allowed-${entry.id}"), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                SelectionContainer { Text(entry.value, color = Zig.text, fontSize = 15.sp, modifier = Modifier.testTag("security-allowed-value")) }
                Text(entry.label, color = Zig.muted, fontSize = 12.sp)
                val approved = runCatching { DATE_TIME.format(Instant.parse(entry.approvedAt)) }.getOrDefault("")
                val client = if (entry.approvedBy.client == "android") "Android 앱" else "웹"
                Text("$approved · $client", color = Zig.muted, fontSize = 12.sp,
                    modifier = Modifier.testTag("security-allowed-metadata"))
                PillButton("제거", Zig.neutral, enabled = enabled,
                    modifier = Modifier.testTag("security-allowed-remove-${entry.id}")) { removing = entry.id }
            }
        }
        if (state.values.isNotEmpty()) PillButton("전체 삭제", Zig.danger, enabled = enabled,
            modifier = Modifier.testTag("security-allowed-clear")) { removing = "" }
        removing?.let { id ->
            Text("실행 시점의 ${if (id.isEmpty()) "모든 값" else "이 값"}을 지웁니다. 다음 검사부터 다시 보류합니다. 이미 시작한 전송은 취소하지 않습니다.",
                color = Zig.warn, fontSize = 13.sp, modifier = Modifier.testTag("security-allowed-consequence"))
            PillButton("삭제 확인", Zig.danger, enabled = enabled,
                modifier = Modifier.testTag("security-allowed-confirm")) {
                removing = null
                actions.removeAllowedValue(id.takeIf { it.isNotEmpty() })
            }
            PillButton("그대로 두기", Zig.neutral, modifier = Modifier.testTag("security-allowed-keep")) { removing = null }
        }
        SecurityBaselinePanel(baseline, online, actions)
    }
}

@Composable
private fun SecurityBaselinePanel(state: SecurityBaseline, online: Boolean, actions: AppActions) {
    var removing by remember(state.revision) { mutableStateOf<String?>(null) }
    val enabled = online && !state.loading && !state.busy && state.error == null
    Column(Modifier.fillMaxWidth().testTag("security-baseline-panel"), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Text("저장소 보안 기준 용어", color = Zig.text, fontSize = 20.sp, fontWeight = FontWeight.Bold)
        Text("용어 추가는 웹 설정에서 합니다. 용어 삭제는 다음 저장소 검사부터 적용됩니다.", color = Zig.muted, fontSize = 13.sp)
        if (state.loading) Text("불러오는 중…", color = Zig.muted, fontSize = 13.sp, modifier = Modifier.testTag("security-baseline-loading"))
        if (state.busy) Text("삭제 결과 확인 중…", color = Zig.muted, fontSize = 13.sp, modifier = Modifier.testTag("security-baseline-busy"))
        state.error?.let {
            Text(it, color = Zig.errorText, fontSize = 13.sp,
                modifier = Modifier.testTag("security-baseline-error").semantics { liveRegion = LiveRegionMode.Polite })
        }
        PillButton("상태 확인", Zig.neutral, enabled = online && !state.loading && !state.busy,
            modifier = Modifier.testTag("security-baseline-refresh")) { actions.reloadSecurityBaseline() }
        if (!state.loading && state.error == null && state.terms.isEmpty()) {
            Text("등록한 기준 용어가 없습니다.", color = Zig.muted, fontSize = 13.sp, modifier = Modifier.testTag("security-baseline-empty"))
        }
        for (term in state.terms) {
            Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(6.dp)).background(Zig.card).padding(12.dp)
                .testTag("security-baseline-${term.id}"), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                SelectionContainer {
                    Text(term.value, color = Zig.text, fontSize = 15.sp, modifier = Modifier.testTag("security-baseline-value-${term.id}"))
                }
                PillButton("제거", Zig.neutral, enabled = enabled,
                    modifier = Modifier.testTag("security-baseline-remove-${term.id}")) { removing = term.id }
            }
        }
        removing?.let { id ->
            Text("이 용어를 저장소 보안 기준에서 삭제합니다.", color = Zig.warn, fontSize = 13.sp,
                modifier = Modifier.testTag("security-baseline-consequence"))
            PillButton("삭제 확인", Zig.danger, enabled = enabled, modifier = Modifier.testTag("security-baseline-confirm")) {
                removing = null
                actions.removeSecurityBaselineTerm(id)
            }
            PillButton("그대로 두기", Zig.neutral, modifier = Modifier.testTag("security-baseline-keep")) { removing = null }
        }
    }
}
