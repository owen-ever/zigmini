package dev.zigmini.app.ui

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Checkbox
import androidx.compose.material3.LocalTextStyle
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.CollectionInfo
import androidx.compose.ui.semantics.collectionInfo
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.zigmini.app.UiState
import dev.zigmini.core.HostEntry
import dev.zigmini.core.MessageDocument
import dev.zigmini.core.SENT_ACTIVE
import dev.zigmini.core.SENT_REVOKED
import dev.zigmini.core.SENT_REVOKING
import dev.zigmini.core.SENT_UNAVAILABLE
import dev.zigmini.core.UiLanguage

@Composable
internal fun hostLabel(en: String, ko: String): String = if (LocalUiLanguage.current == UiLanguage.KO) ko else en

@Composable
private fun hostStateLabel(value: String): String = when (value) {
    "snapshotting" -> hostLabel("Selecting", "선택 중")
    "sealed" -> hostLabel("Original saved", "원본 사본 보존됨")
    "preparing", "pending" -> hostLabel("Preparing", "준비 중")
    "ready" -> hostLabel("Ready", "준비 완료")
    "bound" -> hostLabel("Sent", "전송됨")
    "error" -> hostLabel("Failed", "실패")
    "discarded" -> hostLabel("Discarded", "첨부 취소됨")
    "revoked" -> hostLabel("Unavailable", "접근 회수됨")
    "encoding_required" -> hostLabel("Choose encoding", "문자 인코딩 선택 필요")
    "text" -> hostLabel("Text", "텍스트")
    "pages" -> hostLabel("Page images", "페이지 이미지")
    "ocr" -> hostLabel("OCR text", "OCR 텍스트")
    "native-document" -> hostLabel("Document input", "문서 입력")
    else -> value
}

internal const val HOST_ROW_FOLDER = "folder"

/** File rows keep the approved 48dp touch height; other menu rows stay as tall as their text. */
internal fun menuRowMinHeightDp(touchTarget: Boolean): Int = if (touchTarget) 48 else 0

internal fun hostRowDetail(entry: HostEntry): String =
    listOfNotNull(entry.relativeDisplay.takeIf { it != entry.name }, entry.size?.let { "$it B" }, entry.reason).joinToString(" · ")

internal fun hostRowKind(entry: HostEntry): String? = when (entry.kind) {
    "directory" -> HOST_ROW_FOLDER
    "file" -> entry.name.substringAfterLast('.', "").uppercase().takeIf { it.isNotEmpty() }
    else -> null
}

