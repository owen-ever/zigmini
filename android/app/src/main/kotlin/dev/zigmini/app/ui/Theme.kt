package dev.zigmini.app.ui

import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Typography
import androidx.compose.material3.darkColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.intl.LocaleList
import androidx.compose.ui.text.style.LineBreak
import androidx.compose.ui.text.withStyle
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
 * Ultra send and Swarm send (improvement 696): the colours of the approved mockup's glass look. Only ui/SendModes.kt uses
 * them, and its fills stay dense enough for 4.5:1 text over any message behind a pill (SendModeLookTest).
 */
object ZigSend {
    /** The mockup's `--rainbow` for the ring of Ultra send; the last stop repeats the first, so the sweep closes. */
    val rainbow = listOf(
        Color(0xFFFF3D6E), Color(0xFFFF9A3D), Color(0xFFFFE14D), Color(0xFF4DFFA1), Color(0xFF3DC8FF), Color(0xFF8A6BFF), Color(0xFFFF5CE1), Color(0xFFFF3D6E),
    )
    /** The softer rainbow of the glow just inside that ring. */
    val rainbowSoft = listOf(
        Color(0xFFFF8FB0), Color(0xFFFFC48A), Color(0xFFFFF08F), Color(0xFF8FFFC7), Color(0xFF8FE0FF), Color(0xFFB8A4FF), Color(0xFFFFA0EC), Color(0xFFFF8FB0),
    )
    val ultraFill = Color(0xFF2F3040)
    val ultraText = Color(0xFFFFFFFF)
    val ultraTagLine = Color(0xFF8F7FD6)
    val ultraTagIcon = Color(0xFFFFC2EA)
    /** The gradient of the name in the Ultra tag. */
    val ultraTagName = listOf(Color(0xFFFF9DB5), Color(0xFFFFE08A), Color(0xFF8DFFC4), Color(0xFF8FDCFF), Color(0xFFC9B8FF))
    val swarmTop = Color(0xFF36060B)
    val swarmBottom = Color(0xFF0C0204)
    val swarmGlow = Color(0xFFE2162A)
    val swarmText = Color(0xFFFFE6E3)
    val swarmLine = Color(0xFFFF6E68)
    val swarmSheen = Color(0xFFFFB0A8)
    val swarmTagLine = Color(0xFF6D1620)
    val swarmTagFill = Color(0xFF1A0507)
    val swarmTagText = Color(0xFFFF9D97)
    /** The light the glass of Ultra send catches: its sheen, its top highlight and its thin inner line. */
    val light = Color(0xFFFFFFFF)
    /** The soft shadow that lifts a pill off the messages behind it. */
    val shadow = Color(0xFF000000)
}

/**
 * Korean prose breaks between words (eojeol) instead of between syllables. Phrase word breaking applies to Korean on
 * Android 14+; a word wider than the line still breaks inside the word, so long URLs and code stay on screen.
 */
val ZigProse = TextStyle(lineBreak = LineBreak.Paragraph.copy(wordBreak = LineBreak.WordBreak.Phrase), localeList = LocaleList("ko"))

private val ZigTypography = Typography().run {
    copy(
        displayLarge = displayLarge.merge(ZigProse), displayMedium = displayMedium.merge(ZigProse), displaySmall = displaySmall.merge(ZigProse),
        headlineLarge = headlineLarge.merge(ZigProse), headlineMedium = headlineMedium.merge(ZigProse), headlineSmall = headlineSmall.merge(ZigProse),
        titleLarge = titleLarge.merge(ZigProse), titleMedium = titleMedium.merge(ZigProse), titleSmall = titleSmall.merge(ZigProse),
        bodyLarge = bodyLarge.merge(ZigProse), bodyMedium = bodyMedium.merge(ZigProse), bodySmall = bodySmall.merge(ZigProse),
        labelLarge = labelLarge.merge(ZigProse), labelMedium = labelMedium.merge(ZigProse), labelSmall = labelSmall.merge(ZigProse),
    )
}

@Composable
fun ZigTheme(content: @Composable () -> Unit) {
    MaterialTheme(
        typography = ZigTypography,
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

private val INLINE = Regex("\\*\\*([^*]+)\\*\\*|`([^`]+)`")
private val HEADING = Regex("^#{1,6}\\s+(.*)$")
private val BULLET = Regex("^(\\s*)[-*+]\\s+(.*)$")
private val CODE_STYLE = SpanStyle(fontFamily = FontFamily.Monospace, color = Zig.warn, background = Zig.deep)

/** Enough markdown for chat answers: headings, bullets, quotes, **bold**, `code` and fenced blocks. */
fun markdownLite(text: String): AnnotatedString = buildAnnotatedString {
    val state = LiteState()
    for (line in text.lines()) liteLine(line, state)
}

/** Where [markdownLite] is after some lines: inside a code fence or not, and whether a line was written yet. */
private data class LiteState(var inFence: Boolean = false, var first: Boolean = true)

private fun AnnotatedString.Builder.liteLine(line: String, state: LiteState) {
    if (line.trimStart().startsWith("```")) {
        state.inFence = !state.inFence
        return
    }
    if (!state.first) append('\n')
    state.first = false
    when {
        state.inFence -> withStyle(SpanStyle(fontFamily = FontFamily.Monospace, color = Zig.text, background = Zig.deep)) { append(line) }
        HEADING.matches(line) -> withStyle(SpanStyle(fontWeight = FontWeight.Bold)) { inline(HEADING.find(line)!!.groupValues[1]) }
        BULLET.matches(line) -> {
            val m = BULLET.find(line)!!
            append(m.groupValues[1])
            append("• ")
            inline(m.groupValues[2])
        }
        line.startsWith(">") -> withStyle(SpanStyle(color = Zig.muted)) { inline(line.removePrefix(">").trimStart()) }
        else -> inline(line)
    }
}

/**
 * Bug 119: [markdownLite] of an answer that grows while it streams. The complete lines parsed before are kept with the
 * parser state after them, and only the text after the last line break is parsed again. [render] always equals
 * `markdownLite(text)`; a text that does not continue the previous one starts over.
 */
class MarkdownLiteCache {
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
            headText = headText + buildAnnotatedString { for (line in lines.lines()) liteLine(line, state) }
            headState = state
            head = text.substring(0, cut)
        }
        val state = headState.copy()
        return headText + buildAnnotatedString { for (line in text.substring(cut).lines()) liteLine(line, state) }
    }
}

/** The inline part of [markdownLite] alone (**bold** and `code`) for text that is already one line, such as a table cell. */
fun inlineLite(text: String): AnnotatedString = buildAnnotatedString { inline(text) }

private fun AnnotatedString.Builder.inline(s: String) {
    var at = 0
    for (m in INLINE.findAll(s)) {
        append(s.substring(at, m.range.first))
        val bold = m.groups[1]?.value
        if (bold != null) withStyle(SpanStyle(fontWeight = FontWeight.Bold)) { append(bold) }
        else withStyle(CODE_STYLE) { append(m.groups[2]!!.value) }
        at = m.range.last + 1
    }
    append(s.substring(at))
}
