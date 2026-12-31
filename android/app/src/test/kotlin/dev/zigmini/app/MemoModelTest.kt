package dev.zigmini.app

import android.app.Application
import android.graphics.Bitmap
import android.net.Uri
import android.os.Looper
import androidx.compose.ui.graphics.asImageBitmap
import androidx.lifecycle.ViewModelStore
import dev.zigmini.core.DecisionsPage
import dev.zigmini.core.GatewayEntry
import dev.zigmini.core.GatewayException
import dev.zigmini.core.GatewayList
import dev.zigmini.core.GatewaySocket
import dev.zigmini.core.Memo
import dev.zigmini.core.parseEnvelope
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.Dispatchers
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonPrimitive
import okhttp3.OkHttpClient
import okhttp3.Protocol
import okhttp3.Response
import okhttp3.ResponseBody.Companion.toResponseBody
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import java.io.IOException
import java.time.Duration

/** The memo of one gateway: it replaces the text or the photos as a whole and stamps each save, like `setMemo` of the gateway's store. */
internal class MemoGateway {
    var memo = Memo()
        private set
    var reachable = true
    /** The next save arrives, and its answer is lost with the connection. */
    var losesAnswer = false
    var reads = 0
        private set
    val saves = mutableListOf<Pair<String?, List<String>?>>()
    /** When set, a request has already been served and its answer waits for this. */
    var readAnswer: CompletableDeferred<Unit>? = null
    var saveAnswer: CompletableDeferred<Unit>? = null
    private var tick = 0

    fun set(text: String = memo.text, images: List<String> = memo.images): Memo =
        Memo(text = text, images = images, updatedAt = "2026-12-31T05:00:%02d.000Z".format(++tick)).also { memo = it }

    suspend fun read(): Memo {
        if (!reachable) throw IOException("offline")
        if (++reads > 50) throw AssertionError("asked without an end")
        val answer = memo
        readAnswer?.await()
        return answer
    }

    suspend fun save(text: String?, images: List<String>?): Memo {
        if (!reachable) throw IOException("offline")
        saves += text to images
        if (saves.size > 50) throw AssertionError("saved without an end")
        val answer = set(text ?: memo.text, images ?: memo.images)
        if (losesAnswer) throw IOException("the answer is lost")
        saveAnswer?.await()
        return answer
    }
}

