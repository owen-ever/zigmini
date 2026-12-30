package dev.zigmini.app

import android.graphics.Bitmap
import androidx.activity.ComponentActivity
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertTextContains
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performClick
import dev.zigmini.app.ui.AppActions
import dev.zigmini.app.ui.ThemeChoice
import dev.zigmini.app.ui.ZigApp
import dev.zigmini.app.ui.ZigTheme
import dev.zigmini.core.AgentProfile
import dev.zigmini.core.ChatItem
import dev.zigmini.core.ChatState
import dev.zigmini.core.DecisionsPage
import dev.zigmini.core.GatewayException
import dev.zigmini.core.GatewaySocket
import dev.zigmini.core.parseEnvelope
import kotlinx.coroutines.CompletableDeferred
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import java.io.ByteArrayOutputStream
import java.io.File

/**
 * Plan Todo 19 (improvement 87) through the real [AppModel] and [ZigApp]: the chat bubbles, the header face and the work
 * status hub follow the gateway's profile; a missing or failed icon shows the built-in picture.
 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], qualifiers = "w390dp-h844dp-xxhdpi")
class AgentProfileScreenTest {
    @get:Rule val rule = createAndroidComposeRule<ComponentActivity>()

    private val chat = ChatState(
        items = listOf(
            ChatItem.User("u1", "", "안녕", false, sourceSeq = 1),
            ChatItem.Bot("b2", "", "네, 말씀하세요", false, sourceSeq = 2),
            ChatItem.Bot("b3", "", "확인했습니다", false, sourceSeq = 3),
        ),
        omo = "ready",
    )

    private fun png(color: Int): ByteArray {
        val bitmap = Bitmap.createBitmap(8, 8, Bitmap.Config.ARGB_8888).apply { eraseColor(color) }
        return ByteArrayOutputStream().also { bitmap.compress(Bitmap.CompressFormat.PNG, 100, it) }.toByteArray()
    }

    private fun model(profile: suspend () -> AgentProfile?, icon: suspend (String) -> ByteArray = { error("no icon request expected") }) = AppModel(
        rule.activity.application,
        AppModelTestHooks(
            initialState = UiState(screen = Screen.Chat, connection = GatewaySocket.State.OPEN, chat = chat),
            decisions = { _, _ -> DecisionsPage() },
            answerDecision = { _, _ -> null },
            profile = profile,
            profileIcon = icon,
        ),
    )

    private fun show(model: AppModel) = rule.setContent {
        ZigTheme {
            val state by model.ui.collectAsState()
            ZigApp(state, AppActions(openPage = model::openPage))
        }
    }

    private fun connect(model: AppModel) {
        rule.runOnIdle { model.onSocketState(GatewaySocket.State.OPEN) }
        rule.waitForIdle()
    }

    private fun profileUpdated(data: String) =
        parseEnvelope("""{"v":1,"id":"p","ts":"2026-10-15T00:00:00.000Z","conv":"*","type":"profile.updated","data":$data}""")!!

    @Test
    fun withoutAProfileZigAndTheBuiltInPictureAreShown() {
        val model = model(profile = { null })
        show(model)
        connect(model)
        rule.onAllNodesWithText("Zig").assertCountEquals(2)
        // The user's message has its name; a phone shows no picture beside a message, of the user or of the agent (work 52664c6d).
        rule.onAllNodesWithText("Me").assertCountEquals(1)
        rule.onAllNodesWithText("M").assertCountEquals(0)
        rule.onAllNodesWithTag("agent-avatar-default", useUnmergedTree = true).assertCountEquals(0)
        rule.onAllNodesWithTag("agent-avatar-custom", useUnmergedTree = true).assertCountEquals(0)
    }

    /**
     * From a chat of 600dp the head of a reply has the agent's picture: one for the two answers, which are one reply. A window
     * of 720dp leaves the chat 644dp beside the rail.
     */
    @Test
    @Config(qualifiers = "w720dp-h844dp-xxhdpi")
    fun aWideChatShowsTheBuiltInPictureInTheHeadOfAReply() {
        val model = model(profile = { null })
        show(model)
        connect(model)
        rule.onAllNodesWithTag("agent-avatar-default", useUnmergedTree = true).assertCountEquals(1)
        rule.onAllNodesWithTag("agent-avatar-custom", useUnmergedTree = true).assertCountEquals(0)
    }

    private fun capture(name: String) {
        rule.waitForIdle()
        val view = rule.activity.window.decorView
        val bitmap = Bitmap.createBitmap(view.width, view.height, Bitmap.Config.ARGB_8888)
        view.draw(android.graphics.Canvas(bitmap))
        val dir = File("build/screenshots").apply { mkdirs() }
        File(dir, "$name.png").outputStream().use { bitmap.compress(Bitmap.CompressFormat.PNG, 100, it) }
    }

    /** The head of a reply with the built-in picture, captured in both themes (improvement 933). */
    @Test
    @Config(qualifiers = "w720dp-h844dp-xxhdpi")
    fun theHeadOfAReplyWithTheBuiltInPictureIsCapturedInBothThemes() {
        val theme = mutableStateOf(ThemeChoice.Light)
        val model = model(profile = { null })
        rule.setContent {
            ZigTheme(theme.value) {
                val state by model.ui.collectAsState()
                ZigApp(state, AppActions(openPage = model::openPage))
            }
        }
        connect(model)
        rule.onAllNodesWithTag("agent-avatar-default", useUnmergedTree = true).assertCountEquals(1)
        capture("zig-reply-head-wide720-light")
        rule.runOnIdle { theme.value = ThemeChoice.Dark }
        capture("zig-reply-head-wide720-dark")
    }

    @Test
    @Config(qualifiers = "w720dp-h844dp-xxhdpi")
    fun aWideChatShowsTheIconOfTheProfileInTheHeadOfAReply() {
        val model = model(profile = { AgentProfile(null, "바리", "v1") }, icon = { png(0xFF2266AA.toInt()) })
        show(model)
        connect(model)
        rule.onAllNodesWithTag("agent-avatar-custom", useUnmergedTree = true).assertCountEquals(1)
        rule.onAllNodesWithTag("agent-avatar-default", useUnmergedTree = true).assertCountEquals(0)
    }

    @Test
    fun theProfileReadNamesEveryBubbleAndShowsTheIcon() {
        val asked = mutableListOf<String>()
        val model = model(profile = { AgentProfile("재노스", "바리", "v1") }, icon = { asked += it; png(0xFF2266AA.toInt()) })
        show(model)
        connect(model)
        rule.onAllNodesWithText("바리").assertCountEquals(2)
        rule.onAllNodesWithText("Zig").assertCountEquals(0)
        rule.onAllNodesWithText("재노스").assertCountEquals(1)
        rule.onAllNodesWithText("재").assertCountEquals(0)
        // The icon is read; a phone shows it on the work page and not beside a message (the wide chat: the test above).
        rule.onAllNodesWithTag("agent-avatar-custom", useUnmergedTree = true).assertCountEquals(0)
        assertEquals(listOf("v1"), asked)
        rule.onNodeWithTag("status-toggle").performClick()
        rule.onNodeWithTag("work-status-publisher").assertTextContains("재노스")
        rule.onNodeWithTag("work-status-hub").assertIsDisplayed()
        assertEquals("바리", rule.onNodeWithTag("work-status-hub").fetchSemanticsNode().config[androidx.compose.ui.semantics.SemanticsProperties.ContentDescription].single())
    }

    /** QA happy: a `profile.updated` frame renames the bubbles already on screen. */
    @Test
    fun profileUpdatedRenamesTheBubblesAlreadyShown() {
        val model = model(profile = { AgentProfile("재노스", "지그", null) })
        show(model)
        connect(model)
        rule.onAllNodesWithText("지그").assertCountEquals(2)
        rule.runOnIdle { model.handleEnvelope(profileUpdated("""{"nickname":"재노스","agentName":"바리","agentIcon":null}""")) }
        rule.onAllNodesWithText("바리").assertCountEquals(2)
        rule.onAllNodesWithText("지그").assertCountEquals(0)
        println("QA happy: profile.updated agentName 지그 -> 바리; bot bubble names now ${rule.onAllNodesWithText("바리").fetchSemanticsNodes().size}x 바리, 0x 지그")
    }

    @Test
    fun aSlowProfileReadNeverOverwritesANewerUpdate() {
        val slow = CompletableDeferred<AgentProfile>()
        val model = model(profile = { slow.await() })
        show(model)
        connect(model)
        rule.runOnIdle { model.handleEnvelope(profileUpdated("""{"agentName":"바리"}""")) }
        rule.runOnIdle { slow.complete(AgentProfile("redacted", "옛이름", null)) }
        rule.waitForIdle()
        assertEquals("바리", model.ui.value.agentName)
        rule.onAllNodesWithText("옛이름").assertCountEquals(0)
    }

    /** QA failure: the icon request fails, so the built-in picture stays; the name still follows the profile. A wide chat, which shows the picture. */
    @Test
    @Config(qualifiers = "w720dp-h844dp-xxhdpi")
    fun aFailedIconRequestShowsTheBuiltInPicture() {
        val model = model(profile = { AgentProfile(null, "바리", "v1") }, icon = { throw GatewayException(404, "no_custom_icon") })
        show(model)
        connect(model)
        assertEquals("v1", model.ui.value.agentIcon)
        assertNull(model.ui.value.agentAvatar)
        rule.onAllNodesWithText("바리").assertCountEquals(2)
        rule.onAllNodesWithTag("agent-avatar-custom", useUnmergedTree = true).assertCountEquals(0)
        rule.onAllNodesWithTag("agent-avatar-default", useUnmergedTree = true).assertCountEquals(1)
        println("QA failure: GET /api/profile/icon?v=v1 -> 404 no_custom_icon; custom avatars=0, built-in avatars=1, name=바리")
    }

    @Test
    @Config(qualifiers = "w720dp-h844dp-xxhdpi")
    fun anIconThatIsNotAnImageAlsoShowsTheBuiltInPicture() {
        val model = model(profile = { AgentProfile(null, "바리", "v1") }, icon = { "not an image".toByteArray() })
        show(model)
        connect(model)
        assertNull(model.ui.value.agentAvatar)
        rule.onAllNodesWithTag("agent-avatar-default", useUnmergedTree = true).assertCountEquals(1)
    }

    @Test
    @Config(qualifiers = "w720dp-h844dp-xxhdpi")
    fun removingTheIconReturnsToTheBuiltInPictureAndANewVersionIsLoaded() {
        val asked = mutableListOf<String>()
        val model = model(profile = { AgentProfile(null, "바리", "v1") }, icon = { asked += it; png(0xFF22AA66.toInt()) })
        show(model)
        connect(model)
        assertNotNull(model.ui.value.agentAvatar)
        rule.runOnIdle { model.handleEnvelope(profileUpdated("""{"agentIcon":null}""")) }
        rule.waitForIdle()
        assertNull(model.ui.value.agentAvatar)
        rule.onAllNodesWithTag("agent-avatar-default", useUnmergedTree = true).assertCountEquals(1)
        rule.runOnIdle { model.handleEnvelope(profileUpdated("""{"agentIcon":"v2"}""")) }
        rule.waitForIdle()
        assertNotNull(model.ui.value.agentAvatar)
        assertEquals("the name is kept", "바리", model.ui.value.agentName)
        assertEquals(listOf("v1", "v2"), asked)
    }
}
