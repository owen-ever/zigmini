package dev.zigmini.app

import android.graphics.Bitmap
import android.graphics.Canvas
import androidx.activity.ComponentActivity
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.test.assertAll
import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertIsEnabled
import androidx.compose.ui.test.assertIsNotEnabled
import androidx.compose.ui.test.assertIsNotSelected
import androidx.compose.ui.test.assertIsSelected
import androidx.compose.ui.test.hasAnyAncestor
import androidx.compose.ui.test.hasTestTag
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.isNotEnabled
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onFirst
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.SemanticsNodeInteraction
import androidx.compose.ui.test.performScrollToNode
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.test.click
import dev.zigmini.app.ui.AppActions
import dev.zigmini.app.ui.ZigApp
import dev.zigmini.app.ui.ZigTheme
import dev.zigmini.core.ActionRequest
import dev.zigmini.core.AgentToolGrant
import dev.zigmini.core.AgentToolPermissions
import dev.zigmini.core.ChatState
import dev.zigmini.core.DecisionAnswerRequest
import dev.zigmini.core.DecisionCounters
import dev.zigmini.core.DecisionInfo
import dev.zigmini.core.DecisionResponse
import dev.zigmini.core.DecisionsPage
import dev.zigmini.core.GatewayException
import dev.zigmini.core.GatewayJson
import dev.zigmini.core.GatewaySocket
import dev.zigmini.core.InboxState
import dev.zigmini.core.SubmitVia
import dev.zigmini.core.ToolGrantRevokeResult
import dev.zigmini.core.ToolKeyInfo
import dev.zigmini.core.UiLanguage
import dev.zigmini.core.asActionRequest
import dev.zigmini.core.findToolGrant
import dev.zigmini.core.parseEnvelope
import dev.zigmini.core.toJson
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.put
import kotlinx.serialization.json.putJsonObject
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import java.io.File

private val DIGEST = "c".repeat(64)

/** A knowledge root outside any home folder: the card shows paths from `knowledge/` on, never the folders above. */
private const val ROOT = "/opt/zigmini/agents/agent-1/knowledge"
private val WRITABLE = listOf("path:$ROOT/MEMORY.md", "path:$ROOT/notes", "path:$ROOT/outputs")

private fun legacyGrant(tool: String, operations: List<String>, resources: List<String>) = buildJsonObject {
    putJsonObject("toolKey") { put("sourceKind", "builtin"); put("ownerId", "engine"); put("originalName", tool); put("registrationDigest", "legacy:unbound") }
    put("operations", JsonArray(operations.map { JsonPrimitive(it) }))
    put("resources", JsonArray(resources.map { JsonPrimitive(it) }))
}

private fun legacyItem(id: String, source: String, vararg grants: JsonElement) = buildJsonObject {
    put("id", id)
    put("source", source)
    put("grants", JsonArray(grants.toList()))
}

/** The items gateway definition.ts legacyToolScopes lists for an agent whose defaults.md sets `tools.web: true`. */
private fun legacyItems() = JsonArray(
    listOf(
        legacyItem("knowledge_read", "implicit", legacyGrant("read", listOf("read", "list"), listOf("path:$ROOT"))),
        legacyItem("knowledge_write", "implicit", legacyGrant("write", listOf("write"), WRITABLE), legacyGrant("edit", listOf("write"), WRITABLE)),
        legacyItem("history_search", "implicit", legacyGrant("zgw_agent_history_search", listOf("search"), emptyList())),
        legacyItem("web", "defaults", legacyGrant("web_search", listOf("search"), listOf("provider:engine/web_search"))),
    ),
)

private fun migration(status: String = "pending", allowed: List<String> = listOf("answer"), answer: JsonElement = JsonNull, items: JsonElement = legacyItems()) =
    DecisionInfo(
        id = "m1", revision = 2, scope = "conv:main", sourceRequestId = "src-m1", legacyActionId = "card-m1", method = "confirm",
        payload = buildJsonObject { put("purpose", "agent_tool_migration"); put("agentId", "agent-1"); put("items", items); put("proposalDigest", DIGEST) },
        bindingState = if (status == "pending") "live" else "closed", status = status, allowedActions = allowed, answer = answer,
        createdAt = "2026-11-12T10:00:00.000Z",
    )

