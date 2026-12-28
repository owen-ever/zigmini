package dev.zigmini.core

import okhttp3.ConnectionSpec
import okhttp3.OkHttpClient
import java.security.MessageDigest
import java.security.cert.Certificate
import java.security.cert.CertificateException
import java.security.cert.X509Certificate
import java.util.Base64
import javax.net.ssl.HostnameVerifier
import javax.net.ssl.SSLContext
import javax.net.ssl.SSLPeerUnverifiedException
import javax.net.ssl.SSLSession
import javax.net.ssl.X509TrustManager

/** The computer that answered has another fingerprint than the one this phone was enrolled with. */
class PinMismatchException : CertificateException("the computer has another fingerprint")

private val PIN = Regex("^[A-Za-z0-9_-]{43}$")

/** A computer's fingerprint as the enrollment text carries it: SHA-256 in base64url without padding. */
fun isPin(text: String): Boolean = PIN.matches(text)

/** The fingerprint of [certificate]: SHA-256 over its public key (DER SubjectPublicKeyInfo), so a new certificate of the same key keeps it. */
fun pinOf(certificate: Certificate): String =
    Base64.getUrlEncoder().withoutPadding().encodeToString(MessageDigest.getInstance("SHA-256").digest(certificate.publicKey.encoded))

/** Whether the first certificate of [chain], the one whose key the TLS handshake proves, has the fingerprint [pin]. */
fun matchesPin(chain: Array<out Certificate>?, pin: String): Boolean {
    val certificate = chain?.firstOrNull() ?: return false
    return pinOf(certificate) == pin
}

/** Whether [error] or one of its causes is a [PinMismatchException]; TLS wraps it in its own exceptions. */
fun isPinMismatch(error: Throwable): Boolean = generateSequence(error) { it.cause }.any { it is PinMismatchException }

/** Accepts exactly the computer with the fingerprint [pin]; the check runs inside the TLS handshake, before any HTTP byte. */
class PinnedTrustManager(private val pin: String) : X509TrustManager {
    override fun checkServerTrusted(chain: Array<out X509Certificate>?, authType: String?) {
        if (!matchesPin(chain, pin)) throw PinMismatchException()
    }

    /**
     * Android looks this overload up by reflection (Conscrypt in the handshake, `X509TrustManagerExtensions` for OkHttp's
     * certificate chain). Without it both use the two-argument check; with it they must get the same check.
     */
    @Suppress("unused")
    fun checkServerTrusted(chain: Array<out X509Certificate>?, authType: String?, host: String?): List<X509Certificate> {
        if (chain == null || !matchesPin(chain, pin)) throw PinMismatchException()
        return chain.toList()
    }

    override fun checkClientTrusted(chain: Array<out X509Certificate>?, authType: String?) {
        throw CertificateException("this side is never a server")
    }

    override fun getAcceptedIssuers(): Array<X509Certificate> = emptyArray()
}

/**
 * The host name check of a pinned connection. The certificate names no address, because the home Wi-Fi address changes, so
 * this compares the fingerprint of the session's certificate again. It also covers a resumed session, whose handshake
 * does not ask the trust manager.
 */
class PinnedHostVerifier(private val pin: String) : HostnameVerifier {
    override fun verify(hostname: String?, session: SSLSession): Boolean {
        val chain = try {
            session.peerCertificates
        } catch (_: SSLPeerUnverifiedException) {
            return false
        }
        return matchesPin(chain, pin)
    }
}

/** [base] with the same limits, talking only TLS and only to the computer with the fingerprint [pin]. */
fun pinnedClient(base: OkHttpClient, pin: String): OkHttpClient {
    require(isPin(pin)) { "not a fingerprint" }
    val trust = PinnedTrustManager(pin)
    val tls = SSLContext.getInstance("TLS").apply { init(null, arrayOf(trust), null) }
    return base.newBuilder()
        .sslSocketFactory(tls.socketFactory, trust)
        .hostnameVerifier(PinnedHostVerifier(pin))
        .connectionSpecs(listOf(ConnectionSpec.MODERN_TLS))
        .build()
}
