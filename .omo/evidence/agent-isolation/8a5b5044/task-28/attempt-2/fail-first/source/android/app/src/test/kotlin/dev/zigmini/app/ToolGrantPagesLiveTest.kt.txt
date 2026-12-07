package dev.zigmini.app

import android.graphics.Bitmap
import android.graphics.Canvas
import androidx.activity.ComponentActivity
import androidx.compose.ui.test.click
import androidx.compose.ui.test.hasTestTag
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollToNode
import androidx.compose.ui.test.performTouchInput
import dev.zigmini.app.ui.AppActions
import dev.zigmini.app.ui.ZigApp
import dev.zigmini.app.ui.ZigTheme
import dev.zigmini.core.ActionRequest
import dev.zigmini.core.AgentToolPermissions
import dev.zigmini.core.ChatState
import dev.zigmini.core.DecisionInfo
import dev.zigmini.core.GatewayApi
import dev.zigmini.core.GatewayException
import dev.zigmini.core.GatewayJson
import dev.zigmini.core.GatewaySocket
import dev.zigmini.core.InboxState
import dev.zigmini.core.UiLanguage
import dev.zigmini.core.asActionRequest
import dev.zigmini.core.findToolGrant
import dev.zigmini.core.parseEnvelope
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Assume.assumeTrue
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import java.io.File
import java.util.UUID

private const val NO_GRANT = "No active access for this request."
private const val WAIT_MS = 20_000L

