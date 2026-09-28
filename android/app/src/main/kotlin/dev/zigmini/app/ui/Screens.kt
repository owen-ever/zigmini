package dev.zigmini.app.ui

import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.gestures.scrollBy
import androidx.compose.foundation.lazy.LazyListState
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.rememberCoroutineScope
import android.content.ClipData
import androidx.compose.ui.res.painterResource
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.ui.graphics.graphicsLayer
import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.sin
import dev.zigmini.app.R
import androidx.compose.ui.platform.ClipEntry
import androidx.compose.ui.platform.LocalClipboard
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.ui.input.pointer.PointerEventPass
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Button
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import dev.zigmini.core.ModelChoice
import dev.zigmini.core.ModelInfo
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.foundation.Image
import androidx.compose.ui.layout.ContentScale
import dev.zigmini.app.MAX_ATTACHMENTS
import dev.zigmini.app.Screen
import dev.zigmini.app.UiState
import dev.zigmini.core.ActionAnswer
import dev.zigmini.core.ActionRequest
import dev.zigmini.core.ChatItem
import dev.zigmini.core.GatewaySocket
import dev.zigmini.core.QuestionAnswer
import dev.zigmini.core.optionLabel

class AppActions(
    val setServer: (String) -> Unit = {},
    val requestPairing: () -> Unit = {},
    val refresh: () -> Unit = {},
    val send: (String) -> Boolean = { true },
    val sendWithImages: (String, () -> Unit) -> Unit = { _, onSent -> onSent() },
    val pickImages: () -> Unit = {},
    val removeAttachment: (String) -> Unit = {},
    val interrupt: () -> Unit = {},
    val answer: (ActionAnswer) -> Unit = {},
    val setMemoOpen: (Boolean) -> Unit = {},
    val editMemo: (String) -> Unit = {},
    val setTts: (Boolean) -> Unit = {},
    val setModel: (ModelChoice) -> Unit = {},
    val pttStart: () -> Unit = {},
    val pttStop: () -> Unit = {},
    val pttCancel: () -> Unit = {},
    val dismissNotice: () -> Unit = {},
    val loadOlder: () -> Unit = {},
)

@Composable
fun ZigApp(state: UiState, actions: AppActions) {
    Box(Modifier.fillMaxSize().background(Zig.bg).safeDrawingPadding()) {
        when (state.screen) {
            Screen.Loading -> Text("게이트웨이 확인 중…", color = Zig.muted, modifier = Modifier.align(Alignment.Center))
            Screen.Pairing -> PairingScreen(state, actions)
            Screen.Chat -> ChatScreen(state, actions)
        }
    }
}

@Composable
private fun PillButton(label: String, color: Color, enabled: Boolean = true, modifier: Modifier = Modifier, onClick: () -> Unit) {
    Button(
        onClick = onClick,
        enabled = enabled,
        modifier = modifier,
        shape = RoundedCornerShape(6.dp),
        contentPadding = PaddingValues(horizontal = 12.dp, vertical = 6.dp),
        colors = ButtonDefaults.buttonColors(containerColor = color, contentColor = Color.White, disabledContainerColor = color.copy(alpha = 0.4f)),
    ) { Text(label, fontSize = 14.sp, fontWeight = FontWeight.SemiBold) }
}

@Composable
private fun Avatar(label: String, color: Color, size: Int = 36) {
    Box(Modifier.size(size.dp).clip(CircleShape).background(color), contentAlignment = Alignment.Center) {
        Text(label, color = Color.White, fontWeight = FontWeight.Bold)
    }
}

@Composable
private fun fieldColors() = OutlinedTextFieldDefaults.colors(
    focusedTextColor = Zig.text,
    unfocusedTextColor = Zig.text,
    focusedContainerColor = Zig.input,
    unfocusedContainerColor = Zig.input,
    focusedBorderColor = Zig.accent,
    unfocusedBorderColor = Zig.neutral,
    cursorColor = Zig.text,
)

