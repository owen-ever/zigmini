package dev.zigmini.app.ui

import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Typography
import androidx.compose.material3.darkColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.LinkAnnotation
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.TextLinkStyles
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.intl.LocaleList
import androidx.compose.ui.text.style.LineBreak
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.text.withLink
import androidx.compose.ui.text.withStyle
import dev.zigmini.core.MARKDOWN_LINK
import dev.zigmini.core.WEB_ADDRESS
import dev.zigmini.core.webAddress
import dev.zigmini.core.webUrl
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter

object Zig {
    val bg = Color(0xFF313338)
    val card = Color(0xFF2B2D31)
    val input = Color(0xFF383A40)
    val deep = Color(0xFF1E1F22)
    /** The active row of a list menu (web `.slash-item.active`). */
    val highlight = Color(0xFF404249)
    val text = Color(0xFFDBDEE1)
    val muted = Color(0xFF949BA4)
    val accent = Color(0xFF5865F2)
    val botName = Color(0xFFA3ACFF)
    val ok = Color(0xFF23A55A)
    val warn = Color(0xFFF0B232)
    val danger = Color(0xFFDA373C)
    val neutral = Color(0xFF4E5058)
    val errorText = Color(0xFFF38B8D)
}

/**
 * Ultra send and Swarm send (improvement 696; moving glass, work 270511de): the colours of the approved mockup's glass.
 * Only ui/SendModes.kt uses them. The glass is clear at the rim and dense behind the words, so the label keeps 4.5:1
 * over any message behind a pill at every moment of the waves (SendModeLookTest). The colours of the water itself are in
 * the layer table of ui/SendModeWaves.kt.
 */
object ZigSend {
    /** The mockup's `--rainbow` for the ring of Ultra send; the last stop repeats the first, so the sweep closes. */
    val rainbow = listOf(
        Color(0xFFFF3D6E), Color(0xFFFF9A3D), Color(0xFFFFE14D), Color(0xFF4DFFA1), Color(0xFF3DC8FF), Color(0xFF8A6BFF), Color(0xFFFF5CE1), Color(0xFFFF3D6E),
    )
    /** The rainbow of the glow just inside that ring, with the mockup's brightness of 1.25 worked in (the web's `--rainbow-bright`). */
    val rainbowSoft = listOf(
        Color(0xFFFFB3DC), Color(0xFFFFF5AD), Color(0xFFFFFFB3), Color(0xFFB3FFF9), Color(0xFFB3FFFF), Color(0xFFE6CDFF), Color(0xFFFFC8FF), Color(0xFFFFB3DC),
    )
    /** The clear glass of Ultra send, top to bottom: the deeper violet, light enough for the messages to show at the rim. */
    val ultraMat = listOf(Color(0xFF6832F0).copy(alpha = 0.32f), Color(0xFF4C1CCE).copy(alpha = 0.38f))
    /** The dense middle of Ultra send behind its icon and name, top to bottom. */
    val ultraCore = listOf(Color(0xFF38149A).copy(alpha = 0.9f), Color(0xFF280C74).copy(alpha = 0.92f))
    val ultraText = Color(0xFFFFFFFF)
    val ultraTagLine = Color(0xFF8F7FD6)
    val ultraTagIcon = Color(0xFFFFC2EA)
    /** The gradient of the name in the Ultra tag. */
    val ultraTagName = listOf(Color(0xFFFF9DB5), Color(0xFFFFE08A), Color(0xFF8DFFC4), Color(0xFF8FDCFF), Color(0xFFC9B8FF))
    /** The clear glass of Swarm send, top to bottom: dark red. */
    val swarmMat = listOf(Color(0xFFBE162A).copy(alpha = 0.34f), Color(0xFF7A0816).copy(alpha = 0.42f))
    /** The dense middle of Swarm send behind its icon and name, top to bottom. */
    val swarmCore = listOf(Color(0xFF32050C).copy(alpha = 0.84f), Color(0xFF1A0206).copy(alpha = 0.89f))
    val swarmGlow = Color(0xFFE2162A)
    val swarmText = Color(0xFFFFE6E3)
    val swarmLine = Color(0xFFFF6E68)
    val swarmSheen = Color(0xFFFFB0A8)
    val swarmTagLine = Color(0xFF6D1620)
    val swarmTagFill = Color(0xFF1A0507)
    val swarmTagText = Color(0xFFFF9D97)
    /** The light the glass of Ultra send catches: its highlight spot, its top highlight and its thin inner line. */
    val light = Color(0xFFFFFFFF)
    /** The soft shadow that lifts a pill off the messages behind it. */
    val shadow = Color(0xFF000000)
}