private fun inItem(id: String) = hasAnyAncestor(hasTestTag("tool-migration-$id"))

private fun grantDecision() = DecisionInfo(
    id = "g1", revision = 1, scope = "conv:main", sourceRequestId = "src-g1", legacyActionId = "card-g1",
    method = "confirm", bindingState = "live", status = "pending", allowedActions = listOf("answer"),
    payload = buildJsonObject {
        put("purpose", "agent_tool_grant")
        put("agentId", "agent-1")
        putJsonObject("toolKey") { put("originalName", "zgw_aside") }
        put("operation", "future_operation")
        put("scope", "work tabs")
        put("proposalDigest", DIGEST)
    },
)

/** The migration card (work f93e1399): every legacy scope readable, one choice each, one toolMigration answer. */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], qualifiers = "w390dp-h844dp-xxhdpi")
class AgentToolMigrationScreenTest {
    @get:Rule val rule = createAndroidComposeRule<ComponentActivity>()

    private fun shoot(name: String) {
        rule.waitForIdle()
        val view = rule.activity.window.decorView
        val bitmap = Bitmap.createBitmap(view.width, view.height, Bitmap.Config.ARGB_8888)
        view.draw(Canvas(bitmap))
        val dir = File("build/screenshots").apply { mkdirs() }
        File(dir, "$name.png").outputStream().use { bitmap.compress(Bitmap.CompressFormat.PNG, 100, it) }
        bitmap.recycle()
    }

    private fun chatNode(matcher: SemanticsMatcher): SemanticsNodeInteraction {
        rule.onNodeWithTag("messages").performScrollToNode(matcher)
        return rule.onNode(matcher)
    }

    /** The inbox open on one decision; a submitted answer takes the decision's slot as AppModel does. */
    private inner class Inbox(decision: DecisionInfo, lang: UiLanguage) {
        var state by mutableStateOf(
            UiState(
                screen = Screen.Chat, connection = GatewaySocket.State.OPEN, chat = ChatState(omo = "ready"), page = AppPage.Inbox, uiLanguage = lang,
                inbox = InboxState().snapshotRequested().withPage(DecisionsPage(listOf(decision), DecisionCounters(pending = 1, unresolved = 1, required = 1)), reset = true),
            ),
        )
        val sent = mutableListOf<Pair<String, DecisionAnswerRequest>>()
        val actions = AppActions(
            submitDecision = { id, request ->
                sent += id to request
                val d = state.inbox.items.getValue(id)
                state.inbox.begin(d, d.originalActionId, SubmitVia.Http)?.let { state = state.copy(inbox = it.remember(id, request)) }
            },
        )

        init {
            rule.setContent { ZigTheme { ZigApp(state, actions) } }
        }
    }

    @Test
    fun aGrantCardShowsTheToolWithoutItsHeldOperationAndStillSendsItsAnswer() {
        val inbox = Inbox(grantDecision(), UiLanguage.KO)
        val list = rule.onNodeWithTag("inbox-list")
        list.performScrollToNode(hasTestTag("tool-proposal"))
        rule.onNodeWithText("Aside 브라우저 제어").assertIsDisplayed()
        rule.onAllNodesWithTag("tool-web-only").assertCountEquals(0)
        rule.onAllNodesWithTag("tool-proposal").assertCountEquals(1)
        rule.onAllNodes(hasText("future_operation", substring = true)).assertCountEquals(0)
        rule.onAllNodes(hasText("동작")).assertCountEquals(0)
        shoot("agent-tool-grant-ko-tool-only")
        list.performScrollToNode(hasTestTag("tool-allow"))
        rule.onNodeWithTag("tool-allow").assertIsEnabled().performClick()
        assertEquals(DecisionResponse.ToolGrant(true, DIGEST), inbox.sent.single().second.response)
    }

