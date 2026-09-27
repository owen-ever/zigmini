package dev.zigmini.core

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

class ImagesTest {
    private val server = "http://172.30.1.75:8701"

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
        assertEquals("http://172.30.1.75:8702/zigmini-qr.png", resolveImageUrl("http://127.0.0.1:8702/zigmini-qr.png", server))
        assertEquals("http://172.30.1.75/a.png?x=1", resolveImageUrl("http://localhost/a.png?x=1", server))
        assertEquals("https://dm.zigmini.com:8702/q.png", resolveImageUrl("https://127.0.0.1:8702/q.png", "https://dm.zigmini.com"))
    }

    @Test
    fun otherImagesAreKeptOrResolvedAgainstTheServer() {
        assertEquals("https://example.com/cat.png", resolveImageUrl("https://example.com/cat.png", server))
        assertEquals("http://172.30.1.75:8701/files/a.png", resolveImageUrl("/files/a.png", server))
        assertNull(resolveImageUrl("file:///etc/passwd", server))
        assertNull(resolveImageUrl("data:image/png;base64,AAAA", server))
    }

    @Test
    fun gatewayMediaOnTheMacGoesToTheConfiguredServer() {
        assertEquals("https://dm.zigmini.com/api/media/qr.png", resolveImageUrl("http://127.0.0.1:8700/api/media/qr.png", "https://dm.zigmini.com"))
        assertEquals("http://172.30.1.75:8701/api/media/qr.png", resolveImageUrl("http://localhost:8700/api/media/qr.png", server))
        assertEquals("https://dm.zigmini.com/api/media/qr.png", resolveImageUrl("/api/media/qr.png", "https://dm.zigmini.com"))
    }

    @Test
    fun theDeviceCookieIsOnlyForTheServerOrigin() {
        assertTrue(isServerUrl("https://dm.zigmini.com/api/media/qr.png", "https://dm.zigmini.com"))
        assertTrue(isServerUrl("https://DM.zigmini.com:443/api/media/qr.png", "https://dm.zigmini.com"))
        assertTrue(isServerUrl("http://172.30.1.75:8701/api/media/qr.png", server))
        assertFalse(isServerUrl("http://dm.zigmini.com/api/media/qr.png", "https://dm.zigmini.com"))
        assertFalse(isServerUrl("https://dm.zigmini.com.evil.io/qr.png", "https://dm.zigmini.com"))
        assertFalse(isServerUrl("https://example.com/cat.png", "https://dm.zigmini.com"))
        assertFalse(isServerUrl("http://172.30.1.75:8702/qr.png", server))
    }
}
