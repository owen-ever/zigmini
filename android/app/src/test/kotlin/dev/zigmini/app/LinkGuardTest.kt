package dev.zigmini.app

import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.LinkAnnotation
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextDecoration
import dev.zigmini.app.ui.ZigColors
import dev.zigmini.app.ui.inlineLite
import dev.zigmini.app.ui.markdownLite
import dev.zigmini.app.ui.typedInline
import dev.zigmini.app.ui.typedLite
import dev.zigmini.core.webAddress
import dev.zigmini.core.webUrl
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.lang.reflect.InvocationTargetException

private const val GITHUB = "https://github.com/Dicklesworthstone"
private const val FLYWHEEL = "https://agent-flywheel.com/"

/** The links of [text]: the words that show one and the address it opens. */
internal fun linksOf(text: AnnotatedString): List<Pair<String, String>> =
    text.getLinkAnnotations(0, text.length).map { text.text.substring(it.start, it.end) to (it.item as LinkAnnotation.Url).url }

/** Mutation guard 1: an address keeps all of its own text and nothing of the sentence behind it. */
internal fun guardWebAddress(address: (String) -> String) {
    val whole = listOf(
        GITHUB, FLYWHEEL, "http://example.com", "https://example.com/a?b=1&c=2#d-e", "https://example.com/a_(b)", "https://example.com/?a[1]={2}",
        "https://ko.wikipedia.org/wiki/한국", "https://namu.wiki/w/대한민국", "https://namu.wiki/w/C언어", "https://example.com/wiki/나이",
        "https://example.com/?q=도", "https://example.com/이순신_가",
    )
    for (written in whole) assertEquals(written, address(written))
    for (behind in listOf(".", ",", "!?", "...", ":", ";", "'", "**", "_", "~", ")", ").", ")를", "))", "]", "}", "(", "를", "에서", "에서는", "으로도", "입니다.")) {
        for (written in listOf("https://example.com", FLYWHEEL, "https://example.com/a_(b)", "https://example.com/wiki/a1")) {
            assertEquals("$written with $behind", written, address(written + behind))
        }
    }
}

/** Mutation guard 2: `www.` opens as http, and the scheme is lower case, since Android finds no browser for `Https`. */
internal fun guardWebUrl(url: (String) -> String) {
    assertEquals("http://www.example.com/a", url("www.example.com/a"))
    assertEquals("http://Www.example.com", url("Www.example.com"))
    assertEquals("https://example.com/A?u=http://B", url("Https://example.com/A?u=http://B"))
    assertEquals("http://example.com", url("http://example.com"))
}

/** Mutation guard 3: a text that is shown as written stays so, and its web addresses outside of code open. */
internal fun guardTypedLinks(typed: (String) -> AnnotatedString) {
    val asTyped = listOf(
        "$GITHUB 여기 주인장 조사좀 해봐" to listOf(GITHUB to GITHUB),
        "여기도 같이 봐줘 $FLYWHEEL" to listOf(FLYWHEEL to FLYWHEEL),
        "($GITHUB), ${FLYWHEEL}에서 봐." to listOf(GITHUB to GITHUB, FLYWHEEL to FLYWHEEL),
        "**굵게 `코드` $GITHUB** `$FLYWHEEL` 끝" to listOf(GITHUB to GITHUB),
        "아직 닫지 않은 코드\n```\n$FLYWHEEL" to emptyList(),
        "앞 $GITHUB\n```\n$FLYWHEEL\n```\n\n$FLYWHEEL" to listOf(GITHUB to GITHUB, FLYWHEEL to FLYWHEEL),
        "www.example.com 하고 HTTPS://example.com/A" to listOf("www.example.com" to "http://www.example.com", "HTTPS://example.com/A" to "https://example.com/A"),
        "" to emptyList(),
    )
    for ((text, links) in asTyped) {
        val shown = typed(text)
        assertEquals(text, shown.text)
        assertEquals(text, links, linksOf(shown))
        assertTrue("$text has no bold or code style", shown.spanStyles.all { it.item.fontWeight == null && it.item.fontFamily == null })
    }
    val named = typed("앞 [**글** `코드`]($GITHUB) 뒤")
    assertEquals("앞 **글** `코드` 뒤", named.text)
    assertEquals(listOf("**글** `코드`" to GITHUB), linksOf(named))
}

/**
 * Mutation guard 4: an answer's links next to its bold and code, one link per place, underlined and in the link color of
 * [colors], the palette [inline] builds its text in. The code has that palette's colours too.
 */
