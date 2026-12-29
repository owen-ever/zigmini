package dev.zigmini.core

import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Protocol
import okhttp3.Request
import okhttp3.Response
import okhttp3.ResponseBody.Companion.toResponseBody
import okio.Buffer
import kotlin.test.Test
import kotlin.test.assertContentEquals
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertNull

class FontsApiTest {
    private val seen = mutableListOf<Request>()
    private val id = "0123456789abcdef".repeat(2)
    private val font = GatewayFont(id, "Nanum Gothic", "ttf", 123, listOf(100, 900))
    private val body = """{"selected":"$id","fonts":[{"id":"$id","name":"Nanum Gothic","format":"ttf","size":123,"weights":[100,900]}],"limits":{"maxBytes":20971520,"maxFonts":10}}"""
    private val state = GatewayFonts(id, listOf(font), FontLimits(20_971_520, 10))

    private fun api(code: Int, bytes: ByteArray, type: String = "application/json"): GatewayApi {
        val http = OkHttpClient.Builder().addInterceptor { chain ->
            seen += chain.request()
            Response.Builder().request(chain.request()).protocol(Protocol.HTTP_1_1).code(code).message("x")
                .body(bytes.toResponseBody(type.toMediaType())).build()
        }.build()
        return GatewayApi("http://gateway.test", { "id.secret" }, "zigmini-android/test", http)
    }

    private fun api(code: Int, body: String) = api(code, body.toByteArray())

    @Test fun theStateIsReadWithTheCredentialAndAnOlderGatewayGivesNull() {
        assertEquals(state, api(200, body).fonts())
        assertEquals("http://gateway.test/api/settings/fonts", seen.single().url.toString())
        assertEquals("GET", seen.single().method)
        assertEquals("Bearer id.secret", seen.single().header("Authorization"))
        assertNull(api(404, """{"error":"not_found"}""").fonts())
        assertNull(api(200, "<html>").fonts())
        assertEquals(500, assertFailsWith<GatewayException> { api(500, "").fonts() }.status, "a failing gateway is not an older one")
    }

    @Test fun aPickSendsTheIdOrNullAndARefusalThrows() {
        assertEquals(state, api(200, body).selectFont(id))
        api(200, body).selectFont(null)
        assertEquals(listOf("PUT", "PUT"), seen.map { it.method })
        assertEquals(listOf("""{"selected":"$id"}""", """{"selected":null}"""), seen.map { r -> Buffer().also { r.body!!.writeTo(it) }.readUtf8() })
        assertEquals("font_not_found", assertFailsWith<GatewayException> { api(404, """{"error":"font_not_found"}""").selectFont(id) }.error)
        assertEquals("malformed_fonts", assertFailsWith<GatewayException> { api(200, "{}").selectFont(id) }.error)
    }

    @Test fun aFileIsReadUpToTheLimitAndNoFurther() {
        val bytes = ByteArray(100) { it.toByte() }
        assertContentEquals(bytes, api(200, bytes, "font/ttf").fontFile(id, 100))
        assertEquals("http://gateway.test/api/settings/fonts/$id", seen.single().url.toString())
        assertEquals("font_too_large", assertFailsWith<GatewayException> { api(200, bytes, "font/ttf").fontFile(id, 99) }.error)
        assertEquals("font_not_found", assertFailsWith<GatewayException> { api(404, """{"error":"font_not_found"}""").fontFile(id, 100) }.error)
    }

    @Test fun anIdThatIsNotAFontIdIsNeverPutInAPath() {
        assertFailsWith<IllegalArgumentException> { api(200, "x").fontFile("../language", 100) }
        assertEquals(emptyList(), seen)
    }

    @Test fun thePickIsTheListedFontAndTheStateReadsBackFromItsText() {
        assertEquals(font, state.current)
        assertNull(state.copy(selected = null).current)
        assertNull(state.copy(selected = "f".repeat(32)).current, "a pick that the list lacks shows the default")
        for (kept in listOf(state, state.copy(selected = null), state.copy(fonts = listOf(font.copy(weights = null))))) {
            assertEquals(kept, gatewayFontsOf(GatewayJson.parseToJsonElement(kept.encode())))
        }
    }
}