@Composable
fun PairingScreen(state: UiState, actions: AppActions) {
    var server by rememberSaveable(state.serverUrl) { mutableStateOf(state.serverUrl) }
    val pairing = state.pairing
    Column(
        Modifier.fillMaxSize().padding(24.dp),
        verticalArrangement = Arrangement.Center,
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Box(Modifier.size(56.dp).clip(RoundedCornerShape(18.dp)).background(Zig.accent), contentAlignment = Alignment.Center) {
            Text("Z", color = Color.White, fontSize = 24.sp, fontWeight = FontWeight.ExtraBold)
        }
        Spacer(Modifier.height(16.dp))
        Text("이 기기를 등록해야 합니다", color = Zig.text, fontSize = 20.sp, fontWeight = FontWeight.Bold)
        Spacer(Modifier.height(20.dp))
        OutlinedTextField(
            value = server,
            onValueChange = { server = it },
            label = { Text("게이트웨이 주소") },
            singleLine = true,
            colors = fieldColors(),
            modifier = Modifier.fillMaxWidth().testTag("server"),
        )
        Spacer(Modifier.height(8.dp))
        PillButton("주소 저장 후 다시 확인", Zig.neutral, enabled = !state.busy, modifier = Modifier.fillMaxWidth()) { actions.setServer(server) }
        Spacer(Modifier.height(24.dp))
        if (pairing?.state == "pending") {
            Text("맥의 웹 지그미니 화면에 뜬 요청을 30초 안에 승인해 주세요. 같은 번호인지 확인하세요.", color = Zig.muted, fontSize = 15.sp)
            Spacer(Modifier.height(16.dp))
            Text(pairing.code.orEmpty(), color = Zig.warn, fontSize = 44.sp, fontWeight = FontWeight.ExtraBold, letterSpacing = 8.sp, modifier = Modifier.testTag("code"))
            pairing.msLeft?.let { Text("남은 시간 약 ${(it + 999) / 1000}초 · ${pairing.name.orEmpty()}", color = Zig.muted, fontSize = 13.sp) }
        } else {
            val left = pairing?.attemptsLeft
            Text(
                state.pairingMessage ?: "등록을 요청하면 맥에서 30초 안에 승인해야 합니다.${left?.let { " (남은 요청 ${it}번)" }.orEmpty()}",
                color = Zig.muted,
                fontSize = 15.sp,
            )
            Spacer(Modifier.height(16.dp))
            PillButton("등록 요청", Zig.accent, enabled = !state.busy && pairing?.locked != true, modifier = Modifier.fillMaxWidth().testTag("request")) { actions.requestPairing() }
        }
        state.notice?.let {
            Spacer(Modifier.height(16.dp))
            Text(it, color = Zig.errorText, fontSize = 14.sp, modifier = Modifier.clickable { actions.dismissNotice() })
        }
    }
}

@Composable
fun ChatScreen(state: UiState, actions: AppActions) {
    Column(Modifier.fillMaxSize()) {
        ChatHeader(state, actions)
        Box(Modifier.weight(1f).fillMaxWidth()) {
            MessageList(state.chat.items, state.hasOlder, state.serverUrl, actions)
            if (state.memoOpen) {
                Box(
                    Modifier.matchParentSize().testTag("memo-scrim").pointerInput(Unit) {
                        detectTapGestures(onPress = { actions.setMemoOpen(false) })
                    },
                )
                MemoPanel(state.memoText, actions, Modifier.align(Alignment.BottomCenter))
            }
        }
        state.notice?.let {
            Text(
                it,
                color = Zig.errorText,
                fontSize = 13.sp,
                modifier = Modifier.fillMaxWidth().clickable { actions.dismissNotice() }.padding(horizontal = 16.dp, vertical = 4.dp),
            )
        }
        Composer(state, actions)
    }
}

