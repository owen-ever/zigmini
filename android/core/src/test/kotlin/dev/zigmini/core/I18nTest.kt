package dev.zigmini.core

import kotlinx.serialization.json.Json
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Protocol
import okhttp3.Request
import okhttp3.Response
import okhttp3.ResponseBody.Companion.toResponseBody
import okio.Buffer
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertNull

class I18nTest {
    private val dict = mapOf(
        "test.hello" to ("Hello {name}" to "{name}님, 안녕하세요"),
        "test.onlyEn" to ("Only English" to ""),
    )

    @Test fun theChosenLanguageIsUsedAndPlaceholdersAreFilled() {
        assertEquals("Hello Zig", I18n.t(dict, "test.hello", UiLanguage.EN, "name" to "Zig"))
        assertEquals("Zig님, 안녕하세요", I18n.t(dict, "test.hello", UiLanguage.KO, "name" to "Zig"))
        assertEquals("{name}님, 안녕하세요", I18n.t(dict, "test.hello", UiLanguage.KO, "other" to "x"))
    }

    @Test fun aBlankOrMissingStringFallsBackToEnglishThenTheKey() {
        assertEquals("Only English", I18n.t(dict, "test.onlyEn", UiLanguage.KO))
        assertEquals("test.missing", I18n.t(dict, "test.missing", UiLanguage.KO))
        assertEquals("test.blank", I18n.t(mapOf("test.blank" to (" " to "")), "test.blank", UiLanguage.EN))
    }

    @Test fun blankKeysListsEveryKeyWithABlankSide() {
        assertEquals(listOf("test.onlyEn"), I18n.blankKeys(dict))
        assertEquals(listOf("a", "b"), I18n.blankKeys(mapOf("b" to ("" to "나"), "a" to ("A" to " "), "c" to ("C" to "다"))))
    }

    @Test fun theWireValueIsParsedFromTheApiAndTheEvent() {
        assertEquals(UiLanguage.KO, uiLanguageOf(Json.parseToJsonElement("""{"language":"ko"}""")))
        assertEquals(UiLanguage.EN, uiLanguageOf(Json.parseToJsonElement("""{"language":"en"}""")))
        assertNull(uiLanguageOf(Json.parseToJsonElement("""{"language":"KO"}""")))
        assertNull(uiLanguageOf(Json.parseToJsonElement("""["ko"]""")))
        assertNull(uiLanguageOf(null))
    }

    private val seen = mutableListOf<Request>()

    private fun api(code: Int, body: String): GatewayApi {
        val http = OkHttpClient.Builder().addInterceptor { chain ->
            seen += chain.request()
            Response.Builder().request(chain.request()).protocol(Protocol.HTTP_1_1).code(code).message("x")
                .body(body.toResponseBody("application/json".toMediaType())).build()
        }.build()
        return GatewayApi("http://gateway.test", { null }, "zigmini-android/test", http)
    }

    @Test fun theLanguageIsReadWithTheGivenCredentialAndAnOlderGatewayGivesNull() {
        assertEquals(GatewayLanguage(UiLanguage.KO, windows = false), api(200, """{"language":"ko"}""").uiLanguage(mapOf("Authorization" to "Bearer id.secret")))
        val request = seen.single()
        assertEquals("http://gateway.test/api/settings/language", request.url.toString())
        assertEquals("GET", request.method)
        assertEquals("Bearer id.secret", request.header("Authorization"))
        assertEquals("zigmini-android/test", request.header("User-Agent"))
        assertNull(api(404, """{"error":"not_found"}""").uiLanguage(emptyMap()))
        assertNull(api(200, "not json").uiLanguage(emptyMap()))
    }

    @Test fun theLanguageAnswerSaysThatTheGatewayRunsOnWindows() {
        assertEquals(GatewayLanguage(UiLanguage.EN, windows = true), api(200, """{"language":"en","windows":true}""").uiLanguage(emptyMap()))
        for (other in listOf("false", "\"true\"", "1", "null", "{}"))
            assertEquals(GatewayLanguage(UiLanguage.EN, windows = false), gatewayLanguageOf(Json.parseToJsonElement("""{"language":"en","windows":$other}""")), other)
        assertNull(gatewayLanguageOf(Json.parseToJsonElement("""{"windows":true}""")))
    }

    @Test fun savingPutsTheWireValueAndARefusalThrows() {
        assertEquals(UiLanguage.EN, api(200, """{"language":"en"}""").saveUiLanguage(UiLanguage.EN, emptyMap()))
        val request = seen.single()
        assertEquals("PUT", request.method)
        assertEquals("""{"language":"en"}""", Buffer().also { request.body!!.writeTo(it) }.readUtf8())
        val refused = assertFailsWith<GatewayException> { api(400, """{"error":"unknown_language"}""").saveUiLanguage(UiLanguage.KO, emptyMap()) }
        assertEquals("unknown_language", refused.error)
        assertEquals("malformed_language", assertFailsWith<GatewayException> { api(200, "{}").saveUiLanguage(UiLanguage.KO, emptyMap()) }.error)
    }
}
