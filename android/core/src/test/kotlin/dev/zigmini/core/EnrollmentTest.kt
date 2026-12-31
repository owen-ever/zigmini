package dev.zigmini.core

import com.sun.net.httpserver.HttpServer
import java.net.InetSocketAddress
import java.net.URLEncoder
import java.util.concurrent.ConcurrentLinkedQueue
import kotlin.test.AfterTest
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

class EnrollmentTest {
    private class Seen(val path: String, val auth: String?, val cookie: String?, val agent: String?, val body: String)

    private val seen = ConcurrentLinkedQueue<Seen>()
    private val replies = ConcurrentLinkedQueue<Pair<Int, String>>()
    private val server = HttpServer.create(InetSocketAddress("127.0.0.1", 0), 0).apply {
        createContext("/") { ex ->
            val h = ex.requestHeaders
            seen += Seen(ex.requestURI.path, h.getFirst("Authorization"), h.getFirst("Cookie"), h.getFirst("User-Agent"), ex.requestBody.readBytes().toString(Charsets.UTF_8))
            val (code, json) = replies.poll() ?: (500 to """{"error":"unexpected_request"}""")
            val bytes = json.toByteArray()
            ex.sendResponseHeaders(code, if (bytes.isEmpty()) -1 else bytes.size.toLong())
            ex.responseBody.use { if (bytes.isNotEmpty()) it.write(bytes) }
        }
        start()
    }
    private val base = "http://127.0.0.1:${server.address.port}"

    @AfterTest
    fun stop() = server.stop(0)

    private val token = "A".repeat(43)
    private val id = "0123456789abcdef0123456789abcdef"

    private fun payload(u: String = "http://100.101.102.103:8701", v: String = "1", t: String = token, g: String = id, n: String? = "지그") =
        "zigmini://enroll?" + listOfNotNull("v" to v, "u" to u, "t" to t, "g" to g, n?.let { "n" to it })
            .joinToString("&") { (k, value) -> "$k=${URLEncoder.encode(value, Charsets.UTF_8)}" }

    @Test
    fun theGatewaysPayloadParsesIntoAddressTokenIdAndName() {
        assertEquals(EnrollPayload("http://100.101.102.103:8701", token, id, "지그"), parseEnrollPayload(payload()))
        assertEquals("https://zig.example.com", parseEnrollPayload(payload(u = "https://zig.example.com/"))?.baseUrl, "trailing slash is dropped")
        assertNull(parseEnrollPayload(payload(n = null))?.agentName)
        assertEquals("지그 미니", parseEnrollPayload(payload(n = "지그 미니"))?.agentName, "a space in the name arrives as +")
    }

    @Test
    fun malformedPayloadsAreRefused() {
        assertNull(parseEnrollPayload(payload(v = "2")), "another version")
        assertNull(parseEnrollPayload(payload(u = "ftp://192.168.0.7")), "not http(s)")
        assertNull(parseEnrollPayload(payload(u = "http://203.0.113.5:8701")), "external plain http")
        assertNull(parseEnrollPayload(payload(t = "short")), "token too short")
        assertNull(parseEnrollPayload(payload(t = "$token;rm")), "token with other characters")
        assertNull(parseEnrollPayload(payload(g = "../evil")), "gateway id that is not a file name")
        assertNull(parseEnrollPayload(payload().replace("zigmini://", "https://")), "another scheme")
        assertNull(parseEnrollPayload(payload() + "&v=1"), "repeated field")
        assertNull(parseEnrollPayload(payload() + "&=x"), "empty key")
        assertNull(parseEnrollPayload(payload().replace("&g=$id", "")), "missing gateway id")
        assertNull(parseEnrollPayload("지그미니"), "plain text")
    }

