package dev.zigmini.app

import android.content.Intent
import android.graphics.Bitmap
import android.graphics.Canvas
import android.net.Uri
import android.os.Bundle
import android.os.Looper
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.junit4.createEmptyComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.lifecycle.ViewModelProvider
import androidx.lifecycle.viewmodel.initializer
import androidx.lifecycle.viewmodel.viewModelFactory
import dev.zigmini.core.DecisionCounters
import dev.zigmini.core.DecisionInfo
import dev.zigmini.core.DecisionsPage
import dev.zigmini.core.Envelope
import dev.zigmini.core.GatewayEntry
import dev.zigmini.core.GatewayList
import dev.zigmini.core.GatewaySocket
import dev.zigmini.core.InboxState
import dev.zigmini.core.ITEM_QUESTION
import dev.zigmini.core.NotifyTarget
import dev.zigmini.core.SecurityHold
import dev.zigmini.core.SecurityHoldsPage
import dev.zigmini.core.SecurityOccurrence
import kotlinx.coroutines.Dispatchers
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Protocol
import okhttp3.Response
import okhttp3.ResponseBody.Companion.toResponseBody
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import java.io.File
import java.io.IOException
import java.util.concurrent.CountDownLatch

/**
 * Bug 166: a question notification tapped while the chat connection is not open. The production [MainActivity] receives
 * the tap intent and owns a real [AppModel]; the decision list ("fake HTTP") and the socket states ("fake socket") are
 * the only replaced parts. The question the tap names is the oldest one, at the bottom of a long list, so it is only on
 * screen when the inbox scrolled to it.
 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], qualifiers = "w390dp-h844dp-xxhdpi")
class InboxNotificationTest {
    @get:Rule val rule = createEmptyComposeRule()

    private val idA = "a".repeat(32)
    private val idB = "b".repeat(32)
    private val entryA = GatewayEntry(idA, "http://gw-a.local:8701", 1)
    private val entryB = GatewayEntry(idB, "http://gw-b.local:8701", 1)

    private fun decision(id: String, createdAt: String) = DecisionInfo(
        id = id,
        revision = 1,
        scope = "conv:main",
        sourceRequestId = "src-$id",
        legacyActionId = "card-$id",
        method = "select",
        payload = buildJsonObject {
            put("title", "질문 $id")
            put("options", JsonArray(listOf("A", "B").map(::JsonPrimitive)))
        },
        bindingState = "live",
        status = "pending",
        createdAt = createdAt,
        allowedActions = listOf("answer"),
    )

    /** Fifteen questions the phone already listed, newer than the tapped one. */
    private val older = (10..24).map { decision("d-old$it", "2026-10-21T03:$it:00.000Z") }
    /** The tapped question: created after the phone's last list, and the oldest of all, so it sorts last. */
    private val tapped = decision("d-q", "2026-10-21T02:00:00.000Z")
    private val fresh = DecisionsPage(older + tapped, DecisionCounters(pending = older.size + 1))

    private fun tap(gateway: String, actionId: String = "card-d-q") = Intent(Intent.ACTION_VIEW, Uri.parse("zigmini-notify://$gateway/question/$actionId"))
        .setClass(androidx.test.core.app.ApplicationProvider.getApplicationContext(), MainActivity::class.java)
        .putExtra(ReminderNotifier.EXTRA_GATEWAY, gateway)
        .putExtra(ReminderNotifier.EXTRA_ITEM_TYPE, ITEM_QUESTION)
        .putExtra(ReminderNotifier.EXTRA_ITEM_ID, actionId)

    private val frames = mutableListOf<String>()

    private fun omoStatus() = Envelope(type = "omo.status", conv = "*", ts = "2026-10-21T03:30:00.000Z", data = buildJsonObject { put("status", "ready") })

    /** Gateways A (active) and B saved on the phone. B approves the device; its chat socket stays connecting until [release]. */
    private class Gateways(private val store: GatewayStore, a: GatewayEntry, b: GatewayEntry) {
        val release = CountDownLatch(1)
        val http: OkHttpClient = OkHttpClient.Builder().addInterceptor { chain ->
            val request = chain.request()
            val host = request.url.host
            require(host == "gw-a.local" || host == "gw-b.local") { "no request may leave for $host" }
            val json = when (request.url.encodedPath) {
                "/ws" -> {
                    release.await()
                    throw IOException("socket closed by the test")
                }
                "/api/device/status" -> if (host == "gw-b.local") """{"state":"approved"}""" else """{"state":"pending"}"""
                else -> "{}"
            }
            Response.Builder().request(request).protocol(Protocol.HTTP_1_1).code(200).message("fake")
                .body(json.toResponseBody("application/json".toMediaType())).build()
        }.build()

        init {
            store.save(GatewayList(listOf(a, b), a.gatewayId))
            store.secrets(a.gatewayId).save("a1.secretA")
            store.secrets(b.gatewayId).save("b1.secretB")
        }
    }

    private fun run(initial: UiState, decisions: suspend () -> DecisionsPage, launch: Intent?, held: List<SecurityHold> = emptyList(), body: (AppModel, Gateways, org.robolectric.android.controller.ActivityController<MainActivity>) -> Unit) {
        val controller = if (launch != null) Robolectric.buildActivity(MainActivity::class.java, launch) else Robolectric.buildActivity(MainActivity::class.java)
        val activity = controller.get()
        val store = GatewayStore(activity.application, testKey)
        val gateways = Gateways(store, entryA, entryB)
        val model = AppModel(
            activity.application,
            AppModelTestHooks(
                initialState = initial,
                sendFrame = { frames += it; true },
                decisions = { _, _ -> decisions() },
                answerDecision = { _, _ -> error("this test sends no answer") },
                securityHolds = { SecurityHoldsPage(held) },
            ),
            store,
            gateways.http,
            Dispatchers.Unconfined,
        )
        ViewModelProvider(activity, viewModelFactory { initializer { model } })[AppModel::class.java]
        try {
            // A tap that starts the app has no saved state: MainActivity hands its intent to the model in onCreate.
            controller.create(if (launch != null) null else Bundle()).start().resume().visible()
            settle()
            body(model, gateways, controller)
        } finally {
            // Switching back to A stops B's socket, so its released connection attempt reports to nobody.
            model.openNotification(NotifyTarget(idA, "reminder", null))
            gateways.release.countDown()
            settle()
            controller.pause().stop().destroy()
        }
    }

    private fun settle() {
        shadowOf(Looper.getMainLooper()).idle()
        rule.waitForIdle()
    }

    private fun assertTappedQuestionInView(model: AppModel, decisionId: String = "d-q") {
        rule.onNodeWithTag("decision-$decisionId").assertIsDisplayed()
        assertNull("the inbox consumed the focus once the question was in view", model.ui.value.inboxFocus)
    }

    @Test
    fun aTapThatStartsTheAppShowsConnectingThenTheTappedQuestion() {
        var calls = 0
        run(UiState(screen = Screen.Chat, connection = GatewaySocket.State.CLOSED), { calls++; fresh }, tap(idA)) { model, _, controller ->
            rule.onNodeWithTag("inbox").assertIsDisplayed()
            rule.onNodeWithTag("inbox-connecting").assertIsDisplayed()
            capture(controller.get(), "bug166-launch-connecting")
            assertEquals("nothing is requested before the connection opens", 0, calls)

            model.onSocketState(GatewaySocket.State.CONNECTING)
            settle()
            rule.onNodeWithTag("inbox-connecting").assertIsDisplayed()
            model.onSocketState(GatewaySocket.State.OPEN)
            settle()
            assertEquals(1, calls)
            assertTappedQuestionInView(model)
        }
    }

    @Test
    fun aTapWhileReconnectingKeepsTheFocusUntilTheNewListArrives() {
        val stale = InboxState().snapshotRequested().withPage(DecisionsPage(older, DecisionCounters(pending = older.size)), reset = true)
        run(UiState(screen = Screen.Chat, connection = GatewaySocket.State.OPEN, inbox = stale), { fresh }, null) { model, _, controller ->
            model.onSocketState(GatewaySocket.State.CLOSED)
            model.onSocketState(GatewaySocket.State.CONNECTING)
            controller.newIntent(tap(idA))
            settle()
            rule.onNodeWithTag("inbox-connecting").assertIsDisplayed()
            capture(controller.get(), "bug166-reconnect-connecting")
            assertEquals("the list on screen is the old one: the tap keeps its focus", "card-d-q", model.ui.value.inboxFocus)

            model.onSocketState(GatewaySocket.State.OPEN)
            settle()
            assertTappedQuestionInView(model)
        }
    }

    @Test
    fun aTapOfTheOtherGatewaySwitchesAndShowsItsQuestionOnceConnected() {
        val stale = InboxState().snapshotRequested().withPage(DecisionsPage(older, DecisionCounters(pending = older.size)), reset = true)
        run(UiState(screen = Screen.Chat, connection = GatewaySocket.State.OPEN, inbox = stale, activeGateway = idA), { fresh }, null) { model, _, controller ->
            controller.newIntent(tap(idB))
            settle()
            assertEquals(idB, model.ui.value.activeGateway)
            assertEquals(GatewaySocket.State.CONNECTING, model.ui.value.connection)
            rule.onNodeWithTag("inbox-connecting").assertIsDisplayed()
            capture(controller.get(), "bug166-switch-connecting")

            model.onSocketState(GatewaySocket.State.OPEN)
            settle()
            assertTappedQuestionInView(model)
        }
    }

    @Test
    fun aFailedFirstListIsRequestedAgainOnTheGatewaysNextFrame() {
        var calls = 0
        val first = suspend {
            calls++
            if (calls == 1) throw IOException("first list request failed") else fresh
        }
        run(UiState(screen = Screen.Chat, connection = GatewaySocket.State.CLOSED), first, tap(idA)) { model, _, _ ->
            model.onSocketState(GatewaySocket.State.OPEN)
            settle()
            assertEquals(1, calls)
            rule.onNodeWithTag("inbox-error").assertIsDisplayed()
            assertEquals("a failed list keeps the focus", "card-d-q", model.ui.value.inboxFocus)
            assertEquals("the failure asks the gateway for an answer on the socket", 1, frames.count { "\"history.get\"" in it })

            // The gateway answers on the socket (here its omo.status): the list is asked for once more, without a reopen.
            model.receive(omoStatus())
            settle()
            assertEquals(2, calls)
            assertTappedQuestionInView(model)

            // One automatic retry per connection: a later frame after a success asks for nothing.
            model.receive(omoStatus())
            settle()
            assertEquals(2, calls)
        }
    }

    /** A tap that starts the app, on [card] as the oldest of the long list, named by [actionId]. */
    private fun assertATapOpensTheCard(card: DecisionInfo, actionId: String) {
        val page = DecisionsPage(older + card, DecisionCounters(pending = older.size + 1))
        run(UiState(screen = Screen.Chat, connection = GatewaySocket.State.CLOSED), { page }, tap(idA, actionId)) { model, _, _ ->
            model.onSocketState(GatewaySocket.State.OPEN)
            settle()
            assertTappedQuestionInView(model, card.id)
        }
    }

    @Test
    fun aTapOfAGitSecurityCardShowsItInTheInbox() {
        val card = decision("d-git", "2026-10-21T02:00:00.000Z").copy(
            payload = buildJsonObject {
                put("title", "Git security check for demo-orchard")
                put("options", JsonArray(listOf("Allow", "Block").map(::JsonPrimitive)))
                put("gitGuard", true)
            },
        )
        assertATapOpensTheCard(card, "card-d-git")
    }

    /** The gateway names a card without a chat action id by the id of its decision. */
    @Test
    fun aTapOfAScheduleProposalWithoutAnActionIdShowsItInTheInbox() {
        val card = decision("d-proposal", "2026-10-21T02:00:00.000Z").copy(
            method = "confirm",
            legacyActionId = null,
            sourceRequestId = "schedule-proposal:k1",
            payload = buildJsonObject { put("title", "Check demo-orchard every morning") },
        )
        assertATapOpensTheCard(card, card.id)
    }

    /** Bug 975: a held message is drawn above every card, also when it is the oldest; the list went to another card. */
    @Test
    fun aTapOfAHeldMessageOlderThanEveryCardShowsIt() {
        val at = "2026-10-21T02:00:00.000Z"
        val card = decision("h-1", at).copy(scope = "security:main", sourceRequestId = "h-1", legacyActionId = null, method = "confirm",
            payload = buildJsonObject { put("kind", "security-check"); put("heldId", "h-1") }, bindingState = "closed", allowedActions = emptyList())
        val held = SecurityHold("h-1", createdAt = at, occurrences = listOf(SecurityOccurrence("phone", "Phone number", "000-0000", "000-0000")))
        val page = DecisionsPage(older + card, DecisionCounters(pending = older.size + 1))
        run(UiState(screen = Screen.Chat, connection = GatewaySocket.State.CLOSED), { page }, tap(idA, "h-1"), listOf(held)) { model, _, _ ->
            model.onSocketState(GatewaySocket.State.OPEN)
            settle()
            rule.onNodeWithTag("security-hold-h-1").assertIsDisplayed()
            assertNull("the inbox consumed the focus once the card was in view", model.ui.value.inboxFocus)
        }
    }

    private fun capture(activity: MainActivity, name: String) {
        val view = activity.window.decorView
        val bitmap = Bitmap.createBitmap(view.width, view.height, Bitmap.Config.ARGB_8888)
        view.draw(Canvas(bitmap))
        File("build/screenshots").apply { mkdirs() }.resolve("$name.png").outputStream().use { bitmap.compress(Bitmap.CompressFormat.PNG, 100, it) }
    }
}
