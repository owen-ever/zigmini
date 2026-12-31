package dev.zigmini.app.ui

import android.app.Activity
import android.content.Context
import android.content.ContextWrapper
import android.graphics.drawable.ColorDrawable
import android.os.Build
import android.view.View
import android.view.Window
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.material3.ColorScheme
import androidx.compose.material3.LocalContentColor
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Typography
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.Immutable
import androidx.compose.runtime.ReadOnlyComposable
import androidx.compose.runtime.remember
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.platform.LocalView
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
import androidx.core.view.WindowCompat
import dev.zigmini.core.MARKDOWN_LINK
import dev.zigmini.core.TYPED_LINK
import dev.zigmini.core.WEB_ADDRESS
import dev.zigmini.core.webAddress
import dev.zigmini.core.webUrl
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter

/**
 * The colours of one theme, with the values of web/theme.css (work 52664c6d). The names the app already had stay where the
 * meaning stays: [bg] is the web's `--page`, [input] `--field`, [deep] `--bar`, [text] `--ink`, [muted] `--ink-soft`,
 * [strong] `--ink-strong` and [neutral] `--line-strong`; the others have the web's names. A colour with an alpha stays one:
 * it tints whatever it lies on. An `-Ink` is text and icons on the page, a `-Wash` a tinted surface, a `-Line` its edge.
 */