/** Bug 979: what was written in the app's memo stays until the gateway has it, through the app model's own ways. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class MemoModelTest {
    private val app: Application = RuntimeEnvironment.getApplication()
    private val models = ViewModelStore()
    private val a = GatewayEntry("a".repeat(32), "https://a.example", 1)
    private val b = GatewayEntry("b".repeat(32), "https://b.example", 2)
    private val store = GatewayStore(app, testKey).also { it.save(GatewayList(listOf(a, b), a.gatewayId)) }
    private val gatewayA = MemoGateway()
    private val gatewayB = MemoGateway()
    private val http = OkHttpClient.Builder().addInterceptor { chain ->
        val path = chain.request().url.encodedPath
        Response.Builder().request(chain.request()).protocol(Protocol.HTTP_1_1)
            .code(if (path == "/ws") 500 else 200).message("fixture")
            .body((if (path == "/api/device/status") """{"state":"pending"}""" else "{}").toResponseBody()).build()
    }.build()
    private val thumb = Bitmap.createBitmap(4, 4, Bitmap.Config.ARGB_8888).asImageBitmap()
    /** Runs while a picked photo goes up. */
    private var duringUpload: () -> Unit = {}

    private fun gateway() = if (model.ui.value.activeGateway == a.gatewayId) gatewayA else gatewayB

    /** The app on gateway A; a second call is the app opened again. */
    private fun start(): AppModel = AppModel(app, AppModelTestHooks(
        initialState = UiState(serverUrl = a.baseUrl, activeGateway = a.gatewayId, gateways = listOf(a, b), screen = Screen.Chat),
        decisions = { _, _ -> DecisionsPage() }, answerDecision = { _, _ -> null },
        memo = { gateway().read() }, saveMemo = { text, images -> gateway().save(text, images) },
        upload = { duringUpload(); "up-${it.id}" },
        prepare = { uri -> Attachment(uri.lastPathSegment!!, thumb, ByteArray(3), "image/jpeg", "${uri.lastPathSegment}.jpg") },
    ), store, http, Dispatchers.Unconfined).also { models.put("model", it) }

    private var model = start()

    @After fun close() {
        models.clear()
        http.dispatcher.executorService.shutdownNow()
        http.connectionPool.evictAll()
    }

    private fun drain() = shadowOf(Looper.getMainLooper()).idle()

    /** The pause after typing passes on the looper's own clock; nothing waits for real time. */
    private fun pause() = shadowOf(Looper.getMainLooper()).idleFor(Duration.ofSeconds(1))

    private fun connect() {
        gateway().reachable = true
        model.onSocketState(GatewaySocket.State.CONNECTING)
        model.onSocketState(GatewaySocket.State.OPEN)
        drain()
    }

    private fun drop() {
        gateway().reachable = false
        model.onSocketState(GatewaySocket.State.CLOSED)
    }

    private fun write(text: String) {
        model.editMemo(text)
        pause()
    }

    /** The notice another client's save sends to every device. */
    private fun notice(memo: Memo) = model.receive(parseEnvelope(
        """{"type":"memo.updated","conv":"*","data":{"text":${JsonPrimitive(memo.text)},"images":${JsonArray(memo.images.map(::JsonPrimitive))},"updatedAt":"${memo.updatedAt}","clientId":"web-1"}}""",
    )!!)

    private fun text() = model.ui.value.memoText

    private fun images() = model.ui.value.memoImages

    /** The memo is open on gateway A with [text], then the connection is gone. */
    private fun openThenDrop(text: String) {
        gatewayA.set(text)
        connect()
        model.setMemoOpen(true)
        drain()
        assertEquals(text, text())
        drop()
    }

    @Test
    fun wordsWrittenWithoutAConnectionAreSavedWhenItIsBackAndTheMemoStayedOpen() {
        openThenDrop("milk")
        write("milk\nbread")
        assertNotNull("the failed save still says so", model.ui.value.notice)
        assertTrue(gatewayA.saves.isEmpty())
        connect()
        assertEquals("milk\nbread", text())
        assertEquals("milk\nbread", gatewayA.memo.text)
        assertEquals("one save", 1, gatewayA.saves.size)
    }

    @Test
    fun wordsWrittenWithoutAConnectionAreSavedAlsoWhenTheMemoWasClosedAndOpenedAgain() {
        openThenDrop("milk")
        write("milk\nbread")
        model.setMemoOpen(false)
        connect()
        assertEquals("saved while the memo is closed", "milk\nbread", gatewayA.memo.text)
        model.setMemoOpen(true)
        drain()
        assertEquals("milk\nbread", text())
        assertEquals("milk\nbread", gatewayA.memo.text)
    }

    @Test
    fun wordsWrittenJustBeforeTheAppClosedAreThereAndSavedWhenItOpensAgain() {
        openThenDrop("milk")
        write("milk\nbread")
        model.editMemo("milk\nbread\neggs")
        model = start()
        assertEquals("milk\nbread\neggs", text())
        connect()
        assertEquals("milk\nbread\neggs", text())
        assertEquals("milk\nbread\neggs", gatewayA.memo.text)
        model = start()
        connect()
        assertEquals("nothing is left to save", 1, gatewayA.saves.size)
    }

    @Test
    fun unsavedWordsStayWithTheGatewayTheyWereWrittenFor() {
        gatewayB.set("the memo of B")
        openThenDrop("milk")
        write("milk\nbread")
        model.selectGateway(b.gatewayId)
        drain()
        assertEquals("", text())
        connect()
        model.setMemoOpen(true)
        drain()
        pause()
        assertEquals("the memo of B", text())
        assertTrue("gateway B gets nothing of gateway A", gatewayB.saves.isEmpty())
        model.selectGateway(a.gatewayId)
        drain()
        assertEquals("milk\nbread", text())
        connect()
        assertEquals("milk\nbread", gatewayA.memo.text)
        assertEquals("the memo of B", gatewayB.memo.text)
    }

    @Test
    fun theUnsavedWordsOfARemovedGatewayLeaveWithIt() {
        openThenDrop("milk")
        write("milk\nbread")
        model.removeGateway(a.gatewayId)
        drain()
        assertEquals("", text())
        assertTrue(store.settings(a.gatewayId).all.isEmpty())
    }

    @Test
    fun wordsOfAnotherDeviceStayAboveTheOnesWrittenHereMeanwhile() {
        openThenDrop("milk")
        write("milk\nbread")
        gatewayA.set("milk\neggs")
        connect()
        assertEquals("milk\neggs\nbread", text())
        assertEquals("milk\neggs\nbread", gatewayA.memo.text)
    }

    @Test
    fun wordsWrittenBeforeTheFirstReadGoBelowTheStoredOnes() {
        gatewayA.set("milk")
        gatewayA.reachable = false
        write("bread")
        connect()
        assertEquals("milk\nbread", text())
        assertEquals("milk\nbread", gatewayA.memo.text)
    }

    @Test
    fun aSaveWhoseAnswerWasLostIsNotAddedASecondTime() {
        openThenDrop("milk")
        connect()
        gatewayA.losesAnswer = true
        write("milk\nbread")
        assertEquals("milk\nbread", gatewayA.memo.text)
        drop()
        model.editMemo("milk\nbread and butter")
        gatewayA.losesAnswer = false
        connect()
        pause()
        assertEquals("milk\nbread and butter", text())
        assertEquals("milk\nbread and butter", gatewayA.memo.text)
    }

    @Test
    fun aSaveThatFailsAfterTheNextConnectionOpenedIsMadeAgain() {
        openThenDrop("milk")
        connect()
        val hangs = CompletableDeferred<Unit>()
        gatewayA.saveAnswer = hangs
        write("milk\nbread")
        gatewayA.set("milk")
        gatewayA.saveAnswer = null
        drop()
        connect()
        hangs.completeExceptionally(IOException("timeout"))
        drain()
        assertEquals("milk\nbread", text())
        assertEquals("milk\nbread", gatewayA.memo.text)
        assertNull("the words are saved, so nothing failed", model.ui.value.notice)
    }

    @Test
    fun aRefusedSaveKeepsTheWordsAndSaysSo() {
        openThenDrop("milk")
        connect()
        val refuses = CompletableDeferred<Unit>()
        gatewayA.saveAnswer = refuses
        write("milk\nbread")
        gatewayA.saveAnswer = null
        gatewayA.set("milk")
        refuses.completeExceptionally(GatewayException(413, "memo_too_long"))
        drain()
        assertEquals("milk\nbread", text())
        assertNotNull(model.ui.value.notice)
        assertEquals("nothing is tried again by itself", 1, gatewayA.saves.size)
        write("milk\nbread!")
        assertEquals("milk\nbread!", gatewayA.memo.text)
    }

    @Test
    fun onlyOneSaveOfTheWordsIsUnderWayAtATime() {
        openThenDrop("milk")
        connect()
        val first = CompletableDeferred<Unit>()
        gatewayA.saveAnswer = first
        write("one")
        write("one two")
        assertEquals(listOf("one"), gatewayA.saves.map { it.first })
        gatewayA.saveAnswer = null
        first.complete(Unit)
        drain()
        assertEquals(listOf("one", "one two"), gatewayA.saves.map { it.first })
        assertEquals("one two", text())
    }

    @Test
    fun aReadThatComesAfterTheSaveDoesNotBringTheOlderWordsBack() {
        gatewayA.set("milk")
        connect()
        val late = CompletableDeferred<Unit>()
        gatewayA.readAnswer = late
        model.setMemoOpen(true)
        drain()
        gatewayA.readAnswer = null
        write("bread")
        val saved = gatewayA.memo.text
        assertTrue("the words are saved: $saved", saved.endsWith("bread"))
        late.complete(Unit)
        drain()
        assertEquals(saved, text())
        assertEquals(saved, gatewayA.memo.text)
    }

    @Test
    fun aReadThatComesAfterAPhotoWasRemovedDoesNotBringItBack() {
        gatewayA.set(images = listOf("one.jpg", "two.jpg"))
        connect()
        model.setMemoOpen(true)
        drain()
        val late = CompletableDeferred<Unit>()
        gatewayA.readAnswer = late
        model.setMemoOpen(true)
        drain()
        gatewayA.readAnswer = null
        model.removeMemoImage("one.jpg")
        drain()
        late.complete(Unit)
        drain()
        assertEquals(listOf("two.jpg"), images())
        assertEquals(listOf("two.jpg"), gatewayA.memo.images)
    }

    @Test
    fun aNoticeOlderThanTheMemoOnThePhoneIsLeftOut() {
        gatewayA.set("milk")
        connect()
        model.setMemoOpen(true)
        drain()
        val older = gatewayA.set("eggs", listOf("web.jpg"))
        write("bread")
        notice(older)
        assertEquals(gatewayA.memo.text, text())
        notice(gatewayA.set("tea", listOf("new.jpg")))
        assertEquals("tea", text())
        assertEquals(listOf("new.jpg"), images())
    }

    @Test
    fun aPhotoOfAnotherDeviceStaysWhenOneGoesUpHere() {
        gatewayA.set("milk")
        connect()
        model.setMemoOpen(true)
        drain()
        duringUpload = { notice(gatewayA.set(images = listOf("web.jpg"))) }
        model.addMemoImages(listOf(Uri.parse("content://pick/a")))
        drain()
        assertEquals(listOf("web.jpg", "up-a"), images())
        assertEquals(listOf("web.jpg", "up-a"), gatewayA.memo.images)
        assertEquals("milk", gatewayA.memo.text)
    }

    @Test
    fun aThirdPhotoIsRefusedWhenAnotherDeviceFilledTheMemoMeanwhile() {
        gatewayA.set(images = listOf("one.jpg"))
        connect()
        model.setMemoOpen(true)
        drain()
        duringUpload = { notice(gatewayA.set(images = listOf("one.jpg", "web.jpg"))) }
        model.addMemoImages(listOf(Uri.parse("content://pick/a")))
        drain()
        assertEquals(listOf("one.jpg", "web.jpg"), images())
        assertEquals(listOf("one.jpg", "web.jpg"), gatewayA.memo.images)
        assertNotNull(model.ui.value.notice)
        assertTrue(model.ui.value.memoUploads.isEmpty())
    }
}
