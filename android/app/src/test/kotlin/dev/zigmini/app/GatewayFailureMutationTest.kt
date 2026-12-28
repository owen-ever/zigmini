package dev.zigmini.app

import dev.zigmini.core.GatewayException
import dev.zigmini.core.PinMismatchException
import java.io.IOException
import java.io.File
import java.lang.reflect.InvocationTargetException
import java.net.ConnectException
import java.net.NoRouteToHostException
import java.net.ProtocolException
import java.net.SocketTimeoutException
import java.net.UnknownHostException
import javax.net.ssl.SSLException
import kotlin.random.Random
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class GatewayFailureMutationTest {
    private companion object {
        val seed = testSeed("gatewayFailureMutants", env = "ZGW_MUTATION_SEED")
        val mutator = CodeMutator(
            "dev.zigmini.app.GatewayFailureKt",
            { it == "gatewayHttpFailure" || it == "gatewayTransportFailure" },
            emptyMap(),
        )
        val groups = listOf(
            "http-decisions", "http-outcomes", "transport-priority", "transport-decisions", "transport-outcomes",
        )
    }

    @Test fun httpDecisionsStayDistinct() = watch(0)
    @Test fun httpOutcomesKeepTheirReason() = watch(1)
    @Test fun offlineDoesNotMaskAnHttpReply() = watch(2)
    @Test fun transportDecisionsUseTheActualException() = watch(3)
    @Test fun transportOutcomesKeepTheirReason() = watch(4)

    private fun watch(group: Int) {
        val all = mutator.all().filter { bucket(it.id) == group }
        val (excluded, candidates) = all.partition { mutator.excludedReason(it) != null }
        val selected = if (System.getenv("ZGW_MUTANTS") == "all") candidates else candidates.shuffled(Random(seed xor group.toLong())).take(4)
        assertTrue("empty mutation group ${groups[group]}", selected.isNotEmpty())
        guard(mutator.load(mutator.original))
        val log = StringBuilder("seed=$seed group=${groups[group]} mutants=${all.size} excluded=${excluded.size} chosen=${selected.size}\n")
        excluded.forEach { log.appendLine("excluded ${it.id}: ${mutator.excludedReason(it)}") }
        val survivors = selected.mapNotNull {
            try {
                guard(mutator.load(mutator.bytesOf(it)))
                log.appendLine("${it.id} SURVIVED")
                it.id
            } catch (e: AssertionError) {
                log.appendLine("${it.id} killed: ${e.message}")
                null
            }
        }
        println(log)
        File("build/mutation").apply { mkdirs() }.resolve("gateway-failure-${groups[group]}.txt").writeText(log.toString())
        assertTrue("seed=$seed surviving mutants: $survivors", survivors.isEmpty())
    }

    private fun bucket(id: String): Int = when {
        id.startsWith("gatewayHttpFailure@") -> if (id.endsWith(":returnNull")) 1 else 0
        id.endsWith(":returnNull") -> 4
        id.matches(Regex("gatewayTransportFailure@IF(EQ|NE)#0:.*")) -> 2
        else -> 3
    }

    private fun guard(owner: Class<*>) {
        val http = owner.getDeclaredMethod("gatewayHttpFailure", Int::class.javaPrimitiveType)
        val transport = owner.getDeclaredMethod("gatewayTransportFailure", Throwable::class.java, Boolean::class.javaPrimitiveType)
        for (code in listOf(199, 200, 201, 298, 299, 300, 400, 401, 402, 403, 404, 500, 502)) {
            val expected = when (code) {
                401, 403 -> GatewayFailure.Reason.Rejected
                in 200..299 -> GatewayFailure.Reason.InvalidReply
                else -> GatewayFailure.Http(code)
            }
            assertEquals("HTTP $code", expected, http.invoke(null, code))
        }
        useTransport(transport, GatewayException(502, "fixture"), false, GatewayFailure.Http(502))
        useTransport(transport, ConnectException(), false, GatewayFailure.Reason.Offline)
        val otherComputer = SSLException("fixture").initCause(PinMismatchException())
        useTransport(transport, otherComputer, false, GatewayFailure.Reason.OtherComputer)
        val cases = listOf(
            otherComputer to GatewayFailure.Reason.OtherComputer,
            UnknownHostException() to GatewayFailure.Reason.Address,
            NoRouteToHostException() to GatewayFailure.Reason.Route,
            ConnectException() to GatewayFailure.Reason.Refused,
            SocketTimeoutException() to GatewayFailure.Reason.Timeout,
            SSLException("fixture") to GatewayFailure.Reason.Secure,
            ProtocolException() to GatewayFailure.Reason.Handshake,
            IOException() to GatewayFailure.Reason.Disconnected,
        )
        for ((input, expected) in cases) useTransport(transport, input, true, expected)
    }

    private fun useTransport(method: java.lang.reflect.Method, input: Throwable, online: Boolean, expected: GatewayFailure) {
        val actual = try {
            method.invoke(null, input, online)
        } catch (e: InvocationTargetException) {
            throw AssertionError("classifier threw for ${input.javaClass.simpleName}", e.targetException)
        }
        assertEquals("${input.javaClass.simpleName}, online=$online", expected, actual)
    }
}
