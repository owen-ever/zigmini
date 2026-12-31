package dev.zigmini.app

import dev.zigmini.core.pinOf
import java.io.BufferedInputStream
import java.io.Closeable
import java.io.File
import java.io.IOException
import java.net.InetAddress
import java.net.ServerSocket
import java.net.Socket
import java.nio.file.Files
import java.security.KeyStore
import java.security.MessageDigest
import java.security.cert.X509Certificate
import java.util.Base64
import java.util.concurrent.ConcurrentLinkedQueue
import java.util.concurrent.Executors
import java.util.concurrent.LinkedBlockingQueue
import java.util.concurrent.TimeUnit
import javax.net.ssl.KeyManagerFactory
import javax.net.ssl.SSLContext
import javax.net.ssl.SSLSocket

private const val STORE_PASSWORD = "test-only"

/** A P-256 key with a self-signed certificate that names no address, made by the JDK's keytool for one test run. */
internal class TlsIdentity private constructor(private val store: ByteArray) {
    private val keys: KeyStore = KeyStore.getInstance("JKS", "SUN").apply { load(store.inputStream(), STORE_PASSWORD.toCharArray()) }
    val certificate: X509Certificate = keys.getCertificate("gateway") as X509Certificate
    val pin: String = pinOf(certificate)

    /**
     * [plain] as the server's end of an encrypted connection, through the default provider (Robolectric's Conscrypt; the JDK's
     * own TLS does not start beside it). The name spares Conscrypt a look into `java.net` that the JDK does not allow.
     */
    fun encrypt(plain: Socket): Socket {
        val managers = KeyManagerFactory.getInstance(KeyManagerFactory.getDefaultAlgorithm()).apply { init(keys, STORE_PASSWORD.toCharArray()) }
        val context = SSLContext.getInstance("TLS").apply { init(managers.keyManagers, null, null) }
        return (context.socketFactory.createSocket(plain, "phone", plain.port, true) as SSLSocket).apply { useClientMode = false }
    }

    /** Another certificate of the same key. */
    fun renewed(): TlsIdentity = keytool(store, "-selfcert", "-dname", "CN=renewed", "-validity", "100")

    companion object {
        fun create(): TlsIdentity =
            keytool(null, "-genkeypair", "-keyalg", "EC", "-groupname", "secp256r1", "-dname", "CN=zigmini", "-validity", "36500")

        private fun keytool(store: ByteArray?, vararg command: String): TlsIdentity {
            val dir = Files.createTempDirectory("zgw-tls").toFile()
            try {
                val file = File(dir, "keys.jks")
                store?.let(file::writeBytes)
                val process = ProcessBuilder(
                    File(System.getProperty("java.home"), "bin/keytool").path, *command, "-alias", "gateway", "-storetype", "JKS",
                    "-keystore", file.path, "-storepass", STORE_PASSWORD, "-keypass", STORE_PASSWORD,
                ).redirectErrorStream(true).start()
                val output = process.inputStream.bufferedReader().readText()
                check(process.waitFor() == 0) { "keytool: $output" }
                return TlsIdentity(file.readBytes())
            } finally {
                dir.deleteRecursively()
            }
        }
    }
}

internal class TlsRequest(val method: String, val path: String, val headers: Map<String, String>, val body: String)

internal class TlsAnswer(val code: Int, val body: ByteArray, val type: String = "application/json") {
    constructor(code: Int, json: String) : this(code, json.toByteArray())
}

/** The answer that opens the chat socket: the connection stays until the phone ends it or [TlsGateway.cut] does. */
internal val CHAT_OPENS = TlsAnswer(101, "")

