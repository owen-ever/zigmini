package dev.zigmini.app

import dev.zigmini.core.GatewayException
import dev.zigmini.core.isPinMismatch
import java.net.ConnectException
import java.net.NoRouteToHostException
import java.net.ProtocolException
import java.net.SocketTimeoutException
import java.net.UnknownHostException
import javax.net.ssl.SSLException

sealed interface GatewayFailure {
    data class Http(val status: Int) : GatewayFailure

    enum class Reason : GatewayFailure {
        Offline, Address, Route, Refused, Timeout, Secure, OtherComputer, Rejected, InvalidReply, Handshake, Disconnected
    }
}

internal fun gatewayHttpFailure(status: Int): GatewayFailure = when (status) {
    401, 403 -> GatewayFailure.Reason.Rejected
    in 200..299 -> GatewayFailure.Reason.InvalidReply
    else -> GatewayFailure.Http(status)
}

internal fun gatewayTransportFailure(error: Throwable, online: Boolean): GatewayFailure = when {
    error is GatewayException -> gatewayHttpFailure(error.status)
    // Before the network check: a computer did answer.
    isPinMismatch(error) -> GatewayFailure.Reason.OtherComputer
    !online -> GatewayFailure.Reason.Offline
    else -> when (error) {
        is UnknownHostException -> GatewayFailure.Reason.Address
        is NoRouteToHostException -> GatewayFailure.Reason.Route
        is ConnectException -> GatewayFailure.Reason.Refused
        is SocketTimeoutException -> GatewayFailure.Reason.Timeout
        is SSLException -> GatewayFailure.Reason.Secure
        is ProtocolException -> GatewayFailure.Reason.Handshake
        else -> GatewayFailure.Reason.Disconnected
    }
}
