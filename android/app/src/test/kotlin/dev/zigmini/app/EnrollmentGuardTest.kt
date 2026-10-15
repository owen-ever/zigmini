package dev.zigmini.app

import dev.zigmini.core.EnrollPayload
import dev.zigmini.core.GatewayEntry
import dev.zigmini.core.isAllowedGatewayUrl
import dev.zigmini.core.isEnrollToken
import dev.zigmini.core.isGatewayId
import dev.zigmini.core.legacyGatewayEntry
import dev.zigmini.core.parseEnrollPayload
import dev.zigmini.core.provisionalGatewayId
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.net.URLEncoder

/** The enrollment rules of `dev.zigmini.core.EnrollmentKt` (improvements 88, 89): the shipped functions or one code mutant. */
internal class EnrollRule(
    val parse: (String) -> EnrollPayload?,
    val allowed: (String) -> Boolean,
    val provisional: (String) -> String,
    val legacy: (String?, Boolean, Long) -> GatewayEntry?,
    val isId: (String) -> Boolean,
    val isToken: (String) -> Boolean,
)

internal val shippedEnrollment = EnrollRule(::parseEnrollPayload, ::isAllowedGatewayUrl, ::provisionalGatewayId, ::legacyGatewayEntry, ::isGatewayId, ::isEnrollToken)

private const val TOKEN = "Abc_-0123456789abcdefghijklmnopqrstuvwxyzAB"
private const val ID = "0123456789abcdef0123456789abcdef"

private fun enrollText(vararg fields: Pair<String, String>) =
    "zigmini://enroll?" + fields.joinToString("&") { (k, v) -> "$k=${URLEncoder.encode(v, Charsets.UTF_8)}" }

/** Mutation guard 1: the payload fields, their decoding and every reason to refuse a payload. */
internal fun guardPayload(rule: EnrollRule) {
    val ok = enrollText("v" to "1", "u" to "http://192.168.0.7:8701/", "t" to TOKEN, "g" to ID, "n" to "지그 미니")
    assertEquals(EnrollPayload("http://192.168.0.7:8701", TOKEN, ID, "지그 미니"), rule.parse(ok))
    assertEquals("surrounding blanks are ignored", "http://192.168.0.7:8701", rule.parse("  $ok\n")?.baseUrl)
    assertNull("a blank name is no name", rule.parse(enrollText("v" to "1", "u" to "https://a.example", "t" to TOKEN, "g" to ID, "n" to " "))?.agentName)
    assertEquals("x", rule.parse(enrollText("v" to "1", "u" to "https://a.example", "t" to TOKEN, "g" to ID, "n" to "x"))?.agentName)
    assertEquals("one-letter field values are kept whole", "a", rule.parse(enrollText("v" to "1", "u" to "https://a.example", "t" to TOKEN, "g" to "a"))?.gatewayId)
    val valid = enrollText("v" to "1", "u" to "https://a.example", "t" to TOKEN, "g" to ID)
    assertEquals("only & separates fields", "a\u0000b", rule.parse("$valid&n=a\u0000b")?.agentName)
    assertEquals("only slashes are trimmed from the address", "https://a.example/\u0000", rule.parse(enrollText("v" to "1", "u" to "https://a.example/\u0000", "t" to TOKEN, "g" to ID))?.baseUrl)
    val refused = listOf(
        valid.replace("zigmini://enroll?", "ZIGMINI://ENROLL?"),
        "$valid&=a=b",
        enrollText("v" to "2", "u" to "https://a.example", "t" to TOKEN, "g" to ID),
        enrollText("u" to "https://a.example", "t" to TOKEN, "g" to ID),
        enrollText("v" to "1", "t" to TOKEN, "g" to ID),
        enrollText("v" to "1", "u" to "https://a.example", "g" to ID),
        enrollText("v" to "1", "u" to "https://a.example", "t" to TOKEN),
        enrollText("v" to "1", "u" to "http://8.8.8.8:8701", "t" to TOKEN, "g" to ID),
        enrollText("v" to "1", "u" to "https://a.example", "t" to "short", "g" to ID),
        enrollText("v" to "1", "u" to "https://a.example", "t" to TOKEN, "g" to "a/b"),
        enrollText("v" to "1", "v" to "1", "u" to "https://a.example", "t" to TOKEN, "g" to ID),
        enrollText("v" to "1", "u" to "https://a.example", "t" to TOKEN, "g" to ID) + "&=x",
        enrollText("v" to "1", "u" to "https://a.example", "t" to TOKEN, "g" to ID) + "&novalue",
        enrollText("v" to "1", "u" to "https://a.example", "t" to TOKEN, "g" to ID) + "&bad=%zz",
        enrollText("v" to "1", "u" to "https://a.example", "t" to TOKEN, "g" to ID).replace("enroll?", "enrol?"),
        "",
    )
    for (text in refused) assertNull("must refuse: $text", rule.parse(text))
}

