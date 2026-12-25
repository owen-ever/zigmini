package dev.zigmini.app

import dev.zigmini.core.PinMismatchException
import dev.zigmini.core.PinnedHostVerifier
import dev.zigmini.core.PinnedTrustManager
import dev.zigmini.core.isPin
import dev.zigmini.core.isPinMismatch
import dev.zigmini.core.matchesPin
import dev.zigmini.core.pinOf
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Test
import org.objectweb.asm.ClassReader
import org.objectweb.asm.Opcodes
import org.objectweb.asm.tree.ClassNode
import org.objectweb.asm.tree.InsnNode
import org.objectweb.asm.tree.MethodInsnNode
import java.io.IOException
import java.lang.reflect.InvocationHandler
import java.lang.reflect.InvocationTargetException
import java.lang.reflect.Proxy
import java.security.MessageDigest
import java.security.cert.Certificate
import java.security.cert.CertificateException
import java.security.cert.X509Certificate
import java.util.Base64
import javax.net.ssl.HostnameVerifier
import javax.net.ssl.SSLHandshakeException
import javax.net.ssl.SSLPeerUnverifiedException
import javax.net.ssl.SSLSession
import javax.net.ssl.X509TrustManager

/** The fingerprint rules of `PinnedClient.kt`: the shipped ones, or one code mutant of one of its classes. */
internal class PinRule(
    val valid: (String) -> Boolean = ::isPin,
    val hash: (Certificate) -> String = ::pinOf,
    val matches: (Array<out Certificate>?, String) -> Boolean = ::matchesPin,
    val mismatch: (Throwable) -> Boolean = ::isPinMismatch,
    val trust: (String) -> X509TrustManager = ::PinnedTrustManager,
    val verifier: (String) -> HostnameVerifier = ::PinnedHostVerifier,
)

/** Two computers, made once per run. */
internal object PinFixture {
    val ours: TlsIdentity by lazy { TlsIdentity.create() }
    val other: TlsIdentity by lazy { TlsIdentity.create() }
}

private fun session(certificates: () -> Array<Certificate>): SSLSession =
    Proxy.newProxyInstance(PinRule::class.java.classLoader, arrayOf(SSLSession::class.java), InvocationHandler { _, method, _ ->
        if (method.name == "getPeerCertificates") certificates() else error("only the certificates count, not ${method.name}")
    }) as SSLSession

/** Mutation guard 1: a fingerprint is 43 base64url characters: SHA-256 of the DER public key of the first certificate. */
internal fun guardFingerprint(rule: PinRule) {
    for (ok in listOf("A".repeat(43), "a-_9".repeat(10) + "xyz")) assertTrue(ok, rule.valid(ok))
    for (no in listOf("", "A".repeat(42), "A".repeat(44), "A".repeat(42) + "=", "A".repeat(42) + "+")) assertFalse(no, rule.valid(no))
    val ours = PinFixture.ours.certificate
    val expected = Base64.getUrlEncoder().withoutPadding().encodeToString(MessageDigest.getInstance("SHA-256").digest(ours.publicKey.encoded))
    assertEquals(expected, rule.hash(ours))
    assertTrue(isPin(rule.hash(ours)))
    val other = PinFixture.other.certificate
    assertTrue(rule.matches(arrayOf(ours), expected))
    assertTrue("only the first certificate counts", rule.matches(arrayOf(ours, other), expected))
    assertFalse("only the first certificate counts", rule.matches(arrayOf(other, ours), expected))
    assertFalse(rule.matches(emptyArray(), expected))
    assertFalse(rule.matches(null, expected))
}

/** Mutation guard 2: a mismatch is found anywhere in the cause chain and nothing else is one. */
internal fun guardMismatchCause(rule: PinRule) {
    val mismatch = PinMismatchException()
    assertTrue(rule.mismatch(mismatch))
    assertTrue(rule.mismatch(IOException(SSLHandshakeException("tls").initCause(mismatch))))
    assertFalse(rule.mismatch(IOException(CertificateException("expired"))))
}

/** Mutation guard 3: both server checks accept only our computer, also the one Android calls by reflection. */
internal fun guardHandshakeCheck(rule: PinRule) {
    val ours = arrayOf(PinFixture.ours.certificate)
    val other = arrayOf(PinFixture.other.certificate)
    val trust = rule.trust(PinFixture.ours.pin)
    trust.checkServerTrusted(ours, "ECDHE_ECDSA")
    for (chain in listOf(other, emptyArray(), null)) {
        assertThrows(PinMismatchException::class.java) { trust.checkServerTrusted(chain, "ECDHE_ECDSA") }
    }
    val withHost = trust.javaClass.getMethod("checkServerTrusted", Array<X509Certificate>::class.java, String::class.java, String::class.java)
    fun checked(chain: Array<X509Certificate>?): Any? = try {
        withHost.invoke(trust, chain, "ECDHE_ECDSA", "192.168.0.7")
    } catch (e: InvocationTargetException) {
        throw e.targetException
    }
    assertEquals(ours.toList(), checked(ours))
    for (chain in listOf(other, emptyArray(), null)) assertThrows(PinMismatchException::class.java) { checked(chain) }
    assertThrows(CertificateException::class.java) { trust.checkClientTrusted(ours, "ECDHE_ECDSA") }
    assertEquals(0, trust.acceptedIssuers.size)
}

