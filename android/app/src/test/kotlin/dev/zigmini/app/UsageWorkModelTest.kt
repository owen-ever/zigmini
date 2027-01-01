package dev.zigmini.app

import android.app.Application
import android.os.Looper
import androidx.lifecycle.ViewModelStore
import dev.zigmini.app.ui.AccountsListing
import dev.zigmini.core.ChatState
import dev.zigmini.core.DecisionInfo
import dev.zigmini.core.DecisionsPage
import dev.zigmini.core.GatewayEntry
import dev.zigmini.core.GatewayException
import dev.zigmini.core.GatewayList
import dev.zigmini.core.GatewaySocket
import dev.zigmini.core.ITEM_QUESTION
import dev.zigmini.core.NotifyTarget
import dev.zigmini.core.ResourceRead
import dev.zigmini.core.Resources
import dev.zigmini.core.Usage
import dev.zigmini.core.UsageAccount
import dev.zigmini.core.UsageFailure
import dev.zigmini.core.UsageProvider
import dev.zigmini.core.UsageSide
import dev.zigmini.core.UsageState
import dev.zigmini.core.UsageWindow
import dev.zigmini.core.WorkDetail
import dev.zigmini.core.parseEnvelope
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.Dispatchers
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Protocol
import okhttp3.Response
import okhttp3.ResponseBody.Companion.toResponseBody
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import java.io.IOException
import java.time.Instant