@Composable
private fun ChatHeader(state: UiState, actions: AppActions) {
    val connected = state.connection == GatewaySocket.State.OPEN && state.chat.omo == "ready"
    val status = when {
        state.connection != GatewaySocket.State.OPEN -> "게이트웨이 재연결 중"
        state.chat.omo == "ready" -> "omo 연결됨"
        else -> "omo 끊김"
    }
    Row(
        Modifier.fillMaxWidth().background(Zig.bg).padding(horizontal = 12.dp, vertical = 8.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        BouncingAvatar(live = state.connection == GatewaySocket.State.OPEN, busy = state.chat.running)
        Text(
            status,
            color = Color.White,
            fontSize = 11.sp,
            fontWeight = FontWeight.SemiBold,
            modifier = Modifier.clip(RoundedCornerShape(10.dp)).background(if (connected) Zig.ok else Zig.danger).padding(horizontal = 8.dp, vertical = 2.dp),
        )
        Spacer(Modifier.weight(1f))
        state.models?.takeIf { it.options.isNotEmpty() }?.let { ModelPicker(it, state.switchingModel, actions.setModel) }
        PillButton(if (state.ttsEnabled) "음성 답변 켜짐" else "음성 답변 꺼짐", if (state.ttsEnabled) Zig.ok else Zig.input) { actions.setTts(!state.ttsEnabled) }
    }
    Box(Modifier.fillMaxWidth().height(1.dp).background(Zig.deep))
}

private val PROVIDER_LABELS = mapOf("anthropic-subscription" to "Claude", "chatgpt-subscription" to "GPT")

/** The omo model in use; tapping lists what omo offers, grouped by provider, and switches on pick. */
@Composable
private fun ModelPicker(info: ModelInfo, switching: Boolean, pick: (ModelChoice) -> Unit) {
    var open by remember { mutableStateOf(false) }
    Box {
        PillButton(if (switching) "바꾸는 중…" else info.current?.name ?: "모델", Zig.input, enabled = !switching, modifier = Modifier.testTag("model-picker")) { open = true }
        DropdownMenu(expanded = open, onDismissRequest = { open = false }) {
            for ((provider, models) in info.options.groupBy { it.provider }) {
                Text(PROVIDER_LABELS[provider] ?: provider, color = Zig.muted, fontSize = 12.sp, fontWeight = FontWeight.Bold, modifier = Modifier.padding(horizontal = 16.dp, vertical = 6.dp))
                for (m in models) {
                    val selected = info.current?.let { it.provider == m.provider && it.id == m.id } == true
                    DropdownMenuItem(
                        text = { Text(if (selected) "✓ ${m.name}" else m.name, fontWeight = if (selected) FontWeight.Bold else FontWeight.Normal) },
                        onClick = {
                            open = false
                            if (!selected) pick(m)
                        },
                        modifier = Modifier.testTag("model-option"),
                    )
                }
            }
        }
    }
}

private const val AVATAR_COLUMN_DP = 36f
private const val FACE_DP = 30f
private const val SWAY_DP = (AVATAR_COLUMN_DP - FACE_DP) / 2
private const val HOP_DP = 8f

/**
 * RunCat-style liveness: stays inside the message-avatar column below it (same 12dp row padding, [AVATAR_COLUMN_DP] wide),
 * swaying edge to edge (±[SWAY_DP]) with a small hop on each half swing
 * while [live] (gateway connected): one second per side, twice as fast while [busy] (Zig is working on a turn).
 */
@Composable
private fun BouncingAvatar(live: Boolean, busy: Boolean) {
    Box(Modifier.width(AVATAR_COLUMN_DP.dp)) {
        val phase = if (live) {
            val bounce = rememberInfiniteTransition(label = "zig-bounce")
            val t by bounce.animateFloat(0f, 1f, infiniteRepeatable(tween(if (busy) 1000 else 2000, easing = LinearEasing)), label = "zig-phase")
            t
        } else {
            0f
        }
        Image(
            painterResource(R.drawable.zigmini_profile),
            contentDescription = "zigmini",
            modifier = Modifier
                .graphicsLayer {
                    translationX = (SWAY_DP + SWAY_DP * sin(2 * PI * phase).toFloat()).dp.toPx()
                    translationY = (-HOP_DP * abs(sin(4 * PI * phase)).toFloat()).dp.toPx()
                }
                .size(FACE_DP.dp)
                .testTag("head-avatar"),
        )
    }
}

@Composable
private fun MessageList(items: List<ChatItem>, hasOlder: Boolean, serverUrl: String, actions: AppActions) {
    val list = rememberLazyListState()
    val scope = rememberCoroutineScope()
    val last = items.lastOrNull()
    val lastLength = (last as? ChatItem.Bot)?.text?.length ?: 0
    var shownOnce by remember { mutableStateOf(false) }
    LaunchedEffect(items.size, lastLength) {
        if (items.isEmpty()) return@LaunchedEffect
        val visible = list.layoutInfo.visibleItemsInfo.lastOrNull()?.index ?: -1
        if (!shownOnce || visible >= items.size - 3 || visible < 0) list.toBottom(items.size)
        shownOnce = true
    }
    val nearTop by remember { derivedStateOf { list.firstVisibleItemIndex <= 2 } }
    LaunchedEffect(nearTop, hasOlder, items.size, shownOnce) {
        if (nearTop && hasOlder && shownOnce) actions.loadOlder()
    }
    val canUp by remember { derivedStateOf { list.canScrollBackward } }
    val canDown by remember { derivedStateOf { list.canScrollForward } }
    Box(Modifier.fillMaxSize()) {
    LazyColumn(Modifier.fillMaxSize().testTag("messages"), state = list, contentPadding = PaddingValues(vertical = 8.dp)) {
        items(items, key = { it.key }) { item ->
            when (item) {
                is ChatItem.User -> MessageRow("redacted", "자", Zig.ok, clock(item.ts), if (item.voice) "음성" else null) {
                    if (item.images.isNotEmpty()) UserImages(item.images, serverUrl)
                    if (item.images.isEmpty() || item.text.isNotBlank()) Text(item.text, color = Zig.text, fontSize = 15.sp, lineHeight = 22.sp)
                }
                is ChatItem.Bot -> MessageRow("zigmini", "Z", Zig.accent, clock(item.ts), null, nameColor = Zig.botName) {
                    AnswerText(item.text + if (item.streaming) " ▍" else "", serverUrl) {
                        Text(markdownLite(it), color = Zig.text, fontSize = 15.sp, lineHeight = 22.sp)
                    }
                }
                is ChatItem.System -> Text(
                    item.text,
                    color = if (item.error) Zig.errorText else Zig.muted,
                    fontSize = 13.sp,
                    modifier = Modifier.padding(start = 64.dp, end = 16.dp, top = 2.dp, bottom = 2.dp),
                )
                is ChatItem.Action -> MessageRow("zigmini", "Z", Zig.accent, clock(item.ts), if (item.request.permission) "권한 요청" else "질문", nameColor = Zig.botName) {
                    ActionCard(item, actions.answer)
                }
            }
        }
    }
    Column(Modifier.align(Alignment.BottomEnd).padding(end = 12.dp, bottom = 12.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        NavButton("▲", "up", canUp, onClick = {
            scope.launch {
                val first = list.firstVisibleItemIndex
                val partly = list.firstVisibleItemScrollOffset > 0
                val target = items.indices.lastOrNull { items[it] is ChatItem.User && (it < first || (it == first && partly)) }
                list.scrollToItem(target ?: 0)
            }
        })
        NavButton("▼", "down", canDown, onClick = {
            scope.launch {
                val first = list.firstVisibleItemIndex
                val target = items.indices.firstOrNull { items[it] is ChatItem.User && it > first }
                if (target != null) list.scrollToItem(target) else list.toBottom(items.size)
            }
        }, onDoubleClick = { scope.launch { list.toBottom(items.size) } })
    }
    }
}

private suspend fun LazyListState.toBottom(count: Int) {
    if (count == 0) return
    scrollToItem(count - 1)
    scrollBy(1_000_000f)
}

@OptIn(ExperimentalFoundationApi::class)
@Composable
private fun NavButton(label: String, tag: String, enabled: Boolean, onClick: () -> Unit, onDoubleClick: (() -> Unit)? = null) {
    Box(
        Modifier.size(40.dp).clip(CircleShape).background(Zig.input.copy(alpha = 0.92f)).border(1.dp, Zig.neutral, CircleShape)
            .combinedClickable(enabled = enabled, onClick = onClick, onDoubleClick = onDoubleClick).testTag("nav-$tag"),
        contentAlignment = Alignment.Center,
    ) { Text(label, color = if (enabled) Zig.text else Zig.muted.copy(alpha = 0.4f), fontSize = 15.sp) }
}

@Composable
private fun MessageRow(name: String, avatar: String, color: Color, time: String, tag: String?, nameColor: Color = Zig.text, body: @Composable () -> Unit) {
    Row(Modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 6.dp)) {
        Avatar(avatar, color)
        Spacer(Modifier.width(12.dp))
        Column(Modifier.weight(1f)) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                Text(name, color = nameColor, fontWeight = FontWeight.SemiBold, fontSize = 15.sp)
                Text(time, color = Zig.muted, fontSize = 12.sp)
                tag?.let {
                    Text(it, color = Zig.muted, fontSize = 11.sp, modifier = Modifier.border(1.dp, Zig.neutral, RoundedCornerShape(4.dp)).padding(horizontal = 4.dp))
                }
            }
            body()
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun ActionCard(item: ChatItem.Action, answer: (ActionAnswer) -> Unit) {
    val req = item.request
    val open = item.resolved == null
    Row(Modifier.padding(top = 6.dp).fillMaxWidth().clip(RoundedCornerShape(6.dp)).background(Zig.card).border(1.dp, Zig.neutral, RoundedCornerShape(6.dp))) {
        Box(Modifier.width(4.dp).heightIn(min = 40.dp).background(if (open) Zig.warn else Zig.neutral))
        Column(Modifier.padding(12.dp).weight(1f), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            Text(req.title.ifBlank { "확인 요청" }, color = Zig.text, fontWeight = FontWeight.Bold)
            if (req.detail.isNotBlank()) {
                Text(req.detail, color = Zig.text, fontFamily = FontFamily.Monospace, fontSize = 13.sp, modifier = Modifier.fillMaxWidth().clip(RoundedCornerShape(4.dp)).background(Zig.deep).padding(8.dp))
            }
            val kind = if (req.permission) "권한" else if (req.method == "question") "질문" else req.method
            Text("기한 ${clock(req.deadlineAt)} · $kind", color = Zig.muted, fontSize = 12.sp)
            if (!open) {
                Text(item.resolved.orEmpty(), color = Zig.muted, fontSize = 13.sp, modifier = Modifier.testTag("resolved"))
                return@Column
            }
            when (req.method) {
                "question" -> QuestionForm(req, answer)
                "select" -> FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    for (option in req.options) {
                        val color = if (!req.permission) Zig.neutral else when (option) {
                            "Allow once" -> Zig.ok
                            "Deny", "Deny with feedback" -> Zig.danger
                            else -> Zig.neutral
                        }
                        PillButton(optionLabel(option), color) { answer(ActionAnswer.Value(req.actionId, option)) }
                    }
                    PillButton("취소", Zig.neutral) { answer(ActionAnswer.Cancel(req.actionId)) }
                }
                "confirm" -> Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    PillButton("예", Zig.ok) { answer(ActionAnswer.Confirm(req.actionId, true)) }
                    PillButton("아니오", Zig.danger) { answer(ActionAnswer.Confirm(req.actionId, false)) }
                }
                else -> {
                    var value by rememberSaveable(req.actionId) { mutableStateOf("") }
                    OutlinedTextField(value, { value = it }, colors = fieldColors(), minLines = if (req.method == "editor") 4 else 1, modifier = Modifier.fillMaxWidth())
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        PillButton("보내기", Zig.ok) { answer(ActionAnswer.Value(req.actionId, value)) }
                        PillButton("취소", Zig.neutral) { answer(ActionAnswer.Cancel(req.actionId)) }
                    }
                }
            }
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun QuestionForm(req: ActionRequest, answer: (ActionAnswer) -> Unit) {
    val picked = remember(req.actionId) { mutableStateMapOf<String, List<String>>() }
    val texts = remember(req.actionId) { mutableStateMapOf<String, String>() }
    var comment by remember(req.actionId) { mutableStateOf("") }
    for (q in req.questions) {
        val header = listOfNotNull(q.header?.let { "[$it]" }, q.question, if (q.multiSelect) "(여러 개 선택 가능)" else null).joinToString(" ")
        Text(header, color = Zig.text, fontSize = 14.sp, fontWeight = FontWeight.SemiBold)
        FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            for (option in q.options) {
                val chosen = picked[q.id].orEmpty()
                val on = option.label in chosen
                PillButton(option.label, if (on) Zig.accent else Zig.neutral) {
                    picked[q.id] = when {
                        on -> chosen - option.label
                        q.multiSelect -> chosen + option.label
                        else -> listOf(option.label)
                    }
                }
            }
        }
        OutlinedTextField(texts[q.id].orEmpty(), { texts[q.id] = it }, placeholder = { Text("직접 입력 (선택)") }, singleLine = true, colors = fieldColors(), modifier = Modifier.fillMaxWidth())
    }
    OutlinedTextField(comment, { comment = it }, placeholder = { Text("덧붙일 말 (선택)") }, colors = fieldColors(), modifier = Modifier.fillMaxWidth())
    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        PillButton("보내기", Zig.ok) {
            val answers = req.questions.mapNotNull { q ->
                val selected = picked[q.id].orEmpty()
                val text = texts[q.id]?.trim().orEmpty()
                if (selected.isEmpty() && text.isEmpty()) null else q.id to QuestionAnswer(selected, text.ifEmpty { null })
            }.toMap()
            if (answers.isNotEmpty() || comment.isNotBlank()) answer(ActionAnswer.Questions(req.actionId, answers, comment.trim()))
        }
        PillButton("취소", Zig.neutral) { answer(ActionAnswer.Cancel(req.actionId)) }
    }
}

