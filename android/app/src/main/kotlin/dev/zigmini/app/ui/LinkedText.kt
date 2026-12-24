package dev.zigmini.app.ui

import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.LinkAnnotation
import androidx.compose.ui.text.TextLayoutResult
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.TextUnit

/**
 * A [Text] whose links ([markdownLite], [typedLite]) open in the phone's browser. Compose's own link areas are left out: they
 * take every press that starts on a link, so a long press there copied nothing and a left swipe added no reference, and they
 * reach into the lines above and below. Here only a tap on the letters of a link counts, and it is watched, not taken. Screen
 * readers still get the links, from the text in the semantics.
 */
@Composable
internal fun LinkedText(
    text: AnnotatedString,
    color: Color,
    fontSize: TextUnit,
    lineHeight: TextUnit,
    modifier: Modifier = Modifier,
    fontWeight: FontWeight? = null,
    textAlign: TextAlign? = null,
    maxLines: Int = Int.MAX_VALUE,
    overflow: TextOverflow = TextOverflow.Clip,
    onTextLayout: ((TextLayoutResult) -> Unit)? = null,
) {
    val uri = LocalUriHandler.current
    val links by rememberUpdatedState(remember(text) { text.getLinkAnnotations(0, text.length) })
    val shown = remember(text) { text.withLinkStyles() }
    var layout by remember { mutableStateOf<TextLayoutResult?>(null) }
    val taps = if (links.isEmpty()) Modifier else Modifier
        .semantics { this[SemanticsProperties.Text] = listOf(text) }
        .pointerInput(uri) {
            awaitEachGesture {
                // A press that stops a moving list is already taken and opens nothing.
                val at = awaitWatchedTap(requireUnconsumed = true) ?: return@awaitEachGesture
                val address = layout?.let { linkAt(links, it, at) } ?: return@awaitEachGesture
                // An answer option's button under the link must not take this tap too.
                currentEvent.changes.forEach { it.consume() }
                runCatching { uri.openUri(address) }
            }
        }
    Text(
        shown, modifier.then(taps), color = color, fontSize = fontSize, lineHeight = lineHeight, fontWeight = fontWeight, textAlign = textAlign,
        maxLines = maxLines, overflow = overflow,
        onTextLayout = {
            layout = it
            onTextLayout?.invoke(it)
        },
    )
}

private fun AnnotatedString.withLinkStyles(): AnnotatedString = mapAnnotations { range ->
    val style = (range.item as? LinkAnnotation)?.styles?.style
    if (style == null) range else AnnotatedString.Range(style, range.start, range.end)
}

private fun linkAt(links: List<AnnotatedString.Range<LinkAnnotation>>, layout: TextLayoutResult, at: Offset): String? {
    val length = layout.layoutInput.text.length
    val link = links.firstOrNull { link -> (link.start until minOf(link.end, length)).any { at in layout.getBoundingBox(it) } }
    return (link?.item as? LinkAnnotation.Url)?.url
}
