package dev.zigmini.app

import android.graphics.Bitmap
import android.graphics.Canvas
import android.view.WindowManager
import android.view.inspector.WindowInspector
import androidx.activity.ComponentActivity
import androidx.compose.runtime.mutableStateOf
import androidx.compose.ui.MotionDurationScale
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performClick
import dev.zigmini.app.ui.AppActions
import dev.zigmini.app.ui.ThemeChoice
import dev.zigmini.app.ui.ZigApp
import dev.zigmini.app.ui.ZigTheme
import dev.zigmini.core.UiLanguage
import dev.zigmini.core.UsageSide
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import java.io.File

/*
 * Evidence tool of work 361de150 (improvement 904), not a test of the repository: it is copied into a build copy beside
 * RenewalCaptureTest.kt of work 52664c6d, whose invented data it takes, and draws the usage with and without an open bubble.
 * The pictures go to build/usage-pace.
 */
abstract class UsagePaceCapture(private val device: String, private val place: (UiState) -> UiState) {
    private val still = object : MotionDurationScale { override val scaleFactor = 0f }
    @get:Rule val rule = createAndroidComposeRule<ComponentActivity>(effectContext = still)

    private fun shoot(name: String) {
        rule.waitForIdle()
        val base = rule.activity.window.decorView
        val bitmap = Bitmap.createBitmap(base.width, base.height, Bitmap.Config.ARGB_8888)
        val canvas = Canvas(bitmap)
        base.draw(canvas)
        for (view in WindowInspector.getGlobalWindowViews()) {
            if (view === base || view.width == 0 || view.height == 0) continue
            val at = view.layoutParams as WindowManager.LayoutParams
            canvas.save()
            canvas.translate(at.x.toFloat(), at.y.toFloat())
            view.draw(canvas)
            canvas.restore()
        }
        File("build/usage-pace").apply { mkdirs() }.resolve("$device-$name.png").outputStream().use { bitmap.compress(Bitmap.CompressFormat.PNG, 100, it) }
    }

    private fun all(lang: UiLanguage, theme: ThemeChoice) {
        val look = "${lang.name.lowercase()}-${theme.wire}"
        val state = mutableStateOf(place(renewalState(lang).copy(themeChoice = theme)))
        rule.setContent { ZigTheme(state.value.themeChoice, state.value.lowSpec) { ZigApp(state.value, AppActions(), keyboardOpen = false) } }
        shoot("$look-after")
        for ((side, bar) in listOf(UsageSide.Left to 1, UsageSide.Used to 0, UsageSide.Left to 6)) {
            state.value = state.value.copy(usageSide = side)
            rule.waitForIdle()
            rule.onAllNodesWithTag("usage-bar")[bar].performClick()
            shoot("$look-tip-${side.wire}-$bar")
            rule.onNodeWithTag("usage-pace-bubble").performClick()
        }
        state.value = state.value.copy(usageSide = UsageSide.Left)
        rule.waitForIdle()
        rule.onAllNodesWithTag("usage-details-claude")[0].performClick()
        rule.onAllNodesWithTag("usage-bar")[0].performClick()
        shoot("$look-tip-details")
    }

    @Test fun koreanLight() = all(UiLanguage.KO, ThemeChoice.Light)
    @Test fun koreanDark() = all(UiLanguage.KO, ThemeChoice.Dark)
    @Test fun englishLight() = all(UiLanguage.EN, ThemeChoice.Light)
    @Test fun englishDark() = all(UiLanguage.EN, ThemeChoice.Dark)
}

@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], qualifiers = "w390dp-h844dp-xxhdpi")
class UsagePacePhoneCaptureTest : UsagePaceCapture("phone", { it.copy(page = AppPage.Work) })

@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], qualifiers = "w805dp-h967dp-360dpi")
class UsagePaceFoldCaptureTest : UsagePaceCapture("fold", { it })
