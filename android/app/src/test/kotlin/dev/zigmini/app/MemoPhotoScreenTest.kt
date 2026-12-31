package dev.zigmini.app

import android.graphics.Bitmap
import androidx.activity.ComponentActivity
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.test.SemanticsNodeInteraction
import androidx.compose.ui.test.TouchInjectionScope
import androidx.compose.ui.test.assertContentDescriptionEquals
import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.assertHeightIsAtLeast
import androidx.compose.ui.test.assertHeightIsEqualTo
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertIsNotEnabled
import androidx.compose.ui.test.assertTextEquals
import androidx.compose.ui.test.assertWidthIsAtLeast
import androidx.compose.ui.test.click
import androidx.compose.ui.test.getBoundsInRoot
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onChildren
import androidx.compose.ui.test.onFirst
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.size
import dev.zigmini.app.ui.AppActions
import dev.zigmini.app.ui.ImageLoader
import dev.zigmini.app.ui.LocalImageLoader
import dev.zigmini.app.ui.ZigApp
import dev.zigmini.app.ui.ZigTheme
import dev.zigmini.core.ChatState
import dev.zigmini.core.GatewaySocket
import dev.zigmini.core.UiLanguage
import kotlinx.coroutines.CompletableDeferred
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import org.robolectric.shadows.ShadowToast

/** Improvement 897: a press on a photo of the memo saves it to the gallery, and only the ✕ removes it. Bug 957: the photo is seen whole. */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], qualifiers = "w390dp-h844dp-xxhdpi")
class MemoPhotoScreenTest {
    @get:Rule val rule = createAndroidComposeRule<ComponentActivity>()

    private val picture = Bitmap.createBitmap(160, 120, Bitmap.Config.ARGB_8888).apply { eraseColor(android.graphics.Color.rgb(60, 160, 110)) }.asImageBitmap()

    /** Photos whose loading the test holds, by name; every other photo loads at once. */
    private val loading = mutableMapOf<String, CompletableDeferred<ImageBitmap?>>()
    private var saveEnds: suspend () -> Boolean = { true }
    private val saved = mutableListOf<String>()
    private val removed = mutableListOf<String>()
    private val loader = object : ImageLoader {
        override suspend fun load(url: String): ImageBitmap? = when (val held = loading[url.substringAfterLast('/')]) { null -> picture; else -> held.await() }
        override suspend fun save(url: String): Boolean { saved += url.substringAfterLast('/'); return saveEnds() }
    }
    private var state by mutableStateOf(
        UiState(
            screen = Screen.Chat, connection = GatewaySocket.State.OPEN, chat = ChatState(omo = "ready"), uiLanguage = UiLanguage.KO, serverUrl = "https://home.example",
            memoOpen = true, memoText = "리뷰 프롬프트",
        ),
    )

    private fun open(vararg names: String) {
        state = state.copy(memoImages = names.toList())
        rule.setContent { ZigTheme { CompositionLocalProvider(LocalImageLoader provides loader) { ZigApp(state, AppActions(removeMemoImage = { removed += it })) } } }
        rule.waitForIdle()
    }

    private fun photo(index: Int = 0) = rule.onAllNodesWithTag("memo-image")[index]
    private fun SemanticsNodeInteraction.press(at: TouchInjectionScope.() -> Offset = { center }) { performTouchInput { click(at()) }; rule.waitForIdle() }

    @Test
    fun aPressOnThePhotoSavesItAndRemovesNothing() {
        open("mid-1.jpg", "mid-2.jpg")
        // No higher than before: an unfolded phone with its keyboard open leaves the text of the memo two lines.
        photo(1).assertHeightIsEqualTo(64.dp)
        photo(1).press()
        assertEquals("the middle removes nothing", emptyList<String>(), removed)
        assertEquals("the middle saves this photo once", listOf("mid-2.jpg"), saved)
        assertEquals("사진에 저장했습니다 (Pictures/zigmini)", ShadowToast.getTextOfLatestToast())
        // What the ✕ does not take saves too, up to the three other corners.
        photo(1).press { percentOffset(0.05f, 0.05f) }
        photo(1).press { percentOffset(0.05f, 0.95f) }
        photo(1).press { percentOffset(0.95f, 0.95f) }
        assertEquals(List(4) { "mid-2.jpg" }, saved)
        assertEquals(emptyList<String>(), removed)
        rule.onAllNodesWithTag("memo-image-save").assertCountEquals(2)
        rule.onAllNodesWithTag("memo-image-save")[0].assertContentDescriptionEquals("이미지 저장")
    }

    @Test
    fun aPhotoOfAnyShapeIsSeenWholeBesideItsCrossAndMovesNoOther() {
        val shapes = PHOTO_SHAPES.associateBy { (width, height) -> "whole-${width}x$height.jpg" }
        for ((name, shape) in shapes) loading[name] = CompletableDeferred(bandedPhoto(shape))
        open("other.jpg", shapes.keys.first())
        val other = photo(0).getBoundsInRoot()
        for ((name, shape) in shapes) {
            state = state.copy(memoImages = listOf("other.jpg", name))
            rule.waitForIdle()
            val seen = photo(1).onChildren().onFirst()
            // Half of the memo's row without the ✕.
            rule.assertSeenWhole(seen, shape, widest = photo(1).getBoundsInRoot().size.width.value - 24f)
            assertTrue("the ✕ of $shape", rule.onAllNodesWithTag("memo-image-remove")[1].getBoundsInRoot().right - 24.dp >= seen.getBoundsInRoot().right - 0.5.dp)
            assertEquals("the other photo beside $shape", other, photo(0).getBoundsInRoot())
        }
        state = state.copy(memoImages = listOf("other.jpg"))
        assertEquals("the other photo alone", other, photo(0).getBoundsInRoot())
    }

