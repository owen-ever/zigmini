package dev.zigmini.app

import dev.zigmini.app.ui.MarkdownBlock
import dev.zigmini.app.ui.TableAlign
import dev.zigmini.app.ui.markdownBlocks
import org.junit.Assert.assertEquals
import org.junit.Test

/** The blocks of a chat answer with its pictures, which may still be written: the shipped `markdownBlocks`, or a code mutant of it. */
internal typealias AnswerBlocks = (text: String, growing: Boolean) -> List<MarkdownBlock>

internal val shippedAnswerBlocks: AnswerBlocks = { text, growing -> markdownBlocks(text, copyable = true, pictures = true, growing = growing) }

private const val EXAMPLE = "![설명](https://example.com/a.png)"
private const val REAL = "![그림](/api/media/a.png)"
private val PICTURE = MarkdownBlock.Picture("그림", "/api/media/a.png")

private fun words(text: String) = MarkdownBlock.Text(text)

/** Mutation guard 1: a picture outside code is a block in its place, and the text on each side of it is read on its own. */
internal fun guardPicturesStandInTheirPlace(blocks: AnswerBlocks) {
    val oneColumn = listOf(TableAlign.Start)
    for (growing in listOf(false, true)) {
        fun check(text: String, vararg shown: MarkdownBlock) = assertEquals("$text growing=$growing", shown.toList(), blocks(text, growing))
        check("설치하세요.\n\n$REAL\n\n**설치**", words("설치하세요."), PICTURE, words("**설치**"))
        check("앞 $REAL 뒤\n", words("앞 "), PICTURE, words(" 뒤"))
        check("![](<https://example.com/가.png> \"제목\")\n\n$REAL$REAL", MarkdownBlock.Picture("", "https://example.com/가.png"), PICTURE, PICTURE)
        check("그냥 글 [링크](https://example.com)\n", words("그냥 글 [링크](https://example.com)\n"))
        check("느낌표![이것] 뒤\n", words("느낌표![이것] 뒤\n"))
        check("\u0000\n$REAL", words("\u0000"), PICTURE)
        check("```\n가\n```\n$REAL\n```\n나\n```", MarkdownBlock.Code("가"), PICTURE, MarkdownBlock.Code("나"))
        check("> 앞\n> $REAL\n> 뒤", MarkdownBlock.Quote("앞\n"), PICTURE, MarkdownBlock.Quote("뒤"))
        check("| 전 |\n| - |\n| $REAL |\n| 끝 |", MarkdownBlock.Table(listOf("전"), oneColumn, emptyList()), words("| "), PICTURE, words(" |\n| 끝 |"))
    }
}

/** Mutation guard 2: a picture mark in a code block, also one in a list or a quote, or in code in a line is no picture and cuts nothing. */
internal fun guardPictureMarksInCodeStay(blocks: AnswerBlocks) {
    for (growing in listOf(false, true)) {
        fun check(text: String, vararg shown: MarkdownBlock) = assertEquals("$text growing=$growing", shown.toList(), blocks(text, growing))
        check("```markdown\n앞 줄\n$EXAMPLE\n뒤 줄\n```\n이어지는 설명", MarkdownBlock.Code("앞 줄\n$EXAMPLE\n뒤 줄"), words("이어지는 설명"))
        check("```\n$EXAMPLE", MarkdownBlock.Code(EXAMPLE))
        check("````\n```\n$EXAMPLE\n```\n````\n\n$REAL", MarkdownBlock.Code("```\n$EXAMPLE\n```"), PICTURE)
        check("1. 예\n   ```\n   $EXAMPLE\n   ```\n$REAL", words("1. 예"), MarkdownBlock.Code(EXAMPLE), PICTURE)
        check("가\n> 나\n> ```\n> $EXAMPLE\n> ```\n> $REAL", words("가"), MarkdownBlock.Quote("나\n```\n$EXAMPLE\n```\n"), PICTURE)
        check("> > ```\n> > $EXAMPLE\n> > ```", MarkdownBlock.Quote("> ```\n> $EXAMPLE\n> ```"))
        check("`$EXAMPLE` 뒤 $REAL `$EXAMPLE`", words("`$EXAMPLE` 뒤 "), PICTURE, words(" `$EXAMPLE`"))
        check("`` `$EXAMPLE` `` 끝", words("`` `$EXAMPLE` `` 끝"))
        val table = MarkdownBlock.Table(listOf("글", "뜻"), listOf(TableAlign.Start, TableAlign.Start), listOf(listOf("`$EXAMPLE`", "그림")))
        check("| 글 | 뜻 |\n| - | - |\n| `$EXAMPLE` | 그림 |", table)
    }
}