/** Mutation guard 2: HTTPS anywhere; plain HTTP only at the edges of every private, Tailscale and local range. */
internal fun guardAddressRule(rule: EnrollRule) {
    val allowed = listOf(
        "https://8.8.8.8", "https://a.example", "http://10.0.0.1", "http://10.255.255.255", "http://172.16.0.1", "http://172.31.0.1",
        "http://192.168.0.1", "http://100.64.0.1", "http://100.127.0.1", "http://zig.tail.ts.net", "http://mac.local",
        "http://[fc00::1]", "http://[fdff:ffff::1]",
    )
    val refused = listOf(
        "http://9.0.0.1", "http://11.0.0.1", "http://172.15.0.1", "http://172.32.0.1", "http://171.16.0.1", "http://173.16.0.1",
        "http://192.167.0.1", "http://192.169.0.1", "http://191.168.0.1", "http://193.168.0.1", "http://100.63.0.1", "http://100.128.0.1",
        "http://99.64.0.1", "http://101.64.0.1", "http://8.8.8.8", "http://a.example", "http://127.0.0.1", "http://[fbff::1]",
        "http://[fe00::1]", "http://[fc0::1]", "http://10.0.0", "http://10.0.0.1.1", "http://[2001:db8::1]", "http://a.ts.net.example", "http://local.example", "nonsense",
    )
    for (url in allowed) assertTrue("must allow $url", rule.allowed(url))
    for (url in refused) assertFalse("must refuse $url", rule.allowed(url))
}

/** Mutation guard 3: the provisional id is the first 16 lowercase hex digits of SHA-256 of the trimmed address. */
internal fun guardProvisionalId(rule: EnrollRule) {
    assertEquals("b3f2446dd7295c3c", rule.provisional("http://192.168.0.7:8701"))
    assertEquals("b3f2446dd7295c3c", rule.provisional(" http://192.168.0.7:8701/ "))
    assertEquals("38612c965a9c4c35", rule.provisional("https://a.example"))
    assertEquals("only slashes are trimmed", "dc7f7592931a03a6", rule.provisional("http://x/\u0000"))
}

/** Mutation guard 4: only a saved address with a saved credential becomes the first entry, and it keeps the cookie. */
internal fun guardLegacyEntry(rule: EnrollRule) {
    assertEquals(GatewayEntry("b3f2446dd7295c3c", "http://192.168.0.7:8701", 7, legacyCookie = true), rule.legacy("http://192.168.0.7:8701/", true, 7))
    assertNull(rule.legacy("http://192.168.0.7:8701", false, 7))
    assertNull(rule.legacy("  ", true, 7))
    assertNull(rule.legacy(null, true, 7))
    assertEquals("only slashes are trimmed", "http://192.168.0.7:8701/\u0000", rule.legacy("http://192.168.0.7:8701/\u0000", true, 7)?.baseUrl)
    assertEquals("406dfe452494e1a8", rule.legacy("http://192.168.0.7:8701/\u0000", true, 7)?.gatewayId)
}

/** Mutation guard 5: gateway ids are file-name safe and tokens are the gateway's base64url length band. */
internal fun guardIdsAndTokens(rule: EnrollRule) {
    for (id in listOf("a", ID, "A_b-9", "x".repeat(64))) assertTrue(id, rule.isId(id))
    for (id in listOf("", "a/b", "a.b", "x".repeat(65))) assertFalse(id, rule.isId(id))
    for (t in listOf(TOKEN, "a".repeat(16), "a".repeat(128))) assertTrue(t, rule.isToken(t))
    for (t in listOf("a".repeat(15), "a".repeat(129), "$TOKEN=", "a b".repeat(8))) assertFalse(t, rule.isToken(t))
}

internal fun enrollmentGuards(rule: EnrollRule) {
    guardPayload(rule)
    guardAddressRule(rule)
    guardProvisionalId(rule)
    guardLegacyEntry(rule)
    guardIdsAndTokens(rule)
}

private val ENROLL_TARGETS = setOf("parseEnrollPayload", "isAllowedGatewayUrl", "isPrivateIPv6", "provisionalGatewayId", "legacyGatewayEntry", "isGatewayId", "isEnrollToken")

private const val ENROLL_TARGET = "dev.zigmini.core.EnrollmentKt"

private fun isEnrollTarget(name: String) = ENROLL_TARGETS.any { name == it || name.startsWith("$it$") }

private const val PLACEHOLDER = "a placeholder argument of a \$default call (startsWith, split, indexOf, endsWith, contains): its mask bit is set, so the default replaces it"
private const val MASK = "a default-argument mask: the changed bit is either a parameter without a default (never read) or a default whose placeholder equals the default"

/**
 * Equivalent mutants of the enrollment rules, by site. Sites follow the compiled code of EnrollmentKt; a recompile that
 * moves them shows up as new survivors or a changed excluded list in the run log.
 */
