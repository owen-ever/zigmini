package dev.zigmini.app

import android.app.Application
import android.os.Looper
import androidx.compose.ui.graphics.ImageBitmap
import androidx.lifecycle.ViewModelStore
import dev.zigmini.core.ChatState
import dev.zigmini.core.DecisionsPage
import dev.zigmini.core.GatewayEntry
import dev.zigmini.core.GatewayException
import dev.zigmini.core.GatewayJson
import dev.zigmini.core.GatewayList
import dev.zigmini.core.GatewaySocket
import dev.zigmini.core.WorkChatPage
import dev.zigmini.core.WorkDelivery
import dev.zigmini.core.WorkMessage
import dev.zigmini.core.WorkSendFailure
import dev.zigmini.core.WorkSendResult
import dev.zigmini.core.WorkStop
import dev.zigmini.core.WorkStopKind
import dev.zigmini.core.parseEnvelope
import dev.zigmini.core.workChatCloseFrame
import dev.zigmini.core.workChatOpenFrame
import kotlinx.coroutines.Dispatchers
import kotlinx.serialization.json.jsonObject
import okhttp3.OkHttpClient
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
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

/** The model's side of a work's conversation (improvement 883): what the gateway is told, what is sent, and what closes the conversation. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class WorkTalkModelTest {
    private val app: Application = RuntimeEnvironment.getApplication()
    private val models = ViewModelStore()
    private val gateway = GatewayEntry("a".repeat(32), "https://a.example", 1)
    private val store = GatewayStore(app, testKey).also { it.save(GatewayList(listOf(gateway), gateway.gatewayId)) }
    private val http = OkHttpClient.Builder().addInterceptor { throw IOException("fixture offline") }.build()

    private val frames = mutableListOf<String>()
    private val posted = mutableListOf<Pair<WorkMessage<Attachment>, List<String>>>()
    private val uploads = mutableListOf<String>()
    private var upload: (Attachment) -> String = { "stored-${it.id}" }
    private var answer: () -> WorkSendResult = { WorkSendResult.Taken(WorkDelivery.Waiting) }
    private var stop: () -> Boolean = { true }
    private val calls = object : WorkTalkCalls {
        override suspend fun older(workId: String, before: String): WorkChatPage = throw IOException("fixture offline")
        override suspend fun send(message: WorkMessage<Attachment>, images: List<String>): WorkSendResult {
            posted += message to images
            return answer()
        }
        override suspend fun stop(workId: String, stop: WorkStop): Boolean = this@WorkTalkModelTest.stop()
        override suspend fun upload(photo: Attachment): String {
            uploads += photo.id
            return this@WorkTalkModelTest.upload(photo)
        }
    }

    private val model = AppModel(app, AppModelTestHooks(
        initialState = UiState(serverUrl = gateway.baseUrl, activeGateway = gateway.gatewayId, gateways = listOf(gateway), screen = Screen.Chat,
            connection = GatewaySocket.State.OPEN, chat = ChatState()),
        sendFrame = { frames += it; true },
        decisions = { _, _ -> DecisionsPage() }, answerDecision = { _, _ -> null },
        prepare = { uri -> photo(uri.lastPathSegment.orEmpty()) }, talk = calls,
    ), store, http, Dispatchers.Unconfined).also { models.put("model", it) }

    private val chat get() = model.ui.value.talk.chat

    @After fun close() { models.clear(); http.dispatcher.executorService.shutdownNow(); http.connectionPool.evictAll() }

    private fun drain() = shadowOf(Looper.getMainLooper()).idle()
    private fun photo(id: String) = Attachment(id, ImageBitmap(1, 1), ByteArray(1), "image/jpeg", "$id.jpg")
    private fun card(id: String, state: String = "running") =
        """{"kind":"work","id":"$id","conv":"main","title":"Work $id","state":"$state","updatedAt":"2026-12-29T02:00:00.000Z"}"""

    private fun connect(offer: String = ""","workChat":true""", vararg works: String = arrayOf(card("w1"), card("w2", "completed"))) {
        model.receive(parseEnvelope("""{"conv":"*","type":"state.snapshot","data":{"conversations":[],"workStatus":{"rev":1,"items":[${works.joinToString(",")}]}$offer}}""")!!)
        drain()
    }

    private fun page(id: String, ended: Boolean = false, answering: Boolean = false) {
        model.receive(parseEnvelope(
            """{"conv":"work:$id","type":"work.chat.page","data":{"workId":"$id","rows":[],"before":null,"live":null,"work":{"id":"$id","title":"Work $id",
            "state":"${if (ended) "completed" else "running"}","ended":$ended,"answering":$answering,"canWrite":true,"refusal":null,"clearable":$ended,"updatedAt":"2026-12-29T02:00:00.000Z"}}}""",
        )!!)
    }

    private fun open(id: String) {
        model.openWorkTalk(id)
        drain()
    }

    @Test fun aPressOnACardOpensTheConversationOnTheWorkPageAlsoOfAWorkThatHasEnded() {
        connect()
        assertTrue(model.ui.value.workTalks)
        for (id in listOf("w1", "w2")) {
            open(id)
            assertEquals(AppPage.Work, model.ui.value.page)
            assertEquals(id, chat.workId)
            assertEquals("its detail is read with it", id, model.ui.value.workDetail?.id)
        }
        assertEquals(listOf(workChatOpenFrame("w1"), workChatCloseFrame("w1"), workChatOpenFrame("w2")), frames.filter { "work.chat" in it })
        page("w2", ended = true)
        assertEquals("Work w2", chat.work?.title)
        open("gone")
        assertNull("a work that is not on the board opens nothing", model.ui.value.workDetail)
    }

    @Test fun aGatewayWithoutConversationsOffersNoneAndOneThatStopsOfferingThemClosesTheOpenOne() {
        connect(offer = "")
        assertFalse(model.ui.value.workTalks)
        connect()
        open("w1")
        model.onSocketState(GatewaySocket.State.CLOSED); drain()
        assertEquals("a lost connection leaves the conversation on screen", "w1", chat.workId)
        model.onSocketState(GatewaySocket.State.OPEN)
        frames.clear()
        connect()
        assertEquals("the new connection is told what it shows", listOf(workChatOpenFrame("w1")), frames.filter { "work.chat" in it })
        model.onSocketState(GatewaySocket.State.CLOSED)
        model.onSocketState(GatewaySocket.State.OPEN)
        connect(offer = "")
        assertNull(chat.workId)
        assertEquals("its detail stays, as such a gateway shows it", "w1", model.ui.value.workDetail?.id)
    }

    @Test fun everyWayFromTheWorkPageClosesTheConversationAndKeepsWhatWasWritten() {
        connect()
        for (leave in listOf<() -> Unit>({ model.openPage(AppPage.Chat) }, { model.openMore(null) }, { model.closeWorkTalk() })) {
            open("w1"); page("w1")
            model.talkActions {}.write("half a sentence")
            val opening = model.ui.value.talk.opening
            frames.clear()
            leave(); drain()
            assertNull(chat.workId)
            assertNull(model.ui.value.workDetail)
            assertEquals(listOf(workChatCloseFrame("w1")), frames.filter { "work.chat" in it })
            open("w1")
            assertEquals("half a sentence", chat.draft.text)
            assertEquals("the same work opened again is a new opening", opening + 1, model.ui.value.talk.opening)
        }
        model.receive(parseEnvelope("""{"conv":"*","type":"work.status","data":{"rev":2,"items":[${card("w2", "completed")}]}}""")!!); drain()
        assertNull("a work that left the board takes its conversation along", chat.workId)
    }

    @Test fun aTextThatDidNotGetThereIsSentAgainUnderItsIdAndItsPhotosGoUpOnce() {
        connect(); open("w1"); page("w1")
        val talk = model.talkActions {}
        assertFalse("nothing was written", talk.send(false))
        model.addTalkPhotos(listOf("p1", "p2").map { android.net.Uri.parse("content://photos/$it") }); drain()
        assertEquals(listOf("p1", "p2"), chat.draft.photos.map { it.id })
        talk.write("look at these")
        upload = { if (it.id == "p2") throw GatewayException(413, "too_large") else "stored-${it.id}" }
        assertTrue(talk.send(false)); drain()
        assertEquals(WorkSendFailure.Picture, chat.waiting.single().failure)
        assertTrue("the draft went into the text", chat.draft.empty)
        val id = chat.waiting.single().id
        upload = { "stored-${it.id}" }
        answer = { throw IOException("fixture offline") }
        talk.retry(id); drain()
        assertEquals(WorkSendFailure.Network, chat.waiting.single().failure)
        answer = { WorkSendResult.Taken(WorkDelivery.Waiting) }
        talk.retry(id); drain()
        assertEquals(listOf("p1", "p2", "p2"), uploads)
        assertEquals(listOf(id, id), posted.map { it.first.id })
        assertEquals(listOf("stored-p1", "stored-p2"), posted.last().second)
        assertEquals(WorkDelivery.Waiting, chat.waiting.single().delivery)
    }

    @Test fun aTextThatTheSecurityCheckHoldsBringsItsCardAndAStopThatDidNotArriveIsSaid() {
        connect(); open("w1"); page("w1", answering = true)
        val card = """{"id":"held-1","conv":"main","source":"message","status":"pending","revision":1,"createdAt":"2026-12-29T02:00:00.000Z","updatedAt":"2026-12-29T02:00:00.000Z"}"""
        answer = { WorkSendResult.Failed(WorkSendFailure.Held, GatewayJson.parseToJsonElement(card).jsonObject) }
        model.talkActions {}.write("a text with a key")
        model.talkActions {}.send(false); drain()
        assertEquals(WorkSendFailure.Held, chat.waiting.single().failure)
        assertNotNull(model.ui.value.security.items["held-1"])
        stop = { throw IOException("fixture offline") }
        model.talkActions {}.stop(WorkStopKind.Answer); drain()
        assertNull("it may be asked again", chat.stopping)
        assertEquals("The stop request did not arrive. Try again.", model.ui.value.notice)
    }
}
