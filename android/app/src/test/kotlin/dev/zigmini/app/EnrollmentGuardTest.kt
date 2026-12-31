package dev.zigmini.app

import dev.zigmini.core.EnrollPayload
import dev.zigmini.core.GatewayEntry
import dev.zigmini.core.isAllowedGatewayUrl
import dev.zigmini.core.isEnrollToken
import dev.zigmini.core.isGatewayId
import dev.zigmini.core.isHomeWifiEnrollPayload
import dev.zigmini.core.isNewerEnrollPayload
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
    val isNewer: (String) -> Boolean,
    val isHomeWifi: (String) -> Boolean,
)

internal val shippedEnrollment = EnrollRule(::parseEnrollPayload, ::isAllowedGatewayUrl, ::provisionalGatewayId, ::legacyGatewayEntry, ::isGatewayId, ::isEnrollToken, ::isNewerEnrollPayload, ::isHomeWifiEnrollPayload)

private const val TOKEN = "Abc_-0123456789abcdefghijklmnopqrstuvwxyzAB"
private const val ID = "0123456789abcdef0123456789abcdef"

private fun enrollText(vararg fields: Pair<String, String>) =
    "zigmini://enroll?" + fields.joinToString("&") { (k, v) -> "$k=${URLEncoder.encode(v, Charsets.UTF_8)}" }

