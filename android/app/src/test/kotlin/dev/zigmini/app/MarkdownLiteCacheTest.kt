package dev.zigmini.app

import dev.zigmini.app.ui.MarkdownBlock
import dev.zigmini.app.ui.MarkdownLiteCache
import dev.zigmini.app.ui.ZigColors
import dev.zigmini.app.ui.markdownBlocks
import dev.zigmini.app.ui.markdownLite
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotEquals
import org.junit.Test

class MarkdownLiteCacheTest {
    private val answer = "# 제목\r\n- 항목 **굵게**\n  * 안쪽 `코드`\n> 인용\n[글](https://example.com/a) https://example.com/b에서\n\n```kotlin\nval x = 1\n# 펜스 안\n```\n#\n끝 줄\r\rCR 줄\n"

    private val colors = ZigColors.Dark

    @Test
    fun aGrowingAnswerRendersExactlyAsAFullParseAtEveryLength() {
        val cache = MarkdownLiteCache(colors)
        for (end in 0..answer.length) {
            val shown = answer.substring(0, end) + " ▍"
            assertEquals("length $end", markdownLite(shown, colors), cache.render(shown))
        }
    }

    /** A text builder cannot read the theme: the cache writes the colours of the palette it was made with, so another theme needs a new cache. */
    @Test
    fun aCacheWritesTheColoursOfThePaletteItWasMadeWith() {
        for (palette in listOf(ZigColors.Light, ZigColors.Dark)) assertEquals(markdownLite(answer, palette), MarkdownLiteCache(palette).render(answer))
        assertNotEquals("the code and the link of an answer differ between the themes", markdownLite(answer, ZigColors.Light), markdownLite(answer, ZigColors.Dark))
    }

    @Test
    fun aTextThatDoesNotContinueThePreviousOneStartsOver() {
        val cache = MarkdownLiteCache(colors)
        cache.render("```\n코드\n열린 펜스")
        assertEquals(markdownLite("# 새 답\n본문", colors), cache.render("# 새 답\n본문"))
        assertEquals(markdownLite("# 새 답\n본문\n- 더", colors), cache.render("# 새 답\n본문\n- 더"))
    }

    @Test
    fun anAnswerWithoutAPipeIsItsOneTextBlock() {
        val text = "a\n\n- list\n```\ncode\n```\n"
        assertEquals(listOf(MarkdownBlock.Text(text)), markdownBlocks(text))
    }
}
