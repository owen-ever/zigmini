package dev.zigmini.app

import android.graphics.Bitmap
import android.graphics.Canvas
import androidx.activity.ComponentActivity
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.ui.MotionDurationScale
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.performClick
import androidx.compose.ui.unit.Density
import dev.zigmini.app.ui.AppActions
import dev.zigmini.app.ui.ThemeChoice
import dev.zigmini.app.ui.UsageView
import dev.zigmini.app.ui.ZigApp
import dev.zigmini.app.ui.ZigTheme
import dev.zigmini.core.UiLanguage
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import java.io.File

/*
 * Evidence tool of work 52664c6d, not a test of the repository: it is copied into a build copy beside RenewalCaptureTest.kt and
 * draws the side of the unfolded phone with invented data, open and folded, also with large text. To build/renewal.
 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], qualifiers = "w805dp-h967dp-360dpi")
class FoldButtonsCaptureTest {
    private val still = object : MotionDurationScale { override val scaleFactor = 0f }
    @get:Rule val rule = createAndroidComposeRule<ComponentActivity>(effectContext = still)

    private fun all(lang: UiLanguage, theme: ThemeChoice) {
        val base = renewalState(lang).copy(themeChoice = theme)
        val state = mutableStateOf(base)
        val text = mutableFloatStateOf(1f)
        rule.setContent {
            CompositionLocalProvider(LocalDensity provides Density(LocalDensity.current.density, text.floatValue)) {
                ZigTheme(state.value.themeChoice, state.value.lowSpec) { ZigApp(state.value, AppActions(), keyboardOpen = false) }
            }
        }
        fun shoot(name: String) {
            rule.waitForIdle()
            val view = rule.activity.window.decorView
            val bitmap = Bitmap.createBitmap(view.width, view.height, Bitmap.Config.ARGB_8888)
            view.draw(Canvas(bitmap))
            File("build/renewal").apply { mkdirs() }.resolve("side-$name-${theme.wire}-${lang.name.lowercase()}.png").outputStream().use { bitmap.compress(Bitmap.CompressFormat.PNG, 100, it) }
        }
        for (scale in listOf(1f, 1.3f, 1.5f, 2f)) {
            text.floatValue = scale
            val size = (scale * 100).toInt()
            state.value = base
            shoot("open-$size")
            state.value = base.copy(sideFolded = true)
            shoot("folded-$size")
        }
        text.floatValue = 1f
        state.value = base.copy(usage = UsageView(supported = false))
        shoot("open-nousage")
        state.value = base.copy(page = AppPage.Work)
        shoot("work")
        state.value = base
        rule.waitForIdle()
        rule.onAllNodesWithTag("usage-details-claude")[0].performClick()
        shoot("open-details")
    }

    @Test fun lightKorean() = all(UiLanguage.KO, ThemeChoice.Light)
    @Test fun darkKorean() = all(UiLanguage.KO, ThemeChoice.Dark)
    @Test fun lightEnglish() = all(UiLanguage.EN, ThemeChoice.Light)
    @Test fun darkEnglish() = all(UiLanguage.EN, ThemeChoice.Dark)
}
