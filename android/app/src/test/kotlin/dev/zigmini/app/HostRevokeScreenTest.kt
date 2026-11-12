package dev.zigmini.app

import androidx.activity.ComponentActivity
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertIsNotEnabled
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performClick
import dev.zigmini.app.ui.SentHostDocument
import dev.zigmini.app.ui.ZigTheme
import dev.zigmini.core.SENT_ACTIVE
import dev.zigmini.core.SENT_NOT_OWNED
import dev.zigmini.core.SENT_REVOKED
import dev.zigmini.core.SentDocumentState
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], qualifiers = "w390dp-h844dp-xxhdpi")
class HostRevokeScreenTest {
    @get:Rule val rule = createAndroidComposeRule<ComponentActivity>()

    private val id = SENT_DOCUMENT.id
    private var loads = 0
    private var revokes = 0

    private fun show(status: String?, error: String? = null, delivery: String? = null) = rule.setContent {
        ZigTheme {
            SentHostDocument(SENT_DOCUMENT, status?.let { SentDocumentState(id, it, delivery, error) }, true, {}, { loads++ }, { revokes++ })
        }
    }

    @Test
    fun revokeAsksFirstAndShowsWhatItCannotTakeBack() {
        show(SENT_ACTIVE)
        assertEquals(1, loads)
        rule.onNodeWithTag("host-revoke-$id").performClick()
        rule.onNodeWithTag("host-revoke-caveat-$id").assertIsDisplayed()
        rule.onNodeWithTag("host-revoke-keep-$id").performClick()
        assertEquals(0, revokes)
        rule.onNodeWithTag("host-revoke-caveat-$id").assertDoesNotExist()
        rule.onNodeWithTag("host-revoke-$id").performClick()
        rule.onNodeWithTag("host-revoke-yes-$id").performClick()
        assertEquals(1, revokes)
    }

    @Test
    fun revokedDocumentShowsItsStateAndNoActions() {
        show(SENT_REVOKED, delivery = "consumed")
        rule.onNodeWithTag("host-sent-status-$id").assertIsDisplayed()
        rule.onNodeWithTag("host-revoke-delivery-$id").assertIsDisplayed()
        rule.onNodeWithTag("host-revoke-caveat-$id").assertIsDisplayed()
        rule.onNodeWithTag("host-download-$id").assertIsNotEnabled()
        rule.onNodeWithTag("host-revoke-$id").assertDoesNotExist()
    }

    @Test
    fun aDocumentFromAnotherDeviceOffersNoRevoke() {
        show(SENT_NOT_OWNED)
        rule.onNodeWithTag("host-revoke-$id").assertDoesNotExist()
        rule.onNodeWithTag("host-download-$id").assertIsDisplayed()
    }

    @Test
    fun aRevokeErrorIsShownWithItsRetry() {
        show(SENT_ACTIVE, error = "attachment_provider_invalid")
        rule.onNodeWithTag("host-revoke-error-$id").assertIsDisplayed()
        rule.onNodeWithTag("host-revoke-$id").assertIsDisplayed()
    }
}
