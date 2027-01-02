package dev.zigmini.app

import android.app.Application
import android.app.Notification
import android.app.NotificationManager
import android.app.Service
import android.content.Intent
import android.os.Handler
import android.os.Looper
import dev.zigmini.core.GatewayEntry
import dev.zigmini.core.GatewayList
import dev.zigmini.core.GatewaySocket
import dev.zigmini.core.GatewaySocket.State
import java.io.Closeable
import java.net.InetAddress
import java.net.ServerSocket
import java.security.Provider
import java.security.Security
import java.util.concurrent.CompletableFuture
import java.util.concurrent.TimeUnit
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertSame
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.objectweb.asm.ClassReader
import org.objectweb.asm.Opcodes
import org.objectweb.asm.tree.ClassNode
import org.objectweb.asm.tree.FieldInsnNode
import org.objectweb.asm.tree.InsnNode
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import org.robolectric.shadows.ShadowLog

private const val SERVICE = "dev.zigmini.app.ConnectionService"

@Suppress("DEPRECATION") // The constructor with a text for the version is not in every Android the app runs on.
private class OrderKeystoreProvider : Provider("AndroidKeyStore", 1.0, "keys for tests") {
    init {
        put("KeyStore.AndroidKeyStore", TestKeystore::class.java.name)
    }
}

private fun Any.field(name: String): Any? = javaClass.getDeclaredField(name).apply { isAccessible = true }.get(this)

/**
 * A phone enrolled with the gateways Home and Office, and its real connection service, or a mutant of it as [type]. The computer of both
 * takes every connection and never answers, so a gateway has another state only when the test says so through the real socket listener.
 */
private class TwoGatewayPhone(type: Class<out Service>) : Closeable {
    private val app: Application = RuntimeEnvironment.getApplication()
    private val computer = ServerSocket(0, 50, InetAddress.getByName("127.0.0.1"))
    private val store = GatewayStore(app, testKey)
    private val controller = Robolectric.buildService(type)
    private var running = false
    val manager: NotificationManager = app.getSystemService(NotificationManager::class.java)
    val home = "a".repeat(32)
    val office = "b".repeat(32)
    val service: Service get() = controller.get()
    private val links get() = service.field("links") as NotifyConnections

    init {
        check(Security.addProvider(OrderKeystoreProvider()) > 0) { "there is an Android Keystore already" }
        ShadowLog.clear()
        store.list()
        val url = "http://127.0.0.1:${computer.localPort}"
        store.save(GatewayList(listOf(GatewayEntry(home, url, 1, name = "Home"), GatewayEntry(office, url, 1, name = "Office")), home))
        for (id in listOf(home, office)) store.secrets(id).save("device.fixture")
        controller.create()
        running = true
    }

    /** A start as Android gives it. The controller's own one also runs what waits on the main thread, and here that is the test's to say. */
    fun start() {
        service.onStartCommand(Intent(app, ConnectionService::class.java), 0, 1)
    }

    fun destroy() {
        running = false
        controller.destroy()
    }

    /** What the socket of gateway [id] does when its state becomes [state]. */
    fun report(id: String, state: State) {
        val link = (links.field("links") as Map<*, *>)[id]!!
        (link.field("socket")!!.field("listener") as GatewaySocket.Listener).onState(state)
    }

    /** The last step of a report alone: the connections tell the service that something changed. */
    fun tellChanged() = (links.field("listener") as NotifyConnections.Listener).onChanged()

    /** The summary and the lines that the connections have now. */
    fun current(): List<String> = store.language().let { listOf(links.summary(it)) + links.lines(it) }

    fun posted(): Notification? = shadowOf(manager).getNotification(ReminderNotifier.CONNECTION_ID)

    /** The summary and the lines of the notification that shows. */
    fun standing(): List<String> {
        val extras = posted()?.extras ?: return emptyList()
        return (listOf(extras.getCharSequence(Notification.EXTRA_TEXT)) + extras.getCharSequenceArray(Notification.EXTRA_TEXT_LINES).orEmpty()).map { it.toString() }
    }