    private val recordedDecision = grantDecision().copy(
        status = "closed", bindingState = "closed", allowedActions = emptyList(), answer = DecisionResponse.ToolGrant(true, DIGEST).toJson(),
    )
    private val recordedGrant = AgentToolGrant(
        id = "grant-1", agentId = "agent-1", toolKey = ToolKeyInfo(originalName = "zgw_aside"),
        operations = listOf("read", "click", "fill", "future_operation"), originDecisionId = recordedDecision.id, revision = 1,
    )

    private fun showRecordedGrantCard(actions: AppActions) {
        val card = parseEnvelope(
            """{"v":1,"id":"${recordedDecision.id}","ts":"2026-11-13T07:00:00.000Z","conv":"main","type":"action.request","data":${GatewayJson.encodeToJsonElement(ActionRequest.serializer(), recordedDecision.asActionRequest())}}""",
        )!!
        val chat = ChatState(omo = "ready").withHistory(listOf(card))
        val inbox = InboxState().applyDetail(recordedDecision).bindDisplayedCards(chat.pendingActions.map { it.request })
        rule.setContent {
            ZigTheme { ZigApp(UiState(screen = Screen.Chat, connection = GatewaySocket.State.OPEN, chat = chat, inbox = inbox, uiLanguage = UiLanguage.EN), actions) }
        }
    }

    private fun exists(matcher: SemanticsMatcher) = rule.onAllNodes(matcher).fetchSemanticsNodes().isNotEmpty()

    @Test
    fun aRecordedGrantAndItsManagementSheetShowTheToolWithoutOperations() {
        val grant = recordedGrant
        showRecordedGrantCard(AppActions(
            toolGrant = { id, proposal -> findToolGrant(id, proposal) { AgentToolPermissions(listOf(grant)) } },
            revokeToolGrant = { _, _, _, _ -> ToolGrantRevokeResult.Revoked(grant.copy(state = "revoked"), emptyList()) },
        ))
        chatNode(hasText("Aside browser control")).assertIsDisplayed()
        rule.onAllNodesWithTag("tool-allow").assertCountEquals(0)
        rule.onAllNodes(hasText("Operation")).assertCountEquals(0)
        rule.onAllNodes(hasText("future_operation", substring = true)).assertCountEquals(0)
        chatNode(hasTestTag("tool-manage")).performClick()
        // The sheet loads the grants off the main thread: wait for that exact node, bounded, before scrolling to it.
        rule.waitUntil(5_000) { rule.onAllNodes(hasTestTag("tool-revoke")).fetchSemanticsNodes().isNotEmpty() }
        chatNode(hasTestTag("tool-revoke")).assertIsDisplayed()
        val inSheet = hasAnyAncestor(hasTestTag("tool-manage-sheet"))
        rule.onNode(hasText("Aside browser control") and inSheet).assertIsDisplayed()
        for (operation in grant.operations + "Operation") {
            rule.onAllNodes(hasText(operation) and inSheet).assertCountEquals(0)
        }
        shoot("agent-tool-grant-management-en-tool-only")
    }