@Composable
internal fun HostFileSheet(
    state: UiState, actions: AppActions, activeToken: String?, pick: (HostEntry) -> Unit,
    close: () -> Unit, modifier: Modifier = Modifier,
) {
    val draft = state.hostDraft ?: return
    val list = rememberLazyListState()
    val hiddenLabel = hostLabel("Show hidden files", "숨김 파일 표시")
    LaunchedEffect(activeToken, draft.listing.entries) {
        val index = draft.listing.entries.indexOfFirst { it.entryToken == activeToken }
        if (index >= 0) list.scrollToItem(index)
    }
    BackHandler(onBack = close)
    Column(modifier.zigMenuSurface().testTag("host-sheet"),
        verticalArrangement = Arrangement.spacedBy(4.dp)) {
        Row(Modifier.fillMaxWidth().padding(start = 10.dp), horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
            Text(hostLabel("Files on this gateway Mac", "현재 게이트웨이 Mac 파일"), color = Zig.muted, fontSize = 12.sp,
                modifier = Modifier.weight(1f).semantics { heading() })
            PillButton(hostLabel("Close", "닫기"), Zig.neutral, modifier = Modifier.testTag("host-close"), onClick = close)
        }
        Row(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
            draft.picker?.rootEntries?.forEach { entry ->
                PillButton(entry.name, Zig.neutral, enabled = !draft.busy, modifier = Modifier.testTag("host-root")) {
                    actions.listHostFiles(entry.entryToken, "", null, false)
                }
            }
            draft.listing.parentToken?.let { parent ->
                PillButton(hostLabel("Parent", "상위 폴더"), Zig.neutral, enabled = !draft.busy, modifier = Modifier.testTag("host-parent")) {
                    actions.listHostFiles(parent, "", null, false)
                }
            }
        }
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
            OutlinedTextField(draft.query, { actions.listHostFiles(null, it, null, false) },
                label = { Text(hostLabel("Search this directory", "현재 폴더 검색"), fontSize = 12.sp) },
                singleLine = true, colors = fieldColors(), textStyle = LocalTextStyle.current.copy(fontSize = 13.sp),
                modifier = Modifier.weight(1f).testTag("host-query"))
            Checkbox(draft.showHidden, { actions.listHostFiles(null, draft.query, it, false) },
                modifier = Modifier.testTag("host-hidden").semantics { contentDescription = hiddenLabel })
            Text(hiddenLabel, color = Zig.muted, fontSize = 12.sp)
        }
        if (draft.busy) Text(hostLabel("Loading or selecting...", "불러오거나 선택 중입니다."), color = Zig.muted,
            modifier = Modifier.semantics { liveRegion = LiveRegionMode.Polite }.testTag("host-loading"))
        draft.error?.let { error ->
            Text(error, color = Zig.errorText, modifier = Modifier.semantics { liveRegion = LiveRegionMode.Polite }.testTag("host-error"))
            PillButton(hostLabel("Retry", "다시 시도"), Zig.neutral, enabled = !draft.busy) {
                actions.listHostFiles(null, draft.query, null, false)
            }
        }
        LazyColumn(Modifier.weight(1f, fill = false).testTag("host-list").semantics {
            collectionInfo = CollectionInfo(draft.listing.entries.size, 1)
        }, state = list) {
            items(draft.listing.entries, key = { it.entryToken }) { entry ->
                MenuRow(entry.entryToken == activeToken, "host-entry-${entry.entryToken}", enabled = entry.selectable && !draft.busy, role = Role.Button, touchTarget = true, pick = { pick(entry) }) {
                    MenuRowLabels(entry.name, hostRowDetail(entry), hostRowKind(entry)?.let { if (it == HOST_ROW_FOLDER) hostLabel("Folder", "폴더") else it })
                }
            }
        }
        if (!draft.busy && draft.listing.entries.isEmpty()) Text(hostLabel("No matching files", "일치하는 파일이 없습니다."),
            color = Zig.muted, modifier = Modifier.testTag("host-empty"))
        draft.listing.nextCursor?.let {
            PillButton(hostLabel("More", "더 보기"), Zig.neutral, enabled = !draft.busy, modifier = Modifier.testTag("host-more")) {
                actions.listHostFiles(null, draft.query, null, true)
            }
        }
    }
}