/**
 * Korean prose breaks between words (eojeol) instead of between syllables. Phrase word breaking applies to Korean on
 * Android 14+; a word wider than the line still breaks inside the word, so long URLs and code stay on screen.
 */
val ZigProse = TextStyle(lineBreak = LineBreak.Paragraph.copy(wordBreak = LineBreak.WordBreak.Phrase), localeList = LocaleList("ko"))

private fun zigTypography(font: FontFamily): Typography = Typography().run {
    val prose = ZigProse.copy(fontFamily = font)
    copy(
        displayLarge = displayLarge.merge(prose), displayMedium = displayMedium.merge(prose), displaySmall = displaySmall.merge(prose),
        headlineLarge = headlineLarge.merge(prose), headlineMedium = headlineMedium.merge(prose), headlineSmall = headlineSmall.merge(prose),
        titleLarge = titleLarge.merge(prose), titleMedium = titleMedium.merge(prose), titleSmall = titleSmall.merge(prose),
        bodyLarge = bodyLarge.merge(prose), bodyMedium = bodyMedium.merge(prose), bodySmall = bodySmall.merge(prose),
        labelLarge = labelLarge.merge(prose), labelMedium = labelMedium.merge(prose), labelSmall = labelSmall.merge(prose),
    )
}

/** [font]: the font of every text that does not name its own, as code does with [FontFamily.Monospace]. */
@Composable
fun ZigTheme(font: FontFamily = PretendardFamily, content: @Composable () -> Unit) {
    MaterialTheme(
        typography = remember(font) { zigTypography(font) },
        colorScheme = darkColorScheme(
            primary = Zig.accent,
            onPrimary = Color.White,
            background = Zig.bg,
            onBackground = Zig.text,
            surface = Zig.card,
            onSurface = Zig.text,
            surfaceVariant = Zig.input,
            onSurfaceVariant = Zig.muted,
            error = Zig.danger,
        ),
        content = content,
    )
}

private val CLOCK = DateTimeFormatter.ofPattern("HH:mm").withZone(ZoneId.systemDefault())

fun clock(ts: String): String = runCatching { CLOCK.format(Instant.parse(ts)) }.getOrDefault("")

fun clock(epochMs: Long): String = if (epochMs <= 0) "" else CLOCK.format(Instant.ofEpochMilli(epochMs))

private val INLINE = Regex("\\*\\*([^*]+)\\*\\*|`([^`]+)`|$MARKDOWN_LINK|($WEB_ADDRESS)", RegexOption.IGNORE_CASE)
private val HEADING = Regex("^#{1,6}\\s+(.*)$")
private val BULLET = Regex("^(\\s*)[-*+]\\s+(.*)$")
private val CODE_STYLE = SpanStyle(fontFamily = FontFamily.Monospace, color = Zig.warn, background = Zig.deep)

/**
 * Enough markdown for chat answers: headings, bullets, quotes, **bold**, `code`, fenced blocks and links. Web addresses open in
 * the phone's browser, as on the web page; [link] is their color, and unspecified keeps the color of the text around them.
 */
fun markdownLite(text: String, link: Color = Zig.botName): AnnotatedString = buildAnnotatedString {
    val state = LiteState()
    for (line in text.lines()) liteLine(line, state, link)
}

/** Text shown as it was typed, such as the user's own messages: only its web addresses become links, except in code. */
fun typedLite(text: String): AnnotatedString = buildAnnotatedString {
    var inFence = false
    for ((index, line) in text.split("\n").withIndex()) {
        if (index > 0) append('\n')
        val fence = line.trimStart().startsWith("```")
        if (fence || inFence) append(line) else inline(line, Zig.botName, typed = true)
        if (fence) inFence = !inFence
    }
}