internal fun guardAnswerLinks(inline: (String) -> AnnotatedString, colors: ZigColors) {
    val cases = listOf(
        Triple("앞 [글]($GITHUB) 뒤", "앞 글 뒤", listOf("글" to GITHUB)),
        Triple("[글](https://example.com/a_(b) \"제목\")를", "글를", listOf("글" to "https://example.com/a_(b)")),
        Triple("[[1]](Https://example.com/1)[$FLYWHEEL]($GITHUB)", "[1]$FLYWHEEL", listOf("[1]" to "https://example.com/1", FLYWHEEL to GITHUB)),
        Triple("${GITHUB}에서**굵게** `$FLYWHEEL`", "${GITHUB}에서굵게 $FLYWHEEL", listOf(GITHUB to GITHUB)),
        Triple("![그림](https://example.com/a.png)", "![그림](https://example.com/a.png)", listOf("https://example.com/a.png" to "https://example.com/a.png")),
    )
    for ((text, shown, links) in cases) {
        val result = inline(text)
        assertEquals(text, shown, result.text)
        assertEquals(text, links, linksOf(result))
    }
    // Code inside bold is code as well: until bug 976 was fixed, an answer kept its backticks there.
    val styled = inline("[**글** `코드`]($GITHUB) **굵게 `안쪽` $FLYWHEEL [`이름` 글]($GITHUB)**")
    assertEquals("글 코드 굵게 안쪽 $FLYWHEEL 이름 글", styled.text)
    assertEquals(listOf("글 코드" to GITHUB, FLYWHEEL to FLYWHEEL, "이름 글" to GITHUB), linksOf(styled))
    fun shownWith(style: (SpanStyle) -> Boolean) = styled.spanStyles.filter { style(it.item) }.map { styled.text.substring(it.start, it.end) }
    assertEquals(listOf("글", "굵게 안쪽 $FLYWHEEL 이름 글"), shownWith { it.fontWeight == FontWeight.Bold && it.color == Color.Unspecified })
    assertEquals(listOf("코드", "안쪽", "이름"), shownWith { it.fontFamily == FontFamily.Monospace && it.color == colors.warnInk && it.background == colors.deep })
    for (link in styled.getLinkAnnotations(0, styled.length)) {
        val style = (link.item as LinkAnnotation.Url).styles!!.style!!
        assertEquals(colors.accentInk to TextDecoration.Underline, style.color to style.textDecoration)
    }
}

/** Mutation guard 5: no other kind of address and no file path becomes a link; the text stays as it is. */
internal fun guardRefusedAddresses(render: (String) -> AnnotatedString) {
    val refused = listOf(
        "intent://scan/#Intent;scheme=zxing;end", "file:///etc/hosts", "javascript:alert(1)", "ftp://example.com/a", "tel:112", "content://media/1", "zigmini-notify://a/b",
        "[글](intent://scan/#Intent;end)", "[글](file:///etc/hosts)", "[글](javascript:alert(1))", "[글](mailto:a)", "[글](docs/a.md)", "[글](~/a.md)", "[](~/a)",
        "[글](manual.md)", "[글](operator.ko.md#정리)", "[글](# 절)", "[](#절)",
        "~/Developer/zigmini-gateway/README.md", "/etc/hosts", "~/www.example.com/index.html", "https://", "http:// 주소", "www. 주소", "a.www.b", "github.com/owner",
    )
    for (text in refused) {
        val shown = render(text)
        assertEquals(text, shown.text)
        assertEquals(text, emptyList<Pair<String, String>>(), linksOf(shown))
    }
}

/** Mutation guard 6: a link to a section of the same text shows only its words and opens nothing, except in code. */
internal fun guardSectionLinks(typed: (String) -> AnnotatedString, inline: (String) -> AnnotatedString) {
    val cases = listOf(
        Triple("[모델 계정](#모델-계정)을 봅니다", "모델 계정을 봅니다", "모델 계정을 봅니다"),
        Triple("[맨 위](#), [둘째](#a_(b) \"제목\")", "맨 위, 둘째", "맨 위, 둘째"),
        Triple("[**굵게** $GITHUB](#절)", "**굵게** $GITHUB", "굵게 $GITHUB"),
        Triple("`[글](#절)`", "`[글](#절)`", "[글](#절)"),
    )
    for ((text, asTyped, inAnswer) in cases) {
        val shown = listOf(typed(text), inline(text))
        assertEquals(text, listOf(asTyped, inAnswer), shown.map { it.text })
        assertEquals(text, emptyList<Pair<String, String>>(), shown.flatMap(::linksOf))
    }
    assertEquals(listOf("가 나" to GITHUB), linksOf(inline("[[가](#a) 나]($GITHUB)")))
}

