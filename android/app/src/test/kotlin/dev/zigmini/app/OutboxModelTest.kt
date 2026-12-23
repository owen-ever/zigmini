package dev.zigmini.app

import android.app.Application
import android.content.ContextWrapper
import android.content.SharedPreferences
import android.graphics.Bitmap
import android.os.Looper
import androidx.compose.ui.graphics.asImageBitmap
import androidx.lifecycle.ViewModelStore
import dev.zigmini.core.ChatItem
import dev.zigmini.core.ClientMessages
import dev.zigmini.core.DecisionsPage
import dev.zigmini.core.GatewayEntry
import dev.zigmini.core.GatewayList
import dev.zigmini.core.GatewaySocket
import dev.zigmini.core.OutboxState
import dev.zigmini.core.SendMode
import dev.zigmini.core.parseEnvelope
import kotlinx.coroutines.Dispatchers
import okhttp3.OkHttpClient
import okhttp3.Protocol
import okhttp3.Response
import okhttp3.ResponseBody.Companion.toResponseBody
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config

/** A phone whose storage takes nothing for a gateway's own settings. */
private class FullStorage(app: Application) : ContextWrapper(app) {
    override fun getSharedPreferences(name: String, mode: Int): SharedPreferences {
        val real = super.getSharedPreferences(name, mode)
        return if (".gw." !in name) real else object : SharedPreferences by real {
            override fun edit(): SharedPreferences.Editor = Refusing(real.edit())
        }
    }

    private class Refusing(real: SharedPreferences.Editor) : SharedPreferences.Editor by real {
        override fun putString(key: String, value: String?): SharedPreferences.Editor = this
        override fun commit(): Boolean = false
    }
}