@Composable
internal fun HostDocumentChips(state: UiState, actions: AppActions) {
    val draft = state.hostDraft ?: return
    val locked = draft.busy || draft.submission != null
    var encodingFor by remember(draft.draftId) { mutableStateOf<String?>(null) }
    Column(Modifier.heightIn(max = 192.dp).verticalScroll(rememberScrollState()).testTag("host-chips")) {
        draft.documents.forEach { document ->
            Column(Modifier.fillMaxWidth().padding(4.dp).background(Zig.card).testTag("host-chip-${document.id}")) {
                Text("${document.name} · ${document.format} · ${document.bytes} B", color = Zig.text)
                val stage = hostStateLabel(document.state)
                val preparation = hostStateLabel(document.preparation.state)
                val route = document.readMode?.let { hostStateLabel(it) }
                Text(listOfNotNull(stage, preparation, route, document.error).distinct().joinToString(" · "),
                    color = if (document.error == null) Zig.muted else Zig.errorText,
                    modifier = Modifier.semantics { liveRegion = LiveRegionMode.Polite }.testTag("host-status-${document.id}"))
                Row(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                    val remove = hostLabel("Remove ${document.name}", "${document.name} 첨부 제거")
                    PillButton(hostLabel("Remove", "제거"), Zig.neutral, enabled = !locked,
                        modifier = Modifier.semantics { contentDescription = remove }.testTag("host-remove-${document.id}")) {
                        actions.removeHostDocument(document.id)
                    }
                    if (document.state !in setOf("bound", "discarded", "revoked")) {
                        PillButton(hostLabel("Encoding", "문자 인코딩"), Zig.neutral, enabled = !locked,
                            modifier = Modifier.testTag("host-encoding-${document.id}")) { encodingFor = if (encodingFor == document.id) null else document.id }
                    }
                    if (document.state !in setOf("bound", "discarded", "revoked") &&
                        (encodingFor == document.id || document.preparation.state == "encoding_required")) {
                        val choices = draft.preparationOperation?.takeIf { it.id == document.id }?.let { listOf(it.encoding) }
                            ?: listOf("utf-8", "utf-16le", "utf-16be", "euc-kr", "cp949")
                        // Separate rows keep long encoding names usable at phone widths.
                        Column {
                            choices.forEach { encoding ->
                                PillButton(encoding, Zig.neutral, enabled = !locked,
                                    modifier = Modifier.testTag("host-encoding-${document.id}-$encoding")) {
                                    actions.prepareHostDocument(document.id, encoding)
                                }
                            }
                        }
                    }
                }
            }
        }
        if (draft.operations.any { it.attachmentId == null }) {
            Text(hostLabel("Selection outcome pending. Retry the same file in the picker.", "선택 결과를 확인하지 못했습니다. 선택 창에서 같은 파일로 다시 시도해 주세요."),
                color = Zig.warn, modifier = Modifier.testTag("host-selection-pending"))
            draft.operations.filter { it.attachmentId == null }.forEach { operation ->
                PillButton(hostLabel("Retry selection", "같은 선택 다시 시도"), Zig.neutral,
                    enabled = !locked && state.hostSupported, modifier = Modifier.testTag("host-retry-selection-${operation.operationId}")) {
                    actions.retryHostSelection(operation.entryToken)
                }
            }
        }
        draft.submission?.let {
            PillButton(hostLabel("Retry this exact submission", "같은 전송 다시 시도"), Zig.neutral,
                enabled = state.hostSupported && !draft.busy, modifier = Modifier.testTag("host-retry-submission")) { actions.retryHostSubmission() }
        }
        draft.error?.let {
            Text(it, color = Zig.errorText, modifier = Modifier.testTag("host-draft-error"))
            if (draft.documents.isNotEmpty()) PillButton(hostLabel("Retry status", "상태 다시 확인"), Zig.neutral,
                enabled = !locked && state.hostSupported, modifier = Modifier.testTag("host-refresh-status")) { actions.refreshHostDocuments() }
        }
    }
}

@Composable
internal fun SentHostDocument(
    document: MessageDocument, sent: dev.zigmini.core.SentDocumentState?, supported: Boolean, download: (MessageDocument) -> Unit,
    load: (MessageDocument) -> Unit, revoke: (MessageDocument) -> Unit,
) {
    LaunchedEffect(document.grantId, supported) { load(document) }
    var confirming by remember(document.grantId) { mutableStateOf(false) }
    val status = dev.zigmini.core.sentDisplayStatus(document, sent)
    val ended = status == SENT_REVOKED || status == SENT_UNAVAILABLE
    val id = document.id
    Column(Modifier.fillMaxWidth().padding(vertical = 4.dp).background(Zig.card).testTag("sent-host-${document.id}")) {
        Text("${document.name} · ${document.format} · ${document.bytes} B", color = Zig.text)
        val pages = document.pageCount?.let { hostLabel("$it pages", "${it}페이지") }
        Text(listOfNotNull(hostStateLabel(document.readMode), pages).joinToString(" · "), color = Zig.muted, fontSize = 12.sp)
        when (status) {
            SENT_REVOKED -> hostLabel("Revoked", "회수됨")
            SENT_UNAVAILABLE -> hostLabel("Unavailable", "사용 불가")
            SENT_REVOKING -> hostLabel("Revoking...", "회수하는 중입니다.")
            else -> null
        }?.let {
            Text(it, color = Zig.warn, fontSize = 12.sp, modifier = Modifier.semantics { liveRegion = LiveRegionMode.Polite }.testTag("host-sent-status-$id"))
        }
        sent?.pendingDelivery?.let { Text(hostRevokeDelivery(it), color = Zig.muted, fontSize = 12.sp, modifier = Modifier.testTag("host-revoke-delivery-$id")) }
        sent?.error?.let {
            Text(hostRevokeError(it), color = Zig.errorText, fontSize = 12.sp, modifier = Modifier.semantics { liveRegion = LiveRegionMode.Polite }.testTag("host-revoke-error-$id"))
        }
        if (status == SENT_REVOKED || !dev.zigmini.core.sentGrantIsLive(document)) HostRevokeCaveat(id)
        Row(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
            PillButton(hostLabel("Save original", "원본 저장"), Zig.neutral, enabled = !ended, modifier = Modifier.testTag("host-download-${document.id}")) { download(document) }
            if (status == SENT_ACTIVE && supported && !confirming) {
                PillButton(hostLabel("Revoke", "회수"), Zig.neutral,
                    description = hostLabel("Revoke ${document.name}", "${document.name} 회수"), modifier = Modifier.testTag("host-revoke-$id")) { confirming = true }
            }
        }
        if (confirming && status == SENT_ACTIVE) Column(
            Modifier.fillMaxWidth().border(1.dp, Zig.danger, RoundedCornerShape(4.dp)).padding(8.dp).testTag("host-revoke-confirm-$id"),
            verticalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            HostRevokeCaveat(id)
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                PillButton(hostLabel("Revoke access", "읽기 권한 회수"), Zig.danger, enabled = supported, modifier = Modifier.testTag("host-revoke-yes-$id")) {
                    confirming = false
                    revoke(document)
                }
                PillButton(hostLabel("Keep", "유지"), Zig.neutral, modifier = Modifier.testTag("host-revoke-keep-$id")) { confirming = false }
            }
        }
    }
}