/**
 * Mutation guard 7: a line the user typed has the bold, code and links of an answer, with code inside the bold too, and keeps
 * every mark that is none: of an empty or a loose pair, of a section, of a link with a title.
 */
internal fun guardTypedMarks(typed: (String) -> AnnotatedString, colors: ZigColors) {
    val shown = typed("**굵게 `코드`** `x` [글]($GITHUB) $FLYWHEEL")
    assertEquals("굵게 코드 x 글 $FLYWHEEL", shown.text)
    assertEquals(listOf("글" to GITHUB, FLYWHEEL to FLYWHEEL), linksOf(shown))
    fun shownWith(style: (SpanStyle) -> Boolean) = shown.spanStyles.filter { style(it.item) }.map { shown.text.substring(it.start, it.end) }
    assertEquals(listOf("굵게 코드"), shownWith { it.fontWeight == FontWeight.Bold })
    assertEquals(listOf("코드", "x"), shownWith { it.fontFamily == FontFamily.Monospace && it.color == colors.warnInk })
    for (text in listOf("f(**a, **b)", "** a**", "``a``", "``a`b``", "*a* _b_ __c__", "[글](#절)", "[글]($GITHUB \"제목\")", "arr[i](x)")) {
        assertEquals(text, typed(text).text)
    }
}

private const val DEFAULTED = "the default mask fills this argument in, and the value the call passes for it is that same default"
private const val NO_DEFAULT_BIT = "mask bit 1 stands for a parameter that has no default, so nobody reads it"
private const val STAYS_TRUE = "a boolean that is only tested against zero stays true"

internal object WebAddressMutator : CodeMutator(
    "dev.zigmini.core.LinksKt", { it == "webAddress" || it == "webUrl" },
    mapOf(
        Regex("webAddress@ICONST_0#(0|11):0to-?1") to "ignoreCase of `in` and startIndex of `find`: $DEFAULTED",
        Regex("webAddress@ICONST_2#[01]:2to[13]") to "ignoreCase of `in` and startIndex of `find`: $DEFAULTED",
        Regex("webAddress@ICONST_0#[38]:0to1") to "counts the brackets from the second character on; an address starts with h or w",
        Regex("webUrl@ICONST_1#0:1to2") to STAYS_TRUE,
        Regex("webUrl@ICONST_2#[01]:2to3") to NO_DEFAULT_BIT,
    ),
)

internal object LinkTextMutator : CodeMutator(
    "dev.zigmini.app.ui.ThemeKt", { it == "typedLite" || it.startsWith("inline-") || it.startsWith("webLink") },
    mapOf(
        Regex("typedLite@ICONST_0#1:0to-?1|typedLite@ICONST_1#0:1to[02]") to "the starting capacity of the builder, which grows with the text",
        Regex("typedLite@ICONST_0#[56]:0to-?1|typedLite@BIPUSH#0:6to[57]") to "ignoreCase and limit of `split`: $DEFAULTED",
        Regex("typedLite@ICONST_0#8:0to-?1|typedLite@ICONST_2#0:2to[13]") to "ignoreCase of `startsWith`: $DEFAULTED",
        Regex("typedLite@ICONST_1#2:1to2") to "the line number is only tested against zero",
        Regex("typedLite@ICONST_1#[34]:1to2|inline-[^@$]*@ICONST_1#3:1to2") to STAYS_TRUE,
        Regex("inline-[^@$]*@(ICONST_0#5:0to-?1|ICONST_4#1:4to[35])|inline-[^@]*[$]default@(ICONST_4#0:4to[35]|IFEQ#0:negate)") to "keepMarks: $DEFAULTED",
        Regex("webLink-[^@]*@ICONST_4#0:4to5") to NO_DEFAULT_BIT,
    ),
)

private fun <T> CodeMutator.functionOf(bytes: ByteArray, name: String): (String) -> T {
    val method = load(bytes).getDeclaredMethod(name, String::class.java)
    return { text ->
        try {
            @Suppress("UNCHECKED_CAST")
            method.invoke(null, text) as T
        } catch (e: InvocationTargetException) {
            throw e.targetException
        }
    }
}

/** `typedLite`, `inlineLite` or `typedInline` of [bytes]: a text builder takes the palette it writes its colours from. */
private fun CodeMutator.textOf(bytes: ByteArray, name: String, colors: ZigColors): (String) -> AnnotatedString {
    val method = load(bytes).getDeclaredMethod(name, String::class.java, ZigColors::class.java)
    return { text ->
        try {
            method.invoke(null, text, colors) as AnnotatedString
        } catch (e: InvocationTargetException) {
            throw e.targetException
        }
    }
}