    /** Todo 28 QA-T28-F: a read that fails after the grant was shown drops it and is not "no access". */
    @Test
    fun aFailedReloadShowsTheFailureAndNeitherTheOldGrantNorNoAccess() {
        var reads = 0
        showRecordedGrantCard(AppActions(
            toolGrant = { id, proposal ->
                findToolGrant(id, proposal) { if (reads++ == 0) AgentToolPermissions(listOf(recordedGrant)) else throw GatewayException(401, "device_not_approved") }
            },
            revokeToolGrant = { _, _, _, _ -> ToolGrantRevokeResult.Conflict("grant_conflict") },
        ))
        chatNode(hasTestTag("tool-manage")).performClick()
        rule.waitUntil(5_000) { exists(hasTestTag("tool-revoke")) }
        chatNode(hasTestTag("tool-revoke")).performClick()
        rule.waitUntil(5_000) { exists(hasTestTag("tool-load-failed")) }
        // F3-N2: the refusal is said in words (the unreachable screen's gateway.failure.Rejected); the code never shows.
        chatNode(hasText("Could not load the access state. The gateway didn’t accept this device’s credentials.")).assertIsDisplayed()
        rule.onAllNodes(hasText("device_not_approved", substring = true)).assertCountEquals(0)
        rule.onAllNodesWithTag("tool-revoke").assertCountEquals(0)
        rule.onAllNodesWithTag("tool-no-grant").assertCountEquals(0)
    }

    /** F3-N2: a tool card the owner answered reads how it was answered, never the gateway's closing code (tool_grant_<outcome>). */
    @Test
    fun aClosedToolCardSaysHowItWasAnsweredWithoutItsCode() {
        val answered = recordedDecision.copy(reason = "tool_grant_allowed")
        val card = parseEnvelope(
            """{"v":1,"id":"${answered.id}","ts":"2026-11-13T07:00:00.000Z","conv":"main","type":"action.request","data":${GatewayJson.encodeToJsonElement(ActionRequest.serializer(), answered.asActionRequest())}}""",
        )!!
        val chat = ChatState(omo = "ready").withHistory(listOf(card))
        var lang by mutableStateOf(UiLanguage.EN)
        var inbox by mutableStateOf(InboxState().applyDetail(answered).bindDisplayedCards(chat.pendingActions.map { it.request }))
        rule.setContent {
            ZigTheme { ZigApp(UiState(screen = Screen.Chat, connection = GatewaySocket.State.OPEN, chat = chat, inbox = inbox, uiLanguage = lang), AppActions()) }
        }
        chatNode(hasTestTag("card-state") and hasText("Tool access allowed. You can no longer answer.")).assertIsDisplayed()
        rule.onAllNodes(hasText("tool_grant_", substring = true)).assertCountEquals(0)
        lang = UiLanguage.KO
        chatNode(hasTestTag("card-state") and hasText("도구 권한을 허용했습니다. 더 이상 답할 수 없습니다.")).assertIsDisplayed()
        // A closing code this app has no words for reads as the request having ended, as on the web.
        inbox = inbox.applyDetail(answered.copy(revision = answered.revision + 1, reason = "future_closing_code"))
        lang = UiLanguage.EN
        chatNode(hasTestTag("card-state") and hasText("The request ended. You can no longer answer.")).assertIsDisplayed()
        rule.onAllNodes(hasText("future_closing_code", substring = true)).assertCountEquals(0)
    }

    /** Todo 28 QA-T28-A: two taps delivered before the button recomposes send one revoke. */
    @Test
    fun aDoubleTapOnRevokeSendsOneRequest() {
        val sent = java.util.concurrent.atomic.AtomicInteger()
        showRecordedGrantCard(AppActions(
            toolGrant = { id, proposal -> findToolGrant(id, proposal) { AgentToolPermissions(listOf(recordedGrant)) } },
            revokeToolGrant = { _, _, _, _ -> sent.incrementAndGet(); ToolGrantRevokeResult.Revoked(recordedGrant.copy(state = "revoked"), emptyList()) },
        ))
        chatNode(hasTestTag("tool-manage")).performClick()
        rule.waitUntil(5_000) { exists(hasTestTag("tool-revoke")) }
        chatNode(hasTestTag("tool-revoke")).performTouchInput { click(); click() }
        rule.waitUntil(5_000) { exists(hasTestTag("tool-message")) }
        rule.waitForIdle()
        assertEquals(1, sent.get())
    }

