package dev.zigmini.core

import kotlinx.serialization.json.JsonObject
import okhttp3.OkHttpClient
import okhttp3.Protocol
import okhttp3.Request
import okhttp3.Response
import okhttp3.ResponseBody.Companion.toResponseBody
import java.util.concurrent.TimeUnit
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertFailsWith
import kotlin.test.assertNull
import kotlin.test.assertTrue

class SecurityHoldTransportTest {
    private fun fixture(status: Int, body: String, run: (GatewayApi, MutableList<Request>) -> Unit) {
        val requests = mutableListOf<Request>()
        val client = OkHttpClient.Builder().addInterceptor {
            requests += it.request()
            Response.Builder().request(it.request()).protocol(Protocol.HTTP_1_1).code(status).message("fixture")
                .body(body.toResponseBody()).build()
        }.callTimeout(2, TimeUnit.SECONDS).build()
        try { run(GatewayApi("https://fixture.example", { "fixture-credential" }, "zigmini-android/test", client), requests) }
        finally { client.dispatcher.executorService.shutdownNow(); client.connectionPool.evictAll() }
    }
    private fun Request.json(): JsonObject {
        val buffer = okio.Buffer()
        body!!.writeTo(buffer)
        return GatewayJson.parseToJsonElement(buffer.readUtf8()) as JsonObject
    }

    @Test fun legacySendOmitsRememberAndNewApprovalIncludesExplicitTrue() = fixture(200, """{"id":"h","revision":3,"status":"sent","remembered":true}""") { api, reqs ->
        api.decideSecurityHold("h", true)
        val submission = java.util.UUID.randomUUID().toString()
        api.decideSecurityHold("h", true, true, 1, submission)
        api.decideSecurityHold("h", false)
        assertFalse(reqs[0].json().containsKey("remember"))
        assertEquals(true, reqs[1].json().bool("remember"))
        assertEquals(1, reqs[1].json().int("expectedRevision"))
        assertEquals(submission, reqs[1].json().str("submissionId"))
        assertFalse(reqs[0].json().containsKey("submissionId"))
        assertEquals(false, reqs[2].json().bool("send"))
        assertFalse(reqs[2].json().containsKey("remember"))
        assertEquals("Bearer fixture-credential", reqs[0].header("Authorization"))
    }

    @Test fun httpFailuresRetainAuthoritativeHeldState() {
        for (status in listOf(202, 409, 502, 503)) fixture(status, """{"held":{"id":"h","revision":3,"status":"failed","remembered":true}}""") { api, _ ->
            val result = api.decideSecurityHold("h", true, true)
            assertEquals(status, result.status)
            assertEquals("failed", result.held!!.status)
            assertEquals(true, result.held!!.remembered)
        }
    }

    @Test fun heldListReadsOnlyLiveHolds() = fixture(200, """{"held":[{"id":"a","status":"pending"}]}""") { api, _ ->
        val page = api.securityHolds()
        assertEquals(listOf("a"), page.held.map { it.id })
    }

    @Test fun allowedEndpointSuccessNotLegacyEnabledFlagProvesRememberSupport() {
        fixture(200, """{"revision":0,"values":[]}""") { api, requests ->
            assertTrue(api.securityRememberSupported())
            assertEquals("/api/settings/security-check/allowed-values", requests.single().url.encodedPath)
        }
        fixture(404, """{"error":"not_found"}""") { api, _ -> assertFalse(api.securityRememberSupported()) }
        fixture(200, """{"enabled":true}""") { api, _ -> assertFalse(api.securityRememberSupported()) }
    }

    @Test fun deletionCarriesDisplayedRevisionAndEncodedIdentity() = fixture(200, """{"revision":4,"removed":1}""") { api, reqs ->
        api.removeSecurityAllowedValue("value/id", 3)
        api.removeSecurityAllowedValue(null, 4)
        assertTrue(reqs[0].url.encodedPath.endsWith("value%2Fid"))
        assertEquals(3, reqs[0].json().int("expectedRevision"))
        assertEquals(4, reqs[1].json().int("expectedRevision"))
        assertEquals("DELETE", reqs[1].method)
    }

    @Test fun baselineGetUsesAuthenticatedAppEndpointAndDecodesTerms() = fixture(200,
        """{"revision":7,"baselineId":"fixture-baseline","terms":[{"id":"term-id","value":"synthetic-term","addedAt":"2026-10-31T00:00:00Z"}],"auto":{"home":"~","user":"fixture"},"exportedAt":null,"exportError":null}"""
    ) { api, requests ->
        val page = api.securityBaseline()
        assertEquals(7, page.revision)
        assertEquals(listOf(SecurityBaselineTerm("term-id", "synthetic-term", "2026-10-31T00:00:00Z")), page.terms)
        assertEquals("GET", requests.single().method)
        assertEquals("/api/settings/security-check/baseline", requests.single().url.encodedPath)
        assertEquals("Bearer fixture-credential", requests.single().header("Authorization"))
    }

    @Test fun baselineDeleteUsesExactMethodEncodedPathAndRevisionOnlyBody() = fixture(200,
        """{"revision":8,"removed":1}"""
    ) { api, requests ->
        api.removeSecurityBaselineTerm("term/id", 7)
        val request = requests.single()
        assertEquals("DELETE", request.method)
        assertEquals("/api/settings/security-check/baseline/term%2Fid", request.url.encodedPath)
        assertEquals(GatewayJson.parseToJsonElement("""{"expectedRevision":7}"""), request.json())
        assertEquals("Bearer fixture-credential", request.header("Authorization"))
    }

    @Test fun missingDetailDoesNotBecomeDroppedAndTerminalDetailCanRecoverOutcome() {
        fixture(200, """{"id":"h","outcome":"sent"}""") { api, _ ->
            assertNull(api.decideSecurityHold("h", true).held)
            assertFailsWith<GatewayException> { api.securityHold("h") }
        }
        fixture(404, """{"error":"held_not_found"}""") { api, _ ->
            assertNull(api.decideSecurityHold("h", false).held)
            assertNull(api.securityHold("h"))
        }
        fixture(200, """{"id":"h","revision":4,"status":"sent","remembered":true}""") { api, requests ->
            assertEquals("sent", api.securityHold("h")!!.status)
            assertEquals("/api/security-check/held/h", requests.single().url.encodedPath)
            assertEquals("GET", requests.single().method)
        }
    }
}
