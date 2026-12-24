package dev.zigmini.app

import dev.zigmini.app.ui.MarkdownBlock
import dev.zigmini.app.ui.MarkdownLiteCache
import dev.zigmini.app.ui.markdownBlocks
import dev.zigmini.app.ui.markdownLite
import org.junit.Assert.assertEquals
import org.junit.Test

class MarkdownLiteCacheTest {
    private val answer = "# 제목\r\n- 항목 **굵게**\n  * 안쪽 `코드`\n> 인용\n[글](https://example.com/a) https://example.com/b에서\n\n```kotlin\nval x = 1\n# 펜스 안\n```\n#\n끝 줄\r\rCR 줄\n"

    @Test
    fun aGrowingAnswerRendersExactlyAsAFullParseAtEveryLength() {
        val cache = MarkdownLiteCache()
        for (end in 0..answer.length) {
            val shown = answer.substring(0, end) + " ▍"
            assertEquals("length $end", markdownLite(shown), cache.render(shown))
        }
    }

    @Test
    fun aTextThatDoesNotContinueThePreviousOneStartsOver() {
        val cache = MarkdownLiteCache()
        cache.render("```\n코드\n열린 펜스")
        assertEquals(markdownLite("# 새 답\n본문"), cache.render("# 새 답\n본문"))
        assertEquals(markdownLite("# 새 답\n본문\n- 더"), cache.render("# 새 답\n본문\n- 더"))
    }

    @Test
    fun anAnswerWithoutAPipeIsItsOneTextBlock() {
        val text = "a\n\n- list\n```\ncode\n```\n"
        assertEquals(listOf(MarkdownBlock.Text(text)), markdownBlocks(text))
    }
}