    @Test
    fun theMigrationCardListsEveryItemReadablyAndSendsOneChoicePerItem() {
        val inbox = Inbox(migration(), UiLanguage.KO)
        val list = rule.onNodeWithTag("inbox-list")
        list.performScrollToNode(hasText("기존 도구 권한 확인"))
        rule.onNodeWithText("기존 도구 권한 확인").assertIsDisplayed()
        // three item labels equal their tool's display name, so the label is the first match inside its item card
        for ((id, label) in listOf("knowledge_read" to "지식 폴더 읽기", "knowledge_write" to "지식 폴더에 쓰기(outputs, notes, MEMORY.md)", "history_search" to "대화 기록 검색", "web" to "웹 검색")) {
            list.performScrollToNode(hasTestTag("tool-migration-$id"))
            rule.onAllNodes(hasText(label) and inItem(id)).onFirst().assertIsDisplayed()
        }
        list.performScrollToNode(hasText("기본 제공") and inItem("knowledge_write"))
        rule.onNode(hasText("기본 제공") and inItem("knowledge_write")).assertIsDisplayed()
        list.performScrollToNode(hasText("지식 폴더에 파일 쓰기, 지식 폴더 파일 고치기"))
        rule.onNodeWithText("지식 폴더에 파일 쓰기, 지식 폴더 파일 고치기").assertIsDisplayed()
        rule.onAllNodes(hasText("동작") and inItem("knowledge_write")).assertCountEquals(0)
        rule.onAllNodes(hasText("쓰기") and inItem("knowledge_write")).assertCountEquals(0)
        list.performScrollToNode(hasText("knowledge/MEMORY.md, knowledge/notes, knowledge/outputs"))
        rule.onNodeWithText("knowledge/MEMORY.md, knowledge/notes, knowledge/outputs").assertIsDisplayed()
        list.performScrollToNode(hasText("defaults.md 설정"))
        rule.onNode(hasText("defaults.md 설정") and inItem("web")).assertIsDisplayed()
        // never the home folder, never an internal name (the web item's target is its provider id, engine/web_search)
        rule.onAllNodes(hasText("/opt/", substring = true)).assertCountEquals(0)
        for (internal in listOf("agent_tool_migration", "zgw_agent_history_search", "knowledge_write", "path:")) {
            rule.onAllNodes(hasText(internal, substring = true)).assertCountEquals(0)
        }
        shoot("agent-tool-migration-ko")

        // nothing goes out until every item has its own choice
        list.performScrollToNode(hasTestTag("tool-migration-send"))
        rule.onNodeWithTag("tool-migration-send").assertIsNotEnabled()
        list.performScrollToNode(hasTestTag("tool-migration-incomplete"))
        rule.onNodeWithTag("tool-migration-incomplete").assertIsDisplayed()
        fun choice(id: String, label: String) = rule.onNode(hasTestTag("tool-migration-choice") and hasText(label) and inItem(id))
        for ((id, label) in listOf("knowledge_read" to "허용", "knowledge_write" to "허용", "history_search" to "허용 안 함", "web" to "허용")) {
            list.performScrollToNode(hasTestTag("tool-migration-choice") and hasText(label) and inItem(id))
            choice(id, label).performClick().assertIsSelected()
        }
        choice("history_search", "허용").assertIsNotSelected()
        list.performScrollToNode(hasTestTag("tool-migration-send"))
        rule.onAllNodesWithTag("tool-migration-incomplete").assertCountEquals(0)
        shoot("agent-tool-migration-ko-chosen")
        rule.onNodeWithTag("tool-migration-send").assertIsEnabled().performClick()

        val (id, request) = inbox.sent.single()
        assertEquals("m1", id)
        assertEquals(2, request.expectedRevision)
        assertEquals("answer", request.mode)
        val response = GatewayJson.parseToJsonElement(request.toJson()).jsonObject["response"]!!.jsonObject
        assertEquals(setOf("toolMigration"), response.keys)
        val body = response["toolMigration"]!!.jsonObject
        assertEquals(DIGEST, body["proposalDigest"]!!.jsonPrimitive.content)
        assertEquals(
            mapOf("knowledge_read" to "allow", "knowledge_write" to "allow", "history_search" to "deny", "web" to "allow"),
            body["items"]!!.jsonObject.mapValues { it.value.jsonPrimitive.content },
        )
        // while the answer is on its way nothing is sent twice and the choices are locked
        rule.onNodeWithTag("tool-migration-send").assertIsNotEnabled().performClick()
        assertEquals(1, inbox.sent.size)
        rule.onAllNodesWithTag("tool-migration-choice").assertAll(isNotEnabled())
    }