    /** Starts [work] on a socket thread and returns when it is done or stands at the monitor of the service, which the caller holds. */
    fun onSocketThread(work: () -> Unit): Thread {
        val thread = Thread(work, "socket-of-the-test").apply { isDaemon = true; start() }
        val tooLate = CompletableFuture<Boolean>().completeOnTimeout(true, 20, TimeUnit.SECONDS)
        while (thread.isAlive && !(thread.state == Thread.State.BLOCKED && thread.stackTrace.firstOrNull()?.className == SERVICE)) {
            check(!tooLate.isDone) { "the socket thread neither ends nor stands at the monitor: ${thread.stackTrace.toList()}" }
            Thread.onSpinWait()
        }
        return thread
    }

    /** Waits for the end of [thread] and lets the main thread do what it was given. */
    fun finish(thread: Thread) {
        thread.join(20_000)
        assertFalse("the socket thread ends", thread.isAlive)
        drain()
    }

    fun drain() = shadowOf(Looper.getMainLooper()).idle()

    override fun close() {
        if (running) controller.destroy()
        computer.close()
        drain()
        Security.removeProvider("AndroidKeyStore")
    }
}

/** Home reports first and is held up before it writes; Office reports later and is done first. The notification has the newest texts. */
private fun guardNewestTexts(type: Class<out Service>) = TwoGatewayPhone(type).use { phone ->
    phone.start()
    phone.drain()
    val (first, older) = synchronized(phone.service) {
        val first = phone.onSocketThread { phone.report(phone.home, State.OPEN) }
        val older = phone.current()
        phone.report(phone.office, State.OPEN)
        first to older
    }
    phone.finish(first)
    assertNotEquals("the two reports give different texts", older, phone.current())
    assertEquals("the notification says what the connections say now", phone.current(), phone.standing())
    assertEquals("nothing went wrong on the way", emptyList<Any>(), ShadowLog.getLogsForTag("ConnectionService").map { it.msg })
}

/** A report that is on its way when the service ends, and one that comes after, bring no notification back. */
private fun guardNothingAfterTheEnd(type: Class<out Service>) = TwoGatewayPhone(type).use { phone ->
    phone.start()
    phone.drain()
    val late = synchronized(phone.service) {
        phone.onSocketThread { phone.report(phone.home, State.OPEN) }.also {
            phone.destroy()
            phone.manager.cancel(ReminderNotifier.CONNECTION_ID)
        }
    }
    phone.finish(late)
    assertNull("a report from before the end", phone.posted())
    phone.finish(phone.onSocketThread { phone.tellChanged() })
    assertNull("a report from after the end", phone.posted())
}

/** Android ends an app whose service does not show its notification in time, so a start does not wait for its turn on the main thread. */
private fun guardStartShowsItself(type: Class<out Service>) = TwoGatewayPhone(type).use { phone ->
    var turn = false
    Handler(Looper.getMainLooper()).post { turn = true }
    phone.start()
    assertFalse("the main thread did nothing else yet", turn)
    assertNotNull("the notification is up already", phone.posted())
    phone.drain()
    assertEquals("the connections that the start opened follow", phone.current(), phone.standing())
}

/** A start writes a passing state past the service's memory of what it wrote. When the state before comes back, it is written again. */
private fun guardStateBeforeAStartComesBack(type: Class<out Service>) = TwoGatewayPhone(type).use { phone ->
    phone.start()
    phone.drain()
    val before = phone.current()
    assertEquals(before, phone.standing())

    phone.report(phone.office, State.OPEN)
    phone.start()
    assertNotEquals(before, phone.current())
    assertEquals("the start writes what is true then", phone.current(), phone.standing())
    phone.report(phone.office, State.CONNECTING)
    phone.drain()
    assertEquals(before, phone.current())
    assertEquals("the state from before the start again", before, phone.standing())

    val posted = phone.posted()
    phone.tellChanged()
    phone.drain()
    assertSame("the same texts are not written twice", posted, phone.posted())
}