/** The model's side of the usage panel and of the detail of a work (work 52664c6d): when it reads, what it keeps, and what a gateway switch forgets. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class UsageWorkModelTest {
    private val app: Application = RuntimeEnvironment.getApplication()
    private val models = ViewModelStore()
    private val a = GatewayEntry("a".repeat(32), "https://a.example", 1)
    private val b = GatewayEntry("b".repeat(32), "https://b.example", 2)
    private val store = GatewayStore(app, testKey).also { it.save(GatewayList(listOf(a, b), a.gatewayId)) }
    private val http = OkHttpClient.Builder().addInterceptor { chain ->
        val path = chain.request().url.encodedPath
        Response.Builder().request(chain.request()).protocol(Protocol.HTTP_1_1)
            .code(if (path == "/ws") 500 else 200).message("fixture")
            .body((if (path == "/api/device/status") """{"state":"pending"}""" else "{}").toResponseBody("application/json".toMediaType())).build()
    }.build()
    private val usage = Usage(listOf(UsageAccount(UsageProvider.Claude, 1, "default", false, UsageState.Ok, emptyList(), null)), "2026-12-29T03:00:00.000Z")
    private val detail = WorkDetail("2026-12-29T01:00:00.000Z", null, "the whole reason", emptyList())

    private fun drain() = shadowOf(Looper.getMainLooper()).idle()

    private fun model(
        usage: suspend () -> Usage? = { null }, workDetail: suspend (String) -> WorkDetail = { throw GatewayException(404, "http_404") }, accounts: suspend () -> AccountsListing? = { null },
        resources: suspend (String) -> Resources? = { null },
    ): AppModel =
        AppModel(app, AppModelTestHooks(
            initialState = UiState(serverUrl = a.baseUrl, activeGateway = a.gatewayId, gateways = listOf(a, b), screen = Screen.Chat,
                connection = GatewaySocket.State.OPEN, chat = ChatState()),
            decisions = { _, _ -> DecisionsPage() }, answerDecision = { _, _ -> null },
            usage = usage, workDetail = workDetail, accounts = accounts, resources = resources,
        ), store, http, Dispatchers.Unconfined).also { models.put("model", it) }

    @After fun close() { models.clear(); http.dispatcher.executorService.shutdownNow(); http.connectionPool.evictAll() }

    private fun work(id: String, state: String, minute: Int, reported: Int = 0) =
        """{"kind":"work","id":"$id","conv":"main","title":"Work $id","state":"$state","updatedAt":"2026-12-29T02:%02d:00.000Z","reported":$reported}""".format(minute)

    private fun snapshot(rev: Long, vararg list: String) = parseEnvelope(
        """{"v":1,"id":"s","ts":"2026-12-29T02:00:00.000Z","conv":"*","type":"state.snapshot","data":{"conversations":[],"workStatus":{"rev":$rev,"items":[${list.joinToString(",")}]}}}""",
    )!!

    private fun frame(rev: Long, vararg list: String) = parseEnvelope(
        """{"v":1,"id":"f","ts":"2026-12-29T02:00:00.000Z","conv":"*","type":"work.status","data":{"rev":$rev,"items":[${list.joinToString(",")}]}}""",
    )!!

    /** Bug 1065. The provider goes on giving the value of before the reset, which is the answer that could make the app ask again and again. */
    @Test fun aResetBringsOneMoreReadAlsoWhenTheProviderStillGivesTheOldValue() {
        fun at(ms: Long) = Instant.ofEpochMilli(ms).toString()
        var reads = 0
        var due = 0L
        val model = model(usage = {
            val now = System.currentTimeMillis()
            reads++
            // The first answer is from two minutes ago, and its limit has reset since. The app asks five seconds after a reset, which is in a moment here.
            if (reads == 1) due = now + 5
            val readAt = at(if (reads == 1) now - 120_000 else now)
            val window = UsageWindow("5h", null, 18_000, 100, at(due - 5_000))
            Usage(listOf(UsageAccount(UsageProvider.Claude, 1, "default", false, UsageState.Ok, listOf(window), readAt)), readAt)
        })
        model.readUsage(false); drain()
        assertEquals(1, reads)
        while (System.currentTimeMillis() < due) Thread.onSpinWait()
        model.readUsage(false); drain()
        assertEquals("its time has come", 2, reads)
        repeat(3) { model.readUsage(false); drain() }
        assertEquals("this answer is from after the reset, whatever it says", 2, reads)
    }

    @Test fun theUsageIsReadWhenItsPanelIsSeenAndNotAgainWithinTenMinutes() {
        var reads = 0
        val model = model(usage = { reads++; usage })
        model.readUsage(false); drain()
        assertEquals(usage, model.ui.value.usage.usage)
        assertEquals(true, model.ui.value.usage.supported)
        assertFalse(model.ui.value.usage.loading)
        model.readUsage(false); drain()
        assertEquals("a second look within ten minutes asks nothing", 1, reads)
        model.readUsage(true); drain()
        assertEquals("Retry does not wait for the ten minutes", 2, reads)
        model.onSocketState(GatewaySocket.State.CLOSED)
        model.readUsage(true); drain()
        assertEquals("nothing is asked without a connection", 2, reads)
        assertEquals("the last values stay while the connection is lost", usage, model.ui.value.usage.usage)
        model.onSocketState(GatewaySocket.State.OPEN); drain()
        model.readUsage(false); drain()
        assertEquals("a new connection is asked at the next look", 3, reads)
    }

    @Test fun aChangeOfTheAccountsIsReadAtTheNextLookAndTheAnswerOfAReadFromBeforeItIsDropped() {
        fun of(vararg names: String) = Usage(names.mapIndexed { index, name -> UsageAccount(UsageProvider.Claude, index + 1, name, false, UsageState.Ok, emptyList(), null) }, null)
        val answers = mutableListOf<CompletableDeferred<Usage?>>()
        var listings = 0
        val model = model(usage = { CompletableDeferred<Usage?>().also { answers += it }.await() }, accounts = { listings++; null })
        val changed = parseEnvelope("""{"v":1,"id":"c","ts":"2026-12-31T02:00:00.000Z","conv":"*","type":"accounts.updated","data":{}}""")!!
        model.readUsage(false); drain()
        answers[0].complete(of("a", "b")); drain()
        model.readUsage(true); drain()
        model.handleEnvelope(changed); drain()
        assertFalse(model.ui.value.usage.loading)
        assertEquals("a panel nobody looks at asks nothing", 2, answers.size)
        model.readUsage(false); drain()
        assertEquals("the next look does not wait for the ten minutes", 3, answers.size)
        answers[2].complete(of("b", "a")); drain()
        answers[1].complete(of("a", "b")); drain()
        assertEquals(of("b", "a"), model.ui.value.usage.usage)
        assertEquals("accounts nobody looks at are not read", 0, listings)
    }

    @Test fun aFailedReadKeepsTheLastValuesAndARefusalThatPassesIsAskedAgainAtTheNextLook() {
        var answer: () -> Usage? = { usage }
        var reads = 0
        val model = model(usage = { reads++; answer() })
        model.readUsage(false); drain()
        answer = { throw IOException("fixture offline") }
        model.readUsage(true); drain()
        assertEquals(UsageFailure.Failed, model.ui.value.usage.failure)
        assertEquals(usage, model.ui.value.usage.usage)
        answer = { throw GatewayException(503, "maintenance_held") }
        model.readUsage(true); drain()
        assertEquals(UsageFailure.Held, model.ui.value.usage.failure)
        answer = { usage }
        model.readUsage(false); drain()
        assertEquals(4, reads)
        assertNull("a good answer clears the failure", model.ui.value.usage.failure)
    }

    @Test fun aGatewayWithoutTheUsageIsNotAskedAgainUntilItConnectsAgain() {
        var reads = 0
        val model = model(usage = { reads++; null })
        model.readUsage(false); drain()
        assertEquals(false, model.ui.value.usage.supported)
        model.readUsage(true); drain()
        assertEquals(1, reads)
        model.onSocketState(GatewaySocket.State.CLOSED)
        model.onSocketState(GatewaySocket.State.OPEN); drain()
        assertNull("a new connection may have the usage", model.ui.value.usage.supported)
        model.readUsage(false); drain()
        assertEquals(2, reads)
    }

    @Test fun theChosenSideIsKeptOnThisDeviceThroughAGatewaySwitch() {
        val model = model()
        assertEquals(UsageSide.Left, model.ui.value.usageSide)
        model.setUsageSide(UsageSide.Used)
        assertEquals(UsageSide.Used, model.ui.value.usageSide)
        model.selectGateway(b.gatewayId); drain()
        assertEquals(b.gatewayId, model.ui.value.activeGateway)
        assertEquals("the side belongs to the device, not to a gateway", UsageSide.Used, model.ui.value.usageSide)
        assertNull("the usage of the other gateway is gone", model.ui.value.usage.usage)
    }

    @Test fun theFoldOfTheSideColumnIsKeptOnThisDevice() {
        val model = model()
        assertEquals("the column stands at first", false, model.ui.value.sideFolded)
        model.setSideFolded(true)
        assertEquals(true, model.ui.value.sideFolded)
        model.selectGateway(b.gatewayId); drain()
        // The state of the other gateway is made anew from what the device kept, as at the start of the app.
        assertEquals("the fold belongs to the device, not to a gateway", true, model.ui.value.sideFolded)
        model.setSideFolded(false)
        model.selectGateway(a.gatewayId); drain()
        assertEquals(false, model.ui.value.sideFolded)
    }

    /** The questions about the resources (improvement 953) that wait for an answer, by gateway, and every question in its order. */
    private class Computers {
        val asked = mutableListOf<String>()
        private val waiting = mutableMapOf<String, CompletableDeferred<Resources?>>()
        suspend fun ask(id: String): Resources? = CompletableDeferred<Resources?>().also { asked += id; waiting[id] = it }.await()
        fun answer(id: String, resources: Resources?) = waiting.getValue(id).complete(resources)
        fun fail(id: String) = waiting.getValue(id).completeExceptionally(IOException("no route to the computer"))
    }

    @Test fun eachGatewayIsAskedByItselfWhatItsComputerUses() {
        val computers = Computers()
        val model = model(resources = computers::ask)
        model.readResources(); drain()
        assertEquals("both are asked at once", listOf(a.gatewayId, b.gatewayId), computers.asked)
        computers.answer(b.gatewayId, BUSY); drain()
        assertEquals("one that takes long holds no other up", mapOf(b.gatewayId to ResourceRead.Known(BUSY)), model.ui.value.resources)
        model.readResources(); drain()
        assertEquals("only the one that has answered is asked again", listOf(a.gatewayId, b.gatewayId, b.gatewayId), computers.asked)
        assertEquals("its values stay until the new ones are there", ResourceRead.Known(BUSY), model.ui.value.resources[b.gatewayId])
        computers.answer(a.gatewayId, null)
        computers.fail(b.gatewayId); drain()
        assertEquals("an older gateway and one that does not answer keep no values", mapOf(a.gatewayId to ResourceRead.Old, b.gatewayId to ResourceRead.Lost), model.ui.value.resources)
        model.readResources(); drain()
        computers.answer(b.gatewayId, BUSY); drain()
        assertEquals("a computer that is back has its values again", ResourceRead.Known(BUSY), model.ui.value.resources[b.gatewayId])
    }

    @Test fun nothingOfTheResourcesStaysWhenTheWorkPageIsLeftOrTheGatewayIsSwitched() {
        val computers = Computers()
        val model = model(resources = computers::ask)
        model.readResources(); drain()
        computers.answer(a.gatewayId, BUSY); drain()
        model.forgetResources()
        assertEquals(emptyMap<String, ResourceRead>(), model.ui.value.resources)
        computers.answer(b.gatewayId, BUSY); drain()
        assertEquals("an answer that comes after the page was left is dropped", emptyMap<String, ResourceRead>(), model.ui.value.resources)
        model.readResources(); drain()
        assertEquals("the way back asks both again", List(2) { listOf(a.gatewayId, b.gatewayId) }.flatten(), computers.asked)
        computers.answer(a.gatewayId, BUSY); drain()
        model.selectGateway(b.gatewayId); drain()
        computers.answer(b.gatewayId, BUSY); drain()
        assertEquals("the switch leaves the page, too", emptyMap<String, ResourceRead>(), model.ui.value.resources)
    }

    @Test fun aPressOnACardOpensItsDetailOnTheWorkPageAndReadsIt() {
        val asked = mutableListOf<String>()
        val model = model(workDetail = { asked += it; detail })
        model.handleEnvelope(snapshot(1, work("w1", "running", 5), work("w2", "failed", 6)))
        model.openWorkDetail("gone"); drain()
        assertNull("a work that is not on the board opens no detail", model.ui.value.workDetail)
        model.openWorkDetail("w1"); drain()
        assertEquals("the detail opens on the work page, also from the side column", AppPage.Work, model.ui.value.page)
        assertEquals(listOf("w1"), asked)
        assertEquals(detail, model.ui.value.workDetail?.detail)
        assertEquals(false, model.ui.value.workDetail?.loading)
        model.openWorkDetail(null)
        assertNull(model.ui.value.workDetail)
        assertEquals("closing the detail leaves the work page open", AppPage.Work, model.ui.value.page)
    }

    @Test fun aWorkThatMovedOnIsReadAgainAndTheAnswerOfAnOlderReadIsDropped() {
        val answers = mutableListOf<CompletableDeferred<WorkDetail>>()
        val model = model(workDetail = { CompletableDeferred<WorkDetail>().also { answers += it }.await() })
        model.handleEnvelope(snapshot(1, work("w1", "running", 5)))
        model.openWorkDetail("w1"); drain()
        assertEquals(true, model.ui.value.workDetail?.loading)
        model.handleEnvelope(frame(2, work("w1", "running", 5))); drain()
        assertEquals("a frame that changes nothing of the work asks nothing", 1, answers.size)
        model.handleEnvelope(frame(3, work("w1", "running", 6, reported = 1))); drain()
        assertEquals("a work that reported is read again", 2, answers.size)
        val newer = detail.copy(reason = "the newer reason")
        answers[1].complete(newer); drain()
        answers[0].complete(detail); drain()
        assertEquals(newer, model.ui.value.workDetail?.detail)
        assertEquals(false, model.ui.value.workDetail?.loading)
    }

    @Test fun aWorkThatLeftTheBoardClosesItsDetailAndALostConnectionKeepsItOpen() {
        val model = model(workDetail = { detail })
        model.handleEnvelope(snapshot(1, work("w1", "running", 5), work("w2", "failed", 6)))
        model.openWorkDetail("w1"); drain()
        model.onSocketState(GatewaySocket.State.CLOSED)
        assertEquals("without a board the detail waits", "w1", model.ui.value.workDetail?.id)
        model.onSocketState(GatewaySocket.State.OPEN); drain()
        model.handleEnvelope(snapshot(1, work("w2", "failed", 6))); drain()
        assertNull("the work is not on the new board", model.ui.value.workDetail)
    }

    @Test fun everyWayFromTheWorkPageClosesTheDetailWithItsReadAndALateAnswerDoesNotOpenItAgain() {
        val answers = mutableListOf<CompletableDeferred<WorkDetail>>()
        var ended = 0
        val model = model(workDetail = {
            try {
                CompletableDeferred<WorkDetail>().also { answers += it }.await()
            } catch (e: CancellationException) {
                ended++
                throw e
            }
        })
        model.handleEnvelope(snapshot(1, work("w1", "running", 5)))
        val ways = mutableMapOf<String, () -> Unit>()
        for (page in AppPage.entries - AppPage.Work) ways["the page $page"] = { model.openPage(page) }
        for (more in listOf<MorePage?>(null) + MorePage.entries) ways["the screen $more of More"] = { model.openMore(more) }
        ways["the notification of a question"] = { model.openNotification(NotifyTarget(a.gatewayId, ITEM_QUESTION, "decision-7")) }
        ways["the notification of a message"] = { model.openNotification(NotifyTarget(a.gatewayId, "message", null)) }
        ways["the question of the work"] = { model.openInboxAt("decision-7") }
        ways["the chat card of a question"] = { model.openOriginal(DecisionInfo("decision-7", 1)) }
        for ((way, go) in ways) {
            ended = 0
            model.openWorkDetail("w1"); drain()
            assertEquals("$way: the detail is being read", true, model.ui.value.workDetail?.loading)
            go(); drain()
            assertTrue("$way leaves the work page", model.ui.value.page != AppPage.Work)
            assertNull("$way closes the detail", model.ui.value.workDetail)
            assertEquals("$way ends the read", 1, ended)
            answers.last().complete(detail); drain()
            model.openPage(AppPage.Work); drain()
            assertNull("$way: the work page shows its first screen, also after a late answer", model.ui.value.workDetail)
        }
    }

    @Test fun theWorkPagePressedAgainKeepsItsDetailAndTheReadOfIt() {
        val answer = CompletableDeferred<WorkDetail>()
        val model = model(workDetail = { answer.await() })
        model.handleEnvelope(snapshot(1, work("w1", "running", 5)))
        model.openWorkDetail("w1"); drain()
        model.openPage(AppPage.Work); drain()
        assertEquals("w1", model.ui.value.workDetail?.id)
        answer.complete(detail); drain()
        assertEquals("the read went on", detail, model.ui.value.workDetail?.detail)
    }

    @Test fun aFailedReadCanBeTriedAgainAndAnOlderGatewayIsNotAskedTwice() {
        var answer: () -> WorkDetail = { throw IOException("fixture offline") }
        var reads = 0
        val model = model(workDetail = { reads++; answer() })
        model.handleEnvelope(snapshot(1, work("w1", "running", 5), work("w2", "failed", 6)))
        model.openWorkDetail("w1"); drain()
        assertEquals(true, model.ui.value.workDetail?.failed)
        assertEquals(true, model.ui.value.workDetail?.supported)
        answer = { detail }
        model.retryWorkDetail(); drain()
        assertEquals(detail, model.ui.value.workDetail?.detail)
        assertEquals(false, model.ui.value.workDetail?.failed)
        answer = { throw GatewayException(404, "http_404") }
        model.openWorkDetail("w2"); drain()
        assertEquals("a gateway without the detail shows what the board knows", false, model.ui.value.workDetail?.supported)
        assertEquals(false, model.ui.value.workDetail?.failed)
        model.openWorkDetail("w1"); drain()
        assertEquals("it is not asked for another work either", 3, reads)
        assertEquals(false, model.ui.value.workDetail?.supported)
    }

    @Test fun theButtonOfADetailOpensTheInboxAtItsQuestion() {
        val model = model()
        model.openInboxAt("decision-7"); drain()
        assertEquals(AppPage.Inbox, model.ui.value.page)
        assertEquals("decision-7", model.ui.value.inboxFocus)
        assertTrue(model.ui.value.workDetail == null)
    }
}