@Immutable
data class ZigColors(
    /** Whether this is a dark palette: the button materials (ui/Buttons.kt) and the system bars follow it. */
    val dark: Boolean,
    /** The page: one flat colour, which lines divide into areas. */
    val bg: Color,
    val input: Color,
    /** What floats over the page (a menu, a bubble, a dialog): never see-through, unlike [card]. */
    val pop: Color,
    val card: Color,
    /** A block a step deeper than what it lies on: code, details, a picture that is not there yet. */
    val deep: Color,
    val chip: Color,
    val bubble: Color,
    /**
     * The line around my message, so that it stands out from the answers: the colours of the web's logo, a pale dark red on a
     * light page and violet on a dark one. 3:1 on the page, quieter than its words.
     */
    val bubbleLine: Color,
    val track: Color,
    /** The active row of a list menu. */
    val hover: Color,
    val strong: Color,
    val text: Color,
    val muted: Color,
    val icon: Color,
    /** Text and icons on a fill: [accent], [okFill], [danger]. */
    val onFill: Color,
    val line: Color,
    val neutral: Color,
    val accent: Color,
    val accentInk: Color,
    val accentWash: Color,
    /** The line around what has the keyboard's focus. */
    val focus: Color,
    /** A state dot. Words in this meaning take [okInk], and a fill under [onFill] takes [okFill]. */
    val ok: Color,
    val okFill: Color,
    val okInk: Color,
    val okWash: Color,
    /** An icon, a stripe or a mark. Words in this meaning take [warnInk]. */
    val warn: Color,
    val warnInk: Color,
    val warnWash: Color,
    val warnLine: Color,
    val danger: Color,
    val dangerInk: Color,
    val dangerWash: Color,
    val dangerLine: Color,
    /** Subscription usage: a colour for each provider and the even-pace mark. */
    val claude: Color,
    val chatgpt: Color,
    val pace: Color,
    val switchOff: Color,
) {
    companion object {
        val Light = ZigColors(
            dark = false,
            bg = Color(0xFFFCFCFD), input = Color(0xFFFFFFFF), pop = Color(0xFFFFFFFF),
            card = Color(0xFF2A2C35).copy(alpha = 0.031f), deep = Color(0xFF2A2C35).copy(alpha = 0.043f), chip = Color(0xFF2A2C35).copy(alpha = 0.078f),
            bubble = Color(0xFF2A2C35).copy(alpha = 0.078f), bubbleLine = Color(0xFF8F1F2D).copy(alpha = 0.55f), track = Color(0xFF2A2C35).copy(alpha = 0.09f), hover = Color(0xFF2A2C35).copy(alpha = 0.071f),
            strong = Color(0xFF1F2128), text = Color(0xFF3A3D47), muted = Color(0xFF4B4E5C), icon = Color(0xFF686D7C), onFill = Color(0xFFFFFFFF),
            line = Color(0xFF1F2128).copy(alpha = 0.122f), neutral = Color(0xFF1F2128).copy(alpha = 0.2f),
            accent = Color(0xFF5538D1), accentInk = Color(0xFF5538D1), accentWash = Color(0xFF6D4AE0).copy(alpha = 0.102f), focus = Color(0xFF5538D1),
            ok = Color(0xFF4F9D7C), okFill = Color(0xFF2F6B53), okInk = Color(0xFF2F6B53), okWash = Color(0xFF4F9D7C).copy(alpha = 0.122f),
            warn = Color(0xFF96732F), warnInk = Color(0xFF4C4229), warnWash = Color(0xFFFAF7EF), warnLine = Color(0xFFE8DFC9),
            danger = Color(0xFFB4474F), dangerInk = Color(0xFF9A3239), dangerWash = Color(0xFFB4474F).copy(alpha = 0.09f), dangerLine = Color(0xFFB4474F).copy(alpha = 0.4f),
            claude = Color(0xFFD97757), chatgpt = Color(0xFF10A37F), pace = Color(0xFF8A8F9D), switchOff = Color(0xFF7D8290),
        )
        val Dark = ZigColors(
            dark = true,
            bg = Color(0xFF313338), input = Color(0xFF383A40), pop = Color(0xFF383A40),
            card = Color(0xFF000000).copy(alpha = 0.102f), deep = Color(0xFF000000).copy(alpha = 0.122f), chip = Color(0xFFFFFFFF).copy(alpha = 0.102f),
            bubble = Color(0xFFFFFFFF).copy(alpha = 0.122f), bubbleLine = Color(0xFF9C86F5).copy(alpha = 0.8f), track = Color(0xFFFFFFFF).copy(alpha = 0.122f), hover = Color(0xFFFFFFFF).copy(alpha = 0.09f),
            strong = Color(0xFFF2F3F5), text = Color(0xFFDBDEE1), muted = Color(0xFFC0C5CD), icon = Color(0xFFA9AEB8), onFill = Color(0xFFFFFFFF),
            line = Color(0xFFFFFFFF).copy(alpha = 0.11f), neutral = Color(0xFFFFFFFF).copy(alpha = 0.188f),
            accent = Color(0xFF6649E0), accentInk = Color(0xFFC2B6FB), accentWash = Color(0xFF9C86F5).copy(alpha = 0.18f), focus = Color(0xFFA89CF7),
            ok = Color(0xFF62B08E), okFill = Color(0xFF3E7F66), okInk = Color(0xFFA3D3BD), okWash = Color(0xFF62B08E).copy(alpha = 0.149f),
            warn = Color(0xFFD3B67C), warnInk = Color(0xFFEAE0C9), warnWash = Color(0xFF3A3932), warnLine = Color(0xFF565142),
            danger = Color(0xFFB4474F), dangerInk = Color(0xFFF2B3B5), dangerWash = Color(0xFFB4474F).copy(alpha = 0.22f), dangerLine = Color(0xFFD98A8F).copy(alpha = 0.451f),
            claude = Color(0xFFAD5030), chatgpt = Color(0xFF0A7A5E), pace = Color(0xFFA9AEB8), switchOff = Color(0xFF6A6E79),
        )

        /**
         * The work status drawing (ui/WorkStatus.kt) keeps the look it was approved with on a light page too: these are the
         * values the app had before it got a light theme, one for one. What the drawing does not use is as in [Dark].
         */
        val Status = Dark.copy(
            bg = Color(0xFF313338), input = Color(0xFF383A40), card = Color(0xFF2B2D31), deep = Color(0xFF1E1F22), hover = Color(0xFF404249),
            text = Color(0xFFDBDEE1), muted = Color(0xFF949BA4), neutral = Color(0xFF4E5058),
            accent = Color(0xFF5865F2), accentInk = Color(0xFFA3ACFF), ok = Color(0xFF23A55A), warn = Color(0xFFF0B232),
            danger = Color(0xFFDA373C), dangerInk = Color(0xFFF38B8D),
        )
    }
}

/** The palette of this place: [ZigTheme] provides the light or the dark one, and the work status drawing its own. */
val LocalZig = staticCompositionLocalOf { ZigColors.Light }

/** The colours a composable reads, as `Zig.text`. What cannot read them (a drawing, a text builder) takes the palette or the colour as a value. */
val Zig: ZigColors
    @Composable @ReadOnlyComposable get() = LocalZig.current