/** Mutation guard 3: while an answer is written, a backtick in its last line may begin code, so a picture behind it waits. */
internal fun guardAnOpenBacktickWaits(blocks: AnswerBlocks) {
    val open = "앞 `$REAL"
    assertEquals(listOf(words(open)), blocks(open, true))
    assertEquals(listOf(words("앞 `"), PICTURE), blocks(open, false))
    assertEquals(listOf(words("앞 `"), PICTURE, words(" 뒤 `")), blocks("앞 `\n$REAL 뒤 `", true))
}

private const val PICTURE_TARGET = "dev.zigmini.app.ui.MarkdownKt"

private fun isPictureRule(name: String) = name.startsWith("cutAtPictures") || name == "codeLines"

/** Mutants that no text can show, by their site in the compiled MarkdownKt. A recompile that moves a site shows up as a survivor. */
private val PICTURE_EQUIVALENT = mapOf(
    Regex("cutAtPictures@ICONST_0#0:.*") to "the ignoreCase of contains, which the call leaves out: its mask 2 is that bit, so false replaces this value",
    Regex("cutAtPictures@ICONST_0#1:.*") to "the startIndex of findAll, which the call leaves out: its mask 2 is that bit, so 0 replaces this value",
    Regex("cutAtPictures@ICONST_2#[01]:.*") to
        "the masks of contains and findAll: 3 adds the bit of the text, which has no default and is never read; 1 takes the 0 beside it, which is the default",
    Regex("cutAtPictures@ICONST_M1#0:.*") to "what indexOfLast gives when no line begins before the mark: the first line begins at 0, so there is always one",
    Regex("cutAtPictures[$]flush@ICONST_0#[234]:.*") to "typed, pictures and growing of markdownBlocks, which the call leaves out: its mask 28 has their bits, so false replaces them",
    Regex("cutAtPictures[$]flush@BIPUSH#1:28to29") to "the mask of markdownBlocks: 29 adds the bit of the text, which has no default and is never read",
) + nullReturns(PICTURE_TARGET, ::isPictureRule)

internal object AnswerPictureMutator : CodeMutator(PICTURE_TARGET, ::isPictureRule, PICTURE_EQUIVALENT)

internal fun answerBlocksOf(bytes: ByteArray): AnswerBlocks {
    val split = AnswerPictureMutator.load(bytes).declaredMethods.single { it.name == "markdownBlocks" }
    return { text, growing ->
        @Suppress("UNCHECKED_CAST")
        invoke(split, text, true, false, true, growing) as List<MarkdownBlock>
    }
}

internal fun answerPictureGuards(bytes: ByteArray) {
    val blocks = answerBlocksOf(bytes)
    guardPicturesStandInTheirPlace(blocks)
    guardPictureMarksInCodeStay(blocks)
    guardAnOpenBacktickWaits(blocks)
}

class AnswerPictureGuardTest {
    @Test fun aPictureStandsInItsPlaceAndTheTextBesideItIsReadOnItsOwn() = guardPicturesStandInTheirPlace(shippedAnswerBlocks)

    @Test fun aPictureMarkInCodeStaysInTheCode() = guardPictureMarksInCodeStay(shippedAnswerBlocks)

    @Test fun aPictureBehindAnOpenBacktickWaitsForTheEndOfItsLine() = guardAnOpenBacktickWaits(shippedAnswerBlocks)

    @Test
    fun noExampleIsAPictureAtAnyLengthOfAGrowingAnswer() {
        val answer = "줄 `$EXAMPLE` 뒤\n```\n$EXAMPLE\n```\n> ```\n> $EXAMPLE\n> ```\n`` `$EXAMPLE` ``\n$REAL\n끝"
        for (end in 0..answer.length) {
            val pictures = shippedAnswerBlocks(answer.substring(0, end), true).filterIsInstance<MarkdownBlock.Picture>()
            assertEquals("length $end", if (end < answer.indexOf(REAL) + REAL.length) emptyList() else listOf(PICTURE), pictures)
        }
    }

    @Test
    fun aTextThatShowsNoPictureKeepsTheMark() {
        assertEquals(listOf(words(REAL)), markdownBlocks(REAL))
        assertEquals(listOf(words(REAL)), markdownBlocks(REAL, copyable = true))
    }

    @Test fun theMutantLoaderReproducesTheShippedRule() = answerPictureGuards(AnswerPictureMutator.original)

    @Test
    fun everyExcludedMutantStillExists() {
        val ids = AnswerPictureMutator.all().map { it.id }
        assertEquals(emptyList<Regex>(), PICTURE_EQUIVALENT.keys.filter { site -> ids.none(site::matches) })
    }
}