internal fun webAddressGuards(bytes: ByteArray) {
    guardWebAddress(WebAddressMutator.functionOf(bytes, "webAddress"))
    guardWebUrl(WebAddressMutator.functionOf(bytes, "webUrl"))
}

private val PALETTES = listOf(ZigColors.Light, ZigColors.Dark)

/** The guards of the link text in both palettes: the text is the same in each, and only its colours follow the palette. */
internal fun linkTextGuards(bytes: ByteArray) {
    for (colors in PALETTES) {
        val typed = LinkTextMutator.textOf(bytes, "typedLite", colors)
        val inline = LinkTextMutator.textOf(bytes, "inlineLite", colors)
        guardTypedLinks(typed)
        guardAnswerLinks(inline, colors)
        guardRefusedAddresses(typed)
        guardRefusedAddresses(inline)
        guardSectionLinks(typed, inline)
        guardTypedMarks(LinkTextMutator.textOf(bytes, "typedInline", colors), colors)
    }
}

class LinkGuardTest {
    @Test fun anAddressEndsWhereItsSentenceGoesOn() = guardWebAddress(::webAddress)

    @Test fun anAddressOpensWithALowerCaseWebScheme() = guardWebUrl(::webUrl)

    private val dark = ZigColors.Dark

    @Test fun aTextShownAsWrittenKeepsItsMarksAndItsAddressesAreLinks() = guardTypedLinks { typedLite(it, dark) }

    @Test
    fun aLineTheUserTypedLosesOnlyItsRealMarks() {
        for (colors in PALETTES) guardTypedMarks({ typedInline(it, colors) }, colors)
    }

    @Test
    fun anAnswerShowsLinksNextToItsBoldAndCodeInTheColoursOfItsPalette() {
        for (colors in PALETTES) guardAnswerLinks({ inlineLite(it, colors) }, colors)
    }

    @Test
    fun otherAddressesAndFilePathsAreNoLinks() {
        guardRefusedAddresses { typedLite(it, dark) }
        guardRefusedAddresses { inlineLite(it, dark) }
    }

    @Test fun aSectionLinkShowsOnlyItsWords() = guardSectionLinks({ typedLite(it, dark) }, { inlineLite(it, dark) })

    @Test
    fun aSectionLinkShowsItsWordsInEveryKindOfLineButStaysInACodeBlock() {
        val shown = markdownLite("# 제목 [가](#가)\n- 항목 [나](#나)\n1. [다](#다)\n> [라](#라)\n```\n[마](#마)\n```", dark)
        assertEquals("제목 가\n• 항목 나\n1. 다\n라\n[마](#마)", shown.text)
        assertEquals(emptyList<Pair<String, String>>(), linksOf(shown))
    }

    @Test
    fun theMutantLoadersReproduceTheShippedLinks() {
        webAddressGuards(WebAddressMutator.original)
        linkTextGuards(LinkTextMutator.original)
    }

    @Test
    fun anAnswerLinksItsHeadingsListsAndQuotesButNotItsCodeBlocks() {
        val shown = markdownLite("# 제목 $GITHUB\n- 항목 $FLYWHEEL.\n> 인용 [글]($GITHUB)\n```\n$FLYWHEEL\n```", dark)
        assertEquals("제목 $GITHUB\n• 항목 $FLYWHEEL.\n인용 글\n$FLYWHEEL", shown.text)
        assertEquals(listOf(GITHUB to GITHUB, FLYWHEEL to FLYWHEEL, "글" to GITHUB), linksOf(shown))
    }

    @Test
    fun codeInsideBoldLosesItsBackticksInEveryKindOfLine() {
        val shown = markdownLite("# **제목 `a`**\n- **항목 `b`**\n> **인용 `c`**\n**굵게 `d`**는", dark)
        assertEquals("제목 a\n• 항목 b\n인용 c\n굵게 d는", shown.text)
        assertEquals(listOf("a", "b", "c", "d"), shown.spanStyles.filter { it.item.fontFamily == FontFamily.Monospace }.map { shown.text.substring(it.start, it.end) })
    }

    @Test
    fun aLinkOnAFilledButtonKeepsTheColorOfItsText() {
        val shown = markdownLite("설명 $GITHUB", dark, link = Color.Unspecified)
        val style = (shown.getLinkAnnotations(0, shown.length).single().item as LinkAnnotation.Url).styles!!.style!!
        assertEquals(Color.Unspecified to TextDecoration.Underline, style.color to style.textDecoration)
    }
}