/** Bug 1070: the connection notification has the texts of the last change, whichever thread brings it. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], qualifiers = "en-rUS-w411dp-h891dp-port-mdpi")
class ConnectionNotificationOrderTest {
    @Test fun theNewestTextsStayWhenAnOlderReportIsHeldUp() = guardNewestTexts(ConnectionService::class.java)

    @Test fun nothingIsPostedAfterTheServiceEnded() = guardNothingAfterTheEnd(ConnectionService::class.java)

    @Test fun aStartPutsTheNotificationUpItself() = guardStartShowsItself(ConnectionService::class.java)

    @Test fun aStateThatComesBackAfterAStartIsWrittenAgain() = guardStateBeforeAStartComesBack(ConnectionService::class.java)
}

/** Code mutants of what writes the texts, and the same code without one of its notes of what it wrote. */
private object ConnectionTextsMutator : CodeMutator(
    SERVICE, { it == "writeTexts" || it == "onStartCommand" },
    mapOf(Regex("writeTexts@BIPUSH#0:6to7") to "the default-argument mask of GatewayStore(context): its constructor reads bits 2 and 4, never bit 1, for the context has no default"),
) {
    /** The jumps and constants of `writeTexts`, and every `shown = ...` left out. The rest of `onStartCommand` is not about the texts. */
    fun mutants(): List<Mutant> = all().filter { it.method.startsWith("writeTexts(") } + ClassNode().also { ClassReader(original).accept(it, 0) }.methods
        .filter { it.name == "writeTexts" || it.name == "onStartCommand" }
        .flatMap { method ->
            method.instructions.toArray().withIndex().filter { (_, insn) -> insn is FieldInsnNode && insn.opcode == Opcodes.PUTFIELD && insn.name == "shown" }
                .map { (index, _) -> Mutant("${method.name}@PUTFIELD shown:delete", method.name + method.desc, index, null) { list, at -> list.set(at, InsnNode(Opcodes.POP2)) } }
        }

    /** [bytes] as the service in a loader of its own, together with the classes inside it and its texts, which only their own package may use. */
    fun serviceOf(bytes: ByteArray): Class<out Service> {
        val parent = CodeMutator::class.java.classLoader!!
        val loader = object : ClassLoader(parent) {
            override fun loadClass(name: String, resolve: Boolean): Class<*> {
                if (name != SERVICE && !name.startsWith("$SERVICE$") && name != "dev.zigmini.app.ConnectionTexts") return super.loadClass(name, resolve)
                return synchronized(this) {
                    findLoadedClass(name) ?: (if (name == SERVICE) bytes else parent.getResourceAsStream(name.replace('.', '/') + ".class")!!.readBytes())
                        .let { defineClass(name, it, 0, it.size) }
                }
            }
        }
        return loader.loadClass(SERVICE).asSubclass(Service::class.java)
    }
}

/** Local only, like every mutation run: `./android/build.sh mutation [seed] 'dev.zigmini.app.ConnectionNotificationOrderMutationTest'`. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], qualifiers = "en-rUS-w411dp-h891dp-port-mdpi")
class ConnectionNotificationOrderMutationTest {
    private fun guards(bytes: ByteArray) {
        val type = ConnectionTextsMutator.serviceOf(bytes)
        guardNewestTexts(type)
        guardNothingAfterTheEnd(type)
        guardStartShowsItself(type)
        guardStateBeforeAStartComesBack(type)
    }

    @Test
    fun seededMutantsOfTheWrittenTextsAreKilled() {
        val seed = testSeed("connectionTextsMutants", env = "ZGW_MUTATION_SEED")
        val (excluded, candidates) = ConnectionTextsMutator.mutants().partition { ConnectionTextsMutator.excludedReason(it) != null }
        for (mutant in excluded) println("connectionTexts excluded $mutant: ${ConnectionTextsMutator.excludedReason(mutant)}")
        assertTrue("actual code candidates: ${candidates.size}", candidates.isNotEmpty())
        guards(ConnectionTextsMutator.original)
        val survivors = candidates.shuffled(kotlin.random.Random(seed)).take(12).filter { mutant ->
            val error = runCatching { guards(ConnectionTextsMutator.bytesOf(mutant)) }.exceptionOrNull()
            println("connectionTexts $mutant ${if (error == null) "SURVIVED" else "killed:${error.javaClass.simpleName}: ${error.message?.lineSequence()?.first()}"}")
            error == null
        }
        println("connectionTexts seed=$seed candidates=${candidates.size} survivors=${survivors.size}")
        assertTrue("seed=$seed survivors=$survivors", survivors.isEmpty())
    }
}