/**
 * Ultra send and Swarm send (improvement 696; moving glass, work 270511de): the colours of the approved mockup's glass.
 * Only ui/SendModes.kt and ui/RadialSkills.kt use them. The glass is clear at the rim and dense behind the words, so the label keeps 4.5:1
 * over any message behind a button at every moment of the waves (SendModeLookTest). The colours of the water itself are in
 * the layer table of ui/SendModeWaves.kt. The buttons keep these colours in the light and in the dark theme.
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
    /** Under the Ultra tag on a light page, where its light name would not read: the dense violet of its button. */
    val ultraTagFill = Color(0xFF280C74)
    /** The light the glass of Ultra send catches: its highlight spot, its top highlight and its thin inner line. */
    val light = Color(0xFFFFFFFF)
    /** The soft shadow that lifts a button off what lies behind it. */
    val shadow = Color(0xFF000000)
    /** The pale band that the radial skill buttons stand on. */
    fun band(dark: Boolean): Color = (if (dark) Color(0xFFFFFFFF) else Color(0xFF282C3C)).copy(alpha = 0.07f)

    /** The low-spec buttons (web/theme.css, `.send-mode` under `data-lite`): the label on a plain fill. */
    val plainText = Color(0xFFFFFFFF)

    /** The one fill of a low-spec button. A press darkens it, by the step of its theme. */
    fun plainFill(ultra: Boolean, dark: Boolean, pressed: Boolean): Color = when {
        ultra && !pressed -> Color(0xFF4326B5)
        ultra -> if (dark) Color(0xFF371D9B) else Color(0xFF2B1580)
        !pressed -> Color(0xFF8F1F2D)
        else -> if (dark) Color(0xFF781824) else Color(0xFF62111B)
    }

    /** The 1dp line inside the edge of a low-spec button: darker than the fill on a light page, lighter on a dark one. */
    fun plainLine(ultra: Boolean, dark: Boolean): Color = when {
        ultra -> if (dark) Color(0xFF7E64E8) else Color(0xFF2F1890)
        else -> if (dark) Color(0xFFC4525E) else Color(0xFF6B1420)
    }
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

/**
 * Material's own parts (dialogs, menus, text buttons, text fields) in the palette. Every surface is [ZigColors.pop], also
 * the tint Material mixes into a raised surface, so a dialog and a menu have the one colour of what floats. A text button
 * is in the accent ink, which reads on that surface in both themes.
 */
private fun materialScheme(colors: ZigColors): ColorScheme = (if (colors.dark) darkColorScheme() else lightColorScheme()).copy(
    primary = colors.accentInk, onPrimary = colors.bg,
    background = colors.bg, onBackground = colors.text,
    surface = colors.pop, onSurface = colors.text, surfaceVariant = colors.input, onSurfaceVariant = colors.muted, surfaceTint = colors.pop,
    surfaceContainerLowest = colors.pop, surfaceContainerLow = colors.pop, surfaceContainer = colors.pop,
    surfaceContainerHigh = colors.pop, surfaceContainerHighest = colors.pop,
    outline = colors.neutral, outlineVariant = colors.line,
    error = colors.dangerInk, onError = colors.bg,
)

private tailrec fun Context.activity(): Activity? = when (this) {
    is Activity -> this
    is ContextWrapper -> baseContext.activity()
    else -> null
}

/**
 * The window behind the screen takes the page colour, so no other colour shows where the screen is not drawn yet (the first
 * frame, the keyboard on its way), and the system bars get icons that read on the page. Android 15 and newer draw the app
 * behind clear bars; older versions colour the bars themselves. It also lays a veil behind the three buttons of its navigation bar
 * and keeps the veil's colour when the look changes under a running app, so pale buttons stood on a pale bar: the page is behind
 * them, and no veil is needed. The window theme (res/values, res/values-night) says the
 * same for the device's own setting, before any of this runs.
 */
@Suppress("DEPRECATION")
private fun showWindowLook(window: Window, view: View, colors: ZigColors) {
    val page = colors.bg.toArgb()
    window.setBackgroundDrawable(ColorDrawable(page))
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.VANILLA_ICE_CREAM) {
        window.statusBarColor = page
        window.navigationBarColor = page
    }
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) window.isNavigationBarContrastEnforced = false
    val bars = WindowCompat.getInsetsController(window, view)
    bars.isAppearanceLightStatusBars = !colors.dark
    bars.isAppearanceLightNavigationBars = !colors.dark
}

/**
 * The app's look: the light or the dark palette by the user's [choice] ([ThemeChoice.System] follows the device), Material's
 * parts in that palette, and the [lowSpec] switch for the buttons. A new choice shows at once; nothing is created again.
 * [font]: the font of every text that does not name its own, as code does with [FontFamily.Monospace].
 */