    @Test
    fun aVersionOneTextNeedsHttpsOrATailscaleAddress() {
        fun tailscale(third: String, rest: String) = "http://[${listOf("fd7a", "115c", third).joinToString(":")}:$rest]:8701"
        val home = listOf(
            "http://10.0.0.1:8701", "http://172.16.0.1:8701", "http://172.31.255.1:8701", "http://192.168.1.10:8701", "http://mac-mini.local:8701",
            "http://[fd12:3456::1]:8701", "http://[fc00::1]:8701", tailscale("a1e1", ":1"),
        )
        assertEquals(emptyList(), home.filter { parseEnrollPayload(payload(u = it)) != null }, "an unencrypted home address is refused")
        assertEquals(emptyList(), home.filterNot(::isAllowedGatewayUrl), "an enrolled phone and an address typed by hand still use it")
        for (ok in listOf(
            "https://zig.example.com", "https://192.168.1.10:8702", "http://zig.tail1234.ts.net:8701", "http://100.64.0.1:8701", "http://100.127.255.254:8701",
            tailscale("a1e0", ":1"), tailscale("a1e0", "ab12:4843:cd96:6258:b240"),
        )) assertEquals(ok, parseEnrollPayload(payload(u = ok))?.baseUrl)
    }

    @Test
    fun plainHttpIsOnlyForHomeAndPrivateAddresses() {
        for (ok in listOf(
            "https://203.0.113.5:8701", "https://zig.example.com", "http://10.0.0.1:8701", "http://172.16.0.1", "http://172.31.255.1",
            "http://192.168.1.10:8701", "http://100.64.0.1", "http://100.127.255.254", "http://zig.tail1234.ts.net:8701",
            "http://mac-mini.local:8701", "http://[fd12:3456::1]:8701", "http://[fc00::1]",
        )) assertTrue(isAllowedGatewayUrl(ok), ok)
        for (no in listOf(
            "http://203.0.113.5:8701", "http://zig.example.com", "http://172.15.0.1", "http://172.32.0.1", "http://100.63.0.1",
            "http://100.128.0.1", "http://11.0.0.1", "http://192.169.0.1", "http://127.0.0.1:8701", "http://[2001:db8::1]",
            "http://[fe80::1]", "http://ts.net.example.com", "not a url", "",
        )) assertFalse(isAllowedGatewayUrl(no), no)
    }

    @Test
    fun theListKeepsOneActiveGatewayAndSurvivesARoundTrip() {
        val a = GatewayEntry("a", "http://10.0.0.1:8701", 1)
        val b = GatewayEntry("b", "http://10.0.0.2:8701", 2)
        val list = GatewayList().with(a).with(b)
        assertEquals("b", list.active)
        assertEquals(list, GatewayList.decode(list.encode()))
        assertEquals("a", list.select("a").active)
        assertEquals("b", list.select("missing").active, "an unknown id changes nothing")
        assertEquals(GatewayList(listOf(a), "a"), list.without("b"), "removing the active one activates the first left")
        assertEquals(GatewayList(listOf(b), "b"), list.without("a"))
        assertEquals(GatewayList(), GatewayList(listOf(a), "a").without("a"))
        val again = list.with(b.copy(baseUrl = "https://zig.example.com"))
        assertEquals(listOf("a", "b"), again.entries.map { it.gatewayId }, "a new enrollment of b replaces b in place")
        assertEquals("https://zig.example.com", again.activeEntry?.baseUrl)
        assertEquals(GatewayList(), GatewayList.decode("not json"))
        assertEquals(GatewayList(), GatewayList.decode(null))
    }

    @Test
    fun aListSavedBeforeFingerprintsLoadsAndANewOneKeepsThem() {
        val saved = """{"entries":[{"gatewayId":"a","baseUrl":"http://192.168.0.7:8701","addedAt":1,"name":"Zig"}],"active":"a"}"""
        assertEquals(GatewayList(listOf(GatewayEntry("a", "http://192.168.0.7:8701", 1, name = "Zig")), "a"), GatewayList.decode(saved))
        val pinned = GatewayList().with(GatewayEntry("a", "https://192.168.0.7:8702", 1, pin = "A".repeat(43)))
        assertEquals("A".repeat(43), GatewayList.decode(pinned.encode()).activeEntry?.pin)
    }

