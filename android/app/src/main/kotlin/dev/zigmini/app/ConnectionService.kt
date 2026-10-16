package dev.zigmini.app

import android.app.NotificationManager
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.net.ConnectivityManager
import android.net.Network
import android.os.Build
import android.os.IBinder
import android.util.Log
import androidx.core.content.ContextCompat
import dev.zigmini.core.Envelope
import dev.zigmini.core.GatewayApi
import dev.zigmini.core.GatewaySocket
import dev.zigmini.core.gatewayLabel
import java.util.concurrent.Executors

/**
 * Keeps a notify socket of its own open to every enrolled gateway while the app is in the background, so schedule
 * reminders and work questions of all gateways arrive as notifications (improvement 88). The one foreground
 * notification shows each gateway's connection state. A gateway that refuses the device (401) stops only its own
 * socket; the service runs until no gateway with a credential is left or every one of them refused the device.
 */
class ConnectionService : Service() {
    private lateinit var notifier: ReminderNotifier
    private lateinit var connectivity: ConnectivityManager
    private lateinit var links: NotifyConnections
    private val background = Executors.newSingleThreadExecutor { r -> Thread(r, "zgw-notify-profile").apply { isDaemon = true } }
    private var shown: Triple<String?, String, List<String>>? = null

    private val networkCallback = object : ConnectivityManager.NetworkCallback() {
        override fun onAvailable(network: Network) = links.reconnect()
    }

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onCreate() {
        super.onCreate()
        notifier = ReminderNotifier(this).also { it.ensureChannels() }
        links = NotifyConnections(::openSocket, ::readProfile, background, object : NotifyConnections.Listener {
            override fun onChanged() = changed()

            override fun onEnvelope(gatewayId: String, profile: GatewayProfile, envelope: Envelope, send: (String) -> Boolean) {
                notifier.handle(NotifyGateway(gatewayId, profile.label, profile.icon), envelope, send)
            }
        })
        connectivity = getSystemService(ConnectivityManager::class.java)
        connectivity.registerDefaultNetworkCallback(networkCallback)
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        val store = GatewayStore(this)
        val notification = notifier.connectionNotification(store.list().activeEntry?.name, links.summary(), links.lines())
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
            startForeground(ReminderNotifier.CONNECTION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_REMOTE_MESSAGING)
        } else {
            startForeground(ReminderNotifier.CONNECTION_ID, notification)
        }
        val targets = store.notifyTargets()
        links.sync(targets)
        if (targets.isEmpty() || !links.keepsRunning()) {
            stopSelf()
            return START_NOT_STICKY
        }
        return START_STICKY
    }

    private fun openSocket(target: GatewayTarget, listener: GatewaySocket.Listener): GatewaySocket =
        GatewaySocket(api(target), BuildConfig.VERSION_NAME, listener, notifyOnly = true)

    private fun api(target: GatewayTarget) =
        GatewayApi(target.entry.baseUrl, { target.credential }, userAgent(), legacyCookie = { target.entry.legacyCookie })

    /** The gateway's agent name (`GET /api/gateway`) and icon (`GET /api/profile/icon`); either may be missing. */
    private fun readProfile(target: GatewayTarget): GatewayProfile {
        val api = api(target)
        val name = runCatching { api.gateway()?.agentName }.getOrNull()
        val icon = runCatching { api.profileIcon()?.let(::iconBitmap) }.getOrNull()
        return GatewayProfile(gatewayLabel(name, target.entry.name, target.entry.baseUrl), icon)
    }

    private fun changed() {
        if (!links.keepsRunning()) {
            stopSelf()
            return
        }
        val next = Triple(GatewayStore(this).list().activeEntry?.name, links.summary(), links.lines())
        synchronized(this) {
            if (next == shown) return
            shown = next
        }
        runCatching {
            getSystemService(NotificationManager::class.java)
                .notify(ReminderNotifier.CONNECTION_ID, notifier.connectionNotification(next.first, next.second, next.third))
        }.onFailure { Log.w(TAG, "could not update the connection notification", it) }
    }

    override fun onDestroy() {
        connectivity.unregisterNetworkCallback(networkCallback)
        links.stopAll()
        background.shutdownNow()
        super.onDestroy()
    }

    companion object {
        private const val TAG = "ConnectionService"
        private const val ICON_PX = 192

        internal fun iconBitmap(bytes: ByteArray): Bitmap? {
            val bitmap = BitmapFactory.decodeByteArray(bytes, 0, bytes.size) ?: return null
            if (bitmap.width <= ICON_PX && bitmap.height <= ICON_PX) return bitmap
            return Bitmap.createScaledBitmap(bitmap, ICON_PX, ICON_PX, true)
        }

        /** Starts the service, or makes a running one pick up added, removed or changed gateways and credentials. */
        fun start(context: Context) {
            runCatching { ContextCompat.startForegroundService(context, Intent(context, ConnectionService::class.java)) }
                .onFailure { Log.w(TAG, "could not start the connection service", it) }
        }

        fun stop(context: Context) {
            context.stopService(Intent(context, ConnectionService::class.java))
        }
    }
}