@Composable
fun ZigTheme(choice: ThemeChoice = ThemeChoice.System, lowSpec: Boolean = false, font: FontFamily = PretendardFamily, content: @Composable () -> Unit) {
    val colors = if (darkThemeOf(choice, isSystemInDarkTheme())) ZigColors.Dark else ZigColors.Light
    val view = LocalView.current
    DisposableEffect(view, colors) {
        view.context.activity()?.window?.let { showWindowLook(it, view, colors) }
        onDispose {}
    }
    CompositionLocalProvider(LocalZig provides colors, LocalLowSpec provides lowSpec) {
        MaterialTheme(colorScheme = remember(colors) { materialScheme(colors) }, typography = remember(font) { zigTypography(font) }) {
            CompositionLocalProvider(LocalContentColor provides colors.text, content = content)
        }
    }
}

private val CLOCK = DateTimeFormatter.ofPattern("HH:mm").withZone(ZoneId.systemDefault())

fun clock(ts: String): String = runCatching { CLOCK.format(Instant.parse(ts)) }.getOrDefault("")

fun clock(epochMs: Long): String = if (epochMs <= 0) "" else CLOCK.format(Instant.ofEpochMilli(epochMs))

private val INLINE = Regex("\\*\\*([^*]+)\\*\\*|`([^`]+)`|$MARKDOWN_LINK|($WEB_ADDRESS)", RegexOption.IGNORE_CASE)
private val HEADING = Regex("^#{1,6}\\s+(.*)$")
private val BULLET = Regex("^(\\s*)[-*+]\\s+(.*)$")

/**
 * The same marks in a text the user typed by hand: fewer of them, because every character that is no mark must stay. The groups are
 * those of [INLINE], [HEADING] and [BULLET]. A heading and a bullet need words, and only one space goes with their mark. `**` in
 * "x**2 + y**2" and "f(**a) and g(**b)" is code, so it is no mark behind or in front of a letter, a digit or the bracket of code.
 */
private val TYPED_INLINE = Regex("(?<![A-Za-z0-9_)\\]])\\*\\*(?!\\s)([^*]+)(?<![\\s(\\[\\{])\\*\\*(?![A-Za-z0-9_])|(?<!`)`([^`]+)`(?!`)|$TYPED_LINK|($WEB_ADDRESS)", RegexOption.IGNORE_CASE)
private val TYPED_HEADING = Regex("^ {0,3}#{1,6} (.*\\S.*)$")
private val TYPED_BULLET = Regex("^(\\s*)- (.*\\S.*)$")

/** The look of `code` inside a line, in the colours of [colors]. */
private fun codeSpan(colors: ZigColors) = SpanStyle(fontFamily = FontFamily.Monospace, color = colors.warnInk, background = colors.deep)

/**
 * Enough markdown for chat answers: headings, bullets, quotes, **bold**, `code`, fenced blocks and links. Web addresses open in
 * the phone's browser, as on the web page; [link] is their color, and unspecified keeps the color of the text around them.
 * The text carries the colours of [colors]: a builder cannot read the theme, so the caller hands it over (in a composable:
 * `Zig`) and builds the text again when the theme changes. [typed]: a text the user typed by hand, with the few marks of
 * [TYPED_INLINE], [TYPED_HEADING] and [TYPED_BULLET]; its code blocks and quotes are blocks of [markdownBlocks].
 */
fun markdownLite(text: String, colors: ZigColors, link: Color = colors.accentInk, typed: Boolean = false): AnnotatedString = buildAnnotatedString {
    val state = LiteState()
    for (line in text.lines()) liteLine(line, state, colors, link, typed)
}

/** Text shown as it was written, such as a one-line notice: only its web addresses become links, except in code. [colors] as in [markdownLite]. */
fun typedLite(text: String, colors: ZigColors): AnnotatedString = buildAnnotatedString {
    var inFence = false
    for ((index, line) in text.split("\n").withIndex()) {
        if (index > 0) append('\n')
        val fence = line.trimStart().startsWith("```")
        if (fence || inFence) append(line) else inline(line, colors.accentInk, keepMarks = true, rules = INLINE, colors = colors)
        if (fence) inFence = !inFence
    }
}

/** [typedLite] of [text] in the colours of the theme, kept until the text or the theme changes. */
@Composable
internal fun rememberTyped(text: String): AnnotatedString {
    val colors = Zig
    return remember(text, colors) { typedLite(text, colors) }
}

/** Where [markdownLite] is after some lines: inside a code fence or not, and whether a line was written yet. */
private data class LiteState(var inFence: Boolean = false, var first: Boolean = true)

