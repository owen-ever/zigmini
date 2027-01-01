package dev.zigmini.app.ui

import android.content.ClipData
import android.widget.Toast
import androidx.compose.foundation.Image
import androidx.compose.foundation.ScrollState
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.sizeIn
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.selection.DisableSelection
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Icon
import androidx.compose.material3.LocalTextStyle
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.input.key.KeyEvent
import androidx.compose.ui.input.key.onPreviewKeyEvent
import androidx.compose.ui.layout.Layout
import androidx.compose.ui.layout.Placeable
import androidx.compose.ui.layout.layoutId
import androidx.compose.ui.platform.ClipEntry
import androidx.compose.ui.platform.LocalClipboard
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.disabled
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.text.TextRange
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.TextFieldValue
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Constraints
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.IntRect
import androidx.compose.ui.unit.IntSize
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.PopupPositionProvider
import dev.zigmini.app.Attachment
import dev.zigmini.app.MAX_ATTACHMENTS
import dev.zigmini.app.UiState
import dev.zigmini.core.MAX_REFERENCES
import dev.zigmini.core.MEMO_MAX_IMAGES
import dev.zigmini.core.SlashCommand
import dev.zigmini.core.resolveImageUrl
import dev.zigmini.core.strings.ChatPageStrings
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

/**
 * omo's commands and skills matching the draft, over the chat right above the composer (the web's slash menu). A tap,
 * Enter or Tab puts the entry in the draft with a trailing space for its arguments; nothing is sent until 전송.
 */
