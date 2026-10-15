package dev.zigmini.app

import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.net.ConnectivityManager
import android.net.Network
import android.os.Build
import android.os.IBinder
import android.util.Log
import androidx.core.content.ContextCompat
import dev.zigmini.core.Envelope
import dev.zigmini.core.GatewayApi
import dev.zigmini.core.GatewaySocket

/**
 * Keeps a gateway socket of its own open while the app is in the background so schedule reminders and work questions
 * arrive as notifications. Runs until the device is unpaired (no credential or the gateway answers UNAUTHORIZED).
 */
class ConnectionService : Service() {
    private lateinit var notifier: ReminderNotifier
    private lateinit var connectivity: ConnectivityManager
    private var socket: GatewaySocket? = null
    private var config: Config? = null

    /** The active gateway's address and credential, and whether it still needs the cookie as well. */
    private data class Config(val url: String, val credential: String, val legacyCookie: Boolean)
    @Volatile private var state = GatewaySocket.State.CLOSED

    private val networkCallback = object : ConnectivityManager.NetworkCallback() {
        override fun onAvailable(network: Network) {
            if (state != GatewaySocket.State.OPEN) socket?.reconnectNow()
        }
    }

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onCreate() {
        super.onCreate()
        notifier = ReminderNotifier(this).also { it.ensureChannels() }
        connectivity = getSystemService(ConnectivityManager::class.java)
        connectivity.registerDefaultNetworkCallback(networkCallback)
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        val store = GatewayStore(this)
        val notification = notifier.connectionNotification(store.list().activeEntry?.name)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
            startForeground(ReminderNotifier.CONNECTION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_REMOTE_MESSAGING)
        } else {
            startForeground(ReminderNotifier.CONNECTION_ID, notification)
        }
        val (entry, credential) = store.activeWithCredential() ?: run {
            stopSelf()
            return START_NOT_STICKY
        }
        val next = Config(entry.baseUrl, credential, entry.legacyCookie)
        if (socket == null || next != config) connect(next)
        return START_STICKY
    }

    private fun connect(next: Config) {
        socket?.stop()
        socket = null
        val api = runCatching { GatewayApi(next.url, { next.credential }, userAgent(), legacyCookie = { next.legacyCookie }) }.getOrElse {
            Log.w(TAG, "invalid server url ${next.url}", it)
            stopSelf()
            return
        }
        config = next
        socket = GatewaySocket(api, BuildConfig.VERSION_NAME, object : GatewaySocket.Listener {
            override fun onState(state: GatewaySocket.State) {
                this@ConnectionService.state = state
                if (state == GatewaySocket.State.UNAUTHORIZED) stopSelf()
            }

            override fun onEnvelope(envelope: Envelope) {
                notifier.handle(envelope) { frame -> socket?.send(frame) == true }
            }
        }, notifyOnly = true).also { it.start() }
    }

    override fun onDestroy() {
        connectivity.unregisterNetworkCallback(networkCallback)
        socket?.stop()
        socket = null
        super.onDestroy()
    }

    companion object {
        private const val TAG = "ConnectionService"

        /** Starts the service, or makes a running one pick up a changed server URL or credential. */
        fun start(context: Context) {
            runCatching { ContextCompat.startForegroundService(context, Intent(context, ConnectionService::class.java)) }
                .onFailure { Log.w(TAG, "could not start the connection service", it) }
        }

        fun stop(context: Context) {
            context.stopService(Intent(context, ConnectionService::class.java))
        }
    }
}