@Composable
private fun HostRevokeCaveat(id: String) {
    Text(hostLabel(
        "Revoking stops new reads of this file. It can't take back what the model already received, copies you downloaded, files you made from it, or copies already shared with collaborators.",
        "회수하면 이 파일을 더는 새로 읽을 수 없습니다. 모델이 이미 받은 내용, 내려받은 사본, 이 파일로 만든 결과물, 이미 공유한 협업 사본은 되돌릴 수 없습니다.",
    ), color = Zig.muted, fontSize = 12.sp, modifier = Modifier.testTag("host-revoke-caveat-$id"))
}

@Composable
private fun hostRevokeDelivery(value: String): String = when (value) {
    "cancelled" -> hostLabel("Delivery was cancelled before the agent received it.", "에이전트가 받기 전에 전달을 취소했습니다.")
    "consumed" -> hostLabel("The agent had already received this message.", "에이전트가 이미 이 메시지를 받았습니다.")
    "already_dispatched" -> hostLabel("Delivery had already finished.", "전달이 이미 끝났습니다.")
    else -> hostLabel("It isn't known whether the agent received it.", "에이전트가 받았는지 확인하지 못했습니다.")
}

@Composable
private fun hostRevokeError(code: String): String = when (code) {
    "attachment_tombstoned", "attachment_reference_unavailable", "attachment_not_found", "attachment_original_unavailable" ->
        hostLabel("This file is no longer available on the gateway.", "이 파일은 이제 게이트웨이에 없습니다.")
    "attachment_owner_inactive", "device_not_approved" -> hostLabel("This device can no longer change this file.", "이 기기는 이제 이 파일을 변경할 수 없습니다.")
    "attachment_scope_mismatch", "authority_epoch_mismatch", "agent_access_blocked" ->
        hostLabel("This conversation's access changed, so the file couldn't be revoked here.", "이 대화의 권한이 바뀌어 여기서 파일을 회수하지 못했습니다.")
    "attachment_provider_invalid" -> hostLabel("The gateway couldn't revoke it right now. Try again.", "게이트웨이가 지금 회수하지 못했습니다. 다시 시도해 주세요.")
    "connection_failed" -> hostLabel("Couldn't reach the gateway. Try again.", "게이트웨이에 연결하지 못했습니다. 다시 시도해 주세요.")
    else -> hostLabel("Couldn't revoke this file ($code). Try again.", "이 파일을 회수하지 못했습니다($code). 다시 시도해 주세요.")
}