@Composable
internal fun SlashMenu(
    state: UiState,
    items: List<SlashCommand>,
    active: Int,
    onHighlight: (Int) -> Unit,
    onPick: (SlashCommand) -> Unit,
    retry: () -> Unit,
    modifier: Modifier,
) {
    val list = rememberLazyListState()
    // The highlighted row stays in view as the keys move it (the web's scrollIntoView nearest).
    LaunchedEffect(active, items) {
        if (active < 0) return@LaunchedEffect
        val info = list.layoutInfo
        val row = info.visibleItemsInfo.firstOrNull { it.index == active }
        val shown = row != null && row.offset >= info.viewportStartOffset && row.offset + row.size <= info.viewportEndOffset
        if (!shown) list.scrollToItem(active)
    }
    Column(
        modifier.zigMenuSurface().testTag("slash-menu"),
    ) {
        LazyColumn(Modifier.weight(1f, fill = false), state = list) {
            itemsIndexed(items) { i, command ->
                SlashRow(command, i == active) {
                    onHighlight(i)
                    onPick(command)
                }
            }
        }
        val failed = state.commandsError
        val note = when {
            failed != null -> sx("screens.slash.failed", "error" to failed)
            state.commands == null -> sx("screens.slash.loading")
            items.isEmpty() -> sx("screens.slash.empty")
            else -> return@Column
        }
        Row(Modifier.padding(horizontal = 10.dp, vertical = 7.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Text(note, color = Zig.muted, fontSize = 12.sp, lineHeight = 17.sp, modifier = Modifier.weight(1f).semantics { liveRegion = LiveRegionMode.Polite }.testTag("slash-note"))
            if (failed != null) PillButton(sx("screens.retry"), ButtonKind.Plain, modifier = Modifier.testTag("slash-retry"), onClick = retry)
        }
    }
}

@Composable
private fun SlashRow(command: SlashCommand, active: Boolean, pick: () -> Unit) {
    MenuRow(active, "slash-item", pick = pick) {
        MenuRowLabels("/${command.name}", command.description, codeLabel("source", command.source, LocalUiLanguage.current) ?: command.source)
    }
}

/** The words of a field that has no box of its own, the composer's and the memo's: 16sp, as the mockup has them. */
@Composable
private fun plainFieldStyle(): TextStyle = LocalTextStyle.current.merge(TextStyle(color = Zig.strong, fontSize = 16.sp, lineHeight = 22.sp))

/** What an empty field of that kind says. */
@Composable
private fun FieldHint(words: String) {
    DisableSelection {
        Text(words, color = Zig.muted, fontSize = 16.sp, lineHeight = 22.sp)
    }
}

private val MEMO_SHAPE = RoundedCornerShape(14.dp)

/**
 * The memo over the chat (work 52664c6d: the panel that floats, with a line under its head): its text (saved as it is
 * typed) and up to [MEMO_MAX_IMAGES] photos. The clip shows the count and goes inert when the memo is full, so a third
 * photo is refused in plain sight rather than swapped in.
 */
@Composable
internal fun MemoPanel(state: UiState, actions: AppActions, modifier: Modifier) {
    val text = state.memoText
    val photos = state.memoImages.size + state.memoUploads.size
    val full = photos >= MEMO_MAX_IMAGES
    Column(
        modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 8.dp).clip(MEMO_SHAPE).background(Zig.pop).border(1.dp, Zig.neutral, MEMO_SHAPE),
    ) {
        Row(Modifier.padding(start = 14.dp, end = 10.dp, top = 4.dp, bottom = 4.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            val memoTitle = sx("screens.memo.title")
            // The title and its note share what the three buttons leave, one above the other.
            Column(Modifier.weight(1f)) {
                Text(memoTitle, color = Zig.strong, fontSize = 13.sp, lineHeight = 19.sp, fontWeight = FontWeight.Bold, maxLines = 1, overflow = TextOverflow.Ellipsis)
                Text(sx("screens.memo.autosave"), color = Zig.muted, fontSize = 12.sp, lineHeight = 17.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
            }
            PillButton(sx("screens.close"), ButtonKind.Plain, modifier = Modifier.testTag("memo-close")) { actions.setMemoOpen(false) }
            val attachLabel = if (full) sx("screens.memo.photosFull", "max" to MEMO_MAX_IMAGES.toString()) else sx("screens.memo.addPhoto")
            GlassButton(
                ButtonKind.Plain, { actions.pickMemoImages() }, Modifier.semantics { contentDescription = attachLabel }.testTag("memo-attach"),
                enabled = !full && !state.memoImagesBusy, padding = PaddingValues(horizontal = 12.dp),
            ) {
                Icon(ZigIcons.Paperclip, contentDescription = null, modifier = Modifier.size(16.dp))
                if (photos > 0) {
                    Spacer(Modifier.width(6.dp))
                    Text("$photos/$MEMO_MAX_IMAGES", fontSize = 13.sp, lineHeight = 18.sp, fontWeight = FontWeight.SemiBold, maxLines = 1)
                }
            }
            val clipboard = LocalClipboard.current
            val scope = rememberCoroutineScope()
            var copied by remember { mutableStateOf(false) }
            LaunchedEffect(copied) {
                if (copied) {
                    delay(1500)
                    copied = false
                }
            }
            PillButton(if (copied) sx("screens.memo.copied") else sx("screens.memo.copy"), if (copied) ButtonKind.Main else ButtonKind.Plain, enabled = text.isNotEmpty(), modifier = Modifier.testTag("memo-copy")) {
                scope.launch {
                    clipboard.setClipEntry(ClipEntry(ClipData.newPlainText(memoTitle, text)))
                    copied = true
                }
            }
        }
        Box(Modifier.fillMaxWidth().height(1.dp).background(Zig.line))
        if (photos > 0) {
            Row(Modifier.padding(start = 14.dp, end = 14.dp, top = 10.dp), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                // Half of the row for each, whatever its shape and before it is known: a photo that loads or a second one moves nothing.
                val half = Modifier.weight(1f, fill = false).widthIn(max = PHOTO_MAX_WIDTH + CROSS_ROOM).fillMaxWidth()
                // Each photo keeps its own picture: the one that moves up after a removal must not save under the picture of the removed one.
                for (name in state.memoImages) key(name) { MemoPhoto(name, state.serverUrl, enabled = !state.memoImagesBusy, half) { actions.removeMemoImage(name) } }
                for (upload in state.memoUploads) PhotoTile(upload.thumb, sx("screens.memo.uploadingPhoto"), pending = true, modifier = half.testTag("memo-upload"))
                if (photos == 1) Spacer(Modifier.weight(1f))
            }
            if (full) {
                Text(
                    sx("screens.memo.fullHint", "max" to MEMO_MAX_IMAGES.toString()),
                    color = Zig.muted,
                    fontSize = 12.sp,
                    modifier = Modifier.padding(start = 14.dp, end = 14.dp, top = 4.dp).semantics { liveRegion = LiveRegionMode.Polite }.testTag("memo-full"),
                )
            }
        }
        var field by remember { mutableStateOf(TextFieldValue(text)) }
        BasicTextField(
            value = if (field.text == text) field else field.withText(text),
            onValueChange = {
                field = it
                actions.editMemo(it.text)
            },
            textStyle = plainFieldStyle(),
            cursorBrush = SolidColor(Zig.text),
            modifier = Modifier.fillMaxWidth().weight(1f).testTag("memo"),
            decorationBox = { field ->
                // The room around the words belongs to the field: a press anywhere in the panel's body lands in it.
                Box(Modifier.fillMaxSize().padding(horizontal = 14.dp, vertical = 10.dp)) {
                    if (text.isEmpty()) FieldHint(sx("screens.memo.placeholder"))
                    field()
                }
            },
        )
    }
}

/**
 * This field with [text] from elsewhere. Another device's words can go in above the ones being written here (core `MemoState.prepared`),
 * so the cursor stays before the words that follow it, not at its number.
 */
internal fun TextFieldValue.withText(text: String): TextFieldValue {
    val moved = if (this.text.isNotEmpty() && text.endsWith(this.text.substring(selection.max))) text.length - this.text.length else 0
    return TextFieldValue(text, TextRange((selection.start + moved).coerceAtLeast(0), (selection.end + moved).coerceAtLeast(0)))
}

/** One memo photo from the gateway's media folder (`/api/media/<name>`), with its remove button. A press on it saves it once it is loaded. */
@Composable
private fun MemoPhoto(name: String, serverUrl: String, enabled: Boolean, modifier: Modifier, remove: () -> Unit) {
    val loader = LocalImageLoader.current
    val url = resolveImageUrl("/api/media/$name", serverUrl)
    val image by produceState<ImageBitmap?>(null, url, loader) { value = url?.let { loader.load(it) } }
    PhotoTile(
        image, sx("screens.memo.photo"), pending = false, removeEnabled = enabled, onRemove = remove, modifier = modifier.testTag("memo-image"), removeTag = "memo-image-remove",
        save = if (url != null && image != null) imageSave(url) else null,
    )
}

/** A tile is no higher, because an unfolded phone with its keyboard open leaves the text of the memo two lines. */
private val TILE_HEIGHT = 64.dp

/** The largest photo. Four that a phone took (4:3) and their ✕ stand side by side on an unfolded phone. */
private val PHOTO_MAX_WIDTH = 200.dp
private val PHOTO_MAX_HEIGHT = 60.dp

/**
 * What a photo leaves for its ✕, and the least room it has itself. The press of the ✕ is 44dp, so it reaches 20dp into the room of the
 * photo and ends 10dp or more beside its middle: only the ✕ removes a photo.
 */
private val CROSS_ROOM = 24.dp
private val PHOTO_MIN_ROOM = 60.dp
private val PHOTO_SHAPE = RoundedCornerShape(8.dp)

/**
 * All of a photo in its own shape, a small one drawn larger (bug 957): the part cut out of the middle of a small screenshot was
 * often blank. Its edge shows on either page, and behind see-through parts lie the two greys of the web's `--see-through`, on
 * which dark and light lines both read.
 */
@Composable
internal fun WholePhoto(image: ImageBitmap, description: String) {
    Image(
        image, contentDescription = description,
        modifier = Modifier.sizeIn(maxWidth = PHOTO_MAX_WIDTH, maxHeight = PHOTO_MAX_HEIGHT).aspectRatio(image.width.toFloat() / image.height.coerceAtLeast(1))
            .clip(PHOTO_SHAPE).drawBehind { seeThrough() }.border(1.dp, Zig.icon, PHOTO_SHAPE),
    )
}

private fun DrawScope.seeThrough() {
    drawRect(Color(0xFF7D8290))
    val square = 6.dp.toPx()
    for (row in 0..(size.height / square).toInt()) for (column in 0..(size.width / square).toInt()) {
        if ((row + column) % 2 == 0) drawRect(Color(0xFF8A8F9D), Offset(column * square, row * square), Size(square, square))
    }
}

/**
 * A photo waiting in the composer or kept on the memo, with its ✕ beside it: over it, the ✕ hid what a small photo shows, and a
 * press on a photo must not remove it. A null [image] (still loading) is a deep placeholder; while [pending] (being uploaded) it
 * shows 올리는 중 instead of its ✕ button. With a [save] the whole tile is its press, under the one of the ✕.
 */
@Composable
private fun PhotoTile(
    image: ImageBitmap?,
    description: String,
    pending: Boolean,
    modifier: Modifier = Modifier,
    removeEnabled: Boolean = true,
    onRemove: () -> Unit = {},
    removeTag: String = "attachment-remove",
    save: ImageSave? = null,
) {
    val removeLabel = sx("screens.photo.remove")
    Box(modifier.height(TILE_HEIGHT).background(Zig.deep, PHOTO_SHAPE)) {
        Box(Modifier.padding(end = CROSS_ROOM).fillMaxHeight().widthIn(min = PHOTO_MIN_ROOM), contentAlignment = Alignment.Center) {
            if (image != null) WholePhoto(image, description)
            else Box(Modifier.fillMaxSize().semantics { contentDescription = description })
        }
        if (pending) {
            Box(Modifier.matchParentSize().background(Color.Black.copy(alpha = 0.6f), PHOTO_SHAPE), contentAlignment = Alignment.Center) {
                Text(sx("screens.photo.uploading"), color = Color.White, fontSize = 11.sp, fontWeight = FontWeight.SemiBold)
            }
        } else {
            if (save != null) {
                val saveLabel = sx("screens.memo.savePhoto")
                Box(
                    Modifier.matchParentSize().clip(PHOTO_SHAPE).clickable(enabled = !save.runs, onClick = save.press).semantics { contentDescription = saveLabel }.testTag("memo-image-save"),
                    contentAlignment = Alignment.BottomStart,
                ) {
                    TileMark {
                        if (save.runs) Text("…", color = Color.White, fontSize = 12.sp)
                        else Icon(ZigIcons.Download, contentDescription = null, tint = Color.White, modifier = Modifier.size(13.dp))
                    }
                }
            }
            // The round scrim is 22dp, next to its photo; a finger gets 44dp at the corner of the tile.
            Box(
                Modifier.align(Alignment.TopEnd).size(TOOL_SIZE)
                    .clickable(interactionSource = remember { MutableInteractionSource() }, indication = null, enabled = removeEnabled, onClick = onRemove)
                    .semantics { contentDescription = removeLabel }.testTag(removeTag),
                contentAlignment = Alignment.TopEnd,
            ) {
                TileMark { Icon(ZigIcons.X, contentDescription = null, tint = Color.White, modifier = Modifier.size(13.dp)) }
            }
        }
    }
}

/** What stands on a tile, in white on a round scrim. */
@Composable
private fun TileMark(mark: @Composable () -> Unit) {
    Box(Modifier.padding(2.dp).size(22.dp).clip(CircleShape).background(Color.Black.copy(alpha = 0.65f)), contentAlignment = Alignment.Center) { mark() }
}

/** A row that scrolls fades into its [ground] at a side where more of it lies: on some phones only 4dp of the next photo stand in sight. */
private fun Modifier.fadesWhereMore(row: ScrollState, ground: Color): Modifier = drawWithContent {
    drawContent()
    val fade = size.copy(width = 24.dp.toPx())
    val clear = ground.copy(alpha = 0f)
    if (row.canScrollBackward) drawRect(Brush.horizontalGradient(listOf(ground, clear), endX = fade.width), size = fade)
    val end = size.width - fade.width
    if (row.canScrollForward) drawRect(Brush.horizontalGradient(listOf(clear, ground), startX = end, endX = size.width), Offset(end, 0f), fade)
}

/** Whether the draft goes out as text alone: no photo and no Mac document is attached or being attached. */
internal fun sendsText(state: UiState): Boolean =
    state.attachments.isEmpty() && state.hostDraft?.documents.orEmpty().isEmpty() && state.hostDraft?.operations.orEmpty().isEmpty()

/** Whether a send with attachments would go out now: no upload runs and every attached document is ready. */
internal fun sendReady(state: UiState): Boolean = !state.sendingImages && !state.preparingImages &&
    (state.hostDraft?.let { it.documents.isEmpty() || (it.canSend && it.submission == null && state.hostSupported) } != false)

private val COMPOSER_SHAPE = RoundedCornerShape(18.dp)

/** A tool of the composer is a 44dp press, and two tools stand this far apart. */
internal val TOOL_SIZE = 44.dp
internal val TOOL_GAP = 8.dp

/** The tools under the field, by where they stand for the right hand: the memo and the clip at the start, the others at the end. */
private enum class Tool { Memo, Clip, Mic, Stop, Send }

/**
 * The input, the card of the mockup (work 52664c6d): what goes out with the words (the documents, the references, the
 * photos) above the field, then the field, then the tools: the memo with its word, the clip with its menu, and at the end
 * the microphone, 중단 while an answer is written, and send, or for the left hand the mirror image of that row (ui/Hand.kt).
 * [draft] is the chat's, so the slash menu can replace it;
 * [onKey] sees hardware keys first while that menu is open. A press on send goes to [onSend]: it opens the radial skill buttons or
 * sends the draft. [radial] is told where send and 중단 stand (ui/RadialSkills.kt).
 */
@Composable
internal fun Composer(
    state: UiState, actions: AppActions, draft: TextFieldValue, onDraft: (TextFieldValue) -> Unit, onKey: (KeyEvent) -> Boolean, radial: RadialSkills, onSend: () -> Unit,
) {
    val pttLabel = when {
        state.recording -> sx("screens.ptt.recording")
        state.voiceBusy -> sx("screens.ptt.recognizing")
        else -> sx("screens.ptt.idle")
    }
    var clipOpen by remember { mutableStateOf(false) }
    Column(Modifier.composerCard()) {
        val documents = state.hostDraft?.let { it.documents.isNotEmpty() || it.operations.isNotEmpty() || it.submission != null || it.error != null } == true
        if (documents || state.references.isNotEmpty() || state.attachments.isNotEmpty()) {
            Column(Modifier.padding(top = 12.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                if (documents) HostDocumentChips(state, actions)
                if (state.references.isNotEmpty()) {
                    Text(sx("screens.composer.references", "count" to state.references.size.toString()), color = Zig.muted, fontSize = 12.sp,
                        modifier = Modifier.testTag("reference-count").semantics { liveRegion = LiveRegionMode.Polite })
                    Column(Modifier.heightIn(max = 144.dp).verticalScroll(rememberScrollState()).testTag("reference-list")) {
                        state.references.forEach { reference ->
                            ReferenceTag(reference, Modifier.testTag("composer-reference-${reference.seq}"), enabled = !state.sendingImages,
                                remove = { actions.removeReference(reference.seq) })
                        }
                    }
                }
                if (state.attachments.isNotEmpty()) {
                    ComposerPhotos(state.attachments, enabled = !state.sendingImages, remove = actions.removeAttachment)
                }
            }
        }
        ComposerField(draft, onDraft, sx("screens.composer.placeholder"), Modifier.testTag("input").onPreviewKeyEvent(onKey))
        // What the tools are doing, in words: the voice while it records or is recognised, and an upload that runs.
        val status = when {
            state.voiceAvailable && (state.recording || state.voiceBusy) -> pttLabel
            state.sendingImages -> sx("screens.photo.uploading")
            else -> null
        }
        if (status != null) {
            Row(Modifier.fillMaxWidth().padding(bottom = 10.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(TOOL_GAP)) {
                Text(
                    status, color = Zig.accentInk, fontSize = 13.sp, lineHeight = 19.sp, fontWeight = FontWeight.SemiBold,
                    modifier = Modifier.weight(1f).semantics { liveRegion = LiveRegionMode.Polite }.testTag("composer-status"),
                )
                if (state.recording && state.voiceAvailable) PillButton(sx("screens.cancel"), ButtonKind.Plain, modifier = Modifier.testTag("ptt-cancel")) { actions.pttCancel() }
            }
        }
        ComposerTools(state.hand) {
            val memoWord = sx("screens.memo.title")
            GlassButton(
                ButtonKind.Plain, { actions.setMemoOpen(true) }, Modifier.layoutId(Tool.Memo).semantics { contentDescription = memoWord }.testTag("memo-open"),
                corner = ButtonCorner.Tool, padding = PaddingValues(horizontal = 14.dp), height = TOOL_SIZE,
            ) { IconAndWord(ZigIcons.StickyNote, memoWord) }
            Box(Modifier.layoutId(Tool.Clip)) {
                val clipLabel = tr(ChatPageStrings, "chatPage.clip")
                // While picked photos are made ready the clip waits, as its button did.
                GlassButton(
                    ButtonKind.Plain, { clipOpen = true }, Modifier.semantics { contentDescription = clipLabel }.testTag("attach-open"),
                    enabled = !state.preparingImages, corner = ButtonCorner.Tool, padding = PaddingValues(0.dp), height = TOOL_SIZE,
                ) {
                    if (state.preparingImages) Text("…", fontSize = 15.sp) else Icon(ZigIcons.Paperclip, contentDescription = null, modifier = Modifier.size(18.dp))
                }
                ClipMenu(clipOpen, state, actions, draft, onDraft) { clipOpen = false }
            }
            // The microphone is left out while the gateway's voice setting is off. While it records it is the stop button, and
            // while the recording is recognised it is switched off.
            if (state.voiceAvailable) ToolButton(
                if (state.recording) ButtonKind.Stop else ButtonKind.Plain, ZigIcons.Mic, pttLabel, "ptt", Modifier.layoutId(Tool.Mic), enabled = !state.voiceBusy,
            ) { if (state.recording) actions.pttStop() else actions.pttStart() }
            if (state.chat.running) ToolButton(
                ButtonKind.Stop, ZigIcons.Square, sx("screens.composer.interrupt"), "interrupt", Modifier.layoutId(Tool.Stop).then(radial.stopButton()), iconSize = 14.dp, onClick = actions.interrupt,
            )
            val sendName = sx("screens.composer.send")
            val sendPlace = Modifier.layoutId(Tool.Send).then(radial.sendButton())
            if (sendsText(state)) ToolButton(ButtonKind.Main, ZigIcons.ArrowUp, sendName, "send", sendPlace, onClick = onSend)
            else ToolButton(
                ButtonKind.Main, ZigIcons.ArrowUp, if (state.sendingImages) sx("screens.photo.uploading") else sendName, "send-images", sendPlace,
                enabled = sendReady(state), onClick = onSend,
            )
        }
        if (!state.hostSupported && !state.filesRefused) Text(hostLabel("Mac documents are not supported by this gateway. Phone images are available.",
            "이 게이트웨이는 Mac 문서 첨부를 지원하지 않습니다. 폰 이미지는 첨부할 수 있습니다."),
            color = Zig.muted, fontSize = 12.sp, lineHeight = 17.sp, modifier = Modifier.padding(top = 8.dp).testTag("host-unsupported"))
    }
}

/** The card of a composer: that of the chat, and that of a work's conversation (ui/WorkTalkPage.kt). */
@Composable
internal fun Modifier.composerCard(): Modifier = fillMaxWidth().padding(start = 16.dp, end = 16.dp, bottom = 8.dp)
    .shadow(6.dp, COMPOSER_SHAPE, clip = false).background(Zig.input, COMPOSER_SHAPE).border(1.dp, Zig.neutral, COMPOSER_SHAPE)
    .padding(start = 12.dp, end = 12.dp, bottom = 12.dp)

/** The photos that go out with the words. One row that scrolls: a second one would push the tools off a short screen. */
@Composable
internal fun ComposerPhotos(photos: List<Attachment>, enabled: Boolean, remove: (String) -> Unit, modifier: Modifier = Modifier) {
    val row = rememberScrollState()
    // A photo that is added past its end comes into sight.
    LaunchedEffect(row.maxValue) { row.scrollTo(row.maxValue) }
    Row(modifier.fadesWhereMore(row, Zig.input).horizontalScroll(row).testTag("attachments"), horizontalArrangement = Arrangement.spacedBy(4.dp)) {
        for (photo in photos) {
            PhotoTile(photo.thumb, sx("screens.photo.attached"), pending = false, removeEnabled = enabled, onRemove = { remove(photo.id) }, modifier = Modifier.testTag("attachment"))
        }
    }
}

/** The field of a composer: up to five lines without a box of their own. Empty, it says [hint]. */
@Composable
internal fun ComposerField(value: TextFieldValue, onValue: (TextFieldValue) -> Unit, hint: String, modifier: Modifier) {
    BasicTextField(
        value = value,
        onValueChange = onValue,
        textStyle = plainFieldStyle(),
        cursorBrush = SolidColor(Zig.text),
        maxLines = 5,
        modifier = modifier.fillMaxWidth(),
        decorationBox = { field ->
            // The gaps above and below the words belong to the field, so a press there lands in it: 45dp for one line.
            Box(Modifier.fillMaxWidth().padding(top = 13.dp, bottom = 10.dp)) {
                if (value.text.isEmpty()) FieldHint(hint)
                field()
            }
        },
    )
}

/** A tool that is its icon alone: a 44dp button that says its [name] to TalkBack. */
@Composable
internal fun ToolButton(
    kind: ButtonKind, icon: ImageVector, name: String, tag: String, modifier: Modifier = Modifier, enabled: Boolean = true, iconSize: Dp = 18.dp, onClick: () -> Unit,
) {
    GlassButton(kind, onClick, modifier.semantics { contentDescription = name }.testTag(tag), enabled, corner = ButtonCorner.Tool, padding = PaddingValues(0.dp), height = TOOL_SIZE) {
        Icon(icon, contentDescription = null, modifier = Modifier.size(iconSize))
    }
}

/** An icon and its word on a button. In a width too narrow for both, the icon stands alone: the word is never cut. */
@Composable
internal fun IconAndWord(icon: ImageVector, word: String) {
    Layout(
        content = {
            Icon(icon, contentDescription = null, tint = Zig.icon, modifier = Modifier.size(16.dp))
            Text(word, fontSize = 13.sp, lineHeight = 19.sp, fontWeight = FontWeight.Bold, maxLines = 1, softWrap = false)
        },
    ) { measurables, constraints ->
        val gap = 7.dp.roundToPx()
        val iconP = measurables[0].measure(Constraints())
        val wordP = measurables[1].measure(Constraints())
        val both = iconP.width + gap + wordP.width
        val whole = both <= constraints.maxWidth
        val height = if (whole) maxOf(iconP.height, wordP.height) else iconP.height
        layout(if (whole) both else iconP.width, height) {
            iconP.placeRelative(0, (height - iconP.height) / 2)
            if (whole) wordP.placeRelative(iconP.width + gap, (height - wordP.height) / 2)
        }
    }
}

/**
 * The tools in one row, [TOOL_GAP] apart: the memo and the clip from the start, the microphone, 중단 and send at the end. For the
 * left hand the row is its mirror image, so send stands at the start under that thumb.
 * All but the memo are 44dp presses; in a narrow width the memo loses its word ([IconAndWord]), so no tool leaves the card,
 * on the narrowest phone and with the largest text.
 */
@Composable
private fun ComposerTools(hand: Hand, content: @Composable () -> Unit) {
    Layout(content, Modifier.fillMaxWidth()) { measurables, constraints ->
        val gap = TOOL_GAP.roundToPx()
        val loose = constraints.copy(minWidth = 0, minHeight = 0)
        fun part(tool: Tool) = measurables.firstOrNull { it.layoutId == tool }
        val placed = HashMap<Tool, Placeable>()
        for (tool in Tool.entries) if (tool != Tool.Memo) part(tool)?.let { placed[tool] = it.measure(loose) }
        val room = constraints.maxWidth - (measurables.size - 1) * gap - placed.values.sumOf { it.width }
        part(Tool.Memo)?.let { placed[Tool.Memo] = it.measure(loose.copy(maxWidth = room.coerceAtLeast(0))) }
        val height = maxOf(constraints.minHeight, placed.values.maxOfOrNull { it.height } ?: 0)
        layout(constraints.maxWidth, height) {
            fun stand(button: Placeable, x: Int) = button.placeRelative(handX(hand, x, button.width, constraints.maxWidth), (height - button.height) / 2)
            var start = 0
            for (tool in listOf(Tool.Memo, Tool.Clip)) placed[tool]?.let {
                stand(it, start)
                start += it.width + gap
            }
            var end = constraints.maxWidth
            for (tool in listOf(Tool.Send, Tool.Stop, Tool.Mic)) placed[tool]?.let {
                end -= it.width
                stand(it, end)
                end -= gap
            }
        }
    }
}

private val CLIP_MENU_SHAPE = RoundedCornerShape(14.dp)
private val CLIP_MENU_WIDTH = 280.dp

/** Where the clip's menu stands: [gap] px above the clip, from the edge of the clip that [clipMenuX] says, and inside the window. */
private class AboveClip(private val gap: Int, private val hand: Hand) : PopupPositionProvider {
    override fun calculatePosition(anchorBounds: IntRect, windowSize: IntSize, layoutDirection: LayoutDirection, popupContentSize: IntSize): IntOffset {
        val x = clipMenuX(hand, anchorBounds.left, anchorBounds.right, popupContentSize.width, windowSize.width)
        return IntOffset(x, (anchorBounds.top - gap - popupContentSize.height).coerceAtLeast(0))
    }
}

/**
 * The clip's menu (work 52664c6d), a panel that floats above the clip: photos of this phone, a file of the Mac (the list
 * that typing @ opens), how to refer to a message, and a skill or command (the list that typing / opens). A press outside
 * it or Back closes it. A command is a draft of its own (core slashQuery), so only an empty draft without references takes
 * one; the photos keep the rule their button had.
 */
@Composable
private fun ClipMenu(open: Boolean, state: UiState, actions: AppActions, draft: TextFieldValue, onDraft: (TextFieldValue) -> Unit, close: () -> Unit) {
    // The window of the menu stays until it has glided shut, and lets the page have the keys at once.
    val glide = rememberGlide(open)
    if (!glide.there()) return
    val gap = with(LocalDensity.current) { TOOL_GAP.roundToPx() }
    val canAttach = !state.sendingImages && !state.preparingImages && state.hostDraft?.submission == null &&
        state.attachments.size + state.hostDraft?.documents.orEmpty().size < MAX_ATTACHMENTS
    ZigPopup(remember(gap, state.hand) { AboveClip(gap, state.hand) }, open, close) {
        Column(
            Modifier.floats(glide).width(CLIP_MENU_WIDTH).glidingShadow(glide, 6.dp, CLIP_MENU_SHAPE).background(Zig.pop, CLIP_MENU_SHAPE).border(1.dp, Zig.neutral, CLIP_MENU_SHAPE)
                .padding(6.dp).testTag("attach-menu"),
            verticalArrangement = Arrangement.spacedBy(2.dp),
        ) {
            ClipRow(ZigIcons.Image, tr(ChatPageStrings, "chatPage.clip.photos"), tr(ChatPageStrings, "chatPage.clip.photos.limit", "max" to MAX_ATTACHMENTS.toString()), "attach", enabled = canAttach) {
                close()
                actions.pickImages()
            }
            val refusal = if (state.filesRefused) tr(ChatPageStrings, "chatPage.clip.file.windows") else null
            val context = LocalContext.current
            ClipRow(ZigIcons.File, tr(ChatPageStrings, "chatPage.clip.file"), "@", "attach-file", enabled = state.hostSupported, refusal = refusal) {
                close()
                if (refusal == null) actions.openHostFiles("") else Toast.makeText(context, refusal, Toast.LENGTH_LONG).show()
            }
            // A phone has no pointer to pick a message with: this row and the next say how to swipe it, and a press only closes the menu.
            ClipRow(
                ZigIcons.Reply, tr(ChatPageStrings, "chatPage.clip.reference"), tr(ChatPageStrings, "chatPage.clip.reference.limit", "max" to MAX_REFERENCES.toString()),
                "attach-ref", how = tr(ChatPageStrings, "chatPage.clip.reference.how"), onClick = close,
            )
            if (state.chatBookmark != null) ClipRow(
                ZigIcons.BookmarkFilled, tr(ChatPageStrings, "chatPage.clip.bookmark"), tr(ChatPageStrings, "chatPage.clip.bookmark.limit"),
                "attach-bookmark", how = tr(ChatPageStrings, "chatPage.clip.bookmark.how"), onClick = close,
            )
            ClipRow(ZigIcons.Terminal, tr(ChatPageStrings, "chatPage.clip.command"), "/", "attach-command", enabled = draft.text.isBlank() && state.references.isEmpty()) {
                close()
                onDraft(TextFieldValue("/", TextRange(1)))
            }
        }
    }
}

/**
 * A row of the clip's menu: its icon, its name with an optional line that says [how], and a short [note] at the end. A row with a
 * [refusal] is dimmed and named as switched off, with the refusal as its state, but it takes the focus and a press, which tells why.
 */
@Composable
private fun ClipRow(
    icon: ImageVector, name: String, note: String, tag: String, enabled: Boolean = true, how: String? = null, refusal: String? = null, onClick: () -> Unit,
) {
    val told = if (refusal == null) Modifier else Modifier.semantics { disabled(); stateDescription = refusal }
    DisableSelection {
        Row(
            Modifier.fillMaxWidth().heightIn(min = TOOL_SIZE).then(told).pressable(8.dp, enabled || refusal != null, onClick).alpha(if (enabled) 1f else 0.42f)
                .padding(horizontal = 11.dp, vertical = 6.dp).testTag(tag),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(11.dp),
        ) {
            Icon(icon, contentDescription = null, tint = Zig.icon, modifier = Modifier.size(17.dp))
            Column(Modifier.weight(1f)) {
                Text(name, color = Zig.strong, fontSize = 13.sp, lineHeight = 19.sp, fontWeight = FontWeight.Medium)
                how?.let { Text(it, color = Zig.muted, fontSize = 12.sp, lineHeight = 17.sp) }
            }
            Text(note, color = Zig.muted, fontSize = 12.sp, lineHeight = 17.sp, fontWeight = FontWeight.SemiBold)
        }
    }
}