@Composable
private fun MemoPanel(text: String, actions: AppActions, modifier: Modifier) {
    Column(
        modifier.fillMaxWidth().padding(12.dp).clip(RoundedCornerShape(8.dp)).background(Zig.card).border(1.dp, Zig.neutral, RoundedCornerShape(8.dp)).padding(10.dp),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text("쪽지", color = Zig.muted, fontSize = 12.sp, fontWeight = FontWeight.Bold)
            Spacer(Modifier.weight(1f))
            Text("자동 저장", color = Zig.muted, fontSize = 11.sp)
            Spacer(Modifier.width(8.dp))
            val clipboard = LocalClipboard.current
            val scope = rememberCoroutineScope()
            var copied by remember { mutableStateOf(false) }
            LaunchedEffect(copied) {
                if (copied) {
                    delay(1500)
                    copied = false
                }
            }
            PillButton(if (copied) "복사됨" else "복사", if (copied) Zig.ok else Zig.neutral, enabled = text.isNotEmpty(), modifier = Modifier.testTag("memo-copy")) {
                scope.launch {
                    clipboard.setClipEntry(ClipEntry(ClipData.newPlainText("쪽지", text)))
                    copied = true
                }
            }
        }
        Spacer(Modifier.height(6.dp))
        OutlinedTextField(
            value = text,
            onValueChange = actions.editMemo,
            placeholder = { Text("자주 쓰는 프롬프트나 메모를 적어 두세요.") },
            colors = fieldColors(),
            modifier = Modifier.fillMaxWidth().height(300.dp).testTag("memo"),
        )
    }
}

