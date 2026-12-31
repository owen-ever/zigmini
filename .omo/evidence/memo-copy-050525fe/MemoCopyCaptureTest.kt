package dev.zigmini.app

import android.graphics.Bitmap
import android.graphics.Canvas
import androidx.activity.ComponentActivity
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.ui.MotionDurationScale
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.semantics.getOrNull
import androidx.compose.ui.test.hasAnyAncestor
import androidx.compose.ui.test.hasTestTag
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.text.TextLayoutResult
import androidx.compose.ui.unit.Density
import dev.zigmini.app.ui.AppActions
import dev.zigmini.app.ui.LocalUiLanguage
import dev.zigmini.app.ui.ThemeChoice
import dev.zigmini.app.ui.ZigApp
import dev.zigmini.app.ui.ZigTheme
import dev.zigmini.core.GatewaySocket
import dev.zigmini.core.UiLanguage
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import java.io.File

/*
 * Evidence tool of work 050525fe, not a test of the repository: copied beside the app's tests, it draws the memo with invented
 * words and writes where its three buttons lie. To build/memo-copy.
 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], qualifiers = "w360dp-h780dp-xhdpi")
class MemoCopyCaptureTest {
    private val still = object : MotionDurationScale { override val scaleFactor = 0f }
    @get:Rule val rule = createAndroidComposeRule<ComponentActivity>(effectContext = still)

    private fun measure(size: String) {
        val state = mutableStateOf(UiState(screen = Screen.Chat, connection = GatewaySocket.State.OPEN, memoOpen = true, themeChoice = ThemeChoice.Light))
        val scale = mutableFloatStateOf(1f)
        rule.setContent {
            CompositionLocalProvider(LocalDensity provides Density(LocalDensity.current.density, scale.floatValue), LocalUiLanguage provides state.value.uiLanguage) {
                ZigTheme(state.value.themeChoice) { ZigApp(state.value, AppActions()) }
            }
        }
        val dir = File("build/memo-copy").apply { mkdirs() }
        val density = rule.activity.resources.displayMetrics.density
        val lines = StringBuilder()
        for (language in listOf(UiLanguage.KO, UiLanguage.EN)) for (photos in listOf(0, 2)) for (text in listOf(1f, 1.3f, 1.5f, 2f)) {
            state.value = state.value.copy(uiLanguage = language, memoText = if (language == UiLanguage.KO) "회의 전에 자주 쓰는 말" else "Prompts I use often", memoImages = listOf("up-1.jpg", "up-2.jpg").take(photos))
            scale.floatValue = text
            rule.waitForIdle()
            val name = "$size-${language.name.lowercase()}-photos$photos-text${(text * 100).toInt()}"
            for (tag in listOf("memo-close", "memo-attach", "memo-copy")) {
                val node = rule.onNodeWithTag(tag).fetchSemanticsNode()
                val words = rule.onAllNodes(hasAnyAncestor(hasTestTag(tag)), useUnmergedTree = true).fetchSemanticsNodes().firstOrNull { it.config.getOrNull(SemanticsProperties.Text) != null }
                val laid = mutableListOf<TextLayoutResult>()
                words?.config?.getOrNull(SemanticsActions.GetTextLayoutResult)?.action?.invoke(laid)
                val at = node.positionInRoot
                val seen = node.boundsInRoot
                lines.append("$name $tag left=${(at.x / density).toInt()} right=${((at.x + node.size.width) / density).toInt()} height=${(node.size.height / density).toInt()} width=${(node.size.width / density).toInt()} seenWidth=${(seen.width / density).toInt()} textLines=${laid.firstOrNull()?.lineCount} overflow=${laid.firstOrNull()?.hasVisualOverflow}\n")
            }
            val view = rule.activity.window.decorView
            val bitmap = Bitmap.createBitmap(view.width, view.height, Bitmap.Config.ARGB_8888)
            view.draw(Canvas(bitmap))
            dir.resolve("$name.png").outputStream().use { bitmap.compress(Bitmap.CompressFormat.PNG, 100, it) }
        }
        dir.resolve("$size.txt").writeText(lines.toString())
    }

    @Test @Config(qualifiers = "w320dp-h640dp-xhdpi") fun narrow() = measure("w320")
    @Test fun ordinary() = measure("w360")
    @Test @Config(qualifiers = "w416dp-h960dp-xhdpi") fun folded() = measure("w416")
    @Test @Config(qualifiers = "w805dp-h967dp-360dpi") fun unfolded() = measure("w805")
}