private fun AnnotatedString.Builder.liteLine(line: String, state: LiteState, colors: ZigColors, link: Color, typed: Boolean) {
    if (!typed && line.trimStart().startsWith("```")) {
        state.inFence = !state.inFence
        return
    }
    if (!state.first) append('\n')
    state.first = false
    val heading = if (typed) TYPED_HEADING else HEADING
    val bullet = if (typed) TYPED_BULLET else BULLET
    val rules = if (typed) TYPED_INLINE else INLINE
    when {
        state.inFence -> withStyle(SpanStyle(fontFamily = FontFamily.Monospace, color = colors.text, background = colors.deep)) { append(line) }
        heading.matches(line) -> withStyle(SpanStyle(fontWeight = FontWeight.Bold)) { inline(heading.find(line)!!.groupValues[1], link, rules = rules, colors = colors) }
        bullet.matches(line) -> {
            val m = bullet.find(line)!!
            append(m.groupValues[1])
            append("• ")
            inline(m.groupValues[2], link, rules = rules, colors = colors)
        }
        !typed && line.startsWith(">") -> withStyle(SpanStyle(color = colors.muted)) { inline(line.removePrefix(">").trimStart(), link, rules = rules, colors = colors) }
        else -> inline(line, link, rules = rules, colors = colors)
    }
}

/**
 * Bug 119: [markdownLite] of an answer that grows while it streams. The complete lines parsed before are kept with the
 * parser state after them, and only the text after the last line break is parsed again. [render] always equals
 * `markdownLite(text, colors, link, typed)`; a text that does not continue the previous one starts over.
 */
class MarkdownLiteCache(private val colors: ZigColors, private val link: Color = colors.accentInk, private val typed: Boolean = false) {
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
            headText = headText + buildAnnotatedString { for (line in lines.lines()) liteLine(line, state, colors, link, typed) }
            headState = state
            head = text.substring(0, cut)
        }
        val state = headState.copy()
        return headText + buildAnnotatedString { for (line in text.substring(cut).lines()) liteLine(line, state, colors, link, typed) }
    }
}

/** The inline part of [markdownLite] alone (**bold**, `code` and links) for text that is already one line, such as a table cell. */
fun inlineLite(text: String, colors: ZigColors): AnnotatedString = buildAnnotatedString { inline(text, colors.accentInk, rules = INLINE, colors = colors) }

/** [inlineLite] of a text the user typed by hand, as [markdownLite] has it with `typed`. */
internal fun typedInline(text: String, colors: ZigColors): AnnotatedString = buildAnnotatedString { inline(text, colors.accentInk, rules = TYPED_INLINE, colors = colors) }

/** [inlineLite] of [text], or its [typedInline], in the colours of the theme, kept until the text or the theme changes. */
@Composable
internal fun rememberInline(text: String, typed: Boolean = false): AnnotatedString {
    val colors = Zig
    return remember(text, colors, typed) { if (typed) typedInline(text, colors) else inlineLite(text, colors) }
}

/**
 * One line with its **bold**, `code` and links, as [rules] finds them: [INLINE], or [TYPED_INLINE] for what the user typed.
 * [keepMarks] keeps the marks of bold and code as written: an answer has none inside its bold words. [link] is the color of a
 * link, or null inside the text of one, which cannot hold another. [rules] and [colors] come last, after the one parameter with a
 * default: LinkMutationTest names the default's place in the compiled function.
 */
private fun AnnotatedString.Builder.inline(s: String, link: Color?, keepMarks: Boolean = false, rules: Regex, colors: ZigColors) {
    var at = 0
    while (true) {
        val m = rules.find(s, at) ?: break
        append(s.substring(at, m.range.first))
        at = m.range.last + 1
        val (bold, code, label, target, written) = m.destructured
        when {
            bold.isNotEmpty() && keepMarks -> {
                append("**")
                inline(bold, link, keepMarks = true, rules = rules, colors = colors)
                append("**")
            }
            bold.isNotEmpty() -> withStyle(SpanStyle(fontWeight = FontWeight.Bold)) { inline(bold, link, keepMarks = rules === INLINE, rules = rules, colors = colors) }
            code.isNotEmpty() && keepMarks -> append(m.value)
            code.isNotEmpty() -> withStyle(codeSpan(colors)) { append(code) }
            // A link to a section of the same text: the app has no jump to a section, so only the words show.
            label.isNotEmpty() && target.isEmpty() -> inline(label, null, keepMarks, rules, colors)
            link == null -> append(m.value)
            label.isNotEmpty() -> withLink(webLink(target, link)) { inline(label, null, keepMarks, rules, colors) }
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
