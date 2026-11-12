package dev.zigmini.app

import android.app.Application
import android.os.Looper
import androidx.activity.ComponentActivity
import androidx.compose.foundation.layout.Column
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertIsNotEnabled
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import dev.zigmini.app.ui.SentHostDocument
import dev.zigmini.app.ui.ZigTheme
import dev.zigmini.core.ChatItem
import dev.zigmini.core.ChatState
import dev.zigmini.core.DecisionsPage
import dev.zigmini.core.GatewaySocket
import dev.zigmini.core.SENT_ACTIVE
import dev.zigmini.core.SentDocumentState
import dev.zigmini.core.messageDocuments
import dev.zigmini.core.parseEnvelope
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], qualifiers = "w390dp-h844dp-xxhdpi")
class HostGrantRevokedTest {
    @get:Rule val rule = createAndroidComposeRule<ComponentActivity>()

    private val id = SENT_DOCUMENT.id
    private val revoked = SENT_DOCUMENT.copy(grantRevoked = true)
    private val secondGrant = SENT_DOCUMENT.copy(grantId = "00000000-0000-4000-8000-000000000003", grantRevoked = false)

    private fun attachment(extra: String) = """{"id":"$id","grantId":"${SENT_DOCUMENT.grantId}","name":"note.txt","format":"txt","bytes":5,"sha256":"${"a".repeat(64)}","readMode":"text"$extra}"""

    @Test
    fun theFieldIsParsedOnAttachmentsAndAbsentStaysUnknown() {
        val event = parseEnvelope("""{"seq":3,"type":"message.user","conv":"main","ts":"2026-11-09T00:00:00Z","data":{"text":"x","attachments":[${attachment(",\"grantRevoked\":true")},${attachment(",\"grantRevoked\":false")},${attachment("")}]}}""")!!
        assertEquals(listOf(true, false, null), messageDocuments(event.obj).map { it.grantRevoked })
        val user = ChatState().apply(event).items.filterIsInstance<ChatItem.User>().single()
        assertEquals(true, user.documents.first().grantRevoked)
    }

    @Test
    fun afterARestartARevokedGrantAsksNothingAndCannotBeRevokedAgain() {
        val statuses = mutableListOf<String>()
        var revokes = 0
        val model = AppModel(RuntimeEnvironment.getApplication() as Application, AppModelTestHooks(
            initialState = UiState(connection = GatewaySocket.State.OPEN, chat = ChatState(), hostSupported = true),
            decisions = { _, _ -> DecisionsPage() }, answerDecision = { _, _ -> null }, sendFrame = { true },
            hostStatus = { statuses += it; error("no status expected") },
            hostRevoke = { _, _, _ -> revokes++; error("no revoke expected") },
        ))
        model.loadSentDocument(revoked)
        model.revokeHostDocument(revoked)
        shadowOf(Looper.getMainLooper()).idle()
        assertTrue(statuses.isEmpty())
        assertEquals(0, revokes)
        assertNull(model.ui.value.sentDocuments[revoked.grantId])
    }

    @Test
    fun theSameFileGrantedTwiceIsShownPerGrant() {
        val active = SentDocumentState(id, SENT_ACTIVE)
        rule.setContent { ZigTheme { Column {
            SentHostDocument(revoked, active, true, {}, {}, {})
            SentHostDocument(secondGrant, active, true, {}, {}, {})
        } } }
        rule.onNodeWithText("Unavailable").assertIsDisplayed()
        rule.onNodeWithTag("host-revoke-caveat-$id").assertIsDisplayed()
        assertEquals("one Revoke, for the live grant", 1, rule.onAllNodesRevoke())
    }

    private fun androidx.compose.ui.test.junit4.AndroidComposeTestRule<*, *>.onAllNodesRevoke(): Int =
        onAllNodes(androidx.compose.ui.test.hasTestTag("host-revoke-$id")).fetchSemanticsNodes().size

    @Test
    fun anOlderServerWithoutTheFieldKeepsTodaysBehavior() {
        rule.setContent { ZigTheme { SentHostDocument(SENT_DOCUMENT, SentDocumentState(id, SENT_ACTIVE), true, {}, {}, {}) } }
        rule.onNodeWithTag("host-revoke-$id").assertIsDisplayed()
        rule.onNodeWithTag("host-sent-status-$id").assertDoesNotExist()
    }

    @Test
    fun aRevokedGrantHasNoDownloadEvenBeforeAnyStatusLoads() {
        rule.setContent { ZigTheme { SentHostDocument(revoked, null, true, {}, {}, {}) } }
        rule.onNodeWithTag("host-sent-status-$id").assertIsDisplayed()
        rule.onNodeWithTag("host-download-$id").assertIsNotEnabled()
    }
}