    @Test
    fun aRecordedMigrationAnswerShowsOnTheChatCardWithEveryChoiceLockedAndAnUnreadableCardPointsToTheWeb() {
        val choices = mapOf("knowledge_read" to true, "knowledge_write" to true, "history_search" to false, "web" to true)
        val closed = migration(status = "closed", allowed = emptyList(), answer = DecisionResponse.ToolMigration(DIGEST, choices).toJson())
        val unreadable = migration(items = JsonArray(emptyList())).copy(id = "m2", legacyActionId = "card-m2", sourceRequestId = "src-m2")
        fun card(d: DecisionInfo) = parseEnvelope(
            """{"v":1,"id":"${d.id}","ts":"2026-11-12T10:00:00.000Z","conv":"main","type":"action.request","data":${GatewayJson.encodeToJsonElement(ActionRequest.serializer(), d.asActionRequest())}}""",
        )!!
        val chat = ChatState(omo = "ready").withHistory(listOf(card(closed), card(unreadable)))
        val inbox = InboxState().applyDetail(closed).applyDecision(unreadable).bindDisplayedCards(chat.pendingActions.map { it.request })
        rule.setContent {
            ZigTheme { ZigApp(UiState(screen = Screen.Chat, connection = GatewaySocket.State.OPEN, chat = chat, inbox = inbox, uiLanguage = UiLanguage.EN), AppActions()) }
        }
        val inClosed = hasAnyAncestor(hasTestTag("action-card-m1"))
        chatNode(hasText("Confirm existing tool access") and inClosed).assertIsDisplayed()
        chatNode(hasText("Write files in the knowledge folder, Edit files in the knowledge folder") and inClosed).assertIsDisplayed()
        chatNode(hasText("knowledge/") and inClosed).assertIsDisplayed()
        rule.onAllNodes(hasText("Read, List") and inClosed).assertCountEquals(0)
        rule.onAllNodes(hasText("Operation") and inClosed).assertCountEquals(0)
        chatNode(hasText("Set in defaults.md") and inClosed).assertIsDisplayed()
        chatNode(hasText("Allowed 3 of 4 items.") and inClosed).assertIsDisplayed()
        rule.onAllNodes(hasTestTag("tool-migration-send") and inClosed).assertCountEquals(0)
        rule.onAllNodes(hasTestTag("tool-migration-choice") and inClosed).assertCountEquals(8).assertAll(isNotEnabled())
        rule.onNode(hasTestTag("tool-migration-choice") and hasText("Do not allow") and inItem("history_search")).assertIsSelected()
        rule.onNode(hasTestTag("tool-migration-choice") and hasText("Allow") and inItem("history_search")).assertIsNotSelected()
        rule.onNode(hasTestTag("tool-migration-choice") and hasText("Allow") and inItem("web")).assertIsSelected()
        rule.onAllNodes(hasText("/opt/", substring = true)).assertCountEquals(0)
        shoot("agent-tool-migration-en-answered")
        // a card this app cannot read offers no choices: it is reviewed on the web
        val inUnreadable = hasAnyAncestor(hasTestTag("action-card-m2"))
        chatNode(hasTestTag("tool-web-only") and inUnreadable).assertIsDisplayed()
        rule.onNode(hasText("Review this access request on the web") and inUnreadable).assertIsDisplayed()
        rule.onAllNodes(hasTestTag("tool-migration-choice") and inUnreadable).assertCountEquals(0)
    }
}