@Composable
private fun Composer(state: UiState, actions: AppActions) {
    var text by rememberSaveable { mutableStateOf("") }
    val memoOpen by rememberUpdatedState(state.memoOpen)
    val pttLabel = when {
        state.recording -> "녹음 중 · 눌러서 보내기"
        state.voiceBusy -> "인식 중"
        else -> "눌러서 말하기"
    }
    val pttColor = when {
        state.recording -> Zig.danger
        state.voiceBusy -> Zig.warn
        else -> Zig.neutral
    }
    Column(
        Modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 10.dp).clip(RoundedCornerShape(8.dp)).background(Zig.input).padding(6.dp),
        verticalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        if (state.attachments.isNotEmpty()) {
            Row(horizontalArrangement = Arrangement.spacedBy(6.dp), modifier = Modifier.padding(top = 4.dp)) {
                for (a in state.attachments) {
                    Box(Modifier.size(64.dp).testTag("attachment")) {
                        Image(a.thumb, contentDescription = "첨부한 사진", contentScale = ContentScale.Crop, modifier = Modifier.fillMaxSize().clip(RoundedCornerShape(6.dp)))
                        Box(
                            Modifier.align(Alignment.TopEnd).padding(2.dp).size(22.dp).clip(CircleShape).background(Color.Black.copy(alpha = 0.65f))
                                .clickable(enabled = !state.sendingImages) { actions.removeAttachment(a.id) }.testTag("attachment-remove"),
                            contentAlignment = Alignment.Center,
                        ) { Text("✕", color = Color.White, fontSize = 12.sp) }
                    }
                }
            }
        }
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            PillButton("쪽지", if (state.memoOpen) Zig.ok else Zig.neutral) { actions.setMemoOpen(!state.memoOpen) }
            OutlinedTextField(
                value = text,
                onValueChange = { text = it },
                placeholder = { Text("메시지 보내기") },
                maxLines = 5,
                colors = fieldColors(),
                modifier = Modifier.weight(1f).testTag("input").pointerInput(Unit) {
                    awaitEachGesture {
                        awaitFirstDown(requireUnconsumed = false, pass = PointerEventPass.Initial)
                        if (memoOpen) actions.setMemoOpen(false)
                    }
                },
            )
            if (state.attachments.isEmpty()) PillButton("전송", Zig.accent) { if (actions.send(text)) text = "" }
            else PillButton(if (state.sendingImages) "올리는 중" else "전송", Zig.accent, enabled = !state.sendingImages && !state.preparingImages, modifier = Modifier.testTag("send-images")) {
                actions.sendWithImages(text) { text = "" }
            }
        }
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            val canAttach = !state.sendingImages && !state.preparingImages && state.attachments.size < MAX_ATTACHMENTS
            PillButton(if (state.preparingImages) "…" else "📎", Zig.neutral, enabled = canAttach, modifier = Modifier.testTag("attach")) { actions.pickImages() }
            Box(
                Modifier.weight(1f).clip(RoundedCornerShape(6.dp)).background(pttColor).clickable(enabled = !state.voiceBusy) {
                    if (state.recording) actions.pttStop() else actions.pttStart()
                }.padding(vertical = 10.dp).testTag("ptt"),
                contentAlignment = Alignment.Center,
            ) { Text(pttLabel, color = Color.White, fontSize = 14.sp, fontWeight = FontWeight.SemiBold) }
            if (state.recording) PillButton("취소", Zig.neutral, modifier = Modifier.testTag("ptt-cancel")) { actions.pttCancel() }
            if (state.chat.running) PillButton("중단", Zig.danger, modifier = Modifier.testTag("interrupt")) { actions.interrupt() }
        }
    }
}