/** Where [markdownLite] is after some lines: inside a code fence or not, and whether a line was written yet. */
private data class LiteState(var inFence: Boolean = false, var first: Boolean = true)

private fun AnnotatedString.Builder.liteLine(line: String, state: LiteState, link: Color) {
    if (line.trimStart().startsWith("```")) {
        state.inFence = !state.inFence
        return
    }
    if (!state.first) append('\n')
    state.first = false
    when {
        state.inFence -> withStyle(SpanStyle(fontFamily = FontFamily.Monospace, color = Zig.text, background = Zig.deep)) { append(line) }
        HEADING.matches(line) -> withStyle(SpanStyle(fontWeight = FontWeight.Bold)) { inline(HEADING.find(line)!!.groupValues[1], link) }
        BULLET.matches(line) -> {
            val m = BULLET.find(line)!!
            append(m.groupValues[1])
            append("• ")
            inline(m.groupValues[2], link)
        }
        line.startsWith(">") -> withStyle(SpanStyle(color = Zig.muted)) { inline(line.removePrefix(">").trimStart(), link) }
        else -> inline(line, link)
    }
}

/**
 * Bug 119: [markdownLite] of an answer that grows while it streams. The complete lines parsed before are kept with the
 * parser state after them, and only the text after the last line break is parsed again. [render] always equals
 * `markdownLite(text, link)`; a text that does not continue the previous one starts over.
 */
class MarkdownLiteCache(private val link: Color = Zig.botName) {
    private var head = ""
    private var headState = LiteState()
    private var headText = AnnotatedString("")

    fun render(text: String): AnnotatedString {
        if (!text.startsWith(head)) {
            head = ""
            headState = LiteState()
            headText = AnnotatedString("")
        }
        val cut = text.lastIndexOf('\n') + 1
        if (cut > head.length) {
            // The new complete lines end in "\n" or "\r\n"; text.lines() splits the whole text the same way.
            val chunk = text.substring(head.length, cut)
            val lines = chunk.removeSuffix("\n").let { if (it.endsWith('\r')) it.dropLast(1) else it }
            val state = headState.copy()
            headText = headText + buildAnnotatedString { for (line in lines.lines()) liteLine(line, state, link) }
            headState = state
            head = text.substring(0, cut)
        }
        val state = headState.copy()
        return headText + buildAnnotatedString { for (line in text.substring(cut).lines()) liteLine(line, state, link) }
    }
}

/** The inline part of [markdownLite] alone (**bold**, `code` and links) for text that is already one line, such as a table cell. */
fun inlineLite(text: String): AnnotatedString = buildAnnotatedString { inline(text, Zig.botName) }

/**
 * One line with its **bold**, `code` and links. [typed] keeps the marks of bold and code as written. [link] is the color of a
 * link, or null inside the text of one, which cannot hold another.
 */
private fun AnnotatedString.Builder.inline(s: String, link: Color?, typed: Boolean = false) {
    var at = 0
    while (true) {
        val m = INLINE.find(s, at) ?: break
        append(s.substring(at, m.range.first))
        at = m.range.last + 1
        val (bold, code, label, target, written) = m.destructured
        when {
            bold.isNotEmpty() && typed -> {
                append("**")
                inline(bold, link, typed = true)
                append("**")
            }
            bold.isNotEmpty() -> withStyle(SpanStyle(fontWeight = FontWeight.Bold)) { inline(bold, link, typed = true) }
            code.isNotEmpty() && typed -> append(m.value)
            code.isNotEmpty() -> withStyle(CODE_STYLE) { append(code) }
            // A link to a section of the same text: the app has no jump to a section, so only the words show.
            label.isNotEmpty() && target.isEmpty() -> inline(label, null, typed)
            link == null -> append(m.value)
            label.isNotEmpty() -> withLink(webLink(target, link)) { inline(label, null, typed) }
            else -> {
                val address = webAddress(written)
                withLink(webLink(address, link)) { append(address) }
                at = m.range.first + address.length
            }
        }
    }
    append(s.substring(at))
}

/** A link for [LinkedText], which opens it. */
private fun webLink(address: String, color: Color) =
    LinkAnnotation.Url(webUrl(address), TextLinkStyles(SpanStyle(color = color, textDecoration = TextDecoration.Underline)))
