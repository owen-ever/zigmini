package dev.zigmini.core

import dev.zigmini.core.strings.StatusGatewaysStrings
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Protocol
import okhttp3.Request
import okhttp3.Response
import okhttp3.ResponseBody.Companion.toResponseBody
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertNull

/** `GET /api/resources` (improvement 953). The rules of its values and words are guarded in the app module (ResourcesGuardTest), where the mutator is. */
class ResourcesApiTest {
    private val seen = mutableListOf<Request>()

    private fun api(code: Int, body: String): GatewayApi {
        val http = OkHttpClient.Builder().addInterceptor { chain ->
            seen += chain.request()
            Response.Builder().request(chain.request()).protocol(Protocol.HTTP_1_1).code(code).message("x")
                .body(body.toResponseBody("application/json".toMediaType())).build()
        }.build()
        return GatewayApi("http://gateway.test", { "id.secret" }, "zigmini-android/test", http)
    }

    @Test fun theResourcesAreReadWithTheCredentialAndOnlyWithAGet() {
        val body = """{"at":"2026-12-31T01:00:15.000Z","cpu":{"share":0.25,"cores":10},"memory":{"usedBytes":17179869184,"totalBytes":25769803776},
            "disk":{"usedBytes":620000000000,"totalBytes":994662584320},"diskWrites":{"bytesPerSecond":2000},"engine":{"usedBytes":1288490188}}"""
        assertEquals(Resources(0.25, Amount(17_179_869_184, 25_769_803_776), Amount(620_000_000_000, 994_662_584_320), 1_288_490_188), api(200, body).resources())
        assertEquals(listOf("http://gateway.test/api/resources", "GET", "Bearer id.secret"), seen.single().let { listOf(it.url.toString(), it.method, it.header("Authorization")) })
    }

    @Test fun anOlderGatewayIsNullAndARefusalOrAMalformedAnswerThrows() {
        assertNull(api(404, "not found").resources())
        assertEquals("device_not_approved", assertFailsWith<GatewayException> { api(401, """{"error":"device_not_approved"}""").resources() }.error)
        for (body in listOf("", "[]", "7")) assertEquals("malformed_resources", assertFailsWith<GatewayException> { api(200, body).resources() }.error)
    }

    @Test fun everyTextOfTheGatewayListHasBothLanguages() = assertEquals(emptyList(), I18n.blankKeys(StatusGatewaysStrings))
}