/** Mutation guard 4: the host name check compares the certificate of the session, whatever the address is. */
internal fun guardHostCheck(rule: PinRule) {
    val verifier = rule.verifier(PinFixture.ours.pin)
    assertTrue(verifier.verify("192.168.0.7", session { arrayOf(PinFixture.ours.certificate) }))
    assertFalse(verifier.verify("192.168.0.7", session { arrayOf(PinFixture.other.certificate) }))
    assertFalse(verifier.verify("192.168.0.7", session { emptyArray() }))
    assertFalse(verifier.verify("192.168.0.7", session { throw SSLPeerUnverifiedException("no certificate") }))
}

internal fun pinGuards(rule: PinRule) {
    guardFingerprint(rule)
    guardMismatchCause(rule)
    guardHandshakeCheck(rule)
    guardHostCheck(rule)
}

/** One class of `PinnedClient.kt`: its mutants, those that skip the comparison, and a rule that uses [bytes] of it. */
internal class PinMutator(private val target: String, methods: (String) -> Boolean, equivalent: Map<Regex, String>, val ruleOf: (Class<*>) -> PinRule) :
    CodeMutator(target, methods, equivalent) {
    /** Each call of `matchesPin` replaced with "it matches": the check is still there but compares nothing. */
    fun skippedChecks(): List<Mutant> {
        val node = ClassNode().also { ClassReader(original).accept(it, 0) }
        return node.methods.flatMap { method ->
            method.instructions.toArray().withIndex()
                .filter { (_, insn) -> insn is MethodInsnNode && insn.name == "matchesPin" }
                .map { (index, _) ->
                    Mutant("${target.substringAfterLast('.')}.${method.name}@$index:skipped", method.name + method.desc, index, null) { list, at ->
                        list.insertBefore(at, InsnNode(Opcodes.POP2))
                        list.set(at, InsnNode(Opcodes.ICONST_1))
                    }
                }
        }
    }
}

private val PIN_FUNCTIONS = setOf("isPin", "pinOf", "matchesPin", "isPinMismatch")

private fun isPinFunction(name: String) = PIN_FUNCTIONS.any { name == it || name.startsWith("$it$") }

internal val PIN_MUTATORS = listOf(
    PinMutator("dev.zigmini.core.PinnedClientKt", ::isPinFunction, emptyMap()) { owner ->
        val methods = owner.declaredMethods.associateBy { it.name }
        fun call(name: String, vararg args: Any?): Any? = try {
            methods.getValue(name).invoke(null, *args)
        } catch (e: InvocationTargetException) {
            throw e.targetException
        }
        PinRule(
            valid = { call("isPin", it) as Boolean },
            hash = { call("pinOf", it) as String },
            matches = { chain, pin -> call("matchesPin", chain, pin) as Boolean },
            mismatch = { call("isPinMismatch", it) as Boolean },
        )
    },
    PinMutator("dev.zigmini.core.PinnedTrustManager", { it != "<init>" }, emptyMap()) { owner ->
        PinRule(trust = { owner.getConstructor(String::class.java).newInstance(it) as X509TrustManager })
    },
    PinMutator("dev.zigmini.core.PinnedHostVerifier", { it != "<init>" }, emptyMap()) { owner ->
        PinRule(verifier = { owner.getConstructor(String::class.java).newInstance(it) as HostnameVerifier })
    },
)

class PinnedClientGuardTest {
    @Test fun aFingerprintIsTheHashOfTheFirstCertificatesKey() = guardFingerprint(PinRule())

    @Test fun aMismatchIsFoundInTheCauseChain() = guardMismatchCause(PinRule())

    @Test fun theHandshakeAcceptsOnlyTheKnownComputer() = guardHandshakeCheck(PinRule())

    @Test fun theHostNameCheckComparesTheFingerprintAgain() = guardHostCheck(PinRule())

    @Test fun theUnmutatedClassesLoadedApartPassEveryGuard() {
        for (mutator in PIN_MUTATORS) pinGuards(mutator.ruleOf(mutator.load(mutator.original)))
    }
}