/** Mutation guard 1: the payload fields, their decoding and every reason to refuse a payload. */
internal fun guardPayload(rule: EnrollRule) {
    val ok = enrollText("v" to "1", "u" to "http://100.101.102.103:8701/", "t" to TOKEN, "g" to ID, "n" to "지그 미니")
    assertEquals(EnrollPayload("http://100.101.102.103:8701", TOKEN, ID, "지그 미니"), rule.parse(ok))
    assertEquals("surrounding blanks are ignored", "http://100.101.102.103:8701", rule.parse("  $ok\n")?.baseUrl)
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

/** Mutation guard 6: version 2 has a fingerprint and an https address, version 1 has none, and only a later version is "newer". */
internal fun guardVersions(rule: EnrollRule) {
    val pin = "Pin_-" + "x".repeat(38)
    fun text(v: String?, u: String = "https://192.168.0.7:8702", f: String? = null) =
        enrollText(*listOfNotNull(v?.let { "v" to it }, "u" to u, f?.let { "f" to it }, "t" to TOKEN, "g" to ID, "n" to "Zig").toTypedArray())
    assertEquals(EnrollPayload("https://192.168.0.7:8702", TOKEN, ID, "Zig", pin), rule.parse(text("2", f = pin)))
    assertNull("version 1 carries no fingerprint", rule.parse(text("1"))!!.pin)
    for (refused in listOf(
        text("1", f = pin), text("2"), text("2", f = pin.drop(1)), text("2", f = pin + "x"),
        text("2", u = "http://192.168.0.7:8701", f = pin), text("3", f = pin), text("3"), text("0"), text(null, f = pin),
    )) assertNull("must refuse: $refused", rule.parse(refused))
    for (newer in listOf(text("3"), text("3", f = pin), text("10"))) assertTrue(newer, rule.isNewer(newer))
    for (known in listOf(text("2"), text("1"), text("0"), text("x"), text(null), "v=3", text("3") + "&v=3")) assertFalse(known, rule.isNewer(known))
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

/** Mutation guard 7: a version 1 text needs https or a Tailscale address, and exactly one refused for its home address is told apart. */
internal fun guardHomeWifi(rule: EnrollRule) {
    fun text(u: String, token: String = TOKEN) = enrollText("v" to "1", "u" to u, "t" to token, "g" to ID)
    fun tailscale(third: String, rest: String) = "http://[${listOf("fd7a", "115c", third).joinToString(":")}:$rest]"
    val home = listOf(64, 127).map { "http://10.$it.0.1" } + listOf(
        "http://10.0.0.1:8701", "http://172.16.0.1", "http://172.31.0.1", "http://192.168.0.7:8701", "http://mac.local",
        "http://[fc00::1]", "http://[fd12:3456::1]:8701", tailscale("a1df", ":1"), tailscale("a1e1", ":1"),
    )
    for (url in home) {
        assertNull("must refuse a text with $url", rule.parse(text(url)))
        assertTrue("must tell why $url is refused", rule.isHomeWifi(text(url)))
        assertTrue("an enrolled phone keeps $url", rule.allowed(url))
    }
    val accepted = listOf(
        "https://a.example", "https://192.168.0.7:8702", "http://zig.tail.ts.net:8701", "http://100.64.0.1", "http://100.127.255.254:8701",
        tailscale("a1e0", ":1") + ":8701", tailscale("a1e0", "ffff:1:2:3:4"),
    )
    for (url in accepted) {
        assertEquals(url, rule.parse(text(url))?.baseUrl)
        assertFalse(url, rule.isHomeWifi(text(url)))
    }
    for (url in listOf("http://8.8.8.8", "http://100.63.0.1", "http://127.0.0.1", "nonsense")) assertFalse("refused for another reason: $url", rule.isHomeWifi(text(url)))
    val pinned = enrollText("v" to "2", "u" to home.first(), "f" to "A".repeat(43), "t" to TOKEN, "g" to ID)
    for (other in listOf(text(home.first(), token = "short"), pinned, pinned.replace("v=2", "v=3"), "")) assertFalse("refused for another reason: $other", rule.isHomeWifi(other))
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
    guardVersions(rule)
    guardHomeWifi(rule)
}

private val ENROLL_TARGETS = setOf("decodeEnrollValue", "enrollFields", "isNewerEnrollPayload", "isHomeWifiEnrollPayload", "parseEnrollPayload", "readEnrollPayload", "isAllowedGatewayUrl", "isHomeWifiUrl", "isTailscaleHost", "ipv4Octets", "isPrivateIPv6", "provisionalGatewayId", "legacyGatewayEntry", "isGatewayId", "isEnrollToken")

private const val ENROLL_TARGET = "dev.zigmini.core.EnrollmentKt"

private fun isEnrollTarget(name: String) = ENROLL_TARGETS.any { name == it || name.startsWith("$it$") }

private const val PLACEHOLDER = "a placeholder argument of a \$default call (startsWith, split, indexOf, endsWith, contains): its mask bit is set, so the default replaces it"
private const val MASK = "a default-argument mask: the changed bit is either a parameter without a default (never read) or a default whose placeholder equals the default"

/**
 * Equivalent mutants of the enrollment rules, by site. Sites follow the compiled code of EnrollmentKt; a recompile that
 * moves them shows up as new survivors or a changed excluded list in the run log.
 */
private val ENROLL_EQUIVALENT = mapOf(
    Regex("enrollFields@ICONST_0#[02345]:.*") to PLACEHOLDER,
    Regex("isAllowedGatewayUrl@ICONST_0#[12]:.*") to PLACEHOLDER,
    Regex("isTailscaleHost@ICONST_0#[01]:.*") to PLACEHOLDER,
    Regex("ipv4Octets@ICONST_0#[12]:.*") to PLACEHOLDER,
    Regex("(enrollFields|isAllowedGatewayUrl|isTailscaleHost)@ICONST_2#\\d+:.*") to MASK,
    Regex("isPrivateIPv6@ICONST_2#0:2to3") to MASK,
    Regex("enrollFields@BIPUSH#[24]:6to.*") to MASK,
    Regex("readEnrollPayload@ICONST_0#2:.*") to "unreachable: isAllowedGatewayUrl refused every address that does not parse just before",
    Regex("ipv4Octets@BIPUSH#1:6to.*") to MASK,
    Regex("provisionalGatewayId@ICONST_0#1:.*") to "the joinToString limit placeholder, never read (its mask bit selects the default)",
    Regex(Regex.escape("provisionalGatewayId\$lambda\$0@ICONST_1#0:1to2")) to "String.format ignores the extra (null) argument",
    Regex("(readEnrollPayload@ICONST_1#3|legacyGatewayEntry@ICONST_1#1):1to2") to "a boolean that stays non-zero; it is only tested against zero (the IFEQ after a NOP)",
    Regex("ipv4Octets@ICONST_1#0:1to2") to "the host split also splits at U+0000, which an OkHttp host never contains",
    Regex("ipv4Octets@BIPUSH#2:.*") to "the initial capacity hint of the octet list",
    Regex("isPrivateIPv6@ICONST_0#1:.*") to "unreachable: OkHttp writes IPv6 groups in hex, so a 4-character group always parses",
) + nullReturns(ENROLL_TARGET, ::isEnrollTarget) + defaultMasks(ENROLL_TARGET, ::isEnrollTarget)

/**
 * The `limit` argument of `joinToString$default` calls that leave the limit out (`iconst_0; aconst_null; transform; mask;
 * aconst_null; invokestatic`): mask bit 8 replaces whatever stands there with -1, so no mutant of it changes the text. The
 * place is found in the bytecode, because its number moves whenever another zero is added before it.
 */
internal fun joinToStringLimits(target: String, methods: (String) -> Boolean): Map<Regex, String> {
    val node = org.objectweb.asm.tree.ClassNode()
    org.objectweb.asm.ClassReader(CodeMutator::class.java.classLoader!!.getResourceAsStream("${target.replace('.', '/')}.class")!!.readBytes()).accept(node, 0)
    val found = mutableMapOf<Regex, String>()
    for (method in node.methods.filter { methods(it.name) }) {
        val real = method.instructions.toArray().filter { it.opcode >= 0 }
        for ((i, call) in real.withIndex()) {
            if (call !is org.objectweb.asm.tree.MethodInsnNode || call.name != "joinToString\$default" || i < 6) continue
            val mask = (real[i - 2] as? org.objectweb.asm.tree.IntInsnNode)?.operand ?: continue
            if (mask and 8 == 0 || real[i - 4].opcode != org.objectweb.asm.Opcodes.ACONST_NULL || real[i - 5].opcode != org.objectweb.asm.Opcodes.ICONST_0) continue
            val n = real.take(i - 5).count { it.opcode == org.objectweb.asm.Opcodes.ICONST_0 }
            found[Regex(Regex.escape("${method.name}@ICONST_0#$n:") + "0to(?:1|-1)")] = "joinToString default mask $mask overrides this limit argument with -1"
        }
    }
    return found
}

/**
 * Default-argument masks of constructor `$default` calls (`mask; aconst_null; invokespecial <init>(.., I, DefaultConstructorMarker)`).
 * A mask bit of a parameter without a default is never read, so a mutant that flips only such bits changes nothing. The
 * defaulted parameters are the bits the synthetic constructor tests (`iload; const; iand`), so a new defaulted field
 * moves the mask without a new entry here, and a flip of any defaulted parameter's bit stays a candidate.
 */
internal fun defaultMasks(target: String, methods: (String) -> Boolean): Map<Regex, String> {
    fun classOf(name: String) = org.objectweb.asm.tree.ClassNode().also {
        org.objectweb.asm.ClassReader(CodeMutator::class.java.classLoader!!.getResourceAsStream("$name.class")!!.readBytes()).accept(it, 0)
    }
    fun intOf(insn: org.objectweb.asm.tree.AbstractInsnNode): Int? = when {
        insn.opcode in org.objectweb.asm.Opcodes.ICONST_M1..org.objectweb.asm.Opcodes.ICONST_5 -> insn.opcode - org.objectweb.asm.Opcodes.ICONST_0
        insn is org.objectweb.asm.tree.IntInsnNode && insn.opcode != org.objectweb.asm.Opcodes.NEWARRAY -> insn.operand
        else -> null
    }
    fun opName(insn: org.objectweb.asm.tree.AbstractInsnNode) = when (insn.opcode) {
        org.objectweb.asm.Opcodes.ICONST_M1 -> "ICONST_M1"
        in org.objectweb.asm.Opcodes.ICONST_0..org.objectweb.asm.Opcodes.ICONST_5 -> "ICONST_${insn.opcode - org.objectweb.asm.Opcodes.ICONST_0}"
        org.objectweb.asm.Opcodes.BIPUSH -> "BIPUSH"
        else -> "SIPUSH"
    }
    val found = mutableMapOf<Regex, String>()
    for (method in classOf(target.replace('.', '/')).methods.filter { methods(it.name) }) {
        val real = method.instructions.toArray().filter { it.opcode >= 0 }
        for ((i, call) in real.withIndex()) {
            if (call !is org.objectweb.asm.tree.MethodInsnNode || call.opcode != org.objectweb.asm.Opcodes.INVOKESPECIAL || call.name != "<init>") continue
            if (!call.desc.endsWith("ILkotlin/jvm/internal/DefaultConstructorMarker;)V")) continue
            val push = real[i - 2]
            val mask = intOf(push) ?: continue
            var defaulted = 0
            for (ctor in classOf(call.owner).methods.filter { it.name == "<init>" && it.desc == call.desc }) {
                val code = ctor.instructions.toArray().filter { it.opcode >= 0 }
                for (k in 2 until code.size) {
                    if (code[k].opcode == org.objectweb.asm.Opcodes.IAND && code[k - 2].opcode == org.objectweb.asm.Opcodes.ILOAD) defaulted = defaulted or (intOf(code[k - 1]) ?: 0)
                }
            }
            val n = real.take(i - 2).count { it.opcode == push.opcode }
            for (to in listOf(mask + 1, mask - 1)) {
                if (((mask xor to) and defaulted) == 0) {
                    found[Regex(Regex.escape("${method.name}@${opName(push)}#$n:${mask}to$to"))] = MASK
                }
            }
        }
    }
    return found
}

/**
 * `return null` sites: replacing the returned value with null changes nothing. Only an ARETURN whose own ACONST_NULL falls
 * straight into it counts: when a jump lands between them (a shared `if (..) value else null` return), other paths return
 * a real value there, so the site stays a candidate.
 */
internal fun nullReturns(target: String, methods: (String) -> Boolean): Map<Regex, String> {
    val bytes = CodeMutator::class.java.classLoader!!.getResourceAsStream(target.replace('.', '/') + ".class")!!.readBytes()
    val node = org.objectweb.asm.tree.ClassNode().also { org.objectweb.asm.ClassReader(bytes).accept(it, 0) }
    return node.methods.filter { methods(it.name) }.flatMap { method ->
        val all = method.instructions.toArray()
        val targets = all.flatMap {
            when (it) {
                is org.objectweb.asm.tree.JumpInsnNode -> listOf(it.label)
                is org.objectweb.asm.tree.TableSwitchInsnNode -> it.labels + it.dflt
                is org.objectweb.asm.tree.LookupSwitchInsnNode -> it.labels + it.dflt
                else -> emptyList()
            }
        }.toSet()
        fun fallsFromNull(insn: org.objectweb.asm.tree.AbstractInsnNode): Boolean {
            var prev = insn.previous
            while (prev != null && prev.opcode < 0) {
                if (prev in targets) return false
                prev = prev.previous
            }
            return prev?.opcode == org.objectweb.asm.Opcodes.ACONST_NULL
        }
        all.filter { it.opcode == org.objectweb.asm.Opcodes.ARETURN }.withIndex()
            .filter { (_, insn) -> fallsFromNull(insn) }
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
        { invoke(m("isNewerEnrollPayload"), it) as Boolean },
        { invoke(m("isHomeWifiEnrollPayload"), it) as Boolean },
    )
}

class EnrollmentGuardTest {
    @Test fun payloadsCarryTheirFieldsAndEveryMalformedOneIsRefused() = guardPayload(shippedEnrollment)

    @Test fun versionTwoNeedsAFingerprintAndHttpsAndOnlyALaterVersionIsNewer() = guardVersions(shippedEnrollment)

    @Test fun plainHttpIsOnlyForPrivateTailscaleAndLocalAddresses() = guardAddressRule(shippedEnrollment)

    @Test fun aVersionOneTextOnAnUnencryptedHomeAddressIsRefusedAndToldApart() = guardHomeWifi(shippedEnrollment)

    @Test fun provisionalIdsAreTheAddressHashPrefix() = guardProvisionalId(shippedEnrollment)

    @Test fun onlyAnAddressWithACredentialMovesIntoTheList() = guardLegacyEntry(shippedEnrollment)

    @Test fun gatewayIdsAndTokensKeepTheirCharacterSets() = guardIdsAndTokens(shippedEnrollment)

    @Test fun onlyLiteralNullReturnsAreExcludedAsEquivalent() {
        val sites = nullReturns(ENROLL_TARGET, ::isEnrollTarget).keys.map { it.pattern }
        assertTrue(sites.any { it.contains("legacyGatewayEntry@ARETURN#0") })
        assertTrue(sites.any { it.contains("legacyGatewayEntry@ARETURN#1") })
        assertFalse("the entry return carries a real value", sites.any { it.contains("legacyGatewayEntry@ARETURN#2") })
    }

    @Test fun onlyMaskFlipsOutsideEveryDefaultedParameterAreExcluded() {
        val masks = defaultMasks(ENROLL_TARGET, ::isEnrollTarget).keys.map { it.pattern }.filter { it.contains("legacyGatewayEntry@") }
        assertEquals("one flip (bit 0, the parameter without a default) of the one constructor call", 1, masks.size)
    }

    @Test fun theUnmutatedClassLoadedApartPassesEveryGuard() = enrollmentGuards(enrollRuleOf(EnrollmentMutator.original))
}
