package dev.zigmini.core

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull

class ImagesTest {
    private val server = "http://redacted75:8701"

    @Test
    fun splitsImagesOutOfTheAnswerInOrder() {
        val parts = splitImages("설치하세요.\n\n![APK 설치 QR](http://127.0.0.1:8702/zigmini-qr.png)\n\n**설치**")
        assertEquals(
            listOf(
                AnswerPart.Text("설치하세요."),
                AnswerPart.Image("APK 설치 QR", "http://127.0.0.1:8702/zigmini-qr.png"),
                AnswerPart.Text("**설치**"),
            ),
            parts,
        )
    }

    @Test
    fun plainAnswersStayOneTextPart() {
        assertEquals(listOf(AnswerPart.Text("그냥 글 [링크](http://a.b)")), splitImages("그냥 글 [링크](http://a.b)"))
    }

    @Test
    fun loopbackImagesPointAtTheGatewayHost() {
        assertEquals("http://redacted75:8702/zigmini-qr.png", resolveImageUrl("http://127.0.0.1:8702/zigmini-qr.png", server))
        assertEquals("http://redacted75/a.png?x=1", resolveImageUrl("http://localhost/a.png?x=1", server))
        assertEquals("https://redacted:8702/q.png", resolveImageUrl("https://127.0.0.1:8702/q.png", "https://redacted"))
    }

    @Test
    fun otherImagesAreKeptOrResolvedAgainstTheServer() {
        assertEquals("https://example.com/cat.png", resolveImageUrl("https://example.com/cat.png", server))
        assertEquals("http://redacted75:8701/files/a.png", resolveImageUrl("/files/a.png", server))
        assertNull(resolveImageUrl("file:///etc/passwd", server))
        assertNull(resolveImageUrl("data:image/png;base64,AAAA", server))
    }
}