/** Bug 717: a text sent just before the connection breaks, through the app model's own ways out. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class OutboxModelTest {
    private val app: Application = RuntimeEnvironment.getApplication()
    private val models = ViewModelStore()
    private val a = GatewayEntry("a".repeat(32), "https://a.example", 1)
    private val b = GatewayEntry("b".repeat(32), "https://b.example", 2)
    private val store = GatewayStore(app, testKey).also { it.save(GatewayList(listOf(a, b), a.gatewayId)) }
    private val http = OkHttpClient.Builder().addInterceptor { chain ->
        val path = chain.request().url.encodedPath
        Response.Builder().request(chain.request()).protocol(Protocol.HTTP_1_1)
            .code(if (path == "/ws") 500 else 200).message("fixture")
            .body((if (path == "/api/device/status") """{"state":"pending"}""" else "{}").toResponseBody()).build()
    }.build()

    private val frames = mutableListOf<String>()
    private var socketTakes = true
    /** For each frame that went out, whether its text was already saved as on its way. */
    private val savedFirst = mutableListOf<Boolean>()

    /** The app on gateway A; a second call with the same [store] is the app opened again. */
    private fun start(store: GatewayStore = this.store, attachments: List<Attachment> = emptyList()) = AppModel(app, AppModelTestHooks(
        initialState = UiState(
            serverUrl = a.baseUrl, activeGateway = a.gatewayId, gateways = listOf(a, b), screen = Screen.Chat, attachments = attachments,
        ),
        decisions = { _, _ -> DecisionsPage() }, answerDecision = { _, _ -> null },
        sendFrame = { frame ->
            if (socketTakes) {
                frames += frame
                savedFirst += store.outbox(a.gatewayId).entries.any { it.id == idOf(frame) && it.state == OutboxState.Sending }
            }
            socketTakes
        },
    ), store, http, Dispatchers.Unconfined).also { models.put("model", it) }

    private fun saved(store: GatewayStore = this.store) = store.outbox(a.gatewayId).entries.map { it.id }

    private var model = start()

    /** The app ends and is opened again; ViewModelStore.put clears the model it replaces. */
    private fun reopen() {
        model = start()
    }

    @After fun close() {
        models.clear()
        http.dispatcher.executorService.shutdownNow()
        http.connectionPool.evictAll()
    }

    private fun drain() = shadowOf(Looper.getMainLooper()).idle()

    private fun frame(type: String, data: String, conv: String = "main", seq: Long? = null) =
        parseEnvelope("""{"type":"$type","conv":"$conv","ts":"2026-12-23T01:00:00.000Z",${seq?.let { "\"seq\":$it," }.orEmpty()}"data":$data}""")!!

    private fun open() {
        model.onSocketState(GatewaySocket.State.CONNECTING)
        model.onSocketState(GatewaySocket.State.OPEN)
        drain()
    }

    private fun snapshot(receipts: Boolean = true) =
        model.receive(frame("state.snapshot", if (receipts) """{"capabilities":{"textReceipts":1}}""" else "{}", conv = "*"))

    private fun connect(receipts: Boolean = true) {
        open()
        snapshot(receipts)
    }

    private fun drop() = model.onSocketState(GatewaySocket.State.CLOSED)

    private fun idOf(frame: String) = parseEnvelope(frame)!!.str("submissionId")

    private fun textOf(frame: String) = parseEnvelope(frame)!!.str("text")

    private fun waiting() = model.ui.value.outbox.entries.map { it.text to it.state }

    private fun messages() = model.ui.value.chat.items.filterIsInstance<ChatItem.User>().map { it.text }

    @Test
    fun aTextLostWithTheConnectionGoesAgainAtTheNextSnapshotAndEndsAsOneBubble() {
        connect()
        assertTrue(model.sendText(" 고쳐 줘 "))
        assertEquals(listOf("고쳐 줘" to OutboxState.Sending), waiting())
        val lost = frames.single()
        assertNotNull(idOf(lost))
        drop()
        open()
        assertEquals("nothing goes out before the snapshot", listOf(lost), frames)
        snapshot()
        assertEquals(listOf(lost, lost), frames)
        model.receive(frame("message.user", """{"text":"고쳐 줘","submissionId":"${idOf(lost)}"}""", seq = 5))
        model.receive(frame("input.receipt", """{"submissionId":"${idOf(lost)}","state":"stored","messageSeq":5}"""))
        assertEquals(listOf("고쳐 줘"), messages())
        assertTrue(waiting().isEmpty())
    }

    @Test
    fun aTextStoredBeforeTheBreakIsConfirmedByItsReceiptAndShownOnceFromHistory() {
        connect()
        model.sendText("저장됨")
        val id = idOf(frames.single())
        drop()
        connect()
        model.receive(frame("history", """{"conv":"main","mode":"after","hasMore":false,"events":[{"type":"message.user","conv":"main","ts":"t","seq":5,"data":{"text":"저장됨"}}]}"""))
        model.receive(frame("input.receipt", """{"submissionId":"$id","state":"stored","messageSeq":5}"""))
        assertEquals(listOf(id, id), frames.map(::idOf))
        assertEquals(listOf("저장됨"), messages())
        assertTrue(waiting().isEmpty())
    }

    @Test
    fun textsAcrossABreakKeepTheirOrderAndATextWrittenBeforeTheSnapshotWaitsBehindThem() {
        connect()
        for (text in listOf("하나", "둘", "셋")) assertTrue(model.sendText(text))
        val first = frames.toList()
        assertEquals(3, first.map(::idOf).toSet().size)
        drop()
        open()
        assertTrue(model.sendText("넷"))
        assertEquals(first, frames)
        snapshot()
        assertEquals(first, frames.drop(3).take(3))
        assertEquals(listOf("하나", "둘", "셋", "넷"), frames.drop(3).map(::textOf))
    }

    @Test
    fun anOlderGatewayGetsPlainFramesAndNothingIsResent() {
        connect(receipts = false)
        assertTrue(model.sendText("그냥 글"))
        assertTrue(waiting().isEmpty())
        drop()
        open()
        assertTrue(model.sendText("일찍 쓴 글"))
        snapshot(receipts = false)
        assertEquals(listOf(ClientMessages.text("main", "그냥 글"), ClientMessages.text("main", "일찍 쓴 글")), frames)
        assertTrue(waiting().isEmpty())
    }

    @Test
    fun aTextTakenBeforeTheGatewayLostReceiptsIsMarkedUnknown() {
        connect()
        model.sendText("어디에")
        drop()
        connect(receipts = false)
        assertEquals(1, frames.size)
        assertEquals(listOf("어디에" to OutboxState.Unknown), waiting())
    }

    @Test
    fun aRefusedTextShowsTheReasonAndGoesAgainWithItsIdOrLeaves() {
        connect()
        model.sendText("거절")
        val id = idOf(frames.single())!!
        model.receive(frame("error", """{"message":"invalid_reference","submissionId":"$id"}"""))
        assertEquals(listOf("거절" to OutboxState.Failed), waiting())
        assertTrue((model.ui.value.chat.items.single() as ChatItem.System).text.endsWith("invalid_reference"))
        model.resendText(id)
        assertEquals(listOf(id, id), frames.map(::idOf))
        assertEquals(listOf("거절" to OutboxState.Sending), waiting())
        model.receive(frame("error", """{"message":"invalid_reference","submissionId":"$id"}"""))
        model.discardText(id)
        assertTrue(waiting().isEmpty())
        assertEquals(2, frames.size)
    }

    @Test
    fun aCommandAndAHeldTextLeaveTheOutboxWithoutAStoredMessage() {
        connect()
        for ((text, state) in listOf("/version" to "done", "비밀" to "held")) {
            model.sendText(text)
            model.receive(frame("input.receipt", """{"submissionId":"${idOf(frames.last())}","state":"$state"}"""))
            assertTrue(state, waiting().isEmpty())
        }
        assertTrue(messages().isEmpty())
    }

    @Test
    fun anUnconfirmedTextStaysWithTheGatewayItWasWrittenFor() {
        connect()
        model.sendText("A에게")
        val sent = frames.single()
        model.selectGateway(b.gatewayId)
        drain()
        assertEquals(b.gatewayId, model.ui.value.activeGateway)
        assertTrue(waiting().isEmpty())
        connect()
        assertEquals("gateway B gets nothing of gateway A", listOf(sent), frames)
        model.selectGateway(a.gatewayId)
        drain()
        assertEquals(listOf("A에게" to OutboxState.Sending), waiting())
        connect()
        assertEquals(listOf(sent, sent), frames)
    }

    @Test
    fun aKnownBreakKeepsTheDraftInTheComposer() {
        connect()
        for (state in listOf(GatewaySocket.State.CLOSED, GatewaySocket.State.CONNECTING)) {
            model.dismissNotice()
            model.onSocketState(state)
            assertFalse("$state", model.sendText("남아야 함"))
            model.sendWithMode("남아야 함", SendMode.Ultra) { fail("$state must keep the draft") }
            assertNotNull(model.ui.value.notice)
        }
        assertTrue(frames.isEmpty())
        assertTrue(waiting().isEmpty())
    }

    @Test
    fun aSocketThatStopsTakingTextsLeavesThemForTheNextConnectionInOrder() {
        connect()
        socketTakes = false
        assertTrue(model.sendText("하나"))
        assertTrue(model.sendText("둘"))
        assertTrue(frames.isEmpty())
        drop()
        socketTakes = true
        connect()
        assertEquals(listOf("하나", "둘"), frames.map(::textOf))
    }

    @Test
    fun photosAndASendModeGoThroughTheOutboxToo() {
        val photo = Attachment("photo", Bitmap.createBitmap(4, 4, Bitmap.Config.ARGB_8888).asImageBitmap(), byteArrayOf(1), "image/png", "photo.png")
        model = start(attachments = listOf(photo))
        connect()
        var sent = 0
        model.sendWithImages("사진") { sent++ }
        drain()
        assertTrue(model.ui.value.attachments.isEmpty())
        model.sendWithMode("나눠서", SendMode.Swarm) { sent++ }
        assertEquals(2, sent)
        val entries = model.ui.value.outbox.entries
        assertEquals(listOf("사진", "나눠서"), entries.map { it.text })
        assertEquals(listOf("photo.png"), entries.first().images)
        assertEquals(entries.map { it.id }, frames.map(::idOf))
        assertEquals("swarm", parseEnvelope(frames.last())!!.str("mode"))
    }

    @Test
    fun aTextSentJustBeforeTheAppClosedGoesAgainOnceAndItsCopyLeavesWithTheReceipt() {
        connect()
        model.sendText("닫기 직전")
        val sent = frames.single()
        assertEquals("on disk before it is sent", listOf(true), savedFirst)
        reopen()
        assertEquals(listOf("닫기 직전" to OutboxState.Sending), waiting())
        open()
        assertEquals(listOf(sent), frames)
        snapshot()
        assertEquals(listOf(sent, sent), frames)
        model.receive(frame("input.receipt", """{"submissionId":"${idOf(sent)}","state":"stored","messageSeq":5}"""))
        assertTrue(waiting().isEmpty())
        assertTrue(saved().isEmpty())
        reopen()
        connect()
        assertEquals(2, frames.size)
    }

    @Test
    fun twoSavedTextsKeepTheirOrderAndAnOlderGatewayGetsNeither() {
        connect()
        model.sendText("하나")
        model.sendText("둘")
        val sent = frames.toList()
        reopen()
        connect()
        assertEquals(sent + sent, frames)
        reopen()
        connect(receipts = false)
        assertEquals(4, frames.size)
        assertEquals(listOf("하나" to OutboxState.Unknown, "둘" to OutboxState.Unknown), waiting())
        assertEquals(sent.map(::idOf), saved())
        reopen()
        connect()
        assertEquals("a text marked unknown waits for the user", 4, frames.size)
    }

    @Test
    fun aRefusedTextIsNotSentAfterReopeningUntilTheUserSendsItAgain() {
        connect()
        model.sendText("거절")
        val sent = frames.single()
        model.receive(frame("error", """{"message":"invalid_reference","submissionId":"${idOf(sent)}"}"""))
        reopen()
        connect()
        assertEquals(listOf("거절" to OutboxState.Failed), waiting())
        model.selectGateway(b.gatewayId)
        drain()
        model.selectGateway(a.gatewayId)
        drain()
        connect()
        assertEquals(listOf("거절" to OutboxState.Failed), waiting())
        assertEquals(listOf(sent), frames)
        model.resendText(idOf(sent)!!)
        assertEquals(listOf(sent, sent), frames)
        assertEquals("saved as sending before it goes out", listOf(true, true), savedFirst)
    }

    @Test
    fun aRefusedTextStaysSavedUntilItIsRemoved() {
        connect()
        model.sendText("거절")
        val id = idOf(frames.single())!!
        model.receive(frame("error", """{"message":"invalid_reference","submissionId":"$id"}"""))
        assertEquals(listOf(id), saved())
        model.discardText(id)
        assertTrue(saved().isEmpty())
    }

    @Test
    fun aBrokenSavedCopyDoesNotStopTheAppOrTheNextText() {
        store.settings(a.gatewayId).edit().putString(GatewayStore.KEY_OUTBOX, "[{\"id\":").commit()
        reopen()
        assertTrue(waiting().isEmpty())
        connect()
        assertTrue(model.sendText("새 글"))
        assertEquals(frames.map(::idOf), saved())
    }

    @Test
    fun aPhoneThatCannotSaveStillSends() {
        val full = GatewayStore(FullStorage(app), testKey)
        model = start(full)
        connect()
        assertTrue(model.sendText("그래도 간다"))
        assertEquals("그래도 간다", textOf(frames.single()))
        assertTrue(saved(full).isEmpty())
        model.receive(frame("input.receipt", """{"submissionId":"${idOf(frames.single())}","state":"stored"}"""))
        assertTrue(waiting().isEmpty())
    }

    @Test
    fun theTextsOfARemovedGatewayLeaveWithIt() {
        connect()
        model.sendText("A에게")
        model.removeGateway(a.gatewayId)
        drain()
        assertEquals(b.gatewayId, model.ui.value.activeGateway)
        assertTrue(waiting().isEmpty())
        assertTrue(saved().isEmpty())
    }
}