/** A gateway on a real socket, encrypted with [identity] or plain without one. Each connection carries at most one request. */
internal class TlsGateway(private val identity: TlsIdentity?, port: Int = 0, private val answer: (TlsRequest) -> TlsAnswer) : Closeable {
    private val server = ServerSocket(port, 50, InetAddress.getByName("127.0.0.1"))
    private val pool = Executors.newCachedThreadPool { Thread(it, "tls-gateway").apply { isDaemon = true } }
    private val finished = LinkedBlockingQueue<Result<Boolean>>()
    private val chats = ConcurrentLinkedQueue<Socket>()
    val requests = ConcurrentLinkedQueue<TlsRequest>()
    val port: Int = server.localPort
    val url = "${if (identity == null) "http" else "https"}://127.0.0.1:${server.localPort}"

    init {
        pool.execute {
            while (true) {
                val socket = try {
                    server.accept()
                } catch (e: Throwable) {
                    // After close() this is the normal end; anything else must reach the test, and the phone must not wait for it.
                    finished += Result.failure(e)
                    server.close()
                    break
                }
                pool.execute { finished += runCatching { serve(socket) } }
            }
        }
    }

    /** Waits until the next connection has ended and tells whether it carried a request. */
    fun nextConnectionHadARequest(): Boolean =
        checkNotNull(finished.poll(20, TimeUnit.SECONDS)) { "nobody connected" }.getOrThrow()

    private fun serve(socket: Socket): Boolean = try {
        (identity?.encrypt(socket) ?: socket).use {
            val input = BufferedInputStream(it.getInputStream())
            val first = line(input)
            if (first == null) false else {
                val headers = generateSequence { line(input)?.takeIf(String::isNotEmpty) }
                    .associate { header -> header.substringBefore(':').lowercase() to header.substringAfter(':').trim() }
                val body = ByteArray(headers["content-length"]?.toInt() ?: 0)
                var read = 0
                while (read < body.size) read += input.read(body, read, body.size - read).also { n -> check(n > 0) }
                val request = TlsRequest(first.substringBefore(' '), first.split(' ')[1], headers, body.toString(Charsets.UTF_8))
                requests += request
                val reply = answer(request)
                if (reply === CHAT_OPENS) chat(it, input, headers.getValue("sec-websocket-key")) else it.getOutputStream().apply {
                    write("HTTP/1.1 ${reply.code} x\r\nContent-Type: ${reply.type}\r\nContent-Length: ${reply.body.size}\r\nConnection: close\r\n\r\n".toByteArray())
                    write(reply.body)
                    flush()
                }
                true
            }
        }
    } catch (_: IOException) {
        false // The phone ended the handshake: no HTTP byte arrived.
    }

    private fun chat(socket: Socket, input: BufferedInputStream, key: String) {
        val accept = MessageDigest.getInstance("SHA-1").digest("${key}258EAFA5-E914-47DA-95CA-C5AB0DC85B11".toByteArray())
        chats += socket
        socket.getOutputStream().apply {
            write("HTTP/1.1 101 x\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${Base64.getEncoder().encodeToString(accept)}\r\n\r\n".toByteArray())
            flush()
        }
        while (input.read() >= 0) Unit // What the phone says is not looked at.
    }

    /** Sends [event] to every open chat as one text frame. */
    fun say(event: String) {
        val body = event.toByteArray()
        require(body.size in 126..0xffff) { "this frame header is for 126 to 65535 bytes" }
        for (chat in chats) chat.getOutputStream().apply {
            write(byteArrayOf(0x81.toByte(), 126, (body.size shr 8).toByte(), body.size.toByte()) + body)
            flush()
        }
    }

    /** The port closes: new connections are refused, and the open chats end without a closing handshake. */
    fun cut() {
        server.close()
        chats.forEach { it.close() }
    }

    private fun line(input: BufferedInputStream): String? {
        val text = StringBuilder()
        while (true) {
            val c = input.read()
            if (c < 0) return null
            if (c == '\n'.code) return text.toString().trimEnd('\r')
            text.append(c.toChar())
        }
    }

    override fun close() {
        server.close()
        pool.shutdownNow()
    }
}