private val ENROLL_EQUIVALENT = mapOf(
    Regex("parseEnrollPayload@ICONST_0#[02345]:.*") to PLACEHOLDER,
    Regex("isAllowedGatewayUrl@ICONST_0#[12356]:.*") to PLACEHOLDER,
    Regex("(parseEnrollPayload|isAllowedGatewayUrl)@ICONST_2#\\d+:.*") to MASK,
    Regex("isPrivateIPv6@ICONST_2#0:2to3") to MASK,
    Regex("(parseEnrollPayload|isAllowedGatewayUrl)@BIPUSH#[24]:6to.*") to MASK,
    Regex("isAllowedGatewayUrl@BIPUSH#2:6to.*") to MASK,
    Regex("legacyGatewayEntry@BIPUSH#1:16to17") to MASK,
    Regex("provisionalGatewayId@ICONST_0#1:.*") to "the joinToString limit placeholder, never read (its mask bit selects the default)",
    Regex(Regex.escape("provisionalGatewayId\$lambda\$0@ICONST_1#0:1to2")) to "String.format ignores the extra (null) argument",
    Regex("(parseEnrollPayload@ICONST_1#3|legacyGatewayEntry@ICONST_1#1):1to2") to "a boolean that stays non-zero; it is only tested against zero (the IFEQ after a NOP)",
    Regex("isAllowedGatewayUrl@ICONST_1#2:1to2") to "the host split also splits at U+0000, which an OkHttp host never contains",
    Regex("isAllowedGatewayUrl@BIPUSH#3:.*") to "the initial capacity hint of the octet list",
    Regex("isPrivateIPv6@ICONST_0#1:.*") to "unreachable: OkHttp writes IPv6 groups in hex, so a 4-character group always parses",
) + nullReturns()

/** `return null` sites: replacing the returned value with null changes nothing. */
private fun nullReturns(): Map<Regex, String> {
    val bytes = CodeMutator::class.java.classLoader!!.getResourceAsStream(ENROLL_TARGET.replace('.', '/') + ".class")!!.readBytes()
    val node = org.objectweb.asm.tree.ClassNode().also { org.objectweb.asm.ClassReader(bytes).accept(it, 0) }
    return node.methods.filter { isEnrollTarget(it.name) }.flatMap { method ->
        val real = method.instructions.toArray().filter { it.opcode >= 0 }
        real.filter { it.opcode == org.objectweb.asm.Opcodes.ARETURN }.withIndex()
            .filter { (_, insn) -> real[real.indexOf(insn) - 1].opcode == org.objectweb.asm.Opcodes.ACONST_NULL }
            .map { (n, _) -> Regex(Regex.escape("${method.name}@ARETURN#$n:returnNull")) to "this return already returns null" }
    }.toMap()
}

internal object EnrollmentMutator : CodeMutator(ENROLL_TARGET, ::isEnrollTarget, ENROLL_EQUIVALENT)

private fun callStatic(method: java.lang.reflect.Method, vararg args: Any?): Any? = try {
    method.invoke(null, *args)
} catch (e: java.lang.reflect.InvocationTargetException) {
    throw e.targetException
}

/** [bytes] as `EnrollmentKt` in its own loader, called through reflection. */
internal fun enrollRuleOf(bytes: ByteArray): EnrollRule {
    val methods = EnrollmentMutator.load(bytes).declaredMethods.associateBy { it.name }
    fun m(name: String) = methods.getValue(name).also { it.isAccessible = true }
    return EnrollRule(
        { invoke(m("parseEnrollPayload"), it) as EnrollPayload? },
        { invoke(m("isAllowedGatewayUrl"), it) as Boolean },
        { invoke(m("provisionalGatewayId"), it) as String },
        { server, has, now -> callStatic(m("legacyGatewayEntry"), server, has, now) as GatewayEntry? },
        { invoke(m("isGatewayId"), it) as Boolean },
        { invoke(m("isEnrollToken"), it) as Boolean },
    )
}

class EnrollmentGuardTest {
    @Test fun payloadsCarryTheirFieldsAndEveryMalformedOneIsRefused() = guardPayload(shippedEnrollment)

    @Test fun plainHttpIsOnlyForPrivateTailscaleAndLocalAddresses() = guardAddressRule(shippedEnrollment)

    @Test fun provisionalIdsAreTheAddressHashPrefix() = guardProvisionalId(shippedEnrollment)

    @Test fun onlyAnAddressWithACredentialMovesIntoTheList() = guardLegacyEntry(shippedEnrollment)

    @Test fun gatewayIdsAndTokensKeepTheirCharacterSets() = guardIdsAndTokens(shippedEnrollment)

    @Test fun theUnmutatedClassLoadedApartPassesEveryGuard() = enrollmentGuards(enrollRuleOf(EnrollmentMutator.original))
}
