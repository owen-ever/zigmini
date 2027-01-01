package dev.zigmini.app

import android.Manifest
import android.app.Application
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.graphics.Canvas
import android.os.Bundle
import android.os.Looper
import android.view.View
import android.widget.TextView
import androidx.compose.ui.test.junit4.createEmptyComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.lifecycle.ViewModelProvider
import androidx.lifecycle.viewmodel.initializer
import androidx.lifecycle.viewmodel.viewModelFactory
import com.journeyapps.barcodescanner.CaptureActivity
import dev.zigmini.app.ui.ThemeChoice
import dev.zigmini.core.DecisionsPage
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import org.robolectric.shadows.ShadowAlertDialog
import java.io.File

/*
 * Pictures for improvement 1064, not part of the app's tests: copy this file beside them, and into the code before the change (beb9e9923), where it compiles too.
 * Somebody presses Scan on the first screen and says no to the camera. Before the change the question and what follows are the scanner's (the library's own
 * CaptureActivity); after it they are the app's. What the phone shows then goes to build/camera, its words to build/camera/words.txt.
 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], qualifiers = "ko-rKR-w390dp-h844dp-port-xhdpi")
class CameraCaptureTest {
    @get:Rule val rule = createEmptyComposeRule()

    private val app: Application = RuntimeEnvironment.getApplication()

    private fun settle() {
        shadowOf(Looper.getMainLooper()).idle()
        rule.waitForIdle()
    }

    private fun save(name: String, view: View) {
        if (view.width == 0) {
            view.measure(View.MeasureSpec.makeMeasureSpec(640, View.MeasureSpec.EXACTLY), View.MeasureSpec.makeMeasureSpec(0, View.MeasureSpec.UNSPECIFIED))
            view.layout(0, 0, view.measuredWidth, view.measuredHeight)
        }
        val picture = Bitmap.createBitmap(view.width, view.height, Bitmap.Config.ARGB_8888).also { view.draw(Canvas(it)) }
        folder().resolve("$name.png").outputStream().use { picture.compress(Bitmap.CompressFormat.PNG, 100, it) }
    }

    private fun folder() = File("build/camera").apply { mkdirs() }

    private fun deny(asksAgain: Boolean, answer: (code: Int, permissions: Array<String>, results: IntArray) -> Unit, code: Int) {
        shadowOf(app.packageManager).setShouldShowRequestPermissionRationale(Manifest.permission.CAMERA, asksAgain)
        answer(code, arrayOf(Manifest.permission.CAMERA), intArrayOf(PackageManager.PERMISSION_DENIED))
        settle()
    }

    /** What the scanner of the library does with a no, before the change the only answer there was. */
    private fun scanner(name: String) {
        val controller = Robolectric.buildActivity(CaptureActivity::class.java)
        try {
            controller.create().start().resume().visible()
            val question = shadowOf(controller.get()).lastRequestedPermission
            deny(false, controller.get()::onRequestPermissionsResult, question.requestCode)
            val dialog = ShadowAlertDialog.getLatestAlertDialog()
            val words = dialog.findViewById<TextView>(android.R.id.message).text
            folder().resolve("words.txt").appendText("$name: $words\n")
            save(name, dialog.window!!.decorView)
        } finally {
            settle()
            controller.pause().stop().destroy()
        }
    }

    private fun shoot(name: String, camera: Boolean = true, asksAgain: Boolean = false, theme: ThemeChoice = ThemeChoice.Light) {
        shadowOf(app.packageManager).setSystemFeature(PackageManager.FEATURE_CAMERA_ANY, camera)
        val controller = Robolectric.buildActivity(MainActivity::class.java)
        val activity = controller.get()
        val hooks = AppModelTestHooks(
            initialState = UiState(screen = Screen.Pairing, themeChoice = theme, lowSpec = true), decisions = { _, _ -> DecisionsPage() }, answerDecision = { _, _ -> null },
        )
        ViewModelProvider(activity, viewModelFactory { initializer { AppModel(app, hooks) } })[AppModel::class.java]
        try {
            controller.create(Bundle()).start().resume().visible()
            settle()
            rule.onNodeWithTag("scan").performScrollTo().performClick()
            settle()
            shadowOf(activity).lastRequestedPermission?.let { deny(asksAgain, activity::onRequestPermissionsResult, it.requestCode) }
            save(name, activity.window.decorView)
        } finally {
            settle()
            controller.pause().stop().destroy()
        }
    }

    @Test fun theScannersOwnWordsInKorean() = scanner("scanner-ko")

    @Test
    @Config(qualifiers = "en-rUS-w390dp-h844dp-port-xhdpi")
    fun theScannersOwnWordsInEnglish() = scanner("scanner-en")

    @Test fun afterAFirstNo() = shoot("ko-light-first-no", asksAgain = true)
    @Test fun whenThePhoneAsksNoMore() = shoot("ko-light-settings")
    @Test fun whenThePhoneAsksNoMoreDark() = shoot("ko-dark-settings", theme = ThemeChoice.Dark)
    @Test fun withoutACamera() = shoot("ko-light-no-camera", camera = false)

    @Test
    @Config(qualifiers = "en-rUS-w390dp-h844dp-port-xhdpi")
    fun inEnglish() = shoot("en-light-settings")

    @Test
    @Config(qualifiers = "ko-rKR-w320dp-h640dp-port-xhdpi")
    fun onANarrowPhone() = shoot("ko-light-settings-320")

    @Test
    fun withLargeText() {
        RuntimeEnvironment.setFontScale(1.5f)
        shoot("ko-light-settings-large-text")
    }
}
