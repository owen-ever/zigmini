package dev.zigmini.app

import android.app.Application
import android.os.Looper
import androidx.lifecycle.ViewModelStore
import dev.zigmini.core.Bookmark
import dev.zigmini.core.DecisionsPage
import dev.zigmini.core.GatewayEntry
import dev.zigmini.core.GatewayException
import dev.zigmini.core.GatewayList
import dev.zigmini.core.I18n
import dev.zigmini.core.UiLanguage
import dev.zigmini.core.parseEnvelope
import dev.zigmini.core.strings.AppStrings
import kotlinx.coroutines.Dispatchers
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

/** A `history` answer with the messages [seqs] of the main chat. */
internal fun bookmarkHistory(mode: String, seqs: IntRange, hasMore: Boolean) = parseEnvelope(
    """{"type":"history","conv":"main","data":{"conv":"main","mode":"$mode","hasMore":$hasMore,"events":[${seqs.joinToString(",") { bookmarkMessage(it) }}]}}""",
)!!

internal fun bookmarkMessage(seq: Int, text: String = "message $seq") =
    """{"v":1,"id":"m$seq","seq":$seq,"ts":"2026-12-31T08:00:00.000Z","conv":"main","type":"message.user","data":{"text":"$text"}}"""

/** The bookmark of the main chat in the app's model: what the gateway says, what the app asks of it, and the way to the message. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class BookmarkModelTest {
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
    private val asked = mutableListOf<Long?>()
    private val frames = mutableListOf<String>()
    private var refusal: Exception? = null

    private val model = AppModel(app, AppModelTestHooks(
        initialState = UiState(serverUrl = a.baseUrl, activeGateway = a.gatewayId, gateways = listOf(a, b), screen = Screen.Chat),
        decisions = { _, _ -> DecisionsPage() }, answerDecision = { _, _ -> null }, sendFrame = { frames += it; true },
        saveBookmark = { seq -> asked += seq; refusal?.let { throw it } },
    ), store, http, Dispatchers.Unconfined).also { models.put("model", it) }

    @After fun close() {
        models.clear()
        http.dispatcher.executorService.shutdownNow()
        http.connectionPool.evictAll()
    }

    private fun drain() = shadowOf(Looper.getMainLooper()).idle()

    private fun snapshot(data: String) = model.receive(parseEnvelope("""{"type":"state.snapshot","conv":"*","data":$data}""")!!)

    private fun updated(seq: Long?) = model.receive(parseEnvelope("""{"type":"bookmark.updated","conv":"*","data":{"seq":$seq}}""")!!)

    private fun older() = frames.filter { "\"history.get\"" in it && "\"before\"" in it }

    private fun words(key: String) = I18n.t(AppStrings, key, UiLanguage.EN)

    @Test fun theSnapshotSetsItAndOneWithoutItTakesTheOfferBack() {
        assertNull("nothing is offered before the snapshot", model.ui.value.chatBookmark)
        snapshot("""{"bookmark":7}""")
        assertEquals(Bookmark(7), model.ui.value.chatBookmark)
        snapshot("""{"bookmark":null}""")
        assertEquals(Bookmark(null), model.ui.value.chatBookmark)
        snapshot("{}")
        assertNull("an older gateway", model.ui.value.chatBookmark)
    }

    @Test fun anotherDevicesBookmarkComesWithTheGlobalEvent() {
        snapshot("""{"bookmark":null}""")
        updated(9)
        assertEquals(Bookmark(9), model.ui.value.chatBookmark)
        updated(null)
        assertEquals(Bookmark(null), model.ui.value.chatBookmark)
    }

    @Test fun theAnswerOfARequestChangesNothingAndTheEventDoes() {
        snapshot("""{"bookmark":3}""")
        model.setBookmark(5)
        drain()
        assertEquals(listOf<Long?>(5), asked)
        assertEquals("a late answer never brings an old mark back", Bookmark(3), model.ui.value.bookmark)
        assertNull(model.ui.value.notice)
        updated(5)
        assertEquals(Bookmark(5), model.ui.value.bookmark)
    }

    @Test fun aRequestThatFailsSaysSoAndKeepsTheBookmark() {
        snapshot("""{"bookmark":3}""")
        refusal = GatewayException(404, "unknown_message")
        model.setBookmark(null)
        drain()
        assertEquals(listOf<Long?>(null), asked)
        assertEquals(Bookmark(3), model.ui.value.bookmark)
        assertNotNull(model.ui.value.notice)
        assertEquals("the notice of a failed request", model.ui.value.errorNotice, model.ui.value.notice)
    }

    @Test fun anotherGatewayBeginsWithoutTheBookmarkAndWithoutTheWayToIt() {
        snapshot("""{"bookmark":3}""")
        model.receive(bookmarkHistory("latest", 100..110, hasMore = true))
        model.openBookmark()
        assertEquals(3L, model.ui.value.focusBookmark)
        model.selectGateway(b.gatewayId)
        drain()
        assertNull(model.ui.value.bookmark)
        assertNull(model.ui.value.focusBookmark)
    }

    @Test fun theWayBackTakesPagesOf500UntilTheMessageIsLoaded() {
        snapshot("""{"bookmark":40}""")
        model.receive(bookmarkHistory("latest", 1101..1110, hasMore = true))
        model.openBookmark()
        assertEquals("the page before the oldest message", 1, older().size)
        assertTrue(older().last(), "\"before\":1101" in older().last() && "\"limit\":500" in older().last())
        model.receive(bookmarkHistory("before", 601..1100, hasMore = true))
        assertEquals("it is not there yet", 2, older().size)
        assertTrue(older().last(), "\"before\":601" in older().last() && "\"limit\":500" in older().last())
        model.receive(bookmarkHistory("before", 30..600, hasMore = true))
        assertEquals("it is loaded", 2, older().size)
        assertEquals("the list has not gone there yet", 40L, model.ui.value.focusBookmark)
        model.focusHandled()
        assertNull(model.ui.value.focusBookmark)
        model.loadOlder()
        assertTrue("a scroll asks for the usual page: ${older().last()}", "\"before\":30" in older().last() && "\"limit\":100" in older().last())
    }

    @Test fun aMessageThatHistoryDoesNotHaveIsANotice() {
        snapshot("""{"bookmark":5}""")
        model.receive(bookmarkHistory("latest", 10..12, hasMore = true))
        model.openBookmark()
        assertNull(model.ui.value.notice)
        model.receive(bookmarkHistory("before", 7..9, hasMore = false))
        assertEquals(words("app.bookmarkMissing"), model.ui.value.notice)
        assertNull("the chat no longer looks for it", model.ui.value.focusBookmark)
    }
}