/**
 * Agent isolation todo 28, real surface: the tool card's Manage access sheet against the fixture gateway of
 * test/fixtures/agent-tool-grant-pages-live.ts (real Store, real decision and permission routes, real device gate) with the
 * shipped GatewayApi. The fixture holds 51 grants for agent-a; the card's own grant is the 51st, alone on page 2, and page 1
 * starts with a grant of the same tool name from another registration. Runs only when ZGW_TEST_CONTROL names that fixture.
 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], qualifiers = "w390dp-h844dp-xxhdpi")
class ToolGrantPagesLiveTest {
    @get:Rule val rule = createAndroidComposeRule<ComponentActivity>()

    private val control: String? = System.getenv("ZGW_TEST_CONTROL")
    private val plain = OkHttpClient()
    private lateinit var state: JsonObject
    private val credential get() = state.text("credential")
    private val target get() = state["target"]!!.jsonObject
    private val other get() = state["other"]!!.jsonObject

    private fun JsonObject.text(key: String) = this[key]!!.jsonPrimitive.content

    private fun fixture(path: String, post: Boolean = false): String {
        val builder = Request.Builder().url("$control$path")
        if (post) builder.post(ByteArray(0).toRequestBody())
        return plain.newCall(builder.build()).execute().use { res ->
            val body = res.body?.string().orEmpty()
            assertTrue("fixture $path -> ${res.code}: $body", res.isSuccessful)
            body
        }
    }

    private fun audit(): List<JsonObject> = GatewayJson.parseToJsonElement(fixture("/fixture/audit")).jsonArray.map { it.jsonObject }

    private fun activeIds(agent: String = "agent-a"): Set<String> {
        val pages = GatewayJson.parseToJsonElement(fixture("/fixture/state")).jsonObject["pages"]!!.jsonObject[agent]!!.jsonObject
        return pages["states"]!!.jsonObject.filterValues { it.jsonPrimitive.content == "active" }.keys
    }

    private fun shoot(name: String) {
        rule.waitForIdle()
        val view = rule.activity.window.decorView
        val bitmap = Bitmap.createBitmap(view.width, view.height, Bitmap.Config.ARGB_8888)
        view.draw(Canvas(bitmap))
        File("build/screenshots").apply { mkdirs() }.resolve("$name.png").outputStream().use { bitmap.compress(Bitmap.CompressFormat.PNG, 100, it) }
        bitmap.recycle()
    }

    private fun api(base: String = control!!) = GatewayApi(base, { credential }, "zigmini-android/test", OkHttpClient())

    @Before
    fun reset() {
        assumeTrue("ZGW_TEST_CONTROL is not set: the live fixture is not running", control != null)
        state = GatewayJson.parseToJsonElement(fixture("/fixture/reset", post = true)).jsonObject
        assertEquals("tool-grant-pages", state.text("fixture"))
    }

    private fun showCard(decisionId: String, actions: AppActions, beforeShow: () -> Unit = {}) {
        val decision: DecisionInfo = api().decision(decisionId)
        beforeShow()
        val card = parseEnvelope(
            """{"v":1,"id":"${decision.id}","ts":"2026-12-04T07:00:00.000Z","conv":"main","type":"action.request","data":${GatewayJson.encodeToJsonElement(ActionRequest.serializer(), decision.asActionRequest())}}""",
        )!!
        val chat = ChatState(omo = "ready").withHistory(listOf(card))
        val inbox = InboxState().applyDetail(decision).bindDisplayedCards(chat.pendingActions.map { it.request })
        rule.setContent {
            ZigTheme { ZigApp(UiState(screen = Screen.Chat, connection = GatewaySocket.State.OPEN, chat = chat, inbox = inbox, uiLanguage = UiLanguage.EN), actions) }
        }
        rule.onNodeWithTagScrolled("tool-manage").performClick()
    }

    private fun androidx.compose.ui.test.junit4.AndroidComposeTestRule<*, *>.onNodeWithTagScrolled(tag: String) =
        run { onNodeWithTag("messages").performScrollToNode(hasTestTag(tag)); onNode(hasTestTag(tag)) }

    private fun exists(matcher: androidx.compose.ui.test.SemanticsMatcher) = rule.onAllNodes(matcher).fetchSemanticsNodes().isNotEmpty()

    private fun awaitSheet() = rule.waitUntil(WAIT_MS) {
        exists(hasTestTag("tool-revoke")) || exists(hasText(NO_GRANT)) || exists(hasTestTag("tool-message")) || exists(hasTestTag("tool-load-failed"))
    }

    private fun revokes() = audit().filter { it.text("method") == "POST" && it.text("path").endsWith("/revoke") }

    private fun liveActions(load: (String, String?) -> AgentToolPermissions = { agentId, cursor -> api().toolPermissions(agentId, cursor) }) = AppActions(
        toolGrant = { decisionId, proposal -> findToolGrant(decisionId, proposal) { cursor -> load(proposal.agentId, cursor) } },
        revokeToolGrant = { agentId, grantId, operationId, revision -> api().revokeToolGrant(agentId, grantId, operationId, revision) },
    )

    /** QA-T28-H: the 51st grant is found on page 2, shown, and revoked with exactly one POST for exactly that grant. */
    @Test
    fun theFiftyFirstGrantIsShownAndRevokedOnce() {
        showCard(target.text("decisionId"), liveActions())
        awaitSheet()
        assertTrue("the card's grant is shown with Revoke access", exists(hasTestTag("tool-revoke")))
        rule.onNodeWithTagScrolled("tool-revoke")
        shoot("agent-tool-grant-live-51st-grant")
        rule.onNodeWithTagScrolled("tool-revoke").performClick()
        rule.waitUntil(WAIT_MS) { revokes().isNotEmpty() && exists(hasTestTag("tool-message")) }
        rule.waitUntil(WAIT_MS) { exists(hasTestTag("tool-no-grant")) }
        rule.onNodeWithTagScrolled("tool-no-grant")
        shoot("agent-tool-grant-live-51st-revoked")
        assertEquals(listOf("/api/agents/agent-a/tool-permissions/${target.text("grantId")}/revoke"), revokes().map { it.text("path") })
        val active = activeIds()
        assertTrue("target revoked", target.text("grantId") !in active)
        assertTrue("the other registration's grant is untouched", other.text("grantId") in active)
        assertEquals(50, active.size)
    }

    /** QA-T28-A: the lookup reads agent-a from its first page and sends only the cursor agent-a's own previous page returned. */
    @Test
    fun theLookupFollowsOnlyTheCursorOfItsOwnPreviousPage() {
        val firstCursor = api().toolPermissions("agent-a").nextCursor
        val seen = audit().size
        showCard(target.text("decisionId"), liveActions())
        awaitSheet()
        val gets = audit().drop(seen).filter { it.text("method") == "GET" && it.text("path").contains("/tool-permissions") }
        assertEquals(listOf(null, firstCursor), gets.map { it["cursor"]?.jsonPrimitive?.contentOrNull })
        assertEquals(setOf("/api/agents/agent-a/tool-permissions"), gets.map { it.text("path") }.toSet())
    }

    /** QA-T28-A: a cursor of agent-b is refused by the gateway for agent-a (never mixed into agent-a's list). */
    @Test
    fun aCursorOfAnotherAgentIsRefused() {
        val foreign = api().toolPermissions("agent-b").nextCursor!!
        val error = runCatching { api().toolPermissions("agent-a", foreign) }.exceptionOrNull()
        assertEquals("cursor_invalid", (error as GatewayException).error)
    }

    /** QA-T28-F: the policy changes between page 1 and page 2; the stale pages are dropped and the new state is read. */
    @Test
    fun aStaleCursorDropsTheMixedPagesAndReadsTheNewState() {
        var bumped = false
        showCard(target.text("decisionId"), liveActions { agentId, cursor ->
            val page = api().toolPermissions(agentId, cursor)
            if (!bumped && page.nextCursor != null) {
                bumped = true
                val filler = state["fillers"]!!.jsonArray.first().jsonPrimitive.content
                val grant = page.items.single { it.id == filler }
                api().revokeToolGrant(agentId, grant.id, UUID.randomUUID().toString(), grant.revision)
            }
            page
        })
        awaitSheet()
        assertTrue("the card's grant is shown after the restart", exists(hasTestTag("tool-revoke")))
        rule.onNodeWithTagScrolled("tool-revoke").performClick()
        rule.waitUntil(WAIT_MS) { revokes().size >= 2 && exists(hasTestTag("tool-message")) }
        assertEquals("/api/agents/agent-a/tool-permissions/${target.text("grantId")}/revoke", revokes().last().text("path"))
        assertTrue(target.text("grantId") !in activeIds())
    }

    /** QA-T28-F: after a transport failure the sheet shows the failure, keeps no grant active on screen and never says "no access". */
    @Test
    fun aNetworkFailureShowsTheFailureAndNoActiveGrant() {
        var broken = false
        val unreachable = "http://127.0.0.1:9"
        showCard(target.text("decisionId"), AppActions(
            toolGrant = { decisionId, proposal ->
                findToolGrant(decisionId, proposal) { cursor -> api(if (broken) unreachable else control!!).toolPermissions(proposal.agentId, cursor) }
            },
            revokeToolGrant = { agentId, grantId, operationId, revision -> api(unreachable).revokeToolGrant(agentId, grantId, operationId, revision) },
        ))
        awaitSheet()
        assertTrue(exists(hasTestTag("tool-revoke")))
        broken = true
        rule.onNodeWithTagScrolled("tool-revoke").performClick()
        rule.waitUntil(WAIT_MS) { exists(hasText("Could not load", substring = true)) }
        rule.waitForIdle()
        rule.onNodeWithTagScrolled("tool-load-failed")
        shoot("agent-tool-grant-live-network-failure")
        assertTrue("no revoke button for a grant the app could not re-read", !exists(hasTestTag("tool-revoke")))
        assertTrue("a failure is not 'no access'", !exists(hasText(NO_GRANT)))
        assertEquals(0, revokes().size)
    }

    /** QA-T28-F: an ended device permission is a failure, never "no access". */
    @Test
    fun anEndedDevicePermissionIsAFailureNotNoAccess() {
        showCard(other.text("decisionId"), liveActions()) { fixture("/fixture/deny-device", post = true) }
        rule.waitUntil(WAIT_MS) { exists(hasTestTag("tool-message")) || exists(hasTestTag("tool-load-failed")) }
        rule.onNodeWithTagScrolled("tool-load-failed")
        shoot("agent-tool-grant-live-device-denied")
        assertTrue(!exists(hasText(NO_GRANT)))
        assertTrue(!exists(hasTestTag("tool-revoke")))
    }

    /** QA-T28-F/A: the card's own grant was revoked elsewhere; no other grant of the same tool name is shown as the card's grant. */
    @Test
    fun anAlreadyRevokedGrantShowsNoActiveAccess() {
        val page2 = api().toolPermissions("agent-a", api().toolPermissions("agent-a").nextCursor)
        val grant = page2.items.single { it.id == target.text("grantId") }
        api().revokeToolGrant("agent-a", grant.id, UUID.randomUUID().toString(), grant.revision)
        showCard(target.text("decisionId"), liveActions())
        awaitSheet()
        rule.waitUntil(WAIT_MS) { exists(hasText(NO_GRANT)) || exists(hasTestTag("tool-revoke")) }
        assertTrue("no revoke button for another registration's grant", !exists(hasTestTag("tool-revoke")))
        assertTrue(exists(hasText(NO_GRANT)))
        rule.onNodeWithTagScrolled("tool-no-grant")
        shoot("agent-tool-grant-live-already-revoked")
    }

    private fun revokesTheReusedGrant(restore: Boolean, folder: String) {
        val r = GatewayJson.parseToJsonElement(fixture("/fixture/reuse?folder=$folder&restore=${if (restore) 1 else 0}", post = true)).jsonObject
        val card = r["card"]!!.jsonObject
        val reused = card.text("reused")
        showCard(card.text("decisionId"), liveActions())
        awaitSheet()
        assertTrue("$folder: the sheet offers the reused grant", exists(hasTestTag("tool-revoke")))
        rule.onNodeWithTagScrolled("tool-revoke")
        shoot("agent-tool-grant-live-$folder")
        rule.onNodeWithTagScrolled("tool-revoke").performClick()
        rule.waitUntil(WAIT_MS) { revokes().isNotEmpty() && exists(hasTestTag("tool-message")) }
        rule.waitForIdle()
        assertEquals(listOf("/api/agents/agent-a/tool-permissions/$reused/revoke"), revokes().map { it.text("path") })
        val active = activeIds()
        assertTrue("$folder: the reused grant is revoked", reused !in active)
        if (restore) assertTrue("the older incarnation's grant is not touched", r["first"]!!.jsonObject.text("grantId") in active)
    }

    /** QA-T28-A (V-t28-1): the gateway answered the card with an existing grant of the same incarnation; that grant is the card's. */
    @Test
    fun aReusedGrantOfTheSameIncarnationIsTheCardsGrant() = revokesTheReusedGrant(restore = false, folder = "reuse-same")

    /** QA-T28-A (V-t28-1): after a restore the older incarnation's grant stays listed first; the card takes only the current one. */
    @Test
    fun afterARestoreTheCardTakesOnlyTheGrantOfTheCurrentIncarnation() = revokesTheReusedGrant(restore = true, folder = "reuse-restore")

    /** QA-T28-A: two taps on Revoke access send one POST. */
    @Test
    fun aDoubleTapSendsOneRevoke() {
        showCard(other.text("decisionId"), liveActions())
        awaitSheet()
        rule.onNodeWithTagScrolled("tool-revoke").performTouchInput { click(); click() }
        rule.waitUntil(WAIT_MS) { revokes().isNotEmpty() && exists(hasTestTag("tool-message")) }
        rule.waitForIdle()
        assertEquals(listOf("/api/agents/agent-a/tool-permissions/${other.text("grantId")}/revoke"), revokes().map { it.text("path") })
    }
}