    @Test
    fun aPressOnTheCrossRemovesThePhotoAndSavesNothing() {
        open("cross-1.jpg", "cross-2.jpg")
        val cross = rule.onAllNodesWithTag("memo-image-remove")[0]
        cross.assertWidthIsAtLeast(44.dp).assertHeightIsAtLeast(44.dp)
        cross.press()
        cross.press { percentOffset(0.02f, 0.98f) }
        assertEquals(listOf("cross-1.jpg", "cross-1.jpg"), removed)
        // While the photos of the memo change the ✕ is switched off, and it still is no place that saves.
        state = state.copy(memoImagesBusy = true)
        cross.assertIsNotEnabled().press()
        assertEquals(2, removed.size)
        assertEquals(emptyList<String>(), saved)
        assertEquals(0, ShadowToast.shownToastCount())
    }

    @Test
    fun aPressDuringASaveSavesNothingMore() {
        val end = CompletableDeferred<Boolean>()
        saveEnds = { end.await() }
        open("once.jpg")
        val press = rule.onNodeWithTag("memo-image-save").fetchSemanticsNode().config[SemanticsActions.OnClick].action!!
        rule.runOnUiThread { press(); press() } // two presses before the screen is drawn again
        photo().press()
        // The save goes on while the memo is closed, and the memo that opens again knows it.
        state = state.copy(memoOpen = false)
        rule.onNodeWithTag("memo-image").assertDoesNotExist()
        state = state.copy(memoOpen = true)
        rule.onNodeWithTag("memo-image-save").assertIsNotEnabled().assertTextEquals("…")
        photo().press()
        state = state.copy(memoOpen = false)
        assertEquals(listOf("once.jpg"), saved)
        assertEquals("nothing is told before the end", 0, ShadowToast.shownToastCount())
        end.complete(true)
        rule.waitForIdle()
        assertEquals("the end is told with the memo closed", 1, ShadowToast.shownToastCount())
        assertEquals("사진에 저장했습니다 (Pictures/zigmini)", ShadowToast.getTextOfLatestToast())
        state = state.copy(memoOpen = true)
        photo().press()
        assertEquals("a save that ended can be asked for again", listOf("once.jpg", "once.jpg"), saved)
    }

    @Test
    fun aSaveIsToldAfterThePhoneFolds() {
        val end = CompletableDeferred<Boolean>()
        saveEnds = { end.await() }
        open("folded.jpg")
        photo().press()
        rule.activityRule.scenario.recreate() // what Android does with the page when the phone folds or unfolds
        assertEquals(0, ShadowToast.shownToastCount())
        end.complete(true)
        rule.waitForIdle()
        assertEquals(listOf("folded.jpg"), saved)
        assertEquals("사진에 저장했습니다 (Pictures/zigmini)", ShadowToast.getTextOfLatestToast())
    }

    @Test
    fun aSaveThatFailedSaysSo() {
        saveEnds = { false }
        open("failed.jpg")
        photo().press()
        assertEquals(listOf("failed.jpg"), saved)
        assertEquals(1, ShadowToast.shownToastCount())
        assertEquals("저장하지 못했습니다", ShadowToast.getTextOfLatestToast())
    }

    @Test
    fun aPhotoOnItsWayIsNotSaved() {
        val late = CompletableDeferred<ImageBitmap?>()
        loading["late.jpg"] = late
        state = state.copy(memoUploads = listOf(Attachment("up", picture, ByteArray(4), "image/jpeg", "up.jpg")), memoImagesBusy = true)
        open("late.jpg")
        photo().press()
        val upload = rule.onNodeWithTag("memo-upload").assertIsDisplayed()
        upload.press()
        assertEquals("the tile keeps its size when the upload ends", photo().getBoundsInRoot().size, upload.getBoundsInRoot().size)
        rule.onNodeWithTag("memo-image-save").assertDoesNotExist()
        assertEquals(emptyList<String>(), saved + removed)
        late.complete(picture)
        rule.waitForIdle()
        rule.onAllNodesWithTag("memo-image-save").assertCountEquals(1)
        photo().press()
        assertEquals(listOf("late.jpg"), saved)
    }

    @Test
    fun aPhotoThatDidNotLoadIsNotSaved() {
        loading["gone.jpg"] = CompletableDeferred(null)
        open("gone.jpg")
        photo().press()
        rule.onNodeWithTag("memo-image-save").assertDoesNotExist()
        assertEquals(emptyList<String>(), saved + removed)
    }

    @Test
    fun thePhotoThatMovesUpIsNotSavedUnderThePictureOfTheRemovedOne() {
        loading["second.jpg"] = CompletableDeferred()
        open("first.jpg", "second.jpg")
        rule.onAllNodesWithTag("memo-image-save").assertCountEquals(1)
        state = state.copy(memoImages = listOf("second.jpg"))
        rule.waitForIdle()
        rule.onNodeWithTag("memo-image-save").assertDoesNotExist()
        photo().press()
        assertEquals(emptyList<String>(), saved)
    }
}
