package dev.zigmini.app

import android.graphics.Bitmap
import androidx.activity.ComponentActivity
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.test.SemanticsNodeInteraction
import androidx.compose.ui.test.TouchInjectionScope
import androidx.compose.ui.test.assertHeightIsAtLeast
import androidx.compose.ui.test.assertIsNotEnabled
import androidx.compose.ui.test.assertWidthIsAtLeast
import androidx.compose.ui.test.click
import androidx.compose.ui.test.getBoundsInRoot
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onChildren
import androidx.compose.ui.test.onFirst
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.test.swipeRight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.height
import androidx.compose.ui.unit.width
import dev.zigmini.app.ui.AppActions
import dev.zigmini.app.ui.ZigApp
import dev.zigmini.app.ui.ZigColors
import dev.zigmini.app.ui.ZigTheme
import dev.zigmini.core.ChatState
import dev.zigmini.core.GatewaySocket
import dev.zigmini.core.UiLanguage
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import kotlin.math.abs

/**
 * Bug 899: only the ✕ removes a photo that waits in the chat input, and four of them stay in reach in one row. The source
 * mutants of these lines run against this class (`.omo/evidence/attach-preview-ad94535b/screen-mutants.ts`).
 * Bug 957: a photo of any shape is seen whole, with its ✕ beside it.
 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], qualifiers = "w390dp-h844dp-xxhdpi")
class ComposerPhotoScreenTest {
    @get:Rule val rule = createAndroidComposeRule<ComponentActivity>()

    private val picture = Bitmap.createBitmap(160, 120, Bitmap.Config.ARGB_8888).apply { eraseColor(android.graphics.Color.rgb(60, 160, 110)) }.asImageBitmap()
    private val removed = mutableListOf<String>()
    private var state by mutableStateOf(
        UiState(screen = Screen.Chat, connection = GatewaySocket.State.OPEN, chat = ChatState(omo = "ready"), uiLanguage = UiLanguage.KO),
    )

    private fun attach(count: Int, photo: ImageBitmap = picture) {
        state = state.copy(attachments = List(count) { Attachment("p${it + 1}", photo, ByteArray(4), "image/jpeg", "p${it + 1}.jpg") })
        rule.waitForIdle()
    }

    private fun open(count: Int) {
        attach(count)
        val actions = AppActions(removeAttachment = { id -> removed += id; state = state.copy(attachments = state.attachments.filterNot { it.id == id }) })
        rule.setContent { ZigTheme { ZigApp(state, actions) } }
        rule.waitForIdle()
    }

    private fun photo(index: Int) = rule.onAllNodesWithTag("attachment")[index]
    private fun cross(index: Int) = rule.onAllNodesWithTag("attachment-remove")[index]
    private fun SemanticsNodeInteraction.press(at: TouchInjectionScope.() -> Offset = { center }) { performTouchInput { click(at()) }; rule.waitForIdle() }

    /** The part of the photo that is in sight is all of it. */
    private fun assertWhole(index: Int) {
        val seen = photo(index).getBoundsInRoot()
        assertEquals("photo $index of ${state.attachments.size}: width in sight", 104f, seen.width.value, 0.5f)
        assertEquals("photo $index of ${state.attachments.size}: height in sight", 64f, seen.height.value, 0.5f)
    }

    /** Whether the row has the colour of the card, and not of a photo, at its start and at its end. */
    private fun faded(): Pair<Boolean, Boolean> {
        val screen = rule.drawnScreen()
        val row = rule.onNodeWithTag("attachments").fetchSemanticsNode().boundsInRoot
        val card = ZigColors.Light.input
        fun isCard(x: Float) = Color(screen.getPixel(x.toInt(), row.center.y.toInt())).let { maxOf(abs(it.red - card.red), abs(it.green - card.green), abs(it.blue - card.blue)) < 0.03f }
        return isCard(row.left) to isCard(row.right - 1f)
    }

    @Test
    fun aPressOnAPhotoRemovesNothing() {
        open(2)
        for (index in 0..1) {
            photo(index).press()
            assertEquals("a press on the middle of photo $index", emptyList<String>(), removed)
            // Beside the ✕ at the top, and the three other corners.
            for ((x, y) in listOf(0.5f to 0.1f, 0.05f to 0.05f, 0.05f to 0.95f, 0.95f to 0.95f)) photo(index).press { percentOffset(x, y) }
        }
        assertEquals(emptyList<String>(), removed)
    }

    @Test
    fun theCrossRemovesOnlyItsPhoto() {
        open(3)
        cross(1).assertWidthIsAtLeast(44.dp).assertHeightIsAtLeast(44.dp).press()
        assertEquals(listOf("p2"), removed)
        cross(1).press { percentOffset(0.02f, 0.98f) }
        assertEquals(listOf("p2", "p3"), removed)
        assertEquals(listOf("p1"), state.attachments.map { it.id })
        // Photos that are being sent stay.
        state = state.copy(sendingImages = true)
        cross(0).assertIsNotEnabled().press()
        assertEquals(listOf("p2", "p3"), removed)
    }

    @Test
    fun fourPhotosAreInReachOnAPhone() = verifyFourInOneRow()

    @Test
    @Config(qualifiers = "w360dp-h780dp-xxhdpi")
    fun fourPhotosAreInReachOnANarrowPhone() = verifyFourInOneRow()

    /** Three photos fill the row of a phone. The fourth takes no room from the field or the tools, and a finger reaches every photo. */
    private fun verifyFourInOneRow() {
        open(1)
        val under = listOf("input", "attach-open", "send-images")
        val places = under.map { rule.onNodeWithTag(it).getBoundsInRoot() }
        for (count in 2..4) {
            attach(count)
            assertWhole(count - 1) // the one just added
        }
        assertEquals(places, under.map { rule.onNodeWithTag(it).getBoundsInRoot() })
        rule.onNodeWithTag("attachments").performTouchInput { swipeRight() }
        rule.waitForIdle()
        assertWhole(0)
        assertEquals("a swipe removes nothing", emptyList<String>(), removed)
        for (index in 0..3) {
            photo(index).performScrollTo()
            assertWhole(index)
        }
        for (id in listOf("p1", "p2", "p3", "p4")) {
            photo(0).performScrollTo()
            cross(0).press()
            assertEquals(id, removed.last())
        }
        assertEquals(4, removed.size)
    }

    @Test
    fun theRowFadesOnlyWhereMorePhotosLie() {
        open(3)
        assertEquals("three photos fit", false to false, faded())
        attach(4)
        assertEquals("the first photo lies before the start", true to false, faded())
        rule.onNodeWithTag("attachments").performTouchInput { swipeRight() }
        assertEquals("the last photo lies past the end", false to true, faded())
    }

    @Test
    fun aPhotoOfAnyShapeIsSeenWholeBesideItsCross() {
        open(0)
        for (shape in PHOTO_SHAPES) {
            attach(1, bandedPhoto(shape))
            val seen = photo(0).onChildren().onFirst()
            rule.assertSeenWhole(seen, shape)
            // The scrim of the ✕ is the last 24dp of its press.
            assertTrue("the ✕ of $shape", cross(0).getBoundsInRoot().right - 24.dp >= seen.getBoundsInRoot().right - 0.5.dp)
            seen.press()
            assertEquals("a press on the middle of $shape", emptyList<String>(), removed)
        }
    }

    @Test
    fun theEdgeAndTheSeeThroughPartsOfAPhotoReadOnALightPage() = verifyReadsOn(ZigColors.Light.input)

    @Test
    @Config(qualifiers = "w390dp-h844dp-night-xxhdpi")
    fun theEdgeAndTheSeeThroughPartsOfAPhotoReadOnADarkPage() = verifyReadsOn(ZigColors.Dark.input)

    private fun verifyReadsOn(page: Color) {
        open(0)
        attach(1, plainPhoto(page))
        rule.assertEdgeOn(page, photo(0).onChildren().onFirst())
        attach(1, seeThroughPhoto())
        rule.assertLinesRead(photo(0).onChildren().onFirst())
    }

    @Test
    @Config(qualifiers = "w932dp-h704dp-420dpi")
    fun fourPhotosAreAllInSightOnAnUnfoldedPhone() {
        open(4)
        for (index in 0..3) assertWhole(index)
        assertEquals(false to false, faded())
    }
}
