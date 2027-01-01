package dev.zigmini.app

import android.content.ComponentName
import android.content.pm.ActivityInfo
import android.content.pm.PackageManager
import android.os.Bundle
import android.os.Looper
import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.junit4.createEmptyComposeRule
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.lifecycle.ViewModelProvider
import androidx.lifecycle.viewmodel.initializer
import androidx.lifecycle.viewmodel.viewModelFactory
import dev.zigmini.core.DecisionsPage
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import org.robolectric.shadows.ShadowActivity

/** The app on the four kinds of devices (improvement 927): only a plain phone keeps it upright. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], qualifiers = "w411dp-h891dp-port-xxhdpi")
class UprightTest {
    @get:Rule val rule = createEmptyComposeRule()

    @Test
    fun aPlainPhoneKeepsTheAppUpright() = opened { activity, _ ->
        assertEquals(ActivityInfo.SCREEN_ORIENTATION_PORTRAIT, activity.requestedOrientation)
    }

    @Test
    @Config(qualifiers = "w416dp-h968dp-port-xxhdpi")
    fun aClosedFoldTurnsAsBefore() {
        thisDeviceFolds()
        opened { activity, _ -> assertEquals(ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED, activity.requestedOrientation) }
    }

    @Test
    @Config(qualifiers = "w768dp-h856dp-port-xxhdpi")
    fun anOpenFoldTurnsAsBefore() {
        thisDeviceFolds()
        opened { activity, _ -> assertEquals(ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED, activity.requestedOrientation) }
    }

    @Test
    @Config(qualifiers = "w1280dp-h800dp-land-xhdpi")
    fun aTabletTurnsAsBefore() = opened { activity, _ ->
        assertEquals(ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED, activity.requestedOrientation)
        rule.onAllNodesWithTag("scan").assertCountEquals(1)
    }

    @Test
    @Config(qualifiers = "w891dp-h411dp-land-xxhdpi")
    fun aPhoneOnItsSideShowsNoScreenUntilTheSystemHasTurnedIt() = opened { activity, focus ->
        assertEquals(ActivityInfo.SCREEN_ORIENTATION_PORTRAIT, activity.requestedOrientation)
        rule.onAllNodesWithTag("scan").assertCountEquals(0)

        focus()
        rule.onAllNodesWithTag("scan").assertCountEquals(1)
    }

    @Test
    @Config(qualifiers = "w891dp-h411dp-land-xxhdpi")
    fun aPhoneThatSharesItsScreenShowsTheAppAtOnce() = opened({ it.setInMultiWindowMode(true) }) { _, _ ->
        rule.onAllNodesWithTag("scan").assertCountEquals(1)
    }

    @Test
    fun aPlainPhoneScansUpright() = opened { activity, _ ->
        assertEquals("dev.zigmini.app.PhoneScanActivity", scanScreen(activity))
        val scan = activity.packageManager.getActivityInfo(ComponentName(activity, "dev.zigmini.app.PhoneScanActivity"), 0)
        assertEquals(ActivityInfo.SCREEN_ORIENTATION_PORTRAIT, scan.screenOrientation)
    }

    @Test
    @Config(qualifiers = "w416dp-h968dp-port-xxhdpi")
    fun aClosedFoldScansAsBefore() {
        thisDeviceFolds()
        opened { activity, _ -> assertEquals("com.journeyapps.barcodescanner.CaptureActivity", scanScreen(activity)) }
    }

    private fun thisDeviceFolds() =
        shadowOf(RuntimeEnvironment.getApplication().packageManager).setSystemFeature(PackageManager.FEATURE_SENSOR_HINGE_ANGLE, true)

    private fun scanScreen(activity: MainActivity): String {
        RuntimeEnvironment.getApplication().haveCamera(allowed = true)
        rule.onNodeWithTag("scan").performScrollTo().performClick()
        settle()
        return shadowOf(activity).nextStartedActivity.component!!.className
    }

    /** The production activity on its pairing screen; the second argument of [body] gives its window the focus. */
    private fun opened(prepare: (ShadowActivity) -> Unit = {}, body: (MainActivity, focus: () -> Unit) -> Unit) {
        val controller = Robolectric.buildActivity(MainActivity::class.java)
        val activity = controller.get()
        val hooks = AppModelTestHooks(initialState = UiState(screen = Screen.Pairing), decisions = { _, _ -> DecisionsPage() }, answerDecision = { _, _ -> null })
        val model = AppModel(activity.application, hooks)
        ViewModelProvider(activity, viewModelFactory { initializer { model } })[AppModel::class.java]
        prepare(shadowOf(activity))
        try {
            controller.create(Bundle()).start().resume().visible()
            settle()
            body(activity) { controller.windowFocusChanged(true); settle() }
        } finally {
            shadowOf(Looper.getMainLooper()).idle()
            controller.pause().stop().destroy()
        }
    }

    private fun settle() {
        shadowOf(Looper.getMainLooper()).idle()
        rule.waitForIdle()
    }
}