    @Test
    fun aMovedGatewayTakesItsRealIdOnceItAnswers() {
        val old = legacyGatewayEntry("http://192.168.0.7:8701/", hasCredential = true, now = 5)!!
        assertEquals(GatewayEntry(provisionalGatewayId("http://192.168.0.7:8701"), "http://192.168.0.7:8701", 5, legacyCookie = true), old)
        assertNull(legacyGatewayEntry("http://192.168.0.7:8701", hasCredential = false, now = 5))
        assertNull(legacyGatewayEntry(" ", hasCredential = true, now = 5))
        val list = GatewayList().with(GatewayEntry("other", "http://10.0.0.9", 1)).with(old)
        val confirmed = list.confirm(old.gatewayId, id)
        assertEquals(id, confirmed.active)
        assertEquals(GatewayEntry(id, old.baseUrl, 5), confirmed.activeEntry)
        val taken = list.confirm(old.gatewayId, "other")
        assertEquals(old.gatewayId, taken.active, "an id already in the list is not taken twice")
        assertFalse(taken.activeEntry!!.legacyCookie)
    }

    @Test
    fun provisionalIdsAreSixteenHexDigitsOfTheAddress() {
        val pid = provisionalGatewayId("http://192.168.0.7:8701/")
        assertEquals(pid, provisionalGatewayId(" http://192.168.0.7:8701"))
        assertTrue(Regex("^[0-9a-f]{16}$").matches(pid), pid)
        assertTrue(isGatewayId(pid))
        assertTrue(pid != provisionalGatewayId("http://192.168.0.8:8701"))
    }

    @Test
    fun requestsSendBearerAndTheCookieOnlyWhileTheEntryNeedsIt() {
        var legacy = true
        val api = GatewayApi(base, { "dev.secret" }, "zigmini-android/test", legacyCookie = { legacy })
        replies += 200 to """{"state":"approved"}"""
        api.status()
        legacy = false
        replies += 200 to """{"state":"approved"}"""
        api.status()
        val (first, second) = seen.toList()
        assertEquals("Bearer dev.secret", first.auth)
        assertEquals("zgw_device=dev.secret", first.cookie)
        assertEquals("Bearer dev.secret", second.auth)
        assertNull(second.cookie)
    }

    @Test
    fun theGatewayInfoIsNullOnAnOlderGatewayAndAnErrorOtherwise() {
        val api = GatewayApi(base, { "dev.secret" }, "zigmini-android/test")
        replies += 200 to """{"gatewayId":"$id","agentName":"지그","agentIcon":3,"version":"0.7.0"}"""
        assertEquals(GatewayInfo(id, "지그", "0.7.0"), api.gateway())
        replies += 404 to ""
        assertNull(api.gateway())
        replies += 401 to """{"error":"device_not_approved"}"""
        assertEquals("device_not_approved", assertFailsWith<GatewayException> { api.gateway() }.error)
        replies += 200 to """{"gatewayId":"../x"}"""
        assertEquals("malformed_gateway", assertFailsWith<GatewayException> { api.gateway() }.error)
    }

    @Test
    fun theExchangeSendsNoCredentialAndReturnsTheNewOne() {
        val api = GatewayApi(base, { "should.not.be.sent" }, "zigmini-android/test")
        replies += 200 to """{"deviceId":"d1","credential":"d1.s","gatewayId":"$id"}"""
        assertEquals(EnrollResult("d1", "d1.s", id), api.exchange(token, "지그미니 앱 · Pixel", "Pixel"))
        val req = seen.single()
        assertEquals("/api/enroll/exchange", req.path)
        assertNull(req.auth)
        assertNull(req.cookie)
        assertEquals("zigmini-android/test", req.agent)
        assertEquals("""{"token":"$token","deviceName":"지그미니 앱 · Pixel","model":"Pixel"}""", req.body)
        replies += 200 to """{"deviceId":"d1","credential":"d1.s","gatewayId":"$id"}"""
        api.exchange(token, "n", "m", "old.s")
        assertEquals("""{"token":"$token","deviceName":"n","model":"m","replaces":"old.s"}""", seen.last().body)
        replies += 410 to """{"error":"token_used"}"""
        val used = assertFailsWith<GatewayException> { api.exchange(token, "n", "m") }
        assertEquals(410 to "token_used", used.status to used.error)
    }
}
